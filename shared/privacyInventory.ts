import { privacyFindings, type PrivacyKind } from './privacy.js'
import type { Item } from './work.js'

const current = [
  'title',
  'evidence',
  'source',
  'author',
  'reviewer',
  'note',
] as const
export type PrivacyField = (typeof current)[number] | 'history'
type Finding = { field: PrivacyField; kinds: PrivacyKind[] }

// Only createFromEvidence generates this exact prefix and UUIDv4 format.
const generated =
  /^evidence:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export function privacyInventory(items: readonly Item[]) {
  const inventory: { id: string; fields: Finding[] }[] = []
  for (const item of items) {
    const fields: Finding[] = []
    for (const field of current) {
      if (
        field === 'source' &&
        item.linked === true &&
        generated.test(item.source)
      )
        continue
      const kinds = privacyFindings(item[field])
      if (kinds.length) fields.push({ field, kinds })
    }

    // Scan each visible value separately to avoid matches across field boundaries.
    const history = new Set<PrivacyKind>()
    for (const { actor, note } of item.history) {
      for (const kind of privacyFindings(actor)) history.add(kind)
      for (const kind of privacyFindings(note)) history.add(kind)
    }
    if (history.size) fields.push({ field: 'history', kinds: [...history] })
    if (fields.length) inventory.push({ id: item.id, fields })
  }
  return inventory
}
