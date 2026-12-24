// Operator only. Never accept an archive or path from an HTTP request.
import { backup, DatabaseSync } from 'node:sqlite'
import {
  createHash,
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
  realpath,
  rm,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises'
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path'
import { tmpdir, homedir } from 'node:os'
import { resetForRestore } from '../server/restore.ts'

const max = 4 * 1024 * 1024
const id = () => randomBytes(10).toString('hex')
const [operation, env, code, file, ...extra] = process.argv.slice(2)
const pass = process.env.CURNUL_BACKUP_PASSPHRASE
const witnessing = operation === 'witness'
const checkedRestore = operation === 'restore-checked'
const comparing = operation === 'compare' || witnessing
const verifying = operation === 'verify' || comparing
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
// Only named checkpoints carry this row. The encrypted snapshot protects
// its capture time and nonce. The metadata never enters a restored workspace.
function takeCheckpoint(db) {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='dr_checkpoint'",
      )
      .get()
  )
    return {}
  const rows = db.prepare('SELECT started,nonce FROM dr_checkpoint').all()
  if (
    rows.length !== 1 ||
    !Number.isSafeInteger(rows[0].started) ||
    !/^[0-9]{13}$/.test(String(rows[0].started)) ||
    typeof rows[0].nonce !== 'string' ||
    !/^[0-9a-f]{24}$/.test(rows[0].nonce)
  )
    fail('INVALID_ARCHIVE')
  db.exec('DROP TABLE dr_checkpoint')
  return { startedAt: rows[0].started, nonce: rows[0].nonce }
}

// Verify exactly the bytes used by compare. Only disposable copies are reset.
async function rehearse(stage, target, password) {
  const archive = await stat(target)
  if (!archive.isFile() || archive.size > max + header.length + 44)
    fail('INVALID_ARCHIVE')
  const original = unseal(await readFile(target))
  await writeFile(stage, original, {
    mode: 0o600,
    flag: 'wx',
  })
  const fresh = id()
  const db = new DatabaseSync(stage)
  let counts
  try {
    const before = check(db, code)
    const meta = takeCheckpoint(db)
    const generation =
      /^[a-f0-9]{24}-([0-9]{13})-([a-f0-9]{24})[.]curnul-backup$/.exec(
        basename(target),
      )
    if (
      generation &&
      (meta.startedAt !== Number(generation[1]) || meta.nonce !== generation[2])
    )
      fail('INVALID_ARCHIVE')
    await resetForRestore(db, code, fresh, password)
    counts = { ...check(db, fresh), ...(verifying ? meta : {}) }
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
  return { original, fresh, bytes, counts }
}

function compareAudit(first, second) {
  const log = (db) =>
    db
      .prepare('SELECT at,actor,action,target FROM auth_log ORDER BY rowid')
      .all()
  const a = log(first),
    b = log(second)
  let common = 0
  while (
    common < a.length &&
    common < b.length &&
    JSON.stringify(a[common]) === JSON.stringify(b[common])
  )
    common++
  // After a fork, count both tails independently. These are not net changes.
  const tail = (rows) => {
    const rest = rows.slice(common)
    return {
      entries: rest.length,
      removals: rest.filter((r) => r.action === 'remove').length,
      roleChanges: rest.filter((r) => r.action === 'setRole').length,
    }
  }
  return { common, firstTail: tail(a), secondTail: tail(b) }
}

// Resolve existing ancestors without creating a destination after source loss.
async function destinationPath(path) {
  try {
    return await realpath(path)
  } catch (error) {
    if (error.code !== 'ENOENT' || dirname(path) === path) throw error
    return join(await destinationPath(dirname(path)), basename(path))
  }
}
function inside(root, path) {
  const r = relative(root, path)
  return !isAbsolute(r) && r !== '..' && !r.startsWith('..' + sep)
}

async function witness(stage, original) {
  const { compareWitness } = await import('../server/witness.ts')
  const { withWitness } = await import('../server/witnessFile.ts')
  const copy = stage + '-original'
  await writeFile(copy, original, { mode: 0o600, flag: 'wx' })
  const db = new DatabaseSync(copy, { readOnly: true })
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON')
    if (checkedRestore) {
      const dir = await realpath(process.env.CURNUL_WITNESS_DIR)
      const dest = await destinationPath(local)
      if (inside(dir, dest) || inside(dest, dir)) fail('INVALID_WITNESS')
    }
    const result = withWitness(code, undefined, (ledger, key) =>
      compareWitness(db, ledger, code, key),
    )
    const streams = [result.work, result.audit]
    const ahead = streams.some((s) => s.missingFromWitness)
    const behind = streams.some((s) => s.missingFromArchive)
    const relation =
      streams.some((s) => s.diverged) || (ahead && behind)
        ? 'inconsistent'
        : behind
          ? 'archive-behind'
          : ahead
            ? 'witness-behind'
            : 'match'
    if (relation !== 'match') process.exitCode = 2
    return { verified: true, relation, ...result }
  } catch {
    fail('INVALID_WITNESS')
  } finally {
    db.close()
  }
}

