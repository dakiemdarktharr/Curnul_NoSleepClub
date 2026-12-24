import type { WorkspaceData } from '../shared/session'

export function memberGuard(owner: WorkspaceData, id: string) {
  const member = owner.members.find((row) => row.id === id)
  const expectedAccess = owner.memberAccess?.[id]
  if (owner.actor.role !== 'owner' || !member || !expectedAccess)
    throw Error('Missing owner access snapshot for member')
  return { id, expectedRole: member.role, expectedAccess }
}
