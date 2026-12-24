import { describe, expect, it } from 'vitest'
import { eligibility, plan, samplePlan } from '../src/planning'

describe('K01 and K03 · complete, current inputs', () => {
  it('finds worker 101 and returns the same allocation with reversed input', () => {
    const input = samplePlan('adjacent')
    expect(input.pages[0].workers).toHaveLength(100)
    expect(input.pages[1].workers?.[0].id).toBe('Duy')
    const result = plan(input)
    expect(result).toMatchObject({
      status: 'feasible',
      checked: 101,
      shortfall: 0,
      assignments: [
        { step: 'A', worker: 'Duy' },
        { step: 'B', worker: 'Duy' },
      ],
    })
    expect(plan(samplePlan('reversed'))).toEqual(result)
    const all = input.pages.flatMap((page) => page.workers ?? []).reverse()
    expect(
      plan({
        ...input,
        pages: [
          { page: 1, snapshot: input.snapshot, workers: all.slice(0, 100) },
          { page: 2, snapshot: input.snapshot, workers: all.slice(100) },
        ],
      }),
    ).toEqual(result)
  })
  it('does not infer shortage from unavailable, missing, duplicate or truncated pages', () => {
    const input = samplePlan('adjacent')
    const [first, last] = input.pages
    for (const pages of [
      [first],
      [first, first],
      [first, { ...last, workers: [] }],
      [first, { ...last, workers: first.workers!.slice(0, 1) }],
      samplePlan('missing').pages,
    ]) {
      expect(plan({ ...input, pages })).toMatchObject({
        status: 'incomplete',
        issues: ['pages'],
        shortfall: null,
        assignments: [],
        eligible: [],
        visited: 0,
      })
    }
    expect(plan(samplePlan('missing')).checked).toBe(100)
  })
  it('withholds assignments when 101 distinct workers come from mixed snapshots or shifted page boundaries', () => {
    const input = samplePlan('adjacent')
    const [first, last] = input.pages
    const a = first.workers!
    const b = last.workers!
    for (const pages of [
      samplePlan('mixed').pages,
      [...samplePlan('mixed').pages].reverse(),
      [
        { ...first, snapshot: 'old' },
        { ...last, snapshot: 'old' },
      ],
      [
        { ...first, workers: a.slice(1) },
        { ...last, workers: [a[0], ...b] },
      ],
      [
        { ...first, workers: [...a, ...b] },
        { ...last, workers: [] },
      ],
    ]) {
      expect(pages.flatMap((page) => page.workers)).toHaveLength(101)
      expect(plan({ ...input, pages })).toMatchObject({
        status: 'incomplete',
        issues: ['pages'],
        shortfall: null,
        assignments: [],
        visited: 0,
      })
    }
    expect(plan({ ...input, snapshot: '' }).status).toBe('incomplete')
  })
  it('withholds a complete solution until both sources have a trustworthy timestamp', () => {
    const input = samplePlan('stale')
    expect(plan(input)).toMatchObject({
      status: 'incomplete',
      issues: ['authority'],
      shortfall: null,
    })
    input.updated.authority = input.now - input.maxAge
    input.updated.calendar = null
    expect(plan(input).issues).toEqual(['calendar'])
    input.updated.calendar = input.now + 1
    expect(plan(input).status).toBe('incomplete')
    input.updated.calendar = input.now
    expect(plan(input).status).toBe('feasible')
  })
})

