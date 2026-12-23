import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { initWork, snapshot, work, unpublishDeparting } from '../server/work'
import type { Actor } from '../shared/work'

const member: Actor = { id: 'a', name: 'An', role: 'member' }
const owner: Actor = { id: 'b', name: 'Bình', role: 'owner' }
const reviewer: Actor = { id: 'c', name: 'Chi', role: 'reviewer' }
const viewer: Actor = { id: 'd', name: 'Duy', role: 'viewer' }
const other: Actor = { id: 'e', name: 'Hà', role: 'member' }
const evidence = {
  title: 'Private title',
  source: 'T-01',
  role: 'test',
  evidence: 'QA-PRIVATE-04',
}
let db: DatabaseSync
beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF')
  initWork(db)
})
afterEach(() => db.close())

function create(actor = member) {
  return work(db, actor, 'create', evidence)
}
function published() {
  const ref = create()
  work(db, reviewer, 'verify', { ...ref })
  work(db, member, 'confirm', { ...ref })
  work(db, owner, 'grant', { ...ref })
  work(db, member, 'share', { ...ref })
  return { ...ref }
}

describe('workspace contribution lifecycle', () => {
  it('prevents cross-role writes, impersonation and self review', () => {
    const ref = create()
    for (const actor of [member, other, viewer]) {
      expect(() =>
        work(db, actor, 'verify', { ...ref, role: 'owner' }),
      ).toThrow('FORBIDDEN')
    }
    for (const actor of [owner, reviewer]) {
      const own = create(actor)
      expect(() => work(db, actor, 'verify', { ...own })).toThrow('SELF_REVIEW')
      expect(() => work(db, actor, 'grant', { ...own })).toThrow('SELF_REVIEW')
      expect(() => work(db, actor, 'revise', { ...ref, ...evidence })).toThrow(
        'FORBIDDEN',
      )
    }
    expect(() => create(viewer)).toThrow('FORBIDDEN')
    expect(() => work(db, viewer, 'export', { ...ref })).toThrow('FORBIDDEN')
    expect(snapshot(db, other)).toEqual({ items: [], credentials: [] })
    expect(snapshot(db, member).items).toHaveLength(1)
    expect(snapshot(db, reviewer).items).toHaveLength(3)
    expect(snapshot(db, owner).items).toHaveLength(3)
  })

  it('does not apply late votes to a new source revision', () => {
    const ref = create()
    expect(() => work(db, reviewer, 'changes', { ...ref, note: ' ' })).toThrow(
      'INVALID_INPUT',
    )
    work(db, reviewer, 'changes', { ...ref, note: 'Attach test evidence' })
    const next = work(db, member, 'revise', {
      ...ref,
      ...evidence,
      evidence: 'v2',
    })
    expect(next.version).toBe(2)
    expect(() => work(db, reviewer, 'verify', { ...ref })).toThrow(
      'STALE_VERSION',
    )
    work(db, owner, 'verify', { ...next })
    expect(() => work(db, reviewer, 'decline', { ...next })).toThrow(
      'INVALID_STATE',
    )
    const item = snapshot(db, member).items[0]
    expect(item).toMatchObject({
      state: 'verified',
      version: 2,
      evidence: 'v2',
      reviewer: 'Bình',
    })
    expect(item.history.map((e) => [e.action, e.version])).toEqual([
      ['create', 1],
      ['changes', 1],
      ['revise', 2],
      ['verify', 2],
    ])
    expect(item.history[1].note).toBe('Attach test evidence')
  })

  it('G07 permits private downloads without publishing to viewers', () => {
    const ref = { ...create() }
    const hidden = () => {
      expect(snapshot(db, viewer)).toEqual({ items: [], credentials: [] })
      expect(() => work(db, member, 'export', ref)).toThrow('INVALID_STATE')
    }
    hidden()
    work(db, owner, 'verify', ref)
    hidden()
    work(db, reviewer, 'grant', ref)
    hidden()
    expect(() => work(db, reviewer, 'confirm', ref)).toThrow('FORBIDDEN')
    expect(() => work(db, member, 'share', ref)).toThrow('INVALID_STATE')
    work(db, member, 'confirm', ref)
    const credential = { name: 'An', role: 'test', version: 1 }
    expect(work(db, member, 'export', ref).credential).toEqual(credential)
    expect(snapshot(db, viewer)).toEqual({ items: [], credentials: [] })
    work(db, member, 'share', ref)
    expect(snapshot(db, viewer)).toEqual({
      items: [],
      credentials: [credential],
    })
    expect(work(db, member, 'export', ref).credential).toEqual(credential)
    expect(() => work(db, other, 'export', ref)).toThrow('FORBIDDEN')
    expect(() => work(db, owner, 'export', ref)).toThrow('FORBIDDEN')
    work(db, member, 'unshare', ref)
    expect(work(db, member, 'export', ref).credential).toEqual(credential)
    expect(snapshot(db, viewer)).toEqual({ items: [], credentials: [] })
    work(db, reviewer, 'revoke', ref)
    hidden()
  })

  it('unpublishes only the departing account and records the admin once per active share', () => {
    const ref = published()
    const second = {
      ...work(db, member, 'create', { ...evidence, source: 'T-02' }),
    }
    const unaffected = { ...create(other) }
    for (const [author, item] of [
      [member, second],
      [other, unaffected],
    ] as const) {
      work(db, reviewer, 'verify', item)
      work(db, author, 'confirm', item)
      work(db, owner, 'grant', item)
      work(db, author, 'share', item)
    }
    for (const actor of [viewer, reviewer, member]) {
      expect(() => unpublishDeparting(db, actor, member.id)).toThrow(
        'FORBIDDEN',
      )
    }
    expect(snapshot(db, viewer).credentials).toHaveLength(3)
    const before = snapshot(db, member).items
    unpublishDeparting(db, owner, member.id)
    unpublishDeparting(db, owner, member.id)
    expect(snapshot(db, viewer).credentials).toEqual([
      { name: 'Hà', role: 'test', version: 1 },
    ])
    for (const item of snapshot(db, member).items) {
      const prior = before.find((b) => b.id === item.id)!
      expect(item).toMatchObject({
        state: 'verified',
        role: 'test',
        shared: false,
        confirmed: true,
        granted: true,
      })
      expect(item.history.slice(0, -1)).toEqual(prior.history)
      expect(item.history.at(-1)).toMatchObject({
        action: 'unshare',
        actor: owner.name,
        version: 1,
      })
    }
    expect(() =>
      work(db, { ...member, role: 'viewer' }, 'export', ref),
    ).toThrow('FORBIDDEN')
  })

  it('rolls back publication changes on audit failure and follows the caller transaction', () => {
    published()
    const before = snapshot(db, owner)
    db.exec(
      "CREATE TRIGGER fail_event BEFORE INSERT ON work_history BEGIN SELECT RAISE(ABORT,'AUDIT_FAILED'); END",
    )
    expect(() => unpublishDeparting(db, owner, member.id)).toThrow(
      'AUDIT_FAILED',
    )
    expect(snapshot(db, owner)).toEqual(before)
    db.exec('DROP TRIGGER fail_event; BEGIN IMMEDIATE')
    unpublishDeparting(db, owner, member.id)
    expect(snapshot(db, viewer).credentials).toHaveLength(0)
    db.exec('ROLLBACK')
    expect(snapshot(db, owner)).toEqual(before)
  })

  it.each(['revoke', 'withdraw', 'changes', 'revise'])(
    'removes disclosure after %s and prevents export replay',
    (action) => {
      const ref = published()
      const request = { ...ref, requestId: 'download' }
      work(db, member, 'export', request)
      const actor = action === 'revoke' || action === 'changes' ? owner : member
      work(db, actor, action, { ...ref, ...evidence, note: 'Check again' })
      expect(snapshot(db, viewer)).toEqual({ items: [], credentials: [] })
      expect(snapshot(db, owner).items[0].shared).toBe(false)
      expect(() => work(db, member, 'export', request)).toThrow()
    },
  )

  it('rejects duplicate conflicts and replays without another audit event', () => {
    const ref = create()
    expect(create()).toEqual(ref)
    expect(() =>
      work(db, member, 'create', { ...evidence, evidence: 'different' }),
    ).toThrow('CONFLICT')
    const once = { ...ref, requestId: 'same-vote' }
    expect(work(db, reviewer, 'verify', once)).toEqual(ref)
    expect(work(db, reviewer, 'verify', once)).toEqual(ref)
    expect(() =>
      work(db, reviewer, 'changes', { ...once, note: 'changed' }),
    ).toThrow('CONFLICT')
    expect(snapshot(db, owner).items[0].history).toHaveLength(2)
  })

  it('holds a retry key even when a duplicate was originally detected by source', () => {
    const original = create()
    const retry = { ...evidence, requestId: 'retry-1' }
    expect(work(db, member, 'create', retry)).toEqual(original)
    expect(() =>
      work(db, member, 'create', { ...retry, source: 'other' }),
    ).toThrow('CONFLICT')
    work(db, member, 'revise', {
      ...original,
      ...evidence,
      source: 'new-source',
    })
    expect(work(db, member, 'create', retry)).toEqual(original)
    expect(snapshot(db, member).items).toHaveLength(1)
    expect(snapshot(db, member).items[0].history).toHaveLength(2)
  })

  it('requires a fresh share decision after re-granting or re-confirming', () => {
    const ref = published()
    work(db, reviewer, 'revoke', ref)
    work(db, reviewer, 'grant', ref)
    expect(snapshot(db, viewer).credentials).toEqual([])
    work(db, member, 'share', ref)
    work(db, member, 'withdraw', ref)
    work(db, member, 'confirm', ref)
    expect(snapshot(db, viewer).credentials).toEqual([])
    expect(() => work(db, { ...member, role: 'viewer' }, 'share', ref)).toThrow(
      'FORBIDDEN',
    )
  })

  it('keeps declined evidence private and permits correction under a fresh version', () => {
    const ref = { ...create() }
    work(db, owner, 'decline', { ...ref, note: 'Needs a different role' })
    expect(() => work(db, member, 'confirm', ref)).toThrow('INVALID_STATE')
    expect(snapshot(db, viewer)).toEqual({ items: [], credentials: [] })
    const next = work(db, member, 'revise', {
      ...ref,
      ...evidence,
      role: 'write',
    })
    expect(snapshot(db, member).items[0]).toMatchObject({
      state: 'pending',
      version: 2,
      role: 'write',
      reviewer: '',
      note: '',
    })
    expect(work(db, reviewer, 'verify', { ...next })).toEqual(next)
  })

  it('rejects role text and invalid source references; isolates workspaces and joins caller rollback', () => {
    for (const payload of [
      { role: 'QA-PRIVATE-04' },
      { evidence: '' },
      { source: null },
      { title: 'a'.repeat(141) },
    ]) {
      expect(() =>
        work(db, member, 'create', { ...evidence, ...payload }),
      ).toThrow('INVALID_INPUT')
    }
    db.exec('BEGIN IMMEDIATE')
    const ref = published()
    const otherDb = new DatabaseSync(':memory:')
    try {
      initWork(otherDb)
      expect(snapshot(otherDb, owner).items).toEqual([])
      expect(() => work(otherDb, owner, 'revoke', ref)).toThrow('NOT_FOUND')
    } finally {
      otherDb.close()
    }
    db.exec('ROLLBACK')
    expect(snapshot(db, owner)).toEqual({ items: [], credentials: [] })
  })
})
