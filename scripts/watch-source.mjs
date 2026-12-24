import { createHash } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const limit = 4 * 1024 * 1024
const opaque = (value) => createHash('sha256').update(value).digest('hex')
function unavailable() {
  throw Error('SOURCE_UNAVAILABLE')
}

async function localSource(code) {
  let db
  function close() {
    try {
      db?.close()
    } catch {
      unavailable()
    } finally {
      db = undefined
    }
  }
  try {
    const root = process.env.CURNUL_DR_DIR || join(homedir(), '.curnul-local')
    const path = resolve(root, code + '.sqlite')
    // Inspect the entry itself on every poll so a symlink to the original
    // database cannot pass the device and inode checks after a swap.
    async function sourceFile() {
      const file = await lstat(path, { bigint: true })
      if (!file.isFile() || file.size > limit) unavailable()
      return file
    }
    const original = await sourceFile()
    db = new DatabaseSync(path, { readOnly: true })
    db.exec(
      'PRAGMA busy_timeout=2000; PRAGMA trusted_schema=OFF; PRAGMA query_only=ON',
    )
    const meta = db.prepare('SELECT workspace_code FROM meta LIMIT 2')
    // data_version is comparable only across reads on the same connection.
    // File metadata also covers changes that replace or rewrite the main file.
    const changes = db.prepare('PRAGMA data_version')
    async function version() {
      try {
        const rows = meta.all()
        if (rows.length !== 1 || rows[0].workspace_code !== code) unavailable()
        const data = changes.get().data_version
        const current = await sourceFile()
        if (!db || current.dev !== original.dev || current.ino !== original.ino)
          unavailable()
        return opaque(
          [data, current.size, current.mtimeNs, current.ctimeNs].join('/'),
        )
      } catch {
        unavailable()
      }
    }
    await version()
    return { version, close }
  } catch {
    close()
    unavailable()
  }
}

export async function observeSource(mode, code) {
  if (
    !['local', 'dev', 'prod'].includes(mode) ||
    typeof code !== 'string' ||
    !/^[a-f0-9]{20}$/.test(code)
  )
    throw Error('INVALID_INPUT')
  if (mode === 'local') return localSource(code)
  const token = process.env.BLOB_READ_WRITE_TOKEN
  if (!token?.trim() || process.env.CURNUL_DR_TARGET !== mode)
    throw Error('REMOTE_NOT_SELECTED')

  const key = `workspaces/v1/${mode}/${code}.sqlite`
  const controller = new AbortController()
  return {
    async version() {
      try {
        if (controller.signal.aborted) unavailable()
        const { head } = await import('@vercel/blob')
        const { pathname, size, etag } = await head(key, {
          token,
          abortSignal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(15000),
          ]),
        })
        if (
          controller.signal.aborted ||
          pathname !== key ||
          !Number.isSafeInteger(size) ||
          size < 512 ||
          size > limit ||
          typeof etag !== 'string' ||
          !etag.trim()
        )
          unavailable()
        return opaque(etag)
      } catch {
        unavailable()
      }
    },
    close() {
      controller.abort()
    },
  }
}
