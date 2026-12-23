import type { Credential, Item } from './work'

export const maxWalletEntries = 50
export const exportable = (item: Item, uid: string) =>
  item.authorId === uid &&
  item.state === 'verified' &&
  item.confirmed &&
  item.granted
export const reference = (item: Item) => ({
  id: item.id,
  version: item.version,
  revision: item.history.length,
})
export type Wallet = { format: 'curnul-private-v1'; credentials: Credential[] }
export function readWallet(raw: string): Credential[] {
  const value = JSON.parse(raw)
  const rows =
    value?.format === 'curnul-private-v1' && Object.keys(value).length === 2
      ? value.credentials
      : [value]
  if (!Array.isArray(rows) || !rows.length || rows.length > maxWalletEntries)
    throw Error('INVALID_INPUT')
  return rows.map((row) => {
    if (
      !row ||
      typeof row !== 'object' ||
      Object.keys(row).length !== 3 ||
      typeof row.name !== 'string' ||
      !row.name.trim() ||
      row.name.length > 50 ||
      /[\p{Cc}\p{Cf}\p{Cs}]/u.test(row.name) ||
      !['detect', 'write', 'test', 'approve'].includes(row.role) ||
      !Number.isSafeInteger(row.version) ||
      row.version < 1 ||
      row.name !== rows[0].name
    )
      throw Error('INVALID_INPUT')
    return { name: row.name, role: row.role, version: row.version }
  })
}
