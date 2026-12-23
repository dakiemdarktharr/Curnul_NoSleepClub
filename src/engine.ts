// Synthetic fixtures only. All dates refer to the same local business calendar.
export type Person = 'An' | 'Bình' | 'Chi' | 'Duy' | 'Hà'
export const people: Person[] = ['An', 'Bình', 'Chi', 'Duy', 'Hà']
export type Role = 'detect' | 'write' | 'test' | 'approve'
export interface Evidence {
  id: string
  day: string
  person: Person
  role: Role
  source: 'ticket' | 'edit'
  outcome: string | null
  unit: string
  title: string
}

function evidence(
  id: string,
  day: number,
  person: Person,
  role: Role,
  source: Evidence['source'],
): Evidence {
  return {
    id,
    day: '2026-12-' + day,
    person,
    role,
    source,
    outcome: 'OUT-01',
    unit: 'OPS-HN',
    title: 'Exception reconciliation',
  }
}

export const events: Evidence[] = [
  evidence('T-01', 14, 'An', 'detect', 'ticket'),
  evidence('E-01', 15, 'Bình', 'write', 'edit'),
  evidence('E-02', 16, 'Bình', 'write', 'edit'),
  evidence('E-03', 17, 'Bình', 'write', 'edit'),
  evidence('T-02', 18, 'Chi', 'test', 'ticket'),
  evidence('E-04', 21, 'Bình', 'write', 'edit'),
  evidence('E-05', 22, 'Bình', 'write', 'edit'),
  evidence('T-03', 23, 'Duy', 'approve', 'ticket'),
]
export const secondEvent: Evidence = {
  ...evidence('T-04', 23, 'Chi', 'test', 'ticket'),
  unit: 'OPS-HCM',
  outcome: 'OUT-02',
}

export interface Outcome {
  id: string
  unit: string
  title: string
  events: Evidence[]
  roles: Pick<Evidence, 'person' | 'role'>[]
}

// Event IDs are immutable within each source and business unit.
function eventKey(event: Evidence) {
  return JSON.stringify([event.unit, event.source, event.id])
}

export function reconcile(input: readonly Evidence[]) {
  const unique = new Map<string, Evidence>()
  for (const event of input) {
    const key = eventKey(event)
    const previous = unique.get(key)
    if (
      previous &&
      (Object.keys(event) as (keyof Evidence)[]).some(
        (k) => previous[k] !== event[k],
      )
    ) {
      throw new Error('conflicting_event')
    }
    unique.set(key, event)
  }
  const ordered = [...unique.values()].sort(
    (a, b) =>
      a.day.localeCompare(b.day) || eventKey(a).localeCompare(eventKey(b)),
  )
  const groups = new Map<string, Outcome>()
  const pending: Evidence[] = []
  for (const event of ordered) {
    const { outcome, unit, title, person, role } = event
    if (!outcome?.trim()) {
      pending.push(event)
      continue
    }
    const key = JSON.stringify([unit, outcome])
    const group: Outcome = groups.get(key) ?? {
      id: outcome,
      unit,
      title,
      events: [],
      roles: [],
    }
    group.events.push(event)
    if (!group.roles.some((r) => r.person === person && r.role === role)) {
      group.roles.push({ person, role })
    }
    groups.set(key, group)
  }
  return { outcomes: [...groups.values()], pending }
}

export function suggestLinks(input: readonly Evidence[]) {
  const { pending, outcomes } = reconcile(input)
  return pending.flatMap((event) =>
    outcomes
      .filter((o) => o.unit === event.unit && o.title === event.title)
      .map((o) => ({
        event,
        outcome: o.id,
        reason: 'same_unit_title' as const,
      })),
  )
}

export function linkEvidence(
  input: readonly Evidence[],
  eventId: string,
  outcomeId: string,
  owner: Person,
) {
  if (owner !== 'Duy') throw new Error('owner_required')
  const matches = suggestLinks(input).filter(
    (s) => s.event.id === eventId && s.outcome === outcomeId,
  )
  if (matches.length !== 1) throw new Error('ambiguous_or_missing_link')
  const key = eventKey(matches[0].event)
  return input.map((e) =>
    eventKey(e) === key ? { ...e, outcome: outcomeId } : e,
  )
}

export type Step = 'create' | 'check' | 'approve'
export type Reason =
  | 'eligible'
  | 'absent'
  | 'expired'
  | 'limit'
  | 'conflict'
  | 'busy'
  | 'skill'
  | 'authority'
