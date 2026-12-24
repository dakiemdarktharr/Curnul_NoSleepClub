import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { execute } from '../server/service'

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
    before: empty,
    after: empty,
  })
  expect(await peer.call('state')).not.toHaveProperty('sopPlan')
}, 15000)

it('simulates both thresholds over shared capacity without persisting assignments, rules or audit events', async () => {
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
        expires: late + 1800000,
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
  await owner.call('reserve', { ...assignment, revision: 3, start: early })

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
  expect((await owner.call('state')).slots).toEqual([])
  const repaired = (await owner.call('simulateSop', rules)).sopPlan!
  expect(repaired.after.assignments.map((r) => r.id)).toEqual([ticket])
  expect(repaired.after.assignments[0].start).toBe(early)
}, 20000)
