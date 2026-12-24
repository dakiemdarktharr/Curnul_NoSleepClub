import { test, expect, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
test.use({ trace: 'off', screenshot: 'off', video: 'off' })
test('Book a dual review, enforce the second decision and finish with a single primary verification', async ({
  page,
  browser,
}) => {
  test.setTimeout(60000)
  const origin = 'http://127.0.0.1:43176'
  async function call(p: Page, data: object) {
    const r = await p.request.post(origin + '/api/workspace', {
      data,
      headers: { Origin: origin },
    })
    expect(r.status()).toBe(200)
    const body = await r.json()
    const timing = r.headers()['server-timing']
    if (body.workspace?.actor.role === 'owner')
      expect(timing).toMatch(/^(?:(?:wait|process|read|verify|put);dur=\d+, )*total;dur=\d+$/)
    else expect(timing).toBeUndefined()
    return body
  }
  const button = (p: Page, name: string) =>
    p.getByRole('button', { name, exact: true })
  const { workspace: w } = await call(page, {
    action: 'register',
    name: 'Demo Owner',
    organization: 'Demo Team',
    password: randomUUID(),
  })
  const act = (action: string, fields: object = {}) =>
    call(page, {
      action,
      actorId: w.actor.id,
      sessionTag: w.sessionTag,
      ...fields,
    })
  const projectId = (
    await act('createProject', { name: 'Demo SOP', controlled: true })
  ).workspace.projects[0].id
  const start = (Math.floor(Date.now() / 1800000) + 3) * 1800000
  const peers = new Map<string, Page>()
  try {
    let revision = 1
    for (const name of ['Demo One', 'Demo Two']) {
      const p = await browser.newPage({
        locale: 'en-US',
        viewport: { width: 375, height: 800 },
      })
      const { invite } = await act('invite', { role: 'reviewer' })
      const { workspace: peer } = await call(p, {
        action: 'join',
        name,
        invite,
        password: randomUUID(),
      })
      const uid = peer.actor.id
      peers.set(uid, p)
      await act('setProjectMember', {
        projectId,
        uid,
        enabled: true,
        revision: revision++,
      })
      await act('setAuthority', {
        projectId,
        uid,
        role: 'test',
        limit: 70000000,
        expires: start + 7200000,
        revision: revision++,
      })
      await call(p, {
        action: 'setAvailability',
        actorId: uid,
        sessionTag: peer.sessionTag,
        revision: 0,
        starts: [start, start + 1800000],
      })
    }
    const item = (
      await act('create', {
        projectId,
        title: 'Ticket demo',
        role: 'test',
        source: 'Sample dataset',
        evidence: 'Example evidence',
      })
    ).workspace.items[0]
    await act('setAmount', {
      id: item.id,
      revision: item.history.length,
      version: item.version,
      amount: 50000000,
    })
    await page.goto(origin + '/#workspace')
    await button(page, 'Projects').click()
    await page.locator('.team-sop summary').click()
    await button(page, 'Simulate team schedule').click()
    page.once('dialog', (dialog) => dialog.accept())
    await button(page, 'Book · Before (1)').click()
    await expect(page.locator('.team-sop table')).toHaveCount(0)
    await expect(button(page, 'Simulate team schedule')).toBeEnabled()
    await expect(page.locator('.team-held')).toContainText(
      'Awaiting second review',
    )
    const saved = (await act('state')).workspace
    expect(saved.slots).toHaveLength(1)
    const primary = peers.get(saved.slots[0].reviewer)!
    const second = peers.get(saved.slots[0].secondary)!
    await primary.clock.install()
    await primary.goto(origin + '/#workspace')
    await expect(button(primary, 'Verify role')).toBeDisabled()
    await second.clock.install()
    await second.goto(origin + '/#workspace')
    const decline = button(second, 'Decline time slot')
    await expect(decline).toBeVisible()
    await second.context().setOffline(true)
    await second.clock.fastForward(start - Date.now() + 1500)
    await expect(decline).toHaveCount(0)
    await expect(second.locator('.ws-cosign')).toBeVisible()
    await second.context().setOffline(false)
    await second.reload()
    await expect(decline).toBeVisible()
    second.once('dialog', (dialog) => dialog.dismiss())
    await decline.click()
    await expect(decline).toBeVisible()
    second.once('dialog', (dialog) => dialog.accept())
    await decline.click()
    await expect(second.locator('.ws-cosign')).toHaveCount(0)
    await page.setViewportSize({ width: 320, height: 800 })
    await page.reload()
    await expect(page.locator('.pair-queue dd')).toHaveText(['1', '0', '0'])
    await page.locator('.pair-queue button').click()
    await expect(page.locator('.team-rebook')).toContainText(
      'Second reviewer declined',
    )
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    await button(page, 'Simulate team schedule').click()
    await expect(page.locator('.team-sop tbody time')).toHaveCount(2)
    for (const node of await page.locator('.team-sop tbody time').all())
      await expect(node).toHaveAttribute(
        'datetime',
        new Date(start + 1800000).toISOString(),
      )
    page.once('dialog', (dialog) => dialog.accept())
    await button(page, 'Book · After (1)').click()
    await expect(page.locator('.team-held')).toContainText(
      'Awaiting second review',
    )
    await button(second, 'Refresh').click()
    await second.locator('.ws-cosign summary').click()
    await expect(
      second.getByText('Example evidence', { exact: true }),
    ).toBeVisible()
    second.once('dialog', (dialog) => dialog.accept())
    await button(second, 'Confirm second review').click()
    await expect(second.locator('.ws-cosign')).toContainText(
      'Second review confirmed',
    )
    await expect(decline).toHaveCount(0)
    await page.reload()
    await expect(page.locator('.pair-queue dd')).toHaveText(['0', '0', '1'])
    await button(primary, 'Refresh').click()
    await expect(button(primary, 'Verify role')).toBeEnabled()
    await primary.context().setOffline(true)
    await primary.clock.fastForward(start + 3600000 - Date.now() + 1500)
    await expect(button(primary, 'Verify role')).toBeDisabled()
    await expect(
      primary.getByText('Second review confirmed', { exact: true }),
    ).toHaveCount(0)
    await primary.context().setOffline(false)
    await primary.reload()
    await button(primary, 'Verify role').click()
    await expect(primary.getByRole('article')).toContainText('Verified')
    await button(second, 'Refresh').click()
    await expect(second.locator('.ws-cosign')).toHaveCount(0)
    const final = (await act('state')).workspace
    expect(final.items[0].state).toBe('verified')
    expect(final.slots).toEqual([])
  } finally {
    for (const p of peers.values()) await p.context().close()
  }
})
