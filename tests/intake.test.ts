import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { inbox, intake } from '../server/intake'
import { initWork, snapshot } from '../server/work'
import type { Actor } from '../shared/work'

const owner: Actor = { role: 'owner', name: 'An', id: 'owner-1' }
const pair = { ticket: 'T-01', sop: 'SOP-01' }
const link = { action: 'link', ...pair }
let db: DatabaseSync
beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF')
  initWork(db)
})
afterEach(() => db.close())
function sync(source: string, reverse = false) {
  intake(db, owner, { action: 'sync', source, reverse })
}

it('retains pending records and confirmations when the workspace is reopened', () => {
  const dir = mkdtempSync(join(tmpdir(), 'curnul-intake-'))
  const path = join(dir, 'workspace.sqlite')
  let workspace = new DatabaseSync(path)
  try {
    intake(workspace, owner, { action: 'sync', source: 'ticket' })
    intake(workspace, owner, { action: 'sync', source: 'sop' })
    intake(workspace, owner, link)
    workspace.close()
    workspace = new DatabaseSync(path)
    expect(inbox(workspace, owner)?.pending).toHaveLength(6)
    expect(inbox(workspace, owner)?.links).toEqual([pair])
    expect(inbox(db, owner)).toEqual({ pending: [], links: [] })
  } finally {
    if (workspace.isOpen) workspace.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('stages both sources in either order without auto-linking or publishing', () => {
  expect(inbox(db, owner)).toEqual({ pending: [], links: [] })
  sync('sop', true)
  expect(inbox(db, owner)?.pending).toHaveLength(5)
  expect(() => intake(db, owner, link)).toThrow('NOT_FOUND')
  sync('ticket')
  const initial = inbox(db, owner)!
  expect(initial.pending.map((e) => e.id)).toEqual([
    'T-01',
    'T-02',
    'T-03',
    'SOP-01',
    'SOP-02',
    'SOP-03',
    'SOP-04',
    'SOP-05',
  ])
  expect(initial.links).toEqual([])
  sync('ticket', true)
  sync('sop')
  expect(inbox(db, owner)).toEqual(initial)
  intake(db, owner, link)
  intake(db, owner, link)
  sync('ticket')
  sync('sop', true)
  expect(inbox(db, owner)).toEqual({
    pending: initial.pending.filter(
      (e) => e.id !== pair.ticket && e.id !== pair.sop,
    ),
    links: [pair],
  })
  expect(snapshot(db, owner)).toEqual({ items: [], credentials: [] })
  expect(snapshot(db, { ...owner, role: 'viewer' })).toEqual({
    items: [],
    credentials: [],
  })
})

it('rejects either endpoint being reused and leaves the original confirmation intact', () => {
  sync('ticket')
  sync('sop')
  intake(db, owner, link)
  expect(() => intake(db, owner, { ...link, sop: 'SOP-02' })).toThrow(
    'CONFLICT',
  )
  expect(() => intake(db, owner, { ...link, ticket: 'T-02' })).toThrow(
    'CONFLICT',
  )
  expect(inbox(db, owner)?.links).toEqual([pair])
})

it('preserves a committed source when the second batch fails partway and resumes on replay', () => {
  sync('ticket')
  const saved = inbox(db, owner)
  db.exec(
    "CREATE TRIGGER interrupted BEFORE INSERT ON intake_events WHEN NEW.id='SOP-03' BEGIN SELECT RAISE(ABORT,'INTERRUPTED'); END",
  )
  expect(() => sync('sop')).toThrow('INTERRUPTED')
  expect(inbox(db, owner)).toEqual(saved)
  db.exec('DROP TRIGGER interrupted')
  sync('sop', true)
  expect(inbox(db, owner)?.pending).toHaveLength(8)
  db.exec('BEGIN IMMEDIATE')
  intake(db, owner, link)
  db.exec('ROLLBACK')
  expect(inbox(db, owner)?.links).toEqual([])
})

it('hides staged data from every non-owner and rejects malformed selections', () => {
  sync('ticket')
  sync('sop')
  for (const role of ['reviewer', 'member', 'viewer'] as const) {
    const actor = { ...owner, role }
    expect(inbox(db, actor)).toBeNull()
    expect(() => intake(db, actor, link)).toThrow('FORBIDDEN')
    expect(() => intake(db, actor, { action: 'sync', source: 'sop' })).toThrow(
      'FORBIDDEN',
    )
  }
  expect(() => sync('file')).toThrow('INVALID_INPUT')
  expect(() =>
    intake(db, owner, { action: 'sync', source: 'ticket', reverse: 'true' }),
  ).toThrow('INVALID_INPUT')
  expect(() => intake(db, owner, { ...link, ticket: 'SOP-01' })).toThrow(
    'NOT_FOUND',
  )
  expect(() => intake(db, owner, { ...link, sop: null })).toThrow(
    'INVALID_INPUT',
  )
  expect(inbox(db, owner)?.links).toEqual([])
})
