import { expect, it, afterEach, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  readdirSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { execute } from '../server/service'
import { review } from '../server/review'
import type { WorkspaceData } from '../shared/session'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true })
})
async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'curnul-qa-'))
  dirs.push(dir)
  const password = randomUUID(),
    replacement = randomUUID(),
    phrase = randomUUID()
  const archive = join(dir, 'safe.curnul-backup')
  async function auth(fields: object) {
    const result = await execute({ password, ...fields }, '', dir)
    if (!result.body.ok || !result.body.workspace || !result.cookie)
      throw Error('auth')
    const cookie = result.cookie
    let w = result.body.workspace
    async function call(action: string, args: object = {}) {
      const r = await execute(
        { action, actorId: w.actor.id, sessionTag: w.sessionTag, ...args },
        cookie,
        dir,
      )
      if (!r.body.ok || !r.body.workspace) throw Error(action)
      w = r.body.workspace
      return r.body
    }
    return {
      cookie,
      call,
      get w() {
        return w
      },
    }
  }
  const owner = await auth({
    action: 'register',
    organization: 'Synthetic demo',
    name: 'Demo owner',
  })
  const code = owner.w.code
  function run(
    action: string,
    source = code,
    pass = phrase,
    next = replacement,
    root = dir,
  ) {
    const result = spawnSync(
      process.execPath,
      ['scripts/workspace-dr.mjs', action, 'local', source, archive],
      {
        encoding: 'utf8',
        timeout: 25000,
        env: {
          ...process.env,
          NODE_NO_WARNINGS: '1',
          CURNUL_BACKUP_PASSPHRASE: pass,
          CURNUL_DR_DIR: root,
          CURNUL_NEW_OWNER_PASSWORD: next,
        },
      },
    )
    for (const secret of [password, pass, next])
      expect(result.stdout + result.stderr).not.toContain(secret)
    return {
      status: result.status,
      error: result.stderr.trim(),
      out: result.stdout.trim(),
    }
  }
  const file = (workspace = code) => join(dir, workspace + '.sqlite')
  function backup() {
    const result = run('backup')
    expect(result.error).toBe('')
    expect(result.status).toBe(0)
    const bytes = readFileSync(archive)
    expect(bytes.includes('SQLite format 3')).toBe(false)
    expect(bytes.includes('Demo owner')).toBe(false)
    return bytes
  }
  function restore() {
    const result = run('restore')
    expect(result.error).toBe('')
    expect(result.status).toBe(0)
    const next = JSON.parse(result.out).workspace
    expect(next).toMatch(/^[a-f0-9]{20}$/)
    expect(next).not.toBe(code)
    return next as string
  }
  return {
    owner,
    auth,
    archive,
    dir,
    file,
    code,
    password,
    replacement,
    phrase,
    run,
    backup,
    restore,
  }
}
const sample = {
  title: 'Synthetic only',
  role: 'test',
  source: 'Example',
  evidence: 'QA test',
}
const ref = (w: WorkspaceData) => {
  const i = w.items[0]
  return { id: i.id, version: i.version, revision: i.history.length }
}
it('restores an isolated operational workspace, preserving history and retiring existing authorities', async () => {
  const { owner, auth, dir, file, password, replacement, backup, restore } =
    await setup()
  const invite = async (role: string) =>
    (await owner.call('invite', { role })).invite
  const reviewer = await auth({
    action: 'join',
    name: 'Demo reviewer',
    invite: await invite('reviewer'),
  })
  const pendingInvite = await invite('member')
  await owner.call('createProject', { name: 'Private mock' })
  const projectId = owner.w.projects[0].id
  await owner.call('setProjectMember', {
    projectId,
    uid: reviewer.w.actor.id,
    revision: 1,
    enabled: true,
  })
  await owner.call('create', { ...sample, projectId, requestId: 'qa001' })
  await owner.call('assignReviewer', {
    ...ref(owner.w),
    reviewer: reviewer.w.actor.id,
  })
  await reviewer.call('state')
  await reviewer.call('verify', ref(reviewer.w))
  await reviewer.call('grant', ref(reviewer.w))
  await owner.call('state')
  await owner.call('confirm', ref(owner.w))
  await owner.call('share', ref(owner.w))
  expect(owner.w.items[0].shared).toBe(true)
  await owner.call('create', { ...sample, projectId, source: 'New pending' })
  const item = owner.w.items.find((i) => i.source === 'New pending')!
  await owner.call('assignReviewer', {
    id: item.id,
    revision: 1,
    version: 1,
    reviewer: reviewer.w.actor.id,
  })
  await owner.call('reserve', {
    id: item.id,
    revision: 2,
    version: 1,
    reviewer: reviewer.w.actor.id,
    start: (Math.ceil(Date.now() / 1800000) + 1) * 1800000,
  })
  for (const source of ['ticket', 'sop']) await owner.call('sync', { source })
  await owner.call('link', { ticket: 'T-01', sop: 'SOP-01' })
  const linkId = owner.w.inbox!.links[0].linkId
  for (const role of ['detect', 'write'])
    await owner.call('nominate', {
      uid: reviewer.w.actor.id,
      projectId,
      linkId,
      role,
      title: 'Reviewed settlement',
    })
  await reviewer.call('state')
  await reviewer.call('acceptNomination', { id: reviewer.w.nominations[0].id })
  await owner.call('assessment')
  const report = owner.w.assessment!
  await owner.call('labelCase', {
    caseRevision: report.caseRevision,
    id: report.cases[0].id,
    decision: 'same',
    clause: 1,
  })
  vi.stubEnv(
    'CURNUL_TOTP_V1_KEY',
    randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', ''),
  )
  await owner.call('issueRecovery', { currentPassword: password })
  expect(owner.w.recoveryExpires).toBeGreaterThan(Date.now())
  try {
    const setup = await owner.call('beginTotp', { currentPassword: password })
    expect(!!setup.totpSecret).toBe(true)
  } finally {
    vi.unstubAllEnvs()
  }
  const before = readFileSync(file())
  backup()
  const fresh = restore()
  expect(readFileSync(file()).equals(before)).toBe(true)
  const db = new DatabaseSync(file(fresh), { readOnly: true })
  try {
    for (const table of [
      'account_totp',
      'account_recovery',
      'sessions',
      'invites',
      'work_retries',
      'review_slots',
      'assessment_votes',
    ])
      expect(db.prepare('SELECT * FROM ' + table).all()).toEqual([])
    expect(
      db.prepare('SELECT * FROM assessment_vote_archive').all(),
    ).toHaveLength(1)
    expect(
      db
        .prepare('SELECT enabled,salt,secret FROM accounts WHERE id=?')
        .get(reviewer.w.actor.id),
    ).toMatchObject({ enabled: 0, salt: '', secret: '' })
  } finally {
    db.close()
  }
  const stale = await execute(
    { action: 'state' },
    fresh + '.' + owner.cookie.split('.')[1],
    dir,
  )
  expect(stale.body).toEqual({ ok: true, workspace: null })
  await expect(
    auth({
      action: 'join',
      invite: fresh + '.' + pendingInvite!.split('.')[1],
      name: 'Sample',
    }),
  ).rejects.toThrow()
  for (const name of ['Demo owner', 'Demo reviewer'])
    await expect(auth({ action: 'login', code: fresh, name })).rejects.toThrow()
  const live = await auth({
    action: 'login',
    code: fresh,
    name: 'Demo owner',
    password: replacement,
  })
  expect(live.w.members).toHaveLength(1)
  expect(live.w.projects).toEqual([
    {
      id: projectId,
      name: 'Private mock',
      revision: 3,
      memberIds: [],
      memberRoles: {},
      role: 'owner',
    },
  ])
  expect(live.w.items.every((i) => i.projectId === projectId)).toBe(true)
  expect(live.w.inbox!.links[0].linkId).toBe(linkId)
  expect(live.w.nominations.map((n) => n.state).sort()).toEqual([
    'cancelled',
    'expired',
  ])
  expect(live.w.items).toHaveLength(3)
  for (const i of live.w.items) {
    expect(i).toMatchObject({
      state: 'expired',
      shared: false,
      confirmed: false,
      granted: false,
      version: 2,
    })
    expect(i.assignedReviewer).toBeFalsy()
    expect(i.history.at(-1)?.action).toBe('restore')
    expect(i.history.slice(0, -1)).toEqual(
      owner.w.items.find((old) => old.id === i.id)!.history,
    )
  }
  await live.call('assessment')
  expect(live.w.assessment!.cases[0].votes).toBe(0)
  await expect(live.call('create', { ...sample, projectId })).rejects.toThrow(
    'CONFLICT',
  )
  await live.call('create', { ...sample, projectId, source: 'Fresh reference' })
  const viewer = await auth({
    action: 'join',
    name: 'Fresh viewer',
    invite: (await live.call('invite', { role: 'viewer' })).invite,
  })
  expect(viewer.w.credentials).toEqual([])
  expect(viewer.w.items).toEqual([])
}, 45000)
it('rejects password reuse, wrong passphrase, workspace substitution, truncation and tampering without publishing', async () => {
  const { dir, archive, code, run, password, phrase, backup, replacement } =
    await setup()
  const bytes = backup()
  expect(run('backup').error).toBe('DESTINATION_EXISTS')
  expect(readFileSync(archive)).toEqual(bytes)
  expect(run('restore', code, phrase, password).error).toBe('INVALID_INPUT')
  expect(run('restore', code, randomUUID()).error).toBe('INVALID_ARCHIVE')
  expect(run('restore', 'a'.repeat(20)).error).toBe('INVALID_ARCHIVE')
  writeFileSync(archive, bytes.subarray(0, 38))
  expect(run('restore').error).toBe('INVALID_ARCHIVE')
  const changed = Buffer.from(bytes)
  changed[100] ^= 1
  writeFileSync(archive, changed)
  expect(run('restore').error).toBe('INVALID_ARCHIVE')
  expect(readdirSync(dir).filter((f) => f.endsWith('.sqlite'))).toEqual([
    code + '.sqlite',
  ])
  writeFileSync(archive, bytes)
  const clean = join(dir, 'clean')
  const result = run('restore', code, phrase, undefined, clean)
  expect(result.status).toBe(0)
  const auth = await execute(
    {
      action: 'login',
      name: 'Demo owner',
      password: replacement,
      code: JSON.parse(result.out).workspace,
    },
    '',
    clean,
  )
  expect(auth.body.ok).toBe(true)
}, 45000)
it('retains frozen scores, allows invitations even after retiring a full roster', async () => {
  const { owner, file, auth, backup, restore, replacement } = await setup()
  const invite = (await owner.call('invite', { role: 'reviewer' })).invite
  const peer = await auth({ action: 'join', invite, name: 'Demo peer' })
  const db = new DatabaseSync(file())
  let scores
  try {
    const actor = owner.w.actor
    const report = review(db, actor, { action: 'assessment' })
    const caseRevision = report.caseRevision
    for (const c of report.cases)
      for (const a of [actor, peer.w.actor])
        review(db, a, {
          action: 'labelCase',
          caseRevision,
          id: c.id,
          decision: 'same',
          clause: 1,
        })
    scores = review(db, actor, { action: 'lockCases', caseRevision }).scores
    for (let i = 2; i < 50; i++)
      db.prepare(
        "INSERT INTO accounts(id,name,normalized,role,salt,secret) SELECT ?,?,?,'member',salt,secret FROM accounts WHERE id=?",
      ).run(randomUUID(), 'Sample ' + i, 'sample ' + i, peer.w.actor.id)
  } finally {
    db.close()
  }
  backup()
  const code = restore()
  const live = await auth({
    action: 'login',
    name: 'Demo owner',
    password: replacement,
    code,
  })
  await live.call('assessment')
  expect(live.w.assessment!.scores).toEqual(scores)
  const token = (await live.call('invite', { role: 'member' })).invite
  const member = await auth({
    action: 'join',
    invite: token,
    name: 'New demo member',
  })
  expect(member.w.actor.role).toBe('member')
}, 45000)

