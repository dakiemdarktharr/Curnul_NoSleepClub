import type { DatabaseSync } from 'node:sqlite'
import type { Actor } from '../shared/work.js'
import { maxWalletEntries, readWallet, type Wallet } from '../shared/wallet.js'
import { work } from './work.js'

// Run within the session's transaction. Re-use the individual export policy
// and its audit event. A single stale choice aborts the entire download.
export function wallet(
  db: DatabaseSync,
  actor: Actor,
  selection: unknown,
): Wallet {
  if (actor.role === 'viewer') throw Error('FORBIDDEN')
  if (
    !Array.isArray(selection) ||
    !selection.length ||
    selection.length > maxWalletEntries
  )
    throw Error('INVALID_INPUT')
  const seen = new Set<string>()
  const target = db.prepare(
    'SELECT (SELECT count(*) FROM work_history h WHERE h.item=w.id) AS revision FROM work_items w WHERE w.id=? AND w.author=?',
  )
  const credentials = selection.map((ref) => {
    if (
      !ref ||
      typeof ref.id !== 'string' ||
      seen.has(ref.id) ||
      !Number.isSafeInteger(ref.revision) ||
      !Number.isSafeInteger(ref.version)
    )
      throw Error('INVALID_INPUT')
    seen.add(ref.id)
    if (target.get(ref.id, actor.id)?.revision !== ref.revision)
      throw Error('STALE_VERSION')
    const result = work(db, actor, 'export', {
      id: ref.id,
      version: ref.version,
    })
    if (!result.credential) throw Error('INVALID_STATE')
    return result.credential
  })
  const bundle: Wallet = { format: 'curnul-private-v1', credentials }
  readWallet(JSON.stringify(bundle))
  return bundle
}
