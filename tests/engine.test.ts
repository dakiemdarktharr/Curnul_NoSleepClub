import { describe, expect, it } from 'vitest'
import {
  assignCurrent,
  blockers,
  currentCandidates,
  tickets,
  finishCheck,
  concurrentShortfall,
} from '../src/engine'
import {
  certificate,
  compare,
  events,
  linkEvidence,
  reconcile,
  review,
  secondEvent,
  simulate,
  suggestLinks,
  type Evidence,
} from '../src/engine'

describe('T10 · follow current dependencies independently of absence forecasts', () => {
  const valid = {
    ticket: 'OPS-41',
    person: 'Bình',
    source: 3,
    authority: 2,
  } as const
  it('names the exact path and handoff and releases only affected tickets', () => {
    expect(blockers(tickets, 'OPS-43')).toEqual({
      reason: 'approval',
      path: ['OPS-43', 'OPS-42', 'OPS-41'],
      handoff: 'Bình',
    })
    expect(() => finishCheck(tickets, [])).toThrow('check_blocked')
    expect(blockers(tickets, 'OPS-41', [valid]).reason).toBe('done')
    expect(blockers(tickets, 'OPS-42', [valid]).reason).toBe('ready')
    expect(blockers(tickets, 'OPS-43', [valid])).toEqual({
      reason: 'wait',
      path: ['OPS-43', 'OPS-42'],
      handoff: 'Duy',
    })
    const completed = finishCheck(tickets, [valid])
    expect(blockers(completed, 'OPS-43', [valid]).reason).toBe('ready')
    expect(
      blockers(
        completed.filter((q) => q.id !== 'OPS-47'),
        'OPS-43',
        [valid],
      ).reason,
    ).toBe('missing')
    expect(blockers(tickets, 'OPS-44', [valid]).reason).toBe('owner')
    expect(blockers(tickets, 'OPS-45', [valid]).reason).toBe('cycle')
  })
  it('rejects stale source, authority, wrong person and wrong ticket without undoing valid approvals', () => {
    const stale = [
      { ...valid, source: 2 },
      { ...valid, authority: 1 },
      { ...valid, person: 'An' as const },
      { ...valid, ticket: 'OPS-42' },
    ]
    expect(blockers(tickets, 'OPS-43', stale).reason).toBe('approval')
    expect(blockers(tickets, 'OPS-43', [valid, ...stale]).reason).toBe('wait')
  })
  it('distinguishes a cycle from an absent dependency', () => {
    expect(blockers(tickets, 'OPS-45').path).toEqual([
      'OPS-45',
      'OPS-46',
      'OPS-45',
    ])
    expect(
      blockers(
        tickets.filter((t) => t.id !== 'OPS-42'),
        'OPS-43',
      ).reason,
    ).toBe('missing')
  })
})

describe('T9 · assign the actual OPS-44 review', () => {
  it('permits only authorized independent owners and preserves all other tickets', () => {
    expect(
      currentCandidates()
        .filter((c) => c.reason === 'eligible')
        .map((c) => c.person),
    ).toEqual(['Hà'])
    expect(
      currentCandidates(50_000_001).some((c) => c.reason === 'eligible'),
    ).toBe(false)
    expect(() => assignCurrent(tickets, 'Hà', 50_000_001)).toThrow(
      'ineligible_owner',
    )
    for (const person of ['An', 'Chi', 'Duy', 'Bình'] as const) {
      expect(() => assignCurrent(tickets, person)).toThrow('ineligible_owner')
    }
    const assigned = assignCurrent(tickets, 'Hà')
    expect(blockers(assigned, 'OPS-44')).toEqual({
      reason: 'ready',
      path: ['OPS-44'],
      handoff: 'Hà',
    })
    expect(blockers(tickets, 'OPS-44').reason).toBe('owner')
    expect(blockers(assigned, 'OPS-43').reason).toBe('approval')
  })
})

it('reports a concurrent gap when each control separately has only Duy available', () => {
  const rows = simulate(['Bình'], false, 49_999_999)
  expect(rows.every((r) => !r.blocked)).toBe(true)
  expect(concurrentShortfall(rows)).toBe(1)
  expect(concurrentShortfall(simulate(['Bình'], true, 49_999_999))).toBe(0)
  expect(concurrentShortfall(simulate(['Bình', 'Duy']))).toBe(2)
})

describe('T4 · compare the supplied excerpts independently of review history', () => {
  it('changes only the exact boundary and identifies both sources', () => {
    const report = compare()
    expect(report.before).toContain('v1 §4')
    expect(report.after).toContain('v2 §4')
    expect(report.manual).toBe(false)
    expect(report.cases).toEqual([
      { amount: 49_999_999, before: false, after: false, changed: false },
      { amount: 50_000_000, before: true, after: false, changed: true },
      { amount: 50_000_001, before: true, after: true, changed: false },
    ])
  })
  it('ignores spelling in an unrelated section', () => {
    const report = compare('typo')
    expect(report.manual).toBe(false)
    expect(report.cases.every((c) => !c.changed && c.before === c.after)).toBe(
      true,
    )
  })
  it.each(['ocr', 'exception'] as const)(
    'defers %s to manual review',
    (mode) => {
      const report = compare(mode)
      expect(report.manual).toBe(true)
      expect(report.cases.every((c) => c.after === null)).toBe(true)
    },
  )
})

