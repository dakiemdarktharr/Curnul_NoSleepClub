// Offline drill for synthetic fixtures. The checksum detects accidental damage.
// The operator must obtain the source DB and its workspace code from a trusted pair.
import { createHash, randomUUID } from 'node:crypto'
import { closeSync, linkSync, openSync, unlinkSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const maxBytes = 4 * 1024 * 1024
const fields = [
  'id',
  'title',
  'source',
  'evidence',
  'role',
  'authorId',
  'version',
]

function invalid(): never {
  throw new Error('INVALID_ARCHIVE')
}

function checkCode(code: unknown): asserts code is string {
  if (typeof code !== 'string' || !/^[a-f0-9]{20}$/.test(code)) invalid()
}

function exact(
  value: unknown,
  keys: string[],
): asserts value is Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    !keys.every((key) => Object.hasOwn(value, key))
  )
    invalid()
}

function field(value: unknown, limit: number) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > limit ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)
  )
    invalid()
  return value
}

function item(value: unknown) {
  exact(value, fields)
  const { role, version } = value
  if (
    typeof role !== 'string' ||
    !['detect', 'write', 'test', 'approve'].includes(role) ||
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    version < 1
  )
    invalid()
  return {
    id: field(value.id, 100),
    title: field(value.title, 140),
    source: field(value.source, 240),
    evidence: field(value.evidence, 1500),
    role,
    authorId: field(value.authorId, 100),
    version,
  }
}

function checksum(code: string, items: unknown[]) {
  return createHash('sha256')
    .update(JSON.stringify({ code, items }))
    .digest('hex')
}

export function archive(db: DatabaseSync, code: string): Buffer {
  checkCode(code)
  if (
    !db
      .prepare(
        "SELECT 1 FROM pragma_table_info('meta') WHERE name='workspace_code'",
      )
      .get() ||
    db.prepare('SELECT workspace_code FROM meta').get()?.workspace_code !== code
  )
    throw Error('WORKSPACE_MISMATCH')
  // This older format has no project column. Never silently flatten private projects.
  if (
    db
      .prepare(
        "SELECT 1 FROM work_items WHERE json_extract(data,'$.projectId') IS NOT NULL",
      )
      .get()
  )
    throw Error('PROJECT_ARCHIVE_REQUIRED')
  const items = db
    .prepare(
      `
    SELECT id, json_extract(data,'$.title') AS title, json_extract(data,'$.source') AS source,
      json_extract(data,'$.evidence') AS evidence, json_extract(data,'$.role') AS role,
      json_extract(data,'$.authorId') AS authorId, json_extract(data,'$.version') AS version
    FROM work_items ORDER BY id
  `,
    )
    .all()
    .map(item)
  const bytes = Buffer.from(
    JSON.stringify({ code, items, checksum: checksum(code, items) }),
  )
  if (bytes.length > maxBytes) invalid()
  return bytes
}

export function recover(bytes: Buffer, code: string, output: string): void {
  checkCode(code)
  if (!Buffer.isBuffer(bytes) || bytes.length > maxBytes) invalid()
  let envelope: unknown
  try {
    envelope = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(bytes),
    )
  } catch {
    invalid()
  }
  exact(envelope, ['code', 'items', 'checksum'])
  checkCode(envelope.code)
  if (envelope.code !== code) throw new Error('WORKSPACE_MISMATCH')
  if (
    !Array.isArray(envelope.items) ||
    envelope.checksum !== checksum(code, envelope.items)
  )
    invalid()
  const rows = envelope.items.map(item)

  // Build beside the requested path. A hard link publishes a complete database
  // atomically and fails on an existing destination, including a concurrent restore.
  const target = resolve(output)
  const stage = join(dirname(target), '.recovery-' + randomUUID() + '.sqlite')
  closeSync(openSync(stage, 'wx', 0o600))
  try {
    const db = new DatabaseSync(stage)
    try {
      db.exec(`
        PRAGMA trusted_schema=OFF;
        BEGIN IMMEDIATE;
        CREATE TABLE recovered_items (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 140),
          source TEXT NOT NULL CHECK(length(source) BETWEEN 1 AND 240),
          evidence TEXT NOT NULL CHECK(length(evidence) BETWEEN 1 AND 1500),
          role TEXT NOT NULL CHECK(role IN ('detect','write','test','approve')),
          authorId TEXT NOT NULL,
          version INTEGER NOT NULL CHECK(version >= 1),
          state TEXT NOT NULL DEFAULT 'pending' CHECK(state='pending'),
          shared INTEGER NOT NULL DEFAULT 0 CHECK(shared=0),
          granted INTEGER NOT NULL DEFAULT 0 CHECK(granted=0),
          confirmed INTEGER NOT NULL DEFAULT 0 CHECK(confirmed=0),
          UNIQUE(authorId,source,role)
        ) STRICT;
      `)
      const insert = db.prepare(`
        INSERT INTO recovered_items (id,title,source,evidence,role,authorId,version)
        VALUES (?,?,?,?,?,?,?)
      `)
      for (const row of rows) {
        insert.run(
          row.id,
          row.title,
          row.source,
          row.evidence,
          row.role,
          row.authorId,
          row.version,
        )
      }
      db.exec('COMMIT')
      if (
        db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok' ||
        db.prepare('SELECT COUNT(*) AS n FROM recovered_items').get()?.n !==
          rows.length
      )
        invalid()
    } finally {
      db.close()
    }
    linkSync(stage, target)
  } finally {
    unlinkSync(stage)
  }
}
