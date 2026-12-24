import { test, expect, type Page } from '@playwright/test'

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true })
test('Gia Bình has a personal calendar, isolated projects, private groups and a managed team', async ({
  page,
}) => {
  const outbound: string[] = []
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (req) => {
    if (req.url().includes('/api/')) outbound.push(req.url())
  })
  await page.goto('/')
  await expect(page.locator('h1')).toHaveText('Gia Bình')
  const total = page.locator('.calendar-facts dd').first()
  await expect(total).toHaveText('224')
  await page.getByLabel('Filter by space').selectOption('folio')
  await expect(total).toHaveText('16')
  await page.getByRole('button', { name: /^2026-12-24/ }).press('Enter')
  await expect(page.locator('.my-entry')).toHaveCount(1)
  await page.locator('.my-entry').click()
  await button(page, 'Open Folio').click()
  await expect(page.locator('h1')).toHaveText('Folio')
  const add = async (title: string) => {
    await button(page, 'Add contribution').click()
    await page.getByLabel('Title', { exact: true }).fill(title)
    await button(page, 'Save').click()
    await expect(page.locator('.sd-row').first()).toContainText(title)
  }
  const marker = 'Personal photo layout'
  await add(marker)
  await expect(page.locator('.sd-row').first()).toContainText('Personal')
  await page.reload()
  await expect(total).toHaveText('17')
  await button(page, 'Atlas').click()
  await expect(page.locator('h1')).toHaveText('Atlas')
  await expect(page.locator('body')).not.toContainText(marker)
  await button(page, 'Pixel Studio').click()
  await expect(page.locator('.sd-members button')).toHaveCount(4)
  await button(page, 'Lan Chi').click()
  await expect(page.locator('.sd-row').first()).toContainText('Lan Chi')
  await add('Group design review')
  await expect(page.locator('.sd-row').first()).toContainText('In review')
  await button(page, 'NoSleep Club').click()
  await expect(page.locator('.sd-members button')).toHaveCount(5)
  await expect(page.locator('body')).not.toContainText('Group design review')
  await button(page, 'My overview').click()
  await expect(total).toHaveText('226')
  await page.locator('.manage-card').click()
  await expect(page.locator('.manager-chip')).toContainText('Manager')
  await expect(page.locator('.stat b')).toHaveText(['895', '892', '3', '5'])
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Search by title, ID or person').fill(marker)
  await expect(page.locator('dialog .record')).toHaveCount(0)
  await page.keyboard.press('Escape')
  const row = page
    .locator('.queue-panel .record')
    .filter({ hasText: 'Resolved duplicate' })
  await row.click()
  const picker = page.getByLabel('Assign reviewer')
  await expect(picker.locator('option[value=An]')).toHaveCount(0)
  await picker.selectOption('Chi')
  await button(page, 'Save assignment').click()
  await expect(row).toContainText('Reviewer · Lan Chi')
  await page.reload()
  await expect(row).toContainText('Reviewer · Lan Chi')
  await row.click()
  await expect(button(page, 'Verify role')).toHaveCount(0)
  await picker.selectOption('')
  await button(page, 'Save assignment').click()
  await row.click()
  await button(page, 'Verify role').click()
  await expect(page.locator('.stat b')).toHaveText(['895', '893', '2', '5'])
  await button(page, 'My spaces').click()
  await expect(page.locator('.manage-card')).toContainText('2')
  await button(page, 'Folio').click()
  await button(page, 'Reset demo').click()
  await button(page, 'Confirm reset').click()
  await expect(total).toHaveText('16')
  await button(page, 'Pixel Studio').click()
  await expect(page.locator('.sd-list')).toContainText('Group design review')
  expect(outbound).toEqual([])
  expect(errors).toEqual([])
})
test('Vietnamese account retains navigation at narrow widths', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 760 })
  await page.goto('/')
  await button(page, 'VI').click()
  for (const name of [
    'Folio',
    'Atlas',
    'Pixel Studio',
    'NoSleep Club',
    'Northstar Bank',
  ]) {
    await button(page, 'Menu').click()
    await button(page, name).click()
    await expect(page.locator('h1')).toHaveText(
      name === 'Northstar Bank' ? 'Tổng quan nhóm' : name,
    )
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320)
    if (name !== 'Northstar Bank') await page.locator('.acct-back').click()
  }
  await button(page, 'Menu').click()
  await button(page, 'Không gian của tôi').click()
  await expect(page.locator('h1')).toHaveText('Gia Bình')
  await expect(button(page, 'EN')).toBeVisible()
})

test('A second company tab refreshes its stale review before making another assignment', async ({
  page,
  context,
}) => {
  const peer = await context.newPage()
  for (const p of [page, peer]) {
    await p.goto('/#demo/company')
    await p
      .locator('.queue-panel .record')
      .nth(p === page ? 1 : 2)
      .click()
    await p.getByLabel('Assign reviewer').selectOption('Chi')
  }
  await button(page, 'Save assignment').click()
  await expect(peer.getByRole('dialog')).toHaveCount(0)
  await expect(peer.locator('.queue-panel')).toContainText('Reviewer · Lan Chi')
  await peer.locator('.queue-panel .record').nth(2).click()
  await peer.getByLabel('Assign reviewer').selectOption('Chi')
  await button(peer, 'Save assignment').click()
  await expect(
    page
      .locator('.queue-panel .record')
      .filter({ hasText: 'Reviewer · Lan Chi' }),
  ).toHaveCount(2)
  await page.reload()
  await expect(
    page
      .locator('.queue-panel .record')
      .filter({ hasText: 'Reviewer · Lan Chi' }),
  ).toHaveCount(2)
})

test('Resetting a project closes removed activity details in other tabs', async ({
  page,
  context,
}) => {
  const other = await context.newPage()
  await other.goto('/#demo/folio')
  await button(other, 'Add contribution').click()
  await other.getByLabel('Title', { exact: true }).fill('Demo print proof')
  await button(other, 'Save').click()
  await expect(other.locator('.sd-list')).toContainText('Demo print proof')
  await page.goto('/')
  await page
    .locator('.my-entry')
    .filter({ hasText: 'Demo print proof' })
    .click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await button(other, 'Reset demo').click()
  await button(other, 'Confirm reset').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.my-ledger')).not.toContainText('Demo print proof')
})
