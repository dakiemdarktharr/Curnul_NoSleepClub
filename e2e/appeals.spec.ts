import { test, expect, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'

test.use({ trace: 'off', screenshot: 'off', video: 'off' })
test('Member appeals a rejection and a different reviewer decides the original version', async ({
  browser,
  page,
}) => {
  test.setTimeout(60000)
  const origin = 'http://127.0.0.1:4180'
  const writer = await browser.newPage({
    locale: 'en-US',
    viewport: { width: 375, height: 780 },
  })
  const peer = await browser.newPage({ locale: 'en-US' })
  const button = (p: Page, name: string) =>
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
      organization: 'Appeal drill',
      name: 'Demo owner',
      password: randomUUID(),
    })
    const owner = { actorId: w.actor.id, sessionTag: w.sessionTag }
    const join = async (p: Page, role: string, name: string) => {
      const { invite } = await call(page, { action: 'invite', role, ...owner })
      const { workspace } = await call(p, {
        action: 'join',
        name,
        password: randomUUID(),
        invite,
      })
      return { actorId: workspace.actor.id, sessionTag: workspace.sessionTag }
    }
    const member = await join(writer, 'member', 'Demo writer')
    await join(peer, 'reviewer', 'Demo peer')
    const { workspace: created } = await call(writer, {
      action: 'create',
      title: 'Check settlement approval',
      source: 'Demo procedure',
      role: 'test',
      evidence: 'Demo boundary case',
      ...member,
    })
    const ref = { id: created.items[0].id, version: 1 }
    await call(page, { action: 'decline', revision: 1, ...ref, ...owner })
    await writer.goto(origin + '/#workspace')
    const submit = button(writer, 'Request independent review')
    await expect(submit).toBeDisabled()
    await writer
      .getByRole('combobox', { name: 'Appeal reason' })
      .selectOption('evidence')
    await submit.click()
    await expect(
      writer.getByText('Appeal pending', { exact: true }),
    ).toBeVisible()
    expect(
      await writer.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    await page.goto(origin + '/#workspace')
    await expect(
      page.getByText('Appeal pending', { exact: true }),
    ).toBeVisible()
    await expect(button(page, 'Verify role')).toHaveCount(0)
    await call(page, { ...ref, ...owner, action: 'verify', revision: 3 }, 403)
    await page
      .getByLabel('Assign reviewer')
      .selectOption({ label: 'Demo peer' })
    await button(page, 'Save assignment').click()
    await expect(button(page, 'Clear assignment')).toBeVisible()
    await peer.goto(origin + '/#workspace')
    await button(peer, 'Verify role').click()
    await expect(peer.getByRole('article')).toContainText('Verified')
    await writer.reload()
    await expect(writer.getByRole('article')).toContainText('Verified')
    await expect(submit).toHaveCount(0)
    const { workspace: final } = await call(writer, { action: 'state' })
    expect(
      final.items[0].history.map((event: { action: string }) => event.action),
    ).toEqual(['create', 'decline', 'appeal', 'assignReviewer', 'verify'])
    expect(final.items[0]).toMatchObject({
      version: 1,
      confirmed: false,
      granted: false,
      shared: false,
    })
    await page.reload()
    await expect(button(page, 'Allow export')).toBeVisible()
    await expect(button(page, 'Request changes')).toHaveCount(0)
  } finally {
    await writer.close()
    await peer.close()
  }
})
