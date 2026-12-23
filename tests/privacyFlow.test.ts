import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, afterEach, expect, it } from 'vitest'
import { execute } from '../server/service'
import { access } from '../server/storage'
import type { WorkspaceData } from '../shared/session'

const email = 'test@example.invalid'
const phone = '0901 234 567'
const identifier = 'CCCD 012345678901'
const secret = 'api_key=synthetic_secret'
const sample = {
  title: 'Synthetic quality review',
  source: 'DEMO-12',
  role: 'test',
  evidence: 'Fixture A',
}
let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'curnul-privacy-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function client(
  fields: object = {
    action: 'register',
    organization: 'Synthetic',
    name: 'Demo Owner',
  },
) {
  // A password may resemble private content. Only public fields are screened.
  const session = await execute({ ...fields, password: secret }, '', dir)
  if (!session.body.ok || !session.body.workspace || !session.cookie)
    throw Error('setup')
  const { actor, sessionTag, code } = session.body.workspace
  const send = async (action: string, input: object = {}) => {
    const { body } = await execute(
      { action, actorId: actor.id, sessionTag, ...input },
      session.cookie,
      dir,
    )
    if (!body.ok || !body.workspace) throw Error('no workspace')
    return { ...body, workspace: body.workspace }
  }
  const call = async (action: string, input: object = {}) =>
    (await send(action, input)).workspace
  const invite = async (role: string) => (await send('invite', { role })).invite
  return { actor, code, call, invite }
}
const ref = (w: WorkspaceData, id: string) => {
  const item = w.items.find((item) => item.id === id)!
  return { id, revision: item.history.length, version: item.version }
}

it('rejects public signup and project fields before persistence, preserving the invitation and login lookup', async () => {
  for (const field of ['name', 'organization']) {
    await expect(
      client({
        action: 'register',
        name: 'Demo',
        organization: 'Sample',
        [field]: phone,
      }),
    ).rejects.toThrow('SENSITIVE_CONTENT')
    expect(await readdir(dir)).toEqual([])
  }
  const owner = await client()
  const invite = await owner.invite('member')
  const before = await owner.call('state')
  await expect(
    client({ action: 'join', invite, name: identifier }),
  ).rejects.toThrow('SENSITIVE_CONTENT')
  await expect(owner.call('createProject', { name: secret })).rejects.toThrow(
    'SENSITIVE_CONTENT',
  )
  expect(await owner.call('state')).toEqual(before)
  const member = await client({
    action: 'join',
    invite,
    name: 'Demo participant',
  })
  // Simulate an account created before checks were introduced.
  await access(
    owner.code,
    false,
    async (db) => {
      db.prepare('UPDATE accounts SET name=?,normalized=? WHERE id=?').run(
        phone,
        phone,
        member.actor.id,
      )
    },
    dir,
  )
  const legacy = await client({
    action: 'login',
    name: phone,
    code: owner.code,
  })
  expect(legacy.actor.id).toBe(member.actor.id)
}, 20000)

it('guards manual creation, revisions and review notes without writing a retry, event or audit record', async () => {
  const owner = await client()
  const author = await client({
    action: 'join',
    invite: await owner.invite('member'),
    name: 'Demo participant',
  })
  const w = await author.call('create', sample)
  const id = w.items[0].id
  const before = await owner.call('state')
  for (const fields of [
    { title: email },
    { source: secret },
    { evidence: phone },
    { title: 'Confidential summary' },
    { source: 'https://intranet.local/path' },
  ]) {
    await expect(
      author.call('create', { ...sample, ...fields, requestId: 'test-create' }),
    ).rejects.toThrow('SENSITIVE_CONTENT')
    await expect(
      author.call('revise', {
        ...sample,
        ...fields,
        ...ref(w, id),
        requestId: 'test-revise',
      }),
    ).rejects.toThrow('SENSITIVE_CONTENT')
  }
  for (const action of ['changes', 'decline']) {
    await expect(
      owner.call(action, {
        ...ref(w, id),
        note: identifier,
        requestId: 'test-note',
      }),
    ).rejects.toThrow('SENSITIVE_CONTENT')
  }
  expect(await owner.call('state')).toEqual(before)
  await access(
    owner.code,
    false,
    async (db) => {
      expect(
        db.prepare('SELECT count(*) AS n FROM work_retries').get()?.n,
      ).toBe(0)
      expect(
        db.prepare('SELECT count(*) AS n FROM work_history').get()?.n,
      ).toBe(1)
    },
    dir,
  )
  const raw = await readFile(join(dir, owner.code + '.sqlite'))
  for (const value of [email, phone, secret, identifier])
    expect(raw.includes(value)).toBe(false)
  const clean = await author.call('revise', {
    ...sample,
    ...ref(w, id),
    requestId: 'test-revise',
  })
  expect(clean.items[0].version).toBe(2)
}, 20000)

