// The operator provisions a private directory outside both the app and the source tree.
// No names, paths or environment values are accepted from HTTP clients.
import { createHash } from 'node:crypto'
import { closeSync, lstatSync, openSync, realpathSync } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

function inside(root: string, path: string) {
  const r = relative(root, path)
  return !r || (!isAbsolute(r) && r !== '..' && !r.startsWith('..' + sep))
}
function invalid(): never {
  throw Error('INVALID_WITNESS')
}
function check(path: string, dir: boolean) {
  const s = lstatSync(path)
  if (dir ? !s.isDirectory() : !s.isFile() || s.nlink !== 1) invalid()
  if (
    process.platform !== 'win32' &&
    ((s.mode & 0o077) !== 0 || s.uid !== process.getuid?.())
  )
    invalid()
}
export function withWitness<T>(
  code: string,
  sourceRoot: string | undefined,
  task: (ledger: DatabaseSync, key: string) => T,
): T {
  const root = process.env.CURNUL_WITNESS_DIR,
    key = process.env.CURNUL_WITNESS_KEY
  if (
    key === process.env.CURNUL_BACKUP_PASSPHRASE ||
    process.env.VERCEL ||
    !root ||
    !isAbsolute(root) ||
    !key ||
    !/^[a-f0-9]{64}$/.test(key) ||
    !/^[a-f0-9]{20}$/.test(code)
  )
    invalid()
  check(root, true)
  const dir = realpathSync(root)
  if (inside(realpathSync(process.cwd()), dir)) invalid()
  if (sourceRoot) {
    const live = realpathSync(sourceRoot)
    if (inside(live, dir) || inside(dir, live)) invalid()
  }
  const name = createHash('sha256')
    .update('curnul-local-witness-v1/' + code)
    .digest('hex')
  const path = join(dir, name + '.sqlite')
  let created = false
  if (sourceRoot) {
    try {
      closeSync(openSync(path, 'wx', 0o600))
      created = true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') invalid()
    }
  }
  check(path, false)
  const ledger = new DatabaseSync(path, { readOnly: !sourceRoot })
  try {
    ledger.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=150')
    if (
      !created &&
      !ledger
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='witness_header'",
        )
        .get()
    )
      invalid()
    if (sourceRoot) ledger.exec('PRAGMA synchronous=FULL')
    else ledger.exec('PRAGMA query_only=ON; BEGIN')
    return task(ledger, key)
  } finally {
    ledger.close()
  }
}
