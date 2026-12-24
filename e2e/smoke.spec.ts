import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true })
const marker = 'QA-PRIVATE-04'
const errorsByPage = new WeakMap<Page, string[]>()

test.beforeEach(async ({ page, baseURL }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.route('**/*', (route) => {
    const request = route.request()
    if (
      new URL(request.url()).origin !== baseURL ||
      request.url().includes(marker) ||
      request.postData()?.includes(marker)
    ) {
      errors.push('Unexpected outbound request or exposed marker')
      return route.abort()
    }
    return route.continue()
  })
  errorsByPage.set(page, errors)
  await page.goto('/#demo/company')
  await expect(
    page.getByRole('heading', { name: 'Team overview' }),
  ).toBeVisible()
})

test.afterEach(async ({ page }) => {
  expect(errorsByPage.get(page)).toEqual([])
})

test('Overview calendar supports keyboard navigation and day filtering', async ({
  page,
}) => {
  await expect(page.locator('.stat b')).toHaveText(['895', '892', '3', '5'])
  await page.getByRole('button', { name: /^2026-12-23/ }).press('ArrowDown')
  const today = page.getByRole('button', { name: /^2026-12-24/ })
  await expect(today).toBeFocused()
  await today.press('Enter')
  await expect(page.locator('input[type=date]')).toHaveValue('2026-12-24')
  await expect(page.locator('.record')).toHaveCount(6)
})

