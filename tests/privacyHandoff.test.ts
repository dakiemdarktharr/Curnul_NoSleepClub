import { DatabaseSync } from 'node:sqlite'
import { reopenPrivacy } from '../server/reopenPrivacy'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { execute } from '../server/service'
import { access } from '../server/storage'
import type { PrivacyCase } from '../shared/revisionPrivacy'

it('reopens only active requests on account removal in pre-project workspaces', () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(`CREATE TABLE work_items(id TEXT,author TEXT,data TEXT);
      CREATE TABLE privacy_cases(item TEXT,status TEXT,revision INTEGER);
      INSERT INTO work_items VALUES ('first','demo','{}'),('other','peer','{}');
      INSERT INTO privacy_cases VALUES ('first','assigned',1),('first','acknowledged',2),('first','closed',3),('other','assigned',4);`)
    reopenPrivacy(db, 'demo')
    expect(
      db
        .prepare('SELECT status,revision FROM privacy_cases ORDER BY rowid')
        .all(),
    ).toEqual([
      { status: 'open', revision: 2 },
      { status: 'open', revision: 3 },
      { status: 'closed', revision: 3 },
      { status: 'assigned', revision: 4 },
    ])
  } finally {
    db.close()
  }
})

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'curnul-handoff-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function session(name: string, auth: object, password = randomUUID()) {
  const { body, cookie } = await execute({ name, password, ...auth }, '', dir)
  if (!body.ok || !cookie || !body.workspace) throw Error('Missing session')
  const { code, actor, sessionTag } = body.workspace
  async function call(action: string, fields: object = {}) {
    const result = await execute(
      { action, actorId: actor.id, sessionTag, ...fields },
      cookie,
      dir,
    )
    if (!result.body.ok) throw Error(result.body.error)
    return result.body
  }
  async function view(action = 'state', fields?: object) {
    const { workspace } = await call(action, fields)
    if (!workspace) throw Error('Missing workspace')
    return workspace
  }
  return { code, actor, sessionTag, password, call, view }
}

type Session = Awaited<ReturnType<typeof session>>
async function inviteUser(owner: Session, name: string, role: string) {
  const { invite } = await owner.call('invite', { role })
  return session(name, { action: 'join', invite })
}

const sample = {
  title: 'Synthetic review',
  source: 'DEMO-A',
  role: 'test',
  evidence: 'Fixture A',
}
const marker = 'historical@example.invalid'
async function replaceText(code: string, id: string, value: string) {
  await access(
    code,
    false,
    async (db) => {
      db.prepare(
        `UPDATE work_history SET revision=json_set(revision,'$.title',?)
       WHERE item=? AND json_extract(event,'$.action')='create'`,
      ).run(value, id)
    },
    dir,
  )
}

function command({
  id,
  version,
  currentVersion,
  revision,
  token,
}: PrivacyCase) {
  return { id, version, currentVersion, revision, token }
}

async function fixture(role = 'member', project = false) {
  const owner = await session('Owner', {
    action: 'register',
    organization: 'Synthetic',
  })
  const author =
    role === 'owner' ? owner : await inviteUser(owner, 'Author', role)
  const projectId = project
    ? (await owner.view('createProject', { name: 'Alpha' })).projects[0].id
    : undefined
  const membership = (enabled: boolean, revision: number) =>
    owner.view('setProjectMember', {
      uid: author.actor.id,
      projectId,
      enabled,
      revision,
    })
  if (project) await membership(true, 1)
  const { id } = (await author.view('create', { ...sample, projectId }))
    .items[0]
  await author.view('revise', { ...sample, id, version: 1, revision: 1 })
  await replaceText(owner.code, id, marker)
  const scan = async () => (await owner.view('privacyCases')).privacyCases![0]
  const decide = async (row: PrivacyCase, status: string) =>
    (await owner.view('triagePrivacy', { ...command(row), status }))
      .privacyCases![0]
  const task = async () => (await author.view()).privacyTasks![0]
  const bytes = () => readFile(join(dir, owner.code + '.sqlite'))
  return { owner, author, scan, decide, task, membership, bytes }
}

