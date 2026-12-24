import { memberGuard } from './memberGuard'
import { expect, it, afterEach, vi } from 'vitest'
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
  scryptSync,
} from 'node:crypto'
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
import { execute, federatedLogin } from '../server/service'
import { resetForRestore } from '../server/restore'
import { issueStatus } from '../server/statusPass'
import { review } from '../server/review'
import { trials } from '../server/trials'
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
  function unseal(bytes: Buffer) {
    const n = Buffer.byteLength('CURNUL-DR-1/')
    const key = scryptSync(phrase, bytes.subarray(n, n + 16), 32, {
      N: 131072,
      r: 8,
      p: 1,
      maxmem: 180 * 1024 * 1024,
    })
    const cipher = createDecipheriv(
      'aes-256-gcm',
      key,
      bytes.subarray(n + 16, n + 28),
    )
    cipher.setAAD(Buffer.from('CURNUL-DR-1/local/' + code))
    cipher.setAuthTag(bytes.subarray(-16))
    return Buffer.concat([
      cipher.update(bytes.subarray(n + 28, -16)),
      cipher.final(),
    ])
  }
  // Build synthetic archives independently of the CLI.
  const seal = (env: string, snapshot: Buffer) => {
    const salt = randomBytes(16)
    const iv = randomBytes(12)
    const key = scryptSync(phrase, salt, 32, {
      N: 131072,
      r: 8,
      p: 1,
      maxmem: 180 * 1024 * 1024,
    })
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    cipher.setAAD(Buffer.from('CURNUL-DR-1/' + env + '/' + code))
    writeFileSync(
      archive,
      Buffer.concat([
        Buffer.from('CURNUL-DR-1/'),
        salt,
        iv,
        cipher.update(snapshot),
        cipher.final(),
        cipher.getAuthTag(),
      ]),
    )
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
    unseal,
    seal,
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
  const statusDb = new DatabaseSync(file())
  try {
    issueStatus(statusDb, owner.w.actor, { ...ref(owner.w), pilotRevision: 0 })
    expect(
      statusDb.prepare('SELECT count(*) AS n FROM status_passes').get()?.n,
    ).toBe(1)
  } finally {
    statusDb.close()
  }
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
  await reviewer.call('state')
  const hold = reviewer.w.slotReplies?.find((r) => r.item === item.id)
  expect(hold?.status).toBe('pending')
  await reviewer.call('replySlot', {
    id: item.id,
    booking: hold!.booking,
    expected: 'pending',
    response: 'accepted',
  })
  expect(reviewer.w.slotReplies?.[0]?.status).toBe('accepted')
  await reviewer.call('replySlot', {
    id: item.id,
    booking: hold!.booking,
    expected: 'accepted',
    response: 'declined',
  })
  const cancelled = {
    id: item.id,
    revision: 2,
    version: 1,
    reviewer: reviewer.w.actor.id,
    start: hold!.start + 3600000,
  }
  await owner.call('reserve', cancelled)
  await owner.call('release', {
    ...cancelled,
    booking: owner.w.slots[0].booking,
  })
  await reviewer.call('state')
  expect(reviewer.w.slotNotices).toEqual([
    { id: expect.any(String), start: cancelled.start },
  ])
  await owner.call('reserve', {
    id: item.id,
    revision: 2,
    version: 1,
    reviewer: reviewer.w.actor.id,
    start: hold!.start + 1800000,
  })
  await reviewer.call('state')
  await reviewer.call('replySlot', {
    id: item.id,
    booking: reviewer.w.slotReplies![0].booking,
    expected: 'pending',
    response: 'accepted',
  })
  expect(owner.w.declinedSlots).toEqual([{ item: item.id, start: hold!.start }])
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
  await reviewer.call('setAvailability', {
    revision: 0,
    starts: [(Math.floor(Date.now() / 1800000) + 3) * 1800000],
  })
  expect(reviewer.w.availability?.[0]?.starts).toHaveLength(1)
  const before = readFileSync(file())
  backup()
  const fresh = restore()
  expect(readFileSync(file()).equals(before)).toBe(true)
  const db = new DatabaseSync(file(fresh), { readOnly: true })
  try {
    for (const table of [
      'status_passes',
      'account_totp',
      'account_recovery',
      'sessions',
      'invites',
      'work_retries',
      'review_slots',
      'review_availability',
      'review_responses',
      'review_declines',
      'review_notices',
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
  const operator = await auth({
    action: 'join',
    invite: (await owner.call('invite', { role: 'reviewer' })).invite,
    name: 'Demo operator',
  })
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
    for (let i = 3; i < 50; i++)
      db.prepare(
        "INSERT INTO accounts(id,name,normalized,role,salt,secret) SELECT ?,?,?,'member',salt,secret FROM accounts WHERE id=?",
      ).run(randomUUID(), 'Sample ' + i, 'sample ' + i, peer.w.actor.id)
  } finally {
    db.close()
  }
  await owner.call('trialState')
  await owner.call('releaseTrials', { trialRevision: owner.w.trial!.revision })
  await operator.call('trialState')
  await operator.call('startTrial', {
    releasedAt: operator.w.trial!.releasedAt,
    trialRevision: operator.w.trial!.revision,
    sequence: operator.w.trial!.sequence,
  })
  await owner.call('state')
  const retiredId = owner.w.members.find(
    (member) => member.name === 'Sample 3',
  )!.id
  await owner.call('remove', memberGuard(owner.w, retiredId))
  const originalToken = operator.w.trial!.task!.token
  expect(originalToken).toBeTruthy()
  backup()
  const code = restore()
  for (const [path, expected] of [
    [file(), 1],
    [file(code), 0],
  ] as const) {
    const snapshot = new DatabaseSync(path, { readOnly: true })
    try {
      expect(
        snapshot
          .prepare('SELECT count(*) AS n FROM retired_accounts WHERE uid=?')
          .get(retiredId)?.n,
      ).toBe(expected)
      expect(
        snapshot
          .prepare('SELECT enabled,secret,salt FROM accounts WHERE id=?')
          .get(retiredId),
      ).toMatchObject({ enabled: 0, secret: '', salt: '' })
    } finally {
      snapshot.close()
    }
  }
  const live = await auth({
    action: 'login',
    name: 'Demo owner',
    password: replacement,
    code,
  })
  await live.call('assessment')
  expect(live.w.assessment!.scores).toEqual(scores)
  await live.call('trialState')
  expect(live.w.trial).toMatchObject({
    completed: 0,
    pending: 0,
    waiting: 0,
    releasedAt: null,
    legacy: false,
    canRelease: true,
  })
  await operator.call('trialState')
  expect(operator.w.trial?.task?.token).toBe(originalToken)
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
  const { owner, auth, backup, restore, replacement, file } = await setup()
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
  const second = await auth({
    action: 'join',
    invite: (await owner.call('invite', { role: 'reviewer' })).invite,
    name: 'Demo second',
  })
  const secondary = second.w.actor.id
  await owner.call('setProjectMember', {
    projectId,
    uid: secondary,
    enabled: true,
    revision: 3,
  })
  await owner.call('setAuthority', {
    projectId,
    uid: secondary,
    revision: 4,
    role: 'test',
    limit: 1000,
    expires: Date.now() + 86400000,
  })
  const start = (Math.floor(Date.now() / 1800000) + 2) * 1800000
  for (const r of [reviewer, second])
    await r.call('setAvailability', {
      revision: 0,
      starts: [start, start + 1800000],
    })
  const rules = {
    before: { op: '≥', value: 1000 },
    after: { op: '>', value: 1000 },
  }
  await owner.call('simulateSop', rules)
  await owner.call('applySop', {
    ...rules,
    scenario: 'before',
    preview: owner.w.sopPlan!.preview,
  })
  const first = owner.w.slots[0]
  expect(first.start).toBe(start)
  await second.call('declinePair', { id: first.item, booking: first.booking })
  await owner.call('simulateSop', rules)
  const declined = [{ item: first.item, start }]
  expect(owner.w.pairDeclines).toEqual(declined)
  await owner.call('applySop', {
    ...rules,
    scenario: 'before',
    preview: owner.w.sopPlan!.preview,
  })
  const slot = owner.w.slots[0]
  expect(slot.start).toBe(start + 1800000)
  expect(slot.secondary).toBe(secondary)
  await second.call('cosign', { id: slot.item, booking: slot.booking })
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
  expect(live.w.slots).toEqual([])
  expect(live.w).not.toHaveProperty('pairDeclines')
  const restored = new DatabaseSync(file(code))
  try {
    expect(
      restored.prepare('SELECT * FROM review_pair_declines').all(),
    ).toEqual([])
    expect(
      restored
        .prepare('SELECT secondary, booking,cosigned FROM review_pairs')
        .all(),
    ).toEqual([{ secondary: '', booking: '', cosigned: 0 }])
  } finally {
    restored.close()
  }
  expect(live.w.items[0].history.some((e) => e.action === 'setAmount')).toBe(
    true,
  )
  await owner.call('state')
  expect(owner.w.pairs?.[0].cosigned).toBe(true)
  expect(owner.w.pairDeclines).toEqual(declined)
  expect(owner.w.projects[0].authorities).toHaveLength(2)
}, 45000)

it('omits bookings, cancellation notices and limits before sealing and clears them on legacy restore', async () => {
  const { owner, auth, file, dir, backup, unseal, seal, restore } =
    await setup()
  const reviewer = await auth({
    action: 'join',
    invite: (await owner.call('invite', { role: 'reviewer' })).invite,
    name: 'Demo reviewer',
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
    role: sample.role,
    limit: 300,
    expires: Date.now() + 86400000,
  })
  await owner.call('create', { ...sample, projectId })
  await owner.call('setAmount', { ...ref(owner.w), amount: 100 })
  await owner.call('assignReviewer', { ...ref(owner.w), reviewer: uid })
  const request = {
    ...ref(owner.w),
    reviewer: uid,
    start: (Math.floor(Date.now() / 1800000) + 2) * 1800000,
  }
  await owner.call('reserve', request)
  await owner.call('release', { ...request, booking: owner.w.slots[0].booking })
  await owner.call('reserve', { ...request, start: request.start + 1800000 })

  function inspect(path: string) {
    const db = new DatabaseSync(path, { readOnly: true })
    try {
      return {
        slots: db.prepare('SELECT count(*) AS n FROM review_slots').get()?.n,
        notices: db.prepare('SELECT count(*) AS n FROM review_notices').get()
          ?.n,
        limits: db
          .prepare('SELECT count(*) AS n FROM project_authorities')
          .get()?.n,
        history: db.prepare('SELECT * FROM work_history ORDER BY seq').all(),
        audit: db.prepare('SELECT * FROM auth_log ORDER BY rowid').all(),
      }
    } finally {
      db.close()
    }
  }
  const original = readFileSync(file())
  const source = inspect(file())
  expect(source).toMatchObject({ slots: 1, notices: 1, limits: 1 })
  expect(source.history.length).toBeGreaterThan(0)
  expect(source.audit.length).toBeGreaterThan(0)

  // A successful restore alone can hide rows left in the sealed database.
  const staged = join(dir, 'staged.sqlite')
  writeFileSync(staged, unseal(backup()), { mode: 0o600, flag: 'wx' })
  expect(readFileSync(file()).equals(original)).toBe(true)
  const empty = { slots: 0, notices: 0, limits: 0 }
  expect(inspect(staged)).toEqual({ ...source, ...empty })
  expect(inspect(file(restore()))).toMatchObject(empty)

  // Older archives may contain all three kinds of operational data.
  seal('local', original)
  expect(inspect(file(restore()))).toMatchObject(empty)
  expect(readFileSync(file()).equals(original)).toBe(true)
}, 45000)

it('strips federated bindings before sealing and independently clears them when restoring an older snapshot', async () => {
  const { dir, code, owner, file, backup, restore, unseal, replacement } =
    await setup()
  const issuer = 'https://issuer.example.invalid',
    clientId = 'synthetic-client',
    sub = 'demo-subject'
  vi.stubEnv(
    'CURNUL_OIDC_CONFIG',
    JSON.stringify({
      workspace: code,
      issuer,
      clientId,
      appOrigin: 'https://demo.example.invalid',
      authorize: issuer + '/authorize',
      token: issuer + '/token',
      jwks: issuer + '/keys',
      clientSecret: randomUUID(),
      flowKey: (randomUUID() + randomUUID()).replaceAll('-', ''),
      staff: [{ sub, name: 'Example staff', role: 'member' }],
    }),
  )
  let sid: string
  try {
    sid = await federatedLogin(issuer, clientId, sub, dir)
  } finally {
    vi.unstubAllEnvs()
  }
  await owner.call('state')
  expect(owner.w.federatedIds).toHaveLength(1)
  const uid = owner.w.federatedIds![0]
  const source = new DatabaseSync(file(), { readOnly: true })
  let binding: string
  try {
    binding = String(
      source
        .prepare('SELECT binding FROM federated_accounts WHERE uid=?')
        .get(uid)!.binding,
    )
  } finally {
    source.close()
  }
  const original = readFileSync(file())
  expect(original.includes(binding)).toBe(true)
  const bytes = backup()
  const staged = unseal(bytes)
  expect(staged.includes('SQLite format 3')).toBe(true)
  expect(staged.includes(binding)).toBe(false)
  const fresh = restore()
  const check = (db: DatabaseSync) => {
    expect(
      db.prepare('SELECT count(*) AS n FROM federated_accounts').get()?.n,
    ).toBe(0)
    expect(
      db.prepare('SELECT enabled FROM accounts WHERE id=?').get(uid)?.enabled,
    ).toBe(0)
    expect(db.prepare('SELECT count(*) AS n FROM sessions').get()?.n).toBe(0)
  }
  const restored = new DatabaseSync(file(fresh), { readOnly: true })
  try {
    check(restored)
  } finally {
    restored.close()
  }
  expect(
    (await execute({ action: 'state' }, fresh + sid.slice(code.length), dir))
      .body,
  ).toEqual({ ok: true, workspace: null })
  // Exercise the restore-side cleanup even when a snapshot predates stripping.
  const copy = join(dir, 'legacy.sqlite')
  writeFileSync(copy, original, { mode: 0o600, flag: 'wx' })
  const legacy = new DatabaseSync(copy)
  try {
    await resetForRestore(legacy, code, 'd'.repeat(20), replacement)
    check(legacy)
  } finally {
    legacy.close()
  }
  expect(readFileSync(file()).equals(original)).toBe(true)
}, 45000)

it('keeps the workspace pilot lock through encrypted backup and recovery', async () => {
  const { owner, auth, backup, restore, replacement } = await setup()
  await owner.call('setPilot', { locked: true, revision: 0 })
  backup()
  const fresh = restore()
  const copy = await auth({
    action: 'login',
    code: fresh,
    name: 'Demo owner',
    password: replacement,
  })
  expect(copy.w.pilot).toEqual({ locked: true, revision: 1 })
  await copy.call('setPilot', { locked: false, revision: 1 })
  expect(copy.w.pilot).toEqual({ locked: false, revision: 2 })
  await owner.call('state')
  expect(owner.w.pilot).toEqual({ locked: true, revision: 1 })
}, 45000)

it.each([false, true])(
  'commits an automatic stop in reserve space and carries it across recovery (legacy %s)',
  async (legacy) => {
    const { owner, auth, file, backup, restore, replacement } = await setup()
    const reviewer = async (name: string) =>
      auth({
        action: 'join',
        name,
        invite: (await owner.call('invite', { role: 'reviewer' })).invite,
      })
    const peer = await reviewer('Demo labeler')
    const operator = await reviewer('Demo primary')
    const other = await reviewer('Demo receiver')
    const db = new DatabaseSync(file())
    try {
      const report = review(db, owner.w.actor, { action: 'assessment' })
      const { caseRevision } = report
      for (const { id } of report.cases)
        for (const actor of [owner.w.actor, peer.w.actor])
          review(db, actor, {
            action: 'labelCase',
            caseRevision,
            id,
            decision: 'changed',
            clause: 1,
          })
      review(db, owner.w.actor, { action: 'lockCases', caseRevision })
    } finally {
      db.close()
    }
    await owner.call('trialState')
    const trialRevision = owner.w.trial!.revision
    await owner.call('releaseTrials', { trialRevision })
    const start = {
      trialRevision,
      releasedAt: owner.w.trial!.releasedAt,
      sequence: 0,
    }
    await operator.call('startTrial', start)
    await other.call('startTrial', start)
    const token = operator.w.trial!.task!.token
    const before = new DatabaseSync(file())
    try {
      before.exec('CREATE TABLE padding(bytes BLOB)')
      const size =
        Number(before.prepare('PRAGMA page_size').get()!.page_size) *
        Number(before.prepare('PRAGMA page_count').get()!.page_count)
      before
        .prepare('INSERT INTO padding VALUES(zeroblob(?))')
        .run(3700 * 1024 - size)
    } finally {
      before.close()
    }
    const decision = { token, trialRevision, clause: 1 }
    await expect(
      operator.call('submitTrial', { ...decision, decision: 'changed' }),
    ).rejects.toThrow('CAPACITY')
    await operator.call('submitTrial', { ...decision, decision: 'same' })
    expect(operator.w.trial?.stopped).toBeDefined()
    expect(operator.w.trial?.stopped?.reason).toBeUndefined()
    expect(operator.w.trial?.scores).toEqual([])
    expect(operator.w.assessment?.cases).toEqual([])
    expect(operator.w.assessment?.scores).toBeUndefined()
    await expect(
      other.call('submitTrial', {
        ...decision,
        token: other.w.trial!.task!.token,
        decision: 'changed',
      }),
    ).rejects.toThrow('INVALID_STATE')
    await owner.call('trialState')
    expect(owner.w.trial).toMatchObject({
      stopped: { reason: 'unsafe' },
      completed: 1,
      pending: 0,
      canRelease: false,
    })
    expect(owner.w.audit.filter((e) => e.action === 'stopTrials')).toHaveLength(
      1,
    )
    const original = owner.w.trial!.stopped
    const cleanup = new DatabaseSync(file())
    try {
      if (legacy)
        cleanup.exec(
          "DROP TABLE trial_stops; DELETE FROM auth_log WHERE action='stopTrials'",
        )
      cleanup.exec('DROP TABLE padding; VACUUM')
    } finally {
      cleanup.close()
    }
    backup()
    const restored = await auth({
      action: 'login',
      code: restore(),
      name: 'Demo owner',
      password: replacement,
    })
    await restored.call('trialState')
    expect(restored.w.trial).toMatchObject({
      stopped: legacy ? { reason: 'unsafe' } : original,
      completed: 1,
      canStop: false,
      canRelease: false,
      scores: [],
    })
    expect(restored.w.trial?.task).toBeUndefined()
    await expect(
      restored.call('releaseTrials', { trialRevision }),
    ).rejects.toThrow('INVALID_STATE')
  },
  45000,
)

it('retains private numeric scenarios across an isolated restore without exposing them to a new member', async () => {
  const { owner, auth, backup, restore, replacement } = await setup()
  const side = {
    license: 0,
    setup: 10,
    operations: 0,
    api: null,
    reviewHours: 20,
    correctionHours: 3,
    maintenanceHours: 1,
    remaining: 0,
  }
  const scenario = { cases: 600, hourly: 150000, curnul: side, combined: side }
  await owner.call('saveCosts', { revision: 0, scenario })
  const history = owner.w.costHistory
  expect(history).toHaveLength(1)
  backup()
  const live = await auth({
    action: 'login',
    name: 'Demo owner',
    password: replacement,
    code: restore(),
  })
  expect(live.w.costHistory).toBeUndefined()
  await live.call('costs')
  expect(live.w.costHistory).toEqual(history)
  const invite = (await live.call('invite', { role: 'member' })).invite
  const member = await auth({ action: 'join', name: 'Demo writer', invite })
  await expect(member.call('costs')).rejects.toThrow('FORBIDDEN')
}, 45000)

it.each([
  ['changed', 'same', true],
  ['uncertain', 'changed', true],
  ['changed', 'changed', false],
] as const)(
  'checks a legacy provider answer on restore (gold %s, answer %s)',
  async (decision, answer, unsafe) => {
    const { owner, code, file, replacement } = await setup()
    const destination = 'd'.repeat(20)
    writeFileSync(file(destination), readFileSync(file()), { flag: 'wx' })
    const db = new DatabaseSync(file(destination))
    // Build an ordered history even if the host clock steps backwards.
    let now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => ++now)
    try {
      const admin = owner.w.actor
      const people = ['labeler', 'first', 'second', 'third'].map((id) => {
        db.prepare(
          "INSERT INTO accounts(id,name,role,salt,secret) VALUES(?,?,'reviewer','','')",
        ).run(id, id)
        return { id, name: id, role: 'reviewer' as const }
      })
      const { cases, caseRevision } = review(db, admin, {
        action: 'assessment',
      })
      for (const { id } of cases)
        for (const actor of [admin, people[0]])
          review(db, actor, {
            action: 'labelCase',
            caseRevision,
            id,
            decision,
            clause: 1,
          })
      review(db, admin, { action: 'lockCases', caseRevision })
      const state = () => trials(db, admin, { action: 'trialState' })
      const trialRevision = state().revision
      const { releasedAt } = trials(db, admin, {
        action: 'releaseTrials',
        trialRevision,
      })
      for (const actor of people.slice(1))
        for (let sequence = 0; sequence < cases.length; sequence++) {
          const { task } = trials(db, actor, {
            action: 'startTrial',
            trialRevision,
            releasedAt,
            sequence,
          })
          trials(db, actor, {
            action: 'submitTrial',
            trialRevision,
            token: task!.token,
            decision,
            clause: 1,
          })
        }
      expect(state().completed).toBe(90)
      // No intervening state read may create a stop marker before recovery.
      db.exec(
        'CREATE TABLE vnpt_evaluation(revision TEXT,case_id TEXT,started INTEGER,decision TEXT,clause INTEGER,config TEXT) STRICT',
      )
      const put = db.prepare(
        "INSERT INTO vnpt_evaluation VALUES (?,?,10,?,?,'legacy')",
      )
      put.run(trialRevision, cases[0].id, answer, 1)
      put.run(trialRevision, cases[1].id, 'failed', null)
      put.run(trialRevision, cases[2].id, 'pending', null)
      put.run('another-cohort', cases[0].id, 'same', 1)

      await resetForRestore(db, code, destination, replacement)
      expect(db.prepare('SELECT 1 FROM vnpt_evaluation').get()).toBeUndefined()
      expect(db.prepare('SELECT 1 FROM trial_claims').get()).toBeUndefined()
      const restored = state()
      expect(restored.completed).toBe(unsafe ? 90 : 0)
      expect(restored.canRelease).toBe(!unsafe)
      expect(restored.stopped?.reason).toBe(unsafe ? 'unsafe' : undefined)
      expect(restored.automation).toBeUndefined()
      expect(restored.scores).toEqual([])
      expect(
        db.prepare("SELECT 1 FROM auth_log WHERE action='stopTrials'").all(),
      ).toHaveLength(unsafe ? 1 : 0)
    } finally {
      clock.mockRestore()
      db.close()
    }
  },
  15000,
)

