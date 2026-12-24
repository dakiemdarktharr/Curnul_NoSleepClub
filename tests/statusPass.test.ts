import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { beforeEach, afterEach, it, expect, vi } from 'vitest'
import type { Actor } from '../shared/work'
import { checkStatus, issueStatus } from '../server/statusPass'
import {
  initWork,
  work,
  snapshot,
  createFromEvidence,
  invalidateEvidence,
} from '../server/work'
import { mutateProject } from '../server/projects'
import { upgradeProjectScope } from '../server/projectPolicy'
import { pilotDecision, setPilot } from '../server/pilot'

const author: Actor = { id: 'a', name: 'Author', role: 'member' }
const owner: Actor = { id: 'o', name: 'Owner', role: 'owner' }
const viewer: Actor = { id: 'v', name: 'Viewer', role: 'viewer' }
const reviewer: Actor = { id: 'r', name: 'Reviewer', role: 'reviewer' }
const fields = {
  title: 'Sample contribution',
  role: 'test',
  source: 'synthetic',
  evidence: 'Private example',
}
const expected = { name: author.name, role: fields.role, version: 1 }
const now = 1_800_000_000_000
let db: DatabaseSync
beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.exec(
    'PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF; CREATE TABLE accounts(id TEXT PRIMARY KEY, role TEXT,enabled INTEGER DEFAULT 1)',
  )
  for (const user of [owner, viewer, author, reviewer])
    db.prepare('INSERT INTO accounts(id,role) VALUES(?,?)').run(
      user.id,
      user.role,
    )
  initWork(db)
  vi.spyOn(Date, 'now').mockReturnValue(now)
})
afterEach(() => {
  db.close()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})
const record = () => snapshot(db, author).items[0]
function ref() {
  const { id, version, history } = record()
  return { id, version, revision: history.length, pilotRevision: 0 }
}
function publish(projectId = '', linked = false) {
  if (linked)
    createFromEvidence(db, author, {
      nominationId: 'n',
      title: fields.title,
      role: 'test',
    })
  else work(db, author, 'create', { ...fields, projectId })
  work(db, owner, 'verify', ref())
  work(db, owner, 'grant', ref())
  work(db, author, 'confirm', ref())
  work(db, author, 'share', ref())
}
const issue = () => issueStatus(db, author, ref())

it('stores only a digest, audits one export, allows ordinary downloads and rotates on fresh issue', () => {
  expect(checkStatus(db, viewer, 'a'.repeat(64))).toBeNull()
  publish()
  const before = ref()
  const pass = issue()
  expect(pass.credential).toEqual(expected)
  expect(pass.token).toMatch(/^[a-f0-9]{64}$/)
  expect(pass.expires).toBe(now + 7 * 86400000)
  expect(record().history.map((e) => e.action)).toEqual([
    'create',
    'verify',
    'grant',
    'confirm',
    'share',
    'export',
  ])
  const row = db.prepare('SELECT * FROM status_passes').get()
  expect(row).toEqual({
    item: before.id,
    digest: createHash('sha256').update(pass.token).digest('hex'),
    anchor: 5,
    expires: pass.expires,
  })
  expect(JSON.stringify(snapshot(db, owner))).not.toContain(pass.token)
  expect(checkStatus(db, viewer, pass.token)).toEqual({
    credential: expected,
    expires: pass.expires,
  })
  expect(() => issueStatus(db, author, before)).toThrow('STALE_VERSION')
  work(db, author, 'export', ref())
  expect(checkStatus(db, viewer, pass.token)?.credential).toEqual(expected)
  const next = issue()
  expect(next.token).not.toBe(pass.token)
  expect(checkStatus(db, viewer, pass.token)).toBeNull()
  expect(db.prepare('SELECT COUNT(*) AS n FROM status_passes').get()!.n).toBe(1)
  db.exec('PRAGMA query_only=ON')
  vi.mocked(Date.now).mockReturnValue(next.expires - 1)
  expect(checkStatus(db, viewer, next.token)?.credential).toEqual(expected)
  vi.mocked(Date.now).mockReturnValue(next.expires)
  expect(checkStatus(db, viewer, next.token)).toBeNull()
})

