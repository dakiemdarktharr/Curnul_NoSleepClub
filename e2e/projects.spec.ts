import { expect, test, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
const button = (p: Page, name: string) =>
  p.getByRole('button', { name, exact: true })
test.use({ trace: 'off', screenshot: 'off' })
test('Private project membership limits what the author sees after removal', async ({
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
    const res = await p.request.post(origin + '/api/workspace', {
      data,
      headers: { Origin: origin },
      maxRedirects: 0,
    })
    expect(res.ok()).toBeTruthy()
    return res.json()
  }
  try {
    const { workspace: w } = await call(page, {
      action: 'register',
      name: 'Demo Owner',
      organization: 'Project drill',
      password: randomUUID(),
    })
    const { invite } = await call(page, {
      action: 'invite',
      role: 'member',
      actorId: w.actor.id,
      sessionTag: w.sessionTag,
    })
    await call(peer, {
      action: 'join',
      invite,
      name: 'Demo Author',
      password: randomUUID(),
    })
    await page.setViewportSize({ width: 375, height: 740 })
    for (const p of [page, peer]) await p.goto(origin + '/#workspace')
    await button(page, 'Projects').click()
    await page.getByLabel('Project name').fill('Private Alpha')
    await button(page, 'Create project').click()
    await expect(button(page, 'Add Demo Author')).toBeVisible()
    expect((await call(peer, { action: 'state' })).workspace.projects).toEqual(
      [],
    )
    await button(page, 'Add Demo Author').click()
    await expect(button(page, 'Remove Demo Author')).toBeVisible()
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    await button(peer, 'Refresh').click()
    await peer.getByText('Add contribution', { exact: true }).click()
    const choice = peer.getByLabel('Contribution project')
    await expect(choice).toHaveValue('')
    await choice.selectOption({ label: 'Private Alpha' })
    await peer.getByLabel('Contribution title').fill('Scoped evidence')
    await peer.getByLabel('Source reference').fill('Sample 1')
    await peer
      .getByLabel('Evidence', { exact: true })
      .fill('Synthetic project example')
    await button(peer, 'Submit for review').click()
    await expect(peer.getByRole('article')).toContainText('Scoped evidence')
    expect(
      await peer.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    page.once('dialog', (dialog) => dialog.accept())
    await button(page, 'Remove Demo Author').click()
    await expect(button(page, 'Add Demo Author')).toBeVisible()
    await button(peer, 'Refresh').click()
    await expect(peer.getByText('Scoped evidence')).toHaveCount(0)
    const fresh = (await call(peer, { action: 'state' })).workspace
    expect(fresh.items).toHaveLength(0)
    expect(fresh.projects).toHaveLength(0)
    await button(page, 'Contributions').click()
    await expect(page.getByText(/Author outside project/)).toBeVisible()
    await expect(button(page, 'Verify role')).toHaveCount(0)
    const owner = (await call(page, { action: 'state' })).workspace
    expect(owner.items[0].projectId).toBe(owner.projects[0].id)
    for (const [p, s] of [
      [peer, fresh],
      [page, owner],
    ] as const)
      await call(p, {
        action: 'logout',
        actorId: s.actor.id,
        sessionTag: s.sessionTag,
      })
  } finally {
    await peer.close()
  }
})
