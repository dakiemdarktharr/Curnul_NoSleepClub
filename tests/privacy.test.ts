import { it, expect } from 'vitest'
import {
  privacyFindings,
  assertPublicText,
  type PrivacyKind,
} from '../shared/privacy'
import { parseSample } from '../shared/import'

// Public, authored examples for regression only. No production records.
const examples: Record<PrivacyKind, string[]> = {
  email: [
    'qa@example.invalid',
    'Liên hệ người.dùng @ example . invalid',
    'Demo＠example．invalid',
    'test\u200b@example.invalid',
  ],
  phone: [
    '0901 234 567',
    '+84 901 234 567',
    '(024) 1234 5678',
    '０９０１.２３４.５６７',
  ],
  identifier: [
    'CCCD 012345678901',
    'Số tài khoản: 123 456',
    '0000-1111-2222-3333',
    'Mã khách hàng KH-12345',
  ],
  secret: [
    'api_key=synthetic_secret',
    'VNPT_TOKEN_KEY=demo',
    'CURNUL_BACKUP_PASSPHRASE=example',
    'CURNUL_NEW_OWNER_PASSWORD: example',
    'CURNUL_WITNESS_KEY=example',
    '{"refresh_token": "example"}',
    'X-Token-ID: example',
    '{"api_key":"sample"}',
    'OPENAI_API_KEY=demo',
    'CURNUL_TOTP_V1_KEY=example',
    'Authorization: Basic example',
    'Mật khẩu: ví dụ',
    'Bearer synthetic_example',
    'OTP 123456',
    'Mã xác thực 123456',
    'Mã xác minh là 123 456',
    'one-time code 123-456',
    '0'.repeat(20) + '.' + 'f'.repeat(48),
    'Q'.repeat(32),
    'b'.repeat(64),
  ],
  privateLink: [
    'Read drive.google.com/file/d/demo',
    'Link:drive.google.com/file/d/demo',
    '[drive.google.com/file/d/demo]',
    'localhost:3000/private',
    'intranet.example.invalid/docs',
    '192.168.1.2/shared',
    '172.16.2.1/data',
    '10.1.2.3:3000',
    'docs.google.com/document/d/sample',
    'tenant.sharepoint.com/sites/demo',
    'See payroll.internal/demo',
    'https://intranet.example.invalid/wiki',
    'http://192.168.10.2/sample',
    'https://docs.google.com/demo',
    'https://example.invalid/?signature=demo',
  ],
  confidential: [
    'LƯU HÀNH NỘI BỘ',
    'Tối mật',
    'Tối\u200b mật',
    'CONFIDENTIAL',
    'Internal use only',
  ],
}
for (const [kind, texts] of Object.entries(examples)) {
  it('detects ' + kind + ' without echoing any input', () => {
    for (const value of texts) {
      for (const input of [value, value.normalize('NFD')]) {
        expect(privacyFindings(input)).toContain(kind)
        expect(() => assertPublicText(input)).toThrow(/^SENSITIVE_CONTENT$/)
      }
    }
  })
}
it('returns distinct categories and leaves editing to the author', () => {
  const source = 'qa@example.invalid; test@example.invalid; internal only'
  expect(privacyFindings(source)).toEqual(['email', 'confidential'])
})
it.each([
  'Tôi mất ba ngày kiểm thử',
  'Đã đổi mật khẩu mẫu',
  'Thiết lập OTP 6 chữ số',
  'SOP-01 §4',
  'DEMO-T-802',
  'Tỷ lệ 12,5%',
  '2026-12-24 15:20',
  'https://example.org/reference',
  'https://example.org/drive.google.com/document',
  'docs.google.com.example.org/reference',
  '172.32.0.1/data',
  'Refresh token policy',
  'Local: verified',
  'Rotate CURNUL_WITNESS_KEY',
  'Demo 500.000 VND',
  'Demo QA',
  'Review the authentication checklist',
  'Quy trình xử lý khách hàng',
  'Văn bản nội bộ đã được duyệt công khai',
])('permits synthetic control %s', (value) => {
  expect(privacyFindings(value)).toEqual([])
})
it('rejects an otherwise valid import with a confidential title', () => {
  expect(() =>
    parseSample({
      source: 'ticket',
      rows: [{ id: 'DEMO-T-888', title: 'Demo Lưu hành nội bộ', version: 1 }],
    }),
  ).toThrow('SENSITIVE_CONTENT')
})
