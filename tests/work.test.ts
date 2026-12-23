import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  initWork,
  snapshot,
  work,
  unpublishDeparting,
  createFromEvidence,
  invalidateEvidence,
} from '../server/work'
import { assignReviewer, clearAssignments, setAmount } from '../server/scope'
import { mutateProject } from '../server/projects'
import type { Actor } from '../shared/work'

const member: Actor = { id: 'a', name: 'An', role: 'member' }
const owner: Actor = { id: 'b', name: 'Bình', role: 'owner' }
const reviewer: Actor = { id: 'c', name: 'Chi', role: 'reviewer' }
const backup: Actor = { id: 'f', name: 'Lan', role: 'reviewer' }
const viewer: Actor = { id: 'd', name: 'Duy', role: 'viewer' }
const other: Actor = { id: 'e', name: 'Hà', role: 'member' }
const evidence = {
  title: 'Private title',
  source: 'T-01',
  role: 'test',
  evidence: 'QA-PRIVATE-04',
}
function setup(db: DatabaseSync) {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF')
  db.exec(
    'CREATE TABLE accounts(id TEXT PRIMARY KEY, role TEXT, enabled INTEGER DEFAULT 1)',
  )
  for (const actor of [member, owner, reviewer, backup, viewer, other])
    db.prepare('INSERT INTO accounts(id,role) VALUES(?,?)').run(
      actor.id,
      actor.role,
    )
  initWork(db)
}
let db: DatabaseSync
beforeEach(() => {
  db = new DatabaseSync(':memory:')
  setup(db)
})
afterEach(() => db.close())

function create(actor = member) {
  return work(db, actor, 'create', evidence)
}
function assignment(
  ref: { id: string; version: number },
  target = reviewer.id,
) {
  return {
    action: 'assignReviewer',
    id: ref.id,
    version: ref.version,
    revision: snapshot(db, owner).items.find((row) => row.id === ref.id)!
      .history.length,
    reviewer: target,
  }
}
function assign(ref: { id: string; version: number }, target = reviewer.id) {
  assignReviewer(db, owner, assignment(ref, target))
}
function published() {
  const ref = create()
  assign(ref)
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
        actor.role === 'owner' ? 'FORBIDDEN' : 'NOT_FOUND',
      )
    }
    expect(() => create(viewer)).toThrow('FORBIDDEN')
    expect(() => work(db, viewer, 'export', { ...ref })).toThrow('FORBIDDEN')
    expect(snapshot(db, other)).toEqual({ items: [], credentials: [] })
    expect(snapshot(db, member).items).toHaveLength(1)
    expect(snapshot(db, reviewer).items).toHaveLength(1)
    expect(snapshot(db, owner).items).toHaveLength(3)
  })

  it('does not apply late votes to a new source revision', () => {
    const ref = create()
    assign(ref)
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
    expect(snapshot(db, reviewer).items).toEqual([])
    expect(() => work(db, reviewer, 'verify', { ...ref })).toThrow('NOT_FOUND')
    assign(next)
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
      ['assignReviewer', 1],
      ['changes', 1],
      ['revise', 2],
      ['assignReviewer', 2],
      ['verify', 2],
    ])
    expect(item.history[2].note).toBe('Attach test evidence')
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
    assign(ref)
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
    expect(() => work(db, other, 'export', ref)).toThrow('NOT_FOUND')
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
      assign(item)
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
    assign(ref)
    expect(work(db, reviewer, 'verify', once)).toEqual(ref)
    expect(work(db, reviewer, 'verify', once)).toEqual(ref)
    expect(() =>
      work(db, reviewer, 'changes', { ...once, note: 'changed' }),
    ).toThrow('CONFLICT')
    expect(snapshot(db, owner).items[0].history).toHaveLength(3)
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
    assign(next)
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
      setup(otherDb)
      expect(snapshot(otherDb, owner).items).toEqual([])
      expect(() => work(otherDb, owner, 'revoke', ref)).toThrow('NOT_FOUND')
    } finally {
      otherDb.close()
    }
    db.exec('ROLLBACK')
    expect(snapshot(db, owner)).toEqual({ items: [], credentials: [] })
  })
})

