import { DatabaseSync } from 'node:sqlite'
import { it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Actor } from '../shared/work'
import { trials, invalidateTrialClaims, trialStopped } from '../server/trials'
import { assess, invalidateVotes } from '../server/assessment'
import { cases, caseRevision } from '../server/cases'
import { predict } from '../server/scoring'

let db: DatabaseSync
let now: number
const people: Actor[] = [
  'owner',
  'first',
  'second',
  'a',
  'b',
  'c',
  'd',
  'member',
  'viewer',
].map((id) => ({
  id,
  name: id,
  role: id === 'owner' || id === 'member' || id === 'viewer' ? id : 'reviewer',
}))
const [owner, first, second, a, b, c, d, member, viewer] = people
const answer = { decision: 'changed', clause: 1 }
const vote = (user: Actor, id: string) =>
  assess(db, user, { action: 'labelCase', caseRevision, id, ...answer })
function lock(release = true, decision = answer.decision) {
  for (const { id } of cases)
    for (const user of [first, second])
      assess(db, user, {
        action: 'labelCase',
        caseRevision,
        id,
        decision,
        clause: 1,
      })
  assess(db, owner, { action: 'lockCases', caseRevision })
  if (release) run(owner, 'releaseTrials')
}
const state = (user: Actor) => trials(db, user, { action: 'trialState' })
const run = (
  user: Actor,
  action = 'startTrial',
  args: Record<string, unknown> = {},
) => {
  const { revision, sequence, releasedAt } = state(user)
  return trials(db, user, {
    action,
    trialRevision: revision,
    ...(action === 'startTrial' || action === 'takeTrial'
      ? { sequence, releasedAt }
      : {}),
    ...args,
  })
}
const submit = (
  user: Actor,
  token: string,
  args: Record<string, unknown> = answer,
) => run(user, 'submitTrial', { token, ...args })

beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.exec(
    'CREATE TABLE accounts(id TEXT PRIMARY KEY,role TEXT,enabled INTEGER DEFAULT 1) STRICT',
  )
  for (const p of people)
    db.prepare('INSERT INTO accounts(id,role) VALUES(?,?)').run(p.id, p.role)
  now = 1_800_000_000_000
  vi.spyOn(Date, 'now').mockImplementation(() => now)
})
afterEach(() => {
  db.close()
  vi.restoreAllMocks()
})

it('requires frozen labels, an enabled reviewer or owner and an up-to-date generation', () => {
  expect(() => state(owner)).toThrow('INVALID_STATE')
  lock()
  expect(state(owner)).toMatchObject({
    canStart: true,
    canTake: false,
    total: 90,
    pending: 0,
    waiting: 0,
    completed: 0,
    scores: [],
  })
  db.exec(
    "UPDATE accounts SET enabled=0 WHERE id='a'; UPDATE accounts SET role='member' WHERE id='b'",
  )
  for (const p of [a, b, member, viewer, { ...viewer, role: 'owner' as const }])
    expect(() => state(p)).toThrow('FORBIDDEN')
  expect(() => run(c, 'startTrial', { trialRevision: caseRevision })).toThrow(
    'CONFLICT',
  )
  expect(() => trials(db, c, { action: 'startTrial' })).toThrow('CONFLICT')
  expect(state(c)).not.toHaveProperty('task')
})

