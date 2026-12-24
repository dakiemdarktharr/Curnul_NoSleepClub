import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
test.use({ trace: 'off', screenshot: 'off', video: 'off' })
test('Pulls both public samples, recovers after outage, invalidates changed links and prevents regressions', async ({
  page,
}) => {
  test.setTimeout(60000)
  const origin = 'http://127.0.0.1:4176'
  const outage = true
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true })
  async function call(data: object) {
    const response = await page.request.post(origin + '/api/workspace', {
      data,
      headers: { Origin: origin },
      maxRedirects: 0,
    })
    expect(response.ok()).toBe(true)
    return (await response.json()).workspace
  }
  async function submit(name: string, action: string, status = 200) {
    const pending = page.waitForResponse(
      (r) =>
        r.url().endsWith('/api/workspace') &&
        r.request().postDataJSON()?.action === action,
    )
    await button(name).click()
    const res = await pending
    expect(res.status()).toBe(status)
    return res.json()
  }
  async function pull(release: number, status = 200) {
    await page
      .getByRole('combobox', { name: 'Sample release' })
      .selectOption(String(release))
    page.once('dialog', (d) => d.accept())
    return submit('Pull both sources', 'pullFeeds', status)
  }
  const fit = async () =>
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
  await page.setViewportSize({ width: 375, height: 740 })
  const w = await call({
    action: 'register',
    organization: 'Demo feeds',
    password: randomUUID(),
    name: 'Sample owner',
  })
  await page.goto(origin + '/#workspace')
  await button('Import samples').click()
  if (outage) {
    expect((await pull(1, 503)).error).toBe('FEED_UNAVAILABLE')
    await expect(page.getByRole('alert')).toContainText(
      'GitHub samples unavailable',
    )
    const empty = await call({ action: 'state' })
    expect(empty.inbox.pending).toHaveLength(0)
    expect(empty.feedSync).toBeUndefined()
  }
  const first = (await pull(1)).workspace
  expect(first.inbox.pending).toHaveLength(6)
  await expect(page.getByText('Last successful pull · Release 1')).toBeVisible()
  await fit()
  await page
    .getByRole('combobox', { name: 'Ticket', exact: true })
    .selectOption('DEMO-T-801')
  await page
    .getByRole('combobox', { name: 'SOP', exact: true })
    .selectOption('DEMO-S-801')
  await page.getByLabel(/I confirm both records/).check()
  await submit('Link records', 'link')
  await expect(page.getByText('Confirmed links · 1')).toBeVisible()
  const second = (await pull(2)).workspace
  expect(second.inbox.links).toHaveLength(0)
  expect(second.inbox.history[0].reason).toBe('source_changed')
  expect(second.inbox.pending).toHaveLength(8)
  for (const source of ['ticket', 'sop'])
    expect(second.feedSync[source]).toEqual({
      added: 1,
      updated: 1,
      unchanged: 2,
      older: 0,
    })
  await expect(page.getByText('Last successful pull · Release 2')).toBeVisible()
  const replay = (await pull(2)).workspace
  expect(replay.inbox).toEqual(second.inbox)
  expect(replay.feedSync.ticket.unchanged).toBe(4)
  const old = (await pull(1)).workspace
  expect(old.inbox).toEqual(second.inbox)
  expect(old.feedSync.sop.older).toBe(1)
  await page.reload()
  await button('Import samples').click()
  await expect(page.getByText('Last successful pull · Release 1')).toBeVisible()
  const results = page.getByRole('table', { name: 'Import results' })
  await expect(
    results.getByRole('row', { name: /Older ignored/ }).getByRole('cell'),
  ).toHaveText(['1', '1'])
  const receipt = page.locator('.fr-versions')
  const versions = receipt.getByRole('table')
  const showVersions = async () => {
    if (!(await versions.isVisible())) await receipt.locator('summary').click()
  }
  await showVersions()
  const filter = receipt.getByLabel('Import outcome')
  const byId = receipt.getByRole('searchbox')
  const rowFor = (id: string) =>
    versions.getByRole('row').filter({ hasText: id })
  await expect(versions.locator('tbody tr')).toHaveCount(6)
  await filter.selectOption('older')
  await expect(versions.locator('tbody tr')).toHaveCount(2)
  await expect(rowFor('DEMO-T-801').getByRole('cell')).toHaveText(['v1', 'v2'])
  await byId.fill('demo-s-802')
  await expect(versions.locator('tbody tr')).toHaveCount(1)
  await receipt.getByLabel('Import source').selectOption('ticket')
  await expect(receipt.getByText('No matching records')).toBeVisible()
  await button('Clear filters').click()
  await expect(versions.locator('tbody tr')).toHaveCount(6)
  await fit()
  const withdrawn = (await pull(3)).workspace
  expect(withdrawn.inbox.pending).toHaveLength(6)
  expect(withdrawn.inbox.withdrawn).toHaveLength(2)
  await expect(
    page.getByRole('heading', { name: 'Withdrawn records · 2' }),
  ).toBeVisible()
  await expect(page.locator('option[value="DEMO-T-801"]')).toHaveCount(0)
  await expect(page.locator('option[value="DEMO-S-802"]')).toHaveCount(0)
  await fit()
  expect((await pull(3)).workspace.inbox).toEqual(withdrawn.inbox)
  expect((await pull(2)).workspace.inbox).toEqual(withdrawn.inbox)
  await showVersions()
  await filter.selectOption('withdrawn')
  await expect(versions.locator('tbody tr')).toHaveCount(2)
  await expect(rowFor('DEMO-T-801').getByRole('cell')).toHaveText([
    'v2',
    'v3Withdrawn',
  ])
  await expect(rowFor('DEMO-T-801')).toContainText('Older ignored')
  if (outage) {
    let writes = 0
    await page.route('**/api/workspace', async (route) => {
      if (route.request().postDataJSON()?.action !== 'pullFeeds')
        return route.continue()
      writes++
      const committed = await route.fetch()
      expect(committed.ok()).toBe(true)
      await route.fulfill({
        status: 503,
        json: { ok: false, error: 'UNAVAILABLE' },
      })
    })
    await pull(2, 503)
    await expect(page.getByRole('alert')).toContainText('Import unconfirmed')
    await expect(
      page.getByText('Last successful pull · Release 2'),
    ).toBeVisible()
    expect(writes).toBe(1)
  }
  await page.unrouteAll({ behavior: 'wait' })
  const beforePages = await call({ action: 'state' })
  // The preview server fails SOP page 2 on both attempts. No earlier page may commit.
  expect((await pull(4, 503)).error).toBe('FEED_UNAVAILABLE')
  await expect(page.getByRole('alert')).toContainText(
    'GitHub samples unavailable',
  )
  const interrupted = await call({ action: 'state' })
  expect(interrupted.inbox).toEqual(beforePages.inbox)
  expect(interrupted.feedSync).toEqual(beforePages.feedSync)
  const paged = (await pull(4)).workspace
  await expect(page.getByText('Last successful pull · Release 4')).toBeVisible()
  await expect(page.getByText(/4 pages imported/)).toBeVisible()
  await expect(
    page.getByText(
      '2 pages per source × 12 rows · 48 total · 46 active · 2 withdrawn',
    ),
  ).toBeVisible()
  await expect(
    results.getByRole('row', { name: /Added/ }).getByRole('cell'),
  ).toHaveText(['20', '20'])
  expect(paged.inbox.pending).toHaveLength(46)
  expect(paged.inbox.withdrawn).toEqual(withdrawn.inbox.withdrawn)
  for (const source of ['ticket', 'sop']) {
    expect(paged.feedSync[source]).toEqual({
      added: 20,
      updated: 0,
      unchanged: 4,
      older: 0,
    })
    const prefix = source === 'ticket' ? 'DEMO-T-' : 'DEMO-S-'
    await expect(page.locator(`option[value="${prefix}824"]`)).toHaveCount(1)
  }
  await expect(page.locator('option[value="DEMO-T-801"]')).toHaveCount(0)
  await expect(page.locator('option[value="DEMO-S-802"]')).toHaveCount(0)
  await fit()
  await showVersions()
  await expect(versions.locator('tbody tr')).toHaveCount(48)
  await expect(rowFor('DEMO-S-802').getByRole('cell')).toHaveText([
    'v3Withdrawn',
    'v3Withdrawn',
  ])
  await filter.selectOption('added')
  await receipt.getByLabel('Import source').selectOption('sop')
  await expect(versions.locator('tbody tr')).toHaveCount(20)
  for (const width of [320, 375, 1220]) {
    await page.setViewportSize({ width, height: 780 })
    await fit()
    expect(
      await receipt
        .locator('.fr-viewport')
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true)
  }
  await page.setViewportSize({ width: 375, height: 740 })
  const repeated = (await pull(4)).workspace
  await showVersions()
  await expect(versions.locator('tbody tr')).toHaveCount(48)
  expect(repeated.inbox).toEqual(paged.inbox)
  for (const source of ['ticket', 'sop'])
    expect(repeated.feedSync[source]).toEqual({
      added: 0,
      updated: 0,
      unchanged: 24,
      older: 0,
    })
  const observer = await page.context().newPage()
  await observer.goto(origin + '/#workspace')
  await observer
    .getByRole('button', { name: 'Import samples', exact: true })
    .click()
  const observerReceipt = observer.locator('.fr-versions')
  await observerReceipt.locator('summary').click()
  await observerReceipt
    .getByRole('button', { name: 'Compare with inbox' })
    .click()
  await expect(
    observerReceipt.locator('.fr-grid [data-delta=same]'),
  ).toHaveCount(48)
  await page.getByLabel('Sample JSON file').setInputFiles({
    name: 'withdraw.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        source: 'ticket',
        rows: [{ id: 'DEMO-T-803', version: 4, withdrawn: true }],
      }),
    ),
  })
  await expect(page.getByText('Withdraw record', { exact: true })).toBeVisible()
  await page.getByLabel(/I confirm this file/).check()
  page.once('dialog', (d) => d.dismiss())
  await button('Import JSON').click()
  expect((await call({ action: 'state' })).inbox.withdrawn).toHaveLength(2)
  page.once('dialog', (d) => d.accept())
  const local = await submit('Import JSON', 'import')
  expect(local.workspace.inbox.withdrawn).toHaveLength(3)
  await expect(
    observerReceipt.locator('.fr-grid [data-delta=retired]'),
  ).toHaveCount(1)
  await expect(
    observerReceipt.getByRole('row').filter({ hasText: 'DEMO-T-803' }),
  ).toContainText('v4Withdrawn')
  await observer.close()
  await showVersions()
  await filter.selectOption('withdrawn')
  await expect(versions.locator('tbody tr')).toHaveCount(2)
  await expect(rowFor('DEMO-T-803')).toHaveCount(0)
  await button('Compare with inbox').click()
  await expect(receipt.locator('.fr-grid i')).toHaveCount(48)
  await expect(receipt.locator('.fr-grid [data-delta="retired"]')).toHaveCount(
    1,
  )
  await receipt.getByRole('button', { name: /1 Newly withdrawn/ }).click()
  await expect(versions.locator('tbody tr')).toHaveCount(1)
  await expect(rowFor('DEMO-T-803').getByRole('cell')).toHaveText([
    'v1',
    'v4Withdrawn',
  ])
  for (const width of [320, 375, 1220]) {
    await page.setViewportSize({ width, height: 780 })
    await fit()
    expect(
      await receipt
        .locator('.fr-viewport')
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true)
  }
  await button('Import receipt').click()
  await expect(rowFor('DEMO-T-803').getByRole('cell')).toHaveText(['v1', 'v1'])
  await fit()
  await call({
    action: 'logout',
    actorId: w.actor.id,
    sessionTag: w.sessionTag,
  })
})
