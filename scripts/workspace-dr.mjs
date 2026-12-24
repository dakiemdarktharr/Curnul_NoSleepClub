// Operator only. Never accept an archive or path from an HTTP request.
import { backup, DatabaseSync } from 'node:sqlite'
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from 'node:crypto'
import {
  link,
  mkdir,
  mkdtemp,
  open,
  readFile,
  rm,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { tmpdir, homedir } from 'node:os'
import { resetForRestore } from '../server/restore.ts'
import { downloadWorkspace, publishWorkspace } from '../server/drBlob.ts'

const max = 4 * 1024 * 1024
const id = () => randomBytes(10).toString('hex')
const [operation, env, code, file, ...extra] = process.argv.slice(2)
const pass = process.env.CURNUL_BACKUP_PASSPHRASE
const password = process.env.CURNUL_NEW_OWNER_PASSWORD
const local = resolve(
  process.env.CURNUL_DR_DIR || join(homedir(), '.curnul-local'),
)
const header = Buffer.from('CURNUL-DR-1/')
const fail = (label) => {
  throw Error(label)
}
function key(salt) {
  return scryptSync(pass, salt, 32, {
    N: 131072,
    r: 8,
    p: 1,
    maxmem: 180 * 1024 * 1024,
  })
}
function seal(bytes) {
  const salt = randomBytes(16),
    iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key(salt), iv)
  cipher.setAAD(Buffer.from('CURNUL-DR-1/' + env + '/' + code))
  return Buffer.concat([
    header,
    salt,
    iv,
    cipher.update(bytes),
    cipher.final(),
    cipher.getAuthTag(),
  ])
}
function unseal(bytes) {
  const n = header.length
  if (
    bytes.length <= n + 44 ||
    bytes.length > max + n + 44 ||
    !bytes.subarray(0, n).equals(header)
  )
    fail('INVALID_ARCHIVE')
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key(bytes.subarray(n, n + 16)),
    bytes.subarray(n + 16, n + 28),
  )
  decipher.setAAD(Buffer.from('CURNUL-DR-1/' + env + '/' + code))
  decipher.setAuthTag(bytes.subarray(-16))
  try {
    return Buffer.concat([
      decipher.update(bytes.subarray(n + 28, -16)),
      decipher.final(),
    ])
  } catch {
    fail('INVALID_ARCHIVE')
  }
}
async function publish(path, bytes) {
  const stage = join(dirname(path), '.stage-' + id() + '.local')
  const f = await open(stage, 'wx', 0o600)
  try {
    try {
      await f.writeFile(bytes)
      await f.sync()
    } finally {
      await f.close()
    }
    await link(stage, path)
  } finally {
    await unlink(stage)
  }
}
function check(db, expected) {
  db.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON;')
  const meta = db.prepare('SELECT workspace_code FROM meta').all()
  if (meta.length !== 1 || meta[0].workspace_code !== expected)
    fail('WORKSPACE_MISMATCH')
  if (
    db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
    db.prepare('PRAGMA foreign_key_check').get()
  )
    fail('INVALID_ARCHIVE')
  const count = (table) =>
    Number(db.prepare('SELECT COUNT(*) n FROM ' + table).get().n)
  return {
    items: count('work_items'),
    events: count('work_history'),
    accounts: count('accounts'),
  }
}
async function run(stage) {
  if (
    extra.length ||
    !['backup', 'restore'].includes(operation) ||
    !['prod', 'dev', 'local'].includes(env) ||
    !code ||
    !/^[a-f0-9]{20}$/.test(code) ||
    !file?.endsWith('.curnul-backup') ||
    !pass ||
    pass.trim().length < 24 ||
    pass.length > 256
  )
    fail('INVALID_INPUT')
  if (
    env !== 'local' &&
    (!process.env.BLOB_READ_WRITE_TOKEN || process.env.CURNUL_DR_TARGET !== env)
  )
    fail('REMOTE_NOT_SELECTED')
  const target = resolve(file)
  if (operation === 'backup') {
    if (env === 'local') {
      const source = join(local, code + '.sqlite')
      if ((await stat(source)).size > max) fail('CAPACITY')
      const db = new DatabaseSync(source, { readOnly: true })
      try {
        await backup(db, stage)
      } finally {
        db.close()
      }
    } else
      await writeFile(stage, await downloadWorkspace(code, env), {
        mode: 0o600,
        flag: 'wx',
      })
    const db = new DatabaseSync(stage)
    let counts
    try {
      counts = check(db, code)
      db.exec('PRAGMA secure_delete=ON')
      if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='review_declines'").get())
        db.exec('DELETE FROM review_declines')
      if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='review_responses'").get())
        db.exec('DELETE FROM review_responses')
      if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='review_availability'").get())
        db.exec('DELETE FROM review_availability')
      if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='status_passes'").get())
        db.exec('DELETE FROM status_passes')
      if(db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='federated_accounts'").get())
        db.exec('DELETE FROM federated_accounts')
      if (
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='account_totp'",
          )
          .get()
      )
        db.exec('DELETE FROM account_totp')
      if (
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='account_recovery'",
          )
          .get()
      )
        db.exec('DELETE FROM account_recovery')
      db.exec(
        `DELETE FROM sessions; DELETE FROM invites; DELETE FROM work_retries;
         UPDATE accounts SET salt='',secret='',enabled=0 WHERE role<>'owner'; VACUUM`,
      )
      check(db, code)
    } finally {
      db.close()
    }
    const bytes = await readFile(stage)
    if (bytes.length > max) fail('CAPACITY')
    // A backup is not ready until a disposable restore also fits the write budget.
    const probe = new DatabaseSync(stage)
    try {
      const trial = id()
      await resetForRestore(probe, code, trial, randomBytes(32).toString('hex'))
      check(probe, trial)
    } finally {
      probe.close()
    }
    if ((await stat(stage)).size > max - 576 * 1024) fail('CAPACITY')
    await publish(target, seal(bytes))
    return counts
  }
  if (!password || password === pass) fail('INVALID_INPUT')
  if ((await stat(target)).size > max + header.length + 44)
    fail('INVALID_ARCHIVE')
  await writeFile(stage, unseal(await readFile(target)), {
    mode: 0o600,
    flag: 'wx',
  })
  const fresh = id()
  const db = new DatabaseSync(stage)
  let counts
  try {
    const before = check(db, code)
    await resetForRestore(db, code, fresh, password)
    counts = check(db, fresh)
    if (
      before.accounts !== counts.accounts ||
      before.items !== counts.items ||
      before.events > counts.events
    )
      fail('INVALID_ARCHIVE')
  } finally {
    db.close()
  }
  const bytes = await readFile(stage)
  if (bytes.length > max - 576 * 1024) fail('CAPACITY')
  if (env === 'local') {
    await mkdir(local, { recursive: true, mode: 0o700 })
    await publish(join(local, fresh + '.sqlite'), bytes)
  } else {
    // Retain the candidate ID even when a remote write acknowledgement is lost.
    console.error('Candidate workspace ' + fresh + ' (unverified)')
    await publishWorkspace(fresh, env, bytes)
  }
  return { ...counts, workspace: fresh }
}
try {
  const dir = await mkdtemp(join(tmpdir(), 'curnul-dr-'))
  try {
    console.log(JSON.stringify(await run(join(dir, 'snapshot.sqlite'))))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
} catch (e) {
  const safe = [
    'INVALID_INPUT',
    'INVALID_ARCHIVE',
    'WORKSPACE_MISMATCH',
    'REMOTE_NOT_SELECTED',
    'CAPACITY',
    'BLOB_VERIFY_FAILED',
    'BLOB_READ_FAILED',
    'BLOB_PUBLISH_FAILED',
  ]
  console.error(
    safe.includes(e.message)
      ? e.message
      : e.code === 'EEXIST'
        ? 'DESTINATION_EXISTS'
        : 'DR_FAILED',
  )
  process.exitCode = 1
}
