import { createHmac, randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { appendWitness, compareWitness } from '../server/witness'

const code = '1234567890abcdef1234'
const key = randomBytes(32).toString('hex')
const invalid = /^INVALID_WITNESS$/
const conflict = /^WITNESS_CONFLICT$/
let dir: string
let path: string
let source: DatabaseSync
let ledger: DatabaseSync

function add(n: number) {
  source
    .prepare('INSERT INTO work_history VALUES(?,?,?,?,?,?)')
    .run(
      n * 10,
      'private-item-' + n,
      'private-actor-' + n,
      'private-role-' + n,
      JSON.stringify({ note: 'private-event-' + n }),
      n % 2 ? JSON.stringify({ title: 'private-revision-' + n }) : null,
    )
  source
    .prepare(
      'INSERT INTO auth_log(rowid,at,actor,action,target) VALUES(?,?,?,?,?)',
    )
    .run(
      n * 20,
      'private-date-' + (10 - n),
      'private-admin-' + n,
      'private-action-' + n,
      'private-target-' + n,
    )
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'curnul-witness-'))
  path = join(dir, 'ledger.sqlite')
  ledger = new DatabaseSync(path)
  source = new DatabaseSync(':memory:')
  source.exec(`CREATE TABLE meta(organization TEXT NOT NULL,workspace_code TEXT NOT NULL);
    CREATE TABLE work_history(seq INTEGER PRIMARY KEY,item TEXT NOT NULL,actor TEXT NOT NULL,
      actor_role TEXT NOT NULL,event TEXT NOT NULL,revision TEXT);
    CREATE TABLE auth_log(at TEXT,actor TEXT,action TEXT,target TEXT)`)
  source
    .prepare('INSERT INTO meta VALUES(?,?)')
    .run('private-organization', code)
  // Noncontiguous sequences are valid. Neither insertion time nor event time orders the rows.
  add(2)
  add(1)
})
afterEach(() => {
  source.close()
  ledger.close()
  rmSync(dir, { recursive: true, force: true })
})

const append = () => appendWitness(source, ledger, code, key)
const compare = () => compareWitness(source, ledger, code, key)
const tally = (
  matched: number,
  missingFromArchive = 0,
  missingFromWitness = 0,
  diverged = 0,
) => ({ matched, missingFromArchive, missingFromWitness, diverged })
const equal = (n: number) => ({ work: tally(n), audit: tally(n) })

it('initializes an empty history, appends each stream independently and permits exact replay', () => {
  source.exec('DELETE FROM work_history; DELETE FROM auth_log')
  expect(compare).toThrow(invalid)
  append()
  expect(compare()).toStrictEqual(equal(0))
  add(1)
  source.exec('DELETE FROM auth_log')
  expect(compare()).toStrictEqual({ work: tally(0, 0, 1), audit: tally(0) })
  append()
  source.exec(
    "INSERT INTO auth_log VALUES('private-date','private-admin','private-action','private-target')",
  )
  expect(compare()).toStrictEqual({ work: tally(1), audit: tally(0, 0, 1) })
  append()
  append()
  expect(compare()).toStrictEqual(equal(1))
})

it('persists only authenticated digests and counts, even after reopening both views read-only', () => {
  source.exec('PRAGMA query_only=ON')
  append()
  ledger.close()
  ledger = new DatabaseSync(path, { readOnly: true })
  ledger.exec('PRAGMA query_only=ON')
  const bytes = readFileSync(path)
  for (const token of ['private-', code, key])
    expect(bytes.includes(token)).toBe(false)
  expect(bytes.includes(Buffer.from(key, 'hex'))).toBe(false)
  expect(
    ledger
      .prepare(
        "SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name",
      )
      .all(),
  ).toEqual([
    { name: 'witness_audit' },
    { name: 'witness_header' },
    { name: 'witness_work' },
  ])
  const seen = new Set<string>()
  for (const table of ['witness_work', 'witness_audit', 'witness_header']) {
    for (const row of ledger.prepare('SELECT * FROM ' + table).all()) {
      expect(row.digest).toBeInstanceOf(Uint8Array)
      expect((row.digest as Uint8Array).length).toBe(32)
      seen.add(Buffer.from(row.digest as Uint8Array).toString('hex'))
      const { digest, ...fields } = row
      expect(fields).toStrictEqual(
        table === 'witness_header'
          ? { id: 1, work: 2, audit: 2 }
          : { ordinal: expect.any(Number) },
      )
    }
  }
  expect(seen.size).toBe(5)
  expect(compare()).toStrictEqual(equal(2))
  expect(readFileSync(path).equals(bytes)).toBe(true)
})

it('writes v1 HMAC-SHA256 commitments with the original sequence and separate stream domains', () => {
  append()
  const vectors = [
    [
      'work',
      1,
      10,
      'private-item-1',
      'private-actor-1',
      'private-role-1',
      '{"note":"private-event-1"}',
      '{"title":"private-revision-1"}',
    ],
    [
      'audit',
      1,
      'private-date-9',
      'private-admin-1',
      'private-action-1',
      'private-target-1',
    ],
  ] as const
  for (const vector of vectors) {
    const expected = createHmac('sha256', Buffer.from(key, 'hex'))
      .update(JSON.stringify(['curnul:witness:v1', code, ...vector]))
      .digest()
    const row = ledger
      .prepare('SELECT digest FROM witness_' + vector[0] + ' WHERE ordinal=1')
      .get()!
    expect(expected.equals(row.digest as Uint8Array)).toBe(true)
  }
})

it('compares positions, including a missing suffix in one stream and a new suffix in the other', () => {
  append()
  add(3)
  source.exec('DELETE FROM work_history WHERE seq>=20')
  const expected = { work: tally(1, 1), audit: tally(2, 0, 1) }
  expect(compare()).toStrictEqual(expected)
  expect(append).toThrow(conflict)
  expect(compare()).toStrictEqual(expected)
})

