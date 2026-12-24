// Time values are Unix milliseconds. Availability and authority must each
// cover the complete half-open interval [start, end) of a control.
interface Interval {
  start: number
  end: number
}
export interface Step extends Interval {
  id: string
  skill: string
  amount: number
  creator?: string
}
export interface Worker {
  id: string
  skills: string[]
  grants: (Interval & { skill: string; limit: number })[]
  available: Interval[]
  busy: Interval[]
}
export interface PlanInput {
  now: number
  maxAge: number
  updated: { calendar: number | null; authority: number | null }
  steps: Step[]
  snapshot: string
  pages: { snapshot: string; page: number; workers: Worker[] | null }[]
  totalPages: number
  totalWorkers: number
  budget: number
}
export interface PlanResult {
  status: 'feasible' | 'shortage' | 'incomplete' | 'cutoff'
  shortfall: number | null
  assignments: { step: string; worker: string }[]
  contested: string[]
  eligible: { step: string; workers: string[] }[]
  issues: ('calendar' | 'authority' | 'pages' | 'cutoff')[]
  checked: number
  visited: number
}
export type Scenario =
  | 'same'
  | 'adjacent'
  | 'backup'
  | 'missing'
  | 'stale'
  | 'cutoff'
  | 'reversed'
  | 'mixed'

const overlaps = (a: Interval, b: Interval) =>
  a.start < b.end && b.start < a.end
const covers = (a: Interval, b: Interval) =>
  a.start <= b.start && a.end >= b.end
const validInterval = (a: Interval) =>
  Number.isSafeInteger(a.start) &&
  Number.isSafeInteger(a.end) &&
  a.start < a.end
const count = (n: number) => Number.isSafeInteger(n) && n >= 0

export function eligibility(step: Step, worker: Worker) {
  if (step.creator === worker.id) return 'conflict'
  if (!worker.skills.includes(step.skill)) return 'skill'
  const grants = worker.grants.filter((g) => g.skill === step.skill)
  if (!grants.length) return 'authority'
  const active = grants.filter((g) => covers(g, step))
  if (!active.length) return 'expired'
  if (!active.some((g) => g.limit >= step.amount)) return 'limit'
  if (!worker.available.some((slot) => covers(slot, step))) return 'unavailable'
  if (worker.busy.some((slot) => overlaps(slot, step))) return 'busy'
  return 'eligible'
}

function intake(input: PlanInput, result: PlanResult) {
  for (const source of ['calendar', 'authority'] as const) {
    const at = input.updated[source]
    if (
      at === null ||
      !Number.isSafeInteger(at) ||
      at > input.now ||
      input.now - at > input.maxAge
    )
      result.issues.push(source)
  }
  const pages = new Set<number>()
  const workers = new Map<string, Worker>()
  const pageSize = 100
  let complete =
    typeof input.snapshot === 'string' &&
    !!input.snapshot.trim() &&
    count(input.totalWorkers) &&
    input.totalPages === Math.ceil(input.totalWorkers / pageSize) &&
    input.pages.length === input.totalPages
  for (const { page, workers: batch, snapshot } of input.pages) {
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      page > input.totalPages ||
      pages.has(page) ||
      snapshot !== input.snapshot ||
      !Array.isArray(batch) ||
      batch.length !==
        Math.min(pageSize, input.totalWorkers - (page - 1) * pageSize)
    ) {
      complete = false
      continue
    }
    pages.add(page)
    for (const worker of batch) {
      if (
        !worker.id.trim() ||
        workers.has(worker.id) ||
        !worker.grants.every((g) => validInterval(g) && count(g.limit)) ||
        !worker.available.every(validInterval) ||
        !worker.busy.every(validInterval)
      ) {
        complete = false
        continue
      }
      workers.set(worker.id, worker)
    }
  }
  result.checked = workers.size
  if (!complete || workers.size !== input.totalWorkers)
    result.issues.push('pages')
  return [...workers.keys()].sort().map((id) => workers.get(id)!)
}

