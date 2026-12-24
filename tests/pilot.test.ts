import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { it, expect, beforeEach, afterEach } from 'vitest'
import type { Actor } from '../shared/work'
import { initWork, work, snapshot } from '../server/work'
import { wallet } from '../server/wallet'
import { pilot, pilotReview, setPilot } from '../server/pilot'
import { mutateProject } from '../server/projects'
import { activity } from '../server/activity'
import { execute } from '../server/service'

const owner: Actor = { id: 'o', name: 'Owner', role: 'owner' }
const member: Actor = { id: 'm', name: 'Participant', role: 'member' }
const viewer: Actor = { id: 'v', name: 'Observer', role: 'viewer' }
const fields = {
  title: 'Example test',
  role: 'test',
  source: 'Pilot example',
  evidence: 'Synthetic fixture',
}
let db: DatabaseSync
beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.exec(
    'PRAGMA foreign_keys=ON;CREATE TABLE accounts(id TEXT PRIMARY KEY,name TEXT,role TEXT,enabled INTEGER DEFAULT 1); BEGIN IMMEDIATE;',
  )
  initWork(db)
  for (const actor of [owner, member, viewer])
    db.prepare('INSERT INTO accounts(id,name,role) VALUES(?,?,?)').run(
      actor.id,
      actor.name,
      actor.role,
    )
})
afterEach(() => db.close())

function make(source: string, projectId = '') {
  const ref = work(db, member, 'create', { ...fields, source, projectId })
  work(db, owner, 'verify', { ...ref })
  work(db, member, 'confirm', { ...ref })
  return { ...ref }
}
function item(id: string) {
  return snapshot(db, owner).items.find((i) => i.id === id)!
}
const lock = (revision = 0, locked = true) =>
  setPilot(db, owner, { revision, locked })

it('supports legacy workspaces and prevents stale, malformed and nonowner changes', () => {
  expect(pilot(db)).toEqual({ locked: false, revision: 0 })
  expect(lock(0, false)).toBeUndefined()
  expect(
    db
      .prepare("SELECT name FROM sqlite_schema WHERE name='workspace_pilot'")
      .get(),
  ).toBeUndefined()
  for (const actor of [member, viewer, { ...owner, id: member.id }])
    expect(() => setPilot(db, actor, { locked: true, revision: 0 })).toThrow(
      'FORBIDDEN',
    )
  for (const input of [
    { locked: true },
    { locked: 'true', revision: 0 },
    { locked: true, revision: 1.2 },
  ])
    expect(() => setPilot(db, owner, input)).toThrow('INVALID_INPUT')
  expect(lock()).toEqual({ locked: true, revision: 1, cleared: 0 })
  expect(() => lock()).toThrow('STALE_VERSION')
  expect(() => lock(0, false)).toThrow('STALE_VERSION')
  expect(lock(1)).toBeUndefined()
  db.exec("UPDATE accounts SET enabled=0 WHERE id='o'")
  expect(() => lock(1, false)).toThrow('FORBIDDEN')
  expect(pilot(db)).toEqual({ locked: true, revision: 1 })
})

