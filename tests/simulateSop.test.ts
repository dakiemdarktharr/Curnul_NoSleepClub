import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { execute } from '../server/service'
import type { WorkspaceData } from '../shared/session'

const now = Date.UTC(2027, 0, 1)
const early = now + 1800000
const late = early + 1800000
const rules = {
  before: { op: '>', value: 100 },
  after: { op: '≥', value: 100 },
}
let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'curnul-sop-plan-'))
  vi.spyOn(Date, 'now').mockReturnValue(now)
})
afterEach(async () => {
  vi.restoreAllMocks()
  await rm(dir, { recursive: true, force: true })
})

async function account(name: string, invite?: string) {
  const { cookie, body } = await execute(
    {
      name,
      password: randomUUID(),
      ...(invite
        ? { action: 'join', invite }
        : { action: 'register', organization: 'Synthetic' }),
    },
    '',
    dir,
  )
  if (!cookie || !body.ok || !body.workspace)
    throw Error('Failed to authenticate')
  const { actor, code, sessionTag } = body.workspace
  const call = async (action: string, fields: object = {}) => {
    const result = await execute(
      { action, actorId: actor.id, sessionTag, ...fields },
      cookie,
      dir,
    )
    if (!result.body.ok) throw Error(result.body.error)
    if (!result.body.workspace) throw Error('Missing workspace')
    return { ...result.body.workspace, invite: result.body.invite }
  }
  return { id: actor.id, code, call }
}

it('accepts only the authenticated owner and two exact numeric rules', async () => {
  const owner = await account('Owner')
  const peer = await account(
    'Peer',
    (await owner.call('invite', { role: 'reviewer' })).invite,
  )
  const simulate = (fields: object) => owner.call('simulateSop', fields)
  await expect(peer.call('simulateSop', rules)).rejects.toThrow('FORBIDDEN')
  await expect(simulate({ ...rules, sessionTag: '' })).rejects.toThrow(
    'UNAUTHORIZED',
  )
  await expect(simulate({ ...rules, actorId: peer.id })).rejects.toThrow(
    'UNAUTHORIZED',
  )
  for (const fields of [
    {},
    { before: rules.before },
    { ...rules, tickets: [] },
    { ...rules, before: null },
    { ...rules, after: [rules.after] },
    { ...rules, before: { ...rules.before, demand: 1 } },
    { ...rules, after: { op: '>=', value: 100 } },
    ...[0, -1, 0.5, Number.MAX_SAFE_INTEGER + 1, '100', null, true].map(
      (value) => ({
        ...rules,
        before: { ...rules.before, value },
      }),
    ),
  ])
    await expect(simulate(fields)).rejects.toThrow('INVALID_INPUT')
  const empty = { complete: true, assignments: [] }
  expect((await simulate(rules)).sopPlan).toEqual({
    rules,
    preview: expect.any(String),
    before: empty,
    after: empty,
  })
  expect(await peer.call('state')).not.toHaveProperty('sopPlan')
}, 15000)

