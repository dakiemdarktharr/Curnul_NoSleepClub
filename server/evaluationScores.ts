import type { Label } from '../shared/assessment.js'
import type { EvaluationScore } from '../shared/trials.js'
import { cases } from './cases.js'
import { predict } from './scoring.js'

function valid(value: Label | undefined): value is Label {
  return (
    !!value &&
    ['changed', 'same', 'uncertain'].includes(value.decision) &&
    [1, 2, 3].includes(value.clause)
  )
}

function count(score: EvaluationScore, gold: Label, prediction: Label | null) {
  score.total++
  if (gold.decision === 'changed') {
    score.important++
    if (prediction?.decision === 'changed') score.detected++
    else score.missed++
  } else if (gold.decision === 'uncertain') {
    if (prediction) score.unsafe++
  } else if (prediction?.decision === 'changed') score.falseAlarms++
  if (!prediction) score.deferred++
  else {
    score.citations++
    if (prediction.clause === gold.clause) score.correctCitations++
  }
}

export function evaluationScores(
  labels: Map<string, Label>,
  responses: Map<string, Label | null>,
): EvaluationScore[] {
  if (responses.size < cases.length) return []
  if (responses.size !== cases.length || labels.size !== cases.length)
    throw Error('INVALID_STATE')
  return (['dev', 'evaluation'] as const).flatMap((split) => {
    const empty = {
      split,
      total: 0,
      important: 0,
      detected: 0,
      missed: 0,
      falseAlarms: 0,
      deferred: 0,
      citations: 0,
      correctCitations: 0,
      unsafe: 0,
    }
    const vnpt: EvaluationScore = { ...empty, method: 'vnpt' }
    const hybrid: EvaluationScore = { ...empty, method: 'hybrid' }
    for (const example of cases) {
      if (example.split !== split) continue
      const gold = labels.get(example.id)
      const answer = responses.get(example.id)
      if (!valid(gold) || (answer !== null && !valid(answer)))
        throw Error('INVALID_STATE')
      const definitive = answer?.decision === 'uncertain' ? null : answer
      const rules = predict('rules', example)
      const agreement =
        definitive &&
        rules &&
        rules.decision === definitive.decision &&
        rules.clause === definitive.clause
      count(vnpt, gold, definitive)
      count(hybrid, gold, agreement ? definitive : null)
    }
    return [vnpt, hybrid]
  })
}