it('checks the nomination summary without scanning generated evidence identifiers', async () => {
  const owner = await client()
  const member = await client({
    action: 'join',
    invite: await owner.invite('member'),
    name: 'Demo participant',
  })
  await owner.call('sync', { source: 'ticket' })
  await owner.call('sync', { source: 'sop' })
  const before = await owner.call('link', {
    ticket: 'T-01',
    sop: 'SOP-01',
    revision: 0,
  })
  const proposal = {
    linkId: before.inbox!.links[0].linkId,
    uid: member.actor.id,
    role: 'test',
  }
  for (const title of [phone, secret, 'Internal use only']) {
    await expect(
      owner.call('nominate', { ...proposal, title }),
    ).rejects.toThrow('SENSITIVE_CONTENT')
  }
  expect(await owner.call('state')).toEqual(before)
  const offered = await owner.call('nominate', {
    ...proposal,
    title: 'Synthetic summary',
  })
  const accepted = await member.call('acceptNomination', {
    id: offered.nominations[0].id,
  })
  expect(accepted.items[0]).toMatchObject({
    linked: true,
    source: expect.stringMatching(/^evidence:/),
  })
}, 20000)

it('filters legacy names from sharing and all exports including cached retries and atomic batches, while preserving withdrawal', async () => {
  const owner = await client()
  const member = await client({
    action: 'join',
    invite: await owner.invite('member'),
    name: 'Demo participant',
  })
  const viewer = await client({
    action: 'join',
    invite: await owner.invite('viewer'),
    name: 'Demo viewer',
  })
  async function approved(source: string) {
    let w = await member.call('create', { ...sample, source })
    const id = w.items.find((i) => i.source === source)!.id
    w = await owner.call('verify', ref(w, id))
    w = await owner.call('grant', ref(w, id))
    w = await member.call('confirm', ref(w, id))
    const share = { ...ref(w, id), requestId: 'share-' + source }
    w = await member.call('share', share)
    const download = { ...ref(w, id), requestId: 'export-' + source }
    await member.call('export', download)
    return { id, share, download }
  }
  const safe = await approved('safe'),
    legacy = await approved('legacy')
  expect((await viewer.call('state')).credentials).toHaveLength(2)
  await access(
    owner.code,
    false,
    async (db) => {
      db.prepare(
        "UPDATE work_items SET data=json_set(data,'$.author',?) WHERE id=?",
      ).run(phone, legacy.id)
    },
    dir,
  )
  const shown = await viewer.call('state')
  expect(shown.credentials).toEqual([
    { name: member.actor.name, role: 'test', version: 1 },
  ])
  expect(JSON.stringify(shown)).not.toContain(phone)
  const before = await member.call('state')
  await expect(member.call('share', legacy.share)).rejects.toThrow(
    'SENSITIVE_CONTENT',
  )
  await expect(member.call('export', legacy.download)).rejects.toThrow(
    'SENSITIVE_CONTENT',
  )
  await expect(member.call('export', ref(before, legacy.id))).rejects.toThrow(
    'SENSITIVE_CONTENT',
  )
  await expect(
    member.call('wallet', {
      selection: [ref(before, safe.id), ref(before, legacy.id)],
    }),
  ).rejects.toThrow('SENSITIVE_CONTENT')
  expect(await member.call('state')).toEqual(before)
  const unpublished = await member.call('unshare', ref(before, legacy.id))
  await expect(
    member.call('share', ref(unpublished, legacy.id)),
  ).rejects.toThrow('SENSITIVE_CONTENT')
  const withdrawn = await member.call('withdraw', ref(unpublished, legacy.id))
  const revoked = await owner.call('revoke', ref(withdrawn, legacy.id))
  expect(revoked.items.find((i) => i.id === legacy.id)).toMatchObject({
    granted: false,
    shared: false,
    confirmed: false,
  })
}, 20000)
