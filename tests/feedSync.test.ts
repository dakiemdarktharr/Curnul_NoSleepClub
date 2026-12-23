import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { vi, it, expect, afterEach, beforeEach } from 'vitest'
import { execute } from '../server/service'
import { access } from '../server/storage'
import { fetchFeeds } from '../server/feeds'
import type { Sample } from '../shared/import'

vi.mock('../server/feeds.js', () => ({ fetchFeeds: vi.fn() }))

const ids = { ticket: 'DEMO-T-091', sop: 'DEMO-S-092' }
const mock = vi.mocked(fetchFeeds)
function feeds(version: 1 | 2 | 3) {
  const sample = (source: Sample['source']): Sample => ({
    source,
    rows:
      version === 3
        ? [{ id: ids[source], version, withdrawn: true }]
        : [
            {
              id: ids[source],
              title: 'Demo ' + source + ' edition ' + version,
              version,
            },
          ],
  })
  return { ticket: sample('ticket'), sop: sample('sop') }
}
const password = randomUUID()
let dir: string
async function client(
  input: object = {
    action: 'register',
    name: 'Owner Sample',
    organization: 'Example',
  },
) {
  const result = await execute({ ...input, password }, '', dir)
  if (!result.cookie || !result.body.ok || !result.body.workspace)
    throw Error('login')
  const { actor, sessionTag, code } = result.body.workspace
  async function call(action: string, fields: object = {}) {
    const { body } = await execute(
      { actorId: actor.id, sessionTag, action, ...fields },
      result.cookie,
      dir,
    )
    if (!body.ok) throw Error(body.error)
    if (!body.workspace) throw Error('signed out')
    return { ...body, workspace: body.workspace }
  }
  const pull = async (release: 1 | 2 | 3, revision: number, rowCount: number) =>
    (await call('pullFeeds', { release, revision, rowCount })).workspace
  const state = async () => (await call('state')).workspace
  const logout = () =>
    execute(
      { action: 'logout', actorId: actor.id, sessionTag },
      result.cookie,
      dir,
    )
  return { actor, code, call, pull, state, logout }
}

let owner: Awaited<ReturnType<typeof client>>
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'curnul-feeds-'))
  mock.mockReset().mockImplementation(async (release) => feeds(release))
  owner = await client()
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})
async function member() {
  const invite = (await owner.call('invite', { role: 'member' })).invite
  return client({ action: 'join', name: 'Example member', invite })
}

it('checks identity, ownership, revision and the closed request shape before any network call', async () => {
  const person = await member()
  await expect(person.pull(1, 0, 0)).rejects.toThrow('FORBIDDEN')
  for (const invalid of [
    { revision: undefined },
    { rowCount: undefined },
    { rowCount: -1 },
    { rowCount: 1.5 },
    { release: 4 },
    { release: '1' },
    { revision: -1 },
    { rows: [] },
    { url: 'https://example.invalid' },
    { ticket: feeds(1).ticket },
  ]) {
    await expect(
      owner.call('pullFeeds', {
        release: 1,
        revision: 0,
        rowCount: 0,
        ...invalid,
      }),
    ).rejects.toThrow('INVALID_INPUT')
  }
  for (const mismatch of [
    { actorId: person.actor.id },
    { sessionTag: 'wrong' },
  ]) {
    await expect(
      owner.call('pullFeeds', {
        release: 1,
        revision: 0,
        rowCount: 0,
        ...mismatch,
      }),
    ).rejects.toThrow('UNAUTHORIZED')
  }
  await expect(owner.pull(1, 2, 0)).rejects.toThrow('STALE_VERSION')
  expect(mock).not.toHaveBeenCalled()
  const result = await owner.pull(1, 0, 0)
  expect(mock).toHaveBeenCalledWith(1)
  expect(result.feedSync).toEqual({
    release: 1,
    at: expect.any(String),
    ticket: { added: 1, updated: 0, unchanged: 0, older: 0 },
    sop: { added: 1, updated: 0, unchanged: 0, older: 0 },
  })
  expect(JSON.stringify(result.audit)).not.toContain(ids.ticket)
  expect(JSON.stringify(result.audit)).not.toContain('Demo sop')
  const limited = await person.state()
  expect(limited).not.toHaveProperty('feedSync')
  expect(limited.inbox).toBeNull()
  expect(limited.audit).toEqual([])
}, 15000)

