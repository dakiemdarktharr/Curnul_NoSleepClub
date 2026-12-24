import { expect, test, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'

test.use({ trace: 'off', screenshot: 'off', video: 'off' })
test('90-day comparison is owner-only and preserves a stale draft across sibling saves', async ({
  page,
  browser,
}) => {
  test.setTimeout(60000)
  const origin = 'http://127.0.0.1:43180'
  const member = await browser.newPage()
  const sibling = await page.context().newPage()
  const btn = (p: Page, name: string) =>
    p.getByRole('button', { name, exact: true })
  async function call(p: Page, data: object, status = 200) {
    const r = await p.request.post(origin + '/api/workspace', {
      headers: { Origin: origin },
      data,
      maxRedirects: 0,
    })
    expect(r.status()).toBe(status)
    return r.json()
  }
  try {
    const { workspace: w } = await call(page, {
      action: 'register',
      organization: 'Synthetic costs',
      name: 'Demo owner',
      password: randomUUID(),
    })
    const owner = { actorId: w.actor.id, sessionTag: w.sessionTag }
    const { invite } = await call(page, {
      action: 'invite',
      role: 'member',
      ...owner,
    })
    const { workspace: m } = await call(member, {
      action: 'join',
      name: 'Demo writer',
      invite,
      password: randomUUID(),
    })
    const other = { actorId: m.actor.id, sessionTag: m.sessionTag }
    await page.setViewportSize({ width: 375, height: 760 })
    for (const p of [page, sibling]) {
      await p.goto(origin + '/#workspace')
      await btn(p, '90-day costs').click()
      await expect(btn(p, 'Save scenario')).toBeDisabled()
      await btn(p, 'Load synthetic example').click()
    }
    await expect(page.locator('.cc-chart b')).toHaveText(['14,970,000', '15,220,000'])
    const fraction = await page.locator('.cc-chart i span').first().evaluate(
      (segment) => parseFloat((segment as HTMLElement).style.width) / 100,
    )
    expect(fraction).toBeCloseTo(11520000 / 14970000, 4)
    await expect(page.locator('.cc-help p').first()).toBeHidden()
    await page.locator('.cc-help summary').click()
    await expect(page.locator('.cc-help p').first()).toBeVisible()
    const cases = sibling.getByLabel('Cases in 90 days', { exact: true })
    await cases.fill('222')
    await btn(page, 'Save scenario').click()
    await expect(btn(page, 'Load revision 1')).toBeVisible()
    await expect(btn(sibling, 'Keep draft')).toBeVisible()
    await expect(cases).toHaveValue('222')
    await expect(btn(sibling, 'Save scenario')).toBeDisabled()
    const first = (await call(page, { action: 'costs', ...owner })).workspace
      .costHistory[0]
    const retry = {
      action: 'saveCosts',
      revision: 0,
      scenario: first.scenario,
      ...owner,
    }
    const { workspace: replayed } = await call(page, retry)
    expect(replayed.costHistory).toEqual([first])
    expect(
      replayed.audit.filter(
        (e: { action: string }) => e.action === 'saveCosts',
      ),
    ).toHaveLength(1)
    await call(
      page,
      { ...retry, scenario: { ...first.scenario, cases: 223 } },
      409,
    )
    await call(member, { action: 'costs', ...other }, 403)
    await call(member, { ...retry, ...other }, 403)
    expect(
      (await call(member, { action: 'state' })).workspace.costHistory,
    ).toBeUndefined()
    await expect(
      sibling.getByRole('table', { name: 'Revision differences' }),
    ).toContainText('222')
    await btn(sibling, 'Keep draft').click()
    await btn(sibling, 'Save scenario').click()
    await expect(btn(page, 'Load revision 2')).toBeVisible()
    await expect(
      page.getByLabel('Cases in 90 days', { exact: true }),
    ).toHaveValue('222')
    await btn(page, 'Load revision 1').click()
    await expect(
      page.getByLabel('Cases in 90 days', { exact: true }),
    ).toHaveValue(String(first.scenario.cases))
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    expect(
      (await call(page, { action: 'state' })).workspace.costHistory,
    ).toBeUndefined()
    // A different device commits without a BroadcastChannel signal.
    await call(page, {
      ...retry,
      revision: 2,
      scenario: { ...first.scenario, cases: 444 },
    })
    await btn(page, 'Save scenario').click()
    await expect(
      page.getByRole('table', { name: 'Revision differences' }),
    ).toContainText('444')
    await expect(page.getByText(/Scenario changed/)).toBeVisible()
    await btn(page, 'Keep draft').click()
    let saves = 0
    await page.route('**/api/workspace', async (route) => {
      if (route.request().postDataJSON().action !== 'saveCosts')
        return route.continue()
      saves++
      const committed = await route.fetch()
      expect(committed.status()).toBe(200)
      await route.abort('failed')
    })
    await btn(page, 'Save scenario').click()
    await expect(page.getByText('Matches saved revision 4')).toBeVisible()
    await expect(btn(page, 'Save scenario')).toBeDisabled()
    expect(saves).toBe(1)
    expect(
      (await call(page, { action: 'costs', ...owner })).workspace.costHistory,
    ).toHaveLength(4)
  } finally {
    await member.close()
    await sibling.close()
  }
})
