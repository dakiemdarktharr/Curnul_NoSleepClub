import { review } from '../server/review'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import {
  assess,
  assessment,
  lockedLabels,
  invalidateVotes,
} from '../server/assessment'
import { cases, caseRevision } from '../server/cases'
import type { Actor } from '../shared/work'
import type { Label } from '../shared/assessment'

const owner: Actor = { id: 'owner-id', role: 'owner', name: 'Owner private' }
const first: Actor = { id: 'first-id', role: 'reviewer', name: 'First private' }
const second: Actor = {
  id: 'second-id',
  role: 'reviewer',
  name: 'Second private',
}
const third: Actor = { id: 'third-id', role: 'reviewer', name: 'Third private' }
const agree: Label = { decision: 'changed', clause: 1 }
const different: Label = { decision: 'same', clause: 2 }
const final: Label = { decision: 'uncertain', clause: 3 }
const lock = { action: 'lockCases', caseRevision }
let db: DatabaseSync
beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF;
    CREATE TABLE accounts (id TEXT PRIMARY KEY,role TEXT,enabled INTEGER DEFAULT 1)`)
  for (const actor of [owner, first, second, third]) {
    db.prepare('INSERT INTO accounts(id,role) VALUES (?,?)').run(
      actor.id,
      actor.role,
    )
  }
})
afterEach(() => db.close())
function vote(actor: Actor, label: Label, index = 0, action = 'labelCase') {
  assess(db, actor, { action, id: cases[index].id, caseRevision, ...label })
}
function view(actor: Actor, index = 0) {
  return assessment(db, actor)!.cases.find((row) => row.id === cases[index].id)!
}

it('preserves blind votes and exposes no voter metadata, even to an owner', () => {
  expect(lockedLabels(db)).toBeNull()
  expect(assessment(db, owner)).toMatchObject({
    caseRevision,
    locked: false,
    canLock: false,
  })
  expect(view(first)).toEqual({
    ...cases[0],
    votes: 0,
    status: 'open',
    own: null,
    canLabel: true,
    canResolve: false,
  })
  vote(first, agree)
  expect(view(first)).toMatchObject({ own: agree, votes: 1, canLabel: false })
  for (const actor of [owner, second, third]) {
    expect(view(actor)).toEqual({
      ...cases[0],
      votes: 1,
      status: 'open',
      own: null,
      canLabel: true,
      canResolve: false,
    })
  }
  expect(() => vote(first, different)).toThrow('CONFLICT')
  expect(() => vote(third, different, 0, 'resolveCase')).toThrow(
    'INVALID_STATE',
  )
  vote(second, agree)
  expect(view(owner)).toEqual({
    ...cases[0],
    votes: 2,
    status: 'resolved',
    own: null,
    canLabel: false,
    canResolve: false,
  })
  expect(() => vote(third, agree)).toThrow('INVALID_STATE')
  expect(() => vote(third, agree, 0, 'resolveCase')).toThrow('INVALID_STATE')
  expect(lockedLabels(db)).toBeNull()
})

it.each([
  { ...agree, clause: 2 },
  { ...agree, decision: 'same' as const },
])(
  'requires another person when either label field differs: %o',
  (alternative) => {
    vote(owner, agree)
    vote(second, alternative)
    expect(view(owner)).toMatchObject({
      own: agree,
      status: 'disputed',
      canResolve: false,
    })
    expect(view(second)).toMatchObject({
      own: alternative,
      status: 'disputed',
      canResolve: false,
    })
    expect(view(third)).toEqual({
      ...cases[0],
      votes: 2,
      status: 'disputed',
      own: null,
      canLabel: false,
      canResolve: true,
    })
    for (const actor of [owner, second])
      expect(() => vote(actor, final, 0, 'resolveCase')).toThrow('FORBIDDEN')
    vote(third, final, 0, 'resolveCase')
    expect(view(third)).toMatchObject({
      own: final,
      status: 'resolved',
      canResolve: false,
    })
    expect(view(owner)).toEqual({
      ...cases[0],
      votes: 2,
      status: 'resolved',
      own: agree,
      canLabel: false,
      canResolve: false,
    })
    expect(view(first).own).toBeNull()
    expect(() => vote(first, final, 0, 'resolveCase')).toThrow('INVALID_STATE')
  },
)

it('locks all 30 resolved labels once and keeps the frozen resolution private', () => {
  expect(cases).toHaveLength(30)
  expect(() => assess(db, owner, lock)).toThrow('INVALID_STATE')
  for (let i = 0; i < cases.length; i++) {
    vote(first, agree, i)
    vote(second, i === 0 ? different : agree, i)
  }
  expect(() => assess(db, owner, lock)).toThrow('INVALID_STATE')
  vote(owner, final, 0, 'resolveCase')
  expect(assessment(db, owner)?.canLock).toBe(true)
  expect(assessment(db, second)?.canLock).toBe(false)
  expect(() => assess(db, second, lock)).toThrow('FORBIDDEN')
  expect(() => assess(db, owner, { ...lock, caseRevision: 'stale' })).toThrow(
    'CONFLICT',
  )
  expect(lockedLabels(db)).toBeNull()
  db.prepare('UPDATE accounts SET enabled=0 WHERE id=?').run(second.id)
  expect(assessment(db, owner)?.canLock).toBe(false)
  expect(() => assess(db, owner, lock)).toThrow('INVALID_STATE')
  db.prepare('UPDATE accounts SET enabled=1 WHERE id=?').run(second.id)
  assess(db, owner, lock)
  db.prepare('UPDATE accounts SET enabled=0 WHERE id=?').run(second.id)
  invalidateVotes(db, second.id)
  expect(assessment(db, first)).toMatchObject({ locked: true, canLock: false })
  expect(view(first).own).toEqual(agree)
  expect(view(third).own).toBeNull()
  const labels = lockedLabels(db)!
  expect(labels.size).toBe(30)
  expect(labels.get(cases[0].id)).toEqual(final)
  for (const row of cases.slice(1)) expect(labels.get(row.id)).toEqual(agree)
  labels.clear()
  expect(lockedLabels(db)?.size).toBe(30)
  expect(() => assess(db, owner, lock)).toThrow('INVALID_STATE')
  expect(() => vote(third, agree)).toThrow('INVALID_STATE')
  expect(() => vote(third, agree, 0, 'resolveCase')).toThrow('INVALID_STATE')
})

it('checks live membership, role and revision before storing decisions', () => {
  for (const role of ['member', 'viewer'] as const) {
    const actor = { id: role, name: role, role }
    db.prepare('INSERT INTO accounts(id,role) VALUES(?,?)').run(
      actor.id,
      actor.role,
    )
    expect(assessment(db, actor)).toBeNull()
    expect(() => vote(actor, agree)).toThrow('FORBIDDEN')
  }
  db.prepare('UPDATE accounts SET enabled=0 WHERE id=?').run(second.id)
  db.prepare("UPDATE accounts SET role='member' WHERE id=?").run(third.id)
  for (const actor of [
    second,
    third,
    { ...first, role: 'owner' as const },
    { ...first, id: 'missing' },
  ]) {
    expect(assessment(db, actor)).toBeNull()
    expect(() => vote(actor, agree)).toThrow('FORBIDDEN')
  }
  const input = { action: 'labelCase', id: cases[0].id, ...agree }
  expect(() => assess(db, first, input)).toThrow('CONFLICT')
  expect(() => assess(db, first, { ...input, caseRevision: 'stale' })).toThrow(
    'CONFLICT',
  )
  expect(() =>
    assess(db, first, { ...input, caseRevision, id: 'missing' }),
  ).toThrow('NOT_FOUND')
  for (const change of [
    { decision: 'unknown' },
    { clause: 0 },
    { clause: 4 },
    { clause: '2' },
    { clause: 1.5 },
    { action: 'unsupported' },
  ]) {
    expect(() =>
      assess(db, first, { ...input, caseRevision, ...change }),
    ).toThrow('INVALID_INPUT')
  }
  expect(view(first).votes).toBe(0)
})

it('joins the workspace transaction and rejects stale second-vote and resolution attempts', () => {
  vote(first, agree)
  db.exec('BEGIN IMMEDIATE')
  vote(second, different)
  vote(third, final, 0, 'resolveCase')
  db.exec('ROLLBACK')
  expect(view(second)).toMatchObject({ votes: 1, own: null, status: 'open' })
  vote(third, different)
  expect(() => vote(second, different)).toThrow('INVALID_STATE')
  vote(second, agree, 0, 'resolveCase')
  expect(() => vote(owner, final, 0, 'resolveCase')).toThrow('INVALID_STATE')
})

it('archives withdrawn judgments and dependent resolutions before lock, preserving independent votes', () => {
  vote(first, agree)
  vote(second, different)
  vote(third, final, 0, 'resolveCase')
  vote(owner, agree, 1)
  vote(first, different, 1)
  vote(second, agree, 2)
  vote(owner, agree, 2)
  db.exec('BEGIN IMMEDIATE')
  invalidateVotes(db, first.id)
  expect(view(owner)).toMatchObject({ status: 'open', votes: 1 })
  db.exec('ROLLBACK')
  expect(view(owner)).toMatchObject({ status: 'resolved', votes: 2 })
  db.prepare("UPDATE accounts SET role='member' WHERE id=?").run(first.id)
  invalidateVotes(db, first.id)
  invalidateVotes(db, first.id)
  expect(view(second)).toMatchObject({
    own: different,
    status: 'open',
    votes: 1,
  })
  expect(view(third)).toMatchObject({ own: null, canResolve: false })
  expect(view(owner, 1)).toMatchObject({ own: agree, status: 'open', votes: 1 })
  expect(view(third, 2)).toMatchObject({ status: 'resolved', votes: 2 })
  expect(
    db.prepare('SELECT COUNT(*) AS n FROM assessment_vote_archive').get()?.n,
  ).toBe(3)
  vote(owner, different)
  expect(view(owner).status).toBe('resolved')
})

it('reopens only the dispute when the resolver leaves', () => {
  vote(first, agree)
  vote(second, different)
  vote(third, final, 0, 'resolveCase')
  invalidateVotes(db, third.id)
  expect(view(owner)).toMatchObject({
    status: 'disputed',
    votes: 2,
    own: null,
    canResolve: true,
  })
  vote(owner, final, 0, 'resolveCase')
  expect(view(owner).status).toBe('resolved')
})

it('hides agreement before 60 votes and rejects a stale lock after replacement', () => {
  const get = () => review(db, owner, { action: 'assessment' })
  const revision = get().caseRevision
  vote(first, agree)
  vote(second, different)
  const masked = get().cases[0]
  expect(masked).toMatchObject({
    votes: 2,
    status: 'open',
    canLabel: false,
    canResolve: false,
  })
  expect(masked).not.toHaveProperty('split')
  const resolve = {
    action: 'resolveCase',
    id: cases[0].id,
    caseRevision: revision,
    ...final,
  }
  expect(() => review(db, owner, resolve)).toThrow('INVALID_STATE')
  for (let i = 1; i < cases.length; i++) {
    vote(first, agree, i)
    vote(second, agree, i)
  }
  expect(get().cases[0].canResolve).toBe(true)
  review(db, owner, resolve)
  expect(get().canLock).toBe(true)
  invalidateVotes(db, first.id)
  for (let i = 0; i < cases.length; i++) vote(third, agree, i)
  expect(() => review(db, owner, resolve)).toThrow('CONFLICT')
  const next = get().caseRevision
  review(db, owner, { ...resolve, caseRevision: next })
  expect(get().canLock).toBe(true)
  expect(() =>
    review(db, owner, { action: 'lockCases', caseRevision: revision }),
  ).toThrow('CONFLICT')
  const result = review(db, owner, { action: 'lockCases', caseRevision: next })
  expect(get().scores).toEqual(result.scores)
  expect(result.scores).toHaveLength(4)
})
