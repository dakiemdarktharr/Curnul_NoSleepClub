import type { DatabaseSync } from 'node:sqlite'
import type { RecognitionRow } from '../shared/recognition.js'
import type { Actor, WorkRole } from '../shared/work.js'
import { projectRole } from './projects.js'
import { sessionAllowed } from './federation.js'

const roles: WorkRole[] = ['detect', 'write', 'test', 'approve']

export function recognition(db: DatabaseSync, actor: Actor): RecognitionRow[] {
  if (
    actor.role !== 'owner' ||
    !db
      .prepare(
        "SELECT 1 FROM accounts WHERE id=? AND role='owner' AND enabled=1",
      )
      .get(actor.id)
  )
    throw Error('FORBIDDEN')

  const workspace = db
    .prepare(
      "SELECT 1 FROM pragma_table_info('meta') WHERE name='workspace_code'",
    )
    .get()
    ? String(
        db.prepare('SELECT workspace_code FROM meta').get()?.workspace_code ??
          '',
      )
    : ''
  if (!sessionAllowed(db, actor, workspace)) throw Error('FORBIDDEN')
  const result: RecognitionRow[] = roles.map((role) => ({
    role,
    eligible: 0,
    confirmed: 0,
    withdrawn: 0,
    undecided: 0,
  }))
  // A new verification resets consent even if the content version is unchanged.
  // Legacy rows without a verify event can still have an explicit withdrawal.
  const records = db
    .prepare(
      `
    SELECT a.id, a.role, w.contribution_role AS contribution,
      json_extract(w.data,'$.projectId') AS project,
      json_extract(w.data,'$.confirmed') AS confirmed,
      (SELECT json_extract(h.event,'$.action')
        FROM work_history h WHERE h.item=w.id
          AND json_extract(h.event,'$.version')=json_extract(w.data,'$.version')
          AND json_extract(h.event,'$.action') IN ('verify','confirm','withdraw')
        ORDER BY h.seq DESC LIMIT 1) AS consent
    FROM work_items w JOIN accounts a ON a.id=w.author
    WHERE a.enabled=1 AND a.role IN ('owner','member','reviewer')
      AND json_extract(w.data,'$.state')='verified'
  `,
    )
    .iterate()

  const membership = new Map<string, boolean>()
  const allowed = new Map<string, boolean>()
  for (const record of records) {
    const row = result.find((group) => group.role === record.contribution)
    if (!row) continue
    const author: Actor = {
      id: String(record.id),
      role: record.role as Actor['role'],
      name: '',
    }
    if (!allowed.has(author.id))
      allowed.set(author.id, sessionAllowed(db, author, workspace))
    if (!allowed.get(author.id)) continue
    if (record.project != null && record.project !== '') {
      const key = JSON.stringify([record.id, record.project])
      if (!membership.has(key)) {
        const role = projectRole(db, author, record.project)
        membership.set(
          key,
          role === 'member' || role === 'reviewer' || role === 'owner',
        )
      }
      if (!membership.get(key)) continue
    }
    row.eligible++
    if (record.confirmed === 1) row.confirmed++
    else if (record.consent === 'withdraw') row.withdrawn++
    else row.undecided++
  }
  return result
}