it('reconciles accepted nominations once, preserves the newest versions on replay and logs only summary counts', async () => {
  const person = await member()
  await owner.pull(1, 0, 0)
  const link = (await owner.call('link', { ...ids, revision: 0 })).workspace
    .inbox!.links[0]
  const offered = await owner.call('nominate', {
    linkId: link.linkId,
    uid: person.actor.id,
    role: 'write',
    title: 'Synthetic review note',
  })
  await person.call('acceptNomination', {
    id: offered.workspace.nominations[0].id,
  })
  const same = await owner.pull(1, 1, 2)
  expect(same.inbox?.links).toEqual([link])
  expect(same.feedSync?.ticket.unchanged).toBe(1)
  expect(same.items[0].state).toBe('pending')
  const newer = await owner.pull(2, 1, 2)
  expect(newer.feedSync).toMatchObject({
    release: 2,
    ticket: { updated: 1 },
    sop: { updated: 1 },
  })
  expect(newer.inbox?.revision).toBe(3)
  expect(newer.inbox?.links).toEqual([])
  expect(newer.inbox?.history).toHaveLength(1)
  expect(newer.items[0].state).toBe('expired')
  expect(newer.nominations[0].state).toBe('expired')
  const replay = await owner.pull(2, 3, 2)
  expect(replay.feedSync).toMatchObject({
    ticket: { unchanged: 1 },
    sop: { unchanged: 1 },
  })
  const older = await owner.pull(1, 3, 2)
  expect(older.feedSync).toMatchObject({
    release: 1,
    ticket: { older: 1 },
    sop: { older: 1 },
  })
  expect(older.inbox).toEqual(newer.inbox)
  expect(older.audit.filter((row) => row.action === 'pullFeeds')).toHaveLength(
    5,
  )
  expect(older.items).toEqual(newer.items)
  expect(
    older.items[0].history.filter((e) => e.action === 'expireEvidence'),
  ).toHaveLength(1)
}, 15000)

it('rolls back ticket update and automatic unlink if SOP conflicts and retains the last successful status after provider errors', async () => {
  await owner.pull(1, 0, 0)
  const initial = (await owner.call('link', { ...ids, revision: 0 })).workspace
  const conflict = feeds(2)
  conflict.sop.rows[0].version = 1
  mock.mockResolvedValueOnce(conflict)
  await expect(owner.pull(2, 1, 2)).rejects.toThrow('CONFLICT')
  mock.mockRejectedValueOnce(Error('FEED_UNAVAILABLE'))
  await expect(owner.pull(2, 1, 2)).rejects.toThrow('FEED_UNAVAILABLE')
  const latest = await owner.state()
  expect(latest.inbox).toEqual(initial.inbox)
  expect(latest.feedSync).toEqual(initial.feedSync)
  expect(latest.audit).toEqual(initial.audit)
}, 15000)

it('allows another operation in the same queue while fetching and rejects a changed inbox before committing', async () => {
  const initial = await owner.pull(1, 0, 0)
  mock.mockImplementationOnce(async (release) => {
    await owner.call('link', { ...ids, revision: 0 })
    return feeds(release)
  })
  await expect(owner.pull(2, 0, 2)).rejects.toThrow('STALE_VERSION')
  const result = await owner.state()
  expect(result.inbox?.links).toHaveLength(1)
  expect(result.inbox?.changes).toEqual([])
  expect(result.feedSync).toEqual(initial.feedSync)
}, 15000)

it('rejects revoked sessions at commit and never fetches for a stale session on retry', async () => {
  mock.mockImplementationOnce(async (release) => {
    await owner.logout()
    return feeds(release)
  })
  await expect(owner.pull(1, 0, 0)).rejects.toThrow('UNAUTHORIZED')
  await expect(owner.pull(1, 0, 0)).rejects.toThrow('UNAUTHORIZED')
  expect(mock).toHaveBeenCalledTimes(1)
  const fresh = await client({
    action: 'login',
    name: owner.actor.name,
    code: owner.code,
  })
  const state = await fresh.state()
  expect(state.inbox?.pending).toEqual([])
  expect(state).not.toHaveProperty('feedSync')
}, 15000)

it('recovers the latest receipt beyond the audit page and starts fresh after a restore marker', async () => {
  const initial = await owner.pull(1, 0, 0)
  const log = async (action: string, count: number) =>
    access(
      owner.code,
      false,
      async (db) => {
        const add = db.prepare('INSERT INTO auth_log VALUES(?,?,?,?)')
        for (let i = 0; i < count; i++)
          add.run(new Date().toISOString(), 'Owner Sample', action, 'synthetic')
      },
      dir,
    )
  await log('logout', 50)
  const w = await owner.state()
  expect(w.audit.some((row) => row.action === 'pullFeeds')).toBe(false)
  expect(w.feedSync).toEqual(initial.feedSync)
  await log('restore', 1)
  expect(await owner.state()).not.toHaveProperty('feedSync')
  expect((await owner.pull(1, 0, 2)).feedSync?.sop.unchanged).toBe(1)
}, 15000)

it('rejects a concurrent addition despite an unchanged revision, then rejects stale counts before fetching', async () => {
  const initial = await owner.pull(1, 0, 0)
  mock.mockImplementationOnce(async (release) => {
    await owner.call('sync', { source: 'ticket' })
    return feeds(release)
  })
  await expect(owner.pull(2, 0, 2)).rejects.toThrow('STALE_VERSION')
  const latest = await owner.state()
  expect(latest.inbox?.revision).toBe(0)
  expect(latest.inbox?.pending).toHaveLength(5)
  expect(latest.inbox?.changes).toEqual([])
  expect(latest.feedSync).toEqual(initial.feedSync)
  await expect(owner.pull(2, 0, 2)).rejects.toThrow('STALE_VERSION')
  expect(mock).toHaveBeenCalledTimes(2)
  expect((await owner.pull(2, 0, 5)).feedSync?.ticket.updated).toBe(1)
}, 15000)

