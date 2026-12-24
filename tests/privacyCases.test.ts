import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { execute } from '../server/service'
import { access } from '../server/storage'
import type { WorkspaceData } from '../shared/session'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'curnul-privacy-cases-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

async function account(
  invite?: string,
  login?: { code: string; password: string },
) {
  const password = login?.password ?? randomUUID()
  const { body, cookie } = await execute(
    {
      name: invite ? 'Demo ' + randomUUID().slice(0, 6) : 'Owner',
      password,
      ...(login
        ? { action: 'login', code: login.code }
        : invite
          ? { action: 'join', invite }
          : { action: 'register', organization: 'Synthetic' }),
    },
    '',
    dir,
  )
  if (!cookie || !body.ok || !body.workspace) throw Error('Missing session')
  const { actor, code, sessionTag } = body.workspace
  const binding = { actorId: actor.id, sessionTag }
  async function call(action: string, fields: object = {}) {
    const result = await execute({ action, ...binding, ...fields }, cookie, dir)
    if (!result.body.ok) throw Error(result.body.error)
    return result.body
  }
  async function view(action: string, fields: object = {}) {
    const { workspace } = await call(action, fields)
    if (!workspace) throw Error('Missing workspace')
    return workspace
  }
  return {
    code,
    password,
    binding,
    call,
    view,
    bytes: () => readFile(join(dir, code + '.sqlite')),
  }
}

const sample = {
  title: 'Synthetic review',
  source: 'DEMO-A',
  role: 'test',
  evidence: 'Fixture A',
}
const email = 'history@example.invalid'
const secret = 'OTP 123456'
const tokenPattern = /^[a-f0-9]{64}$/
function caseToken(workspace: WorkspaceData, version = 1) {
  const entry = workspace.privacyCases?.find((row) => row.version === version)
  if (!entry) throw Error('Missing case')
  expect(entry.token).toMatch(tokenPattern)
  return entry.token
}

async function fixture() {
  const owner = await account()
  const { id } = (await owner.view('create', sample)).items[0]
  for (const version of [1, 2])
    await owner.call('revise', { ...sample, id, version, revision: version })
  // Only saved bodies carry the markers. Version two remains clean.
  await access(
    owner.code,
    false,
    async (db) => {
      db.prepare(
        `UPDATE work_history SET revision=json_set(revision,'$.title',?,'$.evidence',?)
       WHERE json_extract(event,'$.version')=1`,
      ).run(email, email + ' ' + secret)
      db.prepare(
        `UPDATE work_history SET revision=json_set(revision,'$.note',?)
       WHERE json_extract(event,'$.version')=3`,
      ).run(email)
    },
    dir,
  )
  const prior = await owner.bytes()
  const command = {
    token: caseToken(await owner.view('privacyCases')),
    id,
    version: 1,
    currentVersion: 3,
    revision: 0,
    status: 'investigating',
  }
  expect((await owner.bytes()).equals(prior)).toBe(true)
  const saved = () =>
    access(
      owner.code,
      false,
      async (db) => ({
        items: db.prepare('SELECT * FROM work_items ORDER BY id').all(),
        history: db.prepare('SELECT * FROM work_history ORDER BY seq').all(),
      }),
      dir,
    )
  return { ...owner, command, saved }
}

it('lists only flagged versions with unique kinds and no saved text or writes', async () => {
  const owner = await fixture()
  const { id } = owner.command
  const ordinary = await owner.view('state')
  const summary = await owner.view('revisionPrivacy')
  expect(ordinary).not.toHaveProperty('privacyCases')
  expect(summary).not.toHaveProperty('privacyCases')
  expect(summary.revisionPrivacy).toMatchObject({
    records: 1,
    revisions: 3,
    flaggedRecords: 1,
    flaggedRevisions: 2,
    unreadable: 0,
    categories: { email: 2, secret: 1 },
  })
  const bytes = await owner.bytes()
  const result = await owner.call('privacyCases')
  const initial = {
    id,
    currentVersion: 3,
    revision: 0,
    status: 'open',
    token: expect.stringMatching(tokenPattern),
  }
  const rows = result.workspace!.privacyCases!
  expect({
    ...result.workspace,
    privacyCases: rows
      .map((row) => ({ ...row, kinds: [...row.kinds].sort() }))
      .sort((a, b) => a.version - b.version),
  }).toStrictEqual({
    ...summary,
    privacyCases: [
      { ...initial, version: 1, kinds: ['email', 'secret'] },
      { ...initial, version: 3, kinds: ['email'] },
    ],
  })
  for (const marker of [email, secret])
    expect(JSON.stringify(result)).not.toContain(marker)
  expect((await owner.bytes()).equals(bytes)).toBe(true)
})