it('revokes shared and private grants across scopes without altering confirmations, prior evidence or unaffected histories', () => {
  const p = mutateProject(db, owner, {
    action: 'createProject',
    name: 'Project',
  })
  for (const [index, actor] of [member, viewer].entries())
    mutateProject(db, owner, {
      action: 'setProjectMember',
      projectId: p,
      uid: actor.id,
      enabled: true,
      revision: index + 1,
    })
  const a = make('a'),
    b = make('b', p),
    c = make('c', p),
    d = make('d')
  for (const ref of [a, b, c]) work(db, owner, 'grant', ref)
  for (const ref of [a, b]) work(db, member, 'share', ref)
  expect(snapshot(db, viewer).credentials).toHaveLength(2)
  const old = item(d.id)
  const count = activity(db, member).length
  expect(lock()?.cleared).toBe(3)
  expect(item(d.id)).toEqual(old)
  for (const ref of [a, b, c]) {
    const row = item(ref.id)
    expect(row).toMatchObject({
      version: 1,
      state: 'verified',
      granted: false,
      confirmed: true,
      shared: false,
    })
    expect(row.history.at(-1)).toMatchObject({
      actor: owner.name,
      action: 'pilotLock',
    })
  }
  expect(snapshot(db, viewer).credentials).toEqual([])
  expect(activity(db, member)).toHaveLength(count)
  expect(
    activity(db, member).some((e) => e.action === 'pilotLock' || e.verified),
  ).toBe(false)
  expect(activity(db, owner).some((e) => e.action === 'pilotLock')).toBe(false)
  const fresh = make('internal work')
  expect(item(fresh.id).confirmed).toBe(true)
  work(db, member, 'withdraw', a)
  expect(item(a.id).confirmed).toBe(false)
  expect(lock(1, false)?.cleared).toBe(0)
  expect(snapshot(db, viewer).credentials).toEqual([])
  expect(item(b.id).granted).toBe(false)
  expect(() => work(db, owner, 'grant', d)).toThrow('STALE_VERSION')
})

it('denies cached publication and credential retries, defends the viewer projection independently and requires a fresh policy revision', () => {
  const ref = make('published')
  const calls = [
    { actor: owner, action: 'grant', input: { ...ref, requestId: 'g' } },
    { actor: member, action: 'share', input: { ...ref, requestId: 's' } },
    { actor: member, action: 'export', input: { ...ref, requestId: 'e' } },
  ]
  for (const c of calls) work(db, c.actor, c.action, c.input)
  const selection = () => [{ ...ref, revision: item(ref.id).history.length }]
  const stale = selection()
  lock()
  for (const c of calls)
    expect(() => work(db, c.actor, c.action, c.input)).toThrow('PILOT_LOCKED')
  expect(() => wallet(db, member, stale)).toThrow('PILOT_LOCKED')
  db.exec(
    `SAVEPOINT simulate;UPDATE work_items SET data=json_set(data,'$.granted',1,'$.shared',1)`,
  )
  expect(snapshot(db, viewer).credentials).toEqual([])
  db.exec('ROLLBACK TO simulate; RELEASE simulate')
  lock(1, false)
  for (const c of calls) {
    expect(() => work(db, c.actor, c.action, c.input)).toThrow('STALE_VERSION')
    expect(() =>
      work(db, c.actor, c.action, { ...c.input, pilotRevision: 2 }),
    ).toThrow('CONFLICT')
  }
  expect(() => wallet(db, member, selection(), 0)).toThrow('STALE_VERSION')
  expect(() =>
    work(db, member, 'export', { ...ref, pilotRevision: 2 }),
  ).toThrow('INVALID_STATE')
  work(db, owner, 'grant', { ...ref, pilotRevision: 2, requestId: 'fresh' })
  expect(snapshot(db, viewer).credentials).toEqual([])
  expect(() => work(db, member, 'export', calls[2].input)).toThrow(
    'STALE_VERSION',
  )
  expect(() => wallet(db, member, stale, 2)).toThrow('STALE_VERSION')
  expect(wallet(db, member, selection(), 2).credentials).toHaveLength(1)
  work(db, member, 'share', { ...ref, pilotRevision: 2 })
  expect(snapshot(db, viewer).credentials).toHaveLength(1)
})

it('rolls back policy, prior item changes and history on a failed event write', () => {
  for (const ref of [make('first'), make('second')])
    work(db, owner, 'grant', ref)
  const before = snapshot(db, owner)
  db.exec(`CREATE TRIGGER stop BEFORE INSERT ON work_history
    WHEN EXISTS(SELECT 1 FROM work_history WHERE json_extract(event,'$.action')='pilotLock')
    BEGIN SELECT RAISE(ABORT,'blocked');END;`)
  expect(() => lock()).toThrow('blocked')
  db.exec('COMMIT')
  expect(snapshot(db, owner)).toEqual(before)
  expect(pilot(db)).toEqual({ locked: false, revision: 0 })
})

