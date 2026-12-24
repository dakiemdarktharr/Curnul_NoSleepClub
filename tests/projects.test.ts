import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { Actor, Item } from '../shared/work.js'
import { initWork, persistEvent, snapshot } from '../server/work.js'
import {
  mutateProject,
  projectVisible,
  projectRole,
  projects,
  removeFromProjects,
} from '../server/projects.js'

const owner: Actor = { id: 'o', name: 'O', role: 'owner' }
const member: Actor = { id: 'm', name: 'M', role: 'member' }
const reviewer: Actor = { id: 'r', name: 'R', role: 'reviewer' }
const viewer: Actor = { id: 'v', name: 'V', role: 'viewer' }
let db: DatabaseSync

beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.exec(
    'CREATE TABLE accounts (id TEXT PRIMARY KEY, name TEXT, role TEXT, enabled INTEGER)',
  )
  for (const actor of [owner, member, reviewer, viewer])
    db.prepare('INSERT INTO accounts VALUES(?,?,?,1)').run(
      actor.id,
      actor.name,
      actor.role,
    )
  initWork(db)
})
afterEach(() => db.close())

function create(name: string) {
  return mutateProject(db, owner, { action: 'createProject', name })
}
function set(
  projectId: string,
  revision: number,
  target: Actor,
  enabled = true,
) {
  return mutateProject(db, owner, {
    action: 'setProjectMember',
    projectId,
    revision,
    uid: target.id,
    enabled,
  })
}
function seed(
  id: string,
  author: Actor,
  projectId?: string,
  granted = true,
  assignedReviewer = reviewer.id,
) {
  const item = {
    id,
    authorId: author.id,
    author: author.name,
    title: 'Synthetic',
    role: 'test' as const,
    source: id,
    evidence: 'Sample',
    version: 1,
    state: 'verified' as const,
    reviewer: 'R',
    note: '',
    confirmed: granted,
    shared: granted,
    granted,
    updated: '2026-01-01T00:00:00Z',
    projectId,
    assignedReviewer,
  }
  persistEvent(db, item, author, 'create', '')
}
function read(id: string): Item {
  return JSON.parse(
    String(db.prepare('SELECT data FROM work_items WHERE id=?').get(id)?.data),
  )
}
function events() {
  return db
    .prepare(
      "SELECT item FROM work_history WHERE json_extract(event,'$.action')='projectAccess' ORDER BY item",
    )
    .all()
    .map((r) => r.item)
}