it('counts the complete projection beyond one hundred records with linked pairs', async () => {
  await owner.pull(1, 0, 0)
  await owner.call('link', { ...ids, revision: 0 })
  for (let page = 0; page < 6; page++) {
    const rows = Array.from({ length: 20 }, (_, i) => ({
      id: 'DEMO-T-' + (100 + page * 20 + i),
      version: 1,
      title: 'Demo synthetic',
    }))
    await owner.call('import', { batch: { source: 'ticket', rows } })
  }
  const state = await owner.state()
  expect(state.inbox?.pending).toHaveLength(120)
  expect(state.inbox?.links).toHaveLength(1)
  await expect(owner.pull(1, 1, 102)).rejects.toThrow('STALE_VERSION')
  expect((await owner.pull(1, 1, 122)).feedSync?.ticket.unchanged).toBe(1)
}, 15000)

it('retires shared evidence atomically and refuses replay of withdrawn releases', async () => {
  const author = await member()
  const viewer = await client({
    action: 'join',
    invite: (await owner.call('invite', { role: 'viewer' })).invite,
    name: 'Demo viewer',
  })
  await owner.pull(1, 0, 0)
  const linked = (await owner.call('link', { ...ids, revision: 0 })).workspace
  const nomination = (
    await owner.call('nominate', {
      linkId: linked.inbox!.links[0].linkId,
      uid: author.actor.id,
      role: 'write',
      title: 'Synthetic review note',
    })
  ).workspace.nominations[0]
  const { items } = (
    await author.call('acceptNomination', { id: nomination.id })
  ).workspace
  const ref = {
    id: items[0].id,
    version: 1,
    pilotRevision: linked.pilot.revision,
  }
  await owner.call('verify', { ...ref, revision: 1 })
  await owner.call('grant', { ...ref, revision: 2 })
  await author.call('confirm', { ...ref, revision: 3 })
  await author.call('share', { ...ref, revision: 4 })
  expect((await viewer.state()).credentials).toHaveLength(1)
  const conflict = feeds(3)
  conflict.sop.rows[0].version = 1
  mock.mockResolvedValueOnce(conflict)
  await expect(owner.pull(3, 1, 2)).rejects.toThrow('CONFLICT')
  expect((await viewer.state()).credentials).toHaveLength(1)
  const result = await owner.pull(3, 1, 2)
  expect(result.inbox?.withdrawn).toHaveLength(2)
  expect(result.inbox?.links).toEqual([])
  expect(result.inbox?.pending).toEqual([])
  expect(result.inbox?.history).toHaveLength(1)
  expect(result.items[0]).toMatchObject({
    state: 'expired',
    granted: false,
    confirmed: false,
    shared: false,
  })
  expect(result.nominations[0].state).toBe('expired')
  expect((await viewer.state()).credentials).toEqual([])
  expect((await author.state()).inbox).toBeNull()
  await expect(author.call('export', { ...ref, revision: 5 })).rejects.toThrow(
    'STALE_VERSION',
  )
  await expect(
    author.call('export', { ...ref, version: 2, revision: 6 }),
  ).rejects.toThrow('INVALID_STATE')
  await expect(owner.pull(3, 3, 0)).rejects.toThrow('STALE_VERSION')
  const replay = await owner.pull(3, 3, 2)
  expect(replay.inbox).toEqual(result.inbox)
  const older = await owner.pull(2, 3, 2)
  expect(older.inbox).toEqual(result.inbox)
  expect(older.items).toEqual(result.items)
}, 15000)

it('binds a withdrawal file to the reviewed inbox, even for a new ID with no revision change', async () => {
  const batch = feeds(3).ticket
  await owner.pull(1, 0, 0)
  await expect(owner.call('import', { batch })).rejects.toThrow('INVALID_INPUT')
  await expect(
    owner.call('import', { batch, revision: 0, rowCount: 1 }),
  ).rejects.toThrow('STALE_VERSION')
  const linked = (await owner.call('link', { ...ids, revision: 0 })).workspace
  await expect(
    owner.call('import', { batch, revision: 0, rowCount: 2 }),
  ).rejects.toThrow('STALE_VERSION')
  expect((await owner.state()).inbox).toEqual(linked.inbox)
  const applied = (
    await owner.call('import', { batch, revision: 1, rowCount: 2 })
  ).workspace
  expect(applied.inbox?.links).toEqual([])
  expect(applied.inbox?.withdrawn).toEqual([
    { source: 'ticket', id: ids.ticket, version: 3 },
  ])
})
