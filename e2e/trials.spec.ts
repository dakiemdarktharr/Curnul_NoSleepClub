import { test, expect, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import type { WorkspaceData } from '../shared/session'

test.use({ trace: 'off', screenshot: 'off', video: 'off' })
test('Timed rehearsal compares three paired methods only after all 90 final decisions', async ({
  browser,
  page,
}) => {
  test.setTimeout(120000)
  const origin = 'http://127.0.0.1:4180'
  const peers: Page[] = []
  const send = async (p: Page, data: object, status = 200) => {
    const res = await p.request.post(origin + '/api/workspace', {
      headers: { Origin: origin },
      data,
      maxRedirects: 0,
    })
    expect(res.status()).toBe(status)
    return res.json()
  }
  const session =
    (p: Page, w: WorkspaceData) =>
    async (action: string, fields: object = {}, status = 200) => {
      const response = await send(
        p,
        { actorId: w.actor.id, sessionTag: w.sessionTag, action, ...fields },
        status,
      )
      return response.workspace as WorkspaceData
    }
  const owner = session(
    page,
    (
      await send(page, {
        action: 'register',
        organization: 'Demo timed comparison',
        name: 'Demo owner',
        password: randomUUID(),
      })
    ).workspace,
  )
  async function invite(name: string, role = 'reviewer') {
    const o = (await send(page, { action: 'state' })).workspace
    const { invite } = await send(page, {
      action: 'invite',
      role,
      actorId: o.actor.id,
      sessionTag: o.sessionTag,
    })
    const p = await browser.newPage({
      locale: 'en-US',
      viewport: { width: 375, height: 780 },
    })
    peers.push(p)
    const result = await send(p, {
      action: 'join',
      invite,
      name,
      password: randomUUID(),
    })
    return { p, call: session(p, result.workspace) }
  }
  const btn = (p: Page, name: string) =>
    p.getByRole('button', { name, exact: true })
  const label = { decision: 'uncertain', clause: 1 }
  try {
    const second = await invite('Demo labeler')
    const report = (await owner('assessment')).assessment!
    await owner('trialState', {}, 409)
    const caseRevision = report.caseRevision
    for (const { id } of report.cases) {
      for (const call of [owner, second.call])
        await call('labelCase', { caseRevision, id, ...label })
    }
    await owner('lockCases', { caseRevision })
    const initial = (await owner('trialState')).trial!
    const trialRevision = initial.revision
    expect(initial.canStart).toBe(false)
    const member = await invite('Demo guest', 'member')
    await member.call('trialState', {}, 403)
    const first = await invite('Demo primary')
    const other = await invite('Demo receiver')
    const mobile = first.p
    await mobile.goto(origin + '/#workspace')
    await btn(mobile, 'SOP review').click()
    await btn(mobile, 'Timed comparison').click()
    await btn(mobile, 'Start next case').click()
    await expect(btn(mobile, 'Defer to another reviewer')).toBeVisible()
    const task = (await first.call('trialState')).trial!.task!
    expect(task.handoff).toBe(false)
    await btn(mobile, 'Refresh comparison').click()
    await expect(btn(mobile, 'Defer to another reviewer')).toBeEnabled()
    expect((await first.call('trialState')).trial!.task!.token).toBe(task.token)
    await btn(mobile, 'Defer to another reviewer').click()
    await expect(btn(mobile, 'Start next case')).toBeVisible()
    await first.call('startTrial', { trialRevision, sequence: 0 }, 409)
    expect((await first.call('trialState')).trial!.task).toBeUndefined()
    const taken = (
      await other.call('takeTrial', { trialRevision, sequence: 0 })
    ).trial!.task!
    expect(taken.id).toBe(task.id)
    expect(taken.handoff).toBe(true)
    expect(taken.startedAt).toBe(task.startedAt)
    await other.call('submitTrial', {
      trialRevision,
      token: taken.token,
      ...label,
    })
    const people = [
      first,
      await invite('Demo analyst'),
      await invite('Demo operator'),
    ]
    let last = initial
    for (const op of people) {
      let report = (await op.call('trialState')).trial!
      const seen = new Set<string>(op === first ? [task.id] : [])
      while (report.canStart) {
        expect(report.scores).toEqual([])
        const t = (
          await op.call('startTrial', {
            trialRevision,
            sequence: report.sequence,
          })
        ).trial!.task!
        expect(seen.has(t.id)).toBe(false)
        seen.add(t.id)
        expect(seen.size).toBeLessThanOrEqual(30)
        report = (
          await op.call('submitTrial', {
            trialRevision,
            token: t.token,
            ...label,
          })
        ).trial!
      }
      expect(seen.size).toBe(30)
      last = report
    }
    expect(last.completed).toBe(90)
    expect(last.scores).toHaveLength(6)
    expect(last.scores.reduce((n, s) => n + s.handoffs, 0)).toBe(1)
    expect(
      last.scores.every(
        (s) => s.unsafe === 0 && s.correctCitations === s.total,
      ),
    ).toBe(true)
    await btn(mobile, 'Refresh comparison').click()
    await expect(
      mobile.getByRole('heading', { name: 'Comparison summary' }),
    ).toBeVisible()
    await mobile.getByLabel('Hourly assumption (VND)').fill('100000')
    expect(
      await mobile.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
  } finally {
    for (const p of peers) await p.close()
  }
})