async function setup(hold = true) {
  const owner = await account('Owner')
  const add = async (name: string) =>
    account(name, (await owner.call('invite', { role: 'reviewer' })).invite)
  const a = await add('First')
  const b = await add('Second')
  for (const user of [a, b])
    await user.call('setAvailability', { revision: 0, starts: [early, late] })

  async function project(name: string) {
    const created = await owner.call('createProject', {
      name,
      controlled: true,
    })
    const projectId = created.projects.find((p) => p.name === name)!.id
    let revision = 1
    for (const { id: uid } of [a, b]) {
      await owner.call('setProjectMember', {
        projectId,
        uid,
        revision: revision++,
        enabled: true,
      })
      await owner.call('setAuthority', {
        projectId,
        uid,
        revision: revision++,
        role: 'write',
        limit: 200,
        expires: late + 3600000,
      })
    }
    return projectId
  }
  async function create(projectId: string, source: string, amount?: number) {
    const { items } = await owner.call('create', {
      projectId,
      source,
      title: 'Synthetic',
      role: 'write',
      evidence: 'Sample',
      requestId: randomUUID(),
    })
    const id = items.find((i) => i.source === source)!.id
    if (amount)
      await owner.call('setAmount', { id, version: 1, revision: 1, amount })
    return id
  }
  const p = await project('Pinned')
  const q = await project('Flexible')
  const pinned = await create(p, 'Held', 50)
  const ticket = await create(q, 'Threshold', 100)
  const missing = await create(q, 'Missing')
  const blocked = await create(q, 'Blocked', 75)
  await owner.call('setDependency', {
    id: blocked,
    version: 1,
    revision: 2,
    requires: missing,
    enabled: true,
  })
  const assignment = { id: pinned, reviewer: a.id, version: 1 }
  await owner.call('assignReviewer', { ...assignment, revision: 2 })
  if (hold)
    await owner.call('reserve', { ...assignment, revision: 3, start: early })
  const simulate = async (scenario: 'before' | 'after' = 'after') => {
    const { sopPlan } = await owner.call('simulateSop', rules)
    return { ...rules, scenario, preview: sopPlan!.preview }
  }
  return {
    owner,
    a,
    b,
    pinned,
    ticket,
    missing,
    blocked,
    p,
    q,
    create,
    simulate,
  }
}

function ref(workspace: WorkspaceData, id: string) {
  const item = workspace.items.find((item) => item.id === id)!
  return { id, version: item.version, revision: item.history.length }
}

function expectUnchangedBookings(before: WorkspaceData, after: WorkspaceData) {
  expect(after.items).toEqual(before.items)
  expect(after.slots).toEqual(before.slots)
  expect(after.pairs).toEqual(before.pairs)
  expect(after.audit.filter((e) => e.action !== 'applySop_denied')).toEqual(
    before.audit.filter((e) => e.action !== 'applySop_denied'),
  )
}

it('simulates both thresholds over shared capacity without persisting assignments, rules or audit events', async () => {
  const { owner, a, b, pinned, ticket, missing } = await setup()
  const original = await owner.call('state')
  expect(original).not.toHaveProperty('sopPlan')
  const path = join(dir, owner.code + '.sqlite')
  const bytes = await readFile(path)
  const result = await owner.call('simulateSop', rules)
  const { sopPlan, ...workspace } = result
  expect(workspace).toEqual(original)
  const held = { id: pinned, start: early, reviewers: [a.id] }
  expect(sopPlan).toEqual({
    rules,
    preview: expect.any(String),
    before: {
      complete: true,
      assignments: expect.arrayContaining([
        held,
        { id: ticket, start: early, reviewers: [b.id] },
      ]),
    },
    after: {
      complete: true,
      assignments: expect.arrayContaining([
        held,
        {
          id: ticket,
          start: late,
          reviewers: expect.arrayContaining([a.id, b.id]),
        },
      ]),
    },
  })
  for (const result of [sopPlan!.before, sopPlan!.after])
    expect(result.assignments).toHaveLength(2)
  expect(
    sopPlan!.after.assignments.find((r) => r.id === ticket)!.reviewers,
  ).toHaveLength(2)
  expect((await owner.call('simulateSop', rules)).sopPlan).toEqual(sopPlan)
  expect((await readFile(path)).equals(bytes)).toBe(true)
  expect(await owner.call('state')).toEqual(original)
  expect(await a.call('state')).not.toHaveProperty('sopPlan')
  expect(await b.call('state')).not.toHaveProperty('sopPlan')

  // A legacy snapshot may contain a hold whose prerequisite became
  // unverified. A simulation must leave repairs to the normal state read.
  const db = new DatabaseSync(path)
  try {
    db.prepare('INSERT INTO work_dependencies(item,requires) VALUES(?,?)').run(
      pinned,
      missing,
    )
  } finally {
    db.close()
  }
  const stale = await readFile(path)
  await expect(owner.call('simulateSop', rules)).rejects.toThrow(
    'STALE_VERSION',
  )
  expect((await readFile(path)).equals(stale)).toBe(true)
  await expect(owner.call('revisionPrivacy')).rejects.toThrow('STALE_VERSION')
  expect((await readFile(path)).equals(stale)).toBe(true)
  expect((await owner.call('state')).slots).toEqual([])
  const repaired = (await owner.call('simulateSop', rules)).sopPlan!
  expect(repaired.after.assignments.map((r) => r.id)).toEqual([ticket])
  expect(repaired.after.assignments[0].start).toBe(early)
}, 20000)

