import { memberGuard } from './memberGuard'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { execute } from '../server/service'

const now = Date.UTC(2027, 0, 1)
const day = 86_400_000
let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pilot-review-'))
  vi.spyOn(Date, 'now').mockReturnValue(now)
})
afterEach(async () => {
  vi.restoreAllMocks()
  await rm(dir, { recursive: true, force: true })
})

async function account(name: string, fields: object, password = randomUUID()) {
  const { cookie, body } = await execute({ ...fields, name, password }, '', dir)
  if (!cookie || !body.ok || !body.workspace)
    throw Error('Authentication failed')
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
  return {
    id: actor.id,
    call,
    state: () => call('state'),
    decide: (decision: string, revision: number) =>
      call('pilotDecision', { decision, revision }),
    login: (): ReturnType<typeof account> =>
      account(name, { action: 'login', code }, password),
  }
}

async function team() {
  const owner = await account('Owner', {
    action: 'register',
    organization: 'Pilot tests',
  })
  const add = async (name: string, role = 'reviewer') => {
    const { invite } = await owner.call('invite', { role })
    return account(name, { action: 'join', invite })
  }
  const lock = (revision = 0, locked = true) =>
    owner.call('setPilot', { revision, locked })
  return { owner, add, lock }
}

it('requires an independent reviewer to unlock and never reinstates earlier grants or sharing', async () => {
  const { owner, add, lock } = await team()
  const member = await add('Author', 'member')
  const reviewer = await add('Reviewer')
  const viewer = await add('Viewer', 'viewer')
  const { items } = await member.call('create', {
    title: 'Synthetic outcome',
    role: 'test',
    source: 'Fixture',
    evidence: 'Synthetic only',
  })
  const ref = { id: items[0].id, version: 1 }
  await owner.call('verify', { ...ref, revision: 1 })
  await member.call('confirm', { ...ref, revision: 2 })
  await owner.call('grant', { ...ref, revision: 3 })
  await member.call('share', { ...ref, revision: 4 })
  expect((await viewer.state()).credentials).toHaveLength(1)
  const locked = await owner.call('setPilot', {
    locked: true,
    revision: 0,
    requireReview: false,
  })
  expect(locked.items[0].history).toHaveLength(6)
  expect(locked.pilotReview).toEqual({ eligible: 1, pendingUntil: null })
  expect(locked.items[0]).toMatchObject({
    confirmed: true,
    shared: false,
    granted: false,
  })
  await expect(lock(1, false)).rejects.toThrow('FORBIDDEN')
  await expect(reviewer.decide('request', 1)).rejects.toThrow('FORBIDDEN')
  const pending = await owner.decide('request', 1)
  expect(pending.pilot).toEqual({ locked: true, revision: 2 })
  expect(pending.pilotReview).toEqual({ eligible: 1, pendingUntil: now + day })
  expect((await reviewer.state()).pilotReview).toEqual(pending.pilotReview)
  for (const actor of [member, viewer]) {
    expect((await actor.state()).pilotReview).toBeUndefined()
    await expect(actor.decide('approve', 2)).rejects.toThrow('FORBIDDEN')
  }
  await expect(owner.decide('approve', 2)).rejects.toThrow('FORBIDDEN')
  await expect(reviewer.decide('cancel', 2)).rejects.toThrow('FORBIDDEN')
  await expect(
    reviewer.call('pilotDecision', {
      actorId: owner.id,
      decision: 'approve',
      revision: 2,
    }),
  ).rejects.toThrow('UNAUTHORIZED')
  await expect(
    owner.call('grant', { ...ref, revision: 6, pilotRevision: 2 }),
  ).rejects.toThrow('PILOT_LOCKED')
  const approved = await reviewer.decide('approve', 2)
  expect(approved.pilot).toEqual({ locked: false, revision: 3 })
  expect(approved.pilotReview).toBeUndefined()
  const after = await owner.state()
  expect(after.pilotReview).toBeUndefined()
  expect(after.items).toEqual(locked.items)
  expect((await viewer.state()).credentials).toEqual([])
  await expect(
    owner.call('grant', { ...ref, revision: 6, pilotRevision: 0 }),
  ).rejects.toThrow('STALE_VERSION')
  await owner.call('grant', { ...ref, revision: 6, pilotRevision: 3 })
  expect((await viewer.state()).credentials).toEqual([])
  await member.call('share', { ...ref, revision: 7, pilotRevision: 3 })
  expect((await viewer.state()).credentials).toHaveLength(1)
})

it('invalidates stale approvals on cancellation and decline and rejects malformed commands', async () => {
  const { owner, add, lock } = await team()
  const first = await add('First')
  const second = await add('Second')
  await lock()
  for (const fields of [
    { revision: '1' },
    { revision: 0.5 },
    { decision: 'unlock' },
    { reviewer: first.id },
    { reason: 'Private fixture' },
    { pendingUntil: now + day },
  ])
    await expect(
      owner.call('pilotDecision', {
        decision: 'request',
        revision: 1,
        ...fields,
      }),
    ).rejects.toThrow('INVALID_INPUT')
  await expect(first.decide('approve', 1)).rejects.toThrow('INVALID_STATE')
  await owner.decide('request', 1)
  await expect(owner.decide('request', 2)).rejects.toThrow('INVALID_STATE')
  const cancelled = await owner.decide('cancel', 2)
  expect(cancelled.pilotReview).toEqual({ eligible: 2, pendingUntil: null })
  await expect(first.decide('approve', 2)).rejects.toThrow('STALE_VERSION')
  await owner.decide('request', 3)
  const declined = await second.decide('decline', 4)
  expect(declined.pilot).toEqual({ locked: true, revision: 5 })
  expect(declined.pilotReview).toEqual({ eligible: 2, pendingUntil: null })
  await expect(first.decide('approve', 4)).rejects.toThrow('STALE_VERSION')
  await expect(lock(5, false)).rejects.toThrow('FORBIDDEN')
  expect(JSON.stringify(await owner.state())).not.toContain('Private fixture')
})