it('rejects unsupported schema or insufficient post-restore capacity before reporting a usable archive', async () => {
  const { file, run, dir } = await setup()
  const db = new DatabaseSync(file())
  try {
    db.exec('CREATE TABLE unknown_credentials(value TEXT)')
    expect(run('backup').error).toBe('INVALID_ARCHIVE')
    db.exec(
      "DROP TABLE unknown_credentials; INSERT INTO auth_log VALUES('test','test','test',zeroblob(3600000))",
    )
    expect(run('backup').error).toBe('CAPACITY')
    expect(
      readdirSync(dir).filter((f) => f.endsWith('.curnul-backup')),
    ).toHaveLength(0)
  } finally {
    db.close()
  }
}, 45000)

it('preserves the controlled project requirement without transferring review limits to the restored group', async () => {
  const { owner, auth, backup, restore, replacement } = await setup()
  const { invite } = await owner.call('invite', { role: 'reviewer' })
  const reviewer = await auth({
    action: 'join',
    invite,
    name: 'Demo delegated reviewer',
  })
  const uid = reviewer.w.actor.id
  await owner.call('createProject', { name: 'Controlled', controlled: true })
  const projectId = owner.w.projects[0].id
  await owner.call('setProjectMember', {
    projectId,
    uid,
    enabled: true,
    revision: 1,
  })
  await owner.call('setAuthority', {
    projectId,
    uid,
    revision: 2,
    role: 'test',
    limit: 1000,
    expires: Date.now() + 86400000,
  })
  expect(owner.w.projects[0].authorities).toHaveLength(1)
  await owner.call('create', { ...sample, projectId })
  await owner.call('setAmount', { ...ref(owner.w), amount: 1000 })
  await owner.call('assignReviewer', { ...ref(owner.w), reviewer: uid })
  backup()
  const code = restore()
  const live = await auth({
    action: 'login',
    code,
    name: 'Demo owner',
    password: replacement,
  })
  expect(live.w.projects[0]).toMatchObject({
    id: projectId,
    controlled: true,
    authorities: [],
    memberIds: [],
  })
  expect(live.w.items[0].assignedReviewer).toBeUndefined()
  expect(live.w.items[0].history.some((e) => e.action === 'setAmount')).toBe(
    true,
  )
  await owner.call('state')
  expect(owner.w.projects[0].authorities).toHaveLength(1)
}, 45000)