it('persists each decision separately, audits only status and preserves saved work and detection counts', async () => {
  const owner = await fixture()
  const saved = await owner.saved()
  const before = await owner.view('revisionPrivacy')
  const statuses = ['investigating', 'escalated', 'falseAlarm', 'open']
  let token = owner.command.token
  for (const [revision, status] of statuses.entries()) {
    const result = await owner.view('triagePrivacy', {
      ...owner.command,
      token,
      revision,
      status,
    })
    expect(result.revisionPrivacy).toStrictEqual(before.revisionPrivacy)
    const updated = caseToken(result)
    expect(updated).not.toBe(token)
    token = updated
    expect(result.privacyCases).toHaveLength(2)
    expect(result.privacyCases).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ version: 1, status, revision: revision + 1 }),
        expect.objectContaining({ version: 3, status: 'open', revision: 0 }),
      ]),
    )
    for (const marker of [email, secret])
      expect(JSON.stringify(result)).not.toContain(marker)
    expect((await owner.view('privacyCases')).privacyCases).toStrictEqual(
      result.privacyCases,
    )
  }
  const state = await owner.view('state')
  expect(state).not.toHaveProperty('privacyCases')
  expect(
    state.audit
      .filter((row) => row.action === 'triagePrivacy')
      .map((row) => row.target),
  ).toEqual([...statuses].reverse())
  expect(await owner.view('revisionPrivacy')).toStrictEqual({
    ...before,
    audit: state.audit,
    storage: state.storage,
  })
  expect(await owner.saved()).toStrictEqual(saved)
})

it('requires a live, bound owner on both actions', async () => {
  const owner = await fixture()
  const requests = [
    ['privacyCases', {}],
    ['triagePrivacy', owner.command],
  ] as const
  for (const role of ['reviewer', 'member', 'viewer']) {
    const { invite } = await owner.call('invite', { role })
    if (!invite) throw Error('Missing invitation')
    const peer = await account(invite)
    for (const [action, fields] of requests) {
      await expect(peer.call(action, fields)).rejects.toThrow('FORBIDDEN')
      await expect(
        owner.call(action, { ...fields, ...peer.binding }),
      ).rejects.toThrow('UNAUTHORIZED')
    }
    expect(await peer.view('state')).not.toHaveProperty('privacyCases')
  }
  for (const [action, fields] of requests)
    for (const missing of [{ actorId: undefined }, { sessionTag: undefined }])
      await expect(
        owner.call(action, { ...fields, ...missing }),
      ).rejects.toThrow('UNAUTHORIZED')
  await owner.call('logout')
  for (const [action, fields] of requests)
    await expect(owner.call(action, fields)).rejects.toThrow('UNAUTHORIZED')
}, 20000)

it('rejects extra fields, incomplete commands and malformed values without writes', async () => {
  const owner = await fixture()
  const bytes = await owner.bytes()
  for (const extra of [
    { id: owner.command.id },
    { items: [] },
    { requestId: 'scan' },
  ])
    await expect(owner.call('privacyCases', extra)).rejects.toThrow(
      'INVALID_INPUT',
    )
  for (const key of Object.keys(owner.command)) {
    const fields: Record<string, unknown> = { ...owner.command }
    delete fields[key]
    await expect(owner.call('triagePrivacy', fields)).rejects.toThrow(
      'INVALID_INPUT',
    )
  }
  for (const invalid of [
    { id: 42 },
    { version: '1' },
    { version: 0 },
    { currentVersion: 3.5 },
    { revision: -1 },
    { revision: Number.MAX_SAFE_INTEGER + 1 },
    { revision: '0' },
    { token: 'a'.repeat(63) },
    { token: 'A'.repeat(64) },
    { token: [owner.command.token] },
    { status: 'closed' },
    { status: ['escalated'] },
    { note: email },
    { kinds: ['email'] },
  ])
    await expect(
      owner.call('triagePrivacy', { ...owner.command, ...invalid }),
    ).rejects.toThrow('INVALID_INPUT')
  expect((await owner.bytes()).equals(bytes)).toBe(true)
}, 20000)

