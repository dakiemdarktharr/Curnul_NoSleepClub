import type { Label } from '../shared/assessment.js'
import type { AutomationRow, EvaluationScore } from '../shared/trials.js'
import { cases } from './cases.js'
import { predict } from './scoring.js'

function valid(value: Label | undefined): value is Label {
  return (
    !!value &&
    ['changed', 'same', 'uncertain'].includes(value.decision) &&
    [1, 2, 3].includes(value.clause)
  )
}

// Both axes use the same three mutually exclusive outcomes. A correct
// decision citing the wrong clause is still an incorrect answer.
function outcome(gold: Label, answer: Label | null) {
  if (!answer || answer.decision === 'uncertain') return 2
  return answer.decision === gold.decision && answer.clause === gold.clause
    ? 0
    : 1
}

function empty(
  split: AutomationRow['split'],
  method: AutomationRow['method'],
): AutomationRow {
  return {
    split,
    method,
    total: 0,
    important: 0,
    detected: 0,
    falseAlarms: 0,
    citations: 0,
    correctCitations: 0,
    unsafe: 0,
    matrix: Array.from({ length: 3 }, () => [0, 0, 0]),
  }
}

function count(
  score: AutomationRow,
  gold: Label,
  baseline: number,
  prediction: Label | null,
) {
  const result = outcome(gold, prediction)
  score.matrix[baseline][result]++
  score.total++
  if (gold.decision === 'changed') {
    score.important++
    if (prediction?.decision === 'changed') score.detected++
  } else if (gold.decision === 'uncertain') {
    if (result !== 2) score.unsafe++
  } else if (prediction?.decision === 'changed') score.falseAlarms++
  if (prediction && result !== 2) {
    score.citations++
    if (prediction.clause === gold.clause) score.correctCitations++
  }
}

export function automationScores(
  labels: Map<string, Label>,
  responses?: Map<string, Label | null>,
): AutomationRow[] {
  if (labels.size !== cases.length) throw Error('INVALID_STATE')
  if (responses) {
    for (const [id, answer] of responses)
      if (!labels.has(id) || (answer !== null && !valid(answer)))
        throw Error('INVALID_STATE')
  }
  const complete = responses?.size === cases.length
  return (['dev', 'evaluation'] as const).flatMap((split) => {
    const text = empty(split, 'text')
    const rules = empty(split, 'rules')
    const vnpt = empty(split, 'vnpt')
    const hybrid = empty(split, 'hybrid')
    for (const example of cases) {
      if (example.split !== split) continue
      const gold = labels.get(example.id)
      if (!valid(gold)) throw Error('INVALID_STATE')
      const baseline = predict('rules', example)
      const index = outcome(gold, baseline)
      count(text, gold, index, predict('text', example))
      count(rules, gold, index, baseline)
      if (!complete) continue
      const answer = responses.get(example.id) ?? null
      const agreement =
        answer &&
        baseline &&
        answer.decision === baseline.decision &&
        answer.clause === baseline.clause
      count(vnpt, gold, index, answer)
      count(hybrid, gold, index, agreement ? answer : null)
    }
    return complete ? [text, rules, vnpt, hybrid] : [text, rules]
  })
}

// Derive the existing provider summaries from the same predictions and
// denominators. Deferred answers have no citation.
export function providerScores(rows: AutomationRow[]): EvaluationScore[] {
  return rows.flatMap(({ method, matrix, ...counts }) => {
    if (method !== 'vnpt' && method !== 'hybrid') return []
    return [
      {
        method,
        ...counts,
        missed: counts.important - counts.detected,
        deferred: counts.total - counts.citations,
      },
    ]
  })
}

export function evaluationScores(
  labels: Map<string, Label>,
  responses: Map<string, Label | null>,
): EvaluationScore[] {
  if (responses.size < cases.length) return []
  return providerScores(automationScores(labels, responses))
}
