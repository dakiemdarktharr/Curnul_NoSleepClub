import { memberGuard } from '../tests/memberGuard'
import {
  expect,
  test,
  type APIRequestContext,
  type APIResponse,
} from '@playwright/test'
import { randomUUID } from 'node:crypto'
import type { ResponseData, WorkspaceData } from '../shared/session'

// Synthetic HTTP contracts against the preview process started by Playwright.
// Reject other base URLs before sending anything, including redirects.
const origin = 'http://127.0.0.1:43173'
const endpoint = origin + '/api/workspace'
const headers = { Origin: origin, 'Content-Type': 'application/json' }
const fields = {
  title: 'Mock review',
  role: 'write',
  source: 'SYNTHETIC-SOURCE-04',
  evidence: 'QA-PRIVATE-04',
}

test.use({ trace: 'off' })
test.beforeEach(({ baseURL }) => {
  expect(baseURL).toBe(origin)
  expect(process.env.VERCEL).toBeFalsy()
})

async function check(response: APIResponse, status: number, error?: string) {
  expect(response.status()).toBe(status)
  expect(response.headers()['cache-control']).toContain('no-store')
  const result: ResponseData = await response.json()
  if (error) expect(result).toEqual({ ok: false, error })
  else expect(result.ok).toBe(true)
  return result
}

function post(
  client: APIRequestContext,
  data: object | string,
  extra: Record<string, string> = {},
) {
  return client.post(endpoint, {
    data,
    headers: { ...headers, ...extra },
    maxRedirects: 0,
  })
}

async function success(client: APIRequestContext, data: object) {
  const result = await check(await post(client, data), 200)
  if (!result.ok || !result.workspace)
    throw new Error('Expected a signed-in workspace')
  return { ...result, workspace: result.workspace }
}

async function refused(
  client: APIRequestContext,
  data: object,
  status: number,
  error: string,
) {
  await check(await post(client, data), status, error)
}

function session(workspace: WorkspaceData) {
  return { actorId: workspace.actor.id, sessionTag: workspace.sessionTag }
}

function decision(workspace: WorkspaceData) {
  const [item] = workspace.items
  return { id: item.id, version: item.version, revision: item.history.length }
}

test('HTTP contract: method, origin, JSON and anonymous state', async ({
  request,
}) => {
  const read = await request.get(endpoint, { maxRedirects: 0 })
  await check(read, 405, 'METHOD')
  expect(read.headers().allow).toBe('POST')
  const state = { action: 'state' }
  await check(
    await post(request, state, { Origin: 'http://localhost:43173' }),
    403,
    'FORBIDDEN',
  )
  await check(
    await post(request, '{}', { 'Content-Type': 'text/plain' }),
    403,
    'FORBIDDEN',
  )
  await check(await post(request, '{'), 400, 'INVALID_INPUT')
  expect(await check(await post(request, state), 200)).toEqual({
    ok: true,
    workspace: null,
  })
  await refused(request, { action: 'create', ...fields }, 401, 'UNAUTHORIZED')
})

test('Session policy: logout, stale tabs, independent approval and disabled VNPT', async ({
  request,
}) => {
  const account = { name: 'Synthetic owner', password: randomUUID() }
  const registration = await post(request, {
    action: 'register',
    organization: 'Synthetic policy group',
    ...account,
  })
  const cookie = registration.headers()['set-cookie'] ?? ''
  expect(
    cookie.includes('HttpOnly') && cookie.includes('SameSite=Strict'),
  ).toBe(true)
  const first = await check(registration, 200)
  if (!first.ok || !first.workspace)
    throw new Error('Expected workspace after registration')
  const old = session(first.workspace)
  expect(first.workspace.vnptReady).toBe(false)
  await refused(request, { ...old, action: 'analyze' }, 503, 'NOT_CONFIGURED')
  await refused(
    request,
    { ...old, action: 'invite', role: 'owner' },
    400,
    'INVALID_INPUT',
  )
  await refused(
    request,
    { ...old, action: 'remove', id: old.actorId },
    403,
    'FORBIDDEN',
  )
  const draft = { action: 'create', ...old, ...fields, requestId: randomUUID() }
  const { workspace } = await success(request, draft)
  const replay = await success(request, draft)
  expect(replay.workspace.items).toHaveLength(1)
  expect(replay.workspace.items[0].history).toHaveLength(1)
  await refused(
    request,
    { ...draft, title: 'Different request' },
    409,
    'CONFLICT',
  )
  await refused(
    request,
    { ...old, action: 'verify', ...decision(workspace) },
    403,
    'SELF_REVIEW',
  )
  expect(
    await check(await post(request, { ...old, action: 'logout' }), 200),
  ).toEqual({ ok: true, workspace: null })
  await refused(request, draft, 401, 'UNAUTHORIZED')
  const fresh = await success(request, {
    action: 'login',
    code: workspace.code,
    ...account,
  })
  expect(fresh.workspace.actor.id).toBe(old.actorId)
  expect(fresh.workspace.sessionTag).not.toBe(old.sessionTag)
  await refused(request, { ...old, action: 'logout' }, 401, 'UNAUTHORIZED')
  await refused(
    request,
    { ...old, action: 'invite', role: 'member' },
    401,
    'UNAUTHORIZED',
  )
  await success(request, { action: 'state' })
})

