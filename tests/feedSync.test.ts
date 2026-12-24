import { memberGuard } from './memberGuard'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { copyFile, mkdtemp, rm } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { vi, it, expect, afterEach, beforeEach } from 'vitest'
import { execute } from '../server/service'
import { access } from '../server/storage'
import { fetchFeeds } from '../server/feeds'
import { resetForRestore } from '../server/restore'
import type { FeedRow, Sample } from '../shared/import'

vi.mock('../server/feeds.js', () => ({ fetchFeeds: vi.fn() }))

const ids = { ticket: 'DEMO-T-091', sop: 'DEMO-S-092' }
function receipt(version: number, outcome: FeedRow['outcome'], storedVersion = version): FeedRow[] {
  return (['ticket', 'sop'] as const).map((source) => ({
    source, id: ids[source], version, outcome, storedVersion,
    withdrawn: version === 3, storedWithdrawn: storedVersion === 3,
  }))
}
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
  const result = await execute({ password, ...input }, '', dir)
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
  const pull = async (
    release: 1 | 2 | 3 | 4,
    revision: number,
    rowCount: number,
  ) => (await call('pullFeeds', { release, revision, rowCount })).workspace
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
  mock
    .mockReset()
    .mockImplementation(async (release) =>
      release === 4 ? paged() : feeds(release),
    )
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
    { release: 5 },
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
    rows: receipt(1, 'added'),
    ticket: { added: 1, updated: 0, unchanged: 0, older: 0 },
    sop: { added: 1, updated: 0, unchanged: 0, older: 0 },
  })
  expect(JSON.stringify(result.audit)).not.toContain(ids.ticket)
  expect(JSON.stringify(result.audit)).not.toContain(ids.sop)
  const log = result.audit.find((event) => event.action === 'pullFeeds')!
  expect(JSON.parse(log.target)).toEqual({
    release: 1,
    ticket: result.feedSync!.ticket,
    sop: result.feedSync!.sop,
  })
  expect(JSON.stringify(result.audit)).not.toContain('Demo sop')
  const limited = await person.state()
  expect(limited).not.toHaveProperty('feedSync')
  expect(limited).not.toHaveProperty('feedComparison')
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
  expect(same.feedSync?.rows).toEqual(receipt(1, 'unchanged'))
  expect(same.items[0].state).toBe('pending')
  const newer = await owner.pull(2, 1, 2)
  expect(newer.feedSync?.rows).toEqual(receipt(2, 'updated'))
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
  expect(replay.feedSync?.rows).toEqual(receipt(2, 'unchanged'))
  expect(replay.feedSync).toMatchObject({
    ticket: { unchanged: 1 },
    sop: { unchanged: 1 },
  })
  const older = await owner.pull(1, 3, 2)
  expect(older.feedSync?.rows).toEqual(receipt(1, 'older', 2))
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
    return release === 4 ? paged() : feeds(release)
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
    return release === 4 ? paged() : feeds(release)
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
    return release === 4 ? paged() : feeds(release)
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
  expect(result.feedSync?.rows).toEqual(receipt(3, 'updated'))
  expect(await viewer.state()).not.toHaveProperty('feedSync')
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
  expect(replay.feedSync?.rows).toEqual(receipt(3, 'unchanged'))
  expect(replay.inbox).toEqual(result.inbox)
  const older = await owner.pull(2, 3, 2)
  expect(older.feedSync?.rows).toEqual(receipt(2, 'older', 3))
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
  expect(linked.feedComparison).toStrictEqual({
    [ids.ticket]: { version: 1, withdrawn: false },
    [ids.sop]: { version: 1, withdrawn: false },
  })
  expect((await owner.state()).inbox).toEqual(linked.inbox)
  const applied = (
    await owner.call('import', { batch, revision: 1, rowCount: 2 })
  ).workspace
  expect(applied.inbox?.links).toEqual([])
  expect(applied.feedSync).toEqual(linked.feedSync)
  expect(applied.feedComparison).toStrictEqual({
    [ids.ticket]: { version: 3, withdrawn: true },
    [ids.sop]: { version: 1, withdrawn: false },
  })
  expect(applied.inbox?.withdrawn).toEqual([
    { source: 'ticket', id: ids.ticket, version: 3 },
  ])
})

