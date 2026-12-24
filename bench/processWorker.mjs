// Fork with advanced serialization. Each process runs its own service, SQLite
// transactions, queue and snapshot cache. Only the synthetic origin is shared.
import { channel } from 'node:diagnostics_channel'
import { registerHooks } from 'node:module'

if (!process.send) throw Error('Benchmark worker requires IPC')
for (const name of Object.keys(process.env)) {
  if (!/^(TEMP|TMP|TMPDIR|SystemRoot|CURNUL_SNAPSHOT_CACHE)$/i.test(name))
    delete process.env[name]
}
Object.assign(process.env, {
  VERCEL: '1',
  VERCEL_ENV: 'development',
  BLOB_READ_WRITE_TOKEN: 'synthetic',
})
globalThis.fetch = async () => {
  throw Error('Network disabled')
}

// Resolve the provider to this module's IPC exports, never the installed SDK.
const roots = ['../server/', '../shared/'].map(
  (path) => new URL(path, import.meta.url).href,
)
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@vercel/blob')
      return { shortCircuit: true, url: import.meta.url }
    if (/^node:(http|https|http2|net|tls|dns|dgram)(\/|$)/.test(specifier))
      throw Error('Network disabled')
    if (
      roots.some((root) => context.parentURL?.startsWith(root)) &&
      /^\.\.?\/.*\.js$/.test(specifier)
    )
      specifier = specifier.slice(0, -3) + '.ts'
    return nextResolve(specifier, context)
  },
})

export class BlobNotFoundError extends Error {}
export class BlobPreconditionFailedError extends Error {}
const pending = new Map()
let sequence = 0

function request(op, key, signal, fields = {}) {
  if (!/^workspaces\/v1\/dev\/[a-f0-9]{20}\.sqlite$/.test(key))
    throw Error('Invalid benchmark path')
  signal?.throwIfAborted()
  const id = ++sequence
  const abort = () => pending.get(id)?.({ error: 'FAILED' })
  return new Promise((resolve, reject) => {
    pending.set(id, ({ error, data }) => {
      if (error === 'MISSING') reject(new BlobNotFoundError())
      else if (error === 'CAS') reject(new BlobPreconditionFailedError())
      else if (error || !data) reject(Error('FAILED'))
      else resolve(data)
    })
    signal?.addEventListener('abort', abort, { once: true })
    process.send({ type: 'blob', id, op, key, ...fields }, (error) => {
      if (error) abort()
    })
  }).finally(() => {
    pending.delete(id)
    signal?.removeEventListener('abort', abort)
  })
}

export function head(key, { abortSignal } = {}) {
  return request('head', key, abortSignal)
}

export async function get(key, { access, useCache, abortSignal }) {
  if (access !== 'private' || useCache !== false) throw Error('Invalid read')
  const { bytes, ...blob } = await request('get', key, abortSignal)
  if (!Buffer.isBuffer(bytes)) throw Error('Invalid payload')
  return {
    statusCode: 200,
    blob,
    stream: new ReadableStream({
      start(controller) {
        controller.enqueue(bytes)
        controller.close()
      },
    }),
  }
}

export function put(
  key,
  bytes,
  { access, abortSignal, ifMatch, allowOverwrite },
) {
  if (access !== 'private' || !Buffer.isBuffer(bytes))
    throw Error('Invalid write')
  return request('put', key, abortSignal, { bytes, ifMatch, allowOverwrite })
}

// Finish evaluating the IPC exports before storage imports this same module.
async function boot() {
  const { execute } = await import('../server/service.ts')
  const { RejectedWrite } = await import('../server/storage.ts')
  channel('curnul.storage').subscribe(({ type, depth, waitMs, attempt }) => {
    if (type === 'queue' && Number.isFinite(depth) && Number.isFinite(waitMs))
      process.send({ type: 'metric', event: { type, depth, waitMs } })
    if (type === 'retry' && Number.isFinite(attempt))
      process.send({ type: 'metric', event: { type, attempt } })
  })
  process.on('message', async (message) => {
    const { type, id } = message
    if (type === 'reply') return pending.get(id)?.(message)
    if (type !== 'call') return
    try {
      const result = await execute(message.input, message.cookie)
      process.send({ type: 'result', id, result })
    } catch (cause) {
      const error =
        cause instanceof RejectedWrite
          ? 'REJECTED_WRITE'
          : cause?.message === 'CONFLICT'
            ? 'CONFLICT'
            : 'FAILED'
      process.send({ type: 'result', id, error })
    }
  })
  process.send({ type: 'ready' })
}

boot()