it('checks strict references, authorship, consent, and privacy without retaining failed audit events', () => {
  publish()
  const current = ref()
  for (const args of [
    { id: ' ' + current.id },
    { version: '1' },
    { revision: undefined },
    { pilotRevision: undefined },
    { pilotRevision: 0.5 },
  ])
    expect(() => issueStatus(db, author, { ...current, ...args })).toThrow(
      'INVALID_INPUT',
    )
  for (const args of [
    { version: 2 },
    { revision: current.revision - 1 },
    { pilotRevision: 1 },
  ])
    expect(() => issueStatus(db, author, { ...current, ...args })).toThrow(
      'STALE_VERSION',
    )
  for (const person of [
    viewer,
    owner,
    reviewer,
    { ...author, role: 'owner' as const },
  ])
    expect(() => issueStatus(db, person, current)).toThrow()
  work(db, author, 'unshare', ref())
  expect(() => issue()).toThrow('INVALID_STATE')
  work(db, author, 'share', ref())
  const { token } = issue()
  const last = ref()
  db.exec(
    "UPDATE work_items SET data=json_set(data,'$.author','test@example.invalid')",
  )
  expect(() => issue()).toThrow('SENSITIVE_CONTENT')
  expect(checkStatus(db, viewer, token)).toBeNull()
  expect(ref()).toEqual(last)
})

it('returns null for malformed passes, unrelated roles, stale membership and unmapped organization accounts', () => {
  publish()
  const { token } = issue()
  for (const bad of [
    undefined,
    null,
    0,
    {},
    [token],
    token + ' ',
    token.slice(1),
    'f'.repeat(64),
  ])
    expect(checkStatus(db, viewer, bad)).toBeNull()
  for (const person of [
    author,
    owner,
    reviewer,
    { ...reviewer, role: 'viewer' as const },
  ])
    expect(checkStatus(db, person, token)).toBeNull()
  for (const actor of [author, viewer]) {
    db.prepare('UPDATE accounts SET enabled=0 WHERE id=?').run(actor.id)
    expect(checkStatus(db, viewer, token)).toBeNull()
    db.prepare('UPDATE accounts SET enabled=1 WHERE id=?').run(actor.id)
  }
  db.exec("UPDATE accounts SET role='viewer' WHERE id='a'")
  expect(checkStatus(db, viewer, token)).toBeNull()
  db.exec(
    "UPDATE accounts SET role='member' WHERE id='a'; CREATE TABLE federated_accounts(uid TEXT PRIMARY KEY,binding TEXT); INSERT INTO federated_accounts VALUES('a','retired')",
  )
  vi.stubEnv('CURNUL_OIDC_CONFIG', undefined)
  expect(checkStatus(db, viewer, token)).toBeNull()
  expect(() => issue()).toThrow('FORBIDDEN')
  db.exec("UPDATE federated_accounts SET uid='v'")
  expect(checkStatus(db, viewer, token)).toBeNull()
})

it.each(['revoke', 'unshare', 'withdraw'] as const)(
  'never restores an old pass after %s and renewed sharing',
  (action) => {
    publish()
    const { token } = issue()
    work(db, action === 'revoke' ? owner : author, action, ref())
    expect(checkStatus(db, viewer, token)).toBeNull()
    if (action === 'revoke') work(db, owner, 'grant', ref())
    if (action === 'withdraw') work(db, author, 'confirm', ref())
    work(db, author, 'share', ref())
    expect(checkStatus(db, viewer, token)).toBeNull()
    expect(checkStatus(db, viewer, issue().token)?.credential).toEqual(expected)
  },
)

