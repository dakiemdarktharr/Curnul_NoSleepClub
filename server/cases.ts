import { createHash } from 'node:crypto'
import type { Case } from '../shared/assessment.js'

// Synthetic rehearsal only. No answer key, external documents or client-provided prompts.
// Two amounts per family, with distinct procedure texts and amounts in each pair.
type Family = [string, string, string, number, number]
const development: Family[] = [
  ['settlement', 'từ N triệu đồng trở lên', 'trên N triệu đồng', 0, 1],
  ['cash', 'dưới N triệu đồng', 'không quá N triệu đồng', 0, -1],
  ['transfer', 'trên N triệu đồng', 'trên M triệu đồng', 1, 1000001],
  ['deposit', 'ít nhất N triệu đồng', 'từ N triệu đồng trở lên', 0, -1],
  ['adjustment', 'trên N triệu đồng', 'trên N triệu đồng', 0, 1],
]
const evaluation: Family[] = [
  ['refund', 'không dưới N triệu đồng', 'vượt N triệu đồng', 0, -1],
  ['foreign', 'tối đa N triệu đồng', 'dưới N triệu đồng', 0, 1],
  ['card', 'trên M triệu đồng', 'từ N triệu đồng trở lên', 1, -1],
  [
    'merchant',
    'từ N triệu đồng trở lên',
    'từ N triệu đồng trở lên, trừ đúng N triệu đồng',
    0,
    1,
  ],
  ['escrow', 'trên N triệu đồng', 'trên N? triệu đồng [OCR mờ]', 0, 1],
  ['salary', 'trên N triệu đồng', 'không vượt N triệu đồng', 0, 1],
  [
    'return',
    'từ M triệu đồng trở lên',
    'từ N triệu đồng trở lên (xem ngoại lệ ở trang 2 bị thiếu)',
    0,
    -1,
  ],
  ['remittance', 'lớn hơn N triệu đồng', 'vượt N triệu đồng', 0, 1],
  ['balance', 'dưới M triệu đồng', 'không dưới M triệu đồng', 0, 1000001],
  ['reserve', 'ít nhất M triệu đồng', 'ít nhất N triệu đồng', 0, 1000000],
]
const names = [
  'Đối soát',
  'Tiền mặt',
  'Chuyển tiền',
  'Tiền gửi',
  'Điều chỉnh',
  'Hoàn tiền',
  'Ngoại tệ',
  'Thẻ',
  'Điểm bán',
  'Ký quỹ',
  'Trả lương',
  'Hoàn trả',
  'Kiều hối',
  'Cân đối',
  'Dự phòng',
]
export const cases: Case[] = []
export const families = new Map<string, string>()
for (const [i, [family, a, b, x, y]] of [
  ...development,
  ...evaluation,
].entries()) {
  for (const [j, offset] of [x, y].entries()) {
    const n = 7 + i * 4 + j
    const index = ((i * 2 + j) * 13) % 30
    const id = 'C' + String(index + 1).padStart(2, '0')
    function doc(text: string, after: boolean) {
      const line =
        'Cần người duyệt thứ hai khi số tiền ' +
        text.replaceAll('N', String(n)).replaceAll('M', String(n + 1)) +
        '.'
      const lines = [
        names[i] + ' · Lô giả lập ' + (n + 100) + '.',
        after && i % 2 === 0
          ? 'Ghi kết quả vào sổ.'
          : 'Ghi kết quả vào sổ lưu.',
      ]
      lines.splice((i + j) % 3, 0, line)
      return lines.map((v, k) => '§' + (k + 1) + ' ' + v).join('\n')
    }
    cases.push({
      id,
      before: doc(a, false),
      after: doc(b, true),
      amount: n * 1000000 + offset,
      split: i < development.length ? 'dev' : 'evaluation',
    })
    families.set(id, family)
  }
}
cases.sort((a, b) => a.id.localeCompare(b.id))
export const caseRevision = createHash('sha256')
  .update(JSON.stringify(['second-review-rubric-v1', 'score-v1', cases]))
  .digest('hex')
