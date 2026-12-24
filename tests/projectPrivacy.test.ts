import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { execute } from '../server/service'

async function account(dir: string, name: string, fields: object) {
  const { body, cookie } = await execute(
    { ...fields, name, password: randomUUID() },
    '',
    dir,
  )
  if (!body.ok || !body.workspace || !cookie)
    throw Error('Authentication failed')
  const { actor, sessionTag } = body.workspace
  async function call(action: string, data: object = {}) {
    const { body } = await execute(
      { action, ...data, actorId: actor.id, sessionTag },
      cookie,
      dir,
    )
    if (!body.ok) throw Error(body.error)
    if (!body.workspace) throw Error('Session lost')
    return { ...body, workspace: body.workspace }
  }
  return { id: actor.id, call }
}

it('K06 keeps peer responses identical across private limit and availability edits', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'curnul-project-privacy-'))
  const now = Date.UTC(2027, 0, 1, 8)
  const step = 1_800_000
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
  try {
    const owner = await account(dir, 'Owner', {
      action: 'register',
      organization: 'Sample',
    })
    async function joinUser(name: string, role: string) {
      const { invite } = await owner.call('invite', { role })
      return account(dir, name, { action: 'join', invite })
    }
    const member = await joinUser('Author', 'member')
    const viewer = await joinUser('Viewer', 'viewer')
    const peer = await joinUser('Peer', 'reviewer')
    const target = await joinUser('Target', 'reviewer')
    const outside = await joinUser('Outside', 'reviewer')
    const created = await owner.call('createProject', {
      name: 'Private',
      controlled: true,
    })
    const projectId = created.workspace.projects[0].id
    let revision = 1
    for (const { id } of [member, viewer, peer, target]) {
      await owner.call('setProjectMember', {
        projectId,
        uid: id,
        enabled: true,
        revision: revision++,
      })
    }
    const terms = { projectId, role: 'write', expires: now + 24 * step }
    await owner.call('setAuthority', {
      ...terms,
      uid: peer.id,
      limit: 200,
      revision: revision++,
    })
    await owner.call('setAuthority', {
      ...terms,
      uid: target.id,
      limit: 300,
      revision: revision++,
    })
    await target.call('setAvailability', { revision: 0, starts: [now + step] })

    // Keep a real cancellation notice and an exportable record in the same project.
    const made = await member.call('create', {
      projectId,
      source: 'Sample',
      title: 'Synthetic',
      role: 'write',
      evidence: 'Sample',
    })
    const { id, version } = made.workspace.items[0]
    const ref = (revision: number) => ({ id, version, revision })
    await owner.call('setAmount', { ...ref(1), amount: 100 })
    await owner.call('assignReviewer', { ...ref(2), reviewer: peer.id })
    const request = { ...ref(3), reviewer: peer.id, start: now + 3 * step }
    const booked = await owner.call('reserve', request)
    await owner.call('release', {
      ...request,
      booking: booked.workspace.slots[0].booking,
    })
    await peer.call('verify', ref(3))
    await peer.call('grant', ref(4))
    await member.call('confirm', ref(5))
    // Replay the same request so another export audit entry cannot alter the comparison.
    const download = { ...ref(6), requestId: 'privacy-export' }
    const first = await member.call('export', download)
    expect(first.credential).toEqual({ name: 'Author', role: 'write', version })

    async function observe() {
      return {
        member: await member.call('state'),
        viewer: await viewer.call('state'),
        peer: await peer.call('state'),
        outside: await outside.call('state'),
        memberProfile: await member.call('profile'),
        peerProfile: await peer.call('profile'),
        download: await member.call('export', download),
      }
    }
    const before = await observe()
    expect(before.outside.workspace.projects).toEqual([])
    expect(before.peer.workspace.slotNotices).toMatchObject([
      { start: request.start },
    ])
    expect(before.peer.workspace.projects[0].authorities).toMatchObject([
      { uid: peer.id, limit: 200 },
    ])
    expect(before.download.credential).toEqual(first.credential)
    for (const role of ['member', 'viewer', 'peer'] as const) {
      expect(before[role].workspace.projects).toMatchObject([
        { id: projectId, role: role === 'peer' ? 'reviewer' : role },
      ])
    }
    const change = { ...terms, uid: target.id, limit: 400, revision }
    const updated = await owner.call('setAuthority', change)
    expect(updated.workspace.projects[0].revision).toBe(revision + 1)
    expect(updated.workspace.projects[0].authorities).toContainEqual(
      expect.objectContaining({ uid: target.id, limit: 400 }),
    )
    const own = await target.call('state')
    expect(own.workspace.projects[0].authorities).toMatchObject([
      { uid: target.id, limit: 400 },
    ])
    expect(await observe()).toStrictEqual(before)
    await expect(
      owner.call('setAuthority', { ...change, limit: 500 }),
    ).rejects.toThrow('STALE_VERSION')

    const starts = [now + 2 * step]
    const saved = await target.call('setAvailability', { revision: 1, starts })
    const admin = await owner.call('state')
    for (const result of [saved, admin]) {
      expect(result.workspace.availability).toMatchObject([
        { uid: target.id, revision: 2, starts },
      ])
    }
    expect(admin.workspace.projects).toStrictEqual(updated.workspace.projects)
    expect(admin.workspace.items).toStrictEqual(updated.workspace.items)
    expect(await observe()).toStrictEqual(before)
    for (const result of [...Object.values(before), own, saved]) {
      for (const project of result.workspace.projects)
        expect(project).not.toHaveProperty('revision')
    }
  } finally {
    clock.mockRestore()
    await rm(dir, { recursive: true, force: true })
  }
}, 30000)