test('Sensitive input, independent review, persistence, minimal export and reset', async ({
  page,
}) => {
  await button(page, 'Add contribution').click()
  const title = page.getByPlaceholder('What changed?')
  await title.fill('sample@example.invalid')
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(button(page, 'Submit for review')).toBeDisabled()
  await title.fill(marker)
  await button(page, 'Submit for review').click()
  const row = page.locator('.record').filter({ hasText: marker })
  await row.click()
  const verify = button(page, 'Verify role')
  await expect(verify).toBeDisabled()
  await page.getByLabel('Reviewer', { exact: true }).selectOption('Duy')
  const note = page.getByPlaceholder(/Optional/)
  await note.fill('customer 1234567')
  await expect(button(page, 'Request changes')).toBeDisabled()
  await page.keyboard.press('Control+k')
  await expect(note).toBeVisible()
  await note.clear()
  await verify.click()
  await page.reload()
  const saved = page.getByRole('row').filter({ hasText: marker })
  await expect(saved).toContainText('Verified')
  await saved.getByRole('button', { name: marker, exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText(
    'Simulated reviewer · Duy',
  )
  await page.keyboard.press('Escape')
  await button(page, 'Profile').click()
  const download = page.waitForEvent('download')
  await button(page, 'Export sample role').click()
  const data = await readFile(await (await download).path(), 'utf8')
  expect(data).toContain('DEMO ONLY')
  expect(data).toContain('OUT-01')
  expect(data).not.toContain(marker)
  await page.keyboard.press('Escape')
  await button(page, 'Settings').click()
  await button(page, 'Reset demo').click()
  await button(page, 'Restore demo').click()
  await page.reload()
  await expect(page.locator('.stat b')).toHaveText(['895', '892', '3', '5'])
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    marker,
  )
})

test('A corrupt saved row cannot break the overview', async ({ page }) => {
  await page.evaluate(() =>
    localStorage.setItem(
      'curnul.demo.v1',
      JSON.stringify({ added: [{ id: 'broken' }], patch: {} }),
    ),
  )
  await page.reload()
  await expect(page.locator('.stat b')).toHaveText(['895', '892', '3', '5'])
})

test('T4 / T6: threshold, uncertain sources and late approvals', async ({
  page,
}) => {
  await button(page, 'Change analysis').click()
  await expect(page.locator('tbody td')).toHaveText([
    '49.999.999',
    'Not required',
    'Not required',
    'Unchanged',
    '50.000.000',
    'Required',
    'Not required',
    'Changed',
    '50.000.001',
    'Required',
    'Required',
    'Unchanged',
  ])
  for (const mode of ['ocr', 'exception']) {
    await page.getByLabel('Scenario').selectOption(mode)
    await expect(page.getByText(/Manual review required/)).toBeVisible()
  }
  await page.getByLabel('Scenario').selectOption('typo')
  await expect(page.getByText('No change to the approval rule.')).toBeVisible()
  for (const vote of ['Receive late v2 vote', 'Try expired authority']) {
    await button(page, vote).click()
    await expect(
      page.locator('.labs-line').filter({ hasText: '§4' }),
    ).toContainText('Review reopened')
    await expect(
      page.locator('.labs-line').filter({ hasText: '§5' }),
    ).toContainText('Approved')
  }
  await button(page, 'Simulate valid v3 votes').click()
  await expect(
    page.locator('.labs-line').filter({ hasText: 'Approved' }),
  ).toHaveCount(2)
})

test('T5: replay, correction and explicit evidence link', async ({ page }) => {
  await button(page, 'Contribution map').click()
  await button(page, 'Replay events').click()
  const totals = page.locator('.labs-flow b')
  await expect(totals).toHaveText([
    '16 received',
    '8 unique events',
    '1 outcome',
  ])
  await expect(page.locator('.labs-chip')).toHaveCount(4)
  await button(page, '+ OUT-02').click()
  await button(page, 'Correct role').click()
  await expect(totals).toHaveText([
    '17 received',
    '9 unique events',
    '2 outcomes',
  ])
  await button(page, 'Approve as Duy').click()
  await expect(totals).toHaveText([
    '18 received',
    '10 unique events',
    '2 outcomes',
  ])
})

test('J01: reserve reviewer restores coverage', async ({ page }) => {
  await button(page, 'Coverage simulator').click()
  await expect(page.getByText(/No eligible person for Approve/)).toBeVisible()
  await page.getByLabel('Add Hà as backup').check()
  await expect(page.getByText(/All steps covered/)).toBeVisible()
  await page.getByLabel('Add Hà as backup').uncheck()
  await page.getByLabel(/Amount \(VND\)/).fill('49999999')
  await expect(page.getByText(/All steps covered/)).toBeVisible()
  await page.getByLabel('Check and approve at the same time').check()
  await expect(page.getByText(/Short by one person/)).toBeVisible()
})

test('K: distinguish missing reviewers from incomplete data', async ({
  page,
}) => {
  await button(page, 'Coverage simulator').click()
  const scenario = page.getByLabel('Capacity scenario')
  await expect(page.getByText('Uncovered slots · 1')).toBeVisible()
  for (const choice of ['missing', 'stale', 'cutoff', 'mixed']) {
    await scenario.selectOption(choice)
    await expect(page.getByText(/Cannot conclude/)).toBeVisible()
  }
  await expect(
    page.getByText('Reload all pages from one roster version.'),
  ).toBeVisible()
  await scenario.selectOption('adjacent')
  await expect(page.getByText('Both steps can be covered')).toBeVisible()
})

test('Blockers: old votes remain historical and a cycle stays blocked', async ({
  page,
}) => {
  await button(page, 'Blockers').click()
  await expect(page.getByText('6/7 blocked', { exact: false })).toBeVisible()
  await button(page, 'Receive late v2 vote').click()
  await button(page, 'Try old authority').click()
  await expect(page.getByText('History only', { exact: true })).toHaveCount(2)
  await expect(page.getByText(/Awaiting approval for SOP v3/)).toBeVisible()
  await button(page, 'Approve v3 as Bình').click()
  await expect(page.getByText('4/7 blocked', { exact: false })).toBeVisible()
  await button(page, 'Complete OPS-42').click()
  await expect(page.getByText('3/7 blocked', { exact: false })).toBeVisible()
  await expect(page.getByText('Accepted', { exact: true })).toHaveCount(1)
  await button(page, 'Assign to Hà').click()
  await expect(page.getByText('2/7 blocked', { exact: false })).toBeVisible()
  await expect(page.getByText('Assigned to Hà', { exact: true })).toBeVisible()
  await page
    .getByRole('combobox', { name: /Transfer amount/ })
    .selectOption('50000001')
  await expect(
    page.getByText('No eligible reviewer', { exact: true }),
  ).toBeVisible()
  await expect(button(page, 'Assign to Hà')).toHaveCount(0)
  await page.getByRole('combobox', { name: /Ticket/ }).selectOption('OPS-45')
  await expect(page.getByText(/Circular dependency/)).toBeVisible()
})

for (const [width, height] of [
  [375, 667],
  [768, 1024],
]) {
  test('Vietnamese navigation fits ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height })
    await button(page, 'VI').click()
    await expect(page.locator('html')).toHaveAttribute('lang', 'vi')
    for (const section of [
      'Tổng quan',
      'Phân tích thay đổi',
      'Bản đồ đóng góp',
      'Mô phỏng nhân sự',
      'Điểm nghẽn',
    ]) {
      await button(page, 'Menu').click()
      await button(page, section).click()
      await expect(page.locator('h1')).toContainText(section)
      await expect(button(page, 'EN')).toBeInViewport({ ratio: 0.95 })
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        section,
      ).toBeLessThanOrEqual(width)
      expect((await page.locator('main').boundingBox())!.x).toBe(0)
    }
  })
}