it('rejects partial advancement when the other stream has forked, then accepts a repaired prefix', () => {
  append()
  add(3)
  source.exec("UPDATE auth_log SET target='private-fork' WHERE rowid=20")
  const expected = { work: tally(2, 0, 1), audit: tally(1, 0, 1, 1) }
  expect(compare()).toStrictEqual(expected)
  expect(append).toThrow(conflict)
  expect(compare()).toStrictEqual(expected)
  source.exec("UPDATE auth_log SET target='private-target-1' WHERE rowid=20")
  append()
  expect(compare()).toStrictEqual(equal(3))
})

it.each([
  'seq=11',
  "item='other'",
  "actor='other'",
  "actor_role='other'",
  "event='{}'",
  'revision=NULL',
])('authenticates the work field %s at its exact position', (change) => {
  append()
  source.exec('UPDATE work_history SET ' + change + ' WHERE seq=10')
  expect(compare()).toStrictEqual({ work: tally(1, 0, 0, 1), audit: tally(2) })
  expect(append).toThrow(conflict)
})

it.each(['at', 'actor', 'action', 'target'])(
  'authenticates the audit field %s independently',
  (column) => {
    append()
    source.exec('UPDATE auth_log SET ' + column + "='changed' WHERE rowid=20")
    expect(compare()).toStrictEqual({
      work: tally(2),
      audit: tally(1, 0, 0, 1),
    })
    expect(append).toThrow(conflict)
  },
)

it('uses audit rowid for ordering only and detects reordering without matching moved rows', () => {
  append()
  source.exec('UPDATE auth_log SET rowid=21 WHERE rowid=20')
  expect(compare()).toStrictEqual(equal(2))
  source.exec('UPDATE auth_log SET rowid=41 WHERE rowid=21')
  expect(compare()).toStrictEqual({ work: tally(2), audit: tally(0, 0, 0, 2) })
  expect(append).toThrow(conflict)
})

it('rejects invalid inputs before creating any tables and verifies source and ledger identity independently', () => {
  const other = 'a'.repeat(20)
  const bind = (value: string) =>
    source.prepare('UPDATE meta SET workspace_code=?').run(value)
  for (const bad of [
    code.toUpperCase(),
    code.slice(1),
    code + 'a',
    'g'.repeat(20),
  ]) {
    bind(bad)
    expect(() => appendWitness(source, ledger, bad, key)).toThrow(invalid)
  }
  bind(code)
  for (const bad of ['A'.repeat(64), key.slice(1), key + 'a', 'g'.repeat(64)])
    expect(() => appendWitness(source, ledger, code, bad)).toThrow(invalid)
  expect(() => appendWitness(source, ledger, other, key)).toThrow(invalid)
  expect(ledger.prepare('SELECT name FROM sqlite_schema').all()).toEqual([])
  append()
  for (const operation of [compareWitness, appendWitness]) {
    expect(() => operation(source, ledger, code, 'a'.repeat(64))).toThrow(
      invalid,
    )
    bind(other)
    expect(() => operation(source, ledger, other, key)).toThrow(invalid)
    expect(() => operation(source, ledger, code, key)).toThrow(invalid)
    bind(code)
  }
  expect(compare()).toStrictEqual(equal(2))
})

it.each([
  'DELETE FROM witness_work WHERE ordinal=1',
  'DELETE FROM witness_audit WHERE ordinal=2',
  'DELETE FROM witness_header',
  'UPDATE witness_header SET work=1',
  'UPDATE witness_header SET digest=zeroblob(32)',
  'UPDATE witness_work SET digest=zeroblob(32) WHERE ordinal=2',
  'UPDATE witness_audit SET digest=(SELECT digest FROM witness_work WHERE ordinal=1) WHERE ordinal=1',
  'DROP TABLE witness_audit',
])(
  'refuses damaged ledgers without silently reseeding on append after %s',
  (sql) => {
    append()
    ledger.exec(sql)
    expect(compare).toThrow(invalid)
    expect(append).toThrow(invalid)
    expect(compare).toThrow(invalid)
  },
)

it('rolls back both streams if saving an audit digest fails after work was inserted', () => {
  append()
  add(3)
  ledger.exec(`CREATE TEMP TRIGGER interrupt_append BEFORE INSERT ON main.witness_audit
    BEGIN SELECT RAISE(ABORT, 'private-database-diagnostic'); END`)
  expect(append).toThrow(invalid)
  expect(ledger.isTransaction).toBe(false)
  ledger.exec('DROP TRIGGER interrupt_append')
  expect(compare()).toStrictEqual({
    work: tally(2, 0, 1),
    audit: tally(2, 0, 1),
  })
  append()
  expect(compare()).toStrictEqual(equal(3))
})

it.each([
  'DELETE FROM meta',
  'INSERT INTO meta SELECT * FROM meta',
  'DROP TABLE auth_log',
  'DROP TABLE work_history',
  'UPDATE work_history SET seq=0 WHERE seq=10',
])(
  'rejects invalid source structure without editing the ledger after %s',
  (sql) => {
    append()
    source.exec('BEGIN')
    source.exec(sql)
    expect(compare).toThrow(invalid)
    expect(append).toThrow(invalid)
    source.exec('ROLLBACK')
    expect(compare()).toStrictEqual(equal(2))
  },
)

it('will not treat a completely dropped ledger schema as a fresh witness', () => {
  append()
  ledger.exec(
    'DROP TABLE witness_header; DROP TABLE witness_work; DROP TABLE witness_audit',
  )
  expect(append).toThrow(invalid)
  expect(compare).toThrow(invalid)
})