async function rejectedPair() {
  const author = await member()
  await owner.pull(1, 0, 0)
  const linkId = (await owner.call('link', { ...ids, revision: 0 })).workspace
    .inbox!.links[0].linkId
  const offer = {
    linkId,
    uid: author.actor.id,
    role: 'write',
    title: 'Synthetic review note',
  }
  const id = (await owner.call('nominate', offer)).workspace.nominations[0].id
  const record = (await author.call('acceptNomination', { id })).workspace
    .items[0]
  const decision = {
    id: record.id,
    version: 1,
    revision: 1,
    requestId: randomUUID(),
  }
  await owner.call('decline', decision)
  const appeal = {
    id: record.id,
    version: 1,
    revision: 2,
    reason: 'role',
    requestId: randomUUID(),
  }
  return { author, offer, decision, appeal }
}
it('reopens only the original linked nomination and expires the appeal when the source is withdrawn', async () => {
  const { author, decision, appeal } = await rejectedPair()
  await expect(
    author.call('appeal', { ...appeal, revision: 1 }),
  ).rejects.toThrow('STALE_VERSION')
  expect((await author.state()).items[0].appealSourceCurrent).toBe(true)
  const reopened = (await author.call('appeal', appeal)).workspace
  expect(reopened.items[0].appeal?.priorReviewerId).toBeUndefined()
  expect(reopened.nominations[0].state).toBe('accepted')
  expect(reopened.items[0]).toMatchObject({
    state: 'pending',
    version: 1,
    appeal: { reason: 'role' },
  })
  expect(JSON.stringify(reopened)).not.toContain(ids.ticket)
  const replay = await author.call('appeal', appeal)
  expect(replay.workspace.items).toEqual(reopened.items)
  await expect(
    owner.call('verify', { id: decision.id, version: 1, revision: 3 }),
  ).rejects.toThrow('FORBIDDEN')
  const retired = await owner.pull(3, 1, 2)
  expect(retired.nominations[0].state).toBe('expired')
  expect(retired.items[0].state).toBe('expired')
  expect(retired.items[0].appeal).toBeUndefined()
}, 15000)

it('preserves the appeal result after the owner retries the original declined decision', async () => {
  const { author, decision, appeal } = await rejectedPair()
  const reviewer = await client({
    action: 'join',
    invite: (await owner.call('invite', { role: 'reviewer' })).invite,
    name: 'Second reviewer',
  })
  await author.call('appeal', appeal)
  const ref = { id: decision.id, version: 1 }
  await owner.call('assignReviewer', {
    ...ref,
    reviewer: reviewer.actor.id,
    revision: 3,
  })
  await reviewer.call('verify', { ...ref, revision: 4 })
  const prior = (await owner.state()).items
  expect(prior[0].state).toBe('verified')
  await owner.call('decline', decision)
  const after = await owner.state()
  expect(after.nominations[0].state).toBe('accepted')
  expect(after.items).toEqual(prior)
  expect((await owner.pull(3, 1, 2)).items[0].state).toBe('expired')
}, 15000)

it.each(['withdrawn', 'replaced', 'relinked'])(
  'rejects a linked appeal when the original evidence is %s',
  async (mode) => {
    const { author, offer, appeal } = await rejectedPair()
    if (mode === 'withdrawn') await owner.pull(3, 1, 2)
    else if (mode === 'replaced') await owner.call('nominate', offer)
    else {
      await owner.call('unlink', {
        ...ids,
        linkId: offer.linkId,
        revision: 1,
        reason: 'other',
      })
      await owner.call('link', { ...ids, revision: 2 })
    }
    const before = await author.state()
    expect(before.items[0].appealSourceCurrent).toBe(false)
    await expect(author.call('appeal', appeal)).rejects.toThrow('APPEAL_SOURCE')
    expect(await author.state()).toEqual(before)
  },
  15000,
)

it.each(['remove', 'setRole'])(
  'removes review access for unscoped appeals after author %s',
  async (action) => {
    const { author, appeal } = await rejectedPair()
    await author.call('appeal', appeal)
    const peer = await client({
      action: 'join',
      invite: (await owner.call('invite', { role: 'reviewer' })).invite,
      name: 'Demo peer',
    })
    const ref = { id: appeal.id, version: 1 }
    await owner.call('assignReviewer', {
      ...ref,
      revision: 3,
      reviewer: peer.actor.id,
    })
    expect((await peer.state()).items).toHaveLength(1)
    await owner.call(action, {
      ...memberGuard(await owner.state(), author.actor.id),
      ...(action === 'setRole' ? { role: 'viewer' } : {}),
    })
    const report = (await owner.call('reviewReport')).workspace
    expect(report.reviewReport?.waiting[0].id).toBe(ref.id)
    expect(report.items[0].assignedReviewer).toBeUndefined()
    expect((await peer.state()).items).toEqual([])
    await expect(
      owner.call('assignReviewer', {
        ...ref,
        revision: 5,
        reviewer: peer.actor.id,
      }),
    ).rejects.toThrow('FORBIDDEN')
    await expect(peer.call('verify', { ...ref, revision: 5 })).rejects.toThrow(
      'NOT_FOUND',
    )
  },
  15000,
)