it('drops provider timing and reconciled charges with the original evaluation cohort', async () => {
  const { file, backup, restore } = await setup()
  const db = new DatabaseSync(file())
  try {
    db.exec(`
      CREATE TABLE vnpt_evaluation(revision TEXT,case_id TEXT,started INTEGER,decision TEXT,clause INTEGER,config TEXT) STRICT;
      CREATE TABLE vnpt_invoices(trial TEXT,revision INTEGER,total_vnd INTEGER,billed INTEGER,at INTEGER) STRICT;
      CREATE TABLE vnpt_timing(revision TEXT,case_id TEXT,elapsed_ms INTEGER) STRICT;
      INSERT INTO vnpt_evaluation VALUES ('test','one',10,'changed',1,'fixture');
      INSERT INTO vnpt_invoices VALUES ('test',1,12000,24,10);
      INSERT INTO vnpt_timing VALUES ('test','one',25);
    `)
  } finally {
    db.close()
  }
  backup()
  const fresh = restore()
  for (const [path, count] of [
    [file(), 1],
    [file(fresh), 0],
  ] as const) {
    const check = new DatabaseSync(path, { readOnly: true })
    try {
      for (const table of ['vnpt_invoices', 'vnpt_timing', 'vnpt_evaluation'])
        expect(check.prepare('SELECT count(*) n FROM ' + table).get()?.n).toBe(
          count,
        )
    } finally {
      check.close()
    }
  }
}, 45000)