it('binds application to the authenticated owner, snapshot and exact simulated rules', async () => {
  const { owner, a, b, ticket, missing, blocked, pinned, simulate } =
    await setup()
  const command = await simulate('before')
  const initial = await owner.call('state')
  await expect(a.call('applySop', command)).rejects.toThrow('FORBIDDEN')
  await expect(
    owner.call('applySop', { ...command, sessionTag: '' }),
  ).rejects.toThrow('UNAUTHORIZED')
  for (const change of [
    { scenario: 'both' },
    { preview: '' },
    { preview: null },
    { assignments: [] },
    { after: { ...rules.after, value: -1 } },
  ])
    await expect(
      owner.call('applySop', { ...command, ...change }),
    ).rejects.toThrow('INVALID_INPUT')
  // Both comparisons remain unchanged for amounts 50 and 100. The
  // threshold itself must still be bound to the preview.
  for (const change of [
    { before: { op: '>', value: 101 } },
    { after: { op: '≥', value: 99 } },
  ])
    await expect(
      owner.call('applySop', { ...command, ...change }),
    ).rejects.toThrow('STALE_VERSION')
  expectUnchangedBookings(initial, await owner.call('state'))
  await b.call('setAvailability', { revision: 1, starts: [late] })
  const changed = await owner.call('state')
  await expect(owner.call('applySop', command)).rejects.toThrow('STALE_VERSION')
  expectUnchangedBookings(changed, await owner.call('state'))
  const fresh = await simulate('before')
  const applied = await owner.call('applySop', fresh)
  expect(applied.slots).toHaveLength(2)
  expect(applied.slots.find((s) => s.item === pinned)).toEqual(initial.slots[0])
  expect(applied.slots.find((s) => s.item === ticket)).toMatchObject({
    start: late,
  })
  expect(applied.pairs ?? []).toEqual([])
  for (const id of [missing, blocked])
    expect(applied.items.find((i) => i.id === id)).toEqual(
      initial.items.find((i) => i.id === id),
    )
  await expect(owner.call('applySop', fresh)).rejects.toThrow('STALE_VERSION')
  expectUnchangedBookings(applied, await owner.call('state'))
}, 20000)

it('rolls back an entire multi-project application if the final audit write fails', async () => {
  const { owner, a, b, ticket, simulate } = await setup(false)
  const command = await simulate()
  const db = new DatabaseSync(join(dir, owner.code + '.sqlite'))
  try {
    db.exec(`CREATE TRIGGER fail_sop BEFORE INSERT ON auth_log
      WHEN NEW.action='applySop' BEGIN SELECT RAISE(ABORT,'failed SOP audit'); END`)
    const original = await owner.call('state')
    await expect(owner.call('applySop', command)).rejects.toThrow(
      'failed SOP audit',
    )
    expect(await owner.call('state')).toEqual(original)
    for (const actor of [a, b]) {
      const state = await actor.call('state')
      expect(state.assignedSlots).toEqual([])
      expect(state.cosignTasks ?? []).toEqual([])
    }
    db.exec('DROP TRIGGER fail_sop')
  } finally {
    db.close()
  }
  const committed = await owner.call('applySop', command)
  expect(committed.slots).toHaveLength(2)
  expect(committed.pairs?.map((p) => p.item)).toEqual([ticket])
  expect(committed.audit.filter((e) => e.action === 'applySop')).toHaveLength(1)
  expect(JSON.stringify(committed.audit)).not.toContain(command.preview)
}, 20000)

