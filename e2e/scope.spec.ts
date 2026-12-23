import { expect, test, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
const button = (p: Page, name: string) =>
  p.getByRole('button', { name, exact: true })
test.use({ trace: 'off', screenshot: 'off' })
test('Only assigned reviewer sees the item and a stale decision clears it', async ({
  browser,
  page,
  baseURL,
}) => {
  const origin = 'http://127.0.0.1:4173'
  expect(baseURL).toBe(origin)
  const peer = await browser.newPage({
    locale: 'en-US',
    viewport: { width: 375, height: 740 },
  })
  async function call(p: Page, data: object) {
    const r = await p.request.post(origin + '/api/workspace', {
      data,
      headers: { Origin: origin },
      maxRedirects: 0,
    })
    expect(r.ok()).toBeTruthy()
    return r.json()
  }
  try {
    const { workspace: w } = await call(page, {
      action: 'register',
      name: 'Demo Owner',
      organization: 'Demo Assignment',
      password: randomUUID(),
    })
    const owner = { actorId: w.actor.id, sessionTag: w.sessionTag }
    const { invite } = await call(page, {
      ...owner,
      action: 'invite',
      role: 'reviewer',
    })
    await call(peer, {
      action: 'join',
      name: 'Demo Peer',
      password: randomUUID(),
      invite,
    })
    const title = 'Assigned demo item'
    await call(page, {
      ...owner,
      action: 'create',
      title,
      source: 'Example 02',
      role: 'write',
      evidence: 'Synthetic only',
    })
    await page.setViewportSize({ width: 375, height: 740 })
    for (const p of [page, peer]) await p.goto(origin + '/#workspace')
    await expect(button(peer, 'Refresh')).toBeVisible()
    await expect(
      peer.getByRole('article').filter({ hasText: title }),
    ).toHaveCount(0)
    await page
      .getByRole('combobox', { name: 'Assign reviewer' })
      .selectOption({ label: 'Demo Peer' })
    await button(page, 'Save assignment').click()
    await expect(button(page, 'Clear assignment')).toBeVisible()
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    await button(peer, 'Refresh').click()
    await expect(peer.getByRole('article')).toContainText(title)
    await button(page, 'Clear assignment').click()
    await expect(button(page, 'Save assignment')).toBeVisible()
    await button(peer, 'Verify role').click()
    await expect(
      peer.getByRole('article').filter({ hasText: title }),
    ).toHaveCount(0)
    const result = await call(page, { action: 'state' })
    expect(result.workspace.items[0].state).toBe('pending')
  } finally {
    await peer.close()
  }
})
