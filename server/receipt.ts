import { createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { currentReceiptKey, receiptKeys } from '../shared/receiptKeys.js'
import {
  receiptBytes,
  portablePayload,
  statusPayload,
  type Receipt,
  type PortableReceipt,
  type StatusReceipt,
} from '../shared/receipt.js'
import type { Credential } from '../shared/work.js'
import { readWallet, type Wallet } from '../shared/wallet.js'

export function signingRequired() {
  return process.env.VERCEL_ENV === 'production'
}

function signingKey() {
  const value = process.env.CURNUL_RECEIPT_V1_PKCS8
  if (!value) throw Error('UNAVAILABLE')
  try {
    const key = createPrivateKey({
      key: Buffer.from(value, 'base64'),
      format: 'der',
      type: 'pkcs8',
    })
    if (
      key.asymmetricKeyType !== 'ed25519' ||
      createPublicKey(key)
        .export({ format: 'der', type: 'spki' })
        .toString('base64') !== receiptKeys[currentReceiptKey]
    )
      throw Error()
    return key
  } catch {
    throw Error('UNAVAILABLE')
  }
}

function signPayload(
  payload: Parameters<typeof receiptBytes>[0],
  key = signingKey(),
) {
  return sign(null, receiptBytes(payload), key).toString('base64')
}

// Inputs are always the authorized server projection. Never sign a caller's file.
export function issueReceipt(bundle: Wallet): Receipt | Wallet {
  if (!signingRequired()) return bundle
  try {
    const payload = {
      format: 'curnul-receipt-v1' as const,
      keyId: currentReceiptKey,
      credentials: readWallet(JSON.stringify(bundle)),
    }
    return { ...payload, signature: signPayload(payload) }
  } catch {
    throw Error('UNAVAILABLE')
  }
}

export function issuePortableReceipt(bundle: Wallet): PortableReceipt {
  if (!signingRequired()) throw Error('UNAVAILABLE')
  try {
    if (bundle.format !== 'curnul-private-v1') throw Error('UNAVAILABLE')
    const credentials = readWallet(JSON.stringify(bundle))
    const key = signingKey()
    const keyId = currentReceiptKey
    const signatures = credentials.map((credential) =>
      signPayload(
        { format: 'curnul-receipt-v1', keyId, credentials: [credential] },
        key,
      ),
    )
    const payload = portablePayload(keyId, credentials, signatures)
    return { ...payload, signature: signPayload(payload, key) }
  } catch {
    throw Error('UNAVAILABLE')
  }
}

export function issueStatusReceipt(
  credential: Credential,
  token: string,
  expires: number,
): StatusReceipt {
  if (!signingRequired()) throw Error('UNAVAILABLE')
  try {
    const payload = statusPayload(
      currentReceiptKey,
      [credential],
      token,
      expires,
    )
    return { ...payload, signature: signPayload(payload) }
  } catch {
    throw Error('UNAVAILABLE')
  }
}
