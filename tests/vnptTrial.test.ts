import { createHash, randomUUID } from 'node:crypto'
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
import type { TrialReport } from '../shared/trials'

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
      const report = body.workspace!.trial!
      expect(report.automation).toHaveLength(expected === 29 ? 8 : 4)
      return report.evaluation!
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
  expect(state.automation).toBeUndefined()
  await expect(evaluate(0)).rejects.toThrow('INVALID_STATE')
  expect(send).not.toHaveBeenCalled()
})

it('gates evaluation by owner, deployment switches, workspace, revision and exact request fields', async () => {
  const { owner, trialRevision, evaluate } = await setup()
  const { invite } = await owner.call('invite', { role: 'reviewer' })
  const peer = await account('Peer', { action: 'join', invite })
  expect((await peer.state()).evaluation).toBeUndefined()
  expect((await peer.state()).automation).toBeUndefined()
  const local = (await owner.state()).automation!
  expect(local.map((row) => row.method).sort()).toEqual([
    'rules',
    'rules',
    'text',
    'text',
  ])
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
    expect((await owner.state()).automation).toEqual(local)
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
  expect((await owner.state()).automation).toEqual(local)
  expect(send).toHaveBeenCalledTimes(1)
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
  const bot = report.automation!.find(
    (r) => r.split === 'dev' && r.method === 'vnpt',
  )!
  expect(bot.matrix.reduce((n, row) => n + row[2], 0)).toBe(1)
  expect(bot.citations).toBe(9)
  await expect(evaluate(30)).rejects.toThrow('CONFLICT')
  expect(send).toHaveBeenCalledTimes(31)
  const prompts = send.mock.calls.slice(1).map(([, init]) => init?.body)
  expect(new Set(prompts).size).toBe(30)
})

it('consumes a duplicate decision once as a failure even when the last answer matches the locked label', async () => {
  const { owner, evaluate, path } = await setup()
  send.mockResolvedValueOnce(
    new Response(
      '{"answer":{"decision":"same","decision":"changed","clause":1},"diagnostics":"private-provider-note"}',
      { headers: { 'Content-Type': 'application/json' } },
    ),
  )
  const failed = await evaluate(0)
  expect(failed).toEqual({
    attempted: 1,
    total: 30,
    pending: false,
    failed: 1,
    scores: [],
  })
  vi.setSystemTime(now + 60000)
  await expect(evaluate(0)).rejects.toThrow('CONFLICT')
  expect(send).toHaveBeenCalledTimes(1)
  expect((await owner.state()).evaluation).toEqual(failed)
  const db = new DatabaseSync(path)
  try {
    expect(
      db.prepare('SELECT case_id,decision,clause FROM vnpt_evaluation').all(),
    ).toEqual([{ case_id: cases[0].id, decision: 'failed', clause: null }])
    expect(
      db.prepare("SELECT target FROM auth_log WHERE action='analyze'").all(),
    ).toEqual([{ target: 'evaluation' }])
    // Fill the other 29 rows with correct labels without another network loop.
    const fill = db.prepare(`
      INSERT INTO vnpt_evaluation(revision,case_id,started,decision,clause,config)
      SELECT revision,?,?,'changed',1,config FROM vnpt_evaluation WHERE case_id=?
    `)
    for (let i = 1; i < cases.length; i++) {
      vi.setSystemTime(now + i * 60000)
      fill.run(cases[i].id, Date.now(), cases[0].id)
    }
  } finally {
    db.close()
  }
  const report = await owner.state()
  expect(JSON.stringify(report)).not.toContain('private-provider-note')
  expect(report.evaluation?.scores).toContainEqual(
    expect.objectContaining({
      method: 'vnpt',
      split: 'dev',
      total: 10,
      detected: 9,
      correctCitations: 9,
      deferred: 1,
      missed: 1,
    }),
  )
})

it('blocks continuation of a v1 parsing batch with the same bot and contract', async () => {
  vi.stubEnv('VNPT_BOT_ID', 'synthetic-bot')
  vi.stubEnv('VNPT_EVALUATION_VERSION', 'fixed')
  const { owner, evaluate, path } = await setup()
  const local = (await owner.state()).automation
  await evaluate(0)
  const legacy = createHash('sha256')
    .update(
      JSON.stringify([
        'sop-evaluation-v1',
        process.env.VNPT_SMARTBOT_CONTRACT,
        'synthetic-bot',
        'fixed',
      ]),
    )
    .digest('hex')
  const db = new DatabaseSync(path)
  try {
    expect(
      db.prepare('UPDATE vnpt_evaluation SET config=?').run(legacy).changes,
    ).toBe(1)
  } finally {
    db.close()
  }
  vi.setSystemTime(now + 60000)
  const report = await owner.state()
  expect(report.evaluation).toMatchObject({
    attempted: 1,
    configChanged: true,
    scores: [],
  })
  expect(report.automation).toEqual(local)
  await expect(evaluate(1)).rejects.toThrow('NOT_CONFIGURED')
  expect(send).toHaveBeenCalledTimes(1)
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
    expect(report.automation).toBeUndefined()
    expect(report.evaluation).toBeUndefined()
  }
  expect(result.workspace!.assessment?.scores).toBeUndefined()
  vi.setSystemTime(now + 60000)
  await expect(evaluate(1)).rejects.toThrow('INVALID_STATE')
  expect(send).toHaveBeenCalledTimes(1)
})