test('Evidence stays in one workspace. Export, sharing and role revocation are independent', async ({
  playwright,
  request,
}) => {
  test.setTimeout(60_000)
  const member = await playwright.request.newContext()
  const viewer = await playwright.request.newContext()
  const other = await playwright.request.newContext()
  const reviewer = await playwright.request.newContext()
  try {
    const register = {
      action: 'register',
      name: 'Synthetic owner',
      password: randomUUID(),
      organization: 'Synthetic audit team',
    }
    const owner = session((await success(request, register)).workspace)
    const second = session(
      (await success(other, { ...register, password: randomUUID() })).workspace,
    )
    const join = async (
      client: APIRequestContext,
      role: 'member' | 'viewer' | 'reviewer',
    ) => {
      const { invite } = await success(request, {
        ...owner,
        action: 'invite',
        role,
      })
      const joined = await success(client, {
        action: 'join',
        invite,
        name: 'Synthetic ' + role,
        password: randomUUID(),
      })
      expect(joined.workspace.actor.role).toBe(role)
      return session(joined.workspace)
    }
    const author = await join(member, 'member')
    const reader = await join(viewer, 'viewer')
    await refused(
      member,
      { ...author, action: 'sync', source: 'ticket' },
      403,
      'FORBIDDEN',
    )
    const sync = { ...owner, action: 'sync', source: 'ticket' }
    const first = (await success(request, sync)).workspace.inbox!
    expect(first.pending.length).toBeGreaterThan(0)
    expect(
      (await success(request, { ...sync, reverse: true })).workspace.inbox,
    ).toEqual(first)
    const both = (await success(request, { ...sync, source: 'sop' })).workspace
      .inbox!
    const pair = {
      ticket: both.pending.find((x) => x.source === 'ticket')!.id,
      sop: both.pending.find((x) => x.source === 'sop')!.id,
    }
    for (const attempt of [1, 2]) {
      const linked = (
        await success(request, {
          ...owner,
          action: 'link',
          ...pair,
          revision: both.revision,
        })
      ).workspace.inbox!
      expect(linked.links).toMatchObject([pair])
      expect(linked.pending.length).toBe(both.pending.length - 2)
    }
    const snapshot = (await success(request, { action: 'state' })).workspace
      .inbox!
    const undo = {
      action: 'unlink',
      ...snapshot.links[0],
      revision: snapshot.revision,
      reason: 'wrong_pair',
    }
    await refused(member, { ...author, ...undo }, 403, 'FORBIDDEN')
    const corrected = (await success(request, { ...owner, ...undo })).workspace
      .inbox!
    expect(corrected.pending).toHaveLength(both.pending.length)
    expect(corrected.history[0]).toMatchObject({
      ...pair,
      reason: 'wrong_pair',
    })
    await refused(
      request,
      { ...owner, action: 'link', ...pair, revision: both.revision },
      409,
      'CONFLICT',
    )
    await success(request, {
      ...owner,
      action: 'link',
      ...pair,
      revision: corrected.revision,
    })
    await refused(request, { ...owner, ...undo }, 409, 'CONFLICT')
    const updated = (
      await success(request, {
        ...owner,
        action: 'sync',
        source: 'sop',
        edition: 2,
      })
    ).workspace.inbox!
    expect(updated.links).toHaveLength(0)
    expect(updated.history[0].reason).toBe('source_changed')
    expect(updated.changes[0]).toMatchObject({ id: pair.sop, version: 2 })
    const row = { id: 'DEMO-T-009', title: 'Demo Mẫu', version: 1 }
    const payload = {
      action: 'import',
      batch: { source: 'ticket', rows: [row] },
    }
    await refused(member, { ...author, ...payload }, 403, 'FORBIDDEN')
    await refused(
      request,
      { ...owner, ...payload, batch: { ...payload.batch, action: 'create' } },
      400,
      'INVALID_INPUT',
    )
    const imported = await success(request, { ...owner, ...payload })
    expect(imported.stats?.added).toBe(1)
    expect(
      (await success(request, { ...owner, ...payload })).stats?.unchanged,
    ).toBe(1)
    await refused(
      request,
      {
        ...owner,
        action: 'import',
        batch: {
          source: 'ticket',
          rows: [
            { ...row, id: 'DEMO-T-008' },
            { ...row, title: 'Demo Revised' },
          ],
        },
      },
      409,
      'CONFLICT',
    )
    const saved = (await success(request, { action: 'state' })).workspace
    expect(
      saved.inbox?.pending.filter((x) => x.id.startsWith('DEMO-')),
    ).toEqual([{ source: 'ticket', ...row }])
    expect(JSON.stringify(saved.audit)).not.toContain(row.title)
    expect(
      (await success(member, { action: 'state' })).workspace.inbox,
    ).toBeNull()
    expect(
      (await success(other, { action: 'state' })).workspace.inbox?.pending,
    ).toEqual([])
    await refused(
      member,
      { ...author, action: 'invite', role: 'viewer' },
      403,
      'FORBIDDEN',
    )
    await refused(
      viewer,
      { ...reader, action: 'create', ...fields },
      403,
      'FORBIDDEN',
    )
    // A nomination is private until acceptance and is never a publication grant.
    const fresh = (await success(request, { action: 'state' })).workspace.inbox!
    const linkedAgain = (
      await success(request, {
        ...owner,
        action: 'link',
        ...pair,
        revision: fresh.revision,
      })
    ).workspace.inbox!.links[0]
    const proposal = {
      action: 'nominate',
      linkId: linkedAgain.linkId,
      uid: author.actorId,
      role: 'test',
      title: 'Demo tested settlement flow',
    }
    await refused(member, { ...author, ...proposal }, 403, 'FORBIDDEN')
    const offered = (await success(request, { ...owner, ...proposal }))
      .workspace.nominations[0]
    expect(
      (await success(viewer, { action: 'state' })).workspace.nominations,
    ).toEqual([])
    const employee = (await success(member, { action: 'state' })).workspace
    expect(employee.nominations[0]).not.toHaveProperty('linkId')
    expect(employee.items).toHaveLength(0)
    const acceptance = { ...author, action: 'acceptNomination', id: offered.id }
    let current = (await success(member, acceptance)).workspace
    await refused(member, acceptance, 409, 'INVALID_STATE')
    const correction = await success(request, {
      ...owner,
      action: 'changes',
      ...decision(current),
      note: 'Clarify scope',
    })
    expect(correction.workspace.nominations[0].state).toBe('cancelled')
    const newOffer = (
      await success(request, {
        ...owner,
        ...proposal,
        title: 'Demo revised summary',
      })
    ).workspace.nominations[0]
    expect(newOffer.id).not.toBe(offered.id)
    expect(
      (await success(member, { action: 'state' })).workspace.items,
    ).toHaveLength(1)
    current = (await success(member, { ...acceptance, id: newOffer.id }))
      .workspace
    expect(current.items[0]).toMatchObject({
      linked: true,
      confirmed: false,
      granted: false,
      shared: false,
    })
    await refused(
      member,
      {
        ...author,
        action: 'revise',
        ...decision(current),
        ...fields,
        source: current.items[0].source,
        role: current.items[0].role,
      },
      409,
      'INVALID_STATE',
    )
    current = (
      await success(request, {
        ...owner,
        action: 'verify',
        ...decision(current),
      })
    ).workspace
    current = (
      await success(request, {
        ...owner,
        action: 'grant',
        ...decision(current),
      })
    ).workspace
    current = (
      await success(member, {
        ...author,
        action: 'confirm',
        ...decision(current),
      })
    ).workspace
    current = (
      await success(member, {
        ...author,
        action: 'share',
        ...decision(current),
      })
    ).workspace
    const profile = (await success(member, { ...author, action: 'profile' }))
      .workspace
    expect(profile.activity?.some((event) => event.verified)).toBe(true)
    await refused(viewer, { ...reader, action: 'profile' }, 403, 'FORBIDDEN')
    const download = { action: 'wallet', selection: [decision(current)] }
    await refused(request, { ...owner, ...download }, 409, 'STALE_VERSION')
    await refused(viewer, { ...reader, ...download }, 403, 'FORBIDDEN')
    await refused(
      member,
      {
        ...author,
        ...download,
        selection: [decision(current), decision(current)],
      },
      400,
      'INVALID_INPUT',
    )
    const batch = await success(member, { ...author, ...download })
    const file = batch.wallet
    await refused(member, { ...author, ...download }, 409, 'STALE_VERSION')
    const exportCall = {
      ...author,
      action: 'export',
      requestId: randomUUID(),
      ...decision(batch.workspace),
    }
    expect(file).toEqual({
      format: 'curnul-private-v1',
      credentials: [{ name: 'Synthetic member', role: 'test', version: 1 }],
    })
    await success(member, exportCall)
    expect(
      (await success(viewer, { action: 'state' })).workspace.credentials,
    ).toEqual([{ name: 'Synthetic member', role: 'test', version: 1 }])
    await success(request, {
      ...owner,
      action: 'sync',
      source: 'ticket',
      edition: 2,
    })
    const invalidated = (await success(member, { action: 'state' })).workspace
    expect(invalidated.items[0]).toMatchObject({
      state: 'expired',
      granted: false,
      shared: false,
      confirmed: false,
      version: 2,
    })
    expect(
      (await success(viewer, { action: 'state' })).workspace.credentials,
    ).toEqual([])
    await refused(member, exportCall, 409, 'STALE_VERSION')
    await refused(member, { ...author, ...download }, 409, 'STALE_VERSION')
    const refreshed = (await success(member, { ...author, action: 'profile' }))
      .workspace
    expect(refreshed.activity?.some((event) => event.verified)).toBe(false)
    await refused(
      request,
      { ...owner, action: 'verify', ...decision(invalidated) },
      409,
      'INVALID_STATE',
    )
    const { workspace } = await success(member, {
      ...author,
      action: 'create',
      ...fields,
    })
    const initial = decision(workspace)
    const checker = await join(reviewer, 'reviewer')
    await refused(member, { ...author, action: 'assessment' }, 403, 'FORBIDDEN')
    await refused(viewer, { ...reader, action: 'assessment' }, 403, 'FORBIDDEN')
    const report = async (
      client: APIRequestContext,
      who: ReturnType<typeof session>,
    ) =>
      (await success(client, { ...who, action: 'assessment' })).workspace
        .assessment!
    const lab = await report(request, owner)
    expect(lab.cases).toHaveLength(30)
    expect(lab.cases[0]).not.toHaveProperty('split')
    expect(lab.scores).toBeUndefined()
    const revision = { caseRevision: lab.caseRevision }
    const lock = { ...owner, ...revision, action: 'lockCases' }
    await refused(request, lock, 409, 'INVALID_STATE')
    // Artificial labels exercise the protocol only. They are not reference data.
    for (const [i, c] of lab.cases.entries()) {
      const vote = {
        ...revision,
        action: 'labelCase',
        id: c.id,
        decision: i % 2 ? 'same' : 'changed',
        clause: (i % 3) + 1,
      }
      await success(request, { ...owner, ...vote })
      if (i === 0) {
        const peer = await report(reviewer, checker)
        expect(peer.cases[0].own).toBeNull()
        expect(peer.cases[0].votes).toBe(1)
        expect((await report(other, second)).cases[0].votes).toBe(0)
      }
      if (i === 29) await refused(request, lock, 409, 'INVALID_STATE')
      await success(reviewer, { ...checker, ...vote })
    }
    await refused(
      reviewer,
      { ...checker, ...revision, action: 'lockCases' },
      403,
      'FORBIDDEN',
    )
    const frozen = (await success(request, lock)).workspace.assessment!
    expect(frozen.locked).toBe(true)
    expect(frozen.scores?.map((s) => s.total)).toEqual([10, 10, 20, 20])
    expect((await report(reviewer, checker)).scores).toEqual(frozen.scores)
    await refused(request, lock, 409, 'INVALID_STATE')
    const halfHour = 30 * 60 * 1000
    const start = (Math.ceil(Date.now() / halfHour) + 2) * halfHour
    const assign = {
      ...initial,
      action: 'assignReviewer',
      reviewer: checker.actorId,
    }
    const hidden = await success(reviewer, { action: 'state' })
    expect(hidden.workspace.items).toEqual([])
    expect(JSON.stringify(hidden)).not.toContain(fields.evidence)
    await refused(
      reviewer,
      { ...checker, action: 'verify', ...initial },
      404,
      'NOT_FOUND',
    )
    await refused(reviewer, { ...checker, ...assign }, 403, 'FORBIDDEN')
    await refused(
      request,
      { ...owner, ...assign, action: 'reserve', start },
      403,
      'FORBIDDEN',
    )
    const assigned = await success(request, { ...owner, ...assign })
    await refused(
      request,
      { ...owner, ...assign, reviewer: '' },
      409,
      'STALE_VERSION',
    )
    const scoped = await success(reviewer, { action: 'state' })
    expect(scoped.workspace.items.map((i) => i.id)).toEqual([initial.id])
    expect(scoped.workspace.items[0].evidence).toBe(fields.evidence)
    const booking = {
      ...decision(assigned.workspace),
      action: 'reserve',
      reviewer: checker.actorId,
      start,
    }
    await refused(member, { ...booking, ...author }, 403, 'FORBIDDEN')
    const booked = await success(request, { ...booking, ...owner })
    expect(booked.workspace.slots).toMatchObject([
      { item: initial.id, reviewer: checker.actorId, start },
    ])
    const guard = memberGuard(booked.workspace, checker.actorId)
    for (const op of [
      { action: 'remove' },
      { action: 'setRole', role: 'viewer' },
    ]) {
      for (const partial of [
        {},
        { expectedRole: guard.expectedRole },
        { expectedAccess: guard.expectedAccess },
      ])
        await refused(
          request,
          { ...owner, ...op, id: checker.actorId, ...partial },
          409,
          'STALE_VERSION',
        )
    }
    await refused(
      request,
      { ...owner, action: 'setRole', ...guard, role: 'reviewer' },
      409,
      'INVALID_STATE',
    )
    await refused(
      request,
      { ...booking, ...owner, start: start + halfHour },
      409,
      'CONFLICT',
    )
    expect(
      (await success(request, { action: 'state' })).workspace.slots,
    ).toEqual(booked.workspace.slots)
    // The authority changed after selection. The old choice must now fail.
    const removed = await success(request, {
      ...owner,
      action: 'remove',
      ...guard,
    })
    expect(removed.workspace.slots).toEqual([])
    expect(
      removed.workspace.items.find((i) => i.id === initial.id)
        ?.assignedReviewer,
    ).toBeFalsy()
    await refused(request, { ...booking, ...owner }, 409, 'STALE_VERSION')
    const checkVisibility = async (shared: boolean) => {
      for (const client of [viewer, other]) {
        const result = await success(client, { action: 'state' })
        expect(result.workspace.items).toEqual([])
        expect(result.workspace.slots).toEqual([])
        expect(JSON.stringify(result)).not.toContain(fields.evidence)
        expect(JSON.stringify(result)).not.toContain(fields.source)
        expect(result.workspace.credentials).toEqual(
          client === viewer && shared
            ? [{ name: 'Synthetic member', role: 'write', version: 1 }]
            : [],
        )
        if (client === viewer) {
          expect(result.workspace.members).toEqual([])
          expect(result.workspace.audit).toEqual([])
        }
      }
    }
    await checkVisibility(false)
    await refused(
      other,
      { ...second, action: 'verify', ...initial },
      404,
      'NOT_FOUND',
    )
    const approved = await success(request, {
      ...owner,
      action: 'verify',
      ...decision(removed.workspace),
    })
    await refused(
      request,
      { ...owner, action: 'grant', ...initial },
      409,
      'STALE_VERSION',
    )
    const granted = await success(request, {
      ...owner,
      action: 'grant',
      ...decision(approved.workspace),
    })
    await refused(
      member,
      { ...author, action: 'export', ...decision(granted.workspace) },
      409,
      'INVALID_STATE',
    )
    const confirmed = await success(member, {
      ...author,
      action: 'confirm',
      ...decision(granted.workspace),
    })
    const exported = await success(member, {
      ...author,
      action: 'export',
      ...decision(confirmed.workspace),
    })
    expect(exported.credential).toEqual({
      name: 'Synthetic member',
      role: 'write',
      version: 1,
    })
    await checkVisibility(false)
    await success(member, {
      ...author,
      action: 'share',
      ...decision(exported.workspace),
    })
    await checkVisibility(true)
    await success(request, {
      ...owner,
      action: 'setRole',
      ...memberGuard(
        (await success(request, { action: 'state' })).workspace,
        author.actorId,
      ),
      role: 'viewer',
    })
    await refused(
      member,
      { ...author, action: 'create', ...fields },
      401,
      'UNAUTHORIZED',
    )
    await checkVisibility(false)
  } finally {
    await Promise.all([
      member.dispose(),
      viewer.dispose(),
      other.dispose(),
      reviewer.dispose(),
    ])
  }
})
