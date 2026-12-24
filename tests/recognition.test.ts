import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { staffIdentity } from '../server/federation'
import { recognition } from '../server/recognition'
import { initWork } from '../server/work'
import type { Actor, Item, WorkAction, WorkRole } from '../shared/work'

const owner: Actor = { id: 'o', role: 'owner', name: 'Example' }
const zero = { eligible: 0, confirmed: 0, withdrawn: 0, undecided: 0 }
const read = () => recognition(db, owner)
let db: DatabaseSync
beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY,role TEXT,enabled INTEGER);
    INSERT INTO accounts VALUES ('o','owner',1),('m','member',1),('r','reviewer',1),
      ('v','viewer',1),('x','member',0),('disabled','owner',0)`)
  initWork(db)
})
afterEach(() => {
  db.close()
  vi.unstubAllEnvs()
})

function item(id: string, role: WorkRole, overrides: Partial<Item> = {}) {
  const data = {
    id,
    role,
    source: id,
    authorId: 'm',
    title: 'private summary',
    version: 2,
    state: 'verified',
    confirmed: false,
    ...overrides,
  }
  db.prepare('INSERT INTO work_items(id,data) VALUES(?,?)').run(
    id,
    JSON.stringify(data),
  )
}
function event(id: string, action: WorkAction, version?: number) {
  db.prepare(
    "INSERT INTO work_history(item,actor,actor_role,event) VALUES(?,'m','member',?)",
  ).run(id, JSON.stringify({ action, version, note: 'private detail' }))
}

it('requires current enabled ownership and returns only aggregate counts in read-only mode', () => {
  db.exec('PRAGMA query_only=ON')
  expect(read()).toEqual(
    ['detect', 'write', 'test', 'approve'].map((role) => ({ role, ...zero })),
  )
  for (const id of ['m', 'r', 'disabled', 'v', 'missing'])
    expect(() => recognition(db, { ...owner, id })).toThrow('FORBIDDEN')
  for (const role of ['reviewer', 'member', 'viewer'] as const)
    expect(() => recognition(db, { ...owner, role })).toThrow('FORBIDDEN')
})

it('counts each current version once with confirmation taking precedence over history', () => {
  item('a', 'detect', { confirmed: true })
  event('a', 'withdraw', 2)
  item('b', 'detect')
  event('b', 'withdraw', 2)
  event('b', 'confirm', 2)
  item('c', 'detect')
  event('c', 'confirm', 2)
  event('c', 'withdraw', 2)
  event('c', 'grant', 2)
  event('c', 'confirm', 1)
  item('d', 'detect')
  event('d', 'withdraw', 1)
  item('e', 'write')
  event('e', 'withdraw')
  item('f', 'write', { confirmed: true, authorId: 'o' })
  item('g', 'write', { authorId: 'r' })
  for (const state of ['pending', 'changes', 'declined', 'expired'] as const)
    item(state, 'test', { state, confirmed: true })
  for (const authorId of ['x', 'missing', 'v'])
    item(authorId, 'approve', { authorId, confirmed: true })
  db.exec('PRAGMA query_only=ON')
  expect(read()).toEqual([
    { role: 'detect', eligible: 4, confirmed: 1, withdrawn: 1, undecided: 2 },
    { role: 'write', eligible: 3, confirmed: 1, withdrawn: 0, undecided: 2 },
    { role: 'test', ...zero },
    { role: 'approve', ...zero },
  ])
})

it('applies current project access including legacy membership, project viewers and account changes', () => {
  db.exec(`CREATE TABLE projects(id TEXT PRIMARY KEY);
    CREATE TABLE project_members(project_id TEXT,uid TEXT);
    INSERT INTO projects VALUES ('p'),('q');
    INSERT INTO project_members VALUES ('p','m'),('q','r'),('q','v')`)
  item('a', 'approve', { projectId: 'p', confirmed: true })
  item('b', 'approve', { projectId: 'p' })
  item('c', 'approve', { projectId: 'q' })
  item('d', 'approve', { projectId: 'q', authorId: 'r' })
  item('e', 'approve', { projectId: 'q', authorId: 'v' })
  item('f', 'approve', { projectId: 'p', authorId: 'o' })
  item('g', 'approve', { projectId: 'missing', authorId: 'o' })
  event('b', 'withdraw', 2)
  expect(read()[3]).toEqual({
    role: 'approve',
    eligible: 4,
    confirmed: 1,
    withdrawn: 1,
    undecided: 2,
  })
  db.exec(`ALTER TABLE project_members ADD COLUMN role TEXT;
    UPDATE project_members SET role='viewer' WHERE uid='m';
    UPDATE project_members SET role='member' WHERE uid IN ('r','v')`)
  expect(read()[3]).toEqual({
    role: 'approve',
    ...zero,
    eligible: 2,
    undecided: 2,
  })
  db.exec(
    "DELETE FROM project_members WHERE uid='r'; UPDATE project_members SET role='reviewer' WHERE uid='m'",
  )
  expect(read()[3]).toEqual({
    role: 'approve',
    eligible: 3,
    confirmed: 1,
    withdrawn: 1,
    undecided: 1,
  })
  db.exec(
    "UPDATE accounts SET role='viewer' WHERE id='m'; PRAGMA query_only=ON",
  )
  expect(read()[3]).toEqual({
    role: 'approve',
    ...zero,
    eligible: 1,
    undecided: 1,
  })
})

it('counts withdrawals only after the latest same-version verification', () => {
  item('case', 'test')
  event('case', 'verify', 2)
  event('case', 'withdraw', 2)
  event('case', 'changes', 2)
  event('case', 'appeal', 2)
  event('case', 'verify', 2)
  expect(read()[2]).toEqual({
    role: 'test',
    ...zero,
    eligible: 1,
    undecided: 1,
  })
  event('case', 'withdraw', 2)
  event('case', 'verify', 1)
  expect(read()[2]).toEqual({
    role: 'test',
    ...zero,
    eligible: 1,
    withdrawn: 1,
  })
})

it('checks the current organization and workspace mapping of each federated author', () => {
  const workspace = 'a'.repeat(20)
  const issuer = 'https://issuer.example.invalid',
    clientId = 'synthetic',
    sub = 'subject-synthetic'
  vi.stubEnv(
    'CURNUL_OIDC_CONFIG',
    JSON.stringify({
      workspace,
      issuer,
      clientId,
      appOrigin: 'https://demo.example.invalid',
      authorize: issuer + '/authorize',
      token: issuer + '/token',
      jwks: issuer + '/keys',
      clientSecret: 'x'.repeat(24),
      flowKey: 'a'.repeat(64),
      staff: [{ sub, name: 'Example Participant', role: 'member' }],
    }),
  )
  const { binding } = staffIdentity(issuer, clientId, sub)
  db.exec(
    'CREATE TABLE meta(workspace_code TEXT); CREATE TABLE federated_accounts(uid TEXT PRIMARY KEY,binding TEXT)',
  )
  db.prepare('INSERT INTO meta VALUES (?)').run(workspace)
  db.prepare("INSERT INTO federated_accounts VALUES ('m',?)").run(binding)
  item('a', 'write', { confirmed: true })
  item('b', 'write', { authorId: 'r' })
  expect(read()[1].eligible).toBe(2)
  db.prepare('UPDATE meta SET workspace_code=?').run('b'.repeat(20))
  expect(read()[1].eligible).toBe(1)
  db.prepare('UPDATE meta SET workspace_code=?').run(workspace)
  vi.stubEnv('CURNUL_OIDC_CONFIG', undefined)
  expect(read()[1]).toEqual({
    role: 'write',
    ...zero,
    eligible: 1,
    undecided: 1,
  })
})
