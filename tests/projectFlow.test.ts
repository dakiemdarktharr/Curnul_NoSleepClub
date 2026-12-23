import { expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { execute } from '../server/service'
import { DatabaseSync } from 'node:sqlite'
import { upgradeProjectScope } from '../server/projectPolicy'
import { initWork } from '../server/work'

async function fixture(dir: string, fields: object) {
  const result = await execute({ ...fields, password: randomUUID() }, '', dir)
  if (!result.body.ok || !result.body.workspace || !result.cookie)
    throw Error('auth')
  const cookie = result.cookie
  let w = result.body.workspace
  const id = w.actor.id
  const call = async (action: string, args: object = {}) => {
    const response = await execute(
      { action, ...args, actorId: id, sessionTag: w.sessionTag },
      cookie,
      dir,
    )
    if (!response.body.ok) throw Error(response.body.error)
    if (!response.body.workspace) throw Error('inactive')
    w = response.body.workspace
    return response.body
  }
  return {
    call,
    id,
    get w() {
      return w
    },
  }
}
const sample = {
  source: 'S-1',
  title: 'Test summary',
  role: 'write',
  evidence: 'Synthetic only',
}
it('keeps projects separate across same-source work, sharing, wallet, assignment, reassignment and nominations', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'curnul-project-'))
  try {
    const admin = await fixture(dir, {
      action: 'register',
      organization: 'Test',
      name: 'Demo owner',
    })
    const joinUser = async (role: string) =>
      fixture(dir, {
        action: 'join',
        name: 'Demo ' + role,
        invite: (await admin.call('invite', { role })).invite,
      })
    const member = await joinUser('member'),
      viewer = await joinUser('viewer'),
      reviewer = await joinUser('reviewer')
    const project = async (name: string) => {
      await admin.call('createProject', { name })
      return admin.w.projects.find((p) => p.name === name)!.id
    }
    const change = async (projectId: string, uid: string, enabled = true) => {
      const revision = admin.w.projects.find(
        (p) => p.id === projectId,
      )!.revision
      const args = { projectId, revision, uid, enabled }
      await admin.call('setProjectMember', args)
      return args
    }
    const a = await project('Private Alpha'),
      b = await project('Private Beta')
    await expect(
      member.call('create', { ...sample, projectId: a }),
    ).rejects.toThrow('FORBIDDEN')
    await expect(member.call('createProject', { name: 'Bad' })).rejects.toThrow(
      'FORBIDDEN',
    )
    for (const target of [a, b]) await change(target, member.id)
    await change(a, viewer.id)
    await change(b, reviewer.id)
    await expect(member.call('create', sample)).rejects.toThrow('INVALID_INPUT')
    const ref = (projectId: string) => {
      const item = admin.w.items.find(
        (i) => (i.projectId ?? '') === projectId && !i.linked,
      )!
      return {
        id: item.id,
        version: item.version,
        revision: item.history.length,
      }
    }
    const fresh = async (p: string) => {
      await admin.call('state')
      return ref(p)
    }
    const submit = (p: string) => ({
      ...sample,
      projectId: p,
      requestId: p || 'global',
      title: 'Work ' + (p === a ? 'Alpha' : p === b ? 'Beta' : 'Common'),
    })
    for (const p of [a, b, '']) {
      await member.call('create', submit(p))
      const item = await fresh(p)
      if (p === a)
        await expect(
          admin.call('assignReviewer', { ...item, reviewer: reviewer.id }),
        ).rejects.toThrow('FORBIDDEN')
      if (p === b)
        await admin.call('assignReviewer', { ...item, reviewer: reviewer.id })
      await admin.call('verify', ref(p))
      await admin.call('grant', ref(p))
      await member.call('confirm', ref(p))
      await member.call('share', await fresh(p))
    }
    await viewer.call('state')
    expect(viewer.w.credentials).toHaveLength(2)
    expect(viewer.w.projects.map((p) => p.id)).toEqual([a])
    expect(JSON.stringify(viewer.w)).not.toContain('Private Beta')
    expect(viewer.w.projects[0]).not.toHaveProperty('memberIds')
    expect(Object.keys(viewer.w.credentials[0]).sort()).toEqual([
      'name',
      'role',
      'version',
    ])
    await reviewer.call('state')
    expect(reviewer.w.items.map((i) => i.projectId)).toEqual([b])
    await member.call('profile')
    expect(new Set(member.w.activity!.map((e) => e.outcome)).size).toBe(3)
    const aRef = await fresh(a),
      bRef = ref(b)
    await expect(
      member.call('revise', { ...sample, ...aRef, projectId: b }),
    ).rejects.toThrow('INVALID_INPUT')
    for (const source of ['ticket', 'sop']) await admin.call('sync', { source })
    await admin.call('link', { ticket: 'T-01', sop: 'SOP-01' })
    const linkId = admin.w.inbox!.links[0].linkId
    for (const role of ['test', 'detect'])
      await admin.call('nominate', {
        role,
        linkId,
        uid: member.id,
        projectId: a,
        title: 'Alpha sample',
      })
    await member.call('state')
    const [first, second] = member.w.nominations
    await expect(
      member.call('acceptNomination', { id: first.id, projectId: b }),
    ).rejects.toThrow('INVALID_INPUT')
    await member.call('acceptNomination', { id: first.id })
    expect(member.w.items.find((i) => i.linked)?.projectId).toBe(a)
    const remove = await change(a, member.id, false)
    await expect(
      admin.call('setProjectMember', { ...remove, enabled: true }),
    ).rejects.toThrow('STALE_VERSION')
    await member.call('profile')
    expect(member.w.items).toHaveLength(2)
    expect(member.w.nominations).toHaveLength(0)
    expect(JSON.stringify(member.w)).not.toContain('Alpha')
    expect(admin.w.nominations.find((n) => n.id === second.id)?.state).toBe(
      'cancelled',
    )
    await expect(
      member.call('acceptNomination', { id: second.id }),
    ).rejects.toThrow('FORBIDDEN')
    await expect(member.call('create', submit(a))).rejects.toThrow('NOT_FOUND')
    await expect(
      member.call('wallet', { selection: [bRef, aRef] }),
    ).rejects.toThrow('STALE_VERSION')
    expect(await fresh(b)).toEqual(bRef)
    await viewer.call('state')
    expect(viewer.w.credentials).toHaveLength(1)
    expect(
      (await member.call('wallet', { selection: [bRef] })).wallet,
    ).toBeDefined()
    await change(a, member.id)
    await expect(member.call('share', aRef)).rejects.toThrow('STALE_VERSION')
    await member.call('state')
    expect(member.w.items.find((i) => i.id === aRef.id)).toMatchObject({
      granted: false,
      confirmed: false,
      shared: false,
    })
    await admin.call('setRole', { id: member.id, role: 'reviewer' })
    expect(
      admin.w.projects.every((p) => !p.memberIds?.includes(member.id)),
    ).toBe(true)
    expect(admin.w.items.find((i) => i.id === bRef.id)?.shared).toBe(false)
    expect(admin.w.items.find((i) => !i.projectId)?.shared).toBe(true)
    await expect(member.call('profile')).rejects.toThrow('UNAUTHORIZED')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}, 30000)

