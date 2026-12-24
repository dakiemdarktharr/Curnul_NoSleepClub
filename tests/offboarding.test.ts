import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { execute } from '../server/service'
import { assess } from '../server/assessment'
import { cases, caseRevision } from '../server/cases'
import { memberGuard } from './memberGuard'
import { issueStatus, checkStatus } from '../server/statusPass'
import type { WorkspaceData } from '../shared/session'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'curnul-offboarding-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function account(name: string, input: object, password = randomUUID()) {
  const { body, cookie } = await execute({ ...input, name, password }, '', dir)
  if (!body.ok || !cookie || !body.workspace)
    throw Error('Authentication failed')
  const { actor, sessionTag, code } = body.workspace
  async function call(action: string, fields: object = {}) {
    const result = await execute(
      { action, actorId: actor.id, sessionTag, ...fields },
      cookie,
      dir,
    )
    if (!result.body.ok) throw Error(result.body.error)
    if (!result.body.workspace) throw Error('Missing workspace')
    return { ...result.body.workspace, invite: result.body.invite }
  }
  return {
    actor,
    call,
    state: () => call('state'),
    login: (): ReturnType<typeof account> =>
      account(name, { action: 'login', code }, password),
  }
}

type Account = Awaited<ReturnType<typeof account>>
const item = (w: WorkspaceData, id: string) =>
  w.items.find((row) => row.id === id)!
function ref(w: WorkspaceData, id: string) {
  const current = item(w, id)
  return { id, version: current.version, revision: current.history.length }
}

async function team(role: 'member' | 'reviewer') {
  const owner = await account('Owner', {
    action: 'register',
    organization: 'Synthetic',
  })
  const add = async (name: string, role: string) => {
    const { invite } = await owner.call('invite', { role })
    return account(name, { action: 'join', invite })
  }
  const author = await add('Author', role)
  async function contribute(
    source: string,
    actions: string[],
    user: Account = author,
  ) {
    let view = await user.call('create', {
      title: source,
      source,
      role: 'test',
      evidence: 'Synthetic only',
      requestId: randomUUID(),
    })
    const id = view.items.find((i) => i.source === source)!.id
    for (const action of ['verify', ...actions]) {
      const actor = ['verify', 'grant'].includes(action) ? owner : user
      view = await actor.call(action, ref(view, id))
    }
    return id
  }
  return { owner, add, author, contribute, id: author.actor.id }
}

function expectCleared(
  before: WorkspaceData,
  after: WorkspaceData,
  id: string,
) {
  const prior = item(before, id)
  expect(item(after, id)).toMatchObject({
    ...prior,
    granted: false,
    confirmed: false,
    shared: false,
    updated: expect.any(String),
    history: [
      ...prior.history,
      {
        actor: 'Owner',
        action: 'workspaceAccess',
        note: '',
        version: prior.version,
        at: expect.any(String),
      },
    ],
  })
}

const publish = ['grant', 'confirm', 'share']

