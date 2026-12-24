import { randomBytes } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.resetModules()
})

// Exercise the installed Blob SDK itself. Only the HTTP boundary is fake.
// A second identical PUT after a lost acknowledgement would get a real 412
// for the first PUT's own ETag change, incorrectly inviting another increment.
async function scenario(fault: 'lost' | 'conflict') {
  vi.stubEnv('VERCEL', '1')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('VERCEL_BLOB_RETRIES', '10')
  vi.stubEnv('CURNUL_SNAPSHOT_CACHE', 'off')
  vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'test_only_rw_synthetic_local')
  const code = randomBytes(10).toString('hex')
  const pathname = 'workspaces/v1/dev/' + code + '.sqlite'
  const writes: string[] = []
  let bytes = new Uint8Array(0)
  let version = 0
  const tag = () => 'version-' + version
  const metadata = () =>
    Response.json({ pathname, etag: tag(), size: bytes.length })
  vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit) => {
    const url = new URL(input)
    if (init.method === 'GET') {
      if (url.searchParams.get('url') === pathname) return metadata()
      if (url.pathname === '/' + pathname) return new Response(bytes)
    }
    if (init.method !== 'PUT' || url.searchParams.get('pathname') !== pathname)
      return Response.json({ error: { code: 'bad_request' } }, { status: 400 })
    const match = new Headers(init.headers).get('x-if-match')
    if (version) {
      writes.push(match ?? 'missing')
      if (fault === 'conflict' && writes.length === 1) version++
      if (match !== tag())
        return Response.json(
          { error: { code: 'precondition_failed' } },
          { status: 412 },
        )
    }
    bytes = new Uint8Array(await new Response(init.body).arrayBuffer())
    version++
    if (fault === 'lost' && writes.length === 1)
      throw Error('Lost acknowledgement')
    return metadata()
  })
  const { access } = await import('../server/storage')
  await access(code, true, async (db) => {
    db.exec('CREATE TABLE counter(n INTEGER); INSERT INTO counter VALUES(0)')
  })
  const increment = vi.fn(async (db: import('node:sqlite').DatabaseSync) => {
    db.exec('UPDATE counter SET n=n+1')
  })
  const [result] = await Promise.allSettled([
    access(code, false, increment, undefined, false, true),
  ])
  const count = await access(
    code,
    false,
    async (db) => db.prepare('SELECT n FROM counter').get()!.n,
  )
  return { result, writes, count, runs: increment.mock.calls.length }
}

it('does not replay a committed PUT whose response was lost', async () => {
  const { result, writes, count, runs } = await scenario('lost')
  expect(writes).toEqual(['version-1'])
  expect(result.status).toBe('rejected')
  expect(runs).toBe(1)
  expect(count).toBe(1)
}, 15000)

it('reopens SQLite and retries with a fresh ETag after a definite HTTP 412', async () => {
  const { result, writes, count, runs } = await scenario('conflict')
  expect(writes).toEqual(['version-1', 'version-2'])
  expect(result.status).toBe('fulfilled')
  expect(runs).toBe(2)
  expect(count).toBe(1)
}, 15000)