async function paired() {
  const team = await setup()
  const { owner, a, b, ticket, simulate } = team
  const command = await simulate()
  const applied = await owner.call('applySop', command)
  const hold = applied.slots.find((s) => s.item === ticket)!
  expect(hold.start).toBe(late)
  const [primary, secondary] = hold.reviewer === a.id ? [a, b] : [b, a]
  expect(hold.reviewer).toBe(primary.id)
  expect(hold.secondary).toBe(secondary.id)
  const sign = { id: ticket, booking: hold.booking }
  const verify = { ...ref(applied, ticket), booking: hold.booking }
  const release = { ...verify, start: late, reviewer: hold.reviewer }
  return { ...team, applied, hold, primary, secondary, sign, verify, release }
}

it('limits cosigning to the secondary and requires both actors on the current booking', async () => {
  const { owner, applied, ticket, primary, secondary, sign, verify } =
    await paired()
  const primaryView = await primary.call('state')
  const secondaryView = await secondary.call('state')
  expect(applied.cosignTasks ?? []).toEqual([])
  expect(primaryView.cosignTasks ?? []).toEqual([])
  expect(primaryView.pairs).toEqual([
    { item: ticket, cosigned: false, booking: sign.booking },
  ])
  expect(secondaryView.pairs ?? []).toEqual([])
  expect(secondaryView.items.some((i) => i.id === ticket)).toBe(false)
  expect(secondaryView.cosignTasks).toEqual([
    {
      ...sign,
      title: 'Synthetic',
      evidence: 'Sample',
      source: 'Threshold',
      role: 'write',
      amount: 100,
      version: 1,
      start: late,
      validUntil: late + 1800000,
      cosigned: false,
    },
  ])
  await expect(primary.call('verify', verify)).rejects.toThrow('INVALID_STATE')
  for (const actor of [owner, primary])
    await expect(actor.call('cosign', sign)).rejects.toThrow('FORBIDDEN')
  await expect(
    secondary.call('cosign', { ...sign, note: 'Extra' }),
  ).rejects.toThrow('INVALID_INPUT')
  const signed = await secondary.call('cosign', sign)
  expect(signed.cosignTasks?.[0].cosigned).toBe(true)
  await expect(secondary.call('cosign', sign)).rejects.toThrow('INVALID_STATE')
  const pending = await owner.call('state')
  expect(pending.items.find((i) => i.id === ticket)?.state).toBe('pending')
  expect(pending.pairs).toEqual([
    {
      item: ticket,
      secondary: secondary.id,
      booking: sign.booking,
      start: late,
      cosigned: true,
    },
  ])
  await expect(primary.call('verify', ref(pending, ticket))).rejects.toThrow(
    'STALE_VERSION',
  )
  await expect(
    primary.call('verify', {
      ...ref(pending, ticket),
      booking: '0'.repeat(32),
    }),
  ).rejects.toThrow('STALE_VERSION')
  await primary.call('verify', {
    ...ref(pending, ticket),
    booking: sign.booking,
  })
  const done = await owner.call('state')
  expect(done.items.find((i) => i.id === ticket)?.state).toBe('verified')
  expect(done.slots.some((s) => s.item === ticket)).toBe(false)
  expect((await secondary.call('state')).cosignTasks ?? []).toEqual([])
}, 20000)

