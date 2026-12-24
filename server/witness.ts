import { createHmac, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

const streams = ['work', 'audit'] as const
type Stream = (typeof streams)[number]
type Rows = Record<Stream, Buffer[]>
const schema = [
  'CREATE TABLE witness_header(id INTEGER PRIMARY KEY CHECK(id=1),work INTEGER NOT NULL,audit INTEGER NOT NULL,digest BLOB NOT NULL CHECK(length(digest)=32)) STRICT',
  ...streams.map(
    (name) =>
      'CREATE TABLE witness_' +
      name +
      '(ordinal INTEGER PRIMARY KEY,digest BLOB NOT NULL CHECK(length(digest)=32)) STRICT',
  ),
]

function invalid(): never {
  throw Error('INVALID_WITNESS')
}

function mac(
  key: Buffer,
  code: string,
  domain: Stream | 'header',
  ...values: unknown[]
) {
  return createHmac('sha256', key).update(
    JSON.stringify(['curnul:witness:v1', code, domain, ...values]),
  )
}

// The caller pins the committed source for the duration of both scans.
// Keep independent digests so one edited event affects only its own position.
function fingerprints(db: DatabaseSync, code: string, key: Buffer): Rows {
  const [meta, extra] = db
    .prepare('SELECT workspace_code FROM main.meta LIMIT 2')
    .all()
  if (extra || meta?.workspace_code !== code) invalid()
  const work: Buffer[] = []
  const audit: Buffer[] = []
  let previous = 0
  for (const { seq, item, actor, actor_role, event, revision } of db
    .prepare(
      'SELECT seq,item,actor,actor_role,event,revision FROM main.work_history ORDER BY seq',
    )
    .iterate()) {
    if (
      typeof seq !== 'number' ||
      !Number.isSafeInteger(seq) ||
      seq <= previous ||
      [item, actor, actor_role, event].some(
        (value) => typeof value !== 'string',
      ) ||
      (revision !== null && typeof revision !== 'string')
    )
      invalid()
    previous = seq
    work.push(
      mac(
        key,
        code,
        'work',
        work.length + 1,
        seq,
        item,
        actor,
        actor_role,
        event,
        revision,
      ).digest(),
    )
  }
  for (const { at, actor, action, target } of db
    .prepare('SELECT at,actor,action,target FROM main.auth_log ORDER BY rowid')
    .iterate()) {
    if (
      [at, actor, action, target].some(
        (value) => value !== null && typeof value !== 'string',
      )
    )
      invalid()
    audit.push(
      mac(
        key,
        code,
        'audit',
        audit.length + 1,
        at,
        actor,
        action,
        target,
      ).digest(),
    )
  }
  return { work, audit }
}

// Counts delimit the two fixed-width streams. Authenticating both streams
// also distinguishes ledger tampering from ordinary changes in the source.
function seal(rows: Rows, code: string, key: Buffer) {
  const header = mac(key, code, 'header', rows.work.length, rows.audit.length)
  for (const name of streams)
    for (const digest of rows[name]) header.update(digest)
  return header.digest()
}

function readLedger(
  db: DatabaseSync,
  code: string,
  key: Buffer,
  append: boolean,
): Rows | undefined {
  const objects = db.prepare('SELECT sql FROM main.sqlite_schema LIMIT 4').all()
  if (
    !objects.length &&
    append &&
    db.prepare('PRAGMA main.schema_version').get()?.schema_version === 0
  )
    return
  if (
    objects.length !== schema.length ||
    !schema.every((sql) => objects.some((row) => row.sql === sql))
  )
    invalid()
  const [header, extra] = db
    .prepare('SELECT id,work,audit,digest FROM main.witness_header LIMIT 2')
    .all()
  if (
    !header ||
    extra ||
    header.id !== 1 ||
    !(header.digest instanceof Uint8Array)
  )
    invalid()
  const rows: Rows = { work: [], audit: [] }
  for (const name of streams) {
    for (const { ordinal, digest } of db
      .prepare(
        'SELECT ordinal,digest FROM main.witness_' + name + ' ORDER BY ordinal',
      )
      .iterate()) {
      if (
        ordinal !== rows[name].length + 1 ||
        !(digest instanceof Uint8Array) ||
        digest.length !== 32
      )
        invalid()
      rows[name].push(Buffer.from(digest))
    }
    if (rows[name].length !== header[name]) invalid()
  }
  if (!timingSafeEqual(header.digest, seal(rows, code, key))) invalid()
  return rows
}

function differences(archive: Buffer[], witness: Buffer[]) {
  const common = Math.min(archive.length, witness.length)
  let matched = 0
  for (let i = 0; i < common; i++)
    if (timingSafeEqual(archive[i], witness[i])) matched++
  return {
    matched,
    missingFromArchive: witness.length - common,
    missingFromWitness: archive.length - common,
    diverged: common - matched,
  }
}

function transaction<T>(
  db: DatabaseSync,
  code: string,
  key: string,
  append: boolean,
  task: (secret: Buffer, existing?: Rows) => T,
): T {
  let started = false
  try {
    if (
      typeof code !== 'string' ||
      !/^[a-f0-9]{20}$/.test(code) ||
      typeof key !== 'string' ||
      !/^[a-f0-9]{64}$/.test(key)
    )
      invalid()
    if (db.isTransaction && append) invalid()
    if (!db.isTransaction) {
      db.exec(append ? 'BEGIN IMMEDIATE' : 'BEGIN')
      started = true
    }
    const secret = Buffer.from(key, 'hex')
    const result = task(secret, readLedger(db, code, secret, append))
    if (started) db.exec('COMMIT')
    return result
  } catch (error) {
    if (started) {
      try {
        db.exec('ROLLBACK')
      } catch {
        invalid()
      }
    }
    if (error instanceof Error && error.message === 'WITNESS_CONFLICT')
      throw Error('WITNESS_CONFLICT')
    return invalid()
  }
}

export function appendWitness(
  source: DatabaseSync,
  ledger: DatabaseSync,
  code: string,
  key: string,
): void {
  transaction(ledger, code, key, true, (secret, existing) => {
    const current = fingerprints(source, code, secret)
    if (existing) {
      for (const name of streams) {
        const result = differences(current[name], existing[name])
        if (result.missingFromArchive || result.diverged)
          throw Error('WITNESS_CONFLICT')
      }
      if (
        streams.every((name) => current[name].length === existing[name].length)
      )
        return
    } else {
      for (const sql of schema) ledger.exec(sql)
    }
    for (const name of streams) {
      const insert = ledger.prepare(
        'INSERT INTO main.witness_' + name + '(ordinal,digest) VALUES(?,?)',
      )
      for (let i = existing?.[name].length ?? 0; i < current[name].length; i++)
        insert.run(i + 1, current[name][i])
    }
    ledger
      .prepare(
        'INSERT INTO main.witness_header(id,work,audit,digest) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET work=excluded.work,audit=excluded.audit,digest=excluded.digest',
      )
      .run(
        current.work.length,
        current.audit.length,
        seal(current, code, secret),
      )
  })
}

export function compareWitness(
  source: DatabaseSync,
  ledger: DatabaseSync,
  code: string,
  key: string,
) {
  return transaction(ledger, code, key, false, (secret, existing) => {
    if (!existing) invalid()
    const archive = fingerprints(source, code, secret)
    return {
      work: differences(archive.work, existing.work),
      audit: differences(archive.audit, existing.audit),
    }
  })
}
