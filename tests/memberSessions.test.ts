import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TOTP } from 'otpauth'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { execute, federatedLogin } from '../server/service'
import { access } from '../server/storage'
import type { WorkspaceData } from '../shared/session'
import { memberGuard } from './memberGuard'

const revoke = 'revokeMemberSessions'
const password = randomUUID()
let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'curnul-member-sessions-'))
  vi.stubEnv('CURNUL_TOTP_V1_KEY', randomBytes(32).toString('hex'))
})
afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  await rm(dir, { recursive: true, force: true })
})

async function active(cookie: string) {
  const { body } = await execute({ action: 'state' }, cookie, dir)
  if (!body.ok || !body.workspace) throw Error('Missing session')
  return body.workspace
}

async function revoked(cookie: string) {
  expect((await execute({ action: 'state' }, cookie, dir)).body).toEqual({
    ok: true,
    workspace: null,
  })
  await expect(execute({ action: 'profile' }, cookie, dir)).rejects.toThrow(
    'UNAUTHORIZED',
  )
}

async function account(
  name: string,
  input: object = { action: 'register', organization: 'Sample team' },
) {
  const { cookie, body } = await execute({ ...input, name, password }, '', dir)
  if (!cookie || !body.ok || !body.workspace) throw Error('Sign-in failed')
  const { actor, sessionTag, code } = body.workspace
  const call = (action: string, fields: object = {}) =>
    execute({ action, actorId: actor.id, sessionTag, ...fields }, cookie, dir)
  const login = (fields: object = {}) =>
    execute({ action: 'login', name, password, code, ...fields }, '', dir)
  return {
    cookie,
    id: actor.id,
    code,
    call,
    login,
    state: () => active(cookie),
  }
}
type User = Awaited<ReturnType<typeof account>>

async function joinTeam(
  owner: User,
  role = 'reviewer',
  name = 'Sample member',
) {
  const { body } = await owner.call('invite', { role })
  if (!body.ok || !body.invite) throw Error('Invitation failed')
  return account(name, { action: 'join', invite: body.invite })
}

function guard(view: WorkspaceData, id: string) {
  const expectedSessions = view.memberSessionGuards?.[id]
  const expectedRole = view.members.find((row) => row.id === id)?.role
  if (
    !expectedRole ||
    !expectedSessions ||
    !/^[a-f0-9]{64}$/.test(expectedSessions)
  )
    throw Error('Missing session guard')
  return { id, expectedRole, expectedSessions }
}

it('signs out only the selected reviewer without changing assignments, bookings or credentials', async () => {
  const owner = await account('Owner')
  const user = await joinTeam(owner)
  const peer = await joinTeam(owner, 'viewer', 'Other')
  const second = (await user.login()).cookie!
  const start = (Math.floor(Date.now() / 1800000) + 2) * 1800000
  await user.call('setAvailability', { revision: 0, starts: [start] })
  await owner.call('create', {
    title: 'Review',
    source: 'Demo',
    evidence: 'Example',
    role: 'test',
  })
  const item = (await owner.state()).items[0]
  await owner.call('assignReviewer', {
    id: item.id,
    version: 1,
    revision: 1,
    reviewer: user.id,
  })
  await owner.call('reserve', {
    id: item.id,
    version: 1,
    revision: 2,
    reviewer: user.id,
    start,
  })
  const before = await owner.state()
  expect(before.slots).toHaveLength(1)
  const args = guard(before, user.id)
  const response = await owner.call(revoke, args)
  expect(response.cookie).toBeUndefined()
  await revoked(user.cookie)
  await revoked(second)
  const after = await owner.state()
  expect(response.body).toEqual({ ok: true, workspace: after })
  expect(after.sessions).toEqual(before.sessions)
  expect(after.members).toEqual(before.members)
  expect(after.items).toEqual(before.items)
  expect(after.availability).toEqual(before.availability)
  expect(after.slots).toEqual(before.slots)
  expect(after.memberAccess).toEqual(before.memberAccess)
  expect(guard(after, peer.id)).toEqual(guard(before, peer.id))
  expect((await peer.state()).actor.id).toBe(peer.id)
  await expect(owner.call(revoke, args)).rejects.toThrow('STALE_VERSION')
  await owner.call(revoke, guard(after, user.id))
  expect(
    (await owner.state()).audit.filter((row) => row.action === revoke),
  ).toEqual([expect.objectContaining({ actor: 'Owner', target: user.id })])
  const returned = await active((await user.login()).cookie!)
  expect(returned.actor).toMatchObject({ id: user.id, role: 'reviewer' })
  expect(returned.assignedSlots).toHaveLength(1)
}, 20000)