interface Access {
  skills: Step[]
  grants: Step[]
  until?: string
  below?: number
  busy?: Step[]
}
const access: Record<Person, Access> = {
  An: {
    skills: ['create', 'check', 'approve'],
    grants: ['create', 'check', 'approve'],
  },
  Bình: {
    skills: ['approve', 'check'],
    grants: ['approve', 'check'],
    busy: ['check'],
  },
  Chi: {
    skills: ['approve', 'check'],
    grants: ['approve', 'check'],
    until: '2026-12-20',
  },
  Duy: {
    skills: ['check', 'approve'],
    grants: ['check', 'approve'],
    below: 50_000_000,
  },
  Hà: { skills: ['approve', 'check'], grants: ['approve'] },
}
const steps: Step[] = ['create', 'check', 'approve']

function eligibility(
  person: Person,
  step: Step,
  amount: number,
  absent: readonly Person[],
): Reason {
  const rights = access[person]
  if (absent.includes(person)) return 'absent'
  if (person === 'An' && step !== 'create') return 'conflict'
  if (!rights.skills.includes(step)) return 'skill'
  if (!rights.grants.includes(step)) return 'authority'
  if (rights.until && rights.until < '2026-12-23') return 'expired'
  if (
    step === 'approve' &&
    rights.below !== undefined &&
    amount >= rights.below
  )
    return 'limit'
  if (rights.busy?.includes(step)) return 'busy'
  return 'eligible'
}

// An is the designated originator. The two subsequent slots are at different times.
export function simulate(
  absent: readonly Person[] = ['Bình'],
  backup = false,
  amount = 50_000_000,
) {
  if (!Number.isSafeInteger(amount) || amount < 0)
    throw new RangeError('invalid_amount')
  const roster = people.filter((person) => backup || person !== 'Hà')
  return steps.map((step) => {
    const candidates = roster.map((person) => ({
      person,
      reason: eligibility(person, step, amount, absent),
    }))
    const eligible = candidates
      .filter((c) => c.reason === 'eligible')
      .map((c) => c.person)
    return { step, eligible, blocked: eligible.length === 0, candidates }
  })
}

interface Ticket {
  id: string
  owner: Person | null
  requires?: string[]
  done?: boolean
  approval?: { source: number; authority: number }
}
export interface Vote {
  ticket: string
  person: Person
  source: number
  authority: number
}
// Dependencies describe readiness, not whether somebody has completed the work.
export const tickets: Ticket[] = [
  { id: 'OPS-43', owner: 'An', requires: ['OPS-47', 'OPS-42'] },
  { id: 'OPS-42', owner: 'Duy', requires: ['OPS-41'] },
  { id: 'OPS-41', owner: 'Bình', approval: { source: 3, authority: 2 } },
  { id: 'OPS-44', owner: null },
  { id: 'OPS-45', owner: 'An', requires: ['OPS-46'] },
  { id: 'OPS-46', owner: 'Duy', requires: ['OPS-45'] },
  { id: 'OPS-47', owner: 'Chi', done: true },
]

export function concurrentShortfall(rows: ReturnType<typeof simulate>) {
  const controls = rows.filter((row) => row.step !== 'create')
  const [check, approve] = controls
  if (!check.eligible.length || !approve.eligible.length)
    return controls.filter((c) => !c.eligible.length).length
  return check.eligible.some((p) => approve.eligible.some((q) => p !== q))
    ? 0
    : 1
}

interface Diagnosis {
  reason: 'cycle' | 'missing' | 'approval' | 'owner' | 'done' | 'wait' | 'ready'
  path: string[]
  handoff: Person | null
}

export function blockers(
  queue: readonly Ticket[],
  id: string,
  votes: readonly Vote[] = [],
): Diagnosis {
  const byId = new Map(queue.map((item) => [item.id, item]))
  function inspect(cursor: string, ancestors: string[]): Diagnosis {
    const path = [...ancestors, cursor]
    if (ancestors.includes(cursor))
      return { reason: 'cycle', path, handoff: null }
    const item = byId.get(cursor)
    if (!item) return { reason: 'missing', path, handoff: null }
    if (!item.owner) return { reason: 'owner', path, handoff: null }
    for (const dependency of item.requires ?? []) {
      const result = inspect(dependency, path)
      if (result.reason === 'done') continue
      return result.reason === 'ready' ? { ...result, reason: 'wait' } : result
    }
    const required = item.approval
    if (
      required &&
      !votes.some(
        (v) =>
          v.ticket === item.id &&
          v.person === item.owner &&
          v.source === required.source &&
          v.authority === required.authority,
      )
    ) {
      return { reason: 'approval', path, handoff: item.owner }
    }
    if (required || item.done) return { reason: 'done', path, handoff: null }
    return { reason: 'ready', path, handoff: item.owner }
  }
  return inspect(id, [])
}

