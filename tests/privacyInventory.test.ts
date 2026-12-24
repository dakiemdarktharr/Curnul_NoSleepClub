import { expect, it } from 'vitest'
import { privacyFindings } from '../shared/privacy'
import { privacyInventory } from '../shared/privacyInventory'
import type { Item, WorkEvent } from '../shared/work'

const at = '2026-12-24T00:00:00.000Z'
function entry(actor: string, note: string): WorkEvent {
  return { action: 'changes', actor, note, version: 1, at }
}
function item(id: string, fields: Partial<Item> = {}): Item {
  return {
    id,
    authorId: 'writer',
    author: 'Demo author',
    role: 'test',
    title: 'Check the procedure',
    source: 'DEMO-T-001',
    evidence: 'Synthetic example',
    state: 'pending',
    version: 1,
    reviewer: '',
    note: '',
    history: [],
    updated: at,
    confirmed: false,
    granted: false,
    shared: false,
    ...fields,
  }
}

const email = 'demo@example.invalid'
const phone = '0901 234 567'
const identifier = 'Mã khách hàng KH-12345'
const secret = 'OTP 123456'
const link = 'https://intranet.example.invalid/demo'
const marked = 'LƯU HÀNH NỘI BỘ'
const generated = 'evidence:aaaaaaaa-bbbb-4ccc-8ddd-123456789012'

it('omits clean records and never scans structural IDs, amounts, or timestamps as authored text', () => {
  expect(privacyInventory([])).toEqual([])
  const opaque = 'b'.repeat(64)
  const clean = item(opaque, {
    authorId: opaque,
    projectId: opaque,
    assignedReviewer: opaque,
    amount: 1234567890,
    appeal: { reason: 'procedure', priorReviewerId: opaque },
    history: [entry('Demo reviewer', 'Please clarify the example')],
  })
  expect(privacyInventory([clean])).toStrictEqual([])
})

it('reports only item IDs, field names and distinct categories for all current text fields', () => {
  const input = [
    item('z', {
      state: 'verified',
      shared: true,
      granted: true,
      confirmed: true,
      title: email + ' ' + email + ' ' + marked,
      evidence: phone,
      source: link,
      author: identifier,
      reviewer: secret,
      note: marked,
      history: [entry('Demo reviewer', email)],
    }),
    item('clean'),
    item('a', { state: 'expired', note: 'Tối\u200b mật' }),
  ]
  const original = structuredClone(input)
  const output = privacyInventory(input)
  expect(output).toStrictEqual([
    {
      id: 'z',
      fields: [
        { field: 'title', kinds: ['email', 'confidential'] },
        { field: 'evidence', kinds: ['phone'] },
        { field: 'source', kinds: ['privateLink'] },
        { field: 'author', kinds: ['identifier'] },
        { field: 'reviewer', kinds: ['secret'] },
        { field: 'note', kinds: ['confidential'] },
        { field: 'history', kinds: ['email'] },
      ],
    },
    { id: 'a', fields: [{ field: 'note', kinds: ['confidential'] }] },
  ])
  for (const value of [
    email,
    phone,
    identifier,
    secret,
    link,
    marked,
    'Demo reviewer',
    at,
  ])
    expect(JSON.stringify(output)).not.toContain(value)
  expect(input).toStrictEqual(original)
})

it('aggregates history actors and notes in first-seen order, without joining separate values into a match', () => {
  const history = [
    entry(secret, link),
    entry(email, secret + ' ' + phone),
    entry(email, link),
    entry('OTP', '123456'),
  ]
  const row = item('old', { history, state: 'declined' })
  expect(privacyInventory([row])).toStrictEqual([
    {
      id: row.id,
      fields: [
        {
          field: 'history',
          kinds: ['secret', 'privateLink', 'email', 'phone'],
        },
      ],
    },
  ])
  expect(
    privacyInventory([{ ...row, history: history.slice(-1) }]),
  ).toStrictEqual([])
})

it('exempts only the generated linked source while scanning all adjacent authored text', () => {
  expect(privacyFindings(generated)).toEqual(['identifier'])
  const linked = item('linked', { linked: true, source: generated })
  expect(privacyInventory([linked])).toStrictEqual([])
  expect(
    privacyInventory([{ ...linked, evidence: generated, title: email }]),
  ).toStrictEqual([
    {
      id: 'linked',
      fields: [
        { field: 'title', kinds: ['email'] },
        { field: 'evidence', kinds: ['identifier'] },
      ],
    },
  ])
})

it.each([
  [false, generated],
  [undefined, generated],
  [true, generated.replace('4ccc', '1ccc')],
  [true, generated.replace('8ddd', '7ddd')],
  [true, generated + ' ' + email],
  [true, 'evidence:' + secret],
  [true, 'prefix ' + generated],
  [true, 'evidence:' + 'b'.repeat(64)],
] as const)(
  'scans untrusted source lookalikes in case %#',
  (linked, source) => {
    const kinds = privacyFindings(source)
    expect(kinds.length).toBeGreaterThan(0)
    expect(
      privacyInventory([item('example', { source, linked })]),
    ).toStrictEqual([
      {
        id: 'example',
        fields: [{ field: 'source', kinds }],
      },
    ])
  },
)