it('requires owner release after locking, commits once and rejects delayed pre-release requests', () => {
  expect(() => trials(db, owner, { action: 'releaseTrials' })).toThrow(
    'INVALID_STATE',
  )
  lock(false)
  const trialRevision = state(owner).revision
  const release = { action: 'releaseTrials', trialRevision }
  const stale = {
    action: 'startTrial',
    trialRevision,
    sequence: 0,
    releasedAt: null,
  }
  expect(state(owner)).toMatchObject({
    releasedAt: null,
    canRelease: true,
    legacy: false,
    canStart: false,
    canTake: false,
  })
  expect(state(a).canRelease).toBe(false)
  expect(() => trials(db, a, release)).toThrow('FORBIDDEN')
  expect(() =>
    trials(db, owner, { ...release, trialRevision: 'stale' }),
  ).toThrow('CONFLICT')
  for (const action of ['startTrial', 'takeTrial'])
    expect(() => trials(db, a, { ...stale, action })).toThrow('INVALID_STATE')
  now = 0
  db.exec('BEGIN IMMEDIATE')
  expect(trials(db, owner, release).releasedAt).toBe(0)
  db.exec('ROLLBACK')
  expect(state(owner).canRelease).toBe(true)
  expect(trials(db, owner, { ...release, releasedAt: 999 })).toMatchObject({
    releasedAt: 0,
    canRelease: false,
    legacy: false,
    canStart: true,
    total: 90,
  })
  for (const action of ['startTrial', 'takeTrial'])
    for (const releasedAt of [null, undefined, 1, '0'])
      expect(() => trials(db, a, { ...stale, action, releasedAt })).toThrow(
        'CONFLICT',
      )
  expect(run(a).task?.startedAt).toBe(0)
  now += 300
  const before = db.prepare('SELECT total_changes() AS changes').get()
  expect(trials(db, owner, release)).toMatchObject({
    releasedAt: 0,
    pending: 1,
  })
  expect(db.prepare('SELECT total_changes() AS changes').get()).toEqual(before)
  expect(() => trials(db, b, release)).toThrow('FORBIDDEN')
})

it('rejects invalid or regressing clocks and keeps the original claim intact', () => {
  lock(false)
  const trialRevision = state(owner).revision
  for (const invalid of [-1, 1.25, Number.MAX_SAFE_INTEGER + 1, NaN]) {
    now = invalid
    expect(() =>
      trials(db, owner, { action: 'releaseTrials', trialRevision }),
    ).toThrow('CONFLICT')
  }
  now = 100
  run(owner, 'releaseTrials')
  now = 99
  const start = {
    action: 'startTrial',
    trialRevision,
    releasedAt: 100,
    sequence: 0,
  }
  expect(() => trials(db, a, start)).toThrow('CONFLICT')
  now = 200
  const task = trials(db, a, start).task!
  now = 199
  expect(() =>
    trials(db, a, {
      action: 'submitTrial',
      trialRevision,
      token: task.token,
      ...answer,
    }),
  ).toThrow('CONFLICT')
  expect(() => trials(db, b, start)).toThrow('CONFLICT')
  now = 201
  expect(state(a).task).toEqual(task)
})

it('continues legacy claims without a retroactive release or new input fields', () => {
  lock()
  const task = run(a).task!
  db.exec('DROP TABLE trial_releases')
  const trialRevision = state(a).revision
  const start = { action: 'startTrial', trialRevision, sequence: 0 }
  expect(trials(db, a, start)).toMatchObject({
    task,
    legacy: true,
    canRelease: false,
    releasedAt: null,
  })
  expect(() => run(owner, 'releaseTrials')).toThrow('INVALID_STATE')
  expect(state(owner).canRelease).toBe(false)
  submit(a, task.token, { defer: true })
  expect(trials(db, b, { ...start, action: 'takeTrial' }).task?.startedAt).toBe(
    task.startedAt,
  )
  expect(trials(db, c, start).canRelease).toBe(false)
})

it('rejects delayed starts and handoff requests after closing, deferral or abandonment', () => {
  lock()
  const trialRevision = state(a).revision
  const start = {
    action: 'startTrial',
    trialRevision,
    sequence: 0,
    releasedAt: now,
  }
  expect(() =>
    trials(db, a, { action: 'startTrial', trialRevision, releasedAt: now }),
  ).toThrow('CONFLICT')
  const firstTask = trials(db, a, start).task!
  expect(trials(db, a, start).task).toEqual(firstTask)
  expect(submit(a, firstTask.token, { defer: true }).sequence).toBe(1)
  expect(() => trials(db, a, start)).toThrow('CONFLICT')
  const secondTask = run(a).task!
  submit(a, secondTask.token, { defer: true })
  const take = { ...start, action: 'takeTrial' }
  const pickup = trials(db, b, take).task!
  expect(submit(b, pickup.token).sequence).toBe(1)
  expect(state(b).canTake).toBe(true)
  expect(() => trials(db, b, take)).toThrow('CONFLICT')
  expect(state(b).task).toBeUndefined()
  expect(submit(b, pickup.token).sequence).toBe(1)
  run(c)
  invalidateTrialClaims(db, c.id)
  expect(state(c).sequence).toBe(1)
  expect(() => trials(db, c, start)).toThrow('CONFLICT')
})