function paged() {
  const pages = (source: Sample['source']) =>
    [1, 2].map(
      (n) =>
        JSON.parse(
          readFileSync(
            'samples/feeds/v4/' + source + '-' + n + '.json',
            'utf8',
          ),
        ) as Sample,
    )
  return { ticket: pages('ticket'), sop: pages('sop') }
}

it('rejects mixed, short or overlapping pages and keeps manual uploads bounded', async () => {
  const initial = await owner.state()
  const pair = paged()
  const short = paged()
  short.ticket[1].rows.pop()
  const overlap = paged()
  overlap.sop[1].rows[11] = { ...overlap.sop[0].rows[0], version: 4 }
  for (const bad of [
    short,
    overlap,
    feeds(1),
    { ...pair, ticket: pair.ticket.slice(0, 1) },
    { ...pair, sop: pair.ticket },
  ]) {
    mock.mockResolvedValueOnce(bad)
    await expect(owner.pull(4, 0, 0)).rejects.toThrow('INVALID_INPUT')
  }
  mock.mockResolvedValueOnce(pair)
  await expect(owner.pull(3, 0, 0)).rejects.toThrow('INVALID_INPUT')
  await expect(
    owner.call('import', {
      batch: { source: 'ticket', rows: pair.ticket.flatMap((p) => p.rows) },
    }),
  ).rejects.toThrow('INVALID_INPUT')
  const after = await owner.state()
  expect(after.inbox).toEqual(initial.inbox)
  expect(after.audit).toEqual(initial.audit)
}, 15000)

it('rejects the 201st imported id on the final page without retaining the preceding 47', async () => {
  for (let i = 0; i < 153; i += 20) {
    const rows = Array.from({ length: Math.min(20, 153 - i) }, (_, j) => ({
      id: 'DEMO-T-' + (300 + i + j),
      version: 1,
      title: 'Demo capacity',
    }))
    await owner.call('import', { batch: { source: 'ticket', rows } })
  }
  const before = await owner.state()
  await expect(owner.pull(4, 0, 153)).rejects.toThrow('CAPACITY')
  const after = await owner.state()
  expect(after.inbox).toEqual(before.inbox)
  expect(after.audit).toEqual(before.audit)
  expect(after.feedSync).toBeUndefined()
}, 15000)