it('upgrades populated legacy work tables without losing history, retries or bookings', () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(
      'PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE',
    )
    db.exec(
      `CREATE TABLE work_items(id TEXT PRIMARY KEY,data TEXT NOT NULL, author TEXT GENERATED ALWAYS AS (json_extract(data,'$.authorId')) STORED, source TEXT GENERATED ALWAYS AS (json_extract(data,'$.source')) STORED, contribution_role TEXT GENERATED ALWAYS AS (json_extract(data,'$.role')) STORED, UNIQUE(author,source,contribution_role)) STRICT;`,
    )
    initWork(db)
    db.exec(`INSERT INTO work_items(id,data) VALUES ('i','{"authorId":"m","source":"A","role":"test"}');
 INSERT INTO work_history VALUES(4,'i','m','member','{}',NULL);
 INSERT INTO work_retries VALUES('m','req','original','i',1);
 CREATE TABLE review_slots(item TEXT PRIMARY KEY REFERENCES work_items(id),reviewer TEXT);
 INSERT INTO review_slots VALUES('i','r');`)
    upgradeProjectScope(db)
    upgradeProjectScope(db)
    db.exec(
      `INSERT INTO work_items(id,data) VALUES ('ii','{"authorId":"m","source":"A","role":"test","projectId":"p"}'); COMMIT`,
    )
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    expect(db.prepare('SELECT seq,item FROM work_history').all()).toEqual([
      { seq: 4, item: 'i' },
    ])
    expect(
      db.prepare('SELECT fingerprint FROM work_retries').get()?.fingerprint,
    ).toBe('original')
    expect(
      db.prepare('SELECT reviewer FROM review_slots').get()?.reviewer,
    ).toBe('r')
    expect(
      db.prepare('SELECT project_scope FROM work_items ORDER BY id').all(),
    ).toEqual([{ project_scope: '' }, { project_scope: 'p' }])
  } finally {
    db.close()
  }
})