it('verifies an archive offline without touching a source, publishing a workspace or requiring a new password', async () => {
  const { owner, archive, code, dir, file, phrase, backup, seal } =
    await setup()
  await owner.call('create', sample)
  const bytes = backup()
  const original = readFileSync(file())
  const entries = readdirSync(dir).sort()
  const verify = (env: string, source = code, pass = phrase) => {
    const result = spawnSync(
      process.execPath,
      ['scripts/workspace-dr.mjs', 'verify', env, source, archive],
      {
        encoding: 'utf8',
        timeout: 25000,
        // Deliberately omit operator credentials, source storage and a new password.
        env: {
          SystemRoot: process.env.SystemRoot,
          NODE_NO_WARNINGS: '1',
          TEMP: dir,
          TMP: dir,
          TMPDIR: dir,
          CURNUL_DR_DIR: join(dir, 'absent'),
          CURNUL_BACKUP_PASSPHRASE: pass,
        },
      },
    )
    expect(result.error).toBeUndefined()
    expect(readdirSync(dir).sort()).toEqual(entries)
    expect(readFileSync(file()).equals(original)).toBe(true)
    const output = result.stdout + result.stderr
    for (const secret of [
      code,
      source,
      pass,
      phrase,
      owner.cookie,
      owner.w.actor.name,
    ])
      expect(output).not.toContain(secret)
    return {
      status: result.status,
      out: result.stdout.trim(),
      error: result.stderr.trim(),
    }
  }
  const verified = (env: string) => {
    const before = readFileSync(archive)
    const result = verify(env)
    expect(result).toMatchObject({ status: 0, error: '' })
    // The isolated reset appends one restore event to the original create event.
    expect(JSON.parse(result.out)).toEqual({
      verified: true,
      items: 1,
      events: 2,
      accounts: 1,
    })
    expect(readFileSync(archive).equals(before)).toBe(true)
  }
  const rejected = { status: 1, out: '', error: 'INVALID_ARCHIVE' }
  verified('local')
  expect(verify('local', code, randomUUID())).toEqual(rejected)
  const other = (code[0] === '0' ? '1' : '0') + code.slice(1)
  expect(verify('local', other)).toEqual(rejected)
  for (const env of ['dev', 'prod']) expect(verify(env)).toEqual(rejected)
  expect(readFileSync(archive).equals(bytes)).toBe(true)
  const truncated = bytes.subarray(0, bytes.length - 1)
  writeFileSync(archive, truncated)
  expect(verify('local')).toEqual(rejected)
  expect(readFileSync(archive).equals(truncated)).toBe(true)

  for (const env of ['dev', 'prod']) {
    seal(env, original)
    verified(env)
  }
  // A valid envelope and readable counts alone cannot establish readiness.
  const stage = join(dir, 'incomplete.sqlite')
  writeFileSync(stage, original)
  const incomplete = new DatabaseSync(stage)
  try {
    incomplete.exec('DROP TABLE work_retries')
  } finally {
    incomplete.close()
  }
  seal('local', readFileSync(stage))
  rmSync(stage)
  expect(verify('local')).toEqual(rejected)
}, 45000)