it('restores an earlier link on final-page conflict, then expires exactly once on a successful retry', async () => {
  const author = await member()
  const ticket = 'DEMO-T-801',
    sop = 'DEMO-S-824'
  for (const [source, id] of [
    ['ticket', ticket],
    ['sop', sop],
  ])
    await owner.call('import', {
      batch: { source, rows: [{ id, title: 'Demo previous', version: 1 }] },
    })
  const link = (await owner.call('link', { ticket, sop, revision: 0 }))
    .workspace.inbox!.links[0]
  const offered = await owner.call('nominate', {
    linkId: link.linkId,
    uid: author.actor.id,
    role: 'test',
    title: 'Demo audit',
  })
  await author.call('acceptNomination', {
    id: offered.workspace.nominations[0].id,
  })
  const initial = await owner.state()
  await expect(owner.pull(4, 1, 2)).rejects.toThrow('CONFLICT')
  const after = await owner.state()
  expect(after.inbox).toEqual(initial.inbox)
  expect(after.items).toEqual(initial.items)
  expect(after.nominations).toEqual(initial.nominations)
  expect(after.audit).toEqual(initial.audit)
  const newer = paged()
  newer.sop[1].rows[11].version = 2
  mock.mockResolvedValueOnce(newer)
  const saved = await owner.pull(4, 1, 2)
  const expected = [...newer.ticket, ...newer.sop].flatMap(({ source, rows }) =>
    rows.map(({ id, version, withdrawn }) => ({
      source, id, version, withdrawn: !!withdrawn, storedVersion: version,
      storedWithdrawn: !!withdrawn, outcome: id === ticket || id === sop ? 'updated' : 'added',
    })),
  )
  expect(saved.feedSync?.rows).toEqual(expected)
  expect(JSON.stringify(saved.audit.find((e) => e.action === 'pullFeeds'))).not.toMatch(/DEMO-[ST]-|Demo previous/)
  expect(saved.inbox?.revision).toBe(3)
  expect(saved.inbox?.pending).toHaveLength(46)
  expect(saved.inbox?.withdrawn).toHaveLength(2)
  expect(saved.inbox?.links).toEqual([])
  expect(saved.feedSync).toMatchObject({
    release: 4,
    ticket: { added: 23, updated: 1 },
    sop: { added: 23, updated: 1 },
  })
  expect(saved.audit.filter((e) => e.action === 'pullFeeds')).toHaveLength(1)
  expect(saved.nominations[0].state).toBe('expired')
  const replay = await owner.pull(4, 3, 48)
  expect(replay.feedSync?.rows).toEqual(expected.map((row) =>
    row.id === sop ? { ...row, outcome: 'older', version: 1 } : { ...row, outcome: 'unchanged' },
  ))
  expect(replay.feedSync).toMatchObject({
    ticket: { unchanged: 24 },
    sop: { unchanged: 23, older: 1 },
  })
  expect(
    replay.items[0].history.filter((e) => e.action === 'expireEvidence'),
  ).toHaveLength(1)
  expect(replay.inbox).toEqual(saved.inbox)
}, 15000)

it('retains both withdrawals when a new workspace pulls release 4 before release 1', async () => {
  const first = await owner.pull(4, 0, 0)
  expect(first.inbox?.withdrawn).toHaveLength(2)
  expect(Object.keys(first.feedComparison!)).toHaveLength(48)
  const original = (source: string) =>
    JSON.parse(readFileSync('samples/feeds/v1/' + source + '.json', 'utf8')) as Sample
  mock.mockResolvedValueOnce({ ticket: original('ticket'), sop: original('sop') })
  const old = await owner.pull(1, 0, 48)
  expect(old.inbox).toEqual(first.inbox)
  expect(old.feedComparison).toStrictEqual({
    'DEMO-T-801': { version: 3, withdrawn: true },
    'DEMO-T-802': { version: 1, withdrawn: false },
    'DEMO-T-803': { version: 1, withdrawn: false },
    'DEMO-S-801': { version: 1, withdrawn: false },
    'DEMO-S-802': { version: 3, withdrawn: true },
    'DEMO-S-803': { version: 1, withdrawn: false },
  })
  expect(old.feedSync).toMatchObject({
    ticket: { older: 1, unchanged: 2 },
    sop: { older: 1, unchanged: 2 },
  })
}, 15000)

it('reopens a verified dependent exactly once when a feed update expires its evidence prerequisite', async () => {
  const person = await member()
  await owner.pull(1, 0, 0)
  const link = (await owner.call('link', { ...ids, revision: 0 })).workspace
    .inbox!.links[0]
  const offered = await owner.call('nominate', {
    linkId: link.linkId,
    uid: person.actor.id,
    role: 'write',
    title: 'Synthetic source',
  })
  const accepted = await person.call('acceptNomination', {
    id: offered.workspace.nominations[0].id,
  })
  const source = accepted.workspace.items[0].id
  await owner.call('verify', { id: source, version: 1, revision: 1 })
  const created = await person.call('create', {
    title: 'Dependent',
    source: 'Manual',
    role: 'test',
    evidence: 'Synthetic',
    requestId: randomUUID(),
  })
  const id = created.workspace.items.find((item) => item.id !== source)!.id
  const target = { id, version: 1 }
  await owner.call('setDependency', {
    ...target,
    revision: 1,
    requires: source,
    enabled: true,
  })
  await owner.call('verify', { ...target, revision: 2 })
  await owner.call('grant', { ...target, revision: 3 })
  await person.call('confirm', { ...target, revision: 4 })
  await person.call('share', { ...target, revision: 5 })
  const next = await owner.pull(2, 1, 2)
  expect(next.items.find((item) => item.id === source)?.state).toBe('expired')
  const dependent = next.items.find((item) => item.id === id)!
  expect(dependent).toMatchObject({
    version: 2,
    state: 'pending',
    reviewer: '',
    granted: false,
    confirmed: false,
    shared: false,
  })
  expect(dependent.history).toHaveLength(7)
  expect(dependent.history.at(-1)).toMatchObject({
    action: 'dependencyReopen',
    actor: 'System',
    note: '',
    version: 2,
  })
  expect(next.dependencies).toContainEqual({
    id,
    blocked: true,
    requires: [source],
  })
  await expect(
    owner.call('verify', { id, version: 2, revision: 7 }),
  ).rejects.toThrow('DEPENDENCY_BLOCKED')
  expect((await owner.pull(2, 3, 2)).items).toEqual(next.items)
}, 15000)

