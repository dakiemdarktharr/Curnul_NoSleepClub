import { randomBytes, randomUUID } from 'node:crypto'
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { resetForRestore } from '../server/restore'
import { execute } from '../server/service'
import { memberGuard } from './memberGuard'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'curnul-retirement-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

function file(code: string) {
  return join(dir, code + '.sqlite')
}

function database<T>(code: string, check: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(file(code))
  try {
    return check(db)
  } finally {
    db.close()
  }
}

async function session(input: Record<string, unknown>) {
  const { cookie, body } = await execute(input, '', dir)
  if (!body.ok || !cookie || !body.workspace) throw Error('Missing session')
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
  const invite = async () => (await call('invite', { role: 'member' })).invite!
  return { code, id: actor.id, call, invite }
}

const register = () =>
  session({
    action: 'register',
    organization: 'Synthetic retirement',
    name: 'Owner',
    password: randomUUID(),
  })

const scrubbed = {
  enabled: 0,
  salt: '',
  secret: '',
  failures: 0,
  blockedUntil: 0,
}

it('retires all login material and sessions without losing authorship or releasing the name', async () => {
  const owner = await register()
  const { code } = owner
  const credentials = { name: 'Writer', password: randomUUID() }
  const writer = await session({
    action: 'join',
    invite: await owner.invite(),
    ...credentials,
  })
  const login = { action: 'login', code, ...credentials }
  const second = await session(login)
  const { id } = writer
  const { items } = await writer.call('create', {
    title: 'Retained evidence',
    role: 'test',
    source: 'Synthetic',
    evidence: 'Test record',
    requestId: randomUUID(),
  })
  const material = database(code, (db) => {
    db.exec('PRAGMA secure_delete=ON')
    expect(
      db.prepare('SELECT uid FROM sessions WHERE uid=?').all(id),
    ).toHaveLength(2)
    db.prepare('UPDATE accounts SET failures=5,blockedUntil=? WHERE id=?').run(
      Date.now() + 60000,
      id,
    )
    const row = db
      .prepare('SELECT salt,secret FROM accounts WHERE id=?')
      .get(id)!
    return [String(row.salt), String(row.secret)]
  })
  const state = await owner.call('state')
  const beforeBytes = await readFile(file(code))
  for (const value of material) expect(beforeBytes.includes(value)).toBe(true)
  const after = await owner.call('remove', memberGuard(state, id))
  const afterBytes = await readFile(file(code))
  for (const value of material) expect(afterBytes.includes(value)).toBe(false)
  expect(after.members.map((m) => m.id)).toEqual([owner.id])
  expect(after.items).toEqual(items)
  expect(after.items[0].authorId).toBe(id)
  database(code, (db) => {
    expect(
      db.prepare('SELECT * FROM accounts WHERE id=?').get(id),
    ).toMatchObject({
      ...scrubbed,
      name: 'Writer',
      normalized: 'writer',
      role: 'member',
    })
    expect(db.prepare('SELECT uid FROM retired_accounts').all()).toEqual([
      { uid: id },
    ])
    expect(db.prepare('SELECT uid FROM sessions WHERE uid=?').all(id)).toEqual(
      [],
    )
  })
  for (const client of [writer, second])
    await expect(client.call('profile')).rejects.toThrow('UNAUTHORIZED')
  expect((await execute(login, '', dir)).body).toMatchObject({
    ok: false,
    error: 'INVALID_LOGIN',
  })
  await expect(
    session({
      action: 'join',
      invite: await owner.invite(),
      name: 'WRITER',
      password: randomUUID(),
    }),
  ).rejects.toThrow('NAME_TAKEN')
}, 15000)

it('scrubs legacy credentials only on a committed owner invitation and leaves empty restored rows exempt', async () => {
  const owner = await register()
  const { code } = owner
  database(code, (db) => {
    db.exec(`INSERT INTO accounts (id,name,normalized,role,salt,secret,enabled,failures,blockedUntil)
      VALUES ('both','Both','both','member','salt','secret',0,2,123),
             ('salt','Salt','salt','reviewer','salt','',0,3,456),
             ('secret','Secret','secret','viewer','','secret',0,1,789),
             ('empty','Empty','empty','member','','',0,0,0)`)
  })
  const snapshot = () => {
    const db = new DatabaseSync(file(code), { readOnly: true })
    try {
      return db.prepare('SELECT * FROM accounts ORDER BY id').all()
    } finally {
      db.close()
    }
  }
  const before = snapshot()
  await owner.call('state')
  expect(snapshot()).toEqual(before)
  await expect(owner.call('invite', { role: 'owner' })).rejects.toThrow(
    'INVALID_INPUT',
  )
  expect(snapshot()).toEqual(before)
  await owner.invite()
  await owner.invite()
  expect(snapshot()).toEqual(
    before.map((row) => (row.enabled ? row : { ...row, ...scrubbed })),
  )
  database(code, (db) => {
    expect(
      db.prepare('SELECT uid FROM retired_accounts ORDER BY uid').all(),
    ).toEqual([{ uid: 'both' }, { uid: 'salt' }, { uid: 'secret' }])
  })
}, 15000)

it('counts a removed account against the 50 seats until an isolated restore resets the roster', async () => {
  const owner = await register()
  const { code } = owner
  database(code, (db) => {
    const add =
      db.prepare(`INSERT INTO accounts(id,name,normalized,role,salt,secret)
      VALUES(?,?,?,'member','salt','secret')`)
    for (let i = 1; i <= 48; i++)
      add.run(randomBytes(12).toString('hex'), 'User ' + i, 'user ' + i)
  })
  const last = await session({
    action: 'join',
    invite: await owner.invite(),
    name: 'Last',
    password: randomUUID(),
  })
  const full = await owner.call('state')
  expect(full.members).toHaveLength(50)
  await owner.call('remove', memberGuard(full, last.id))
  const newcomer = { action: 'join', name: 'Newcomer', password: randomUUID() }
  await expect(
    session({ ...newcomer, invite: await owner.invite() }),
  ).rejects.toThrow('CAPACITY')

  const destination = randomBytes(10).toString('hex')
  const password = randomUUID()
  await copyFile(file(code), file(destination))
  const db = new DatabaseSync(file(destination))
  try {
    await resetForRestore(db, code, destination, password)
    expect(db.prepare('SELECT uid FROM retired_accounts').all()).toEqual([])
    expect(
      db
        .prepare(
          "SELECT id FROM accounts WHERE enabled=0 AND salt='' AND secret=''",
        )
        .all(),
    ).toHaveLength(49)
  } finally {
    db.close()
  }
  const restored = await session({
    action: 'login',
    name: 'Owner',
    code: destination,
    password,
  })
  const joined = await session({ ...newcomer, invite: await restored.invite() })
  expect((await restored.call('state')).members.map((m) => m.id)).toEqual([
    owner.id,
    joined.id,
  ])
  expect((await owner.call('state')).members).toHaveLength(49)
}, 15000)
