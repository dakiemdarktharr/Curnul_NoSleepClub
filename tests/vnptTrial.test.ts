import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { execute } from '../server/service'
import { review } from '../server/review'
import { trials } from '../server/trials'
import { cases } from '../server/cases'
import type { Actor } from '../shared/work'

const send = vi.fn<typeof fetch>()
const label = { decision: 'changed', clause: 1 }
const answer = () =>
  Response.json({ answer: label, diagnostics: 'private-provider-note' })
const now = Date.UTC(2027, 0, 1)
let dir: string

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  vi.stubGlobal(
    'fetch',
    send.mockReset().mockImplementation(async () => answer()),
  )
  vi.stubEnv('VNPT_EVALUATION_ENABLED', 'true')
  vi.stubEnv('VNPT_ENABLED', 'true')
  vi.stubEnv('VNPT_ACCESS_TOKEN', 'synthetic-token')
  vi.stubEnv(
    'VNPT_SMARTBOT_CONTRACT',
    JSON.stringify({
      url: 'https://api.idg.vnpt.vn/mock-only/trials',
      headers: { Authorization: 'Bearer {{ACCESS_TOKEN}}' },
      body: { content: '{{PROMPT}}' },
      path: ['answer'],
    }),
  )
  dir = await mkdtemp(join(tmpdir(), 'curnul-evaluation-'))
})
afterEach(async () => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  await rm(dir, { recursive: true, force: true })
})

async function account(name: string, fields: object) {
  const { cookie, body } = await execute(
    { ...fields, name, password: randomUUID() },
    '',
    dir,
  )
  if (!cookie || !body.ok || !body.workspace)
    throw Error('Authentication failed')
  const { actor, sessionTag, code } = body.workspace
  const call = async (action: string, args: object = {}) => {
    const result = await execute(
      { action, actorId: actor.id, sessionTag, ...args },
      cookie,
      dir,
    )
    if (!result.body.ok) throw Error(result.body.error)
    return result.body
  }
  const state = async () => (await call('trialState')).workspace!.trial!
  return { actor, code, call, state }
}

// Seed through the normal label lock, queue release and timed task transitions.
// Network and session checks for all evaluation actions go through execute.
async function setup(completed = 90) {
  const owner = await account('Owner', {
    action: 'register',
    organization: 'Sample',
  })
  vi.stubEnv('VNPT_WORKSPACE_CODE', owner.code)
  const path = join(dir, owner.code + '.sqlite')
  const db = new DatabaseSync(path)
  try {
    db.exec('BEGIN IMMEDIATE')
    const people: Actor[] = ['a', 'b', 'c', 'd', 'e'].map((id) => ({
      id,
      name: id,
      role: 'reviewer',
    }))
    for (const actor of people)
      db.prepare(
        "INSERT INTO accounts(id,name,role,salt,secret) VALUES(?,?,?,'','')",
      ).run(actor.id, actor.name, actor.role)
    const { caseRevision } = review(db, owner.actor, { action: 'assessment' })
    for (const { id } of cases)
      for (const actor of people.slice(0, 2))
        review(db, actor, { action: 'labelCase', caseRevision, id, ...label })
    review(db, owner.actor, { action: 'lockCases', caseRevision })
    const trialRevision = trials(db, owner.actor, {
      action: 'trialState',
    }).revision
    const { releasedAt } = trials(db, owner.actor, {
      action: 'releaseTrials',
      trialRevision,
    })
    for (let i = 0; i < completed; i++) {
      const actor = people[2 + Math.floor(i / 30)]
      const { task } = trials(db, actor, {
        action: 'startTrial',
        trialRevision,
        releasedAt,
        sequence: i % 30,
      })
      trials(db, actor, {
        action: 'submitTrial',
        trialRevision,
        token: task!.token,
        ...label,
      })
    }
    db.exec('COMMIT')
    const evaluate = async (expected: number, args: object = {}) => {
      const body = await owner.call('evaluateCase', {
        trialRevision,
        expected,
        ...args,
      })
      expect(JSON.stringify(body)).not.toContain('private-provider-note')
      return body.workspace!.trial!.evaluation!
    }
    return { owner, trialRevision, releasedAt, evaluate, path }
  } finally {
    db.close()
  }
}

it('withholds evaluation and never dispatches with only 89 closed decisions', async () => {
  const { owner, evaluate } = await setup(89)
  const state = await owner.state()
  expect(state.completed).toBe(89)
  expect(state.evaluation).toBeUndefined()
  await expect(evaluate(0)).rejects.toThrow('INVALID_STATE')
  expect(send).not.toHaveBeenCalled()
})

it('gates evaluation by owner, deployment switches, workspace, revision and exact request fields', async () => {
  const { owner, trialRevision, evaluate } = await setup()
  const { invite } = await owner.call('invite', { role: 'reviewer' })
  const peer = await account('Peer', { action: 'join', invite })
  expect((await peer.state()).evaluation).toBeUndefined()
  await expect(
    peer.call('evaluateCase', { trialRevision, expected: 0 }),
  ).rejects.toThrow('FORBIDDEN')
  for (const key of [
    'VNPT_ENABLED',
    'VNPT_EVALUATION_ENABLED',
    'VNPT_WORKSPACE_CODE',
  ]) {
    const original = process.env[key]
    vi.stubEnv(key, 'disabled')
    expect((await owner.state()).evaluation).toBeUndefined()
    await expect(evaluate(0)).rejects.toThrow('NOT_CONFIGURED')
    vi.stubEnv(key, original)
  }
  for (const fields of [
    { id: cases[0].id },
    { prompt: 'private-note' },
    { label },
  ])
    await expect(evaluate(0, fields)).rejects.toThrow('INVALID_INPUT')
  await expect(evaluate(0, { trialRevision: 'stale' })).rejects.toThrow(
    'CONFLICT',
  )
  await expect(evaluate(1)).rejects.toThrow('CONFLICT')
  expect(send).not.toHaveBeenCalled()
  expect((await owner.state()).evaluation).toEqual({
    attempted: 0,
    total: 30,
    pending: false,
    failed: 0,
    scores: [],
  })
  await evaluate(0)
  expect((await peer.state()).evaluation).toBeUndefined()
})