it.each(['member', 'reviewer'] as const)(
  'clears all active publication permissions on %s downgrade without restoring them on promotion',
  async (role) => {
    const { owner, author, id, add, contribute } = await team(role)
    const peer = await add('Peer', 'member')
    const observer = await add('Observer', 'viewer')
    const secondSession = await author.login()
    const shared = await contribute('Shared', publish)
    const privateOnly = await contribute('Private', ['grant', 'confirm'])
    const granted = await contribute('Granted', ['grant'])
    const confirmed = await contribute('Confirmed', ['confirm'])
    const plain = await contribute('Verified only', [])
    const other = await contribute('Unrelated', publish, peer)
    const download = {
      ...ref(await author.state(), privateOnly),
      requestId: randomUUID(),
    }
    const exported = await author.call('export', download)
    const db = new DatabaseSync(join(dir, exported.code + '.sqlite'))
    try {
      const { token } = issueStatus(db, author.actor, {
        ...ref(exported, shared),
        pilotRevision: 0,
      })
      const peerPass = issueStatus(db, peer.actor, {
        ...ref(await peer.state(), other),
        pilotRevision: 0,
      })
      expect(checkStatus(db, observer.actor, token)?.credential.name).toBe(
        'Author',
      )
      const before = await owner.state()
      const selection = [ref(before, privateOnly)]
      const demoted = await owner.call('setRole', {
        id,
        expectedRole: role,
        expectedAccess: before.memberAccess![id],
        role: 'viewer',
      })
      for (const key of [shared, privateOnly, granted, confirmed])
        expectCleared(before, demoted, key)
      for (const key of [plain, other])
        expect(item(demoted, key)).toEqual(item(before, key))
      expect(checkStatus(db, observer.actor, token)).toBeNull()
      expect(db.prepare('SELECT item FROM status_passes').all()).toEqual([
        { item: other },
      ])
      expect(
        checkStatus(db, observer.actor, peerPass.token)?.credential.name,
      ).toBe('Peer')
      expect((await observer.state()).credentials).toEqual([
        { name: 'Peer', role: 'test', version: 1 },
      ])
      expect(item(await peer.state(), other)).toEqual(item(before, other))
      for (const session of [author, secondSession])
        await expect(session.call('export', download)).rejects.toThrow(
          'UNAUTHORIZED',
        )
      const viewer = await author.login()
      expect((await viewer.state()).items).toEqual([])
      await expect(owner.call('grant', ref(demoted, shared))).rejects.toThrow(
        'FORBIDDEN',
      )
      const promoted = await owner.call('setRole', {
        id,
        expectedRole: 'viewer',
        expectedAccess: demoted.memberAccess![id],
        role,
      })
      expect(promoted.items).toEqual(demoted.items)
      await expect(viewer.call('profile')).rejects.toThrow('UNAUTHORIZED')
      const returned = await author.login()
      await expect(returned.call('export', download)).rejects.toThrow(
        'CONFLICT',
      )
      await expect(returned.call('wallet', { selection })).rejects.toThrow(
        'STALE_VERSION',
      )
      await expect(
        returned.call('wallet', { selection: [ref(promoted, privateOnly)] }),
      ).rejects.toThrow('INVALID_STATE')
      await expect(
        returned.call('share', ref(promoted, shared)),
      ).rejects.toThrow('INVALID_STATE')
      const profile = await returned.call('profile')
      expect(
        profile.activity?.some(
          (event) => event.verified || event.action === 'workspaceAccess',
        ),
      ).toBe(false)
      const fresh = await owner.call('grant', ref(promoted, shared))
      await expect(returned.call('export', ref(fresh, shared))).rejects.toThrow(
        'INVALID_STATE',
      )
      const signed = await returned.call('confirm', ref(fresh, shared))
      expect((await observer.state()).credentials).toHaveLength(1)
      await returned.call('share', ref(signed, shared))
      expect((await observer.state()).credentials).toHaveLength(2)
      expect(checkStatus(db, observer.actor, token)).toBeNull()
      const restored = await owner.call('grant', ref(promoted, privateOnly))
      const ready = await returned.call('confirm', ref(restored, privateOnly))
      await expect(returned.call('export', download)).rejects.toThrow(
        'CONFLICT',
      )
      await returned.call('export', ref(ready, privateOnly))
    } finally {
      db.close()
    }
  },
  30000,
)