it('preserves guarded publication on recovery but retires the pending request and source reviewers', async () => {
  const { owner, auth, backup, restore, replacement } = await setup()
  const reviewer = await auth({
    action: 'join',
    name: 'Original reviewer',
    invite: (await owner.call('invite', { role: 'reviewer' })).invite,
  })
  await owner.call('setPilot', { locked: true, revision: 0 })
  await owner.call('pilotDecision', { decision: 'request', revision: 1 })
  const pending = owner.w.pilotReview
  expect(pending).toEqual({ eligible: 1, pendingUntil: expect.any(Number) })
  backup()
  const copy = await auth({
    action: 'login',
    code: restore(),
    name: 'Demo owner',
    password: replacement,
  })
  expect(copy.w.pilot).toEqual({ locked: true, revision: 3 })
  expect(copy.w.pilotReview).toEqual({ eligible: 0, pendingUntil: null })
  await expect(
    copy.call('setPilot', { locked: false, revision: 3 }),
  ).rejects.toThrow('FORBIDDEN')
  const successor = await auth({
    action: 'join',
    name: 'Recovery reviewer',
    invite: (await copy.call('invite', { role: 'reviewer' })).invite,
  })
  expect(successor.w.pilotReview).toBeUndefined()
  await copy.call('pilotDecision', { decision: 'replace', revision: 3 })
  await expect(
    successor.call('pilotDecision', { decision: 'approve', revision: 4 }),
  ).rejects.toThrow('INVALID_STATE')
  await copy.call('pilotDecision', { decision: 'request', revision: 4 })
  await successor.call('pilotDecision', { decision: 'approve', revision: 5 })
  expect(successor.w.pilot).toEqual({ locked: false, revision: 6 })
  await reviewer.call('state')
  expect(reviewer.w.pilot).toEqual({ locked: true, revision: 2 })
  expect(reviewer.w.pilotReview).toEqual(pending)
}, 45000)

