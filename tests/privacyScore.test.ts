import { expect, it } from 'vitest'
import { scorePrivacy } from '../bench/privacyScore'
import type { PrivacyKind } from '../shared/privacy'

it('counts a wrong category as a binary hit and compares exact label sets in any order', () => {
  const rows = [
    { id: 'case-001', text: 'wrong', expected: ['email'] },
    { id: 'case-002', text: 'both', expected: ['email', 'phone'] },
    { id: 'case-003', text: 'miss', expected: ['email'] },
    { id: 'case-004', text: 'miss again', expected: ['secret'] },
    { id: 'case-005', text: 'false alarm', expected: [] },
    { id: 'case-006', text: 'clean', expected: [] },
    { id: 'case-007', text: 'also clean', expected: [] },
  ]
  const predictions = new Map<string, PrivacyKind[]>([
    ['wrong', ['phone']],
    ['both', ['phone', 'email']],
    ['false alarm', ['email']],
  ])
  const score = scorePrivacy(rows, (text) => predictions.get(text) ?? [])
  expect(score.total).toBe(7)
  expect(score.exact).toBe(3)
  expect(score.binary).toEqual({
    tp: 2,
    tn: 2,
    fp: 1,
    fn: 2,
    precision: 2 / 3,
    recall: 1 / 2,
    falsePositiveRate: 1 / 3,
  })
  expect(score.categories.email).toEqual({
    tp: 1,
    tn: 3,
    fp: 1,
    fn: 2,
    precision: 1 / 2,
    recall: 1 / 3,
    falsePositiveRate: 1 / 4,
  })
  expect(score.categories.phone).toEqual({
    tp: 1,
    tn: 5,
    fp: 1,
    fn: 0,
    precision: 1 / 2,
    recall: 1,
    falsePositiveRate: 1 / 6,
  })
})

it('returns only aggregate counts and distinguishes undefined rates from zero', () => {
  const rows = [
    { id: 'challenge-001', text: 'QA-PRIVATE-MATCH', expected: ['secret'] },
  ]
  const hit = {
    tp: 1,
    tn: 0,
    fp: 0,
    fn: 0,
    precision: 1,
    recall: 1,
    falsePositiveRate: null,
  }
  const absent = {
    tp: 0,
    tn: 1,
    fp: 0,
    fn: 0,
    precision: null,
    recall: null,
    falsePositiveRate: 0,
  }
  expect(scorePrivacy(rows, () => ['secret'])).toStrictEqual({
    total: 1,
    exact: 1,
    binary: hit,
    categories: {
      email: absent,
      phone: absent,
      identifier: absent,
      secret: hit,
      privateLink: absent,
      confidential: absent,
    },
  })
  expect(scorePrivacy(rows, () => []).binary).toEqual({
    tp: 0,
    tn: 0,
    fp: 0,
    fn: 1,
    precision: null,
    recall: 0,
    falsePositiveRate: null,
  })
})

const row = { id: 'case-001', text: 'QA-PRIVATE-ROW', expected: ['email'] }
it.each([
  { reason: 'non-array', input: row },
  { reason: 'empty array', input: [] },
  { reason: 'null row', input: [null] },
  { reason: 'invalid id', input: [{ ...row, id: 'QA-PRIVATE-ID' }] },
  { reason: 'blank text', input: [{ ...row, text: ' \t ' }] },
  { reason: 'non-string text', input: [{ ...row, text: 5 }] },
  { reason: 'missing labels', input: [{ id: row.id, text: row.text }] },
  { reason: 'scalar label', input: [{ ...row, expected: 'email' }] },
  {
    reason: 'unknown label',
    input: [{ ...row, expected: ['QA-PRIVATE-LABEL'] }],
  },
  {
    reason: 'duplicate label',
    input: [{ ...row, expected: ['email', 'email'] }],
  },
  {
    reason: 'duplicate id',
    input: [row, { ...row, text: 'QA-PRIVATE-OTHER' }],
  },
  { reason: 'duplicate text', input: [row, { ...row, id: 'case-002' }] },
])('rejects $reason without echoing input', ({ input }) => {
  expect(() => scorePrivacy(input, () => [])).toThrow(
    expect.objectContaining({
      message: expect.not.stringContaining('QA-PRIVATE'),
    }),
  )
})

it('rejects canonically equivalent duplicate text and invalid model labels', () => {
  expect(() =>
    scorePrivacy(
      [row, { ...row, id: 'validation-001', text: ' ' + row.text + ' ' }],
      () => [],
    ),
  ).toThrow('INVALID_PRIVACY_CASES')
  expect(() =>
    scorePrivacy(
      [
        { ...row, text: 'Mật' },
        { ...row, id: 'challenge-002', text: 'Mật'.normalize('NFD') },
      ],
      () => [],
    ),
  ).toThrow('INVALID_PRIVACY_CASES')
  expect(() => scorePrivacy([row], () => ['email', 'email'])).toThrow(
    'INVALID_PRIVACY_CASES',
  )
})
