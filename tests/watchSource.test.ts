import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
} from 'node:fs'
import { once } from 'node:events'
import { Worker } from 'node:worker_threads'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const blob = vi.hoisted(() => ({ head: vi.fn(), get: vi.fn(), put: vi.fn() }))
vi.mock('@vercel/blob', () => blob)
const script = '../scripts/watch-source.mjs'
const {
  observeSource,
}: {
  observeSource(
    mode: string,
    code: string,
  ): Promise<{
    version(): Promise<string>
    close(): void
  }>
} = await import(script)

const code = '0123456789abcdef1234'
const other = '123456789abcdef12345'
let dir: string
const file = () => join(dir, code + '.sqlite')

beforeEach(() => {
  vi.resetAllMocks()
  dir = mkdtempSync(join(tmpdir(), 'curnul-watch-'))
  vi.stubEnv('CURNUL_DR_DIR', dir)
  vi.stubEnv('CURNUL_DR_TARGET', undefined)
  vi.stubEnv('BLOB_READ_WRITE_TOKEN', undefined)
  vi.stubGlobal(
    'fetch',
    vi.fn().mockRejectedValue(Error('Unexpected network request')),
  )
})

afterEach(() => {
  try {
    expect(fetch).not.toHaveBeenCalled()
    expect(blob.get).not.toHaveBeenCalled()
    expect(blob.put).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
  }
})

function seed(workspace = code) {
  const db = new DatabaseSync(file())
  try {
    db.exec(
      'CREATE TABLE meta(workspace_code TEXT); CREATE TABLE sample(value INTEGER); INSERT INTO sample VALUES(1)',
    )
    db.prepare('INSERT INTO meta VALUES(?)').run(workspace)
  } finally {
    db.close()
  }
}

it('keeps a stable local version across reads and rollback, then detects an external commit', async () => {
  seed()
  const original = readFileSync(file())
  const source = await observeSource('local', code)
  const writer = new DatabaseSync(file())
  try {
    const first = await source.version()
    expect(first).toEqual(expect.any(String))
    expect(first.length).toBeGreaterThan(0)
    expect(await source.version()).toBe(first)
    expect(readFileSync(file()).equals(original)).toBe(true)
    writer.exec('BEGIN IMMEDIATE; UPDATE sample SET value=2')
    expect(await source.version()).toBe(first)
    writer.exec('ROLLBACK')
    expect(await source.version()).toBe(first)
    writer.exec('UPDATE sample SET value=2')
    const second = await source.version()
    expect(second).not.toBe(first)
    expect(await source.version()).toBe(second)
    writer.prepare('UPDATE meta SET workspace_code=?').run(other)
    await expect(source.version()).rejects.toThrow(/^SOURCE_UNAVAILABLE$/)
  } finally {
    writer.close()
    source.close()
  }
  await expect(source.version()).rejects.toThrow(/^SOURCE_UNAVAILABLE$/)
  expect(readdirSync(dir)).toEqual([code + '.sqlite'])
  expect(blob.head).not.toHaveBeenCalled()
})

it('refuses missing and misidentified databases without creating or modifying the source', async () => {
  await expect(observeSource('local', code)).rejects.toThrow(
    /^SOURCE_UNAVAILABLE$/,
  )
  expect(readdirSync(dir)).toEqual([])
  seed(other)
  const original = readFileSync(file())
  await expect(observeSource('local', code)).rejects.toThrow(
    /^SOURCE_UNAVAILABLE$/,
  )
  expect(readFileSync(file()).equals(original)).toBe(true)
  const db = new DatabaseSync(file())
  try {
    db.prepare('INSERT INTO meta VALUES(?)').run(code)
    await expect(observeSource('local', code)).rejects.toThrow(
      /^SOURCE_UNAVAILABLE$/,
    )
  } finally {
    db.close()
  }
  expect(blob.head).not.toHaveBeenCalled()
})

it('rejects invalid modes, malformed codes and unselected remote targets before any storage operation', async () => {
  for (const [mode, uid] of [
    ['stage', code],
    ['local', code.toUpperCase()],
    ['local', '../' + code],
    ['dev', code.slice(1)],
    ['prod', code + '0'],
  ])
    await expect(observeSource(mode, uid)).rejects.toThrow(/^INVALID_INPUT$/)
  vi.stubEnv('CURNUL_DR_TARGET', 'dev')
  await expect(observeSource('dev', code)).rejects.toThrow(
    /^REMOTE_NOT_SELECTED$/,
  )
  vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'synthetic')
  await expect(observeSource('prod', code)).rejects.toThrow(
    /^REMOTE_NOT_SELECTED$/,
  )
  vi.stubEnv('CURNUL_DR_TARGET', undefined)
  await expect(observeSource('dev', code)).rejects.toThrow(
    /^REMOTE_NOT_SELECTED$/,
  )
  expect(readdirSync(dir)).toEqual([])
  expect(blob.head).not.toHaveBeenCalled()
})