it('retains organization-only approval across recovery without carrying over identities or a pending request', async () => {
  const { owner, dir, code, auth, backup, restore, replacement, file } =
    await setup()
  const issuer = 'https://issuer.example.invalid'
  const clientId = 'synthetic-client'
  const configure = (workspace: string, sub: string, name: string) => {
    vi.stubEnv(
      'CURNUL_OIDC_CONFIG',
      JSON.stringify({
        workspace,
        issuer,
        clientId,
        appOrigin: 'https://demo.example.invalid',
        authorize: issuer + '/authorize',
        token: issuer + '/token',
        jwks: issuer + '/keys',
        clientSecret: randomUUID(),
        flowKey: (randomUUID() + randomUUID()).replaceAll('-', ''),
        pilotReview: 'organization',
        staff: [{ sub, name, role: 'member', pilotApprover: true }],
      }),
    )
  }
  const promote = async (admin: typeof owner, sub: string) => {
    await federatedLogin(issuer, clientId, sub, dir)
    await admin.call('state')
    expect(admin.w.federatedIds).toHaveLength(1)
    await admin.call('setRole', {
      ...memberGuard(admin.w, admin.w.federatedIds![0]),
      role: 'reviewer',
    })
    return federatedLogin(issuer, clientId, sub, dir)
  }
  try {
    configure(code, 'before-recovery', 'Original organization reviewer')
    await promote(owner, 'before-recovery')
    await owner.call('setPilot', {
      revision: 0,
      locked: true,
      requireReview: false,
    })
    await owner.call('pilotDecision', { revision: 1, decision: 'request' })
    expect(owner.w.pilotReview).toEqual({
      organization: true,
      eligible: 1,
      pendingUntil: expect.any(Number),
    })
    backup()
    vi.stubEnv('CURNUL_OIDC_CONFIG', undefined)
    const fresh = restore()
    const copy = await auth({
      action: 'login',
      name: 'Demo owner',
      code: fresh,
      password: replacement,
    })
    expect(copy.w.pilot).toEqual({ locked: true, revision: 3 })
    expect(copy.w.pilotOrganization).toBe(true)
    expect(copy.w.memberAccess).toEqual({})
    const restored = new DatabaseSync(file(fresh), { readOnly: true })
    try {
      expect(restored.prepare('SELECT * FROM workspace_access').all()).toEqual(
        [],
      )
    } finally {
      restored.close()
    }
    expect(copy.w.pilotReview).toEqual({
      eligible: 0,
      pendingUntil: null,
      organization: true,
    })
    expect(copy.w.federatedIds).toEqual([])
    await auth({
      action: 'join',
      name: 'Local reviewer',
      invite: (await copy.call('invite', { role: 'reviewer' })).invite,
    })
    await expect(
      copy.call('setPilot', { revision: 3, locked: false }),
    ).rejects.toThrow('FORBIDDEN')
    await expect(
      copy.call('pilotDecision', { revision: 3, decision: 'replace' }),
    ).rejects.toThrow('INVALID_STATE')
    configure(fresh, 'after-recovery', 'Replacement organization reviewer')
    const sid = await promote(copy, 'after-recovery')
    await copy.call('pilotDecision', { revision: 3, decision: 'replace' })
    expect(copy.w.pilotReview).toEqual({
      eligible: 1,
      pendingUntil: null,
      organization: true,
    })
    await copy.call('pilotDecision', { revision: 4, decision: 'request' })
    const { body } = await execute({ action: 'state' }, sid, dir)
    if (!body.ok || !body.workspace) throw Error('Missing replacement reviewer')
    const { actor, sessionTag } = body.workspace
    await execute(
      {
        action: 'pilotDecision',
        actorId: actor.id,
        sessionTag,
        revision: 5,
        decision: 'approve',
      },
      sid,
      dir,
    )
    await copy.call('state')
    expect(copy.w.pilot).toEqual({ locked: false, revision: 6 })
    await owner.call('state')
    expect(owner.w.pilot).toEqual({ locked: true, revision: 2 })
  } finally {
    vi.unstubAllEnvs()
  }
}, 45000)