it('withholds all automation results for an unsafe legacy answer even when evaluation is disabled', async () => {
  const { owner, evaluate, path } = await setup()
  await evaluate(0)
  const db = new DatabaseSync(path)
  try {
    expect(
      db.prepare("UPDATE vnpt_evaluation SET decision='same'").run().changes,
    ).toBe(1)
  } finally {
    db.close()
  }
  vi.stubEnv('VNPT_EVALUATION_ENABLED', 'false')
  const report = await owner.state()
  expect(report.stopped?.reason).toBe('unsafe')
  expect(report.scores).toEqual([])
  expect(report.automation).toBeUndefined()
  expect(report.evaluation).toBeUndefined()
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

it(
  'measures provider latency by split, including failures and excluding unavailable legacy times',
  { timeout: 20000 },
  async () => {
    const { owner, evaluate, path } = await setup()
    let clock = 0
    const monotonic = vi
      .spyOn(performance, 'now')
      .mockImplementation(() => clock)
    const counts = { dev: 0, evaluation: 0 }
    try {
      for (const [index, sample] of cases.entries()) {
        vi.setSystemTime(now + index * 60000)
        const n = ++counts[sample.split]
        // Dev timings 1..10 ms, evaluation timings 0, 10, ..., 190 ms.
        // The slowest development response fails but remains a measured sample.
        send.mockImplementationOnce(async () => {
          clock += sample.split === 'dev' ? n : (n - 1) * 10
          if (sample.split === 'dev' && n === 10)
            throw Error('Synthetic failure')
          return answer()
        })
        const result = await evaluate(index)
        if (index < 29) expect(result.timing).toBeUndefined()
      }
    } finally {
      monotonic.mockRestore()
    }
    const complete = (await owner.state()).evaluation!
    expect(complete.failed).toBe(1)
    const dev = {
      split: 'dev',
      measured: 10,
      total: 10,
      medianMs: 5.5,
      p90Ms: 9,
      failedMeasured: 1,
    }
    const evaluation = {
      split: 'evaluation',
      measured: 20,
      total: 20,
      medianMs: 95,
      p90Ms: 170,
      failedMeasured: 0,
    }
    expect(complete.timing).toHaveLength(2)
    expect(complete.timing).toEqual(expect.arrayContaining([dev, evaluation]))

    // Reproduce a mixed cohort and a workspace predating timing storage.
    const db = new DatabaseSync(path)
    try {
      const remove = db.prepare('DELETE FROM vnpt_timing WHERE case_id=?')
      for (const sample of cases.filter((c) => c.split === 'dev').slice(8))
        remove.run(sample.id)
      const partial = (await owner.state()).evaluation!
      expect(partial.failed).toBe(1)
      expect(partial.timing).toEqual(
        expect.arrayContaining([
          { ...dev, measured: 8, medianMs: 4.5, p90Ms: 8, failedMeasured: 0 },
          evaluation,
        ]),
      )
      db.exec('DROP TABLE vnpt_timing')
      const legacy = (await owner.state()).evaluation!
      expect(legacy.scores).toEqual(complete.scores)
      expect(legacy.timing).toEqual(
        expect.arrayContaining(
          [dev, evaluation].map((split) => ({
            ...split,
            measured: 0,
            medianMs: null,
            p90Ms: null,
            failedMeasured: 0,
          })),
        ),
      )
    } finally {
      db.close()
    }
    expect(send).toHaveBeenCalledTimes(30)
  },
)

it(
  'restricts invoicing to the owner of a completed unchanged run and preserves revision and privacy boundaries',
  { timeout: 20000 },
  async () => {
    vi.stubEnv('VNPT_EVALUATION_VERSION', 'invoice-v1')
    const { owner, evaluate, trialRevision, releasedAt } = await setup()
    const { invite } = await owner.call('invite', { role: 'reviewer' })
    const peer = await account('Peer', { action: 'join', invite })
    const initial = {
      trialRevision,
      revision: 0,
      totalVnd: 1_000_000_000_000,
      billed: 30,
    }
    const save = async (changes: object = {}) => {
      const result = await owner.call('saveEvaluationInvoice', {
        ...initial,
        ...changes,
      })
      return result.workspace!.trial!.evaluation!.invoice
    }
    await expect(save()).rejects.toThrow('INVALID_STATE')
    const local = (await owner.state()).automation!
    expect(local).toHaveLength(4)
    let pending: TrialReport | undefined
    for (let i = 0; i < 30; i++) {
      vi.setSystemTime(now + i * 60000)
      if (i === 29) {
        await expect(save()).rejects.toThrow('INVALID_STATE')
        expect((await owner.state()).automation).toEqual(local)
        send.mockImplementationOnce(async () => {
          pending = await owner.state()
          return answer()
        })
      }
      await evaluate(i)
    }
    expect(pending?.evaluation).toMatchObject({
      attempted: 30,
      pending: true,
      scores: [],
    })
    expect(pending?.automation).toEqual(local)
    expect(send).toHaveBeenCalledTimes(30)
    send.mockClear()
    await expect(peer.call('saveEvaluationInvoice', initial)).rejects.toThrow(
      'FORBIDDEN',
    )
    await expect(save({ trialRevision: 'other' })).rejects.toThrow('CONFLICT')
    for (const fields of [
      { note: 'private-invoice' },
      { at: now },
      { uid: peer.actor.id },
      ...[-1, 0.5, '0', null, undefined].map((revision) => ({ revision })),
      ...[-1, 0.5, 1_000_000_000_001, '0', null, undefined].map((totalVnd) => ({
        totalVnd,
      })),
      ...[-1, 0, 1.5, 31, '30', null, undefined].map((billed) => ({ billed })),
    ])
      await expect(save(fields)).rejects.toThrow('INVALID_INPUT')
    const before = await owner.state()
    expect(before.automation).toHaveLength(8)
    expect(JSON.stringify(before.automation)).not.toMatch(
      /C\d\d|private-provider-note|synthetic-token|case_id|before|after|amount|decision|clause/,
    )
    for (const score of before.evaluation!.scores) {
      const row = before.automation!.find(
        (r) => r.method === score.method && r.split === score.split,
      )!
      const { deferred, missed, ...metrics } = score
      expect(row).toEqual({ ...metrics, matrix: expect.any(Array) })
      expect(row.matrix.flat().reduce((sum, n) => sum + n, 0)).toBe(score.total)
      expect(row.matrix.reduce((sum, counts) => sum + counts[2], 0)).toBe(
        deferred,
      )
      expect(row.important - row.detected).toBe(missed)
    }
    expect(before.evaluation?.invoice).toBeUndefined()
    const first = {
      revision: 1,
      totalVnd: initial.totalVnd,
      billed: 30,
      at: Date.now(),
    }
    expect(await save()).toEqual(first)
    vi.setSystemTime(Date.now() + 1000)
    expect(await save()).toEqual(first)
    await expect(save({ billed: 29 })).rejects.toThrow('STALE_VERSION')
    await expect(save({ totalVnd: 0 })).rejects.toThrow('STALE_VERSION')
    expect((await owner.state()).evaluation?.invoice).toEqual(first)
    const peerView = await peer.call('trialState')
    expect(peerView.workspace!.trial!.evaluation).toBeUndefined()
    expect(peerView.workspace!.trial!.automation).toBeUndefined()
    expect(JSON.stringify(peerView)).not.toContain(String(first.totalVnd))
    vi.stubEnv('VNPT_EVALUATION_VERSION', 'invoice-v2')
    expect((await owner.state()).automation).toEqual(local)
    const changed = (await owner.state()).evaluation!
    expect(changed.configChanged).toBe(true)
    expect(changed.timing).toBeUndefined()
    expect(changed.invoice).toBeUndefined()
    await expect(save({ revision: 1, totalVnd: 0 })).rejects.toThrow(
      'NOT_CONFIGURED',
    )
    vi.stubEnv('VNPT_EVALUATION_VERSION', 'invoice-v1')
    const zero = { revision: 1, billed: 0, totalVnd: 0 }
    const second = { ...zero, revision: 2, at: Date.now() }
    expect(await save(zero)).toEqual(second)
    expect(await save(zero)).toEqual(second)
    await expect(save()).rejects.toThrow('STALE_VERSION')
    const after = await owner.state()
    expect(after.evaluation).toEqual({ ...before.evaluation, invoice: second })
    expect(after.automation).toEqual(before.automation)
    expect(after.scores).toEqual(before.scores)
    const audit = (await owner.call('state')).workspace!.audit.filter(
      (row) => row.action === 'saveEvaluationInvoice',
    )
    expect(audit).toHaveLength(2)
    expect(JSON.stringify(audit)).not.toMatch(/private-invoice|1000000000000/)
    await owner.call('stopTrials', {
      trialRevision,
      releasedAt,
      reason: 'privacy',
    })
    expect((await owner.state()).evaluation).toBeUndefined()
    expect((await owner.state()).automation).toBeUndefined()
    await expect(save({ revision: 2 })).rejects.toThrow('INVALID_STATE')
    expect(send).not.toHaveBeenCalled()
  },
)