it('preserves legacy access without creating tables and rejects unknown or malformed project references', () => {
  expect(projects(db, owner)).toEqual([])
  for (const id of [undefined, null, ''])
    expect(projectVisible(db, member, id)).toBe(true)
  for (const id of [0, false, {}, 'missing'])
    expect(projectVisible(db, owner, id)).toBe(false)
  removeFromProjects(db, owner, member.id)
  expect(
    db
      .prepare("SELECT name FROM sqlite_schema WHERE name LIKE 'project%'")
      .all(),
  ).toHaveLength(0)
})
it('limits project discovery to enabled members and never exposes rosters to them', () => {
  const a = create(' Alpha ')
  const b = create('Beta')
  for (const [i, actor] of [member, reviewer, viewer].entries())
    set(a, i + 1, actor)
  expect(projects(db, owner)).toEqual([
    {
      id: a,
      name: 'Alpha',
      revision: 4,
      role: 'owner',
      memberRoles: { m: 'member', r: 'reviewer', v: 'viewer' },
      memberIds: ['m', 'r', 'v'],
    },
    {
      id: b,
      name: 'Beta',
      revision: 1,
      role: 'owner',
      memberRoles: {},
      memberIds: [],
    },
  ])
  expect(projectVisible(db, owner, b)).toBe(true)
  expect(projectVisible(db, owner, 'missing')).toBe(false)
  for (const actor of [member, reviewer, viewer]) {
    expect(projects(db, actor)).toEqual([
      { id: a, name: 'Alpha', revision: 4, role: actor.role },
    ])
    expect(projectVisible(db, actor, a)).toBe(true)
    expect(projectVisible(db, actor, b)).toBe(false)
  }
  db.exec("UPDATE accounts SET enabled=0 WHERE id='m'")
  for (const actor of [member, { ...reviewer, role: 'owner' as const }]) {
    expect(projects(db, actor)).toEqual([])
    expect(projectVisible(db, actor, a)).toBe(false)
  }
})
it('guards membership and names, rejects stale changes and permits only enabled owners', () => {
  for (const name of [
    '   ',
    'a\nb',
    'a'.repeat(81),
    'Workspace',
    'TOÀN KHÔNG GIAN',
    'A\u200bB',
  ])
    expect(() => create(name)).toThrow('INVALID_INPUT')
  const id = create('Đội A')
  expect(() => create(' đội a '.normalize('NFD'))).toThrow('CONFLICT')
  for (const actor of [member, viewer, reviewer, { ...owner, id: 'r' }]) {
    expect(() =>
      mutateProject(db, actor, { action: 'createProject', name: 'Beta' }),
    ).toThrow('FORBIDDEN')
    expect(() => removeFromProjects(db, actor, member.id)).toThrow('FORBIDDEN')
  }
  expect(() => set(id, 1, owner)).toThrow('FORBIDDEN')
  expect(() =>
    mutateProject(db, owner, {
      action: 'setProjectMember',
      projectId: id,
      revision: 1,
      uid: 'm',
      enabled: 'false',
    }),
  ).toThrow('INVALID_INPUT')
  set(id, 1, member)
  set(id, 2, member)
  expect(() => set(id, 1, member, false)).toThrow('STALE_VERSION')
  expect(projects(db, owner)[0].revision).toBe(2)
  db.exec("UPDATE accounts SET enabled=0 WHERE id='v'")
  expect(() => set(id, 2, viewer)).toThrow('FORBIDDEN')
  db.exec("UPDATE accounts SET enabled=0 WHERE id='o'")
  expect(() => set(id, 2, member, false)).toThrow('FORBIDDEN')
})
it('hides legacy shares from disabled authors and authors with only viewer access to the project', () => {
  const project = create('Synthetic')
  set(project, 1, member)
  set(project, 2, viewer)
  seed('scoped', member, project)
  seed('workspace', member)
  seed('independent', owner, project)
  const names = () => snapshot(db, viewer).credentials.map((c) => c.name)
  expect(names()).toEqual(['M', 'M', 'O'])
  db.prepare("UPDATE project_members SET role='viewer' WHERE uid=?").run(member.id)
  expect(names()).toEqual(['M', 'O'])
  db.prepare("UPDATE accounts SET role='viewer' WHERE id=?").run(member.id)
  expect(names()).toEqual(['O'])
  db.prepare("UPDATE accounts SET role='member', enabled=0 WHERE id=?").run(member.id)
  expect(names()).toEqual(['O'])
  expect(read('scoped').shared).toBe(true)
})
it('revokes author rights only in the removed project and records even unshared items', () => {
  const a = create('A'),
    b = create('B')
  for (const id of [a, b]) {
    set(id, 1, member)
    set(id, 2, reviewer)
  }
  seed('published', member, a)
  seed('private', member, a, false)
  seed('other', member, b)
  seed('legacy', member)
  db.exec(`CREATE TABLE nominations(uid TEXT,project_id TEXT,state TEXT);`)
  for (const state of ['offered', 'inquiry', 'accepted', 'declined'])
    db.prepare("INSERT INTO nominations VALUES('m',?,?)").run(a, state)
  db.prepare(
    "INSERT INTO nominations VALUES('m',?,'offered'),('r',?,'inquiry')",
  ).run(b, a)
  set(a, 3, member, false)
  set(a, 4, member)
  for (const id of ['published', 'private']) {
    expect(read(id)).toMatchObject({
      shared: false,
      confirmed: false,
      granted: false,
    })
    expect(read(id)).not.toHaveProperty('assignedReviewer')
  }
  for (const id of ['other', 'legacy'])
    expect(read(id)).toMatchObject({ shared: true, assignedReviewer: 'r' })
  expect(events()).toEqual(['private', 'published'])
  expect(
    db
      .prepare('SELECT state FROM nominations ORDER BY rowid')
      .all()
      .map((r) => r.state),
  ).toEqual([
    'cancelled',
    'cancelled',
    'accepted',
    'declined',
    'offered',
    'inquiry',
  ])
})
it('removes a disabled reviewer across projects without erasing other authors’ consent', () => {
  const a = create('A'),
    b = create('B')
  for (const id of [a, b]) {
    set(id, 1, reviewer)
    seed(id, owner, id)
  }
  seed('legacy', owner)
  db.exec("UPDATE accounts SET enabled=0 WHERE id='r'")
  removeFromProjects(db, owner, 'r')
  removeFromProjects(db, owner, 'r')
  db.exec("UPDATE accounts SET enabled=1 WHERE id='r'")
  expect(projects(db, reviewer)).toEqual([])
  expect(events()).toEqual([a, b].sort())
  for (const id of [a, b]) {
    set(id, 3, reviewer)
    expect(read(id)).not.toHaveProperty('assignedReviewer')
    expect(read(id)).toMatchObject({
      shared: true,
      granted: true,
      confirmed: true,
    })
  }
  expect(read('legacy').assignedReviewer).toBe('r')
})
it('rolls back all removals and rights if writing history fails inside a caller transaction', () => {
  const id = create('A')
  set(id, 1, member)
  seed('one', member, id)
  db.exec(
    `CREATE TRIGGER stop BEFORE INSERT ON work_history BEGIN SELECT RAISE(ABORT,'STOP'); END; BEGIN;`,
  )
  expect(() => removeFromProjects(db, owner, 'm')).toThrow('STOP')
  db.exec('COMMIT')
  expect(projectVisible(db, member, id)).toBe(true)
  expect(projects(db, owner)[0].revision).toBe(2)
  expect(read('one').shared).toBe(true)
  expect(events()).toEqual([])
})