it('prevents both direct and batch reservations from spending secondary capacity until release', async () => {
  const { owner, p, create, primary, secondary, release, ticket } =
    await paired()
  const id = await create(p, 'Other project request', 50)
  const request = {
    id,
    reviewer: secondary.id,
    start: late,
    version: 1,
    revision: 2,
  }
  await expect(
    owner.call('planReviews', { entries: [request] }),
  ).rejects.toThrow('CONFLICT')
  const after = await owner.call('state')
  expect(after.items.find((i) => i.id === id)?.assignedReviewer).toBeUndefined()
  await owner.call('assignReviewer', {
    ...ref(after, id),
    reviewer: secondary.id,
  })
  const direct = { ...request, revision: 3 }
  await expect(owner.call('reserve', direct)).rejects.toThrow('CONFLICT')
  const released = await owner.call('release', release)
  expect(released.slots.some((s) => s.item === ticket)).toBe(false)
  expect(released.pairs).toEqual([{ item: ticket, cosigned: false }])
  expect((await secondary.call('state')).cosignTasks ?? []).toEqual([])
  for (const actor of [primary, secondary])
    expect((await actor.call('state')).slotNotices).toEqual([
      { id: expect.any(String), start: late },
    ])
  const booked = await owner.call('reserve', direct)
  expect(booked.slots.find((s) => s.item === id)).toMatchObject({
    reviewer: secondary.id,
    start: late,
  })
  await expect(
    owner.call('reserve', {
      ...ref(booked, ticket),
      start: late,
      reviewer: primary.id,
    }),
  ).rejects.toThrow('INVALID_STATE')
  const afterDenied = await owner.call('state')
  expect(afterDenied.slots).toEqual(booked.slots)
  await expect(
    primary.call('verify', {
      ...ref(afterDenied, ticket),
      booking: release.booking,
    }),
  ).rejects.toThrow('INVALID_STATE')
}, 20000)

it('upgrades a pinned primary without changing its booking and cannot repeat a fully applied plan', async () => {
  const { owner, a, b, pinned } = await setup()
  const original = (await owner.call('state')).slots[0]
  const both = { ...rules, after: { op: '≥', value: 50 } }
  const command = async () => ({
    ...both,
    scenario: 'after',
    preview: (await owner.call('simulateSop', both)).sopPlan!.preview,
  })
  const input = await command()
  const applied = await owner.call('applySop', input)
  expect(applied.slots.find((s) => s.item === pinned)).toEqual({
    ...original,
    reviewer: a.id,
    secondary: b.id,
  })
  expect(applied.pairs).toHaveLength(2)
  await expect(owner.call('applySop', input)).rejects.toThrow('STALE_VERSION')
  await expect(owner.call('applySop', await command())).rejects.toThrow(
    'INVALID_STATE',
  )
  expectUnchangedBookings(applied, await owner.call('state'))
}, 20000)

it('keeps the pair requirement after release, even on the one-reviewer rule, and rejects old approvals', async () => {
  const { owner, ticket, primary, secondary, release, sign, simulate } =
    await paired()
  await secondary.call('cosign', sign)
  const released = await owner.call('release', release)
  expect(released.pairs).toEqual([{ item: ticket, cosigned: false }])
  await expect(
    primary.call('verify', { ...ref(released, ticket), booking: sign.booking }),
  ).rejects.toThrow('INVALID_STATE')
  const reapplied = await owner.call('applySop', await simulate('before'))
  const current = reapplied.slots.find((s) => s.item === ticket)!
  expect(current.secondary).toBe(secondary.id)
  expect(current.booking).not.toBe(sign.booking)
  await expect(secondary.call('cosign', sign)).rejects.toThrow('STALE_VERSION')
  await expect(owner.call('release', release)).rejects.toThrow('STALE_VERSION')
  const refNow = ref(reapplied, ticket)
  await expect(
    primary.call('verify', { ...refNow, booking: current.booking }),
  ).rejects.toThrow('INVALID_STATE')
  await secondary.call('cosign', { id: ticket, booking: current.booking })
  await expect(
    primary.call('verify', { ...refNow, booking: sign.booking }),
  ).rejects.toThrow('STALE_VERSION')
  await primary.call('verify', { ...refNow, booking: current.booking })
}, 20000)