it('keeps present and archived labels out of primary and handoff exposure', () => {
  vote(a, cases[0].id)
  invalidateVotes(db, a.id)
  lock()
  for (const voter of [first, second]) {
    expect(state(voter).canStart).toBe(false)
    expect(() => run(voter)).toThrow('INVALID_STATE')
  }
  const task = run(b).task!
  expect(task.id).toBe(cases[0].id)
  submit(b, task.token, { defer: true })
  for (const user of [a, b, first, second])
    expect(state(user).canTake).toBe(false)
  expect(run(a).task?.id).toBe(cases[1].id)
  expect(run(b).task?.id).toBe(cases[1].id)
})

it('resumes one server-assigned task, validates labels and handles identical retries without closing another task', () => {
  lock()
  const view = run(a, 'startTrial', {
    method: 'rules',
    id: 'override',
    startedAt: 1,
  })
  const task = view.task!
  const { id, before, after, amount } = cases[0]
  expect(task).toEqual({
    token: expect.any(String),
    id,
    before,
    after,
    amount,
    method: 'manual',
    handoff: false,
    startedAt: now,
  })
  now += 50
  for (const response of [state(a), run(a), run(a, 'takeTrial')])
    expect(response).toEqual(view)
  expect(state(b)).not.toHaveProperty('task')
  expect(() => submit(b, task.token)).toThrow('CONFLICT')
  for (const args of [
    { clause: 0 },
    { clause: 4 },
    { clause: 1.1 },
    { decision: 'bad' },
    { defer: true },
  ]) {
    expect(() => submit(a, task.token, { ...answer, ...args })).toThrow(
      'INVALID_INPUT',
    )
  }
  expect(() =>
    submit(a, task.token, { ...answer, trialRevision: 'old' }),
  ).toThrow('CONFLICT')
  db.exec('BEGIN IMMEDIATE')
  expect(submit(a, task.token)).toMatchObject({
    completed: 1,
    pending: 0,
    scores: [],
  })
  db.exec('ROLLBACK')
  expect(state(a)).toEqual(view)
  submit(a, task.token)
  const next = run(a)
  expect(next.task?.token).not.toBe(task.token)
  expect(submit(a, task.token)).toEqual(next)
  expect(() => submit(a, task.token, { ...answer, clause: 2 })).toThrow(
    'CONFLICT',
  )
  expect(() => submit(a, task.token, { defer: true })).toThrow('CONFLICT')
})

it('reclaims after role loss or 24h without resetting time, retaining exposure and rejecting stale submissions', () => {
  lock()
  const original = run(a).task!
  now += 86400000 - 1
  expect(run(b).task?.method).toBe('text')
  expect(state(a).task).toEqual(original)
  now++
  const next = run(c).task!
  expect(next).toEqual({ ...original, token: expect.any(String) })
  expect(next.token).not.toBe(original.token)
  expect(() => submit(a, original.token)).toThrow('CONFLICT')
  expect(run(a).task?.id).not.toBe(original.id)
  db.exec("UPDATE accounts SET enabled=0 WHERE id='c'")
  invalidateTrialClaims(db, c.id)
  db.exec("UPDATE accounts SET enabled=1 WHERE id='c'")
  const replacement = run(d).task!
  expect(replacement).toEqual({ ...original, token: expect.any(String) })
  expect(() => submit(c, next.token)).toThrow('CONFLICT')
  now += 10
  expect(submit(d, replacement.token, { defer: true })).toMatchObject({
    waiting: 1,
  })
  expect(state(b).canTake).toBe(false)
  expect(run(owner, 'takeTrial').task).toMatchObject({
    handoff: true,
    startedAt: original.startedAt,
  })
})

