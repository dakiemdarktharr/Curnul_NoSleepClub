import { AsyncResource } from 'node:async_hooks'
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto'

const maxSnapshot = 4 * 1024 * 1024
const maxBytes = 8 * 1024 * 1024
const maxEntries = 128
const lifetime = 15_000

type Entry = {
  size: number
  binding: string
  nonce: Buffer
  ciphertext: Buffer
  tag: Buffer
  created: number
  timer: NodeJS.Timeout
}

const entries = new Map<string, Entry>()
let retained = 0
let secret: Buffer | undefined

// Keep only fixed-size hashes of the namespace and metadata. The timer
// callback never captures a request, access token or plaintext snapshot.
function scope(key: string) {
  const token = process.env.BLOB_READ_WRITE_TOKEN
  if (!token?.trim() || typeof key !== 'string' || !key.trim()) return
  const identity = createHash('sha256').update(token).digest('hex')
  return createHash('sha256')
    .update(
      JSON.stringify([
        'curnul:snapshot:v1',
        process.env.VERCEL_ENV,
        key,
        identity,
      ]),
    )
    .digest('hex')
}

function binding(id: string, etag: string, size: number) {
  if (typeof etag !== 'string' || !etag.trim()) return
  return createHash('sha256')
    .update(JSON.stringify([id, etag, size]))
    .digest('hex')
}

function remove(id: string, timer?: NodeJS.Timeout) {
  const entry = entries.get(id)
  if (!entry || (timer !== undefined && timer !== entry.timer)) return
  entries.delete(id)
  retained -= entry.size
  clearTimeout(entry.timer)
}

const scheduler = new AsyncResource('SnapshotExpiry')
function expiryTimer(id: string) {
  return scheduler.runInAsyncScope(scheduleRemoval, undefined, id)
}
function scheduleRemoval(id: string) {
  const timer = setTimeout(() => remove(id, timer), lifetime)
  timer.unref?.()
  return timer
}

export function rememberSnapshot(
  key: string,
  etag: string,
  bytes: Buffer,
): void {
  try {
    const id = scope(key)
    if (!id) return
    remove(id)
    if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > maxSnapshot)
      return
    const size = bytes.length
    const aad = binding(id, etag, size)
    if (!aad) return
    secret ??= randomBytes(32)
    const nonce = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', secret, nonce)
    cipher.setAAD(Buffer.from(aad))
    // Make room before allocating another snapshot-sized ciphertext.
    while (retained + size > maxBytes || entries.size >= maxEntries)
      remove(entries.keys().next().value!)
    const ciphertext = cipher.update(bytes)
    if (cipher.final().length || ciphertext.length !== size) return
    const tag = cipher.getAuthTag()
    entries.set(id, {
      size,
      binding: aad,
      nonce,
      ciphertext,
      tag,
      created: Date.now(),
      timer: expiryTimer(id),
    })
    retained += size
  } catch {
    // A cache failure must not fail a successful origin operation.
  }
}

export function recallSnapshot(
  key: string,
  etag: string,
  size: number,
): Buffer | undefined {
  let id: string | undefined
  let plaintext: Buffer | undefined
  try {
    id = scope(key)
    if (!id || !secret) return
    const entry = entries.get(id)
    if (!entry) return
    const age = Date.now() - entry.created
    if (
      age < 0 ||
      age >= lifetime ||
      entry.size !== size ||
      entry.binding !== binding(id, etag, size)
    ) {
      remove(id)
      return
    }
    const decipher = createDecipheriv('aes-256-gcm', secret, entry.nonce, {
      authTagLength: 16,
    })
    decipher.setAAD(Buffer.from(entry.binding))
    decipher.setAuthTag(entry.tag)
    plaintext = decipher.update(entry.ciphertext)
    if (decipher.final().length || plaintext.length !== size) throw Error()
    // Refresh LRU position only. Neither the deadline nor its timer moves.
    entries.delete(id)
    entries.set(id, entry)
    return plaintext
  } catch {
    plaintext?.fill(0)
    if (id) remove(id)
    return
  }
}

export function forgetSnapshot(key: string): void {
  try {
    const id = scope(key)
    if (id) remove(id)
  } catch {
    // Best effort only; the fixed expiration remains in force.
  }
}
