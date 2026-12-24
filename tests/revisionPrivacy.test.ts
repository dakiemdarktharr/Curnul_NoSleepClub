import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { execute } from '../server/service'
import { access } from '../server/storage'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'curnul-revision-privacy-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function account(name: string, invite?: string) {
  const { body, cookie } = await execute(
    {
      name,
      password: randomUUID(),
      ...(invite
        ? { action: 'join', invite }
        : { action: 'register', organization: 'Synthetic' }),
    },
    '',
    dir,
  )
  if (!cookie || !body.ok || !body.workspace) throw Error('Missing session')
  const { actor, code, sessionTag } = body.workspace
  async function call(action: string, fields: object = {}) {
    const result = await execute(
      { action, actorId: actor.id, sessionTag, ...fields },
      cookie,
      dir,
    )
    if (!result.body.ok) throw Error(result.body.error)
    return result.body
  }
  async function workspace(action: string, fields: object = {}) {
    const { workspace } = await call(action, fields)
    if (!workspace) throw Error('Missing workspace')
    return workspace
  }
  async function add(role: string) {
    const { invite } = await call('invite', { role })
    if (!invite) throw Error('Missing invitation')
    return account('Demo ' + role, invite)
  }
  return { code, call, workspace, add }
}

const sample = {
  title: 'Synthetic review',
  source: 'DEMO-A',
  role: 'test',
  evidence: 'Fixture A',
}
const categories = {
  email: 0,
  phone: 0,
  secret: 0,
  privateLink: 0,
  confidential: 0,
  identifier: 0,
}

it('counts each category once per snapshot, including superseded and latest bodies, without returning or saving them', async () => {
  const owner = await account('Owner')
  const author = await owner.add('member')
  const { id } = (await author.workspace('create', sample)).items[0]
  for (const version of [1, 2])
    await author.call('revise', { ...sample, id, version, revision: version })
  await owner.call('changes', { id, version: 3, revision: 3, note: 'Clarify' })
  await author.call('create', { ...sample, source: 'DEMO-B' })
  await author.call('create', { ...sample, source: 'DEMO-C' })

  const email = 'old@example.invalid'
  const secret = 'OTP 123456'
  const phone = '0901 234 567'
  await access(
    owner.code,
    false,
    async (db) => {
      // Keep work_items and the visible event stream clean.
      db.prepare(
        `UPDATE work_history SET revision=json_set(revision,'$.title',?,'$.evidence',?)
         WHERE item=? AND json_extract(event,'$.version') IN (1,2)`,
      ).run(email + ' ' + email, email + ' ' + secret, id)
      db.prepare(
        `UPDATE work_history SET revision=json_set(revision,'$.source',?)
         WHERE json_extract(revision,'$.source')='DEMO-B'`,
      ).run(phone)
    },
    dir,
  )
  const before = await owner.workspace('state')
  const path = join(dir, owner.code + '.sqlite')
  const bytes = await readFile(path)
  const response = await owner.call('revisionPrivacy')
  expect(response.workspace).toStrictEqual({
    ...before,
    revisionPrivacy: {
      records: 3,
      flaggedRecords: 2,
      revisions: 5,
      flaggedRevisions: 3,
      unreadable: 0,
      categories: { ...categories, email: 2, secret: 2, phone: 1 },
    },
  })
  for (const marker of [email, secret, phone])
    expect(JSON.stringify(response)).not.toContain(marker)
  expect((await readFile(path)).equals(bytes)).toBe(true)
  expect(before).not.toHaveProperty('revisionPrivacy')
  expect(await owner.workspace('state')).toStrictEqual(before)
}, 20000)

it('reports missing, malformed and mismatched snapshots separately and continues scanning', async () => {
  const owner = await account('Owner')
  const { id } = (await owner.workspace('create', sample)).items[0]
  for (let version = 1; version <= 7; version++)
    await owner.call('revise', { ...sample, id, version, revision: version })
  await access(
    owner.code,
    false,
    async (db) => {
      // A deleted row loses a snapshot. A reopened dependency never had one.
      db.exec(`DELETE FROM work_history WHERE json_extract(event,'$.version')=6;
        UPDATE work_history SET event=json_set(event,'$.action','dependencyReopen')
          WHERE json_extract(event,'$.version')=7;
        UPDATE work_history SET revision=CASE json_extract(event,'$.version')
        WHEN 1 THEN NULL
        WHEN 2 THEN '{bad'
        WHEN 3 THEN json_set(revision,'$.title',42)
        WHEN 4 THEN json_set(revision,'$.id','other')
        WHEN 5 THEN json_set(revision,'$.version',1)
        WHEN 7 THEN NULL
        WHEN 8 THEN json_set(revision,'$.evidence','Internal use only')
      END`)
    },
    dir,
  )
  expect(
    (await owner.workspace('revisionPrivacy')).revisionPrivacy,
  ).toStrictEqual({
    records: 1,
    flaggedRecords: 1,
    revisions: 1,
    flaggedRevisions: 1,
    unreadable: 6,
    categories: { ...categories, confidential: 1 },
  })
}, 20000)

it('requires an active bound owner session and accepts no client scan inputs', async () => {
  const owner = await account('Owner')
  const scan = (fields: object = {}) =>
    owner.workspace('revisionPrivacy', fields)
  expect((await scan()).revisionPrivacy).toStrictEqual({
    records: 0,
    flaggedRecords: 0,
    revisions: 0,
    flaggedRevisions: 0,
    unreadable: 0,
    categories,
  })
  for (const role of ['reviewer', 'member', 'viewer']) {
    const peer = await owner.add(role)
    await expect(peer.call('revisionPrivacy')).rejects.toThrow('FORBIDDEN')
    expect(await peer.workspace('state')).not.toHaveProperty('revisionPrivacy')
  }
  for (const fields of [{ actorId: '' }, { sessionTag: '' }])
    await expect(scan(fields)).rejects.toThrow('UNAUTHORIZED')
  for (const fields of [{ items: [] }, { revision: 0 }, { requestId: 'scan' }])
    await expect(scan(fields)).rejects.toThrow('INVALID_INPUT')
  await owner.call('logout')
  await expect(scan()).rejects.toThrow('UNAUTHORIZED')
}, 20000)

it('requires a creation at version one and never double-counts a duplicate snapshot', async () => {
  const owner = await account('Owner')
  const { id } = (await owner.workspace('create', sample)).items[0]
  await owner.call('create', { ...sample, source: 'Other' })
  await access(
    owner.code,
    false,
    async (db) => {
      db.prepare(
        "UPDATE work_history SET event=json_set(event,'$.action','dependencyReopen'),revision=NULL WHERE item=?",
      ).run(id)
      db.prepare(
        "UPDATE work_history SET revision=json_set(revision,'$.note','sample@example.invalid') WHERE item<>?",
      ).run(id)
      db.prepare(
        'INSERT INTO work_history(item,actor,actor_role,event,revision) SELECT item,actor,actor_role,event,revision FROM work_history WHERE item<>?',
      ).run(id)
    },
    dir,
  )
  expect(
    (await owner.workspace('revisionPrivacy')).revisionPrivacy,
  ).toStrictEqual({
    records: 2,
    flaggedRecords: 1,
    revisions: 1,
    flaggedRevisions: 1,
    unreadable: 2,
    categories: { ...categories, email: 1 },
  })
})