describe('item reviewer scope', () => {
  it('denies legacy items by default and limits replacement reviewers to the assigned item', () => {
    const ref = create()
    const own = create(reviewer)
    const another = create(other)
    work(db, owner, 'verify', { ...another })
    expect(snapshot(db, reviewer).items.map((i) => i.id)).toEqual([own.id])
    expect(() => work(db, reviewer, 'verify', { ...ref })).toThrow('NOT_FOUND')
    assign(ref)
    const once = { ...ref, requestId: 'decision' }
    work(db, reviewer, 'verify', once)
    work(db, reviewer, 'grant', { ...ref })
    work(db, reviewer, 'revoke', { ...ref })
    expect(
      snapshot(db, reviewer).items.find((i) => i.id === ref.id)
        ?.assignedReviewer,
    ).toBe(reviewer.id)
    assign(ref, backup.id)
    expect(snapshot(db, reviewer).items.map((i) => i.id)).toEqual([own.id])
    expect(() => work(db, reviewer, 'verify', once)).toThrow('NOT_FOUND')
    expect(() => work(db, reviewer, 'grant', { ...ref })).toThrow('NOT_FOUND')
    expect(snapshot(db, backup).items.map((i) => i.id)).toEqual([ref.id])
    work(db, backup, 'grant', { ...ref })
    assign(ref, '')
    expect(snapshot(db, backup).items).toEqual([])
    expect(snapshot(db, member).items[0].assignedReviewer).toBeUndefined()
    expect(snapshot(db, member).items[0].state).toBe('verified')
    work(db, owner, 'revoke', { ...ref })
  })
  it('guards owner authority, distinct enabled reviewer, content version and history revision', () => {
    const ref = create()
    const request = assignment(ref)
    for (const actor of [
      reviewer,
      member,
      viewer,
      { ...reviewer, role: 'owner' as const },
    ]) {
      expect(() => assignReviewer(db, actor, request)).toThrow('FORBIDDEN')
      expect(() => clearAssignments(db, actor, reviewer.id)).toThrow(
        'FORBIDDEN',
      )
    }
    for (const target of [other.id, viewer.id, owner.id, 'unknown']) {
      expect(() => assign(ref, target)).toThrow('FORBIDDEN')
    }
    const own = create(reviewer)
    expect(() => assign(own)).toThrow('SELF_REVIEW')
    db.prepare('UPDATE accounts SET enabled=0 WHERE id=?').run(backup.id)
    expect(() => assign(ref, backup.id)).toThrow('FORBIDDEN')
    expect(() => assignReviewer(db, owner, { ...request, version: 2 })).toThrow(
      'STALE_VERSION',
    )
    assign(ref)
    expect(() =>
      assignReviewer(db, owner, { ...request, reviewer: '' }),
    ).toThrow('STALE_VERSION')
    const current = assignment(ref, '')
    work(db, reviewer, 'verify', { ...ref })
    expect(() => assignReviewer(db, owner, current)).toThrow('STALE_VERSION')
    expect(
      snapshot(db, owner).items.find((i) => i.id === ref.id)?.assignedReviewer,
    ).toBe(reviewer.id)
  })
  it.each(['demote', 'remove'])(
    'permanently clears assignments on %s even after role restoration',
    (mode) => {
      const ref = create()
      const second = create(other)
      const retained = create(owner)
      assign(ref)
      assign(second)
      assign(retained, backup.id)
      const retry = { ...ref, requestId: 'assigned' }
      work(db, reviewer, 'verify', retry)
      db.prepare(
        mode === 'demote'
          ? "UPDATE accounts SET role='member' WHERE id=?"
          : 'UPDATE accounts SET enabled=0 WHERE id=?',
      ).run(reviewer.id)
      expect(snapshot(db, reviewer).items).toEqual([])
      expect(() => work(db, reviewer, 'verify', retry)).toThrow()
      clearAssignments(db, owner, reviewer.id)
      clearAssignments(db, owner, reviewer.id)
      db.prepare(
        "UPDATE accounts SET role='reviewer',enabled=1 WHERE id=?",
      ).run(reviewer.id)
      expect(snapshot(db, reviewer).items).toEqual([])
      expect(() => work(db, reviewer, 'verify', retry)).toThrow('NOT_FOUND')
      expect(snapshot(db, backup).items[0].id).toBe(retained.id)
      for (const item of snapshot(db, owner).items.filter(
        (i) => i.id !== retained.id,
      )) {
        expect(item.assignedReviewer).toBeUndefined()
        expect(
          item.history.filter((e) => e.action === 'assignReviewer'),
        ).toHaveLength(2)
      }
    },
  )
  it('clears assignment when evidence expires and rolls back failed history inserts', () => {
    const id = createFromEvidence(db, member, {
      nominationId: 'n',
      role: 'write',
      title: 'Example',
    })
    const ref = { id, version: 1 }
    assign(ref)
    db.exec(
      "CREATE TRIGGER fail_assignment BEFORE INSERT ON work_history BEGIN SELECT RAISE(ABORT,'AUDIT_FAILED'); END",
    )
    expect(() => clearAssignments(db, owner, reviewer.id)).toThrow(
      'AUDIT_FAILED',
    )
    expect(() => assign(ref, backup.id)).toThrow('AUDIT_FAILED')
    expect(snapshot(db, reviewer).items[0].id).toBe(id)
    db.exec('DROP TRIGGER fail_assignment')
    invalidateEvidence(db, owner, id)
    expect(snapshot(db, reviewer).items).toEqual([])
    expect(snapshot(db, member).items[0].assignedReviewer).toBeUndefined()
    expect(() => assign(ref)).toThrow('STALE_VERSION')
    expect(() => assign({ ...ref, version: 2 })).toThrow('INVALID_STATE')
  })
})
describe('J05 independent appeals', () => {
  const record = () => snapshot(db, member).items[0]
  const request = () => ({
    id: record().id,
    version: record().version,
    revision: record().history.length,
    reason: 'role',
  })
  it.each(['changes', 'decline'])(
    'reopens a %s once per version and ignores spoofed identity fields',
    (action) => {
      const ref = create()
      expect(() => work(db, member, 'appeal', request())).toThrow(
        'INVALID_STATE',
      )
      assign(ref)
      work(db, reviewer, action, { ...ref, note: 'Original decision' })
      const appeal = {
        ...request(),
        priorReviewerId: backup.id,
        reviewer: backup.name,
        requestId: 'appeal-1',
      }
      for (const actor of [owner, viewer, reviewer])
        expect(() => work(db, actor, 'appeal', appeal)).toThrow('FORBIDDEN')
      expect(() => work(db, other, 'appeal', appeal)).toThrow('NOT_FOUND')
      for (const stale of [
        { revision: 1 },
        { version: 2 },
        { revision: undefined },
      ])
        expect(() =>
          work(db, member, 'appeal', { ...appeal, ...stale }),
        ).toThrow('STALE_VERSION')
      for (const reason of [undefined, 'extra', null, 123])
        expect(() => work(db, member, 'appeal', { ...appeal, reason })).toThrow(
          'INVALID_INPUT',
        )
      expect(work(db, member, 'appeal', appeal)).toEqual(ref)
      const pending = record()
      expect(pending).toMatchObject({
        state: 'pending',
        version: 1,
        note: '',
        reviewer: '',
        confirmed: false,
        granted: false,
        shared: false,
        appeal: { reason: 'role', priorReviewerId: reviewer.id },
      })
      expect(pending.assignedReviewer).toBeUndefined()
      expect(pending.history.at(-2)).toMatchObject({
        action,
        note: 'Original decision',
      })
      expect(pending.history.at(-1)).toMatchObject({
        action: 'appeal',
        note: 'role',
        actor: member.name,
        version: 1,
      })
      expect(work(db, member, 'appeal', appeal)).toEqual(ref)
      expect(() =>
        work(db, member, 'appeal', { ...appeal, reason: 'procedure' }),
      ).toThrow('CONFLICT')
      expect(() => work(db, member, 'appeal', request())).toThrow(
        'INVALID_STATE',
      )
      expect(() => assign(ref)).toThrow('FORBIDDEN')
      expect(() => work(db, reviewer, 'verify', { ...ref })).toThrow(
        'NOT_FOUND',
      )
      expect(record()).toEqual(pending)
      assign(ref, backup.id)
      work(db, { ...backup, name: reviewer.name }, 'decline', { ...ref })
      const resolved = record()
      expect(resolved.appeal).toBeUndefined()
      expect(() => work(db, member, 'appeal', request())).toThrow(
        'INVALID_STATE',
      )
      expect(work(db, member, 'appeal', appeal)).toEqual(ref)
      expect(record()).toEqual(resolved)
      const next = work(db, member, 'revise', {
        ...ref,
        ...evidence,
        evidence: 'New evidence',
      })
      expect(() => work(db, member, 'appeal', appeal)).toThrow('STALE_VERSION')
      work(db, owner, 'decline', { ...next })
      work(db, member, 'appeal', { ...request(), reason: 'evidence' })
      expect(record().appeal).toEqual({
        priorReviewerId: owner.id,
        reason: 'evidence',
      })
      work(db, member, 'revise', { ...next, ...evidence })
      expect(record().appeal).toBeUndefined()
    },
  )
  it('blocks the prior owner even on cached decisions and preserves an independent verification', () => {
    const ref = published()
    const correction = {
      ...ref,
      note: 'Incomplete',
      requestId: 'owner-correction',
    }
    work(db, owner, 'changes', correction)
    work(db, member, 'appeal', { ...request(), reason: 'procedure' })
    expect(record().appeal).toEqual({
      priorReviewerId: owner.id,
      reason: 'procedure',
    })
    expect(() => work(db, owner, 'changes', correction)).toThrow('FORBIDDEN')
    for (const action of ['verify', 'changes', 'decline'])
      expect(() => work(db, owner, action, { ...ref, note: 'Again' })).toThrow(
        'FORBIDDEN',
      )
    expect(() => assign(ref, owner.id)).toThrow('FORBIDDEN')
    assign(ref)
    work(db, reviewer, 'verify', ref)
    expect(record()).toMatchObject({
      state: 'verified',
      reviewer: reviewer.name,
      granted: false,
      confirmed: false,
      shared: false,
    })
    expect(record().appeal).toBeUndefined()
    expect(snapshot(db, viewer).credentials).toEqual([])
    expect(record().appealExcluded).toBe(owner.id)
    expect(() => work(db, owner, 'changes', correction)).toThrow('FORBIDDEN')
    expect(() => work(db, owner, 'changes', { ...ref, note: 'Again' })).toThrow(
      'FORBIDDEN',
    )
    work(db, reviewer, 'grant', ref)
    work(db, owner, 'revoke', ref)
    expect(record().granted).toBe(false)
    const next = work(db, member, 'revise', {
      ...ref,
      ...evidence,
      evidence: 'Version two',
    })
    expect(record().appealExcluded).toBeUndefined()
    work(db, owner, 'changes', { ...next, note: 'New review' })
    expect(record().state).toBe('changes')
  })
  it('preserves controlled amounts and excludes the original decision maker after reassignment', () => {
    const projectId = mutateProject(db, owner, {
      action: 'createProject',
      name: 'Example',
      controlled: true,
    })
    for (const [index, user] of [member, reviewer, backup].entries())
      mutateProject(db, owner, {
        action: 'setProjectMember',
        uid: user.id,
        enabled: true,
        revision: index + 1,
        projectId,
      })
    for (const [index, user] of [reviewer, backup].entries())
      mutateProject(db, owner, {
        action: 'setAuthority',
        uid: user.id,
        role: 'test',
        limit: 100,
        expires: Date.now() + 60000,
        revision: index + 4,
        projectId,
      })
    const ref = work(db, member, 'create', { ...evidence, projectId })
    setAmount(db, owner, { ...request(), amount: 100 })
    assign(ref)
    work(db, reviewer, 'decline', { ...ref })
    assign(ref, backup.id)
    work(db, member, 'appeal', request())
    expect(() => setAmount(db, owner, { ...request(), amount: 1 })).toThrow(
      'INVALID_STATE',
    )
    expect(() => assign(ref)).toThrow('FORBIDDEN')
    expect(record().amount).toBe(100)
    assign(ref, backup.id)
    work(db, backup, 'verify', { ...ref })
    expect(record().appeal).toBeUndefined()
  })
  it('fails closed when evidence has no eligible nomination', () => {
    const id = createFromEvidence(db, member, {
      nominationId: 'n',
      role: 'test',
      title: 'Synthetic',
    })
    work(db, owner, 'decline', { id, version: 1 })
    const declined = record()
    expect(() => work(db, member, 'appeal', request())).toThrow('APPEAL_SOURCE')
    expect(record()).toEqual(declined)
  })
})