it('binds a private, opaque guard to the exact login set and owner session', async () => {
  const owner = await account('Owner')
  const user = await joinTeam(owner)
  const viewer = await joinTeam(owner, 'viewer', 'Other')
  const second = (await owner.login()).cookie!
  const before = await owner.state()
  const args = guard(before, user.id)
  expect(Object.keys(before.memberSessionGuards!).sort()).toEqual(
    [user.id, viewer.id].sort(),
  )
  expect(guard(await active(second), user.id)).not.toEqual(args)
  expect(before.sessions).toHaveLength(2)
  for (const peer of [user, viewer]) {
    const own = await peer.state()
    expect(own).not.toHaveProperty('memberSessionGuards')
    expect(JSON.stringify(own).includes(args.expectedSessions)).toBe(false)
    for (const hidden of [
      peer.cookie,
      own.sessionTag,
      ...own.sessions.map((s) => s.id),
    ])
      expect(JSON.stringify(before).includes(hidden)).toBe(false)
    await expect(peer.call(revoke, args)).rejects.toThrow('FORBIDDEN')
  }
  const auth = { actorId: owner.id, sessionTag: before.sessionTag }
  await expect(
    execute({ action: revoke, ...auth, ...args }, second, dir),
  ).rejects.toThrow('UNAUTHORIZED')
  await expect(
    execute(
      {
        action: revoke,
        ...args,
        actorId: owner.id,
        sessionTag: (await active(second)).sessionTag,
      },
      second,
      dir,
    ),
  ).rejects.toThrow('STALE_VERSION')
  for (const fields of [{ actorId: user.id }, { sessionTag: 'old' }])
    await expect(owner.call(revoke, { ...args, ...fields })).rejects.toThrow(
      'UNAUTHORIZED',
    )
  for (const id of [owner.id, 'a'.repeat(24)])
    await expect(owner.call(revoke, { ...args, id })).rejects.toThrow(
      'FORBIDDEN',
    )
  for (const fields of [
    { id: user.id, expectedRole: args.expectedRole },
    { id: user.id, expectedSessions: args.expectedSessions },
    { ...args, expectedRole: 'viewer' },
    { ...args, expectedSessions: '0'.repeat(64) },
  ])
    await expect(owner.call(revoke, fields)).rejects.toThrow('STALE_VERSION')
  for (const fields of [
    { role: 'member' },
    { workspace: owner.code },
    { id: [user.id] },
    { id: ' ' + user.id },
    { id: '' },
    { expectedRole: 'owner' },
    { expectedRole: ['reviewer'] },
    { expectedSessions: null },
    { expectedSessions: [args.expectedSessions] },
    { expectedSessions: 'A'.repeat(64) },
  ])
    await expect(owner.call(revoke, { ...args, ...fields })).rejects.toThrow(
      'INVALID_INPUT',
    )
  expect((await owner.state()).audit).toEqual(before.audit)
  expect((await user.state()).sessions).toHaveLength(1)
  await user.call('logout')
  const newer = (await user.login()).cookie!
  expect((await active(newer)).sessions).toHaveLength(1)
  const refreshed = await owner.state()
  expect(guard(refreshed, user.id)).not.toEqual(args)
  await expect(owner.call(revoke, args)).rejects.toThrow('STALE_VERSION')
  expect((await active(newer)).actor.id).toBe(user.id)
  await owner.call('setRole', {
    ...memberGuard(refreshed, user.id),
    role: 'member',
  })
  const current = (await user.login()).cookie!
  await expect(owner.call(revoke, guard(refreshed, user.id))).rejects.toThrow(
    'STALE_VERSION',
  )
  expect((await active(current)).actor.role).toBe('member')
  const last = await owner.state()
  await owner.call('remove', memberGuard(last, user.id))
  await expect(owner.call(revoke, guard(last, user.id))).rejects.toThrow(
    'FORBIDDEN',
  )
  const final = await owner.state()
  expect(final.memberSessionGuards?.[user.id]).toBeUndefined()
  expect(final.audit.some((row) => row.action === revoke)).toBe(false)
}, 20000)

