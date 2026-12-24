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
  /\b(?:cccd|cmnd|so can cuoc|so tai khoan|stk|ma khach hang|account (?:no|number)|customer id|passport|so ho chieu|ma so thue|so the) *[.:#=-]? *(?:[a-z]{0,3}[- ]?)?\d(?:[ .-]?\d){4,}/
const oneTimeCode =
  /\b(?:otp|ma xac thuc|ma xac minh|verification code|one[- ]time (?:password|code)) *(?:la |is )?[#:= -]*\d(?:[ -]?\d){3,7}\b/
const credential =
  /\b(?:(?:vnpt|openai|anthropic|github|vercel)[_-])?(?:api[-_ ]?key|(?:access|refresh)[-_ ]?token|token(?:[-_ ]?(?:id|key))?|authorization|client[-_ ]?secret|password|mat khau|otp|ma xac thuc|ma khoi phuc|curnul_(?:totp_v1_key|backup_passphrase|new_owner_password|witness_key)|curnul_receipt_v1_pkcs8|blob_read_write_token)["']? *[:=] *\S|\bbearer +[a-z0-9._~+/-]{6,}|-----begin (?:[a-z0-9]+ )?private key-----|\b(?:gh[pousr]_|sk-)[a-z0-9_-]{12,}|\b(?:[a-f0-9]{20}|[a-f0-9]{48}|[a-f0-9]{64}|[a-z2-7]{32})\b/
const internal =
  /(?:https?:\/\/|\/\/)(?:[^\s/]*@|localhost\b|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[::1\]|(?:[a-z0-9-]+\.)*(?:internal|intranet|local|corp|sharepoint\.com|drive\.google\.com|docs\.google\.com|notion\.so|atlassian\.net)\b)|[?&](?:signature|sig|x-amz-signature|access_token|token|key)=/
// Hostnames copied from an address bar may omit the scheme.
const barePrivate =
  /(?:^|[\s("'<>:;,\[{])(?:(?:[a-z0-9-]+\.)*(?:sharepoint\.com|drive\.google\.com|docs\.google\.com|notion\.so|atlassian\.net|[a-z0-9-]+\.(?:internal|local|corp))|intranet(?:\.[a-z0-9-]+)*|localhost|\[::1\]|(?:127|10)(?:\.\d{1,3}){3}|(?:192\.168|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d{1,3}){2})(?:[/?#]|:\d)/u
const marked =
  /\b(?:confidential|strictly private|internal (?:use )?only|do not distribute|khong phat tan|luu hanh noi bo|chi dung noi bo|bao mat noi bo|tuyet mat)\b/

export function privacyFindings(value: string): PrivacyKind[] {
  const text = fold(value)
  const kinds: PrivacyKind[] = []
  if (contact.test(text)) kinds.push('email')
  if (mobile.test(text)) kinds.push('phone')
  if (
    labelledId.test(text) ||
    /\b\d{9,}\b/.test(text) ||
    /\b\d{4}(?:[ -]\d{4}){3}\b/.test(text)
  )
    kinds.push('identifier')
  if (credential.test(text) || oneTimeCode.test(text)) kinds.push('secret')
  if (internal.test(text) || barePrivate.test(text)) kinds.push('privateLink')
  if (
    marked.test(text) ||
    /(?:^|[^\p{L}])tối\s+mật(?:[^\p{L}]|$)/iu.test(
      value.replace(/\p{Cf}/gu, '').normalize('NFC'),
    )
  )
    kinds.push('confidential')
  return kinds
}

export function assertPublicText(value: string) {
  if (privacyFindings(value).length) throw Error('SENSITIVE_CONTENT')
}