export function finishCheck(queue: readonly Ticket[], votes: readonly Vote[]) {
  if (blockers(queue, 'OPS-42', votes).reason !== 'ready')
    throw new Error('check_blocked')
  return queue.map((q) => (q.id === 'OPS-42' ? { ...q, done: true } : q))
}

// This ticket belongs to a four-person pool with an inclusive delegation cap for Hà.
export function currentCandidates(amount = 50_000_000) {
  if (!Number.isSafeInteger(amount) || amount <= 0)
    throw new RangeError('invalid_amount')
  return people
    .filter((p) => p !== 'Bình')
    .map((person) => ({
      person,
      reason:
        person === 'Hà' && amount > 50_000_000
          ? ('limit' as const)
          : eligibility(person, 'approve', amount, []),
    }))
}

export function assignCurrent(
  queue: readonly Ticket[],
  person: Person,
  amount = 50_000_000,
) {
  if (
    !currentCandidates(amount).some(
      (c) => c.person === person && c.reason === 'eligible',
    )
  ) {
    throw new Error('ineligible_owner')
  }
  return queue.map((item) =>
    item.id === 'OPS-44' ? { ...item, owner: person } : item,
  )
}
export type Mode = 'threshold' | 'typo' | 'ocr' | 'exception'
const original = 'v1 §4 · Cần người thứ hai duyệt từ 50 triệu đồng trở lên.'
const excerpts: Record<Mode, [string, string]> = {
  threshold: [original, 'v2 §4 · Cần người thứ hai duyệt trên 50 triệu đồng.'],
  typo: ['v1 §5 · Lưu biên bãn.', 'v2 §5 · Lưu biên bản.'],
  ocr: [original, 'v2 §4 · Cần người thứ hai duyệt [?] 50 triệu đồng.'],
  exception: [
    original,
    'v2 §4 · Cần người thứ hai duyệt từ 50 triệu đồng trở lên, trừ §8.',
  ],
}

// Restricted to the sample language. Unknown clauses never yield a clearance.
function decision(text: string, amount: number): boolean | null {
  const match =
    /§4 · Cần người thứ hai duyệt (từ|trên) (\d+) triệu đồng( trở lên)?\.$/.exec(
      text,
    )
  if (!match || (match[1] === 'từ') !== Boolean(match[3])) return null
  const boundary = Number(match[2]) * 1_000_000
  return match[1] === 'từ' ? amount >= boundary : amount > boundary
}
export function compare(mode: Mode = 'threshold') {
  const [before, after] = excerpts[mode]
  // The spelling-only fixture changes §5. The §4 decision is unchanged.
  const cases = [49_999_999, 50_000_000, 50_000_001].map((amount) => {
    const a = decision(mode === 'typo' ? original : before, amount)
    const b = decision(mode === 'typo' ? original : after, amount)
    return {
      amount,
      before: a,
      after: b,
      changed: a !== null && b !== null && a !== b,
    }
  })
  return {
    before,
    after,
    manual: cases.some((c) => c.before === null || c.after === null),
    cases,
  }
}

const dependencies: { clause: number; reviewer: Person }[] = [
  { clause: 4, reviewer: 'Duy' },
  { clause: 5, reviewer: 'Chi' },
]

// Supply the latest recorded approval for the affected clauses, irrespective of arrival order.
export function review(
  version: 2 | 3,
  changed: readonly number[] = [4],
  approvedVersion: 2 | 3 = 2,
  authorityVersion = 1,
  approvedAuthorityVersion = 1,
) {
  const current =
    approvedVersion === version && authorityVersion === approvedAuthorityVersion
  return dependencies.map((item) => ({
    ...item,
    status:
      changed.includes(item.clause) && !current
        ? ('reopen' as const)
        : ('approved' as const),
  }))
}

export type CertificateState =
  'verified' | 'expired' | 'revoked' | 'disputed' | 'rejected'
export function certificate(state: CertificateState) {
  if (state === 'revoked') return { state } as const
  return { state, person: 'Bình', role: 'write', version: 2 } as const
}