it('shares the sample cooldown, consumes failed attempts once and scores only after all 30 cases', async () => {
  const { owner, evaluate } = await setup()
  send.mockResolvedValueOnce(
    Response.json({
      answer: { amount: 50000000, v1: true, v2: false, clause: 4 },
    }),
  )
  await owner.call('analyze')
  await expect(evaluate(0)).rejects.toThrow('RATE_LIMITED')
  vi.setSystemTime(now + 60000)
  send.mockResolvedValueOnce(
    Response.json({
      answer: { ...label, explanation: 'private-provider-note' },
    }),
  )
  const failed = await evaluate(0)
  expect(failed).toEqual({
    attempted: 1,
    total: 30,
    failed: 1,
    pending: false,
    scores: [],
  })
  expect((await owner.state()).evaluation).toEqual(failed)
  await expect(owner.call('analyze')).rejects.toThrow('RATE_LIMITED')
  await expect(evaluate(1)).rejects.toThrow('RATE_LIMITED')
  expect(send).toHaveBeenCalledTimes(2)
  vi.setSystemTime(now + 120000)
  await expect(evaluate(0)).rejects.toThrow('CONFLICT')
  for (let i = 1; i < 30; i++) {
    vi.setSystemTime(now + (i + 1) * 60000)
    const current = await evaluate(i)
    expect(current).toMatchObject({
      attempted: i + 1,
      total: 30,
      failed: 1,
      pending: false,
    })
    if (i < 29) expect(current.scores).toEqual([])
    else expect(current.scores).toHaveLength(4)
  }
  const report = await owner.state()
  expect(report.scores).toHaveLength(6)
  expect(report.evaluation?.scores).toHaveLength(4)
  await expect(evaluate(30)).rejects.toThrow('CONFLICT')
  expect(send).toHaveBeenCalledTimes(31)
  const prompts = send.mock.calls.slice(1).map(([, init]) => init?.body)
  expect(new Set(prompts).size).toBe(30)
})

it.each(['logout', 'stopTrials'])(
  'discards an in-flight answer after %s',
  async (action) => {
    const { owner, evaluate, trialRevision, releasedAt, path } = await setup()
    let pending: unknown
    send.mockImplementationOnce(async () => {
      pending = (await owner.state()).evaluation
      await owner.call(
        action,
        action === 'logout'
          ? {}
          : { trialRevision, releasedAt, reason: 'privacy' },
      )
      return answer()
    })
    await expect(evaluate(0)).rejects.toThrow(
      action === 'logout' ? 'UNAUTHORIZED' : 'INVALID_STATE',
    )
    expect(pending).toEqual({
      attempted: 1,
      total: 30,
      failed: 0,
      pending: true,
      scores: [],
    })
    if (action === 'stopTrials') {
      expect((await owner.state()).evaluation).toBeUndefined()
      await expect(evaluate(1)).rejects.toThrow('INVALID_STATE')
    }
    const db = new DatabaseSync(path, { readOnly: true })
    try {
      expect(
        db
          .prepare('SELECT 1 FROM vnpt_evaluation WHERE clause IS NOT NULL')
          .get(),
      ).toBeUndefined()
    } finally {
      db.close()
    }
    expect(send).toHaveBeenCalledTimes(1)
  },
)

it('stops the cohort and hides all scores if the provider dismisses a confirmed change', async () => {
  const { owner, trialRevision, evaluate } = await setup()
  send.mockResolvedValueOnce(
    Response.json({ answer: { decision: 'same', clause: 1 } }),
  )
  const result = await owner.call('evaluateCase', {
    trialRevision,
    expected: 0,
  })
  for (const report of [result.workspace!.trial!, await owner.state()]) {
    expect(report.stopped).toMatchObject({ reason: 'unsafe' })
    expect(report.scores).toEqual([])
    expect(report.evaluation).toBeUndefined()
  }
  expect(result.workspace!.assessment?.scores).toBeUndefined()
  vi.setSystemTime(now + 60000)
  await expect(evaluate(1)).rejects.toThrow('INVALID_STATE')
  expect(send).toHaveBeenCalledTimes(1)
})

it('does not pool different bot configurations or retry a submitted case', async () => {
  const { owner, evaluate } = await setup()
  vi.stubEnv('VNPT_EVALUATION_VERSION', 'v1')
  await evaluate(0)
  vi.setSystemTime(now + 60000)
  vi.stubEnv('VNPT_EVALUATION_VERSION', 'v2')
  expect((await owner.state()).evaluation).toMatchObject({
    configChanged: true,
    scores: [],
  })
  await expect(evaluate(1)).rejects.toThrow('NOT_CONFIGURED')
  vi.stubEnv('VNPT_EVALUATION_VERSION', 'v1')
  await expect(evaluate(0)).rejects.toThrow('CONFLICT')
  await evaluate(1)
  expect(send).toHaveBeenCalledTimes(2)
})