it('cancels both seats and the approval when a secondary loses project review access', async () => {
  const { owner, q, ticket, primary, secondary, applied, sign } = await paired()
  await secondary.call('cosign', sign)
  const demoted = await owner.call('setProjectRole', {
    projectId: q,
    uid: secondary.id,
    role: 'member',
    revision: applied.projects.find((p) => p.id === q)!.revision,
  })
  expect(demoted.slots.some((s) => s.item === ticket)).toBe(false)
  expect(demoted.pairs).toEqual([{ item: ticket, cosigned: false }])
  expect((await secondary.call('state')).cosignTasks ?? []).toEqual([])
  await expect(secondary.call('cosign', sign)).rejects.toThrow('STALE_VERSION')
  await expect(
    primary.call('verify', { ...ref(demoted, ticket), booking: sign.booking }),
  ).rejects.toThrow('INVALID_STATE')
  expect(
    (await owner.call('state')).items.find((i) => i.id === ticket)?.state,
  ).toBe('pending')
}, 20000)

it('expires an approved pair at the exact slot end without allowing the primary to verify alone', async () => {
  const { owner, primary, secondary, verify, ticket, sign } = await paired()
  vi.mocked(Date.now).mockReturnValue(late + 1800000 - 1)
  await secondary.call('cosign', sign)
  vi.mocked(Date.now).mockReturnValue(late + 1800000)
  const expired = await owner.call('state')
  expect(expired.pairs).toEqual([{ item: ticket, cosigned: false }])
  expect(expired.slots.some((s) => s.item === ticket)).toBe(false)
  expect((await secondary.call('state')).cosignTasks ?? []).toEqual([])
  await expect(primary.call('verify', verify)).rejects.toThrow('INVALID_STATE')
}, 20000)

it('rotates offboarding confirmation after a cosign and invalidates it on authority renewal', async () => {
  const { owner, primary, secondary, applied, verify, sign, q, ticket } =
    await paired()
  await secondary.call('cosign', sign)
  const fresh = await owner.call('state')
  expect(fresh.memberAccess![secondary.id]).not.toBe(
    applied.memberAccess![secondary.id],
  )
  const project = fresh.projects.find((p) => p.id === q)!
  const next = await owner.call('setAuthority', {
    uid: secondary.id,
    projectId: q,
    role: 'write',
    limit: 250,
    revision: project.revision,
    expires: late + 3600000,
  })
  expect(next.pairs).toEqual([{ item: ticket, cosigned: false }])
  expect(next.slots.some((s) => s.item === ticket)).toBe(false)
  await expect(primary.call('verify', verify)).rejects.toThrow('INVALID_STATE')
}, 20000)

it('retires an old team preview even when a manual hold is created and released between reads', async () => {
  const { owner, a, pinned, simulate } = await setup(false)
  const command = await simulate()
  const same = {
    id: pinned,
    reviewer: a.id,
    version: 1,
    revision: 3,
    start: early,
  }
  const reserved = await owner.call('reserve', same)
  const released = await owner.call('release', {
    ...same,
    booking: reserved.slots[0].booking,
  })
  expect(released.slots).toEqual([])
  await expect(owner.call('applySop', command)).rejects.toThrow('STALE_VERSION')
  expect((await owner.call('state')).slots).toEqual([])
  expect((await owner.call('applySop', await simulate())).slots).toHaveLength(2)
}, 20000)

it('allows only the unsigned secondary to decline before the exact start', async () => {
  const { owner, primary, secondary, applied, sign } = await paired()
  for (const user of [owner, primary])
    await expect(user.call('declinePair', sign)).rejects.toThrow('FORBIDDEN')
  await expect(
    secondary.call('declinePair', { ...sign, actorId: primary.id }),
  ).rejects.toThrow('UNAUTHORIZED')
  for (const fields of [{ id: '' }, { booking: null }, { reason: 'Private' }])
    await expect(
      secondary.call('declinePair', { ...sign, ...fields }),
    ).rejects.toThrow('INVALID_INPUT')
  await expect(
    secondary.call('declinePair', { ...sign, booking: '0'.repeat(32) }),
  ).rejects.toThrow('STALE_VERSION')
  expect(await owner.call('state')).toEqual(applied)
  vi.mocked(Date.now).mockReturnValue(late)
  await expect(secondary.call('declinePair', sign)).rejects.toThrow(
    'INVALID_STATE',
  )
  const current = await owner.call('state')
  expect(current.pairs).toEqual(applied.pairs)
  expect(current).not.toHaveProperty('pairDeclines')
  expect(current.audit).toEqual(applied.audit)
  expect((await primary.call('state')).slotNotices ?? []).toEqual([])
}, 20000)

