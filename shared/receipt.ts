import { readWallet } from './wallet.js'
import type { Credential } from './work.js'

const format = 'curnul-receipt-v1'
export type Receipt = {
  format: typeof format
  keyId: string
  credentials: Credential[]
  signature: string
}

function invalid(): never {
  throw Error('INVALID_RECEIPT')
}

function validate(keyId: unknown, credentials: unknown): Credential[] {
  if (
    typeof keyId !== 'string' ||
    !keyId.trim() ||
    /[\p{Cc}\p{Cf}\p{Cs}]/u.test(keyId)
  )
    invalid()
  try {
    // Reuse the same limits, owner check and explicit name/role/version projection
    // as the original wallet. Whitespace and Unicode spelling are part of the name.
    return readWallet(
      JSON.stringify({ format: 'curnul-private-v1', credentials }),
    )
  } catch {
    invalid()
  }
}

function encode(keyId: string, credentials: Credential[]) {
  return new TextEncoder().encode(
    JSON.stringify({ format, keyId, credentials }),
  )
}

export function receiptMessage(
  keyId: string,
  credentials: Credential[],
): Uint8Array<ArrayBuffer> {
  return encode(keyId, validate(keyId, credentials))
}

function base64(value: unknown) {
  if (typeof value !== 'string' || !value) invalid()
  try {
    const binary = atob(value)
    // atob accepts missing padding and whitespace. Require standard base64.
    if (btoa(binary) !== value) invalid()
    return Uint8Array.from(binary, (c) => c.charCodeAt(0))
  } catch {
    invalid()
  }
}

export async function openReceipt(
  raw: string,
  keys: Readonly<Record<string, string>>,
): Promise<{ credentials: Credential[]; signed: boolean }> {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    invalid()
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
  const file = value as Record<string, unknown>
  if (file.format !== format) {
    // Only the two original, strictly validated shapes may be opened unsigned.
    if (Object.hasOwn(file, 'signature') || Object.hasOwn(file, 'keyId'))
      invalid()
    try {
      return { credentials: readWallet(raw), signed: false }
    } catch {
      invalid()
    }
  }
  const { keyId, signature } = file
  if (
    Object.keys(file).length !== 4 ||
    typeof keyId !== 'string' ||
    !Object.hasOwn(keys, keyId)
  )
    invalid()
  const credentials = validate(keyId, file.credentials)
  const spki = base64(keys[keyId])
  const bytes = base64(signature)
  if (bytes.byteLength !== 64) invalid()
  const subtle = globalThis.crypto?.subtle
  if (!subtle?.importKey || !subtle.verify) throw Error('UNSUPPORTED')
  try {
    const key = await subtle.importKey('spki', spki, 'Ed25519', false, [
      'verify',
    ])
    if (
      !(await subtle.verify('Ed25519', key, bytes, encode(keyId, credentials)))
    )
      invalid()
    return { credentials, signed: true }
  } catch (error) {
    if (error instanceof Error && error.name === 'NotSupportedError')
      throw Error('UNSUPPORTED')
    invalid()
  }
}
