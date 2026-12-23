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