it('keeps a signed review intact when a stale tab tries to decline it', async () => {
  const { owner, primary, secondary, sign, verify } = await paired()
  await secondary.call('cosign', sign)
  const signed = await owner.call('state')
  await expect(secondary.call('declinePair', sign)).rejects.toThrow(
    'INVALID_STATE',
  )
  expect(await owner.call('state')).toEqual(signed)
  expect((await primary.call('state')).slotNotices ?? []).toEqual([])
  await primary.call('verify', verify)
}, 20000)

it('releases both seats once, notifies only the primary and exposes a minimal decline only to the owner', async () => {
  const {
    owner,
    primary,
    secondary,
    sign,
    ticket,
    applied,
    simulate,
    create,
    p,
    q,
    verify,
  } = await paired()
  const old = await simulate()
  vi.mocked(Date.now).mockReturnValue(late - 1)
  const declined = await secondary.call('declinePair', sign)
  expect(declined.cosignTasks ?? []).toEqual([])
  expect(declined.slotNotices ?? []).toEqual([])
  expect(declined).not.toHaveProperty('pairDeclines')
  expect(JSON.stringify(declined)).not.toContain(sign.booking)
  const state = await owner.call('state')
  expect(state.items).toEqual(applied.items)
  expect(state.slots.some((s) => s.item === ticket)).toBe(false)
  expect(state.pairs).toEqual([{ item: ticket, cosigned: false }])
  expect(state.pairDeclines).toEqual([{ item: ticket, start: late }])
  expect(state.audit.filter((e) => e.action === 'declinePair')).toEqual([
    {
      at: expect.any(String),
      actor: 'reviewer',
      action: 'declinePair',
      target: ticket,
    },
  ])
  expect(state.declinedSlots ?? []).toEqual([])
  expect(state.slotNotices ?? []).toEqual([])
  expect(
    state.projects
      .find((p) => p.id === q)!
      .sopQueue!.find((r) => r.id === ticket)!.schedule?.pair,
  ).toBeNull()
  const notice = await primary.call('state')
  expect(notice.slotNotices).toEqual([
    { id: expect.stringMatching(/^[0-9a-f]{32}$/), start: late },
  ])
  expect(notice).not.toHaveProperty('pairDeclines')
  expect(notice.pairs).toEqual([{ item: ticket, cosigned: false }])
  expect(JSON.stringify(notice)).not.toContain(secondary.id)
  await expect(secondary.call('declinePair', sign)).rejects.toThrow(
    'STALE_VERSION',
  )
  await expect(secondary.call('cosign', sign)).rejects.toThrow('STALE_VERSION')
  await expect(primary.call('verify', verify)).rejects.toThrow('INVALID_STATE')
  await expect(owner.call('applySop', old)).rejects.toThrow('STALE_VERSION')
  expect((await primary.call('state')).slotNotices).toEqual(notice.slotNotices)
  expect((await secondary.call('state')).slotNotices ?? []).toEqual([])
  // The refusal does not block either reviewer from an unrelated ticket.
  for (const user of [primary, secondary]) {
    const id = await create(
      p,
      'Unrelated ' + (user === primary ? 'one' : 'two'),
      50,
    )
    const assigned = await owner.call('assignReviewer', {
      id,
      version: 1,
      revision: 2,
      reviewer: user.id,
    })
    const saved = await owner.call('reserve', {
      ...ref(assigned, id),
      reviewer: user.id,
      start: late,
    })
    expect(saved.slots.find((s) => s.item === id)).toMatchObject({
      reviewer: user.id,
      start: late,
    })
  }
  vi.mocked(Date.now).mockReturnValue(late)
  expect(await owner.call('state')).not.toHaveProperty('pairDeclines')
}, 20000)

