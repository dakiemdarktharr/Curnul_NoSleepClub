import { spawnSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, it, vi } from 'vitest'
import { execute } from '../server/service'
import { memberGuard } from './memberGuard'

const roots: string[] = []
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true })
})

const tally = (
  matched: number,
  missingFromArchive = 0,
  missingFromWitness = 0,
) => ({ matched, missingFromArchive, missingFromWitness, diverged: 0 })

async function fixture(enabled = true) {
  const root = mkdtempSync(join(tmpdir(), 'curnul-witness-dr-'))
  roots.push(root)
  const live = join(root, 'live')
  const ledger = join(root, 'ledger')
  const vault = join(root, 'vault')
  for (const dir of [live, ledger, vault]) mkdirSync(dir, { mode: 0o700 })
  const name = 'Private synthetic owner'
  const password = randomUUID()
  const replacement = randomUUID()
  const pass = randomUUID()
  const key = randomBytes(32).toString('hex')
  const wrong = randomBytes(32).toString('hex')
  vi.stubEnv('VERCEL', undefined)
  vi.stubEnv('CURNUL_WITNESS_DIR', enabled ? ledger : undefined)
  vi.stubEnv('CURNUL_WITNESS_KEY', enabled ? key : undefined)
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const { body, cookie } = await execute(
    {
      action: 'register',
      organization: 'Synthetic witness drill',
      name,
      password,
    },
    '',
    live,
  )
  if (!body.ok || !body.workspace || !cookie) throw Error('Registration failed')
  const { code, actor, sessionTag } = body.workspace
  if (!sessionTag) throw Error('Session missing')
  const secrets = [
    name,
    password,
    replacement,
    pass,
    key,
    wrong,
    root,
    code,
    actor.id,
    cookie,
    sessionTag,
    'Private event',
    'Private source',
  ]
  async function request(action: string, fields: object = {}) {
    const result = await execute(
      { ...fields, action, actorId: actor.id, sessionTag },
      cookie,
      live,
    )
    if (!result.body.ok || !result.body.workspace)
      throw Error('Service action failed')
    return result.body
  }
  async function call(action: string, fields: object = {}) {
    return (await request(action, fields)).workspace!
  }
  async function joinReviewer() {
    const { invite } = await request('invite', { role: 'reviewer' })
    const reviewer = 'Private synthetic reviewer'
    const joined = await execute(
      { action: 'join', invite, name: reviewer, password },
      '',
      live,
    )
    if (!invite || !joined.body.ok || !joined.body.workspace || !joined.cookie)
      throw Error('Join failed')
    const id = joined.body.workspace.actor.id
    secrets.push(invite, reviewer, id, joined.cookie)
    return id
  }
  const create = (n: number) =>
    call('create', {
      requestId: randomUUID(),
      title: 'Private event ' + n,
      evidence: 'Synthetic only',
      source: 'Private source ' + n,
      role: 'test',
    })
  function run(
    operation: 'backup' | 'witness' | 'restore-checked',
    archive: string,
    status = 0,
    options: {
      mode?: 'prod' | 'dev'
      env?: NodeJS.ProcessEnv
      error?: string
    } = {},
  ) {
    const result = spawnSync(
      process.execPath,
      [
        'scripts/workspace-dr.mjs',
        operation,
        options.mode ?? 'local',
        code,
        archive,
      ],
      {
        encoding: 'utf8',
        timeout: 30000,
        env: {
          ...process.env,
          NODE_NO_WARNINGS: '1',
          CURNUL_DR_DIR: live,
          CURNUL_BACKUP_PASSPHRASE: pass,
          BLOB_READ_WRITE_TOKEN: undefined,
          CURNUL_NEW_OWNER_PASSWORD:
            operation === 'restore-checked' ? replacement : undefined,
          CURNUL_WITNESS_DIR: ledger,
          CURNUL_WITNESS_KEY: key,
          ...options.env,
        },
      },
    )
    expect(result.error).toBeUndefined()
    const output = result.stdout + result.stderr
    for (const secret of secrets) expect(output.includes(secret)).toBe(false)
    expect(result.status).toBe(status)
    if (status === 1) {
      expect(result.stdout).toBe('')
      expect(result.stderr.trim()).toBe(options.error ?? 'INVALID_WITNESS')
      return
    }
    expect(result.stderr).toBe('')
    return JSON.parse(result.stdout)
  }
  function backup() {
    const archive = join(vault, randomUUID() + '.curnul-backup')
    run('backup', archive)
    return archive
  }
  function witnessFile() {
    const names = readdirSync(ledger)
    expect(names).toHaveLength(1)
    expect(names[0]).not.toContain(code)
    return readFileSync(join(ledger, names[0]))
  }
  return {
    root,
    code,
    name,
    password,
    replacement,
    pass,
    joinReviewer,
    live,
    ledger,
    key,
    wrong,
    warn,
    call,
    create,
    backup,
    run,
    witnessFile,
  }
}

