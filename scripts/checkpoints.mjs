// Operator-only. A scheduler calls capture or runs watch. Inspect never restores
// into a live workspace and never silently selects an older generation.
import { execFile } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { isAbsolute, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir, homedir } from 'node:os'
import { link, lstat, realpath, readdir, mkdtemp, rm } from 'node:fs/promises'
import { promisify } from 'node:util'

const run = promisify(execFile)
const cli = fileURLToPath(new URL('./workspace-dr.mjs', import.meta.url))
const repo = fileURLToPath(new URL('../', import.meta.url))
const [action, mode, code, root, ...extra] = process.argv.slice(2)
const fail = () => {
  throw Error('CHECKPOINT_FAILED')
}
const report = (data) => console.log(JSON.stringify(data))

async function invoke(op, file, nonce) {
  const env = { ...process.env, NODE_NO_WARNINGS: '1' }
  delete env.CURNUL_NEW_OWNER_PASSWORD
  if (op === 'verify' || mode === 'local') delete env.BLOB_READ_WRITE_TOKEN
  delete env.CURNUL_CHECKPOINT_NONCE
  if (nonce) env.CURNUL_CHECKPOINT_NONCE = nonce
  const temp = await mkdtemp(join(tmpdir(), 'curnul-checkpoint-'))
  env.TEMP = env.TMP = env.TMPDIR = temp
  try {
    const { stdout } = await run(
      process.execPath,
      [cli, op, mode, code, file],
      {
        env,
        windowsHide: true,
        timeout: 90000,
        maxBuffer: 8192,
      },
    )
    const data = JSON.parse(stdout)
    const { accounts, events, items } = data
    if (
      ![accounts, events, items].every(
        (x) => Number.isSafeInteger(x) && x >= 0,
      ) ||
      (op === 'verify' && data.verified !== true)
    )
      fail()
    if (
      !Number.isSafeInteger(data.startedAt) ||
      !/^[0-9]{13}$/.test(String(data.startedAt)) ||
      !/^[a-f0-9]{24}$/.test(data.nonce) ||
      (nonce && nonce !== data.nonce)
    )
      fail()
    return {
      accounts,
      events,
      items,
      startedAt: data.startedAt,
      nonce: data.nonce,
      capturedVersion: data.capturedVersion,
    }
  } finally {
    await rm(temp, { recursive: true, force: true, maxRetries: 3 })
  }
}

