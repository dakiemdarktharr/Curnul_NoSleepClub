import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { execute, federatedLogin } from '../server/service'
import { access } from '../server/storage'
import { memberGuard } from './memberGuard'

const issuer = 'https://issuer.example.invalid'
const clientId = 'synthetic-client'
const provider = {
  issuer,
  clientId,
  appOrigin: 'https://app.example.invalid',
  authorize: issuer + '/authorize',
  token: issuer + '/token',
  jwks: issuer + '/keys',
  clientSecret: randomBytes(24).toString('hex'),
  flowKey: randomBytes(32).toString('hex'),
}
const departing = 'departing-subject'
const control = { sub: 'control-subject', name: 'Other staff', role: 'member' }
let dir: string
afterEach(async () => {
  vi.unstubAllEnvs()
  if (dir) await rm(dir, { recursive: true, force: true })
})

async function active(cookie: string) {
  const { body } = await execute({ action: 'state' }, cookie, dir)
  if (!body.ok || !body.workspace) throw Error('Missing session')
  return body.workspace
}

async function denied(cookie: string) {
  expect((await execute({ action: 'state' }, cookie, dir)).body).toEqual({
    ok: true,
    workspace: null,
  })
  await expect(execute({ action: 'profile' }, cookie, dir)).rejects.toThrow(
    'UNAUTHORIZED',
  )
}

async function register(index: number) {
  const organization = 'Synthetic team ' + index
  const name = 'Owner ' + index
  const { cookie, body } = await execute(
    {
      action: 'register',
      organization,
      name,
      password: randomUUID(),
    },
    '',
    dir,
  )
  if (!cookie || !body.ok || !body.workspace) throw Error('Registration failed')
  const { code, actor, sessionTag } = body.workspace
  return {
    code,
    organization,
    name,
    staff: {
      sub: departing,
      name: 'Participant ' + index,
      role: index % 2 ? 'viewer' : 'member',
    },
    login: (sub = departing) =>
      federatedLogin(issuer, clientId, sub, dir, code),
    owner: () => active(cookie),
    call: (action: string, fields: object) =>
      execute(
        { action, actorId: actor.id, sessionTag, ...fields },
        cookie,
        dir,
      ),
  }
}

type Owner = Awaited<ReturnType<typeof register>>

async function signIn(team: Owner) {
  const peer = await team.login(control.sub)
  const first = await team.login()
  const second = await team.login()
  const view = await active(first)
  expect(view.actor).toMatchObject({
    name: team.staff.name,
    role: team.staff.role,
  })
  expect(view.sessions).toHaveLength(2)
  expect((await active(second)).actor).toEqual(view.actor)
  return {
    ...team,
    peer,
    peerActor: (await active(peer)).actor,
    initialView: view,
    cookies: [first, second],
    actor: view.actor,
  }
}

type Team = Awaited<ReturnType<typeof signIn>>

async function removeSuspended(team: Team) {
  const owner = await team.owner()
  expect(owner.suspendedReviewerIds).toEqual([team.actor.id])
  expect((await active(team.peer)).actor).toEqual(team.peerActor)
  await expect(team.login()).rejects.toThrow('FORBIDDEN')
  const result = await team.call('remove', memberGuard(owner, team.actor.id))
  expect(result.body.ok).toBe(true)
}