describe('T5 · acceptance IDs, contributors and provenance', () => {
  it('preserves each day, source and role under replay and reordering', () => {
    const result = reconcile([...events, ...events].reverse())
    expect(result).toEqual(reconcile(events))
    expect(result.outcomes).toHaveLength(1)
    const [outcome] = result.outcomes
    expect(outcome.events).toEqual(events)
    expect(outcome.events.filter((e) => e.source === 'edit')).toHaveLength(5)
    expect(outcome.events.filter((e) => e.source === 'ticket')).toHaveLength(3)
    expect(outcome.roles).toEqual([
      { person: 'An', role: 'detect' },
      { person: 'Bình', role: 'write' },
      { person: 'Chi', role: 'test' },
      { person: 'Duy', role: 'approve' },
    ])
  })
  it('keeps identical titles and even reused acceptance IDs separate across units', () => {
    expect(reconcile([...events, secondEvent]).outcomes).toHaveLength(2)
    expect(
      reconcile([...events, { ...secondEvent, outcome: 'OUT-01' }]).outcomes,
    ).toHaveLength(2)
  })
  it('retains counts and independent work after a corrected attribution', () => {
    const mistaken: Evidence = { ...secondEvent, role: 'write' }
    const before = reconcile([...events, mistaken])
    const after = reconcile([...events, secondEvent])
    expect(before.outcomes.length).toBe(after.outcomes.length)
    expect(before.outcomes[0]).toEqual(after.outcomes[0])
    expect(after.outcomes[1].roles).toEqual([{ person: 'Chi', role: 'test' }])
    expect(() => reconcile([mistaken, secondEvent])).toThrow(
      'conflicting_event',
    )
  })
  it('requires explicit owner approval for suggestions and never crosses units', () => {
    const loose = { ...events[0], id: 'T-99', outcome: null }
    const input = [...events, secondEvent, loose]
    expect(reconcile(input).pending).toEqual([loose])
    expect(suggestLinks(input)).toEqual([
      { event: loose, outcome: 'OUT-01', reason: 'same_unit_title' },
    ])
    expect(() => linkEvidence(input, loose.id, 'OUT-01', 'An')).toThrow(
      'owner_required',
    )
    expect(() => linkEvidence(input, loose.id, 'OUT-02', 'Duy')).toThrow(
      'ambiguous_or_missing_link',
    )
    const linked = reconcile(linkEvidence(input, loose.id, 'OUT-01', 'Duy'))
    expect(linked.pending).toEqual([])
    expect(linked.outcomes[0].events).toHaveLength(9)
    expect(loose.outcome).toBeNull()
  })
})

describe('T6 · dependency map, historical credit and disclosure', () => {
  it('reopens only the supplied dependency on restoration', () => {
    expect(review(2).every((c) => c.status === 'approved')).toBe(true)
    expect(review(3)).toEqual([
      { clause: 4, reviewer: 'Duy', status: 'reopen' },
      { clause: 5, reviewer: 'Chi', status: 'approved' },
    ])
    expect(review(3, [5]).map((c) => c.status)).toEqual(['approved', 'reopen'])
    expect(review(3, []).every((c) => c.status === 'approved')).toBe(true)
    expect(certificate('verified')).toEqual({
      person: 'Bình',
      role: 'write',
      version: 2,
      state: 'verified',
    })
  })
  it('requires matching document and authority versions for an affected approval', () => {
    expect(review(3, [4], 2)[0].status).toBe('reopen')
    expect(review(3, [4], 3, 2, 1)[0].status).toBe('reopen')
    expect(review(3, [4], 3, 2, 2)[0].status).toBe('approved')
  })
  it('projects an allowlist excluding internal source metadata and hides revoked details', () => {
    for (const state of ['expired', 'disputed', 'rejected'] as const) {
      expect(certificate(state)).toEqual({
        person: 'Bình',
        role: 'write',
        version: 2,
        state,
      })
    }
    expect(certificate('revoked')).toEqual({ state: 'revoked' })
  })
})

describe('T9–11 · staffing constraints and absence impact', () => {
  it('locates the uncovered control and explains each exclusion', () => {
    expect(simulate([]).map((row) => row.eligible)).toEqual([
      ['An'],
      ['Duy'],
      ['Bình'],
    ])
    const rows = simulate()
    expect(rows.filter((row) => row.blocked).map((row) => row.step)).toEqual([
      'approve',
    ])
    expect(rows[2].candidates).toEqual([
      { person: 'An', reason: 'conflict' },
      { person: 'Bình', reason: 'absent' },
      { person: 'Chi', reason: 'expired' },
      { person: 'Duy', reason: 'limit' },
    ])
  })
  it('restores only approval with a valid backup and respects additional absences', () => {
    expect(simulate(['Bình'], true).map((r) => r.eligible)).toEqual([
      ['An'],
      ['Duy'],
      ['Hà'],
    ])
    expect(simulate(['Bình', 'Hà'], true)[2].blocked).toBe(true)
    expect(simulate(['Duy'], true)[1].blocked).toBe(true)
  })
  it('enforces the exclusive limit and fails closed on invalid amounts', () => {
    expect(simulate(['Bình'], false, 49_999_999)[2].eligible).toEqual(['Duy'])
    expect(simulate(['Bình'], false, 50_000_001)[2].eligible).toEqual([])
    expect(() => simulate([], false, NaN)).toThrow('invalid_amount')
    expect(() => simulate([], false, -1)).toThrow('invalid_amount')
  })
})