it('keeps legacy unscoped nominations intact on removal before migration', () => {
  const id = create('A')
  set(id, 1, member)
  db.exec(
    "CREATE TABLE nominations(uid TEXT,state TEXT); INSERT INTO nominations VALUES('m','offered')",
  )
  set(id, 2, member, false)
  expect(db.prepare('SELECT state FROM nominations').get()?.state).toBe(
    'offered',
  )
  expect(projects(db, member)).toEqual([])
})

function change(
  projectId: string,
  revision: number,
  target: Actor,
  role: Actor['role'],
  actor = owner,
) {
  return mutateProject(db, actor, {
    action: 'setProjectRole',
    projectId,
    revision,
    uid: target.id,
    role,
  })
}

it('reads legacy membership without migrating until an owner writes', () => {
  db.exec(`CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT,revision INTEGER);
    CREATE TABLE project_members(project_id TEXT,uid TEXT,PRIMARY KEY(project_id,uid));
    INSERT INTO projects VALUES('a','A',3);
    INSERT INTO project_members VALUES('a','m'),('a','r');
    PRAGMA query_only=ON;`)
  expect(projectRole(db, member, 'a')).toBe('member')
  expect(projectRole(db, reviewer, 'a')).toBe('reviewer')
  expect(projects(db, owner)[0].memberRoles).toEqual({
    m: 'member',
    r: 'reviewer',
  })
  expect(projects(db, member)[0].role).toBe('member')
  db.exec('PRAGMA query_only=OFF')
  const columns = () =>
    db
      .prepare("SELECT name FROM pragma_table_info('project_members')")
      .all()
      .map((row) => row.name)
  expect(columns()).toEqual(['project_id', 'uid'])
  change('a', 3, member, 'reviewer')
  expect(columns()).toEqual(['project_id', 'uid', 'role'])
  expect(projectRole(db, member, 'a')).toBe('reviewer')
  expect(projectRole(db, reviewer, 'a')).toBe('reviewer')
  expect(projects(db, owner)[0].memberRoles).toEqual({
    m: 'reviewer',
    r: 'reviewer',
  })
})