async function main() {
  if (
    !['capture', 'inspect', 'watch'].includes(action) ||
    !['local', 'dev', 'prod'].includes(mode) ||
    !/^[a-f0-9]{20}$/.test(code ?? '') ||
    !root ||
    !isAbsolute(root) ||
    (action === 'watch'
      ? extra.length < 1 || extra.length > 2
      : extra.length > 0)
  )
    fail()
  const maxAge = process.env.CURNUL_DR_MAX_AGE_MINUTES
  if (maxAge !== undefined && !/^[1-9][0-9]{0,6}$/.test(maxAge)) fail()
  const dir = await realpath(root)
  const rel = relative(await realpath(repo), dir)
  if (
    !rel ||
    (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel)) ||
    !(await lstat(dir)).isDirectory()
  )
    fail()
  const pinned = await lstat(dir, { bigint: true })
  let localRoot, pinnedSource
  const rootPath = process.env.CURNUL_DR_DIR || join(homedir(), '.curnul-local')
  if (action !== 'inspect' && mode === 'local') {
    const source = await realpath(
      process.env.CURNUL_DR_DIR || join(homedir(), '.curnul-local'),
    )
    localRoot = source
    pinnedSource = await lstat(join(source, code + '.sqlite'), { bigint: true })
    const nested = relative(source, dir)
    if (
      !nested ||
      (!nested.startsWith('..' + sep) && nested !== '..' && !isAbsolute(nested))
    )
      fail()
  }
  const scope = createHash('sha256')
    .update(mode + '/' + code)
    .digest('hex')
    .slice(0, 24)
  const prefix = scope + '-'
  async function assertPaths() {
    const current = await lstat(dir, { bigint: true })
    if (
      !current.isDirectory() ||
      current.dev !== pinned.dev ||
      current.ino !== pinned.ino ||
      (await realpath(root)) !== dir
    )
      fail()
    if (localRoot) {
      if ((await realpath(rootPath)) !== localRoot) fail()
      const live = await lstat(join(localRoot, code + '.sqlite'), {
        bigint: true,
      })
      if (
        !live.isFile() ||
        live.nlink !== 1n ||
        live.dev !== pinnedSource.dev ||
        live.ino !== pinnedSource.ino
      )
        fail()
    }
  }
  async function capture() {
    await assertPaths()
    const nonce = randomBytes(12).toString('hex')
    const stageDir = await mkdtemp(join(dir, '.pending-'))
    const stage = join(stageDir, 'archive.curnul-backup')
    let result
    try {
      const original = await invoke('backup', stage, nonce)
      const restored = await invoke('verify', stage)
      const start = original.startedAt
      const name = prefix + start + '-' + nonce + '.curnul-backup'
      if (
        original.items !== restored.items ||
        original.accounts !== restored.accounts ||
        original.events > restored.events ||
        start !== restored.startedAt ||
        restored.nonce !== nonce ||
        start > Date.now()
      )
        fail()
      if (
        mode !== 'local' &&
        !/^[0-9a-f]{64}$/.test(original.capturedVersion ?? '')
      )
        fail()
      await assertPaths()
      await link(stage, join(dir, name))
      result = {
        archive: name,
        verified: true,
        startedAt: start,
        elapsedMs: Date.now() - start,
        ...(action === 'watch'
          ? { capturedVersion: original.capturedVersion }
          : {}),
        items: original.items,
        events: original.events,
        accounts: original.accounts,
      }
    } finally {
      await rm(stageDir, { recursive: true, force: true, maxRetries: 3 })
    }
    return result
  }
  if (action === 'capture') return report(await capture())
  if (action === 'watch') {
    const [seconds, limit] = extra
    if (
      !/^[1-9][0-9]{0,4}$/.test(seconds) ||
      Number(seconds) > 86400 ||
      (limit !== undefined && !/^[1-9][0-9]{0,6}$/.test(limit)) ||
      (maxAge !== undefined && Number(seconds) * 2 >= Number(maxAge) * 60) ||
      !process.env.CURNUL_BACKUP_PASSPHRASE ||
      process.env.CURNUL_BACKUP_PASSPHRASE.trim().length < 24 ||
      process.env.CURNUL_BACKUP_PASSPHRASE.length > 256
    )
      fail()
    const { observeSource } = await import('./watch-source.mjs')
    const { watchLoop } = await import('./watch-loop.mjs')
    const control = new AbortController()
    const stop = () => control.abort()
    process.on('SIGINT', stop)
    process.on('SIGTERM', stop)
    try {
      let last
      async function fingerprint(name) {
        await assertPaths()
        const file = await lstat(join(dir, name), { bigint: true })
        if (!file.isFile()) fail()
        return [file.dev, file.ino, file.size, file.mtimeNs, file.ctimeNs].join(
          '/',
        )
      }
      await watchLoop({
        source: await observeSource(mode, code),
        capture: async () => {
          const result = await capture()
          last = await fingerprint(result.archive)
          return result
        },
        intact: async (name) => {
          try {
            return last === (await fingerprint(name))
          } catch (error) {
            if (error.code === 'ENOENT') return false
            throw error
          }
        },
        report,
        signal: control.signal,
        intervalMs: Number(seconds) * 1000,
        maxAgeMs: maxAge ? Number(maxAge) * 60000 : undefined,
        cycles: limit === undefined ? Infinity : Number(limit),
      })
    } finally {
      process.off('SIGINT', stop)
      process.off('SIGTERM', stop)
    }
    return
  }
  const names = (await readdir(dir))
    .filter(
      (n) =>
        n.startsWith(prefix) &&
        /^\d{13}-[a-f0-9]{24}\.curnul-backup$/.test(n.slice(prefix.length)),
    )
    .sort()
    .reverse()
  let skipped = 0
  // Bounded work for unattended checks. An earlier snapshot requires explicit
  // reconciliation even when it opens and passes every integrity check.
  for (const name of names.slice(0, 8)) {
    const path = join(dir, name)
    const start = Number(name.slice(prefix.length, prefix.length + 13))
    try {
      if (!(await lstat(path)).isFile() || start > Date.now()) fail()
      const { startedAt, nonce, ...counts } = await invoke('verify', path)
      if (name !== prefix + startedAt + '-' + nonce + '.curnul-backup') fail()
      const ageMs = Date.now() - start
      if (ageMs < 0) fail()
      const overdue =
        maxAge === undefined ? null : ageMs > Number(maxAge) * 60000
      report({
        archive: name,
        verified: true,
        startedAt: start,
        ageMs,
        overdue,
        skipped,
        available: names.length,
        ...counts,
      })
      if (skipped || overdue) process.exitCode = 2
      return
    } catch {
      skipped++
    }
  }
  report({ verified: false, skipped, available: names.length })
  process.exitCode = 1
}

main().catch(() => {
  console.error('CHECKPOINT_FAILED')
  process.exitCode = 1
})
