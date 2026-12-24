import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { readCosts, readCostHistory, saveCosts } from '../server/costs'
import type { Actor } from '../shared/work'
import { costFields, type CostSide } from '../shared/costScenario'

const owner: Actor = { id: 'o', name: 'Demo', role: 'owner' }
const blank: CostSide = {
  license: null,
  setup: null,
  operations: null,
  api: null,
  reviewHours: null,
  correctionHours: null,
  maintenanceHours: null,
  remaining: null,
}
const scenario = {
  cases: 1,
  hourly: null,
  curnul: { ...blank, license: 0 },
  combined: { ...blank, reviewHours: 0 },
}
const input = { action: 'saveCosts', revision: 0, scenario }
let db: DatabaseSync
beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY,role TEXT,enabled INTEGER);
    INSERT INTO accounts VALUES('o','owner',1),('old','owner',0),('r','reviewer',1)`)
})
afterEach(() => db.close())

it('checks live ownership on reads and writes and creates the table only on first valid save', () => {
  db.exec('PRAGMA query_only=ON')
  expect(readCosts(db, owner)).toBeUndefined()
  expect(readCostHistory(db, owner)).toEqual([])
  db.exec('PRAGMA query_only=OFF')
  expect(() => saveCosts(db, owner, { ...input, revision: 1 })).toThrow(
    'STALE_VERSION',
  )
  expect(
    db.prepare("SELECT 1 FROM sqlite_schema WHERE name='cost_scenarios'").get(),
  ).toBeUndefined()
  const first = saveCosts(db, owner, {
    ...input,
    actorId: owner.id,
    sessionTag: 'synthetic',
  })
  expect(first).toEqual({ revision: 1, savedAt: expect.any(String), scenario })
  expect(new Date(first.savedAt).toISOString()).toBe(first.savedAt)
  expect(readCosts(db, owner)).toEqual(first)
  expect(readCostHistory(db, owner)).toEqual([first])
  db.exec("UPDATE accounts SET enabled=0 WHERE id='o'")
  for (const user of [
    owner,
    { ...owner, id: 'r' },
    { ...owner, id: 'old' },
    { ...owner, id: 'missing' },
    { ...owner, role: 'member' as const },
  ]) {
    expect(readCosts(db, user)).toBeUndefined()
    expect(() => readCostHistory(db, user)).toThrow('FORBIDDEN')
    expect(() => saveCosts(db, user, input)).toThrow('FORBIDDEN')
  }
})

it('canonicalizes nested key order and retries only the preceding request without writes', () => {
  const first = saveCosts(db, owner, input)
  const changes = () => db.prepare('SELECT total_changes() AS n').get()!.n
  const before = changes()
  const reordered = Object.fromEntries(
    Object.entries(scenario.curnul).reverse(),
  )
  const retry = {
    revision: 0,
    scenario: {
      combined: scenario.combined,
      curnul: reordered,
      hourly: null,
      cases: 1,
    },
  }
  expect(saveCosts(db, owner, retry)).toEqual(first)
  expect(changes()).toBe(before)
  expect(() =>
    saveCosts(db, owner, { ...retry, scenario: { ...scenario, hourly: 1 } }),
  ).toThrow('STALE_VERSION')
  const second = saveCosts(db, owner, { ...input, revision: 1 })
  expect(second.revision).toBe(2)
  expect(() => saveCosts(db, owner, retry)).toThrow('STALE_VERSION')
  expect(readCostHistory(db, owner)).toEqual([second, first])
})

it('rejects malformed objects, unknown fields, missing inputs, empty sides and invalid counts', () => {
  const bad = (data: Record<string, unknown>) =>
    expect(() => saveCosts(db, owner, data)).toThrow('INVALID_INPUT')
  bad({ ...input, untrusted: 'x' })
  bad({ ...input, action: 'costs' })
  for (const revision of [null, -1, 0.5, '0', NaN, undefined])
    bad({ ...input, revision })
  for (const value of [
    null,
    [],
    {},
    { ...scenario, unexpected: 1 },
    { ...scenario, combined: blank },
    { ...scenario, curnul: blank },
    { ...scenario, curnul: { ...scenario.curnul, extra: 1 } },
    { ...scenario, combined: { reviewHours: 0 } },
  ])
    bad({ ...input, scenario: value })
  for (const n of [
    undefined,
    null,
    false,
    '1',
    0,
    -1,
    0.5,
    1e7 + 1,
    Infinity,
    NaN,
  ]) {
    bad({ ...input, scenario: { ...scenario, cases: n } })
    if (n !== null) bad({ ...input, scenario: { ...scenario, hourly: n } })
  }
  expect(readCostHistory(db, owner)).toEqual([])
})

it('distinguishes zero from unknown and enforces separate hours and VND bounds on both sides', () => {
  const high = {
    license: 1e12,
    setup: 1e12,
    operations: 1e12,
    api: 1e12,
    remaining: 1e12,
    reviewHours: 1e6,
    correctionHours: 1e6,
    maintenanceHours: 1e6,
  }
  for (const side of ['curnul', 'combined'])
    for (const key of costFields) {
      for (const value of [high[key] + 1, -1, 1.2, '0', false, undefined]) {
        expect(() =>
          saveCosts(db, owner, {
            ...input,
            scenario: { ...scenario, [side]: { ...high, [key]: value } },
          }),
        ).toThrow('INVALID_INPUT')
      }
    }
  const max = { cases: 1e7, hourly: 1e7, curnul: high, combined: high }
  expect(saveCosts(db, owner, { ...input, scenario: max }).scenario).toEqual(
    max,
  )
})

it('retains twelve newest revisions and atomically rolls back pruning failures and outer transaction cancellations', () => {
  for (let i = 0; i < 15; i++)
    saveCosts(db, owner, {
      revision: i,
      scenario: { ...scenario, cases: i + 1 },
    })
  const history = readCostHistory(db, owner)
  expect(history.map((r) => r.revision)).toEqual(
    Array.from({ length: 12 }, (_, i) => 15 - i),
  )
  expect(history.map((r) => r.scenario.cases)).toEqual(
    history.map((r) => r.revision),
  )
  expect(db.prepare('SELECT count(*) AS n FROM cost_scenarios').get()!.n).toBe(
    12,
  )
  db.exec(
    "CREATE TRIGGER fail_prune BEFORE DELETE ON cost_scenarios BEGIN SELECT RAISE(ABORT,'INTERRUPTED'); END",
  )
  expect(() => saveCosts(db, owner, { ...input, revision: 15 })).toThrow(
    'INTERRUPTED',
  )
  expect(readCostHistory(db, owner)).toEqual(history)
  db.exec('DROP TRIGGER fail_prune; BEGIN IMMEDIATE')
  expect(saveCosts(db, owner, { ...input, revision: 15 }).revision).toBe(16)
  db.exec('ROLLBACK')
  expect(readCostHistory(db, owner)).toEqual(history)
})
