import type { PrivacyKind } from '../shared/privacy'

const labels = [
  'email',
  'phone',
  'identifier',
  'secret',
  'privateLink',
  'confidential',
] as const satisfies PrivacyKind[]
type Totals = { tp: number; tn: number; fp: number; fn: number }
const empty = (): Totals => ({ tp: 0, tn: 0, fp: 0, fn: 0 })
function count(t: Totals, truth: boolean, predicted: boolean) {
  t[truth ? (predicted ? 'tp' : 'fn') : predicted ? 'fp' : 'tn']++
}
function metrics({ tp, tn, fp, fn }: Totals) {
  return {
    tp,
    tn,
    fp,
    fn,
    precision: tp + fp ? tp / (tp + fp) : null,
    recall: tp + fn ? tp / (tp + fn) : null,
    falsePositiveRate: fp + tn ? fp / (fp + tn) : null,
  }
}
function invalid(): never {
  throw Error('INVALID_PRIVACY_CASES')
}
function check(list: unknown): Set<PrivacyKind> {
  if (
    !Array.isArray(list) ||
    list.some((k) => !labels.includes(k)) ||
    new Set(list).size !== list.length
  )
    invalid()
  return new Set(list)
}
export function scorePrivacy(
  input: unknown,
  detect: (text: string) => PrivacyKind[],
) {
  if (!Array.isArray(input) || !input.length) invalid()
  const ids = new Set<string>(),
    texts = new Set<string>()
  const binary = empty()
  const groups = Object.fromEntries(labels.map((k) => [k, empty()])) as Record<
    PrivacyKind,
    Totals
  >
  let exact = 0
  for (const row of input) {
    if (
      !row ||
      typeof row.id !== 'string' ||
      !/^(?:case|challenge|validation)-[0-9]{3,}$/.test(row.id) ||
      ids.has(row.id) ||
      typeof row.text !== 'string' ||
      !row.text.trim() ||
      texts.has(row.text.trim().normalize('NFC'))
    )
      invalid()
    ids.add(row.id)
    texts.add(row.text.trim().normalize('NFC'))
    const expected = check(row.expected)
    const predicted = check(detect(row.text))
    count(binary, expected.size > 0, predicted.size > 0)
    if (labels.every((k) => expected.has(k) === predicted.has(k))) exact++
    for (const k of labels) count(groups[k], expected.has(k), predicted.has(k))
  }
  return {
    total: input.length,
    exact,
    binary: metrics(binary),
    categories: Object.fromEntries(
      labels.map((k) => [k, metrics(groups[k])]),
    ) as Record<PrivacyKind, ReturnType<typeof metrics>>,
  }
}