it('clears an unfinished TOTP enrollment but preserves active MFA and the original recovery code', async () => {
  let now = Date.UTC(2026, 10, 19, 7, 0, 10)
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  const owner = await account('Owner')
  const user = await joinTeam(owner, 'member')
  const { body } = await user.call('issueRecovery', {
    currentPassword: password,
  })
  if (!body.ok || !body.recoveryCode) throw Error('Missing backup')
  const { recoveryCode } = body
  const begin = async (actor: User) => {
    const { body } = await actor.call('beginTotp', {
      currentPassword: password,
    })
    if (!body.ok || !body.totpSecret) throw Error('Missing setup')
    return body.totpSecret
  }
  await begin(user)
  expect((await user.state()).totpPendingUntil).toBeGreaterThan(now)
  await owner.call(revoke, guard(await owner.state(), user.id))
  await revoked(user.cookie)
  await access(
    owner.code,
    false,
    async (db) => {
      expect(
        db.prepare('SELECT active FROM account_totp WHERE uid=?').get(user.id),
      ).toBeUndefined()
    },
    dir,
  )
  const back = await account('Sample member', {
    action: 'login',
    code: owner.code,
  })
  const secret = await begin(back)
  const otp = () =>
    TOTP.generate({
      secret,
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
      timestamp: now,
    })
  await back.call('confirmTotp', { otp: otp() })
  const enabled = await back.state()
  expect(enabled.totpEnabled).toBe(true)
  await owner.call(revoke, guard(await owner.state(), user.id))
  await revoked(back.cookie)
  expect((await back.login()).body).toEqual({
    ok: false,
    error: 'INVALID_LOGIN',
  })
  now += 30000
  const next = await active((await back.login({ otp: otp() })).cookie!)
  expect(next.totpEnabled).toBe(true)
  expect(next.recoveryRevision).toBe(enabled.recoveryRevision)
  expect(next.recoveryExpires).toBe(enabled.recoveryExpires)
  expect(
    (await active((await back.login({ recoveryCode })).cookie!)).actor.id,
  ).toBe(user.id)
}, 25000)

it('limits sign-out to one OIDC workspace and permits fresh sign-in there', async () => {
  const a = await account('Alpha'),
    b = await account('Beta')
  const issuer = 'https://issuer.example.invalid',
    clientId = 'synthetic-client',
    sub = 'shared-subject'
  vi.stubEnv(
    'CURNUL_OIDC_CONFIG',
    JSON.stringify({
      issuer,
      clientId,
      appOrigin: 'https://app.example.invalid',
      authorize: issuer + '/authorize',
      token: issuer + '/token',
      jwks: issuer + '/keys',
      clientSecret: randomBytes(24).toString('hex'),
      flowKey: randomBytes(32).toString('hex'),
      workspaces: [a, b].map(({ code }) => ({
        workspace: code,
        staff: [{ sub, name: 'Shared name', role: 'member' }],
      })),
    }),
  )
  const signIn = (owner: User) =>
    federatedLogin(issuer, clientId, sub, dir, owner.code)
  const left = await signIn(a),
    other = await signIn(a),
    right = await signIn(b)
  const member = await active(left),
    peer = await active(right)
  const args = guard(await a.state(), member.actor.id)
  const before = await b.state()
  const foreign = guard(before, peer.actor.id)
  await expect(a.call(revoke, foreign)).rejects.toThrow('FORBIDDEN')
  await expect(
    a.call(revoke, { ...args, expectedSessions: foreign.expectedSessions }),
  ).rejects.toThrow('STALE_VERSION')
  await a.call(revoke, args)
  await revoked(left)
  await revoked(other)
  await expect(
    execute(
      {
        action: 'switchWorkspace',
        actorId: member.actor.id,
        sessionTag: member.sessionTag,
        workspace: b.code,
      },
      left,
      dir,
    ),
  ).rejects.toThrow('UNAUTHORIZED')
  expect(await active(right)).toEqual(peer)
  expect(guard(await b.state(), peer.actor.id)).toEqual(foreign)
  expect((await b.state()).audit).toEqual(before.audit)
  const fresh = await active(await signIn(a))
  expect(fresh.actor).toEqual(member.actor)
  expect(fresh.federated).toBe(true)
  await expect(a.call(revoke, args)).rejects.toThrow('STALE_VERSION')
}, 20000)