it('respects viewer overrides only in the exact project and checks author membership again', () => {
  const projectId = mutateProject(db, owner, {
    action: 'createProject',
    name: 'Example',
  })
  for (const [i, person] of [author, reviewer].entries())
    mutateProject(db, owner, {
      action: 'setProjectMember',
      projectId,
      revision: i + 1,
      uid: person.id,
      enabled: true,
      role: i ? 'viewer' : 'member',
    })
  publish(projectId)
  const { token } = issue()
  expect(checkStatus(db, viewer, token)).toBeNull()
  expect(checkStatus(db, reviewer, token)?.credential).toEqual(expected)
  db.exec("UPDATE project_members SET role='reviewer' WHERE uid='r'")
  expect(checkStatus(db, reviewer, token)).toBeNull()
  db.exec(
    "UPDATE project_members SET role='viewer' WHERE uid='r';DELETE FROM project_members WHERE uid='a'",
  )
  expect(checkStatus(db, reviewer, token)).toBeNull()
})

it('blocks an expired source and locked pilot, even across unlock and renewed grant', () => {
  publish('', true)
  const { token } = issue()
  setPilot(db, owner, { locked: true, revision: 0 })
  expect(checkStatus(db, viewer, token)).toBeNull()
  expect(() => issue()).toThrow('PILOT_LOCKED')
  expect(() => setPilot(db, owner, { locked: false, revision: 1 })).toThrow(
    'FORBIDDEN',
  )
  pilotDecision(db, owner, { decision: 'request', revision: 1 })
  pilotDecision(db, reviewer, { decision: 'approve', revision: 2 })
  work(db, owner, 'grant', { ...ref(), pilotRevision: 3 })
  work(db, author, 'share', { ...ref(), pilotRevision: 3 })
  expect(checkStatus(db, viewer, token)).toBeNull()
  expect(() => issue()).toThrow('STALE_VERSION')
  const pass = issueStatus(db, author, { ...ref(), pilotRevision: 3 })
  invalidateEvidence(db, owner, ref().id)
  expect(checkStatus(db, viewer, pass.token)).toBeNull()
  expect(() => issueStatus(db, author, { ...ref(), pilotRevision: 3 })).toThrow(
    'INVALID_STATE',
  )
})

it('keeps the audit and pass atomic and survives a legacy project scope migration', () => {
  db.exec(`DROP TABLE work_items;
    CREATE TABLE work_items(
      id TEXT PRIMARY KEY,data TEXT NOT NULL CHECK(json_valid(data)),
      author TEXT GENERATED ALWAYS AS (json_extract(data,'$.authorId')) STORED,
      source TEXT GENERATED ALWAYS AS (json_extract(data,'$.source')) STORED,
      contribution_role TEXT GENERATED ALWAYS AS (json_extract(data,'$.role')) STORED,
      UNIQUE(author,source,contribution_role)
    ) STRICT`)
  publish()
  const { token } = issue()
  const current = ref()
  db.exec(
    "CREATE TRIGGER cancel_rotation BEFORE UPDATE ON status_passes BEGIN SELECT RAISE(ABORT,'TEST_CANCEL'); END",
  )
  expect(() => issue()).toThrow('TEST_CANCEL')
  expect(ref()).toEqual(current)
  db.exec('BEGIN IMMEDIATE')
  upgradeProjectScope(db)
  db.exec('COMMIT')
  expect(checkStatus(db, viewer, token)?.credential).toEqual(expected)
})

it('keeps old passes invalid when a revised source obtains fresh approval and consent', () => {
  publish()
  const original = issue()
  work(db, author, 'revise', { ...ref(), ...fields, source: 'Amended' })
  work(db, owner, 'verify', ref())
  work(db, owner, 'grant', ref())
  work(db, author, 'confirm', ref())
  work(db, author, 'share', ref())
  expect(checkStatus(db, viewer, original.token)).toBeNull()
  const current = issue()
  expect(checkStatus(db, viewer, current.token)?.credential).toEqual({
    ...expected,
    version: 2,
  })
})