it('retains the entire queue and re-claim delay, does not accept a second deferral', () => {
  lock()
  const primary = run(a).task!
  now += 20
  submit(a, primary.token, { defer: true })
  now += 40
  const handoff = run(b, 'takeTrial').task!
  expect(handoff).toEqual({
    ...primary,
    handoff: true,
    token: expect.any(String),
  })
  expect(() => submit(b, handoff.token, { defer: true })).toThrow(
    'INVALID_STATE',
  )
  invalidateTrialClaims(db, b.id)
  expect(state(b)).toMatchObject({ waiting: 1, pending: 0, canTake: false })
  const next = run(c, 'takeTrial').task!
  now += 86400000
  expect(state(d)).toMatchObject({ waiting: 0, pending: 1, canTake: true })
  const final = run(d, 'takeTrial').task!
  expect(final.startedAt).toBe(primary.startedAt)
  expect(() => submit(c, next.token)).toThrow('CONFLICT')
  expect(submit(d, final.token)).toMatchObject({
    waiting: 0,
    pending: 0,
    completed: 1,
  })
  expect(submit(a, primary.token, { defer: true })).toMatchObject({
    waiting: 0,
    pending: 0,
    completed: 1,
  })
})

it('balances each reviewer across all arms, returns only the assigned hint and computes paired metrics after 90 closures', () => {
  lock()
  const released = now
  const delays = new Map<string, number[]>()
  now += 123
  for (const actor of [a, b, c]) {
    const counts = { manual: 0, text: 0, rules: 0 }
    for (const sample of cases) {
      const task = run(actor).task!
      expect(task.id).toBe(sample.id)
      expect(task).not.toHaveProperty('split')
      counts[task.method]++
      const group = task.method + '/' + sample.split
      const queue = delays.get(group) ?? []
      queue.push(now - released)
      delays.set(group, queue)
      if (task.method === 'manual') expect(task).not.toHaveProperty('hint')
      else expect(task.hint).toEqual(predict(task.method, sample))
      now += 100
      if (actor === a && sample === cases[0]) {
        submit(actor, task.token, { defer: true })
        now += 500
        run(d, 'takeTrial')
        invalidateTrialClaims(db, d.id)
        now += 300
        const pickup = run(owner, 'takeTrial').task!
        now += 100
        submit(owner, pickup.token)
      } else submit(actor, task.token, { ...answer, elapsedMs: 1 })
      const report = state(actor)
      if (report.completed < 90) expect(report.scores).toEqual([])
      expect(report.automation).toBeUndefined()
      expect(report.targets).toBeUndefined()
      if (report.completed === 89) expect(state(owner).targets).toBeUndefined()
    }
    expect(counts).toEqual({ manual: 10, text: 10, rules: 10 })
    expect(state(actor).canStart).toBe(false)
  }
  const report = state(owner)
  expect(report).toMatchObject({
    completed: 90,
    pending: 0,
    waiting: 0,
    canStart: false,
    canTake: false,
  })
  expect(report.scores).toHaveLength(6)
  expect(report.automation).toHaveLength(4)
  const stable = { met: true, changedOnOmission: 0, unknownOnOmission: 0 }
  const assisted = ['text', 'rules'].map((method) => ({
    method,
    total: 20,
    detection: stable,
    citation: stable,
  }))
  expect(report.targets).toEqual(
    assisted.map((row) => ({
      ...row,
      time: {
        met: expect.any(Boolean),
        changedOnOmission: expect.any(Number),
        unknownOnOmission: 0,
      },
    })),
  )
  const deferred = report.scores.find((score) => score.handoffs === 1)!
  expect(deferred.meanMs).toBe(100 + 900 / deferred.total)
  for (const score of report.scores) {
    const times = delays.get(score.method + '/' + score.split)!
    const sum = times.reduce((a, b) => a + b, 0)
    const firstGroup = times[0] === 123
    expect(score).toMatchObject({
      completed: times.length,
      detected: score.total,
      correctCitations: score.total,
      medianMs: 100,
      queueMeanMs: sum / times.length,
      totalMeanMs:
        (sum + times.length * 100 + (firstGroup ? 900 : 0)) / times.length,
      reassignments: firstGroup ? 1 : 0,
      handoffWaitMeanMs: firstGroup ? 500 : null,
    })
  }
  now += 10000
  expect(run(owner, 'releaseTrials')).toEqual(report)
  db.exec('DELETE FROM trial_releases')
  expect(state(owner)).toMatchObject({
    legacy: true,
    canRelease: false,
    completed: 90,
    automation: report.automation,
    targets: assisted.map((row) => ({
      ...row,
      time: { met: null, changedOnOmission: 0, unknownOnOmission: 20 },
    })),
  })
  for (const row of state(owner).scores)
    expect(row).toMatchObject({
      queueMeanMs: null,
      totalMeanMs: null,
      totalMedianMs: null,
      totalP90Ms: null,
    })
  expect(
    run(owner, 'stopTrials', { releasedAt: null, reason: 'duplicate' }),
  ).toMatchObject({
    completed: 90,
    scores: [],
    stopped: { reason: 'duplicate', at: now },
  })
  expect(state(a).scores).toEqual([])
  expect(state(owner).automation).toBeUndefined()
  expect(state(owner).targets).toBeUndefined()
})

