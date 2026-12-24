import type { DatabaseSync } from 'node:sqlite'

type Item = { author: string; data: string; history: string[] }
type Source = { version: number; title: string }
type Direction = 'unchanged' | 'advanced' | 'regressed' | 'diverged'

function invalid(): never {
  throw Error('INVALID_ARCHIVE')
}

function hasTable(db: DatabaseSync, name: string) {
  return !!db
    .prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?")
    .get(name)
}

function policy(db: DatabaseSync) {
  if (!hasTable(db, 'workspace_pilot')) return JSON.stringify([0, 0, null])
  const [row, extra] = db.prepare('SELECT * FROM workspace_pilot LIMIT 2').all()
  if (
    !row ||
    extra ||
    row.id !== 1 ||
    (row.locked !== 0 && row.locked !== 1) ||
    typeof row.revision !== 'number' ||
    !Number.isSafeInteger(row.revision) ||
    row.revision < 0 ||
    (row.guard != null && typeof row.guard !== 'string')
  )
    invalid()
  return JSON.stringify([row.locked, row.revision, row.guard ?? null])
}

function sources(db: DatabaseSync) {
  const result = new Map<string, Source>()
  if (!hasTable(db, 'intake_events')) return result
  const versionColumn = db
    .prepare(
      "SELECT 1 FROM pragma_table_info('intake_events') WHERE name='version'",
    )
    .get()
    ? 'version'
    : '1 AS version'
  for (const { source, id, title, version } of db
    .prepare('SELECT source,id,title,' + versionColumn + ' FROM intake_events')
    .iterate()) {
    const key = JSON.stringify([source, id])
    if (
      typeof source !== 'string' ||
      typeof id !== 'string' ||
      typeof title !== 'string' ||
      typeof version !== 'number' ||
      !Number.isSafeInteger(version) ||
      version < 1 ||
      result.has(key)
    )
      invalid()
    result.set(key, { version, title })
  }
  return result
}

function snapshot(db: DatabaseSync) {
  // Sanitized backups disable non-owners. This is a historical identity
  // comparison, so enabled and all login material are deliberately ignored.
  const members = new Map<string, string>()
  for (const { id, role } of db
    .prepare('SELECT id,role FROM accounts')
    .iterate()) {
    if (typeof id !== 'string' || typeof role !== 'string' || members.has(id))
      invalid()
    members.set(id, role)
  }
  const items = new Map<string, Item>()
  for (const { id, author, data } of db
    .prepare('SELECT id,author,data FROM work_items')
    .iterate()) {
    if (
      typeof id !== 'string' ||
      typeof author !== 'string' ||
      typeof data !== 'string' ||
      !members.has(author) ||
      items.has(id)
    )
      invalid()
    const record = JSON.parse(data)
    if (record?.id !== id || record.authorId !== author) invalid()
    items.set(id, { author, data, history: [] })
  }
  let events = 0
  // The row number determines order only. Unrelated items can interleave
  // differently in two independently written copies of the same workspace.
  for (const { item, actor, actor_role, event, revision } of db
    .prepare(
      'SELECT item,actor,actor_role,event,revision FROM work_history ORDER BY rowid',
    )
    .iterate()) {
    const record = typeof item === 'string' && items.get(item)
    if (
      !record ||
      typeof actor !== 'string' ||
      typeof actor_role !== 'string' ||
      typeof event !== 'string' ||
      (revision !== null && typeof revision !== 'string')
    )
      invalid()
    record.history.push(JSON.stringify([actor, actor_role, event, revision]))
    events++
  }
  for (const item of items.values()) if (!item.history.length) invalid()
  return { items, events, members, sources: sources(db), policy: policy(db) }
}

function itemChange(a: Item, b: Item): Direction {
  if (a.author !== b.author) return 'diverged'
  const shared = Math.min(a.history.length, b.history.length)
  for (let i = 0; i < shared; i++) {
    if (a.history[i] !== b.history[i]) return 'diverged'
  }
  if (a.history.length !== b.history.length)
    return a.history.length < b.history.length ? 'advanced' : 'regressed'
  return a.data === b.data ? 'unchanged' : 'diverged'
}

function sourceChange(a: Source, b: Source): Direction {
  if (a.version !== b.version)
    return a.version < b.version ? 'advanced' : 'regressed'
  return a.title === b.title ? 'unchanged' : 'diverged'
}

function changes<T>(
  a: Map<string, T>,
  b: Map<string, T>,
  compare: (a: T, b: T) => Direction,
) {
  const counts = {
    added: 0,
    missing: 0,
    unchanged: 0,
    advanced: 0,
    regressed: 0,
    diverged: 0,
  }
  for (const [key, previous] of a) {
    const current = b.get(key)
    if (current === undefined) counts.missing++
    else counts[compare(previous, current)]++
  }
  for (const key of b.keys()) if (!a.has(key)) counts.added++
  return counts
}

// Call on authenticated, schema-checked copies before applying restore resets.
export function compareArchives(before: DatabaseSync, after: DatabaseSync) {
  try {
    const a = snapshot(before)
    const b = snapshot(after)
    const membership = { added: 0, missing: 0, roleChanged: 0 }
    for (const [id, role] of a.members) {
      if (!b.members.has(id)) membership.missing++
      else if (b.members.get(id) !== role) membership.roleChanged++
    }
    for (const id of b.members.keys())
      if (!a.members.has(id)) membership.added++
    return {
      items: changes(a.items, b.items, itemChange),
      events: { before: a.events, after: b.events },
      sources: changes(a.sources, b.sources, sourceChange),
      membership,
      policyChanged: a.policy !== b.policy,
    }
  } catch {
    // Avoid leaking SQL or JSON diagnostics from private archives.
    return invalid()
  }
}