it('checks the live session and lock before returning cached results, records one audit per transition and keeps profile available', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pilot-service-'))
  try {
    const client = async (input: object) => {
      const login = await execute({ ...input, password: randomUUID() }, '', dir)
      if (!login.body.ok || !login.body.workspace || !login.cookie)
        throw Error('setup')
      const { actor, sessionTag } = login.body.workspace
      const send = async (action: string, args: object = {}) => {
        const { body } = await execute(
          { actorId: actor.id, sessionTag, action, ...args },
          login.cookie,
          dir,
        )
        if (!body.ok || !body.workspace) throw Error('action')
        return { ...body, workspace: body.workspace }
      }
      return { send }
    }
    const admin = await client({
      action: 'register',
      organization: 'Example',
      name: 'Demo owner',
    })
    const invite = (await admin.send('invite', { role: 'member' })).invite
    const author = await client({
      action: 'join',
      name: 'Demo participant',
      invite,
    })
    const toggle = { locked: true, revision: 0 }
    await expect(author.send('setPilot', toggle)).rejects.toThrow('FORBIDDEN')
    await expect(
      admin.send('setPilot', { ...toggle, sessionTag: 'wrong' }),
    ).rejects.toThrow('UNAUTHORIZED')
    const saved = await author.send('create', fields)
    expect(saved.workspace.pilot).toEqual({ locked: false, revision: 0 })
    const id = saved.workspace.items[0].id,
      ref = { id, version: 1 }
    await admin.send('verify', { ...ref, revision: 1 })
    await author.send('confirm', { ...ref, revision: 2 })
    const grant = { ...ref, revision: 3, requestId: 'grant' }
    await admin.send('grant', grant)
    const share = { ...ref, revision: 4, requestId: 'share' }
    await author.send('share', share)
    const download = { ...ref, revision: 5, requestId: 'export' }
    await author.send('export', download)
    const selection = [{ ...ref, revision: 6 }]
    const lockResult = (await admin.send('setPilot', toggle)).workspace
    expect(JSON.parse(lockResult.audit[0].target)).toEqual({
      locked: true,
      revision: 1,
      cleared: 1,
    })
    expect(lockResult.items[0].history).toHaveLength(7)
    const profile = (await author.send('profile')).workspace
    expect(profile.pilot).toEqual({ locked: true, revision: 1 })
    expect(profile.activity?.some((e) => e.action === 'pilotLock')).toBe(false)
    await expect(admin.send('grant', grant)).rejects.toThrow('PILOT_LOCKED')
    await expect(author.send('share', share)).rejects.toThrow('PILOT_LOCKED')
    await expect(author.send('export', download)).rejects.toThrow(
      'PILOT_LOCKED',
    )
    await expect(author.send('wallet', { selection })).rejects.toThrow(
      'PILOT_LOCKED',
    )
    const reopened = (
      await admin.send('setPilot', { revision: 1, locked: false })
    ).workspace
    expect(reopened.pilot).toEqual({ locked: false, revision: 2 })
    expect(reopened.audit.filter((e) => e.action === 'setPilot')).toHaveLength(
      2,
    )
    await expect(admin.send('grant', grant)).rejects.toThrow('STALE_VERSION')
    await expect(author.send('wallet', { selection })).rejects.toThrow(
      'STALE_VERSION',
    )
    await admin.send('grant', { ...ref, revision: 7, pilotRevision: 2 })
    const walletResult = await author.send('wallet', {
      selection: [{ ...ref, revision: 8 }],
      pilotRevision: 2,
    })
    expect(walletResult.wallet).toBeDefined()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}, 20000)

it('reports the same eligible count in audit and workspace for a suspended organization account', () => {
  db.exec(`
    INSERT INTO accounts(id,name,role) VALUES('r','Fixture','reviewer');
    CREATE TABLE federated_accounts(uid TEXT PRIMARY KEY, binding TEXT);
    INSERT INTO federated_accounts VALUES('r','inactive');
  `)
  const change = lock()
  expect(change).toMatchObject({ guarded: true, eligible: 0 })
  expect(pilotReview(db, owner)).toEqual({ eligible: 0, pendingUntil: null })
  expect(() => lock(1, false)).toThrow('FORBIDDEN')
})