it('retains dependency references and history on an isolated restored workspace', async () => {
  const { owner, auth, backup, restore, file, replacement } = await setup()
  await owner.call('create', { ...sample, source: 'Primary' })
  const item = ref(owner.w)
  await owner.call('create', { ...sample, source: 'Prerequisite' })
  const requires = owner.w.items.find(
    (row) => row.source === 'Prerequisite',
  )!.id
  await owner.call('setDependency', { ...item, requires, enabled: true })
  backup()
  const fresh = restore()
  const copy = await auth({
    action: 'login',
    code: fresh,
    name: 'Demo owner',
    password: replacement,
  })
  expect(copy.w.items.every((row) => row.state === 'expired')).toBe(true)
  const history = copy.w.items.find((row) => row.id === item.id)!.history
  expect(history.map((event) => event.action)).toEqual([
    'create',
    'setDependency',
    'restore',
  ])
  const db = new DatabaseSync(file(fresh), { readOnly: true })
  try {
    expect(
      db.prepare('SELECT item,requires FROM work_dependencies').all(),
    ).toEqual([{ item: item.id, requires }])
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  } finally {
    db.close()
  }
  await owner.call('state')
  expect(owner.w.dependencies).toContainEqual(
    expect.objectContaining({
      id: item.id,
      requires: [requires],
      blocked: true,
    }),
  )
}, 45000)