it('requires each owner to retire a shared OIDC identity across all ten workspaces', async () => {
  dir = await mkdtemp(join(tmpdir(), 'curnul-exit-'))
  const owners: Owner[] = []
  for (let i = 0; i < 10; i++) owners.push(await register(i))
  function configure(suspend: (code: string) => boolean) {
    const workspaces = owners.map(({ code, staff }) => ({
      workspace: code,
      staff: suspend(code) ? [control] : [control, staff],
    }))
    vi.stubEnv(
      'CURNUL_OIDC_CONFIG',
      JSON.stringify({ ...provider, workspaces }),
    )
  }
  configure(() => false)
  const teams: Team[] = []
  for (const owner of owners) teams.push(await signIn(owner))
  expect(new Set(teams.map((t) => t.actor.id)).size).toBe(10)
  const [first, second] = teams
  const id = first.actor.id

  // A temporary suspension can be undone. Forced logout consumes existing sessions only.
  configure(() => true)
  for (const team of teams) {
    for (const cookie of team.cookies) await denied(cookie)
    expect((await active(team.peer)).actor).toEqual(team.peerActor)
  }
  const revoke = 'revokeMemberSessions'
  const guard = {
    id,
    expectedRole: first.actor.role,
    expectedSessions: (await first.owner()).memberSessionGuards?.[id],
  }
  await first.call(revoke, guard)
  await expect(first.call(revoke, guard)).rejects.toThrow('STALE_VERSION')
  configure(() => false)
  for (const cookie of first.cookies) await denied(cookie)
  const fresh = await first.login()
  first.cookies.push(fresh)
  expect((await active(fresh)).actor).toEqual(first.actor)

  // Keep the other nine live while a single owner removes the suspended account.
  configure((code) => code === first.code)
  const target = memberGuard(await first.owner(), id)
  const peerView = await active(first.peer)
  await expect(
    execute(
      {
        action: 'remove',
        actorId: peerView.actor.id,
        sessionTag: peerView.sessionTag,
        ...target,
      },
      first.peer,
      dir,
    ),
  ).rejects.toThrow('FORBIDDEN')
  const foreign = memberGuard(await second.owner(), second.actor.id)
  await expect(
    first.call('remove', { ...target, expectedAccess: foreign.expectedAccess }),
  ).rejects.toThrow('STALE_VERSION')
  expect((await first.owner()).federatedIds).toContain(id)
  await removeSuspended(first)
  configure(() => false)
  await denied(fresh)
  await expect(first.login()).rejects.toThrow('FORBIDDEN')
  for (const other of teams.slice(1)) {
    for (const cookie of other.cookies)
      expect((await active(cookie)).actor).toEqual(other.actor)
    expect(
      (await other.owner()).audit.some((row) => row.action === 'remove'),
    ).toBe(false)
  }

  // A live source is required to reach the retired destination check.
  const source = await second.login()
  const { actor, sessionTag } = await active(source)
  await expect(
    execute(
      {
        action: 'switchWorkspace',
        actorId: actor.id,
        sessionTag,
        workspace: first.code,
      },
      source,
      dir,
    ),
  ).rejects.toThrow('FORBIDDEN')
  second.cookies.push(source)
  await denied(source)
  expect((await active(second.cookies[0])).actor).toEqual(second.actor)

  configure(() => true)
  for (const team of teams.slice(1)) await removeSuspended(team)
  configure(() => false)
  for (const team of teams) {
    for (const cookie of team.cookies) await denied(cookie)
    await expect(team.login()).rejects.toThrow('FORBIDDEN')
    const owner = await team.owner()
    const peer = await active(team.peer)
    expect(peer.actor).toEqual(team.peerActor)
    expect((await active(await team.login(control.sub))).actor).toEqual(
      team.peerActor,
    )
    expect(owner.actor).toMatchObject({ name: team.name, role: 'owner' })
    expect(owner.federatedIds).toEqual([team.peerActor.id])
    expect(owner.audit.filter((row) => row.action === 'remove')).toEqual([
      expect.objectContaining({ actor: team.name, target: team.actor.name }),
    ])
    expect(owner.audit.filter((row) => row.action === revoke)).toEqual(
      team === first
        ? [expect.objectContaining({ actor: team.name, target: id })]
        : [],
    )
    await access(
      team.code,
      false,
      async (db) => {
        expect(db.prepare('SELECT uid FROM retired_accounts').all()).toEqual([
          { uid: team.actor.id },
        ])
        expect(
          db.prepare('SELECT uid FROM sessions WHERE uid=?').all(team.actor.id),
        ).toEqual([])
      },
      dir,
    )
    const visible = JSON.stringify([team.initialView, owner, peer])
    for (const other of teams) {
      if (other === team) continue
      for (const hidden of [
        other.code,
        other.organization,
        other.actor.id,
        other.actor.name,
        other.peerActor.id,
      ])
        expect(visible.includes(hidden)).toBe(false)
    }
    for (const hidden of [departing, control.sub])
      expect(visible.includes(hidden)).toBe(false)
  }
}, 30000)
