import { memberGuard } from './memberGuard'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, it, expect, vi } from 'vitest'
import { execute, federatedLogin } from '../server/service'
import type { WorkspaceData } from '../shared/session'

const issuer = 'https://issuer.example.invalid'
const clientId = 'synthetic-review'
const first = { sub: 'subject-first', name: 'Synthetic First', role: 'member' }
const second = {
  sub: 'subject-second',
  name: 'Synthetic Second',
  role: 'member',
}
const env = 'CURNUL_OIDC_CONFIG'
let directory: string, sid: string, owner: WorkspaceData

function configure(staff = [first, second], workspace = owner.code) {
  vi.stubEnv(
    env,
    JSON.stringify({
      workspace,
      clientId,
      issuer,
      staff,
      appOrigin: 'https://app.example.invalid',
      authorize: issuer + '/authorize',
      token: issuer + '/token',
      jwks: issuer + '/keys',
      clientSecret: randomBytes(24).toString('hex'),
      flowKey: randomBytes(32).toString('hex'),
    }),
  )
}

function workspace(result: Awaited<ReturnType<typeof execute>>) {
  if (!result.body.ok) throw Error(result.body.error)
  if (!result.body.workspace) throw Error('Expected workspace')
  return result.body.workspace
}
async function view(cookie: string) {
  return workspace(await execute({ action: 'state' }, cookie, directory))
}
async function manage(action: string, fields: object = {}) {
  return workspace(
    await execute(
      {
        action,
        ...fields,
        sessionTag: owner.sessionTag,
        actorId: owner.actor.id,
      },
      sid,
      directory,
    ),
  )
}
async function staff(sub: string) {
  const cookie = await federatedLogin(issuer, clientId, sub, directory)
  const account = await view(cookie)
  expect(account).not.toHaveProperty('suspendedReviewerIds')
  return { id: account.actor.id, cookie }
}
async function create(source: string, projectId = '') {
  const result = await manage('create', {
    title: 'Synthetic example',
    evidence: 'Sample',
    role: 'write',
    projectId,
    source,
  })
  const item = result.items.find((i) => i.source === source)!
  return { id: item.id, version: item.version, revision: item.history.length }
}
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'curnul-oidc-review-'))
  const login = await execute(
    {
      action: 'register',
      name: 'Example Owner',
      organization: 'Synthetic workspace',
      password: randomUUID(),
    },
    '',
    directory,
  )
  sid = login.cookie!
  owner = workspace(login)
  configure()
})
afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(directory, { recursive: true, force: true })
})

it(
  'rejects stale assignments, bookings and bulk plans without blocking owner cleanup',
  { timeout: 20000 },
  async () => {
    expect(owner.suspendedReviewerIds).toEqual([])
    const a = await staff(first.sub),
      b = await staff(second.sub)
    for (const person of [a, b])
      await manage('setRole', {
        ...memberGuard(await view(sid), person.id),
        role: 'reviewer',
      })
    const reviewerSid = await federatedLogin(
      issuer,
      clientId,
      second.sub,
      directory,
    )
    const start = (Math.floor(Date.now() / 1800000) + 3) * 1800000
    const booked = await create('booked')
    const open = await create('open')
    const other = await create('other')
    await manage('assignReviewer', { ...booked, reviewer: a.id })
    const ref = {
      ...booked,
      revision: booked.revision + 1,
      reviewer: a.id,
      start,
    }
    const active = await manage('reserve', ref)
    expect(active.suspendedReviewerIds).toEqual([])
    const preview = {
      entries: [
        { ...other, reviewer: b.id, start: start + 1800000 },
        { ...open, reviewer: a.id, start: start + 1800000 },
      ],
    }
    configure([second])
    const suspended = await view(sid)
    expect(suspended.suspendedReviewerIds).toEqual([a.id])
    expect(suspended.federatedIds).toEqual([a.id, b.id])
    expect(suspended.slots).toEqual(active.slots)
    expect(await view(reviewerSid)).not.toHaveProperty('suspendedReviewerIds')
    await expect(
      manage('assignReviewer', { ...open, reviewer: a.id }),
    ).rejects.toThrow('FORBIDDEN')
    await expect(manage('reserve', ref)).rejects.toThrow('FORBIDDEN')
    await expect(manage('planReviews', preview)).rejects.toThrow('FORBIDDEN')
    const unchanged = await view(sid)
    expect(unchanged.slots).toEqual(active.slots)
    expect(
      unchanged.audit.slice(0, 2).map((e) => [e.action, e.target]),
    ).toEqual([
      ['planReviews_denied', 'FORBIDDEN'],
      ['reserve_denied', 'FORBIDDEN'],
    ])
    expect(unchanged.audit.slice(2)).toEqual(active.audit)
    expect(unchanged.items).toEqual(active.items)
    await expect(
      manage('release', { ...ref, booking: 'stale' }),
    ).rejects.toThrow('STALE_VERSION')
    expect(
      (await manage('release', { ...ref, booking: active.slots[0].booking }))
        .slots,
    ).toEqual([])
    await expect(
      manage('reserve', { ...ref, start: start + 1800000 }),
    ).rejects.toThrow('FORBIDDEN')
    const cleared = await manage('assignReviewer', { ...ref, reviewer: '' })
    expect(
      cleared.items.find((i) => i.id === booked.id)?.assignedReviewer,
    ).toBeUndefined()
    const live = await manage('assignReviewer', { ...open, reviewer: b.id })
    expect(live.items.find((i) => i.id === open.id)?.assignedReviewer).toBe(
      b.id,
    )
    const removed = await manage('remove', memberGuard(await view(sid), a.id))
    expect(removed.suspendedReviewerIds).toEqual([])
  },
)

it(
  'revalidates a project reviewer with a workspace member role against the live mapping and workspace',
  { timeout: 20000 },
  async () => {
    const user = await staff(first.sub)
    const other = await staff(second.sub)
    const project = (await manage('createProject', { name: 'Example' }))
      .projects[0]
    const projectId = project.id
    await manage('setProjectMember', {
      projectId,
      revision: project.revision,
      uid: user.id,
      enabled: true,
      role: 'reviewer',
    })
    const proposed = {
      ...(await create('project', projectId)),
      reviewer: user.id,
    }
    vi.stubEnv(env, undefined)
    expect((await view(sid)).suspendedReviewerIds).toEqual([user.id, other.id])
    await expect(manage('assignReviewer', proposed)).rejects.toThrow(
      'FORBIDDEN',
    )
    configure([first, second], '0'.repeat(20))
    await expect(manage('assignReviewer', proposed)).rejects.toThrow(
      'FORBIDDEN',
    )
    configure([{ ...first, sub: 'replacement' }, second])
    expect((await view(sid)).suspendedReviewerIds).toEqual([user.id])
    expect(await view(other.cookie)).not.toHaveProperty('suspendedReviewerIds')
    await expect(manage('assignReviewer', proposed)).rejects.toThrow(
      'FORBIDDEN',
    )
    configure()
    const restored = await manage('assignReviewer', proposed)
    expect(restored.suspendedReviewerIds).toEqual([])
    expect(restored.items[0].assignedReviewer).toBe(user.id)
  },
)