it('rejects stale and malformed role expectations without mutating sessions, credentials or schedules', async () => {
  const { owner, author, id, contribute } = await team('member')
  const key = await contribute('Private', ['grant', 'confirm'])
  await author.call('setAvailability', { revision: 0, starts: [] })
  const before = await owner.state()
  for (const action of ['setRole', 'remove']) {
    const fields = action === 'remove' ? { id } : { id, role: 'viewer' }
    const expectedAccess = before.memberAccess![id]
    await expect(owner.call(action, fields)).rejects.toThrow('STALE_VERSION')
    await expect(
      owner.call(action, { ...fields, expectedAccess }),
    ).rejects.toThrow('STALE_VERSION')
    await expect(
      owner.call(action, { ...fields, expectedRole: 'member' }),
    ).rejects.toThrow('STALE_VERSION')
    for (const expectedAccess of [
      null,
      1,
      'invalid',
      'F'.repeat(64),
      [before.memberAccess![id]],
    ])
      await expect(
        owner.call(action, {
          ...fields,
          expectedRole: 'member',
          expectedAccess,
        }),
      ).rejects.toThrow('INVALID_INPUT')
    const guard = { ...fields, expectedRole: 'member', expectedAccess }
    for (const id of [null, 1, '', [fields.id], ' ' + fields.id])
      await expect(owner.call(action, { ...guard, id })).rejects.toThrow(
        'INVALID_INPUT',
      )
    if (action === 'setRole')
      for (const role of [null, 'owner', ['viewer'], 1])
        await expect(owner.call(action, { ...guard, role })).rejects.toThrow(
          'INVALID_INPUT',
        )
    await expect(
      owner.call(action, { ...guard, expectedAccess: 'f'.repeat(64) }),
    ).rejects.toThrow('STALE_VERSION')
    await expect(author.call(action, fields)).rejects.toThrow('FORBIDDEN')
    await expect(
      owner.call(action, { ...fields, id: owner.actor.id }),
    ).rejects.toThrow('FORBIDDEN')
    await expect(
      owner.call(action, {
        ...fields,
        expectedRole: 'reviewer',
        expectedAccess,
      }),
    ).rejects.toThrow('STALE_VERSION')
    for (const expectedRole of ['owner', 'unknown', null, 1, ['member']])
      await expect(
        owner.call(action, { ...fields, expectedRole, expectedAccess }),
      ).rejects.toThrow('INVALID_INPUT')
  }
  const after = await owner.state()
  expect(after.items).toEqual(before.items)
  expect(after.audit).toEqual(before.audit)
  expect(after.memberAccess).toEqual(before.memberAccess)
  expect(after.availability).toEqual(before.availability)
  expect(item(await author.state(), key).granted).toBe(true)
  const promoted = await owner.call('setRole', {
    id,
    role: 'reviewer',
    expectedRole: 'member',
    expectedAccess: before.memberAccess![id],
  })
  expect(promoted.items).toEqual(before.items)
  await expect(
    owner.call('remove', {
      id,
      expectedRole: 'member',
      expectedAccess: before.memberAccess![id],
    }),
  ).rejects.toThrow('STALE_VERSION')
  const reviewer = await author.login()
  expect(reviewer.actor.role).toBe('reviewer')
  const removed = await owner.call('remove', {
    id,
    expectedRole: 'reviewer',
    expectedAccess: promoted.memberAccess![id],
  })
  expect(removed.memberAccess?.[id]).toBeUndefined()
  expectCleared(before, removed, key)
  await expect(reviewer.call('profile')).rejects.toThrow('UNAUTHORIZED')
  await expect(owner.call('setRole', { id, role: 'member' })).rejects.toThrow(
    'FORBIDDEN',
  )
}, 15000)

it('removes publication rights atomically with membership, sessions and declared availability', async () => {
  const { owner, author, id, contribute } = await team('reviewer')
  const shared = await contribute('Shared', publish)
  const confirmed = await contribute('Confirmation only', ['confirm'])
  await author.call('setAvailability', { revision: 0, starts: [] })
  await author.call('setAvailability', { revision: 1, manual: true })
  const before = await owner.state()
  const db = new DatabaseSync(join(dir, before.code + '.sqlite'))
  try {
    db.exec(`CREATE TRIGGER fail_offboarding BEFORE INSERT ON work_history
      WHEN json_extract(NEW.event,'$.action')='workspaceAccess'
        AND EXISTS(SELECT 1 FROM work_history WHERE json_extract(event,'$.action')='workspaceAccess')
      BEGIN SELECT RAISE(ABORT,'offboarding history failure'); END`)
    const guard = {
      id,
      expectedRole: 'reviewer',
      expectedAccess: before.memberAccess![id],
    }
    await expect(owner.call('remove', guard)).rejects.toThrow(
      'offboarding history failure',
    )
    const same = await owner.state()
    expect(same.memberAccess).toEqual(before.memberAccess)
    expect(same.items).toEqual(before.items)
    expect(same.members).toEqual(before.members)
    expect(same.audit).toEqual(before.audit)
    expect((await author.state()).availability).toEqual(before.availability)
    db.exec('DROP TRIGGER fail_offboarding')
    const removed = await owner.call('remove', guard)
    expectCleared(before, removed, shared)
    expectCleared(before, removed, confirmed)
    expect(
      db.prepare('SELECT * FROM review_availability WHERE uid=?').get(id),
    ).toBeUndefined()
    await expect(author.call('profile')).rejects.toThrow('UNAUTHORIZED')
  } finally {
    db.close()
  }
}, 15000)