export function plan(input: PlanInput): PlanResult {
  const { steps, budget } = input
  if (
    !count(input.maxAge) ||
    !Number.isSafeInteger(input.now) ||
    !count(budget) ||
    new Set(steps.map((s) => s.id)).size !== steps.length ||
    steps.some(
      (s) =>
        !s.id.trim() ||
        !s.skill.trim() ||
        !count(s.amount) ||
        !validInterval(s),
    )
  )
    throw new RangeError('INVALID_PLAN')

  const result: PlanResult = {
    status: 'incomplete',
    shortfall: null,
    assignments: [],
    contested: [],
    eligible: [],
    issues: [],
    checked: 0,
    visited: 0,
  }
  const workers = intake(input, result)
  if (result.issues.length) return result

  result.eligible = steps.map((step) => ({
    step: step.id,
    workers: workers
      .filter((w) => eligibility(step, w) === 'eligible')
      .map((w) => w.id),
  }))
  // Search the most constrained steps first. Each worker can take only one
  // overlapping step. A null choice leaves a step uncovered in this branch.
  const order = steps
    .map((_, i) => i)
    .sort(
      (a, b) =>
        result.eligible[a].workers.length - result.eligible[b].workers.length,
    )
  const selected = new Map<number, string>()
  const nextChoice: number[] = []
  let best = new Map<number, string>()
  const covered = new Set<number>()
  const uncovered = new Set<number>()
  let depth = 0
  let entering = true
  while (depth >= 0) {
    if (entering) {
      if (result.visited >= budget) {
        result.status = 'cutoff'
        result.issues.push('cutoff')
        return result
      }
      result.visited++
      nextChoice[depth] = 0
      if (depth === order.length) {
        if (selected.size > best.size) {
          best = new Map(selected)
          covered.clear()
          uncovered.clear()
        }
        if (best.size === steps.length) break
        if (selected.size === best.size) {
          for (const i of order) (selected.has(i) ? covered : uncovered).add(i)
        }
        depth--
        entering = false
        continue
      }
    }
    const index = order[depth]
    selected.delete(index)
    const candidates = result.eligible[index].workers
    const cursor = nextChoice[depth]++
    // Explore ties to avoid attributing an unavoidable gap to one specific step.
    if (
      cursor > candidates.length ||
      selected.size + order.length - depth < best.size
    ) {
      depth--
      entering = false
      continue
    }
    if (cursor < candidates.length) {
      const worker = candidates[cursor]
      let free = true
      for (const [prior, person] of selected) {
        if (person === worker && overlaps(steps[prior], steps[index])) {
          free = false
          break
        }
      }
      if (!free) {
        entering = false
        continue
      }
      selected.set(index, worker)
    }
    depth++
    entering = true
  }
  result.shortfall = steps.length - best.size
  result.status = result.shortfall ? 'shortage' : 'feasible'
  for (let i = 0; i < steps.length; i++) {
    const worker = best.get(i)
    if (worker) result.assignments.push({ step: steps[i].id, worker })
    if (covered.has(i) && uncovered.has(i)) result.contested.push(steps[i].id)
  }
  return result
}

export function samplePlan(scenario: Scenario): PlanInput {
  const now = Date.parse('2026-12-24T08:00:00+07:00')
  const minute = 60_000
  const start = now + 60 * minute
  const duration = 30 * minute
  const simultaneous = scenario === 'same' || scenario === 'backup'
  const steps = ['A', 'B'].map((id, i) => {
    const from = start + (simultaneous ? 0 : i * duration)
    return {
      id,
      start: from,
      end: from + duration,
      skill: 'control',
      amount: 50_000_000,
    }
  })
  function worker(id: string, limit: number): Worker {
    const interval = { start: now, end: now + 8 * 60 * minute }
    return {
      id,
      skills: ['control'],
      grants: [{ ...interval, skill: 'control', limit }],
      available: [interval],
      busy: [],
    }
  }
  const first = Array.from({ length: 100 }, (_, i) =>
    worker('P-' + String(i + 1).padStart(3, '0'), 49_999_999),
  )
  const last = [worker('Duy', 50_000_000)]
  if (scenario === 'backup') last.push(worker('Hà', 50_000_000))
  const snapshot = 'demo-08'
  const pages = [
    { page: 1, snapshot, workers: first },
    {
      page: 2,
      snapshot: scenario === 'mixed' ? 'demo-07' : snapshot,
      workers: scenario === 'missing' ? null : last,
    },
  ]
  return {
    now,
    maxAge: 15 * minute,
    updated: {
      calendar: now - 2 * minute,
      authority: now - (scenario === 'stale' ? 60 : 5) * minute,
    },
    steps,
    pages: scenario === 'reversed' ? pages.reverse() : pages,
    snapshot,
    totalPages: 2,
    totalWorkers: first.length + last.length,
    budget: scenario === 'cutoff' ? 0 : 10_000,
  }
}
