import type { DatabaseSync } from 'node:sqlite'
import type { Actor } from '../shared/work.js'
import { slotMs } from '../shared/availability.js'
import { bookedSlots } from './reservations.js'

const limit = 48

function initialized(db: DatabaseSync) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='review_notices'",
    )
    .get()
}

export function slotNotices(db: DatabaseSync, actor: Actor) {
  if (!initialized(db)) return {}
  const rows = db
    .prepare(
      'SELECT id,start FROM review_notices WHERE uid=? AND start>? ORDER BY rowid DESC LIMIT ?',
    )
    .all(actor.id, Date.now() - slotMs, limit)
  return rows.length
    ? {
        slotNotices: rows.map((row) => ({
          id: String(row.id),
          start: Number(row.start),
        })),
      }
    : {}
}

export function clearSlotNotices(db: DatabaseSync, uid: string) {
  if (initialized(db))
    db.prepare('DELETE FROM review_notices WHERE uid=?').run(uid)
}

export function dismissSlotNotice(
  db: DatabaseSync,
  actor: Actor,
  input: Record<string, unknown>,
) {
  const { id } = input
  if (
    typeof id !== 'string' ||
    !/^[a-f0-9]{32}$/.test(id) ||
    Object.keys(input).some(
      (key) => !['action', 'actorId', 'sessionTag', 'id'].includes(key),
    )
  )
    throw Error('INVALID_INPUT')
  if (initialized(db))
    db.prepare('DELETE FROM review_notices WHERE uid=? AND id=?').run(
      actor.id,
      id,
    )
}

// Both snapshots and all writes run in the same workspace transaction. A
// previous booking is never persisted in a notice, even for a legacy slot.
export function watchSlots(db: DatabaseSync) {
  const before = bookedSlots(db, false)
  return (selfResolvedItem?: { item: string; reviewer: string }) => {
    if (!before.length) return false
    const after = new Map(
      bookedSlots(db, true).map((slot) => [slot.item, slot]),
    )
    const cutoff = Date.now() - slotMs
    const ended = before.filter((slot) => {
      const current = after.get(slot.item)
      return (
        slot.start > cutoff &&
        (!current ||
          slot.booking !== current.booking ||
          slot.start !== current.start ||
          slot.reviewer !== current.reviewer)
      )
    })
    if (!ended.length) return false
    // A changed history or assignment can hide a hold without deleting it.
    // Consume even self-resolved holds so the next read cannot notify again.
    const remove = db.prepare(
      'DELETE FROM review_slots WHERE item=? RETURNING revision',
    )
    // Legacy decisions could leave the raw hold behind. Only the first event
    // after its revision ended it, even if additional actions followed.
    const firstChange = db.prepare(
      `SELECT actor,json_extract(event,'$.action') AS action FROM work_history
       WHERE item=? ORDER BY seq LIMIT 1 OFFSET ?`,
    )
    const notify = ended.filter((slot) => {
      const removed = !after.has(slot.item) && remove.get(slot.item)
      if (
        slot.item === selfResolvedItem?.item &&
        slot.reviewer === selfResolvedItem.reviewer
      )
        return false
      if (!removed) return true
      const event = firstChange.get(slot.item, removed.revision)
      return (
        event?.actor !== slot.reviewer ||
        !['verify', 'changes', 'decline'].includes(String(event.action))
      )
    })
    // Both people lose the hold together. Suppress only the person who acted.
    for (const slot of ended) {
      if (!slot.secondary) continue
      // Retain the mandate but invalidate the approval on the lost hold.
      db.prepare(
        `UPDATE review_pairs SET cosigned=0
        WHERE item=? AND booking=? AND cosigned=1 AND EXISTS (
          SELECT 1 FROM work_items WHERE id=review_pairs.item
          AND json_extract(data,'$.state')='pending'
        )`,
      ).run(slot.item, slot.booking)
      if (
        slot.item !== selfResolvedItem?.item ||
        slot.secondary !== selfResolvedItem.reviewer
      )
        notify.push({ ...slot, reviewer: slot.secondary })
    }
    if (!notify.length) return true

    db.exec(`CREATE TABLE IF NOT EXISTS review_notices(
      uid TEXT NOT NULL, id TEXT PRIMARY KEY, start INTEGER NOT NULL
    ) STRICT`)
    db.prepare('DELETE FROM review_notices WHERE start<=?').run(cutoff)
    const insert = db.prepare(`INSERT INTO review_notices(uid,id,start)
      SELECT id,lower(hex(randomblob(16))),? FROM accounts WHERE id=? AND enabled=1`)
    const recipients = new Set<string>()
    for (const slot of notify) {
      insert.run(slot.start, slot.reviewer)
      recipients.add(slot.reviewer)
    }
    const trim =
      db.prepare(`DELETE FROM review_notices WHERE uid=? AND rowid NOT IN
      (SELECT rowid FROM review_notices WHERE uid=? ORDER BY rowid DESC LIMIT ?)`)
    for (const uid of recipients) trim.run(uid, uid, limit)
    return true
  }
}