it('clears unsafe legacy viewer permissions on promotion while preserving verified work', async () => {
  const { owner, author, id, contribute } = await team('member')
  const privateOnly = await contribute('Legacy private', ['grant', 'confirm'])
  const partial = await contribute('Legacy grant', ['grant'])
  const before = await owner.state()
  const db = new DatabaseSync(join(dir, before.code + '.sqlite'))
  try {
    db.prepare("UPDATE accounts SET role='viewer' WHERE id=?").run(id)
    db.exec(`CREATE TABLE review_availability (
      uid TEXT PRIMARY KEY, revision INTEGER NOT NULL,
      checked_at INTEGER NOT NULL, starts TEXT NOT NULL
    ) STRICT`)
    const start = (Math.floor(Date.now() / 1800000) + 2) * 1800000
    db.prepare('INSERT INTO review_availability VALUES(?,?,?,?)').run(
      id,
      9,
      Date.now(),
      JSON.stringify([start]),
    )
  } finally {
    db.close()
  }
  const promoted = await owner.call('setRole', {
    id,
    expectedRole: 'viewer',
    expectedAccess: (await owner.state()).memberAccess![id],
    role: 'member',
  })
  for (const key of [privateOnly, partial]) expectCleared(before, promoted, key)
  const returned = await author.login()
  expect((await returned.state()).availability).toEqual([
    { uid: id, revision: 10, starts: [], checkedAt: 0 },
  ])
  await expect(
    returned.call('export', ref(promoted, privateOnly)),
  ).rejects.toThrow('INVALID_STATE')
}, 15000)

it('keeps membership guards private and rejects stale commands after a role round trip', async () => {
  const { owner, author, add, id } = await team('member')
  const observer = await add('Observer', 'viewer')
  const before = await owner.state()
  const access = before.memberAccess!
  expect(Object.keys(access).sort()).toEqual([id, observer.actor.id].sort())
  for (const actor of [author, observer]) {
    const view = await actor.state()
    expect(view).not.toHaveProperty('memberAccess')
    expect(access[actor.actor.id]).toMatch(/^[a-f0-9]{64}$/)
    expect(JSON.stringify(view)).not.toContain(access[id])
  }
  expect((await owner.state()).memberAccess).toEqual(access)
  const original = { id, expectedRole: 'member', expectedAccess: access[id] }
  const promoted = await owner.call('setRole', {
    ...original,
    role: 'reviewer',
  })
  const restored = await owner.call('setRole', {
    id,
    role: 'member',
    expectedRole: 'reviewer',
    expectedAccess: promoted.memberAccess![id],
  })
  expect(restored.memberAccess![id]).not.toBe(access[id])
  expect(restored.memberAccess![observer.actor.id]).toBe(
    access[observer.actor.id],
  )
  await expect(owner.call('remove', original)).rejects.toThrow('STALE_VERSION')
  await expect(
    owner.call('setRole', { ...original, role: 'viewer' }),
  ).rejects.toThrow('STALE_VERSION')
  expect((await author.login()).actor.role).toBe('member')
  expect((await owner.state()).memberAccess).toEqual(restored.memberAccess)
  // Simulate an identity correction after the owner reviewed this name.
  const db = new DatabaseSync(join(dir, restored.code + '.sqlite'))
  try {
    db.prepare('UPDATE accounts SET name=?,normalized=? WHERE id=?').run(
      'Updated name',
      'updated name',
      id,
    )
  } finally {
    db.close()
  }
  await expect(
    owner.call('remove', {
      ...original,
      expectedAccess: restored.memberAccess![id],
    }),
  ).rejects.toThrow('STALE_VERSION')
  const corrected = await owner.state()
  expect(corrected.memberAccess![id]).not.toBe(restored.memberAccess![id])
  expect(corrected.memberAccess![observer.actor.id]).toBe(
    access[observer.actor.id],
  )
}, 15000)