it('rejects a pre-expiry guard and cleans expired rows without reporting a forced sign-out', async () => {
  let now = Date.UTC(2026, 10, 19, 7)
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  const owner = await account('Owner')
  const user = await joinTeam(owner)
  const expiry = (await user.state()).sessions[0].expires
  // A later owner login stays valid across the member's expiry boundary.
  now += 60000
  const admin = await account('Owner', { action: 'login', code: owner.code })
  const stored = () =>
    access(
      owner.code,
      false,
      async (db) =>
        db
          .prepare('SELECT COUNT(*) AS n FROM sessions WHERE uid=?')
          .get(user.id)!.n,
      dir,
    )
  now = expiry - 1
  const before = await admin.state()
  const stale = guard(before, user.id)
  now = expiry
  await expect(admin.call(revoke, stale)).rejects.toThrow('STALE_VERSION')
  expect(await stored()).toBe(1)
  const fresh = guard(await admin.state(), user.id)
  expect(fresh).not.toEqual(stale)
  const result = await admin.call(revoke, fresh)
  expect(result.body.ok).toBe(true)
  expect(await stored()).toBe(0)
  expect((await admin.state()).audit).toEqual(before.audit)
  now = expiry - 1
  await revoked(user.cookie)
  expect(guard(await admin.state(), user.id)).toEqual(fresh)
}, 20000)

it('revokes suspended OIDC sessions permanently even after the provider configuration returns', async () => {
  const owner = await account('Owner')
  const issuer = 'https://issuer.example.invalid'
  const clientId = 'synthetic-client'
  const sub = 'suspended-subject'
  const config = JSON.stringify({
    workspace: owner.code,
    issuer,
    clientId,
    appOrigin: 'https://app.example.invalid',
    authorize: issuer + '/authorize',
    token: issuer + '/token',
    jwks: issuer + '/keys',
    clientSecret: randomBytes(24).toString('hex'),
    flowKey: randomBytes(32).toString('hex'),
    staff: [{ sub, name: 'Demo staff', role: 'member' }],
  })
  const env = 'CURNUL_OIDC_CONFIG'
  vi.stubEnv(env, config)
  const login = () => federatedLogin(issuer, clientId, sub, dir, owner.code)
  const first = await login()
  const second = await login()
  const { actor } = await active(first)
  vi.stubEnv(env, undefined)
  const suspended = await owner.state()
  expect(suspended.suspendedReviewerIds).toContain(actor.id)
  await revoked(first)
  const result = await owner.call(revoke, guard(suspended, actor.id))
  expect(result.body.ok).toBe(true)
  vi.stubEnv(env, config)
  await revoked(first)
  await revoked(second)
  const after = await owner.state()
  expect(after.suspendedReviewerIds).not.toContain(actor.id)
  expect(after.audit.filter((row) => row.action === revoke)).toEqual([
    expect.objectContaining({ target: actor.id }),
  ])
  const fresh = await active(await login())
  expect(fresh.actor).toEqual(actor)
  expect(fresh.sessions).toHaveLength(1)
}, 20000)
