import { createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { currentReceiptKey, receiptKeys } from '../shared/receiptKeys.js'
import { receiptMessage, type Receipt } from '../shared/receipt.js'
import { readWallet, type Wallet } from '../shared/wallet.js'

export function signingRequired() {
  return process.env.VERCEL_ENV === 'production'
}

// Inputs are always the authorized server projection. Never sign a caller's file.
export function issueReceipt(bundle: Wallet): Receipt | Wallet {
  if (!signingRequired()) return bundle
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
    const credentials = readWallet(JSON.stringify(bundle))
    const signature = sign(
      null,
      receiptMessage(currentReceiptKey, credentials),
      key,
    ).toString('base64')
    return {
      format: 'curnul-receipt-v1',
      keyId: currentReceiptKey,
      credentials,
      signature,
    }
  } catch {
    throw Error('UNAVAILABLE')
  }
}