test('Dashboard reconciles visible chart totals and lets readers inspect time, group and day', async ({
  page,
}) => {
  const charts = page.locator('.dash-grid')
  const totals = async () =>
    (await charts.locator('.mix-legend strong').allTextContents()).reduce(
      (n, v) => n + Number(v),
      0,
    )
  expect(await totals()).toBe(895)
  await page.getByLabel('Group by', { exact: true }).selectOption('1')
  expect(await totals()).toBe(895)
  await expect(charts.locator('.mix-legend button')).toHaveCount(5)
  await expect(charts.locator('.volume-plot button')).toHaveCount(53)
  await button(page, 'Monthly').click()
  const bars = charts.locator('.volume-plot button')
  await expect(bars).toHaveCount(12)
  expect(
    await bars.evaluateAll((nodes) =>
      nodes.reduce(
        (sum, n) => sum + Number(n.getAttribute('aria-label')!.split(' · ')[1]),
        0,
      ),
    ),
  ).toBe(895)
  await bars.first().focus()
  await page.keyboard.press('ArrowRight')
  await expect(bars.nth(1)).toBeFocused()
  const tooltip = charts.locator('.volume-plot output')
  await expect(tooltip).toContainText('Feb')
  // Focus scroll can dispatch mouseover without user pointer motion.
  await bars.last().dispatchEvent('mouseover')
  await expect(tooltip).toContainText('Feb')
  await bars.last().hover()
  await expect(tooltip).toContainText('Dec')
  await page.mouse.move(0, 0)
  await expect(tooltip).toContainText('Feb')
  await expect(charts.locator('.recent-table tbody tr')).toHaveCount(5)
  for (const width of [1440, 1024, 768, 375, 320]) {
    await page.setViewportSize({ width, height: 780 })
    for (const mode of ['2D', '3D']) {
      await button(page, mode).click()
      await expect(button(page, mode)).toHaveAttribute('aria-pressed', 'true')
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true)
    }
  }
  await button(page, '2D').click()
  await page.getByRole('button', { name: /^2026-12-23/ }).press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page.locator('.record')).toHaveCount(6)
})

test('Team flow and matrix reconcile with verified records', async ({
  page,
}) => {
  await page.locator('.stats button').last().click()
  const monthly = await page.locator('.month-strip title').allTextContents()
  expect(monthly.length).toBe(60)
  expect(
    monthly.reduce((n, label) => n + Number(label.split(' · ')[1]), 0),
  ).toBe(892)
  const chart = page.locator('.team-flow')
  const side = chart.locator('.flow-side')
  const values = async (i: number) =>
    (await side.nth(i).locator('b').allTextContents()).map(Number)
  const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0)
  expect(sum(await values(0))).toBe(892)
  expect(sum(await values(1))).toBe(892)
  await side.first().locator('button').first().press('Enter')
  const split = await values(1)
  expect(sum(split)).toBe(229)
  await button(page, 'Table').click()
  await expect(chart.locator('tbody tr').first().locator('td')).toHaveText(
    [...split, 229].map(String),
  )
  await chart.locator('select').selectOption('An')
  await expect(chart.locator('tfoot td').last()).toHaveText('169')
  await page.setViewportSize({ width: 320, height: 740 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  )
  await button(page, 'Flow').click()
  expect(sum(await values(1))).toBe(169)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  )
})

test('Activity filters the ledger by workstream and keeps monthly totals scoped to search', async ({
  page,
}) => {
  await page.locator('.stats button').first().click()
  const cards = page.locator('.pulse button')
  await expect(cards.locator('b')).toHaveText(['230', '229', '220', '216'])
  await cards.nth(1).click()
  await expect(cards.nth(1)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.ledger-list .record')).toHaveCount(12)
  expect(
    await page
      .locator('.ledger-list .record')
      .evaluateAll((rows) =>
        rows.every((row) => row.textContent?.includes('Payments')),
      ),
  ).toBeTruthy()
  await page.getByPlaceholder('Find contributions').fill('unmatched-query')
  await expect(cards.locator('b')).toHaveText(['0', '0', '0', '0'])
  await page.getByLabel('Reset filters').click()
  await expect(cards.nth(1)).toHaveAttribute('aria-pressed', 'false')
  await page.setViewportSize({ width: 320, height: 740 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  )
})

test('Review counts reflect the selected workstream even when empty', async ({
  page,
}) => {
  await page.locator('.stats button').nth(2).click()
  const payments = page.locator('.pulse button').nth(1)
  await payments.click()
  await expect(page.getByText('0 / 3 In review', { exact: true })).toBeVisible()
  await expect(page.locator('.ledger-list .record')).toHaveCount(0)
  await payments.click()
  await expect(page.locator('.ledger-list .record')).toHaveCount(3)
})

test('Flow reconciles both directions and recent rows can be sorted', async ({
  page,
}) => {
  await button(page, 'Flow').click()
  const flow = page.locator('.contribution-flow')
  const total = async (side: string) =>
    (await flow.locator('.' + side + ' strong').allTextContents()).reduce(
      (a, b) => a + Number(b),
      0,
    )
  expect(await total('role')).toBe(895)
  expect(await total('stream')).toBe(895)
  await flow.locator('.stream button').first().click()
  expect(await total('role')).toBe(230)
  await flow.locator('.role button').last().click()
  expect(await total('stream')).toBe(1)
  await page.keyboard.press('Escape')
  expect(await total('stream')).toBe(895)
  await button(page, 'Weekly').click()
  await expect(page.locator('.volume-plot button')).toHaveCount(53)
  const table = page.locator('.recent-table')
  const col = table.locator('th').first()
  const titles = () =>
    table.locator('tbody td:first-child button').allTextContents()
  const sorted = (await titles()).sort((a, b) => a.localeCompare(b, 'en'))
  await col.getByRole('button').click()
  expect(await titles()).toEqual(sorted)
  await col.getByRole('button').click()
  await expect(col).toHaveAttribute('aria-sort', 'descending')
  expect(await titles()).toEqual(sorted.reverse())
})
