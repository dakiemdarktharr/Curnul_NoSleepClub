// Shared, local-only checks for the synthetic workspace. Return categories
// only: matched fragments must never reach diagnostics or the audit history.
export type PrivacyKind =
  'email' | 'phone' | 'identifier' | 'secret' | 'privateLink' | 'confidential'

function fold(value: string) {
  return value
    .normalize('NFKD')
    .replace(/[\p{M}\p{Cf}]/gu, '')
    .replace(/[Đđ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/gu, ' ')
}

const contact = /[\p{L}\p{N}._%+-] *@ *[\p{L}\p{N}-]+(?: *\. *[\p{L}\p{N}-]+)+/u
const mobile =
  /(?:^|[^\d])(?:0|\+?84)[ .()-]*(?:[35789](?:[ .()-]*\d){8}|2(?:[ .()-]*\d){9})(?!\d)/
const labelledId =
  /\b(?:cccd|cmnd|ma dinh danh|so can cuoc|can cuoc(?: cong dan)?(?: so)?|so tai khoan(?: thu huong| ngan hang| nhan luong| thanh toan)?|tai khoan(?: thu huong| ngan hang| nhan luong| thanh toan| so| *[:#=])|stk|ma khach hang|account (?:no|number)|customer id|passport(?: no| number)?|so ho chieu|ma so thue|so the) *[.:#=-]? *(?:[a-z]{0,3}[- ]?)?\d(?:[ .-]?\d){4,}/
const oneTimeCode =
  /\b(?:otp|ma xac thuc|ma xac minh|verification code|one[- ]time (?:password|code))(?: (?:cua|cho|for) [\p{L}0-9 _-]{1,40} (?:la|is))? *(?:la |is )?[#:= -]*\d(?:[ -]?\d){3,7}\b/u
const pin =
  /\b(?:ma )?pin(?: the| code)?(?: thu| tam thoi)? *(?:la |is )?[:=#-]? *\d(?:[ -]?\d){3,7}\b(?! *(?:mah|wh|kwh)\b)/
const credential =
  /\b(?:(?:vnpt|openai|anthropic|github|vercel)[_-])?(?:api[-_ ]?key|(?:access|refresh)[-_ ]?token|token(?:[-_ ]?(?:id|key))?|authorization|client[-_ ]?secret|(?:temporary |initial )?password|mat khau(?: tam thoi| tam| khoi tao)?|otp|ma xac thuc|ma khoi phuc|curnul_(?:totp_v1_key|backup_passphrase|new_owner_password|witness_key)|curnul_receipt_v1_pkcs8|blob_read_write_token)["']? *[:=] *\S|\bbearer +[a-z0-9._~+/-]{6,}|-----begin (?:[a-z0-9]+ )?private key-----|\b(?:gh[pousr]_|sk-)[a-z0-9_-]{12,}|\b(?:[a-f0-9]{20}|[a-f0-9]{48}|[a-f0-9]{64}|[a-z2-7]{32})\b/
const internal =
  /(?:https?:\/\/|\/\/)(?:[^\s/]*@|localhost\b|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[::1\]|(?:[a-z0-9-]+\.)*(?:internal|intranet|local|corp|sharepoint\.com|drive\.google\.com|docs\.google\.com|notion\.so|atlassian\.net)\b)|[?&](?:signature|sig|x-amz-signature|access_token|token|key)=/
// Hostnames copied from an address bar may omit the scheme.
const barePrivate =
  /(?:^|[\s("'<>:;,\[{])(?:(?:[a-z0-9-]+\.)*(?:sharepoint\.com|drive\.google\.com|docs\.google\.com|notion\.so|atlassian\.net|[a-z0-9-]+\.(?:internal|local|corp))|intranet(?:\.[a-z0-9-]+)*|localhost|\[::1\]|(?:127|10)(?:\.\d{1,3}){3}|(?:192\.168|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d{1,3}){2})(?:[/?#]|:\d)/u
// Treat explicit access restrictions as link evidence, not arbitrary URL keywords.
const restrictedUrl =
  /https?:\/\/[^\s/]+\/(?:private|internal|restricted|staff-only)(?:[/?#\s,;!)\]'"<>]|\.(?:\s|$)|$)/
const restrictedAudience =
  /https?:\/\/\S+ +[([](?:staff|employees?)[- ]only[\])]|(?:^|\s)[([]?(?:staff[- ]only|employees?[- ]only|chi (?:nhom|phong|bo phan) [^.!?/:]{1,50} (?:mo|xem|truy cap) duoc)\b[^.!?\/]{0,60}https?:\/\//
const marked =
  /(?:^|[\s[(])restricted *(?:[:\]—–-]|$)|[\[(] *(?:noi bo|internal|restricted) *[\])]|\b(?:confidential|restricted distribution|strictly private|internal (?:use )?only|do not distribute|khong phat tan|khong (?:phat hanh|chia se|pho bien) ra ngoai|tai lieu noi bo|luu hanh noi bo|chi dung noi bo|bao mat noi bo|tuyet mat)\b/

export function privacyFindings(value: string): PrivacyKind[] {
  const text = fold(value)
  const kinds: PrivacyKind[] = []
  // Policy/training references are not markings. Leave any actual markings
  // elsewhere in the same field in scope.
  const vietnamese = value
    .replace(/\p{Cf}/gu, '')
    .normalize('NFC')
    .replace(
      /(?:hướng dẫn|quy trình)\s+phân loại\s+tài liệu\s+mật(?=\s|[.,;]|$)/giu,
      ' ',
    )
  if (contact.test(text)) kinds.push('email')
  if (mobile.test(text)) kinds.push('phone')
  if (
    labelledId.test(text) ||
    Array.from(text.matchAll(/\b\d{9,}\b/g)).some(
      ([digits]) => !mobile.test(digits),
    ) ||
    /\b\d{4}(?:[ -]\d{4}){3}\b/.test(text)
  )
    kinds.push('identifier')
  if (credential.test(text) || oneTimeCode.test(text) || pin.test(text))
    kinds.push('secret')
  if (
    internal.test(text) ||
    barePrivate.test(text) ||
    restrictedUrl.test(text) ||
    restrictedAudience.test(text)
  )
    kinds.push('privateLink')
  if (
    marked.test(text) ||
    /(?:^|[^\p{L}])(?:tối|bí|tài liệu)\s+mật(?:[^\p{L}]|$)|[\[(]\s*mật\s*[\])]/iu.test(
      vietnamese,
    )
  )
    kinds.push('confidential')
  return kinds
}

export function assertPublicText(value: string) {
  if (privacyFindings(value).length) throw Error('SENSITIVE_CONTENT')
}