it('manual stop requires owner and matching release, freezes the first reason and hides outstanding claims', () => {
  lock(false)
  const trialRevision = state(owner).revision
  const request = {
    action: 'stopTrials',
    reason: 'privacy',
    trialRevision,
    releasedAt: now,
  }
  expect(state(owner).canStop).toBe(false)
  expect(() => trials(db, owner, { ...request, releasedAt: null })).toThrow(
    'INVALID_STATE',
  )
  run(owner, 'releaseTrials')
  expect(state(owner).canStop).toBe(true)
  expect(state(a).canStop).toBe(false)
  for (const p of [member, viewer, a, { ...a, role: 'owner' as const }])
    expect(() => trials(db, p, request)).toThrow('FORBIDDEN')
  for (const stale of [
    { releasedAt: now - 1 },
    { releasedAt: undefined },
    { trialRevision: 'stale' },
  ])
    expect(() => trials(db, owner, { ...request, ...stale })).toThrow(
      'CONFLICT',
    )
  for (const reason of ['unsafe', 'user text', null])
    expect(() => trials(db, owner, { ...request, reason })).toThrow(
      'INVALID_INPUT',
    )
  const closed = run(a).task!
  submit(a, closed.token)
  const waiting = run(a).task!
  submit(a, waiting.token, { defer: true })
  const active = run(b).task!
  expect(state(owner)).toMatchObject({ pending: 1, waiting: 1, completed: 1 })
  now += 15
  const response = trials(db, owner, request)
  expect(response).toEqual({
    revision: trialRevision,
    releasedAt: request.releasedAt,
    legacy: false,
    sequence: 0,
    completed: 1,
    total: 90,
    stopped: { reason: 'privacy', at: now },
    canRelease: false,
    canStart: false,
    canTake: false,
    canStop: false,
    pending: 0,
    waiting: 0,
    scores: [],
  })
  now += 999
  const changes = db.prepare('SELECT total_changes() AS changes').get()
  expect(trials(db, owner, request)).toEqual(response)
  expect(db.prepare('SELECT total_changes() AS changes').get()).toEqual(changes)
  expect(() => trials(db, owner, { ...request, reason: 'critical' })).toThrow(
    'CONFLICT',
  )
  expect(() => trials(db, a, request)).toThrow('FORBIDDEN')
  expect(() => submit(a, closed.token)).toThrow('INVALID_STATE')
  expect(() => submit(b, active.token)).toThrow('INVALID_STATE')
  expect(() => submit(a, waiting.token, { defer: true })).toThrow(
    'INVALID_STATE',
  )
  for (const action of ['startTrial', 'takeTrial', 'releaseTrials'])
    expect(() => run(owner, action)).toThrow('INVALID_STATE')
  expect(state(b)).toEqual(response)
  db.exec('DROP TABLE trial_claims; DROP TABLE trial_releases')
  now = 0
  expect(trialStopped(db)).toBe(true)
  expect(db.prepare('SELECT revision FROM trial_stops').get()?.revision).toBe(
    caseRevision,
  )
  expect(state(owner)).toEqual({ ...response, releasedAt: null })
  expect(() => run(owner, 'releaseTrials')).toThrow('INVALID_STATE')
})

