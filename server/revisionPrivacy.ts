import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { PrivacyKind } from '../shared/privacy.js'
import { privacyInventory } from '../shared/privacyInventory.js'
import type { RevisionPrivacy } from '../shared/revisionPrivacy.js'
import type { Actor, Item } from '../shared/work.js'

const snapshotActions = new Set([
  'create',
  'revise',
  'expireEvidence',
  'restore',
])
const textFields = [
  'title',
  'evidence',
  'source',
  'author',
  'reviewer',
  'note',
] as const

function parseObject(raw: unknown): Record<string, unknown> | undefined {
  if (typeof raw !== 'string') return
  try {
    const value = JSON.parse(raw)
    if (value && typeof value === 'object' && !Array.isArray(value))
      return value
  } catch {
    // Parser errors may contain part of the stored text.
  }
}

function readRevision(
  item: Item,
  version: number,
  raw: unknown,
): Item | undefined {
  const data = parseObject(raw)
  if (
    !data ||
    data.id !== item.id ||
    data.authorId !== item.authorId ||
    data.version !== version ||
    textFields.some((key) => typeof data[key] !== 'string') ||
    (data.linked !== undefined && typeof data.linked !== 'boolean')
  )
    return
  // Event actors and notes are covered separately by the visible inventory.
  return { ...item, ...data, linked: data.linked, history: [] }
}

type OnFlagged = (
  item: Item,
  version: number,
  kinds: PrivacyKind[],
  digest: string,
) => void

export function revisionPrivacy(
  db: DatabaseSync,
  actor: Actor,
  items: readonly Item[],
  onFlagged?: OnFlagged,
): RevisionPrivacy {
  if (
    actor.role !== 'owner' ||
    !db
      .prepare(
        "SELECT 1 FROM accounts WHERE id=? AND enabled=1 AND role='owner'",
      )
      .get(actor.id)
  )
    throw Error('FORBIDDEN')

  return scanRevisionFindings(db, items, onFlagged)
}

// Internal scanner. Callers authorize either an owner report or specific author tasks.
export function scanRevisionFindings(
  db: DatabaseSync,
  items: readonly Item[],
  onFlagged?: OnFlagged,
): RevisionPrivacy {
  const report: RevisionPrivacy = {
    records: items.length,
    flaggedRecords: 0,
    revisions: 0,
    flaggedRevisions: 0,
    unreadable: 0,
    categories: {
      email: 0,
      phone: 0,
      identifier: 0,
      secret: 0,
      privateLink: 0,
      confidential: 0,
    },
  }
  const history = db.prepare(
    'SELECT event,revision FROM work_history WHERE item=? ORDER BY seq',
  )
  for (const item of items) {
    const versions = new Set<number>()
    let unversioned = 0
    let flagged = false
    for (const row of history.iterate(item.id)) {
      const event = parseObject(row.event)
      const action = event?.action
      const version = event?.version
      const expected = typeof action === 'string' && snapshotActions.has(action)
      // Reopening a dependency advances the version without copying evidence.
      const reopened = action === 'dependencyReopen'
      if (!expected && !reopened && row.revision === null) continue
      if (
        typeof version !== 'number' ||
        !Number.isSafeInteger(version) ||
        version < 1 ||
        version > item.version
      ) {
        report.unreadable++
        unversioned++
        continue
      }
      if (!expected && !reopened) {
        // A metadata-only event cannot introduce a saved content version.
        report.unreadable++
        continue
      }
      if (versions.has(version)) {
        report.unreadable++
        continue
      }
      versions.add(version)
      if ((action === 'create') !== (version === 1)) {
        report.unreadable++
        continue
      }
      if (reopened) {
        if (row.revision !== null) report.unreadable++
        continue
      }

      const revision = readRevision(item, version, row.revision)
      if (!revision) {
        report.unreadable++
        continue
      }
      report.revisions++
      const [finding] = privacyInventory([revision])
      if (!finding) continue
      flagged = true
      report.flaggedRevisions++
      const kinds = new Set(finding.fields.flatMap((field) => field.kinds))
      for (const kind of kinds) report.categories[kind]++
      if (onFlagged) {
        const categories = [...kinds].sort()
        const digest = createHash('sha256')
          .update(JSON.stringify([row.revision, categories]))
          .digest('hex')
        onFlagged(item, version, categories, digest)
      }
    }
    // Count absent rows too, without counting an invalid event version twice.
    report.unreadable += Math.max(0, item.version - versions.size - unversioned)
    if (flagged) report.flaggedRecords++
  }
  return report
}