it('shows only the original author the assigned revision and leaves the work unchanged', async () => {
  const { owner, author, scan, decide, task } = await fixture()
  const before = await author.view()
  expect(before).not.toHaveProperty('privacyTasks')
  const initial = await scan()
  expect(initial).toMatchObject({ canAssign: true, status: 'open' })
  const assigned = await decide(initial, 'assigned')
  expect(assigned).toMatchObject({ status: 'assigned', revision: 1 })
  expect(await owner.view()).not.toHaveProperty('privacyTasks')
  const row = await task()
  expect(row).toStrictEqual({
    id: initial.id,
    version: 1,
    currentVersion: 2,
    kinds: ['email'],
    revision: 1,
    status: 'assigned',
    token: expect.stringMatching(/^[a-f0-9]{64}$/),
  })
  expect(row.token).not.toBe(assigned.token)
  for (const other of [
    owner,
    await inviteUser(owner, 'Peer', 'member'),
    await inviteUser(owner, 'Reviewer', 'reviewer'),
    await inviteUser(owner, 'Viewer', 'viewer'),
  ]) {
    const state = await other.view()
    expect(state).not.toHaveProperty('privacyTasks')
    expect(JSON.stringify(state)).not.toContain(row.token)
    await expect(other.call('ackPrivacy', command(row))).rejects.toThrow(
      'FORBIDDEN',
    )
  }
  await expect(author.call('privacyCases')).rejects.toThrow('FORBIDDEN')
  await expect(
    author.call('triagePrivacy', { ...command(row), status: 'open' }),
  ).rejects.toThrow('FORBIDDEN')
  await expect(decide(assigned, 'acknowledged')).rejects.toThrow(
    'INVALID_INPUT',
  )
  await expect(decide(assigned, 'closed')).rejects.toThrow('INVALID_INPUT')
  const ack = await author.view('ackPrivacy', command(row))
  expect(ack.privacyTasks).toMatchObject([
    { status: 'acknowledged', revision: 2 },
  ])
  expect(ack.items).toStrictEqual(before.items)
  for (const state of [ack, await author.view()]) {
    expect(state).not.toHaveProperty('privacyCases')
    expect(state).not.toHaveProperty('revisionPrivacy')
    expect(JSON.stringify(state)).not.toContain(marker)
    expect(state.privacyTasks).toStrictEqual(ack.privacyTasks)
  }
  await expect(author.call('ackPrivacy', command(row))).rejects.toThrow(
    'STALE_VERSION',
  )
  const acknowledged = await scan()
  expect(acknowledged).toMatchObject({ status: 'acknowledged', revision: 2 })
  const closed = await decide(acknowledged, 'closed')
  expect(closed).toMatchObject({ status: 'closed', revision: 3 })
  expect(await author.view()).not.toHaveProperty('privacyTasks')
  await expect(decide(closed, 'assigned')).rejects.toThrow('INVALID_STATE')
  expect(await decide(closed, 'open')).toMatchObject({
    status: 'open',
    revision: 4,
  })
  const result = await owner.view('privacyCases')
  expect(result.revisionPrivacy?.flaggedRevisions).toBe(1)
  expect(
    result.audit.filter((event) => event.action === 'ackPrivacy'),
  ).toHaveLength(1)
  expect(JSON.stringify(result)).not.toContain(marker)
}, 20000)

it('allows a reviewer author to acknowledge only the latest assignment after withdrawal', async () => {
  const { author, scan, decide, task } = await fixture('reviewer')
  const investigating = await decide(await scan(), 'investigating')
  const assigned = await decide(investigating, 'assigned')
  const old = command(await task())
  await expect(decide(assigned, 'falseAlarm')).rejects.toThrow('INVALID_STATE')
  const reopened = await decide(assigned, 'open')
  expect(await author.view()).not.toHaveProperty('privacyTasks')
  const escalated = await decide(reopened, 'escalated')
  await decide(escalated, 'assigned')
  await expect(author.call('ackPrivacy', old)).rejects.toThrow('STALE_VERSION')
  await author.call('ackPrivacy', command(await task()))
  expect(await decide(await scan(), 'open')).toMatchObject({
    status: 'open',
    revision: 7,
  })
  expect(await author.view()).not.toHaveProperty('privacyTasks')
})

