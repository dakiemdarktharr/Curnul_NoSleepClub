import type { DatabaseSync } from 'node:sqlite'
import type { Dependency } from '../shared/session.js'
import type { Actor, Item } from '../shared/work.js'

function hasEdges(db: DatabaseSync) {
  return db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='work_dependencies'",
    )
    .get()
}

// A write starts at the changed prerequisite. For older workspaces also
// find approvals that predate a prerequisite's most recent verification.
// History sequence is workspace-wide, unlike timestamps or content versions.
export function staleApprovals(db: DatabaseSync, changed?: string) {
  const stale = new Set<string>()
  if (!hasEdges(db)) return stale
  const downstream = new Map<string, string[]>()
  const latest = new Map<string, number>()
  const verification = db.prepare(
    `SELECT seq FROM work_history WHERE item=? AND json_extract(event,'$.action')='verify'
      ORDER BY seq DESC LIMIT 1`,
  )
  function verifiedAt(id: string) {
    if (!latest.has(id)) latest.set(id, Number(verification.get(id)?.seq ?? 0))
    return latest.get(id)!
  }
  for (const row of db
    .prepare(
      `SELECT d.item,d.requires,json_extract(t.data,'$.state') IS NOT 'verified' AS blocked
     FROM work_dependencies d JOIN work_items w ON w.id=d.item
     LEFT JOIN work_items t ON t.id=d.requires
     WHERE json_extract(w.data,'$.state')='verified'`,
    )
    .iterate()) {
    const id = String(row.item)
    const target = String(row.requires)
    if (!downstream.has(target)) downstream.set(target, [])
    downstream.get(target)!.push(id)
    if (
      changed !== undefined
        ? target === changed
        : row.blocked || verifiedAt(target) > verifiedAt(id)
    )
      stale.add(id)
  }
  // Set iteration includes appended entries, visiting diamonds and loops once.
  for (const id of stale)
    for (const child of downstream.get(id) ?? []) stale.add(child)
  return stale
}

// Every reachable active cycle has an unverified first hop. Missing rows block.
const edges = `SELECT d.item,d.requires,w.id IS NULL AS missing,json_extract(w.data,'$.state') IS NOT 'verified' AS blocked
  FROM work_dependencies d LEFT JOIN work_items w ON w.id=d.requires`

export function blockedItems(db: DatabaseSync) {
  return hasEdges(db) ? `SELECT item FROM (${edges}) WHERE blocked` : undefined
}

export function requireUnblocked(db: DatabaseSync, id: string) {
  const blocked = blockedItems(db)
  if (blocked && db.prepare(`${blocked} AND item=? LIMIT 1`).get(id))
    throw Error('DEPENDENCY_BLOCKED')
}

export function checkDependencies(
  db: DatabaseSync,
  id: string,
  revision: unknown,
) {
  const history = db
    .prepare(
      `SELECT count(*) AS revision FROM work_history WHERE item=?
    HAVING max(json_extract(event,'$.action')='setDependency')`,
    )
    .get(id)
  if (history && revision !== history.revision) throw Error('STALE_VERSION')
  requireUnblocked(db, id)
}

// On finding a loop, every node still on the stack reaches that loop.
// Memoize successful and exhausted searches to visit each edge at most once.
function cycles(graph: Map<string, string[]>) {
  const known = new Map<string, string[] | null>()
  for (const root of graph.keys()) {
    if (known.has(root)) continue
    const stack = [{ id: root, next: 0 }]
    const index = new Map([[root, 0]])
    while (stack.length) {
      const node = stack[stack.length - 1]
      const next = graph.get(node.id)?.[node.next++]
      if (next === undefined) {
        known.set(node.id, null)
        index.delete(node.id)
        stack.pop()
        continue
      }
      const start = index.get(next)
      const loop =
        start === undefined
          ? known.get(next)
          : [...stack.slice(start).map((frame) => frame.id), next]
      if (loop) {
        for (const frame of stack) known.set(frame.id, loop)
        break
      }
      if (loop === undefined) {
        index.set(next, stack.length)
        stack.push({ id: next, next: 0 })
      }
    }
  }
  return known
}

export function dependencyView(db: DatabaseSync, actor: Actor, items: Item[]) {
  if (!items.length || !hasEdges(db)) return {}
  const owner = actor.role === 'owner'
  const visible = new Map(items.map((item) => [item.id, item.state]))
  const missing = new Map<string, number>()
  const direct = new Map<string, string[]>()
  const active = new Map<string, string[]>()
  const blocked = new Set<string>()
  for (const row of db
    .prepare(`${edges} ORDER BY d.item,d.requires`)
    .iterate()) {
    const id = String(row.item)
    if (!visible.has(id)) continue
    if (row.blocked) blocked.add(id)
    if (!owner) continue
    if (row.missing) missing.set(id, (missing.get(id) ?? 0) + 1)
    const target = String(row.requires)
    if (!direct.has(id)) direct.set(id, [])
    direct.get(id)!.push(target)
    if (row.blocked && visible.has(target) && visible.get(id) !== 'verified') {
      if (!active.has(id)) active.set(id, [])
      active.get(id)!.push(target)
    }
  }
  const loops = cycles(active)
  const dependencies: Dependency[] = []
  const witnesses = new Map<string[], Dependency[]>()
  for (const { id, state } of items) {
    if (state !== 'pending') continue
    const requires = direct.get(id)
    if (!requires && !blocked.has(id)) continue
    const entry: Dependency = { id, blocked: blocked.has(id) }
    if (missing.has(id)) entry.missing = missing.get(id)
    dependencies.push(entry)
    if (!requires?.every((target) => visible.has(target))) continue
    entry.requires = requires
    const loop = loops.get(id)
    if (loop) {
      if (!witnesses.has(loop)) witnesses.set(loop, [])
      witnesses.get(loop)!.push(entry)
    }
  }
  // Bound serialized output even for a long loop shared by many sources.
  // Prefer one complete witness per loop before showing repeated paths.
  let remaining = 4096
  for (const [loop, rows] of witnesses) {
    if (loop.length > remaining) continue
    rows[0].cycle = loop
    remaining -= loop.length
  }
  for (const [loop, rows] of witnesses) {
    for (let i = 1; i < rows.length && loop.length <= remaining; i++) {
      rows[i].cycle = loop
      remaining -= loop.length
    }
  }
  return dependencies.length ? { dependencies } : {}
}
