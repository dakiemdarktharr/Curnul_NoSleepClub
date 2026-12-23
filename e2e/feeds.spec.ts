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
  await expect(page.getByText(/Older ignored 1/).first()).toBeVisible()
  await fit()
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
  await call({
    action: 'logout',
    actorId: w.actor.id,
    sessionTag: w.sessionTag,
  })
})
