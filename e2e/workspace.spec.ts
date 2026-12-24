import { expect, test, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'

const button = (p: Page, name: string) =>
  p.getByRole('button', { name, exact: true })

test('Server workspace: private invitation, independent review, sharing and cross-tab logout', async ({
  browser,
  page,
  baseURL,
}) => {
  test.setTimeout(60000)
  const url = new URL('/#workspace', baseURL || 'http://127.0.0.1:4198')
  // This scenario writes synthetic records. Run it against the local test server only.
  expect(url.hostname).toBe('127.0.0.1')
  const context = await browser.newContext({
    locale: 'en-US',
    viewport: { width: 375, height: 667 },
  })
  const member = await context.newPage()
  const signUp = async (target: Page, choice: string, name: string) => {
    await target.goto(url.href)
    await target.getByText(choice, { exact: true }).click()
    await target.getByLabel('Display name').fill(name)
    await target.getByLabel(/Password/).fill(randomUUID())
  }
  const fit = async (target: Page) => {
    expect(
      await target.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBeTruthy()
  }
  try {
    await signUp(page, 'Create workspace', 'Test Owner')
    await page.getByLabel('Organization').fill('Sandbox team')
    await button(page, 'Create workspace').click()
    await button(page, 'SOP review').click()
    await expect(
      page.getByRole('heading', { name: 'Procedure assessment' }),
    ).toBeVisible()
    await page.getByLabel('Decision', { exact: true }).selectOption('uncertain')
    await page.getByLabel('Clause', { exact: true }).selectOption('2')
    await button(page, 'Save label').click()
    await expect(page.getByText(/Your decision/)).toBeVisible()
    await expect(button(page, 'Save label')).toHaveCount(0)
    await button(page, 'Next case').click()
    await expect(button(page, 'Save label')).toBeVisible()
    await button(page, 'Import samples').click()
    await button(page, 'Sync tickets').click()
    await button(page, 'Sync SOPs').click()
    await page.getByRole('combobox', { name: 'Ticket' }).selectOption('T-01')
    await page.getByRole('combobox', { name: 'SOP' }).selectOption('SOP-01')
    await expect(button(page, 'Link records')).toBeDisabled()
    await page.getByLabel(/I confirm both records/).check()
    await button(page, 'Link records').click()
    await expect(page.getByText('Confirmed links · 1')).toBeVisible()
    await button(page, 'Unlink T-01 ↔ SOP-01').click()
    await page.getByLabel('Reason', { exact: true }).selectOption('wrong_pair')
    await expect(button(page, 'Confirm unlink')).toBeDisabled()
    await page.getByLabel(/I confirm unlinking/).check()
    await button(page, 'Confirm unlink').click()
    await expect(
      page.getByRole('heading', { name: 'Unlink history · 1', exact: true }),
    ).toBeVisible()
    await page.getByLabel('Use updated sample').check()
    await button(page, 'Sync SOPs').click()
    // A changed source replaces the file picker. Wait for the committed revision.
    await expect(
      page.getByRole('heading', { name: 'Source changes · 1', exact: true }),
    ).toBeVisible()
    await expect(page.getByLabel('Sample JSON file')).toBeEnabled()
    await page.getByLabel('Sample JSON file').setInputFiles({
      name: 'demo.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({
          source: 'ticket',
          rows: [{ id: 'DEMO-T-002', title: 'Demo Review', version: 1 }],
        }),
      ),
    })
    await expect(button(page, 'Import JSON')).toBeDisabled()
    await page.getByLabel(/I confirm this file/).check()
    await button(page, 'Import JSON').click()
    await page
      .getByRole('combobox', { name: 'Ticket' })
      .selectOption('DEMO-T-002')
    await fit(page)
    await button(page, 'Members').click()
    await expect(
      page.getByRole('heading', { name: 'Workspace storage' }),
    ).toBeVisible()
    await expect(page.locator('.storage-usage dd')).toHaveText([
      '3,584 KiB',
      '256 KiB',
      '256 KiB',
    ])
    await button(page, 'Create invitation').click()
    const invitation = page.locator('section code')
    await expect(invitation).toBeVisible()
    await signUp(member, 'Join by invite', 'Test Writer')
    await member
      .getByLabel('Invitation code')
      .fill(await invitation.innerText())
    await fit(member)
    await button(member, 'Join by invite').click()
    await member.getByText('Add contribution', { exact: true }).click()
    await expect(button(member, 'Members')).toHaveCount(0)
    const title = 'Independent review example'
    await member.getByLabel('Contribution title').fill(title)
    await member.getByLabel('Source reference').fill('SOP v2 §4')
    await member
      .getByLabel('Evidence', { exact: true })
      .fill('Synthetic threshold example')
    await fit(member)
    const sibling = await context.newPage()
    await sibling.goto(url.href)
    await expect(button(sibling, 'Contributions')).toBeVisible()
    await expect(
      sibling.getByRole('table', { name: 'Matching records' }),
    ).toHaveCount(0)
    const attempts: string[] = []
    await member.route('**/api/workspace', async (route) => {
      const req = route.request()
      if (req.postDataJSON()?.action !== 'create') return route.continue()
      attempts.push(req.postData()!)
      if (attempts.length === 1)
        return route.fulfill({
          status: 409,
          headers: { 'X-Curnul-Write': 'rejected' },
          json: { ok: false, error: 'CONFLICT' },
        })
      return route.continue()
    })
    await button(member, 'Submit for review').click()
    await expect(member.getByRole('article')).toContainText(title)
    expect(attempts).toHaveLength(2)
    expect(attempts[1] === attempts[0]).toBe(true)
    expect(!!JSON.parse(attempts[0]).requestId).toBe(true)
    await member.unroute('**/api/workspace')
    await expect(button(member, 'Verify role')).toHaveCount(0)
    await expect(button(sibling, 'Open ' + title)).toBeVisible()
    await sibling.close()
    const table = member.getByRole('table', { name: 'Matching records' })
    await expect(table).toContainText(title)
    await button(member, '90 days').click()
    await fit(member)
    await button(member, '30 days').click()
    await fit(member)
    await button(member, '7 days').click()
    await button(member, 'In review').click()
    await expect(table).toContainText(title)
    await button(member, 'Open ' + title).click()
    await expect(member.getByRole('article')).toBeFocused()

    await button(page, 'Contributions').click()
    await button(page, 'Refresh').click()
    const note = page.getByLabel('Reason for changes or decline')
    await note.fill('Please check the threshold')
    await note.press('Enter')
    await expect(page.getByRole('article')).toContainText('In review')
    await note.clear()
    await button(page, 'Verify role').click()
    await button(page, 'Allow export').click()
    await expect(button(page, 'Revoke export')).toBeVisible()
    await member.reload()
    await button(member, 'Confirm credit').click()
    await button(member, 'Share credential').click()
    await expect(button(member, 'Download credential')).toBeVisible()
    await fit(member)
    await button(member, 'My profile').click()
    await expect(
      member.getByRole('heading', { name: 'Contribution activity' }),
    ).toBeVisible()
    await member.getByLabel('Verified only').check()
    await expect(member.locator('.pa-insights strong').first()).toHaveText('1')
    await fit(member)
    await member.getByLabel(/Independent review example · v1/).check()
    const waitFile = member.waitForEvent('download')
    await button(member, 'Download selected').click()
    const file = await waitFile
    expect(file.suggestedFilename()).toBe('Curnul-private.json')
    const path = await file.path()
    await button(member, 'Contributions').click()
    await button(member, 'VI').click()
    await expect(member.getByRole('article')).toContainText('Đã chia sẻ')
    await fit(member)

    // A stale mobile tab still offers the download until the server rejects it.
    await button(page, 'Members').click()
    const lock = button(page, 'Lock sharing and downloads')
    const unlock = button(page, 'Unlock sharing and downloads')
    page.once('dialog', (dialog) => dialog.dismiss())
    await lock.click()
    await expect(lock).toBeVisible()
    page.once('dialog', (dialog) => dialog.accept())
    await lock.click()
    await expect(unlock).toBeVisible()
    const downloads: string[] = []
    member.on('download', (file) => downloads.push(file.suggestedFilename()))
    const refused = member.waitForResponse(
      (r) =>
        r.url().endsWith('/api/workspace') &&
        r.request().postDataJSON()?.action === 'export',
    )
    await button(member, 'Tải chứng nhận').click()
    const denied = await refused
    expect(denied.status()).toBe(403)
    expect(await denied.json()).toEqual({ ok: false, error: 'PILOT_LOCKED' })
    await expect(member.locator('[data-pilot]')).toBeVisible()
    await expect(button(member, 'Tải chứng nhận')).toHaveCount(0)
    expect(downloads).toEqual([])
    await fit(member)
    await button(member, 'EN').click()
    await button(member, 'My profile').click()
    await expect(
      member.getByRole('heading', { name: 'Contribution activity' }),
    ).toBeVisible()
    await expect(button(member, 'Download selected')).toHaveCount(0)
    await button(page, 'Contributions').click()
    await expect(button(page, 'Allow export')).toHaveCount(0)
    await button(page, 'Members').click()
    page.once('dialog', (dialog) => dialog.accept())
    await unlock.click()
    await expect(lock).toBeVisible()
    await member.reload()
    await expect(member.getByRole('article')).toContainText(title)
    await expect(button(member, 'Download credential')).toHaveCount(0)
    await expect(button(member, 'Confirm credit')).toHaveCount(0)
    await button(page, 'Contributions').click()
    await button(page, 'Allow export').click()
    await expect(button(page, 'Revoke export')).toBeVisible()
    await member.reload()
    await expect(button(member, 'Share credential')).toBeVisible()
    await button(member, 'Share credential').click()
    await expect(button(member, 'Stop sharing')).toBeVisible()
    await button(member, 'VI').click()

    const otherTab = await member.context().newPage()
    await otherTab.goto(url.href)
    await expect(otherTab.getByRole('article')).toContainText(title)
    await button(page, 'Import samples').click()
    await page.getByRole('combobox', { name: 'Ticket' }).selectOption('T-01')
    await page.getByRole('combobox', { name: 'SOP' }).selectOption('SOP-01')
    await page.getByLabel(/I confirm both records/).check()
    await button(page, 'Link records').click()
    await expect(page.getByText('Confirmed links · 1')).toBeVisible()
    await button(page, 'Contributions').click()
    await page.getByLabel('Confirmed pair').selectOption({ index: 1 })
    await page.getByLabel('Nominee').selectOption({ label: 'Test Writer' })
    await page.getByLabel('Proposed role').selectOption('test')
    await page.getByLabel('Synthetic summary').fill('Demo workflow check')
    await button(page, 'Send nomination').click()
    await expect(page.getByText(/Awaiting response/)).toBeVisible()
    await member.reload()
    await expect(button(member, 'Accept nomination')).toBeVisible()
    await button(member, 'Accept nomination').click()
    await expect(
      member.getByRole('article').filter({
        has: member.getByRole('heading', { name: 'Demo workflow check' }),
      }),
    ).toContainText('In review')
    await fit(member)
    await button(member, 'VI').click()
    await button(member, 'Đăng xuất').click()
    for (const tab of [member, otherTab]) {
      await expect(tab.getByLabel(/Password|Mật khẩu/)).toBeVisible()
      await expect(tab.getByText(title)).toHaveCount(0)
      await expect(tab.getByText('Sandbox team')).toHaveCount(0)
    }
    await button(member, 'EN').click()
    await member.goto(new URL('/#wallet', url).href)
    await expect(member.getByLabel('Credential file')).toBeVisible()
    const requests: string[] = []
    member.on('request', (r) => requests.push(r.url()))
    await context.setOffline(true)
    await member.getByLabel('Credential file').setInputFiles(path)
    await expect(member.getByRole('heading', { name: 'Test Writer' })).toBeVisible()
    await expect(member.getByRole('listitem')).toHaveText(
      /^(Writing|Testing|Detection|Approval) · v[1-9][0-9]*$/,
    )
    await expect(member.getByText(/Unsigned sample copy/)).toBeVisible()
    await expect(member.getByText(/Curnul signature verified/)).toHaveCount(0)
    await member.getByLabel('Credential file').setInputFiles({
      name: 'unknown.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({
          format: 'curnul-receipt-v1',
          keyId: 'unknown',
          credentials: [{ name: 'Test Writer', role: 'test', version: 1 }],
          signature: 'invalid',
        }),
      ),
    })
    await expect(member.getByRole('alert')).toBeVisible()
    await expect(member.getByRole('listitem')).toHaveCount(0)
    await expect(member.getByText(/Curnul signature verified/)).toHaveCount(0)
    await expect(member.getByText('SOP v2 §4')).toHaveCount(0)
    await fit(member)
    await member.getByLabel('Credential file').setInputFiles({
      name: 'bad.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{}'),
    })
    await expect(member.getByRole('alert')).toBeVisible()
    await expect(member.getByRole('listitem')).toHaveCount(0)
    expect(requests).toEqual([])
    await context.setOffline(false)
    await button(page, 'Sign out').click()
    await expect(page.getByLabel(/Password/)).toBeVisible()
    await expect(page.locator('code')).toHaveCount(0)
  } finally {
    await context.close()
  }
})