it('expires exactly at 24 hours and requires a new request and current revision', async () => {
  const { owner, add, lock } = await team()
  const reviewer = await add('Reviewer')
  await lock()
  await owner.decide('request', 1)
  // Sessions expire sooner than the decision. Refresh both identities independently.
  vi.mocked(Date.now).mockReturnValue(now + day - 1)
  const current = await reviewer.login()
  const refreshed = await owner.login()
  const pendingGuard = memberGuard(await refreshed.state(), reviewer.id)
  expect((await current.state()).pilotReview?.pendingUntil).toBe(now + day)
  vi.mocked(Date.now).mockReturnValue(now + day)
  expect((await current.state()).pilotReview?.pendingUntil).toBeNull()
  await expect(refreshed.call('remove', pendingGuard)).rejects.toThrow('STALE_VERSION')
  await expect(
    refreshed.call('setRole', { ...pendingGuard, role: 'member' }),
  ).rejects.toThrow('STALE_VERSION')
  await expect(current.decide('approve', 2)).rejects.toThrow('INVALID_STATE')
  await expect(current.decide('decline', 2)).rejects.toThrow('INVALID_STATE')
  const renewed = await refreshed.decide('request', 2)
  expect(renewed.pilotReview?.pendingUntil).toBe(now + 2 * day)
  await expect(current.decide('approve', 2)).rejects.toThrow('STALE_VERSION')
  expect((await current.decide('approve', 3)).pilot).toEqual({
    locked: false,
    revision: 4,
  })
})

it('freezes the roster through repeat locks, removes lost reviewers and requires explicit replacement', async () => {
  const { owner, add, lock } = await team()
  const first = await add('First')
  const second = await add('Second')
  const later = await add('Later', 'member')
  await lock()
  await owner.decide('request', 1)
  await owner.call('setRole', {
    ...memberGuard(await owner.state(), later.id),
    role: 'reviewer',
  })
  const promoted = await later.login()
  const repeated = await lock(2)
  expect(repeated.pilotReview).toEqual({ eligible: 2, pendingUntil: now + day })
  expect((await promoted.state()).pilotReview).toBeUndefined()
  await expect(promoted.decide('approve', 2)).rejects.toThrow('FORBIDDEN')
  await owner.call('remove', memberGuard(await owner.state(), first.id))
  await expect(first.decide('approve', 2)).rejects.toThrow('UNAUTHORIZED')
  const reduced = await owner.state()
  expect(reduced.pilot).toEqual({ locked: true, revision: 3 })
  expect(reduced.pilotReview).toEqual({ eligible: 1, pendingUntil: null })
  await expect(second.decide('approve', 2)).rejects.toThrow('STALE_VERSION')
  await expect(owner.decide('replace', 3)).rejects.toThrow('INVALID_STATE')
  await owner.decide('request', 3)
  await owner.call('setRole', {
    ...memberGuard(await owner.state(), second.id),
    role: 'member',
  })
  await owner.call('setRole', {
    ...memberGuard(await owner.state(), second.id),
    role: 'reviewer',
  })
  const returned = await second.login()
  expect((await returned.state()).pilotReview).toBeUndefined()
  const empty = await lock(5)
  expect(empty.pilotReview).toEqual({ eligible: 0, pendingUntil: null })
  await expect(lock(5, false)).rejects.toThrow('FORBIDDEN')
  await expect(owner.decide('request', 5)).rejects.toThrow('INVALID_STATE')
  await expect(promoted.decide('replace', 5)).rejects.toThrow('FORBIDDEN')
  const replaced = await owner.decide('replace', 5)
  expect(replaced.pilotReview).toEqual({ eligible: 1, pendingUntil: null })
  await expect(promoted.decide('approve', 6)).rejects.toThrow('INVALID_STATE')
  await owner.decide('request', 6)
  await expect(returned.decide('approve', 7)).rejects.toThrow('FORBIDDEN')
  expect((await promoted.decide('approve', 7)).pilot).toEqual({
    locked: false,
    revision: 8,
  })
}, 20000)

it('supports direct unlock only for a reviewer-free demo and an explicit guard before onboarding', async () => {
  const { owner, add, lock } = await team()
  const local = await add('Project only', 'member')
  const project = await owner.call('createProject', { name: 'Synthetic' })
  await owner.call('setProjectMember', {
    projectId: project.projects[0].id,
    uid: local.id,
    enabled: true,
    role: 'reviewer',
    revision: 1,
  })
  expect((await lock()).pilotReview).toBeUndefined()
  expect((await lock(1, false)).pilot).toEqual({ locked: false, revision: 2 })
  const guarded = await owner.call('setPilot', {
    revision: 2,
    locked: true,
    requireReview: true,
  })
  expect(guarded.pilotReview).toEqual({ eligible: 0, pendingUntil: null })
  await expect(owner.decide('replace', 3)).rejects.toThrow('INVALID_STATE')
  expect((await local.state()).pilotReview).toBeUndefined()
  const reviewer = await add('New reviewer')
  await expect(lock(3, false)).rejects.toThrow('FORBIDDEN')
  expect((await reviewer.state()).pilotReview).toBeUndefined()
  await owner.decide('replace', 3)
  await owner.decide('request', 4)
  await expect(local.decide('approve', 5)).rejects.toThrow('FORBIDDEN')
  expect((await reviewer.decide('approve', 5)).pilot.locked).toBe(false)
})