it('blocks earlier unsafe decisions on first access and persists the stop even during clock rollback', () => {
  lock()
  const original = run(a).task!
  submit(a, original.token)
  const inProgress = run(b).task!
  expect(trialStopped(db)).toBe(false)
  db.exec(
    "UPDATE trial_claims SET decision='same' WHERE state='closed'; DROP TABLE trial_releases",
  )
  db.exec('PRAGMA query_only=ON')
  expect(trialStopped(db)).toBe(true)
  db.exec('PRAGMA query_only=OFF')
  now -= 200
  const report = state(b)
  expect(report).toMatchObject({
    completed: 1,
    pending: 0,
    waiting: 0,
    scores: [],
    stopped: { reason: 'unsafe', at: now },
  })
  expect(report.task).toBeUndefined()
  expect(() => submit(b, inProgress.token)).toThrow('INVALID_STATE')
  db.exec('DELETE FROM trial_claims')
  expect(trialStopped(db)).toBe(true)
  expect(state(a).stopped).toEqual(report.stopped)
})

it.each([
  ['changed', 'same', true],
  ['changed', 'changed', false],
  ['changed', 'uncertain', false],
  ['uncertain', 'same', true],
  ['uncertain', 'changed', true],
  ['uncertain', 'uncertain', false],
  ['same', 'same', false],
  ['same', 'changed', false],
  ['same', 'uncertain', false],
] as const)(
  'reference %s and final %s stop=%s only at fresh handoff closure',
  (gold, decision, unsafe) => {
    lock(true, gold)
    const primary = run(a).task!
    const held = submit(a, primary.token, { defer: true })
    expect(held.stopped).toBeUndefined()
    const task = run(b, 'takeTrial').task!
    now += 10
    const report = submit(b, task.token, { decision, clause: 1 })
    expect(report.completed).toBe(1)
    if (unsafe) {
      expect(report.stopped).toEqual({ at: now, reason: 'unsafe' })
      expect(() => submit(b, task.token, { decision, clause: 1 })).toThrow(
        'INVALID_STATE',
      )
      expect(() =>
        run(owner, 'stopTrials', {
          releasedAt: report.releasedAt,
          reason: 'critical',
        }),
      ).toThrow('CONFLICT')
      expect(state(owner)).toEqual(report)
    } else expect(report.stopped).toBeUndefined()
  },
)

it('stops atomically at closure 90 before any scores can be returned', () => {
  lock()
  for (const actor of [a, b, c])
    for (const sample of cases) {
      const task = run(actor).task!
      if (actor === c && sample === cases.at(-1)) {
        const unsafe = { decision: 'same', clause: 1 }
        db.exec('BEGIN IMMEDIATE')
        const terminal = submit(actor, task.token, unsafe)
        expect(terminal).toMatchObject({
          scores: [],
          completed: 90,
          stopped: { at: now, reason: 'unsafe' },
        })
        expect(terminal.task).toBeUndefined()
        db.exec('ROLLBACK')
        expect(state(actor)).toMatchObject({ task, completed: 89, pending: 1 })
        expect(submit(actor, task.token, unsafe)).toEqual(terminal)
        expect(state(owner)).toEqual(terminal)
      } else submit(actor, task.token)
    }
})