it('does not reseed a truncated ledger on the next committed write', async () => {
  const f = await fixture()
  await f.create(1)
  expect(f.witnessFile().length).toBeGreaterThan(0)
  const [file] = readdirSync(f.ledger)
  truncateSync(join(f.ledger, file), 0)
  expect((await f.create(2)).items).toHaveLength(2)
  expect(f.warn.mock.calls).toEqual([['CURNUL_WITNESS_UNAVAILABLE']])
  expect(f.witnessFile()).toHaveLength(0)
  f.run('witness', f.backup(), 1)
  expect(f.witnessFile()).toHaveLength(0)
}, 60000)

it('detects two missing work events and one missing audit entry after complete source loss', async () => {
  const f = await fixture()
  await f.create(1)
  const archive = f.backup()
  const saved = readFileSync(archive)
  expect(f.run('witness', archive)).toStrictEqual({
    verified: true,
    relation: 'match',
    work: tally(1),
    audit: tally(1),
  })
  await f.create(2)
  await f.create(3)
  await f.call('invite', { role: 'member' })
  expect(f.warn).not.toHaveBeenCalled()
  const witnessed = f.witnessFile()
  rmSync(f.live, { recursive: true })
  expect(f.run('witness', archive, 2)).toStrictEqual({
    verified: true,
    relation: 'archive-behind',
    work: tally(1, 2),
    audit: tally(1, 1),
  })
  f.run('witness', archive, 1, { env: { CURNUL_WITNESS_KEY: f.wrong } })
  expect(existsSync(f.live)).toBe(false)
  expect(f.witnessFile().equals(witnessed)).toBe(true)
  expect(readFileSync(archive).equals(saved)).toBe(true)
}, 90000)

it('preserves committed writes with a wrong witness key and catches up both streams on the next valid write', async () => {
  const f = await fixture()
  await f.create(1)
  const original = f.witnessFile()
  vi.stubEnv('CURNUL_WITNESS_KEY', f.wrong)
  expect((await f.create(2)).items).toHaveLength(2)
  await f.call('invite', { role: 'member' })
  expect(f.warn.mock.calls).toEqual([
    ['CURNUL_WITNESS_UNAVAILABLE'],
    ['CURNUL_WITNESS_UNAVAILABLE'],
  ])
  expect(f.witnessFile().equals(original)).toBe(true)
  const ahead = f.backup()
  expect(f.run('witness', ahead, 2)).toStrictEqual({
    verified: true,
    relation: 'witness-behind',
    work: tally(1, 0, 1),
    audit: tally(1, 0, 1),
  })
  vi.stubEnv('CURNUL_WITNESS_KEY', f.key)
  expect((await f.call('state')).items).toHaveLength(2)
  expect(f.witnessFile().equals(original)).toBe(true)
  expect((await f.create(3)).items).toHaveLength(3)
  expect(f.warn).toHaveBeenCalledTimes(2)
  expect(f.run('witness', f.backup())).toStrictEqual({
    verified: true,
    relation: 'match',
    work: tally(3),
    audit: tally(2),
  })
  expect(f.run('witness', ahead, 2)).toStrictEqual({
    verified: true,
    relation: 'archive-behind',
    work: tally(2, 1),
    audit: tally(2),
  })
}, 90000)

it('does not create a ledger by default or initialize a missing witness while comparing', async () => {
  const f = await fixture(false)
  await f.create(1)
  expect(f.warn).not.toHaveBeenCalled()
  f.run('witness', f.backup(), 1)
  expect(readdirSync(f.ledger)).toEqual([])
}, 60000)