it('limits role changes to enabled owners, current revisions and eligible existing members', () => {
  const a = create('A'),
    b = create('B')
  set(a, 1, member)
  set(a, 2, viewer)
  set(b, 1, member)
  expect(() => change(a, 3, member, 'reviewer', member)).toThrow('FORBIDDEN')
  expect(() => change(a, 3, reviewer, 'member')).toThrow('NOT_FOUND')
  expect(() => change(a, 3, member, 'owner')).toThrow('INVALID_INPUT')
  expect(() => change(a, 3, viewer, 'member')).toThrow('FORBIDDEN')
  expect(() => change(a, 3, viewer, 'reviewer')).toThrow('FORBIDDEN')
  expect(change(a, 3, member, 'reviewer')).toEqual(a)
  expect(() => change(a, 3, member, 'viewer')).toThrow('STALE_VERSION')
  change(a, 4, member, 'reviewer')
  set(a, 4, member)
  expect(projects(db, member)).toEqual([
    { id: a, name: 'A', revision: 4, role: 'reviewer' },
    { id: b, name: 'B', revision: 2, role: 'member' },
  ])
  expect(projectRole(db, owner, a)).toBe('owner')
  expect(projectRole(db, member, a)).toBe('reviewer')
  expect(projectRole(db, member, b)).toBe('member')
  expect(projectRole(db, reviewer, a)).toBeUndefined()
  for (const id of [null, undefined, ''])
    expect(projectRole(db, member, id)).toBe('member')
  db.exec("UPDATE accounts SET enabled=0 WHERE id='m'")
  expect(projectRole(db, member, a)).toBeUndefined()
  expect(() => change(a, 4, member, 'member')).toThrow('FORBIDDEN')
})

it('reviewer downgrade revokes only local assignments and preserves author permissions and offers', () => {
  const a = create('A'),
    b = create('B')
  for (const id of [a, b]) set(id, 1, reviewer)
  seed('own', reviewer, a, true, 'o')
  seed('assigned', owner, a)
  seed('other', owner, b)
  db.exec('CREATE TABLE nominations(uid TEXT,project_id TEXT,state TEXT)')
  db.prepare("INSERT INTO nominations VALUES('r',?,'offered')").run(a)
  change(a, 2, reviewer, 'member')
  expect(events()).toEqual(['assigned'])
  expect(projectRole(db, reviewer, a)).toBe('member')
  expect(read('own')).toMatchObject({
    shared: true,
    confirmed: true,
    granted: true,
    assignedReviewer: 'o',
  })
  expect(read('other').assignedReviewer).toBe('r')
  expect(db.prepare('SELECT state FROM nominations').get()?.state).toBe(
    'offered',
  )
  change(a, 3, reviewer, 'reviewer')
  expect(read('assigned')).not.toHaveProperty('assignedReviewer')
  expect(events()).toEqual(['assigned'])
})

it('viewer downgrade retains membership and permanently clears rights, offers and assignments', () => {
  const a = create('A')
  set(a, 1, reviewer)
  seed('own', reviewer, a, true, 'o')
  seed('assigned', owner, a)
  db.exec('CREATE TABLE nominations(uid TEXT,project_id TEXT,state TEXT)')
  db.prepare(
    "INSERT INTO nominations VALUES('r',?,'offered'),('r',?,'inquiry')",
  ).run(a, a)
  change(a, 2, reviewer, 'viewer')
  expect(projectVisible(db, reviewer, a)).toBe(true)
  expect(projectRole(db, reviewer, a)).toBe('viewer')
  expect(projects(db, owner)[0]).toMatchObject({
    revision: 3,
    memberIds: ['r'],
    memberRoles: { r: 'viewer' },
  })
  change(a, 3, reviewer, 'reviewer')
  expect(read('own')).toMatchObject({
    shared: false,
    confirmed: false,
    granted: false,
  })
  for (const id of ['own', 'assigned'])
    expect(read(id)).not.toHaveProperty('assignedReviewer')
  expect(events()).toEqual(['assigned', 'own'])
  expect(
    db
      .prepare(
        "SELECT COUNT(*) AS count FROM nominations WHERE state='cancelled'",
      )
      .get()?.count,
  ).toBe(2)
})

it('rolls back a role change and its revision if history fails', () => {
  const id = create('A')
  set(id, 1, member)
  seed('own', member, id)
  db.exec(
    "CREATE TRIGGER stop BEFORE INSERT ON work_history BEGIN SELECT RAISE(ABORT,'STOP'); END;",
  )
  expect(() => change(id, 2, member, 'viewer')).toThrow('STOP')
  expect(projectRole(db, member, id)).toBe('member')
  expect(projects(db, member)[0].revision).toBe(2)
  expect(read('own').granted).toBe(true)
})