it('rejects a backup with a dangling dependency and keeps verification blocked until removal', async () => {
  const { owner, auth, file, run } = await setup()
  const { invite } = await owner.call('invite', { role: 'member' })
  const author = await auth({ action: 'join', invite, name: 'Demo author' })
  await author.call('create', { ...sample, source: 'Primary' })
  const item = ref(author.w)
  await owner.call('create', { ...sample, source: 'Prerequisite' })
  const requires = owner.w.items.find(
    (row) => row.source === 'Prerequisite',
  )!.id
  await owner.call('setDependency', { ...item, requires, enabled: true })
  const missing = randomUUID()
  const db = new DatabaseSync(file())
  try {
    db.prepare('UPDATE work_dependencies SET requires=? WHERE item=?').run(
      missing,
      item.id,
    )
  } finally {
    db.close()
  }
  expect(run('backup').error).toBe('INVALID_ARCHIVE')
  await owner.call('state')
  expect(owner.w.dependencies).toContainEqual({
    id: item.id,
    blocked: true,
    missing: 1,
  })
  await author.call('state')
  expect(author.w.dependencies).toContainEqual({ id: item.id, blocked: true })
  expect(JSON.stringify(author.w)).not.toContain(missing)
  await expect(owner.call('verify', { ...item, revision: 2 })).rejects.toThrow(
    'DEPENDENCY_BLOCKED',
  )
  await owner.call('setDependency', {
    ...item,
    revision: 2,
    requires: null,
    enabled: false,
  })
  await owner.call('verify', { ...item, revision: 3 })
  expect(run('backup').status).toBe(0)
}, 45000)

