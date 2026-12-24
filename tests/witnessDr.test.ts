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
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { execute } from '../server/service'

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
  async function call(action: string, fields: object = {}) {
    const result = await execute(
      { ...fields, action, actorId: actor.id, sessionTag },
      cookie,
      live,
    )
    if (!result.body.ok || !result.body.workspace)
      throw Error('Service action failed')
    return result.body.workspace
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
    operation: 'backup' | 'witness',
    archive: string,
    status = 0,
    selected = key,
  ) {
    const result = spawnSync(
      process.execPath,
      ['scripts/workspace-dr.mjs', operation, 'local', code, archive],
      {
        encoding: 'utf8',
        timeout: 30000,
        env: {
          ...process.env,
          NODE_NO_WARNINGS: '1',
          CURNUL_DR_DIR: live,
          CURNUL_BACKUP_PASSPHRASE: pass,
          CURNUL_NEW_OWNER_PASSWORD: undefined,
          CURNUL_WITNESS_DIR: ledger,
          CURNUL_WITNESS_KEY: selected,
        },
      },
    )
    const output = result.stdout + result.stderr
    for (const secret of secrets) expect(output.includes(secret)).toBe(false)
    expect(result.status).toBe(status)
    if (status === 1) {
      expect(result.stdout).toBe('')
      expect(result.stderr.trim()).toBe('INVALID_WITNESS')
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
  f.run('witness', archive, 1, f.wrong)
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
