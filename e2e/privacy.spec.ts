import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'

test.use({ trace: 'off', screenshot: 'off', video: 'off' })
test('Sensitive drafts never leave the form and the API independently refuses an unsafe write', async ({
  page,
  browser,
}) => {
  const origin = 'http://127.0.0.1:4174'
  async function call(data: object, status = 200) {
    const r = await page.request.post(origin + '/api/workspace', {
      data,
      headers: { Origin: origin },
      maxRedirects: 0,
    })
    expect(r.status()).toBe(status)
    return r.json()
  }
  const { workspace: w } = await call({
    action: 'register',
    name: 'Demo Author',
    organization: 'Synthetic data check',
    password: randomUUID(),
  })
  const owner = { actorId: w.actor.id, sessionTag: w.sessionTag }
  await page.setViewportSize({ width: 375, height: 740 })
  await page.goto(origin + '/#workspace')
  await page.getByText('Add contribution', { exact: true }).click()
  const blocked = 'demo@example.invalid'
  const field = (name: string) => page.getByLabel(name, { exact: true })
  const notes = field('Evidence')
  const submit = page.getByRole('button', { name: 'Submit for review' })
  const warnings = page.locator('[data-privacy]:visible')
  const sent: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST') sent.push(r.postData() ?? '')
  })
  await field('Contribution title').fill('Reviewed the demo SOP')
  await field('Source reference').fill('Demo SOP 08')
  await notes.fill(blocked)
  await expect(notes).toHaveAttribute('aria-invalid', 'true')
  await expect(warnings).toContainText('email address')
  await expect(warnings).not.toContainText(blocked)
  await submit.click()
  await expect(notes).toBeFocused()
  await notes.fill('Lưu hành nội bộ')
  await expect(warnings).toContainText('confidential information')
  await submit.click()
  expect(sent).toHaveLength(0)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
  const denied = await call(
    {
      ...owner,
      action: 'create',
      title: 'Synthetic only',
      role: 'test',
      source: 'Demo SOP 08',
      evidence: blocked,
    },
    422,
  )
  expect(denied).toEqual({ ok: false, error: 'SENSITIVE_CONTENT' })
  const before = (await call({ action: 'state' })).workspace
  expect(before.items).toHaveLength(0)
  expect(JSON.stringify(before)).not.toContain(blocked)
  await notes.fill('Checked two synthetic cases')
  await expect(warnings).toHaveCount(0)
  await submit.click()
  await expect(page.getByRole('article')).toContainText('Reviewed the demo SOP')
  expect(sent.filter((x) => JSON.parse(x).action === 'create')).toHaveLength(1)
  expect(sent.join('')).not.toContain(blocked)
  await page.getByRole('button', { name: 'Import samples' }).click()
  const clean = { id: 'DEMO-T-879', version: 1, title: 'Demo QA' }
  const goodFile = {
    name: 'good.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ source: 'ticket', rows: [clean] })),
  }
  const consent = page.getByLabel(/I confirm this file/)
  await field('Sample JSON file').setInputFiles(goodFile)
  await consent.check()
  const sample = 'Demo OTP 123456'
  await field('Sample JSON file').setInputFiles({
    name: 'demo.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        source: 'ticket',
        rows: [clean, { id: 'DEMO-T-880', version: 1, title: sample }],
      }),
    ),
  })
  await expect(warnings).toContainText('password or secret')
  await expect(warnings).toContainText('Rows 2')
  await expect(warnings).not.toContainText(sample)
  expect(sent.join('')).not.toContain(sample)
  await expect(consent).toHaveCount(0)
  await field('Sample JSON file').setInputFiles(goodFile)
  await expect(consent).toBeVisible()
  await expect(consent).not.toBeChecked()
  expect(sent.some((x) => JSON.parse(x).action === 'import')).toBe(false)
  const { invite } = await call({ ...owner, action: 'invite', role: 'member' })
  const peer = await browser.newPage()
  try {
    const post = async (data: object) => {
      const response = await peer.request.post(origin + '/api/workspace', {
        data,
        headers: { Origin: origin },
        maxRedirects: 0,
      })
      expect(response.ok()).toBe(true)
      return response.json()
    }
    const { workspace: m } = await post({
      action: 'join',
      invite,
      name: 'Synthetic peer',
      password: randomUUID(),
    })
    const member = { actorId: m.actor.id, sessionTag: m.sessionTag }
    await post({
      ...member,
      action: 'create',
      title: 'Demo second',
      source: 'Example',
      role: 'test',
      evidence: 'Synthetic evidence',
    })
    await post({ ...member, action: 'logout' })
    await page.reload()
    await field('Reason for changes or decline').fill('Mã xác thực 123456')
    await page.getByRole('button', { name: 'Decline', exact: true }).click()
    await expect(warnings).toContainText('password or secret')
    expect(sent.some((x) => JSON.parse(x).action === 'decline')).toBe(false)
    await expect(field('Reason for changes or decline')).toBeFocused()
  } finally {
    await peer.close()
  }
  await call({ ...owner, action: 'logout' })
})

