import type { DatabaseSync } from 'node:sqlite'
import type { Actor } from '../shared/work.js'
import type { Assessment } from '../shared/assessment.js'
import { caseRevision } from './cases.js'
import { assessment, assess, lockedLabels } from './assessment.js'
import { freezeScores, frozenScores } from './scoring.js'

// Bind open forms to a generation of reviewers as well as to document content.
// Archival is append-only and occurs in the same transaction as role removal.
function generation(db: DatabaseSync) {
  const archive = db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='assessment_vote_archive'",
    )
    .get()
  const removed = archive
    ? db
        .prepare(
          'SELECT count(*) n FROM assessment_vote_archive WHERE revision=?',
        )
        .get(caseRevision)!.n
    : 0
  return caseRevision + '.' + removed
}

// The caller holds the application's write transaction through score persistence.
export function review(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
): Assessment {
  const read = () => {
    const result = assessment(db, actor)
    if (!result) throw Error('FORBIDDEN')
    return result
  }
  const token = generation(db)
  if (input.action !== 'assessment') {
    if (input.caseRevision !== token) throw Error('CONFLICT')
    if (input.action === 'resolveCase' && read().cases.some((c) => c.votes < 2))
      throw Error('INVALID_STATE')
    assess(db, actor, { ...input, caseRevision })
    if (input.action === 'lockCases') {
      const labels = lockedLabels(db)
      if (!labels) throw Error('INVALID_STATE')
      freezeScores(db, labels)
    }
  }
  const report = read()
  report.caseRevision = token
  if (report.locked) report.scores = frozenScores(db)
  else {
    const collecting = report.cases.some((c) => c.votes < 2)
    report.cases = report.cases.map(({ split, ...row }) =>
      collecting ? { ...row, status: 'open', canResolve: false } : row,
    )
  }
  return report
}
