import type { DatabaseSync } from 'node:sqlite'
import type { Actor } from '../shared/work.js'
import {
  costFields,
  type CostSide,
  type CostScenario,
  type CostSnapshot,
} from '../shared/costScenario.js'

const keep = 12
const permitted = new Set([
  'action',
  'actorId',
  'sessionTag',
  'scenario',
  'revision',
])

function owner(db: DatabaseSync, actor: Actor) {
  return (
    actor.role === 'owner' &&
    !!db
      .prepare(
        "SELECT 1 FROM accounts WHERE id=? AND enabled=1 AND role='owner'",
      )
      .get(actor.id)
  )
}

function shape(
  value: unknown,
  keys: readonly string[],
): asserts value is Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(value, k))
  )
    throw Error('INVALID_INPUT')
}

function integer(value: unknown, min: number, max: number) {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  )
    throw Error('INVALID_INPUT')
  return value === 0 ? 0 : value
}

function side(value: unknown): CostSide {
  shape(value, costFields)
  const result = {} as CostSide
  for (const key of costFields) {
    const n = value[key]
    result[key] =
      n === null ? null : integer(n, 0, key.endsWith('Hours') ? 1e6 : 1e12)
  }
  if (costFields.every((key) => result[key] === null))
    throw Error('INVALID_INPUT')
  return result
}

// Construct in fixed field order so a reordered JSON retry compares identically.
function canonical(value: unknown): CostScenario {
  shape(value, ['cases', 'hourly', 'curnul', 'combined'])
  return {
    cases: integer(value.cases, 1, 1e7),
    hourly: value.hourly === null ? null : integer(value.hourly, 1, 1e7),
    curnul: side(value.curnul),
    combined: side(value.combined),
  }
}

function snapshots(db: DatabaseSync, limit: number): CostSnapshot[] {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='cost_scenarios'",
      )
      .get()
  )
    return []
  return db
    .prepare(
      'SELECT revision,saved,scenario FROM cost_scenarios ORDER BY revision DESC LIMIT ?',
    )
    .all(limit)
    .map((row) => ({
      revision: Number(row.revision),
      savedAt: String(row.saved),
      scenario: canonical(JSON.parse(String(row.scenario))),
    }))
}

export function readCosts(
  db: DatabaseSync,
  actor: Actor,
): CostSnapshot | undefined {
  return owner(db, actor) ? snapshots(db, 1)[0] : undefined
}

export function readCostHistory(
  db: DatabaseSync,
  actor: Actor,
): CostSnapshot[] {
  if (!owner(db, actor)) throw Error('FORBIDDEN')
  return snapshots(db, keep)
}

export function saveCosts(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
): CostSnapshot {
  db.exec('SAVEPOINT save_costs')
  try {
    if (!owner(db, actor)) throw Error('FORBIDDEN')
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      Object.keys(input).some((key) => !permitted.has(key)) ||
      (Object.hasOwn(input, 'action') && input.action !== 'saveCosts')
    )
      throw Error('INVALID_INPUT')
    const expected = integer(input.revision, 0, Number.MAX_SAFE_INTEGER)
    const scenario = canonical(input.scenario)
    const json = JSON.stringify(scenario)
    const current = snapshots(db, 1)[0]
    if (expected !== (current?.revision ?? 0)) {
      if (
        !current ||
        expected !== current.revision - 1 ||
        JSON.stringify(current.scenario) !== json
      )
        throw Error('STALE_VERSION')
      db.exec('RELEASE save_costs')
      return current
    }
    const revision = expected + 1
    if (!Number.isSafeInteger(revision)) throw Error('CAPACITY')
    const savedAt = new Date().toISOString()
    db.exec(
      'CREATE TABLE IF NOT EXISTS cost_scenarios(revision INTEGER PRIMARY KEY, saved TEXT NOT NULL, scenario TEXT NOT NULL) STRICT',
    )
    db.prepare(
      'INSERT INTO cost_scenarios(revision,saved,scenario) VALUES(?,?,?)',
    ).run(revision, savedAt, json)
    db.prepare('DELETE FROM cost_scenarios WHERE revision<=?').run(
      revision - keep,
    )
    db.exec('RELEASE save_costs')
    return { revision, savedAt, scenario }
  } catch (error) {
    db.exec('ROLLBACK TO save_costs; RELEASE save_costs')
    throw error
  }
}