async function compare(stage, first, second) {
  const { compareArchives } = await import('../server/archiveComparison.ts')
  const originals = []
  const times = []
  try {
    for (const target of [first, second]) {
      const path = stage + '-' + originals.length
      const { original, counts } = await rehearse(
        path,
        target,
        randomBytes(32).toString('hex'),
      )
      times.push(counts.startedAt)
      const copy = path + '-original'
      await writeFile(copy, original, { mode: 0o600, flag: 'wx' })
      const db = new DatabaseSync(copy, { readOnly: true })
      originals.push(db)
      db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON')
    }
    const [a, b] = originals
    const [left, right] = times
    const checkpointOrder =
      !left || !right
        ? 'unknown'
        : left < right
          ? 'forward'
          : left > right
            ? 'reverse'
            : 'same-start'
    return {
      verified: true,
      checkpointOrder,
      ...compareArchives(a, b),
      audit: compareAudit(a, b),
    }
  } finally {
    for (const db of originals) db.close()
  }
}

async function run(stage) {
  if (
    ((witnessing || checkedRestore) && env !== 'local') ||
    (comparing && !witnessing
      ? extra.length !== 1 || !extra[0].endsWith('.curnul-backup')
      : extra.length !== 0) ||
    ![
      'backup',
      'restore',
      'restore-checked',
      'verify',
      'compare',
      'witness',
    ].includes(operation) ||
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
    !verifying &&
    env !== 'local' &&
    (!process.env.BLOB_READ_WRITE_TOKEN || process.env.CURNUL_DR_TARGET !== env)
  )
    fail('REMOTE_NOT_SELECTED')
  const target = resolve(file)
  if (operation === 'backup') {
    const nonce = process.env.CURNUL_CHECKPOINT_NONCE
    const startedAt = Date.now()
    let capturedVersion
    if (nonce !== undefined && !/^[0-9a-f]{24}$/.test(nonce))
      fail('INVALID_INPUT')
    if (env === 'local') {
      const source = join(local, code + '.sqlite')
      if ((await stat(source)).size > max) fail('CAPACITY')
      const db = new DatabaseSync(source, { readOnly: true })
      try {
        await backup(db, stage)
      } finally {
        db.close()
      }
    } else {
      const { downloadWorkspace } = await import('../server/drBlob.ts')
      await writeFile(
        stage,
        await downloadWorkspace(code, env, (tag) => {
          capturedVersion = createHash('sha256').update(tag).digest('hex')
        }),
        {
          mode: 0o600,
          flag: 'wx',
        },
      )
    }
    const db = new DatabaseSync(stage)
    let counts
    try {
      counts = check(db, code)
      if (
        db
          .prepare("SELECT 1 FROM sqlite_schema WHERE name='dr_checkpoint'")
          .get()
      )
        fail('INVALID_ARCHIVE')
      if (nonce) {
        db.exec(
          'CREATE TABLE dr_checkpoint(started INTEGER NOT NULL,nonce TEXT NOT NULL) STRICT',
        )
        db.prepare('INSERT INTO dr_checkpoint VALUES(?,?)').run(
          startedAt,
          nonce,
        )
      }
      db.exec('PRAGMA secure_delete=ON')
      if (
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='retired_accounts'",
          )
          .get()
      )
        db.exec('DELETE FROM retired_accounts')
      if (
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='review_pair_declines'",
          )
          .get()
      )
        db.exec('DELETE FROM review_pair_declines')
      if (
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='review_pairs'",
          )
          .get()
      )
        db.exec(
          "UPDATE review_pairs SET booking='',secondary='',cosigned=0,revision=0",
        )
      if (
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='review_declines'",
          )
          .get()
      )
        db.exec('DELETE FROM review_declines')
      if (
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='review_responses'",
          )
          .get()
      )
        db.exec('DELETE FROM review_responses')
      const hasTable = db.prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?",
      )
      for (const table of [
        'review_availability',
        'review_slots',
        'review_notices',
        'project_authorities',
      ]) {
        if (hasTable.get(table)) db.exec('DELETE FROM ' + table)
      }
      if (
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='status_passes'",
          )
          .get()
      )
        db.exec('DELETE FROM status_passes')
      if (
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='federated_accounts'",
          )
          .get()
      )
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
         UPDATE accounts SET salt='',secret='',enabled=0,failures=0,blockedUntil=0 WHERE role<>'owner'; VACUUM`,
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
      takeCheckpoint(probe)
      const trial = id()
      await resetForRestore(probe, code, trial, randomBytes(32).toString('hex'))
      check(probe, trial)
    } finally {
      probe.close()
    }
    if ((await stat(stage)).size > max - 576 * 1024) fail('CAPACITY')
    await publish(target, seal(bytes))
    return nonce ? { ...counts, startedAt, nonce, capturedVersion } : counts
  }
  // Verification authenticates the original environment and source, but
  // exercises the restore only inside the disposable staging directory.
  const password = verifying
    ? randomBytes(32).toString('hex')
    : process.env.CURNUL_NEW_OWNER_PASSWORD
  if (
    !password ||
    password === pass ||
    (checkedRestore && password === process.env.CURNUL_WITNESS_KEY)
  )
    fail('INVALID_INPUT')
  if (operation === 'compare') return compare(stage, target, resolve(extra[0]))
  const { original, fresh, bytes, counts } = await rehearse(
    stage,
    target,
    password,
  )
  if (witnessing || checkedRestore) {
    const report = await witness(stage, original)
    if (witnessing || report.relation !== 'match') return report
  }
  if (verifying) return { ...counts, verified: true }
  if (env === 'local') {
    await mkdir(local, { recursive: true, mode: 0o700 })
    await publish(join(local, fresh + '.sqlite'), bytes)
  } else {
    const { publishWorkspace } = await import('../server/drBlob.ts')
    // Retain the candidate ID even when a remote write acknowledgement is lost.
    console.error('Candidate workspace ' + fresh + ' (unverified)')
    await publishWorkspace(fresh, env, bytes)
  }
  return {
    ...counts,
    workspace: fresh,
    ...(checkedRestore ? { relation: 'match' } : {}),
  }
}
try {
  const dir = await mkdtemp(join(tmpdir(), 'curnul-dr-'))
  let result
  try {
    result = await run(join(dir, 'snapshot.sqlite'))
    // Restore operators need the published destination even if cleanup fails.
    if (!comparing) console.log(JSON.stringify(result))
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  }
  if (comparing) console.log(JSON.stringify(result))
} catch (e) {
  const safe = [
    'INVALID_INPUT',
    'INVALID_WITNESS',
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