it('preserves the original pull receipt through manual edits and limits rows to the owner', async () => {
  const initial = await owner.pull(3, 0, 0)
  expect(initial.feedSync?.rows).toEqual(receipt(3, 'added'))
  const manual = await owner.call('import', {
    batch: { source: 'ticket', rows: [{ id: ids.ticket, version: 4, title: 'Demo returned' }] },
  })
  expect(manual.workspace.feedSync).toEqual(initial.feedSync)
  expect(manual.workspace.feedComparison).toStrictEqual({
    [ids.ticket]: { version: 4, withdrawn: false },
    [ids.sop]: { version: 3, withdrawn: true },
  })
  const current = await owner.pull(3, 1, 2)
  expect(current.feedComparison).toStrictEqual(manual.workspace.feedComparison)
  const [ticket, sop] = receipt(3, 'unchanged')
  expect(current.feedSync?.rows).toEqual([
    { ...ticket, outcome: 'older', storedVersion: 4, storedWithdrawn: false },
    sop,
  ])
  const reviewer = await client({
    action: 'join',
    invite: (await owner.call('invite', { role: 'reviewer' })).invite,
    name: 'Demo reviewer',
  })
  const limited = await reviewer.call('profile')
  expect(limited.workspace).not.toHaveProperty('feedSync')
  expect(limited.workspace).not.toHaveProperty('feedComparison')
  for (const value of [ids.ticket, ids.sop, 'Demo returned'])
    expect(JSON.stringify(limited)).not.toContain(value)
  expect((await owner.state()).feedSync).toEqual(current.feedSync)
  expect(mock).toHaveBeenCalledTimes(2)
}, 15000)

it('compares each receipt ID with the same source, failing closed on missing or regressed versions', async () => {
  expect(await owner.state()).not.toHaveProperty('feedComparison')
  await owner.pull(2, 0, 0)
  const older = await owner.pull(1, 0, 2)
  expect(older.feedSync?.rows).toEqual(receipt(1, 'older', 2))
  const db = new DatabaseSync(join(dir, owner.code + '.sqlite'))
  try {
    const update = db.prepare("UPDATE intake_events SET version=?,title=? WHERE source='ticket' AND id=?")
    const check = async (ticket: { version: number; withdrawn: boolean } | null) => {
      const state = await owner.state()
      expect(state.feedSync).toEqual(older.feedSync)
      expect(state.feedComparison).toStrictEqual({
        [ids.ticket]: ticket,
        [ids.sop]: { version: 2, withdrawn: false },
      })
    }
    for (const version of [0, 1, 10000]) {
      update.run(version, 'Demo current title', ids.ticket)
      await check(null)
    }
    update.run(2, '', ids.ticket)
    await check(null)
    update.run(9999, 'Demo current title', ids.ticket)
    await check({ version: 9999, withdrawn: false })
    db.prepare("UPDATE intake_events SET source='sop' WHERE id=?").run(ids.ticket)
    await check(null)
    db.prepare('DELETE FROM intake_events WHERE id=?').run(ids.ticket)
    await check(null)
    expect(mock).toHaveBeenCalledTimes(2)
  } finally {
    db.close()
  }
}, 15000)