test('Local inventory deduplicates a legacy record and drops stale findings on refresh', async ({
  page,
}) => {
  const origin = 'http://127.0.0.1:4174'
  const call = async (data: object) => {
    const r = await page.request.post(origin + '/api/workspace', {
      data,
      headers: { Origin: origin },
    })
    expect(r.status()).toBe(200)
    return r.json()
  }
  const { workspace: w } = await call({
    action: 'register',
    name: 'Synthetic reader',
    organization: 'Demo inventory',
    password: randomUUID(),
  })
  const owner = { actorId: w.actor.id, sessionTag: w.sessionTag }
  for (const text of [
    'refresh_token=demo',
    'drive.google.com/file/d/demo',
    'CURNUL_BACKUP_PASSPHRASE=demo',
  ]) {
    const denied = await page.request.post(origin + '/api/workspace', {
      data: {
        action: 'create',
        ...owner,
        title: 'Synthetic test',
        source: 'Demo example',
        role: 'test',
        evidence: text,
      },
      headers: { Origin: origin },
    })
    expect(denied.status()).toBe(422)
    expect(await denied.json()).toEqual({
      ok: false,
      error: 'SENSITIVE_CONTENT',
    })
  }
  await call({
    action: 'create',
    ...owner,
    title: 'Demo entry',
    source: 'Demo example',
    role: 'test',
    evidence: 'Checked a rule',
    requestId: randomUUID(),
  })
  let failScan = false
  let simulateGap = false
  let legacy = true
  const marker = 'demo@example.invalid'
  const sends: string[] = []
  await page.route('**/api/workspace', async (route) => {
    const req = route.request()
    if (failScan && req.postDataJSON().action === 'revisionPrivacy')
      return route.fulfill({
        status: 503,
        json: { ok: false, error: 'UNAVAILABLE' },
      })
    sends.push(req.postData() ?? '')
    const response = await route.fetch()
    const json = await response.json()
    if (simulateGap && json.workspace?.revisionPrivacy) {
      const saved = json.workspace.revisionPrivacy
      saved.unreadable = 1
      saved.flaggedRecords = 1
      saved.flaggedRevisions = 1
      saved.categories.privateLink = 1
    }
    if (legacy && json.workspace?.items?.length) {
      const item = json.workspace.items[0]
      item.evidence = marker
      item.history[0].note = 'CURNUL_WITNESS_KEY=synthetic'
    }
    await route.fulfill({ response, json })
  })
  await page.setViewportSize({ width: 320, height: 720 })
  await page.goto(origin + '/#workspace')
  const report = page.locator('.privacy-inventory')
  await expect(report).toBeVisible()
  const before = sends.length
  await report.locator('summary').click()
  await expect(report.locator('strong')).toHaveText('1 / 1')
  await expect(report).toContainText('email address')
  await expect(report).toContainText('password or secret')
  await expect(report).not.toContainText(marker)
  await expect(report).not.toContainText('CURNUL_WITNESS_KEY')
  await report.getByRole('button', { name: 'Record 1' }).click()
  await expect(
    page.locator('article.ws-box, article[id^="record-"]').first(),
  ).toBeFocused()
  expect(sends).toHaveLength(before)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  )
  legacy = false
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(report).toHaveCount(1)
  await expect(report.locator('strong')).toHaveText('0 / 1')
  await expect(report.locator('.privacy-hit')).toHaveCount(0)
  const scan = report.getByRole('button', {
    name: 'Scan saved versions on server',
  })
  const saved = report.locator('.revision-summary')
  await scan.click()
  await expect(saved.locator('dd')).toHaveText(['0 / 1', '0 / 1'])
  const submitted = JSON.parse(sends.at(-1)!)
  expect(submitted).toEqual({ action: 'revisionPrivacy', ...owner })
  simulateGap = true
  await scan.click()
  await expect(saved).toContainText('Incomplete scan')
  await expect(report).toContainText(
    'Browser scan · current fields and visible events',
  )
  await expect(report).not.toContainText('Earlier revision text')
  await expect(saved.locator('dd')).toHaveText(['1 / 1', '1 / 1'])
  await expect(saved.locator('li')).toContainText('private link')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  )
  await page.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(saved).toHaveCount(0)
  simulateGap = false
  await scan.click()
  await expect(saved.locator('dd')).toHaveText(['0 / 1', '0 / 1'])
  failScan = true
  await scan.click()
  await expect(saved).toHaveCount(0)
  await expect(page.getByText(/Server unavailable/)).toBeVisible()
  expect(sends.join('')).not.toContain(marker)
})