it('keeps the refusal across reassignment and permits a different secondary in the same slot', async () => {
  const { owner, primary, secondary, ticket, q, sign, simulate } =
    await paired()
  const stale = await simulate()
  await secondary.call('declinePair', sign)
  await expect(owner.call('applySop', stale)).rejects.toThrow('STALE_VERSION')
  const state = await owner.call('state')
  const assigned = await owner.call('assignReviewer', {
    ...ref(state, ticket),
    reviewer: secondary.id,
  })
  expect(assigned.pairDeclines).toEqual(state.pairDeclines)
  await expect(
    owner.call('reserve', {
      ...ref(assigned, ticket),
      reviewer: secondary.id,
      start: late,
    }),
  ).rejects.toThrow('CONFLICT')
  const third = await account(
    'Backup',
    (await owner.call('invite', { role: 'reviewer' })).invite,
  )
  const revision = assigned.projects.find((p) => p.id === q)!.revision
  if (revision === undefined) throw Error('Missing owner project revision')
  await owner.call('setProjectMember', {
    projectId: q,
    uid: third.id,
    revision,
    enabled: true,
  })
  await owner.call('setAuthority', {
    projectId: q,
    uid: third.id,
    role: 'write',
    revision: revision + 1,
    limit: 200,
    expires: late + 1800000,
  })
  await third.call('setAvailability', { revision: 0, starts: [late] })
  const refused = (await owner.call('simulateSop', rules)).sopPlan!
  for (const plan of [refused.before, refused.after])
    expect(plan.assignments.some((r) => r.id === ticket)).toBe(false)
  const restored = await owner.call('assignReviewer', {
    ...ref(assigned, ticket),
    reviewer: primary.id,
  })
  expect(restored.pairDeclines).toEqual(state.pairDeclines)
  const replacement = await owner.call('applySop', await simulate('before'))
  const hold = replacement.slots.find((s) => s.item === ticket)!
  expect(hold).toMatchObject({
    reviewer: primary.id,
    secondary: third.id,
    start: late,
  })
  expect(hold.booking).not.toBe(sign.booking)
  expect(replacement.pairDeclines).toEqual(state.pairDeclines)
  const pending = await third.call('state')
  expect(pending).not.toHaveProperty('pairDeclines')
  expect(pending.cosignTasks![0].booking).toBe(hold.booking)
  expect((await secondary.call('state')).cosignTasks ?? []).toEqual([])
  // Two different refusals of the same start expose only one owner row.
  await third.call('declinePair', { id: ticket, booking: hold.booking })
  const refusedAgain = await owner.call('simulateSop', rules)
  expect(refusedAgain.pairDeclines).toEqual([{ item: ticket, start: late }])
  expect(
    refusedAgain.sopPlan!.after.assignments.some((r) => r.id === ticket),
  ).toBe(false)
  const later = late + 1800000
  for (const user of [primary, secondary])
    await user.call('setAvailability', { revision: 1, starts: [late, later] })
  const rescheduled = await owner.call('applySop', await simulate())
  const next = rescheduled.slots.find((s) => s.item === ticket)!
  expect(next).toMatchObject({ secondary: secondary.id, start: later })
  await expect(secondary.call('declinePair', sign)).rejects.toThrow(
    'STALE_VERSION',
  )
  await secondary.call('cosign', { id: ticket, booking: next.booking })
  await primary.call('verify', {
    ...ref(rescheduled, ticket),
    booking: next.booking,
  })
  expect(await owner.call('state')).not.toHaveProperty('pairDeclines')
}, 20000)