it('rejects mismatched sessions, stale versions and extra or missing acknowledgement fields without writing', async () => {
  const { owner, author, scan, decide, task, bytes } = await fixture()
  const assigned = await decide(await scan(), 'assigned')
  const request = command(await task())
  const second = await session(
    'Author',
    { action: 'login', code: owner.code },
    author.password,
  )
  const prior = await bytes()
  for (const extra of [
    { status: 'acknowledged' },
    { note: marker },
    { uid: owner.actor.id },
  ])
    await expect(
      author.call('ackPrivacy', { ...request, ...extra }),
    ).rejects.toThrow('INVALID_INPUT')
  for (const key of Object.keys(request)) {
    const fields: Record<string, unknown> = { ...request }
    delete fields[key]
    await expect(author.call('ackPrivacy', fields)).rejects.toThrow(
      'INVALID_INPUT',
    )
  }
  for (const binding of [
    { actorId: owner.actor.id },
    { sessionTag: second.sessionTag },
    { actorId: undefined },
    { sessionTag: undefined },
  ])
    await expect(
      author.call('ackPrivacy', { ...request, ...binding }),
    ).rejects.toThrow('UNAUTHORIZED')
  for (const stale of [
    { token: assigned.token },
    { currentVersion: 1 },
    { revision: 2 },
  ])
    await expect(
      author.call('ackPrivacy', { ...request, ...stale }),
    ).rejects.toThrow('STALE_VERSION')
  await expect(second.call('ackPrivacy', request)).rejects.toThrow(
    'STALE_VERSION',
  )
  expect((await bytes()).equals(prior)).toBe(true)
  await author.call('revise', {
    ...sample,
    id: request.id,
    version: 2,
    revision: 2,
  })
  await expect(author.call('ackPrivacy', request)).rejects.toThrow(
    'STALE_VERSION',
  )
}, 20000)

it('does not transfer a handoff to different text with the same version and category', async () => {
  const { owner, author, scan, decide, task, bytes } = await fixture()
  await decide(await scan(), 'assigned')
  const request = command(await task())
  await replaceText(owner.code, request.id, 'different@example.invalid')
  const prior = await bytes()
  expect(await author.view()).not.toHaveProperty('privacyTasks')
  await expect(author.call('ackPrivacy', request)).rejects.toThrow(
    'STALE_VERSION',
  )
  expect(await scan()).toMatchObject({ changed: true, status: 'open' })
  expect((await bytes()).equals(prior)).toBe(true)
})

it('prevents self-assignment and assignment of a dismissed case', async () => {
  const { scan, decide } = await fixture('owner')
  const row = await scan()
  expect(row).not.toHaveProperty('canAssign')
  await expect(decide(row, 'assigned')).rejects.toThrow('FORBIDDEN')
  const other = await fixture()
  const dismissed = await other.decide(await other.scan(), 'falseAlarm')
  await expect(other.decide(dismissed, 'assigned')).rejects.toThrow(
    'INVALID_STATE',
  )
})

it('revokes a project task on removal and does not restore it when the author rejoins', async () => {
  const { author, scan, decide, task, membership } = await fixture(
    'member',
    true,
  )
  await decide(await scan(), 'assigned')
  const request = command(await task())
  await membership(false, 2)
  expect(await author.view()).not.toHaveProperty('privacyTasks')
  await expect(author.call('ackPrivacy', request)).rejects.toThrow('FORBIDDEN')
  const removed = await scan()
  expect(removed).not.toHaveProperty('canAssign')
  await membership(true, 3)
  expect(await author.view()).not.toHaveProperty('privacyTasks')
  await expect(author.call('ackPrivacy', request)).rejects.toThrow(
    'STALE_VERSION',
  )
})