it('restore-checked blocks an archive missing a removal, then resets only the matching archive', async () => {
  const f = await fixture()
  await f.create(1)
  const reviewer = await f.joinReviewer()
  const owner = await f.call('state')
  const earlier = f.backup()
  await f.call('remove', memberGuard(owner, reviewer))
  const current = f.backup()
  const saved = readFileSync(current)
  const witnessed = f.witnessFile()
  rmSync(f.live, { recursive: true })

  expect(f.run('restore-checked', earlier, 2)).toStrictEqual({
    verified: true,
    relation: 'archive-behind',
    work: tally(1),
    audit: tally(3, 1),
  })
  expect(existsSync(f.live)).toBe(false)
  const restored = f.run('restore-checked', current)
  expect(restored).toMatchObject({
    relation: 'match',
    workspace: expect.stringMatching(/^[a-f0-9]{20}$/),
    items: 1,
    accounts: 2,
  })
  const fresh = restored.workspace
  expect(fresh).not.toBe(f.code)
  expect(readdirSync(f.live)).toEqual([fresh + '.sqlite'])
  expect(f.witnessFile().equals(witnessed)).toBe(true)
  expect(readFileSync(current).equals(saved)).toBe(true)

  const db = new DatabaseSync(join(f.live, fresh + '.sqlite'), {
    readOnly: true,
  })
  try {
    expect(
      db.prepare('SELECT role FROM accounts WHERE enabled=1').all(),
    ).toEqual([{ role: 'owner' }])
    expect(db.prepare('SELECT 1 FROM sessions').get()).toBeUndefined()
    expect(db.prepare('SELECT 1 FROM invites').get()).toBeUndefined()
    expect(
      db
        .prepare(
          "SELECT action FROM auth_log WHERE action IN ('remove','restore') ORDER BY rowid",
        )
        .all(),
    ).toEqual([{ action: 'remove' }, { action: 'restore' }])
  } finally {
    db.close()
  }
  const login = (password: string) =>
    execute(
      { action: 'login', code: fresh, name: f.name, password },
      '',
      f.live,
    )
  expect((await login(f.password)).body.ok).toBe(false)
  const { body } = await login(f.replacement)
  expect(body.ok && body.workspace?.members).toHaveLength(1)
}, 90000)

it('restore-checked refuses a lagging witness and a different event at the same position', async () => {
  const f = await fixture()
  await f.create(1)
  const source = join(f.live, f.code + '.sqlite')
  const original = readFileSync(source)
  vi.stubEnv('CURNUL_WITNESS_KEY', undefined)
  vi.stubEnv('CURNUL_WITNESS_DIR', undefined)
  await f.create(2)
  const archive = f.backup()
  const saved = readFileSync(source)
  expect(f.run('restore-checked', archive, 2)).toStrictEqual({
    verified: true,
    relation: 'witness-behind',
    work: tally(1, 0, 1),
    audit: tally(1),
  })
  expect(readdirSync(f.live)).toEqual([f.code + '.sqlite'])
  expect(readFileSync(source).equals(saved)).toBe(true)
  writeFileSync(source, original)
  const db = new DatabaseSync(source)
  try {
    db.exec("UPDATE auth_log SET target='alternate' WHERE action='register'")
  } finally {
    db.close()
  }
  const fork = f.backup()
  rmSync(f.live, { recursive: true })
  expect(f.run('restore-checked', fork, 2)).toStrictEqual({
    verified: true,
    relation: 'inconsistent',
    work: tally(1),
    audit: { ...tally(0), diverged: 1 },
  })
  expect(existsSync(f.live)).toBe(false)
}, 90000)

it('restore-checked fails closed on missing, damaged or unauthenticated witnesses', async () => {
  const f = await fixture()
  const archive = f.backup()
  rmSync(f.live, { recursive: true })
  const saved = f.witnessFile()
  for (const key of [undefined, f.wrong]) {
    f.run('restore-checked', archive, 1, { env: { CURNUL_WITNESS_KEY: key } })
    expect(f.witnessFile().equals(saved)).toBe(true)
  }
  const path = join(f.ledger, readdirSync(f.ledger)[0])
  truncateSync(path)
  f.run('restore-checked', archive, 1)
  expect(f.witnessFile()).toHaveLength(0)
  rmSync(path)
  f.run('restore-checked', archive, 1)
  expect(readdirSync(f.ledger)).toEqual([])
  expect(existsSync(f.live)).toBe(false)
}, 90000)

it('restore-checked keeps the destination separate from the witness directory', async () => {
  const f = await fixture()
  const archive = f.backup()
  const saved = f.witnessFile()
  const entries = readdirSync(f.root).sort()
  for (const path of [f.ledger, f.root, join(f.ledger, 'absent')]) {
    f.run('restore-checked', archive, 1, { env: { CURNUL_DR_DIR: path } })
    expect(readdirSync(f.root).sort()).toEqual(entries)
    expect(f.witnessFile().equals(saved)).toBe(true)
  }
}, 90000)

it('restore-checked requires local mode and a distinct new owner password', async () => {
  const f = await fixture()
  const archive = f.backup()
  rmSync(f.live, { recursive: true })
  const error = 'INVALID_INPUT'
  for (const mode of ['prod', 'dev'] as const)
    f.run('restore-checked', archive, 1, { mode, error })
  for (const password of [undefined, f.password, f.pass, f.key])
    f.run('restore-checked', archive, 1, {
      error,
      env: { CURNUL_NEW_OWNER_PASSWORD: password },
    })
  expect(existsSync(f.live)).toBe(false)
}, 90000)