it('invalidates an owner preview on work, assignment, booking, availability and project changes at the same role', async () => {
  const { owner, author, id, contribute } = await team('reviewer')
  let preview = await owner.state()
  const changed = async () => {
    const next = await owner.state()
    const old = {
      id,
      expectedRole: 'reviewer',
      expectedAccess: preview.memberAccess![id],
    }
    expect(next.memberAccess![id]).not.toBe(old.expectedAccess)
    await expect(owner.call('remove', old)).rejects.toThrow('STALE_VERSION')
    await expect(
      owner.call('setRole', { ...old, role: 'viewer' }),
    ).rejects.toThrow('STALE_VERSION')
    expect((await owner.state()).memberAccess).toEqual(next.memberAccess)
    preview = next
  }
  const key = await contribute('Authored record', [])
  await changed()
  await owner.call('grant', ref(preview, key))
  await changed()
  const start = (Math.floor(Date.now() / 1800000) + 2) * 1800000
  await author.call('setAvailability', { revision: 0, starts: [start] })
  await changed()
  const created = await owner.call('create', {
    title: 'Review',
    source: 'Separate',
    evidence: 'Sample',
    role: 'test',
  })
  const target = created.items.find((row) => row.title === 'Review')!.id
  await owner.call('assignReviewer', { ...ref(created, target), reviewer: id })
  await changed()
  await owner.call('reserve', { ...ref(preview, target), reviewer: id, start })
  await changed()
  await author.call('replySlot', {
    id: target,
    booking: preview.slots[0].booking,
    expected: 'pending',
    response: 'accepted',
  })
  await changed()
  const project = await owner.call('createProject', { name: 'Private' })
  await owner.call('setProjectMember', {
    projectId: project.projects[0].id,
    uid: id,
    enabled: true,
    revision: 1,
  })
  await changed()
  const done = await owner.call('remove', {
    id,
    expectedRole: 'reviewer',
    expectedAccess: preview.memberAccess![id],
  })
  expect(done.memberAccess?.[id]).toBeUndefined()
  expect(done.slots).toEqual([])
  expect(done.projects[0].memberIds).not.toContain(id)
}, 20000)

// The same stale response must apply to the reviewer who acted and a
// reviewer with no involvement. A difference would reveal a blind vote.
async function staleReviewers(
  owner: Account,
  before: WorkspaceData,
  current: WorkspaceData,
  reviewers: Account[],
  member: Account,
) {
  const uid = member.actor.id
  expect(current.memberAccess![uid]).toBe(before.memberAccess![uid])
  for (const { actor } of reviewers) {
    const guard = memberGuard(before, actor.id)
    expect(current.memberAccess![actor.id]).not.toBe(guard.expectedAccess)
    await expect(owner.call('remove', guard)).rejects.toThrow('STALE_VERSION')
    await expect(
      owner.call('setRole', { ...guard, role: 'member' }),
    ).rejects.toThrow('STALE_VERSION')
  }
  const after = await owner.state()
  expect(after.memberAccess).toEqual(current.memberAccess)
  expect(after.members).toEqual(current.members)
  expect(after.audit).toEqual(current.audit)
  expect(after.reviewImpact).toEqual(current.reviewImpact)
  expect(after.pilotReview).toEqual(current.pilotReview)
}

it('invalidates all reviewer previews on blind votes and their withdrawal without identifying participants', async () => {
  const { owner, add, author, id } = await team('reviewer')
  const peer = await add('Peer', 'reviewer')
  const member = await add('Member', 'member')
  const before = await owner.state()
  expect(before).not.toHaveProperty('reviewImpact')
  const vote = {
    id: cases[0].id,
    caseRevision: (await author.call('assessment')).assessment!.caseRevision,
    decision: 'changed',
    clause: 1,
  }
  const own = await author.call('labelCase', vote)
  expect(own).not.toHaveProperty('reviewImpact')
  const first = await owner.state()
  expect(first.reviewImpact).toEqual({ unlockedVotes: 1, activeClaims: 0 })
  expect(first.audit).toEqual(before.audit)
  await staleReviewers(owner, before, first, [author, peer], member)
  expect((await author.call('assessment')).assessment!.cases[0].own).toEqual({
    decision: 'changed',
    clause: 1,
  })
  expect(await member.state()).not.toHaveProperty('reviewImpact')
  expect(await peer.state()).not.toHaveProperty('reviewImpact')
  await peer.call('labelCase', { ...vote, clause: 2 })
  const second = await owner.state()
  expect(second.reviewImpact).toEqual({ unlockedVotes: 2, activeClaims: 0 })
  const demoted = await owner.call('setRole', {
    ...memberGuard(second, id),
    role: 'member',
  })
  // The total is back to one, but the vote now belongs to another person.
  expect(demoted.reviewImpact).toEqual(first.reviewImpact)
  await staleReviewers(owner, second, demoted, [peer], member)
  await staleReviewers(owner, first, demoted, [peer], member)
  const removed = await owner.call(
    'remove',
    memberGuard(demoted, peer.actor.id),
  )
  expect(removed).not.toHaveProperty('reviewImpact')
  expect((await owner.call('assessment')).assessment!.cases[0].votes).toBe(0)
  expect(
    (await owner.call('remove', memberGuard(before, member.actor.id)))
      .memberAccess?.[member.actor.id],
  ).toBeUndefined()
}, 20000)