it('compares two sealed generations before restore without publishing, including removal after capture', async () => {
  const { owner, auth, code, dir, archive, file, password, phrase, backup } =
    await setup()
  const writer = await auth({
    action: 'join',
    invite: (await owner.call('invite', { role: 'member' })).invite,
    name: 'Demo previous writer',
  })
  await writer.call('create', sample)
  await owner.call('state')
  const earlier = join(dir, 'first.curnul-backup')
  writeFileSync(earlier, backup())
  rmSync(archive)
  await owner.call('remove', memberGuard(owner.w, writer.w.actor.id))
  await owner.call('sync', { source: 'ticket' })
  await owner.call('setPilot', { locked: true, revision: 0 })
  const newer = backup()
  const original = readFileSync(file())
  const first = readFileSync(earlier)
  const compare = (left: string, right: string, mode = 'local') => {
    const entries = readdirSync(dir).sort()
    const result = spawnSync(
      process.execPath,
      ['scripts/workspace-dr.mjs', 'compare', mode, code, left, right],
      {
        timeout: 30000,
        encoding: 'utf8',
        env: {
          ...process.env,
          CURNUL_BACKUP_PASSPHRASE: phrase,
          CURNUL_DR_DIR: join(dir, 'absent'),
          NODE_NO_WARNINGS: '1',
          BLOB_READ_WRITE_TOKEN: '',
          CURNUL_NEW_OWNER_PASSWORD: '',
        },
      },
    )
    expect(result.error).toBeUndefined()
    expect(readdirSync(dir).sort()).toEqual(entries)
    expect(readFileSync(file()).equals(original)).toBe(true)
    for (const secret of [
      code,
      dir,
      password,
      phrase,
      writer.cookie,
      owner.cookie,
      writer.w.actor.name,
      writer.w.actor.id,
      writer.w.items[0].id,
      sample.evidence,
      sample.title,
    ])
      expect(result.stdout + result.stderr).not.toContain(secret)
    return {
      status: result.status,
      out: result.stdout.trim(),
      error: result.stderr.trim(),
    }
  }
  const forward = compare(earlier, archive)
  expect(forward).toMatchObject({ status: 0, error: '' })
  const report = JSON.parse(forward.out)
  expect(report).toMatchObject({
    verified: true,
    checkpointOrder: 'unknown',
    policyChanged: true,
    membership: { added: 0, missing: 0, roleChanged: 0 },
    items: { added: 0, missing: 0, diverged: 0 },
    events: { before: 1, after: owner.w.items[0].history.length },
    sources: { added: 3, missing: 0 },
    audit: {
      firstTail: { entries: 0, removals: 0 },
      secondTail: { removals: 1 },
    },
  })
  const reverse = JSON.parse(compare(archive, earlier).out)
  expect(reverse.sources.missing).toBe(3)
  expect(reverse.audit.firstTail.removals).toBe(1)
  expect(reverse.events.after).toBe(1)
  expect(readFileSync(earlier).equals(first)).toBe(true)
  expect(readFileSync(archive).equals(newer)).toBe(true)
  const rejected = { status: 1, out: '', error: 'INVALID_ARCHIVE' }
  expect(compare(earlier, archive, 'prod')).toEqual(rejected)
  writeFileSync(archive, newer.subarray(0, -1))
  expect(compare(earlier, archive)).toEqual(rejected)
  expect(compare(archive, earlier)).toEqual(rejected)
}, 60000)

it.each([false, true])(
  'restores flagged evidence without transferring privacy decisions to the new owner (deadline column %s)',
  async (withDeadline) => {
    const { owner, file, backup, restore } = await setup()
    await owner.call('create', sample)
    const { id } = owner.w.items[0]
    const db = new DatabaseSync(file())
    try {
      db.prepare(
        "UPDATE work_history SET revision=json_set(revision,'$.note','sample@example.invalid') WHERE item=?",
      ).run(id)
    } finally {
      db.close()
    }
    await owner.call('privacyCases')
    await owner.call('triagePrivacy', {
      id,
      token: owner.w.privacyCases![0].token,
      version: 1,
      currentVersion: 1,
      revision: 0,
      status: 'falseAlarm',
    })
    expect(owner.w.privacyCases?.[0].status).toBe('falseAlarm')
    if (withDeadline) {
      const migrated = new DatabaseSync(file())
      try {
        if (
          !migrated
            .prepare(
              "SELECT 1 FROM pragma_table_info('privacy_cases') WHERE name='due_at'",
            )
            .get()
        )
          migrated.exec('ALTER TABLE privacy_cases ADD COLUMN due_at INTEGER')
        migrated
          .prepare("UPDATE privacy_cases SET status='assigned',due_at=?")
          .run(Date.now() + 86400000)
      } finally {
        migrated.close()
      }
    }
    backup()
    const copy = new DatabaseSync(file(restore()), { readOnly: true })
    try {
      expect(
        copy.prepare('SELECT count(*) AS n FROM privacy_cases').get()?.n,
      ).toBe(0)
      expect(
        copy
          .prepare(
            "SELECT json_extract(revision,'$.note') AS note FROM work_history WHERE item=? ORDER BY seq LIMIT 1",
          )
          .get(id)?.note,
      ).toBe('sample@example.invalid')
    } finally {
      copy.close()
    }
  },
  30000,
)
