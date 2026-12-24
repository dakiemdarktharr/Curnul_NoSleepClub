import { createHmac, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { PrivacyCase, RevisionPrivacy } from '../shared/revisionPrivacy.js'
import type { Actor, Item } from '../shared/work.js'
import { revisionPrivacy } from './revisionPrivacy.js'

function caseToken(cookie: string, entry: PrivacyCase, digest: string) {
  const { id, version, currentVersion, status, revision } = entry
  return createHmac('sha256', cookie)
    .update(
      JSON.stringify([
        'privacy-case-v1',
        id,
        version,
        currentVersion,
        digest,
        status,
        revision,
      ]),
    )
    .digest('hex')
}

function isStatus(value: unknown): value is PrivacyCase['status'] {
  return (
    value === 'open' ||
    value === 'investigating' ||
    value === 'escalated' ||
    value === 'falseAlarm'
  )
}

function integer(value: unknown, minimum: number): value is number {
  return (
    typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum
  )
}

export function privacyCases(
  db: DatabaseSync,
  actor: Actor,
  items: readonly Item[],
  input: Record<string, unknown>,
  cookie: string,
): { report: RevisionPrivacy; cases: PrivacyCase[] } {
  const { action, id, version, currentVersion, status, revision, token } = input
  const write = action === 'triagePrivacy'
  const allowed = ['action', 'actorId', 'sessionTag']
  if (write)
    allowed.push(
      'id',
      'version',
      'currentVersion',
      'status',
      'revision',
      'token',
    )
  if (
    (!write && action !== 'privacyCases') ||
    Object.keys(input).some((key) => !allowed.includes(key)) ||
    (write &&
      (typeof id !== 'string' ||
        !id ||
        !integer(version, 1) ||
        !integer(currentVersion, 1) ||
        !integer(revision, 0)))
  )
    throw Error('INVALID_INPUT')

  // A scan of an existing workspace must not create or migrate any tables.
  const saved = db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='privacy_cases'",
    )
    .get()
    ? db.prepare(
        'SELECT digest,status,revision FROM privacy_cases WHERE item=? AND version=?',
      )
    : undefined
  const cases: PrivacyCase[] = []
  let target: PrivacyCase | undefined
  let targetDigest = ''
  const report = revisionPrivacy(
    db,
    actor,
    items,
    (item, snapshot, kinds, digest) => {
      const entry: PrivacyCase = {
        id: item.id,
        version: snapshot,
        currentVersion: item.version,
        kinds,
        status: 'open',
        revision: 0,
        token: '',
      }
      const decision = saved?.get(item.id, snapshot)
      if (decision) {
        // A changed snapshot cannot inherit a decision or be overwritten by a stale tab.
        if (
          decision.digest !== digest ||
          !isStatus(decision.status) ||
          !integer(decision.revision, 1)
        ) {
          entry.changed = true
          if (integer(decision.revision, 1)) entry.revision = decision.revision
        } else {
          entry.status = decision.status
          entry.revision = decision.revision
        }
      }
      entry.token = caseToken(cookie, entry, digest)
      cases.push(entry)
      if (item.id === id && snapshot === version) {
        target = entry
        targetDigest = digest
      }
    },
  )
  if (!write) return { report, cases }
  if (
    !isStatus(status) ||
    typeof token !== 'string' ||
    !/^[a-f0-9]{64}$/.test(token)
  )
    throw Error('INVALID_INPUT')
  if (
    report.unreadable ||
    !target ||
    target.changed ||
    target.currentVersion !== currentVersion ||
    target.revision !== revision ||
    !timingSafeEqual(
      Buffer.from(token, 'hex'),
      Buffer.from(target.token, 'hex'),
    ) ||
    !Number.isSafeInteger(target.revision + 1)
  )
    throw Error('STALE_VERSION')
  if (target.status === status) throw Error('INVALID_STATE')

  db.exec(`CREATE TABLE IF NOT EXISTS privacy_cases (
    item TEXT NOT NULL, version INTEGER NOT NULL, digest TEXT NOT NULL,
    status TEXT NOT NULL, revision INTEGER NOT NULL, PRIMARY KEY(item,version)
  )`)
  const result = db
    .prepare(
      `INSERT INTO privacy_cases(item,version,digest,status,revision)
    VALUES (?,?,?,?,?)
    ON CONFLICT(item,version) DO UPDATE SET status=excluded.status,revision=excluded.revision
    WHERE privacy_cases.digest=excluded.digest AND privacy_cases.revision=excluded.revision-1`,
    )
    .run(target.id, target.version, targetDigest, status, target.revision + 1)
  if (result.changes !== 1) throw Error('STALE_VERSION')
  target.status = status
  target.revision++
  target.token = caseToken(cookie, target, targetDigest)
  return { report, cases }
}