it.each(['dev', 'prod'])(
  'checks only the selected %s origin and returns opaque versions that track the ETag',
  async (mode) => {
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'synthetic')
    vi.stubEnv('CURNUL_DR_TARGET', mode)
    const pathname = 'workspaces/v1/' + mode + '/' + code + '.sqlite'
    const metadata = { pathname, size: 4096, etag: 'private-origin-v1' }
    blob.head.mockResolvedValue(metadata)
    const source = await observeSource(mode, code)
    try {
      expect(blob.head).not.toHaveBeenCalled()
      const first = await source.version()
      expect(first).not.toContain(metadata.etag)
      expect(first).not.toContain(code)
      expect(await source.version()).toBe(first)
      blob.head.mockResolvedValue({ ...metadata, etag: 'private-origin-v2' })
      expect(await source.version()).not.toBe(first)
      expect(blob.head.mock.calls.map(([key]) => key)).toEqual([
        pathname,
        pathname,
        pathname,
      ])
      for (const invalid of [
        { etag: '' },
        { etag: ' ' },
        { pathname: 'wrong' },
        { size: 0 },
        { size: 4194305 },
      ]) {
        blob.head.mockResolvedValueOnce({ ...metadata, ...invalid })
        await expect(source.version()).rejects.toThrow(/^SOURCE_UNAVAILABLE$/)
      }
      blob.head.mockRejectedValueOnce(Error('private provider detail'))
      await expect(source.version()).rejects.toThrow(/^SOURCE_UNAVAILABLE$/)
    } finally {
      source.close()
    }
    blob.head.mockClear()
    await expect(source.version()).rejects.toThrow(/^SOURCE_UNAVAILABLE$/)
    expect(blob.head).not.toHaveBeenCalled()
    expect(readdirSync(dir)).toEqual([])
  },
)

it('detects commits in a live WAL even while the main SQLite file stays unchanged', async () => {
  seed()
  const writer = new DatabaseSync(file())
  try {
    writer.exec(
      'PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; UPDATE sample SET value=3',
    )
    const original = readFileSync(file())
    const source = await observeSource('local', code)
    try {
      const first = await source.version()
      writer.exec('UPDATE sample SET value=4')
      expect(readFileSync(file()).equals(original)).toBe(true)
      const second = await source.version()
      expect(second).not.toBe(first)
      expect(await source.version()).toBe(second)
    } finally {
      source.close()
    }
  } finally {
    writer.close()
  }
})

it('rejects a linked workspace entry without modifying the target', async () => {
  seed()
  const target = join(dir, 'target')
  mkdirSync(target)
  const database = join(target, code + '.sqlite')
  renameSync(file(), database)
  try {
    symlinkSync(database, file(), 'file')
  } catch (error) {
    // Windows without file symlink privileges still supports NTFS junctions.
    if (
      process.platform !== 'win32' ||
      (error as NodeJS.ErrnoException).code !== 'EPERM'
    )
      throw error
    symlinkSync(target, file(), 'junction')
  }
  expect(lstatSync(file()).isSymbolicLink()).toBe(true)
  const before = readFileSync(database)
  await expect(observeSource('local', code)).rejects.toThrow(
    /^SOURCE_UNAVAILABLE$/,
  )
  expect(readFileSync(database).equals(before)).toBe(true)
})
it('waits through a short exclusive SQLite lock and resumes polling', async () => {
  seed()
  const source = await observeSource('local', code)
  // DatabaseSync blocks this thread. Release the writer from another thread.
  const writer = new Worker(
    `
    const { DatabaseSync } = require('node:sqlite')
    const { parentPort, workerData } = require('node:worker_threads')
    const db = new DatabaseSync(workerData)
    db.exec('BEGIN EXCLUSIVE')
    parentPort.postMessage('locked')
    setTimeout(() => {
      db.exec('ROLLBACK')
      db.close()
    }, 40)
  `,
    { eval: true, workerData: file() },
  )
  try {
    expect(await once(writer, 'message')).toEqual(['locked'])
    const version = await source.version()
    expect(await source.version()).toBe(version)
  } finally {
    await writer.terminate()
    source.close()
  }
})

it(
  'reports an unavailable source after the busy timeout and recovers when the lock clears',
  { timeout: 12000 },
  async () => {
    seed()
    const source = await observeSource('local', code)
    const writer = new DatabaseSync(file())
    try {
      const previous = await source.version()
      writer.exec('BEGIN EXCLUSIVE')
      const started = performance.now()
      await expect(source.version()).rejects.toThrow(/^SOURCE_UNAVAILABLE$/)
      expect(performance.now() - started).toBeLessThan(8000)
      writer.exec('ROLLBACK')
      expect(await source.version()).toBe(previous)
    } finally {
      writer.close()
      source.close()
    }
  },
)