it('rejects missing or clean targets, stale decisions after reopening and stale item versions', async () => {
  const owner = await fixture()
  const { command } = owner
  const write = (fields: object) =>
    owner.view('triagePrivacy', { ...command, ...fields })
  const otherToken = caseToken(await owner.view('privacyCases'), 3)
  for (const stale of [
    { id: randomUUID() },
    { version: 2 },
    { revision: 1 },
    { token: otherToken },
  ])
    await expect(write(stale)).rejects.toThrow('STALE_VERSION')
  await expect(write({ status: 'open' })).rejects.toThrow('INVALID_STATE')
  const first = await write({})
  await expect(write({ revision: 1, status: 'open' })).rejects.toThrow(
    'STALE_VERSION',
  )
  const reopened = await write({
    revision: 1,
    status: 'open',
    token: caseToken(first),
  })
  await expect(write({})).rejects.toThrow('STALE_VERSION')
  await expect(write({ revision: 2 })).rejects.toThrow('STALE_VERSION')
  await owner.call('revise', {
    ...sample,
    id: command.id,
    version: 3,
    revision: 3,
  })
  await expect(
    write({ revision: 2, token: caseToken(reopened) }),
  ).rejects.toThrow('STALE_VERSION')
  await expect(
    write({ revision: 2, currentVersion: 4, token: caseToken(reopened) }),
  ).rejects.toThrow('STALE_VERSION')
  const latest = await owner.view('privacyCases')
  expect(latest.privacyCases?.find((row) => row.version === 1)).toMatchObject({
    currentVersion: 4,
    revision: 2,
    status: 'open',
  })
  expect(
    latest.audit.filter((row) => row.action === 'triagePrivacy'),
  ).toHaveLength(2)
})

it('blocks writes to a valid case when a different snapshot cannot be scanned', async () => {
  const owner = await fixture()
  await access(
    owner.code,
    false,
    async (db) => {
      db.exec(
        "UPDATE work_history SET revision='{bad' WHERE json_extract(event,'$.version')=2",
      )
    },
    dir,
  )
  const bytes = await owner.bytes()
  expect((await owner.view('privacyCases')).revisionPrivacy).toMatchObject({
    flaggedRevisions: 2,
    unreadable: 1,
  })
  await expect(owner.call('triagePrivacy', owner.command)).rejects.toThrow(
    'STALE_VERSION',
  )
  expect((await owner.bytes()).equals(bytes)).toBe(true)
})

const changed = 'replacement@example.invalid'
async function replaceTitle(owner: Awaited<ReturnType<typeof fixture>>) {
  await access(
    owner.code,
    false,
    async (db) => {
      db.prepare(
        `UPDATE work_history SET revision=json_set(revision,'$.title',?)
       WHERE json_extract(event,'$.version')=1`,
      ).run(changed)
    },
    dir,
  )
}

it('rejects a token from a different login of the same owner', async () => {
  const owner = await fixture()
  const second = await account(undefined, owner)
  const token = caseToken(await second.view('privacyCases'))
  expect(token).not.toBe(owner.command.token)
  const bytes = await second.bytes()
  await expect(second.call('triagePrivacy', owner.command)).rejects.toThrow(
    'STALE_VERSION',
  )
  expect((await second.bytes()).equals(bytes)).toBe(true)
  const result = await second.view('triagePrivacy', { ...owner.command, token })
  expect(result.privacyCases?.find((row) => row.version === 1)).toMatchObject({
    revision: 1,
    status: 'investigating',
  })
})

it('rejects a first decision if the same version was replaced after scanning', async () => {
  const owner = await fixture()
  const before = await owner.view('privacyCases')
  await replaceTitle(owner)
  const bytes = await owner.bytes()
  await expect(owner.call('triagePrivacy', owner.command)).rejects.toThrow(
    'STALE_VERSION',
  )
  expect((await owner.bytes()).equals(bytes)).toBe(true)
  const scan = await owner.view('privacyCases')
  expect(scan.revisionPrivacy).toStrictEqual(before.revisionPrivacy)
  const token = caseToken(scan)
  expect(token).not.toBe(owner.command.token)
  expect(JSON.stringify(scan)).not.toContain(changed)
  const result = await owner.view('triagePrivacy', { ...owner.command, token })
  expect(result.privacyCases?.find((row) => row.version === 1)).toMatchObject({
    revision: 1,
    status: 'investigating',
  })
})

it('never transfers a decision to changed text at the same version and with the same kinds', async () => {
  const owner = await fixture()
  const original = await owner.view('triagePrivacy', {
    ...owner.command,
    status: 'falseAlarm',
  })
  await replaceTitle(owner)
  const bytes = await owner.bytes()
  const scan = await owner.view('privacyCases')
  expect(scan.revisionPrivacy).toStrictEqual(original.revisionPrivacy)
  expect(scan.privacyCases?.find((row) => row.version === 1)).toMatchObject({
    status: 'open',
    changed: true,
    revision: 1,
  })
  expect(JSON.stringify(scan)).not.toContain(changed)
  await expect(
    owner.call('triagePrivacy', {
      ...owner.command,
      revision: 1,
      token: caseToken(scan),
    }),
  ).rejects.toThrow('STALE_VERSION')
  expect((await owner.bytes()).equals(bytes)).toBe(true)
})