describe('K02 and K07 · capacity and proof', () => {
  it('identifies both competing steps and no unique loser', () => {
    const result = plan(samplePlan('same'))
    expect(result).toMatchObject({
      status: 'shortage',
      shortfall: 1,
      contested: ['A', 'B'],
    })
    expect(result.assignments).toHaveLength(1)
    expect(result.eligible).toEqual([
      { step: 'A', workers: ['Duy'] },
      { step: 'B', workers: ['Duy'] },
    ])
    const restored = plan(samplePlan('backup'))
    expect(restored.status).toBe('feasible')
    expect(new Set(restored.assignments.map((a) => a.worker)).size).toBe(2)
  })
  it('treats intervals as half-open and tests every step in a three-way collision', () => {
    const input = samplePlan('adjacent')
    expect(plan(input).shortfall).toBe(0)
    input.steps[1].start--
    expect(plan(input).shortfall).toBe(1)
    input.steps.push({ ...input.steps[1], id: 'C' })
    expect(plan(input)).toMatchObject({
      status: 'shortage',
      shortfall: 2,
      contested: ['A', 'B', 'C'],
    })
  })
  it('does not claim infeasibility on cutoff even after finding a partial allocation', () => {
    const input = samplePlan('cutoff')
    expect(plan(input)).toMatchObject({
      status: 'cutoff',
      issues: ['cutoff'],
      shortfall: null,
      visited: 0,
    })
    expect(plan({ ...input, budget: 100 }).status).toBe('feasible')
    expect(plan({ ...samplePlan('same'), budget: 3 })).toMatchObject({
      status: 'cutoff',
      shortfall: null,
      assignments: [],
    })
  })
  it('can prove a shortage with no contested steps', () => {
    const input = samplePlan('adjacent')
    input.steps[0].creator = 'Duy'
    expect(plan(input)).toMatchObject({
      status: 'shortage',
      shortfall: 1,
      contested: [],
      assignments: [{ step: 'B', worker: 'Duy' }],
    })
  })
  it('checks skills, conflicts, amount, full grant duration and calendar independently', () => {
    const input = samplePlan('adjacent')
    const worker = input.pages[1].workers![0]
    const step = input.steps[0]
    const grant = worker.grants[0]
    expect(eligibility(step, worker)).toBe('eligible')
    expect(eligibility({ ...step, creator: worker.id }, worker)).toBe(
      'conflict',
    )
    expect(eligibility(step, { ...worker, skills: [] })).toBe('skill')
    expect(eligibility(step, { ...worker, grants: [] })).toBe('authority')
    expect(
      eligibility(step, {
        ...worker,
        grants: [{ ...grant, end: step.end - 1 }],
      }),
    ).toBe('expired')
    expect(
      eligibility(step, {
        ...worker,
        grants: [{ ...grant, limit: step.amount - 1 }],
      }),
    ).toBe('limit')
    expect(eligibility(step, { ...worker, available: [] })).toBe('unavailable')
    expect(eligibility(step, { ...worker, busy: [step] })).toBe('busy')
    expect(eligibility(step, { ...worker, busy: [input.steps[1]] })).toBe(
      'eligible',
    )
  })
})

it('agrees with exhaustive allocations for all eligibility matrices of three steps and three workers', () => {
  const base = samplePlan('same')
  const start = base.steps[0].start
  const ids = ['A', 'B', 'C']
  const workerTemplate = base.pages[1].workers![0]
  const names = ['X', 'Y', 'Z']
  for (const offsets of [
    [0, 0, 0],
    [0, 15, 30],
    [0, 30, 60],
  ]) {
    const steps = ids.map((id, i) => ({
      ...base.steps[0],
      id,
      skill: id,
      start: start + offsets[i] * 60000,
      end: start + (offsets[i] + 30) * 60000,
    }))
    for (let mask = 0; mask < 512; mask++) {
      const permitted = (step: number, worker: number) =>
        Boolean(mask & (1 << (step * 3 + worker)))
      const workers = names.map((id, i) => ({
        ...workerTemplate,
        id,
        skills: ids.filter((_, j) => permitted(j, i)),
        grants: ids.map((skill) => ({ ...workerTemplate.grants[0], skill })),
      }))
      const actual = plan({
        ...base,
        steps,
        totalPages: 1,
        totalWorkers: 3,
        pages: [{ page: 1, snapshot: base.snapshot, workers }],
      })
      let max = -1
      let possibilities: string[][] = []
      // Each digit in base four names a person, with zero denoting no assignment.
      for (let code = 0; code < 64; code++) {
        const choice = ids.map((_, i) => (Math.floor(code / 4 ** i) % 4) - 1)
        if (
          choice.some(
            (worker, i) =>
              worker >= 0 &&
              (!permitted(i, worker) ||
                choice
                  .slice(0, i)
                  .some(
                    (prior, j) =>
                      prior === worker && offsets[i] - offsets[j] < 30,
                  )),
          )
        )
          continue
        const accepted = ids.filter((_, i) => choice[i] >= 0)
        if (accepted.length > max) {
          max = accepted.length
          possibilities = []
        }
        if (accepted.length === max) possibilities.push(accepted)
      }
      const tied = ids.filter(
        (id) =>
          possibilities.some((p) => p.includes(id)) &&
          possibilities.some((p) => !p.includes(id)),
      )
      expect([actual.shortfall, actual.contested]).toEqual([3 - max, tied])
    }
  }
})