it('refreshes reviewer previews on label lock, active claims, completion and abandonment', async () => {
  const { owner, add, author, id } = await team('reviewer')
  const peer = await add('Peer', 'reviewer')
  const member = await add('Member', 'member')
  const db = new DatabaseSync(join(dir, (await owner.state()).code + '.sqlite'))
  const label = { decision: 'changed', clause: 1 }
  try {
    db.exec('BEGIN IMMEDIATE')
    for (const c of cases)
      for (const actor of [author.actor, owner.actor])
        assess(db, actor, {
          action: 'labelCase',
          id: c.id,
          caseRevision,
          ...label,
        })
    db.exec('COMMIT')
  } finally {
    db.close()
  }
  const before = await owner.state()
  expect(before.reviewImpact).toEqual({ unlockedVotes: 60, activeClaims: 0 })
  const locked = await owner.call('lockCases', {
    caseRevision: (await owner.call('assessment')).assessment!.caseRevision,
  })
  expect(locked).not.toHaveProperty('reviewImpact')
  await staleReviewers(owner, before, locked, [author, peer], member)
  const trialRevision = (await owner.call('trialState')).trial!.revision
  const released = await owner.call('releaseTrials', { trialRevision })
  const request = { trialRevision, releasedAt: released.trial!.releasedAt }
  const claimed = await peer.call('startTrial', { ...request, sequence: 0 })
  expect(claimed).not.toHaveProperty('reviewImpact')
  const token = claimed.trial!.task!.token
  const active = await owner.state()
  expect(active.reviewImpact).toEqual({ unlockedVotes: 0, activeClaims: 1 })
  await staleReviewers(owner, released, active, [author, peer], member)
  expect((await peer.call('trialState')).trial!.task!.token).toBe(token)
  await peer.call('submitTrial', { token, trialRevision, ...label })
  const closed = await owner.state()
  expect(closed).not.toHaveProperty('reviewImpact')
  await staleReviewers(owner, active, closed, [author, peer], member)
  await peer.call('startTrial', { ...request, sequence: 1 })
  const next = await owner.state()
  expect(next.reviewImpact).toEqual(active.reviewImpact)
  await staleReviewers(owner, active, next, [author, peer], member)
  const removed = await owner.call('remove', memberGuard(next, peer.actor.id))
  expect(removed).not.toHaveProperty('reviewImpact')
  await staleReviewers(owner, next, removed, [author], member)
  const demoted = await owner.call('setRole', {
    ...memberGuard(removed, id),
    role: 'member',
  })
  expect(demoted).not.toHaveProperty('reviewImpact')
  const report = await owner.call('trialState')
  expect(report.trial).toMatchObject({ pending: 0, completed: 1 })
  expect(report.assessment!.locked).toBe(true)
  const replacement = await add('Replacement', 'reviewer')
  await replacement.call('startTrial', { ...request, sequence: 0 })
  const resumed = await owner.state()
  expect(resumed.reviewImpact).toEqual(active.reviewImpact)
  const stopped = await owner.call('stopTrials', { ...request, reason: 'privacy' })
  expect(stopped).not.toHaveProperty('reviewImpact')
  await staleReviewers(owner, resumed, stopped, [replacement], member)
}, 20000)

it('requires a fresh reviewer preview before changing a pilot roster or canceling its pending request', async () => {
  const { owner, add, author, id } = await team('reviewer')
  const peer = await add('Peer', 'reviewer')
  const member = await add('Member', 'member')
  const before = await owner.state()
  const locked = await owner.call('setPilot', { locked: true, revision: 0 })
  await staleReviewers(owner, before, locked, [author, peer], member)
  const pending = await owner.call('pilotDecision', {
    decision: 'request',
    revision: 1,
  })
  expect(pending.pilotReview).toEqual({
    eligible: 2,
    pendingUntil: expect.any(Number),
  })
  await staleReviewers(owner, locked, pending, [author, peer], member)
  expect((await author.state()).pilotReview).toEqual(pending.pilotReview)
  const removed = await owner.call('remove', memberGuard(pending, id))
  expect(removed.pilotReview).toEqual({ eligible: 1, pendingUntil: null })
  await staleReviewers(owner, pending, removed, [peer], member)
  const done = await owner.call('setRole', {
    ...memberGuard(removed, peer.actor.id),
    role: 'member',
  })
  expect(done.pilotReview).toEqual({ eligible: 0, pendingUntil: null })
}, 20000)
