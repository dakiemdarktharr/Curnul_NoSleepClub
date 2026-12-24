import { test, expect, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { cases } from '../server/cases'
import { automationScores, providerScores } from '../server/evaluationScores'
import type { Label } from '../shared/assessment'
import type { AutomationRow } from '../shared/trials'
import type { WorkspaceData } from '../shared/session'

test.use({ trace: 'off', screenshot: 'off', video: 'off' })
test('Timed rehearsal compares three paired methods only after all 90 final decisions', async ({
  browser,
  page,
}) => {
  test.setTimeout(120000)
  const origin = 'http://127.0.0.1:43180'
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
  // Synthetic labels are identical for the two labelers and all human arms.
  // Development has no positives, so its detection ratio has no denominator.
  const changed = new Set([
    'C03',
    'C04',
    'C07',
    'C09',
    'C11',
    'C21',
    'C22',
    'C29',
  ])
  const uncertain = new Set(['C08', 'C17', 'C25', 'C30'])
  const gold = new Map<string, Label>()
  for (const { id, before } of cases) {
    const clause =
      before
        .split('\n')
        .findIndex((line) => line.includes('người duyệt thứ hai')) + 1
    const decision = uncertain.has(id)
      ? 'uncertain'
      : changed.has(id)
        ? 'changed'
        : 'same'
    gold.set(id, { decision, clause })
  }
  const answers = new Map<string, Label | null>(gold)
  for (const id of ['C04', 'C08', 'C30']) answers.set(id, null)
  answers.set('C02', { decision: 'changed', clause: 2 })
  answers.set('C06', { decision: 'same', clause: 2 })
  answers.set('C07', { decision: 'changed', clause: 2 })
  answers.set('C12', { decision: 'changed', clause: 1 })
  answers.set('C15', { decision: 'uncertain', clause: 2 })
  const baseline = automationScores(gold)
  const complete = automationScores(gold, answers)
  expect(
    complete.filter(({ method }) => method === 'text' || method === 'rules'),
  ).toEqual(baseline)
  const scores = providerScores(complete)
  try {
    const second = await invite('Demo labeler')
    const report = (await owner('assessment')).assessment!
    await owner('trialState', {}, 409)
    const caseRevision = report.caseRevision
    for (const { id } of report.cases) {
      for (const call of [owner, second.call])
        await call('labelCase', { caseRevision, id, ...gold.get(id)! })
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
    expect(initial.canRelease).toBe(true)
    expect(initial.canStop).toBe(false)
    expect(initial.releasedAt).toBeNull()
    await expect(
      mobile.getByText('Waiting for the owner to queue reviews.'),
    ).toBeVisible()
    await expect(btn(mobile, 'Queue 90 reviews')).toHaveCount(0)
    await first.call('releaseTrials', { trialRevision }, 403)
    await first.call('startTrial', { trialRevision, sequence: 0 }, 409)
    await page.goto(origin + '/#workspace')
    await btn(page, 'SOP review').click()
    await btn(page, 'Timed comparison').click()
    const release = btn(page, 'Queue 90 reviews')
    page.once('dialog', (d) => d.dismiss())
    await release.click()
    expect((await owner('trialState')).trial!.releasedAt).toBeNull()
    page.once('dialog', (d) => d.accept())
    const waitForRelease = page.waitForResponse(
      (r) =>
        r.url().endsWith('/api/workspace') &&
        r.request().postDataJSON()?.action === 'releaseTrials',
    )
    await release.click()
    expect((await waitForRelease).status()).toBe(200)
    await expect(release).toHaveCount(0)
    await expect(
      page.getByText('90 waiting for pickup', { exact: true }),
    ).toBeVisible()
    const opened = (await owner('trialState')).trial!
    const releasedAt = opened.releasedAt
    expect(releasedAt).not.toBeNull()
    await first.call(
      'stopTrials',
      { trialRevision, releasedAt, reason: 'privacy' },
      403,
    )
    await expect(btn(mobile, 'Stop comparison')).toHaveCount(0)
    const retried = await owner('releaseTrials', { trialRevision })
    expect(retried.trial!.releasedAt).toBe(releasedAt)
    expect(
      retried.audit.filter((e) => e.action === 'releaseTrials'),
    ).toHaveLength(1)
    await first.call('startTrial', { trialRevision, sequence: 0 }, 409)
    await btn(mobile, 'Refresh comparison').click()
    await btn(mobile, 'Start next case').click()
    await expect(btn(mobile, 'Defer to another reviewer')).toBeVisible()
    await expect(
      mobile.getByText('89 waiting for pickup', { exact: true }),
    ).toBeVisible()
    const task = (await first.call('trialState')).trial!.task!
    expect(task.handoff).toBe(false)
    const access = await page.context().newPage()
    try {
      await access.setViewportSize({ width: 320, height: 820 })
      await access.goto(origin + '/#workspace')
      await btn(access, 'Members').click()
      const impact = access.locator('.team-review-activity')
      await expect(impact.locator('dd')).toHaveText(['0', '1'])
      expect(
        await impact.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            el.getBoundingClientRect().right <= innerWidth,
        ),
      ).toBe(true)
      // The same warning appears for the active reviewer and an unrelated one.
      for (const name of ['Demo primary', 'Demo receiver']) {
        const row = access.locator('.member-access').filter({ hasText: name })
        let warning = ''
        access.once('dialog', async (d) => {
          warning = d.message()
          await d.dismiss()
        })
        await row.getByRole('button', { name: 'Remove', exact: true }).click()
        expect(warning).toContain('timed case')
        expect(warning).not.toContain('unlocked votes')
        expect(warning).not.toContain(task.id)
      }
    } finally {
      await access.close()
    }
    await btn(mobile, 'Refresh comparison').click()
    await expect(btn(mobile, 'Defer to another reviewer')).toBeEnabled()
    expect((await first.call('trialState')).trial!.task!.token).toBe(task.token)
    await btn(mobile, 'Defer to another reviewer').click()
    await expect(btn(mobile, 'Start next case')).toBeVisible()
    await expect(
      mobile.getByText('90 waiting for pickup', { exact: true }),
    ).toBeVisible()
    await expect(
      mobile.getByText('Of these, awaiting handoff · 1', { exact: true }),
    ).toBeVisible()
    await first.call(
      'startTrial',
      { trialRevision, sequence: 0, releasedAt },
      409,
    )
    expect((await first.call('trialState')).trial!.task).toBeUndefined()
    const taken = (
      await other.call('takeTrial', { trialRevision, sequence: 0, releasedAt })
    ).trial!.task!
    expect(taken.id).toBe(task.id)
    expect(taken.handoff).toBe(true)
    expect(taken.startedAt).toBe(task.startedAt)
    await other.call('submitTrial', {
      trialRevision,
      token: taken.token,
      ...gold.get(taken.id)!,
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
            releasedAt,
          })
        ).trial!.task!
        expect(seen.has(t.id)).toBe(false)
        seen.add(t.id)
        expect(seen.size).toBeLessThanOrEqual(30)
        report = (
          await op.call('submitTrial', {
            trialRevision,
            token: t.token,
            ...gold.get(t.id)!,
          })
        ).trial!
      }
      expect(seen.size).toBe(30)
      last = report
    }
    expect(last.completed).toBe(90)
    for (const score of last.scores) {
      expect(score.totalMeanMs).toBeCloseTo(
        score.meanMs! + score.queueMeanMs!,
        6,
      )
      expect(score.totalMedianMs!).toBeGreaterThanOrEqual(score.medianMs!)
      expect(score.totalP90Ms!).toBeGreaterThanOrEqual(score.p90Ms!)
      expect(score.reassignments).toBe(0)
      expect(score.handoffWaitMeanMs === null).toBe(score.handoffs === 0)
    }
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
    const pairs = mobile.locator('[data-pair]')
    await expect(pairs).toHaveCount(2)
    for (const [split, size] of [
      ['evaluation', 20],
      ['dev', 10],
    ] as const) {
      if (split === 'dev') await btn(mobile, 'Development cases').click()
      for (const score of last.scores.filter(
        (s) => s.split === split && s.method !== 'manual',
      )) {
        const card = mobile.locator('[data-pair="' + score.method + '"]')
        await expect(card).toContainText(size + ' cases')
        const title = card.locator('.pair-title')
        await expect(title).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
        await expect(title).toHaveCSS('color', 'rgb(250, 248, 242)')
        await expect(card).toHaveCSS('background-color', 'rgb(33, 33, 37)')
        const p = score.paired!
        expect(p.improved).toBe(0)
        expect(p.regressed).toBe(0)
        expect(p.faster! + p.tied! + p.slower!).toBe(size)
        await expect(card.locator('.pair-key b')).toHaveText(
          [p.faster, p.tied, p.slower].map(String),
        )
        expect(
          await card.evaluate((el) => el.scrollWidth <= el.clientWidth),
        ).toBe(true)
      }
    }
    await mobile.getByLabel('Hourly assumption (VND)').fill('100000')
    // A late incident can retire a completed report without republishing its scores.
    const sibling = await page.context().newPage()
    peers.push(sibling)
    await sibling.goto(origin + '/#workspace')
    await btn(sibling, 'SOP review').click()
    await btn(sibling, 'Timed comparison').click()
    await expect(
      sibling.getByRole('heading', { name: 'Comparison summary' }),
    ).toBeVisible()
    // The server is unconfigured. Exercise the opt-in UI with a local report
    // fixture and intercept every dispatch before it can reach the server.
    const sendCase = btn(sibling, 'Send next synthetic case · 1/min')
    await expect(sendCase).toHaveCount(0)
    const simulated = await owner('trialState')
    const targets = sibling.locator('.trial-targets')
    await expect(mobile.locator('.trial-targets')).toHaveCount(0)
    await expect(targets).toBeVisible()
    await targets.locator('summary').click()
    expect(simulated.trial!.targets).toHaveLength(2)
    for (const target of simulated.trial!.targets!) {
      const choice = targets.getByRole('button', {
        name: target.method === 'text' ? 'Text' : 'Rules',
        exact: true,
      })
      await choice.press('Enter')
      await expect(choice).toHaveAttribute('aria-pressed', 'true')
      const score = simulated.trial!.scores.find(
        (r) => r.method === target.method && r.split === 'evaluation',
      )!
      await expect(
        targets.locator('[data-target=detection] strong'),
      ).toHaveText(score.detected + '/' + score.important)
      await expect(targets.locator('[data-target=citation] strong')).toHaveText(
        '20/20',
      )
      const metrics = [target.detection, target.citation, target.time]
      await expect(targets.locator('article b')).toHaveText(
        metrics.map((m) =>
          m.met === null ? 'Unknown' : m.met ? 'Met' : 'Below target',
        ),
      )
      await expect(targets.locator('td')).toHaveText(
        metrics.flatMap((m) => [
          m.changedOnOmission + '/20',
          m.unknownOnOmission + '/20',
        ]),
      )
    }
    const chart = sibling.locator('.auto-compare')
    await expect(mobile.locator('.auto-compare')).toHaveCount(0)
    await expect(chart.locator('[data-auto]')).toHaveCount(2)
    expect(simulated.trial!.automation).toEqual(baseline)
    const checkRow = async (row: AutomationRow) => {
      const choice = chart.locator('[data-auto="' + row.method + '"]')
      await choice.focus()
      await choice.press('Enter')
      await expect(choice).toHaveAttribute('aria-pressed', 'true')
      await expect(chart.locator('td')).toHaveText(
        row.matrix.flat().map(String),
      )
      const totals = [0, 1, 2].map((column) =>
        row.matrix.reduce((sum, cells) => sum + cells[column], 0),
      )
      expect(totals.reduce((a, b) => a + b)).toBe(row.total)
      await expect(choice.locator('.auto-values span')).toHaveText(
        totals.map(String),
      )
      await expect(chart.locator('dd')).toHaveText([
        row.important ? row.detected + '/' + row.important : '—',
        row.citations ? row.correctCitations + '/' + row.citations : '—',
        String(row.important - row.detected),
        String(row.falseAlarms),
        String(row.unsafe),
      ])
    }
    for (const row of baseline.filter((r) => r.split === 'evaluation'))
      await checkRow(row)
    let calls = 0
    let invoices = 0
    let pausedAt: number | undefined
    await sibling.route('**/api/workspace', async (route) => {
      const payload = route.request().postDataJSON()
      if (
        !['trialState', 'evaluateCase', 'saveEvaluationInvoice'].includes(
          payload.action,
        )
      )
        return route.continue()
      if (payload.action === 'evaluateCase') {
        expect(Object.keys(payload).sort()).toEqual([
          'action',
          'actorId',
          'expected',
          'sessionTag',
          'trialRevision',
        ])
        expect(payload.expected).toBe(0)
        expect(payload.trialRevision).toBe(simulated.trial!.revision)
        calls++
      }
      if (payload.action === 'saveEvaluationInvoice') {
        expect(payload).toMatchObject({
          trialRevision: simulated.trial!.revision,
          revision: 0,
          billed: 24,
          totalVnd: 12000,
        })
        invoices++
      }
      simulated.trial!.evaluation = {
        ...(invoices
          ? {
              invoice: {
                revision: 1,
                totalVnd: 12000,
                billed: 24,
                at: Date.now(),
              },
            }
          : {}),
        timing: calls
          ? [
              {
                split: 'dev',
                total: 10,
                measured: 0,
                failedMeasured: 0,
                medianMs: null,
                p90Ms: null,
              },
              {
                split: 'evaluation',
                total: 20,
                measured: 18,
                failedMeasured: 3,
                medianMs: 121.5,
                p90Ms: 456,
              },
            ]
          : undefined,
        configChanged: pausedAt !== undefined,
        attempted: pausedAt ?? (calls ? 30 : 0),
        total: 30,
        failed: calls ? 3 : 0,
        pending: false,
        scores: calls ? scores : [],
      }
      simulated.trial!.automation = calls ? complete : baseline
      await route.fulfill({ json: { ok: true, workspace: simulated } })
    })
    await btn(sibling, 'Refresh comparison').click()
    sibling.once('dialog', (d) => d.dismiss())
    await sendCase.click()
    expect(calls).toBe(0)
    sibling.once('dialog', (d) => d.accept())
    await sendCase.click()
    await expect(
      sibling.getByText('VNPT + rules · agreement only'),
    ).toBeVisible()
    expect(calls).toBe(1)
    await expect(sendCase).toHaveCount(0)
    await sibling.setViewportSize({ width: 375, height: 812 })
    await expect(chart.locator('[data-auto]')).toHaveCount(4)
    const evaluated = complete.filter((r) => r.split === 'evaluation')
    expect(new Set(evaluated.map((r) => JSON.stringify(r.matrix))).size).toBe(4)
    for (const row of evaluated) {
      if (row.method !== 'rules') {
        const transposed = row.matrix.map((_, i) =>
          row.matrix.map((line) => line[i]),
        )
        expect(row.matrix).not.toEqual(transposed)
      }
      await checkRow(row)
    }
    for (const width of [320, 375, 1220]) {
      await sibling.setViewportSize({ width, height: 850 })
      expect(
        await targets.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            el.getBoundingClientRect().right <= innerWidth,
        ),
      ).toBe(true)
      expect(
        await chart.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            el.getBoundingClientRect().right <= innerWidth,
        ),
      ).toBe(true)
    }
    await sibling.setViewportSize({ width: 375, height: 812 })
    const bill = sibling.locator('.provider-bill')
    const times = sibling.locator('.provider-time')
    await expect(times.locator('..').getByRole('heading')).toContainText(
      'Failed 3',
    )
    await expect(times).toContainText('121.5 ms')
    await expect(times.locator('.pair-key b')).toHaveText(['15', '2', '3'])
    await expect(bill).toContainText('Not reconciled')
    await bill.getByText('Enter batch charges').click()
    await bill.getByLabel('Billed requests (0–30)').fill('0')
    await bill.getByLabel('Batch total (VND)').fill('12000')
    await expect(btn(sibling, 'Save batch charges')).toBeDisabled()
    const quantity = bill.getByLabel('Billed requests (0–30)')
    const charges = bill.getByLabel('Batch total (VND)')
    await quantity.fill('300')
    await expect(quantity).toHaveValue('300')
    await expect(btn(sibling, 'Save batch charges')).toBeDisabled()
    await quantity.fill('24')
    await charges.fill('10000000000000')
    await expect(charges).toHaveValue('10000000000000')
    await expect(btn(sibling, 'Save batch charges')).toBeDisabled()
    await charges.fill('12000')
    await btn(sibling, 'Save batch charges').click()
    await expect(bill.getByRole('status')).toHaveText('12,000 VND')
    await expect(bill.locator('dd')).toHaveText([
      '24/30',
      '400 VND',
      '500 VND',
      'v1',
    ])
    expect(invoices).toBe(1)
    expect(calls).toBe(1)
    expect(await bill.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    )
    await btn(sibling, 'Development cases').click()
    await expect(targets).toHaveCount(0)
    for (const row of complete.filter((r) => r.split === 'dev')) {
      expect(row.important).toBe(0)
      await checkRow(row)
      await expect(chart.locator('dd').first()).toHaveText('—')
    }
    expect(calls).toBe(1)
    await expect(times.locator('dd')).toHaveText(['—', '—'])
    await expect(bill.getByRole('status')).toHaveText('12,000 VND')
    // Keep stale scores and charges in the fixture to exercise UI suppression.
    pausedAt = 30
    await btn(sibling, 'Refresh comparison').press('Enter')
    const provider = sibling.locator('.trial-pairs').filter({
      has: sibling.getByRole('heading', { name: /^VNPT ·/ }),
    })
    const alert = provider.getByRole('alert')
    await expect(alert).toBeVisible()
    await expect(bill).toHaveCount(0)
    await expect(times).toHaveCount(0)
    await expect(provider.locator('article')).toHaveCount(0)
    await expect(chart.locator('[data-auto]')).toHaveCount(2)
    await expect(
      chart.locator('[data-auto=vnpt], [data-auto=hybrid]'),
    ).toHaveCount(0)

    // An unfinished batch would normally offer another dispatch.
    pausedAt = 12
    await btn(sibling, 'Refresh comparison').press('Enter')
    await expect(provider.getByRole('heading')).toContainText('12/30')
    for (const [width, height] of [
      [375, 667],
      [768, 1024],
      [1280, 900],
    ]) {
      await sibling.setViewportSize({ width, height })
      for (const vi of [true, false]) {
        await btn(sibling, vi ? 'VI' : 'EN').press('Enter')
        await expect(alert).toHaveText(
          vi
            ? 'Đã tạm dừng lô. Nhờ quản trị viên kiểm tra cấu hình bot và phiên bản kiểm tra phản hồi. Không gửi lại các ca đã thử.'
            : 'Batch paused. Ask an administrator to check the bot settings and response validation version. Do not resend cases.',
        )
        await expect(alert).toBeVisible()
        await expect(provider.getByRole('button')).toHaveCount(0)
        expect(
          await alert.evaluate(
            (el) =>
              el.scrollWidth <= el.clientWidth &&
              el.getBoundingClientRect().left >= 0 &&
              el.getBoundingClientRect().right <= innerWidth,
          ),
        ).toBe(true)
      }
    }
    expect(calls).toBe(1)
    expect(invoices).toBe(1)
    await sibling.unroute('**/api/workspace')
    const stopButton = btn(page, 'Stop comparison')
    await expect(stopButton).toBeDisabled()
    await page
      .getByRole('combobox', { name: 'Stop reason' })
      .selectOption('duplicate')
    page.once('dialog', (d) => d.dismiss())
    await stopButton.click()
    expect((await owner('trialState')).trial!.scores).toHaveLength(6)
    // Simulate a committed stop whose HTTP reply never arrives.
    let dropped = false
    await page.route('**/api/workspace', async (route) => {
      if (route.request().postDataJSON().action !== 'stopTrials')
        return route.continue()
      const committed = await route.fetch()
      expect(committed.status()).toBe(200)
      dropped = true
      await route.abort()
    })
    page.once('dialog', (d) => d.accept())
    await stopButton.click()
    await expect.poll(() => dropped).toBe(true)
    await expect(
      page.getByRole('heading', { name: 'Comparison stopped' }),
    ).toBeVisible()
    await expect(
      sibling.getByRole('heading', { name: 'Comparison stopped' }),
    ).toBeVisible()
    await expect(
      sibling.getByRole('heading', { name: 'Comparison summary' }),
    ).toHaveCount(0)
    await expect(targets).toHaveCount(0)
    const ended = await owner('stopTrials', {
      trialRevision,
      releasedAt,
      reason: 'duplicate',
    })
    expect(ended.trial).toMatchObject({
      completed: 90,
      canStop: false,
      canRelease: false,
      scores: [],
      stopped: { reason: 'duplicate' },
    })
    expect(ended.audit.filter((e) => e.action === 'stopTrials')).toHaveLength(1)
    await btn(mobile, 'Refresh comparison').click()
    await expect(
      mobile.getByRole('heading', { name: 'Comparison stopped' }),
    ).toBeVisible()
    await expect(
      mobile.getByRole('heading', { name: 'Comparison summary' }),
    ).toHaveCount(0)
    await expect(
      mobile.getByText('Double counting', { exact: true }),
    ).toHaveCount(0)
    const stoppedPeer = await first.call('trialState')
    expect(stoppedPeer.trial?.stopped).toEqual({ at: ended.trial!.stopped!.at })
    expect(stoppedPeer.assessment?.cases).toEqual([])
    expect(stoppedPeer.assessment?.scores).toBeUndefined()
    const direct = await owner('assessment')
    expect(direct.assessment?.scores).toBeUndefined()
    expect(direct.assessment?.cases).toEqual([])
    await expect(
      page.getByText('Double counting', { exact: true }),
    ).toBeVisible()
    expect(
      await mobile.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
  } finally {
    for (const p of peers) await p.close()
  }
})