it('discards malformed, stale and mismatched row details while retaining the audit summary', async () => {
  const initial = await owner.pull(1, 0, 0)
  const { rows, ...summary } = initial.feedSync!
  expect(rows).toEqual(receipt(1, 'added'))
  const [ticket, sop] = rows!
  const db = new DatabaseSync(join(dir, owner.code + '.sqlite'))
  try {
    const original = db.prepare('SELECT log_id,release,rows FROM feed_receipt').get()!
    expect(JSON.parse(String(original.rows))).toEqual(rows)
    const replace = db.prepare('UPDATE feed_receipt SET rows=?')
    const invalid = [
      'malformed-json', 'null', '{}', '[]',
      JSON.stringify([ticket, ticket]),
      JSON.stringify([ticket, sop, ticket]),
      ...[
        { source: 'sop' }, { id: 'private-identifier' }, { title: 'Demo leaked title' },
        { outcome: 'updated' }, { outcome: 'other' }, { version: 0, storedVersion: 0 },
        { version: 1.5, storedVersion: 1.5 }, { version: 10000, storedVersion: 10000 },
        { storedVersion: 2 }, { storedWithdrawn: true }, { withdrawn: 0 },
      ].map((changes) => JSON.stringify([{ ...ticket, ...changes }, sop])),
    ]
    for (const value of invalid) {
      replace.run(value)
      const state = await owner.state()
      expect(state.feedSync).toEqual(summary)
      expect(state).not.toHaveProperty('feedComparison')
    }
    replace.run(original.rows)
    db.exec('UPDATE feed_receipt SET release=2')
    expect((await owner.state()).feedSync).toEqual(summary)
    db.exec('UPDATE feed_receipt SET release=1')
    // Even another successful pull with the same summary and timestamp
    // must not inherit details written for a different audit record.
    db.exec(`INSERT INTO auth_log SELECT * FROM auth_log WHERE action='pullFeeds'`)
    expect((await owner.state()).feedSync).toEqual(summary)
    db.exec('DROP TABLE feed_receipt')
    const legacy = await owner.state()
    expect(legacy.feedSync).toEqual(summary)
    expect(legacy).not.toHaveProperty('feedComparison')
  } finally {
    db.close()
  }
  const next = await owner.pull(1, 0, 2)
  expect(next.feedSync?.rows).toEqual(receipt(1, 'unchanged'))
}, 15000)

it('rolls back both source updates and the audit result if receipt persistence fails', async () => {
  const first = await owner.pull(1, 0, 0)
  const linked = (await owner.call('link', { ...ids, revision: 0 })).workspace
  const db = new DatabaseSync(join(dir, first.code + '.sqlite'))
  try {
    for (const action of ['INSERT', 'UPDATE'])
      db.exec(`CREATE TRIGGER fail_receipt_${action} BEFORE ${action} ON feed_receipt
        BEGIN SELECT RAISE(ABORT,'synthetic receipt write failure'); END`)
    await expect(owner.pull(2, 1, 2)).rejects.toThrow()
    const after = await owner.state()
    expect(after.feedSync).toEqual(first.feedSync)
    expect(after.audit).toEqual(linked.audit)
    expect(after.inbox).toEqual(linked.inbox)
    db.exec('DROP TRIGGER fail_receipt_INSERT; DROP TRIGGER fail_receipt_UPDATE')
    const saved = await owner.pull(2, 1, 2)
    expect(saved.feedSync?.rows).toEqual(receipt(2, 'updated'))
    expect(db.prepare('SELECT count(*) n FROM feed_receipt').get()!.n).toBe(1)
  } finally {
    db.close()
  }
}, 15000)

it('strips prior receipt details on restore and records a fresh receipt for the restored owner', async () => {
  const initial = await owner.pull(1, 0, 0)
  const code = randomUUID().replaceAll('-', '').slice(0, 20)
  const next = join(dir, code + '.sqlite')
  const replacement = randomUUID()
  await copyFile(join(dir, owner.code + '.sqlite'), next)
  const db = new DatabaseSync(next)
  try {
    expect(db.prepare('SELECT count(*) n FROM feed_receipt').get()!.n).toBe(1)
    await resetForRestore(db, owner.code, code, replacement)
    expect(db.prepare('SELECT * FROM feed_receipt').all()).toEqual([])
  } finally {
    db.close()
  }
  const restored = await client({ action: 'login', code, name: owner.actor.name, password: replacement })
  const state = await restored.state()
  expect(state).not.toHaveProperty('feedSync')
  expect(state).not.toHaveProperty('feedComparison')
  const pulled = await restored.pull(1, 0, 2)
  expect(pulled.feedComparison).toStrictEqual({
    [ids.ticket]: { version: 1, withdrawn: false },
    [ids.sop]: { version: 1, withdrawn: false },
  })
  expect(pulled.feedSync?.rows).toEqual(receipt(1, 'unchanged'))
  expect((await owner.state()).feedSync).toEqual(initial.feedSync)
}, 15000)
