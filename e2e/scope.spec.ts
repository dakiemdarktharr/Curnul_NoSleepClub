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
  test.setTimeout(60000)
  const origin = 'http://127.0.0.1:43173'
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
    await call(page, {
      ...owner,
      action: 'create',
      title: 'Another pending item',
      source: 'Example 03',
      role: 'write',
      evidence: 'Synthetic only',
    })
    await button(peer, 'My availability').click()
    await peer.locator('.av select').selectOption({ index: 1 })
    const times = peer.locator('.av-grid button')
    const offered = await times.nth(4).getAttribute('value')
    await times.nth(4).click()
    await times.nth(5).click()
    expect(
      await peer.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    const publish = async (name: string) => {
      peer.once('dialog', (d) => d.accept())
      const saved = peer.waitForResponse(
        (r) =>
          r.url().endsWith('/api/workspace') &&
          r.request().postDataJSON()?.action === 'setAvailability',
      )
      await button(peer, name).click()
      expect((await saved).ok()).toBe(true)
    }
    await publish('Confirm availability')
    await expect(peer.getByText(/Accepting bookings until/)).toBeVisible()
    await button(page, 'Refresh').click()
    await button(page, 'Plan reviews').click()
    const choice = page.getByLabel('Review window', { exact: true })
    await choice.selectOption(String(Number(offered) - 1800000))
    await expect(
      page.getByLabel('Available Demo Peer', { exact: true }),
    ).toBeDisabled()
    await page.locator('.av-offers button').first().click()
    await expect(choice).toHaveValue(offered!)
    await page.getByLabel('Select ' + title, { exact: true }).check()
    const other = page.getByLabel('Select Another pending item', {
      exact: true,
    })
    await other.check()
    await page.getByLabel('Available Demo Peer', { exact: true }).check()
    await button(page, 'Preview assignments').click()
    await expect(page.getByText(/Unmatched/).first()).toBeVisible()
    await expect(button(page, 'Confirm and book')).toHaveCount(0)
    await other.uncheck()
    await button(page, 'Preview assignments').click()
    await expect(button(page, 'Confirm and book')).toBeVisible()
    await expect(page.getByText(/Confirmed by reviewer/)).toBeVisible()
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    // Another owner tab fills the same window after preview.
    const snap = (await call(page, { action: 'state' })).workspace
    const competing = snap.items.find(
      (i: { title: string }) => i.title === 'Another pending item',
    )
    const start = Number(
      await page.getByLabel('Review window', { exact: true }).inputValue(),
    )
    const reviewer = snap.members.find(
      (m: { role: string }) => m.role === 'reviewer',
    ).id
    await call(page, {
      ...owner,
      action: 'planReviews',
      entries: [
        {
          id: competing.id,
          reviewer,
          start,
          version: competing.version,
          revision: competing.history.length,
        },
      ],
    })
    const conflict = page.waitForResponse(
      (r) =>
        r.url().endsWith('/api/workspace') &&
        r.request().postDataJSON()?.action === 'planReviews',
    )
    await button(page, 'Confirm and book').click()
    expect((await conflict).status()).toBe(409)
    await expect(button(page, 'Confirm and book')).toHaveCount(0)
    await button(page, 'Plan reviews').click()
    const window = page.getByLabel('Review window', { exact: true })
    await window.selectOption(String(start))
    const available = page.getByLabel('Available Demo Peer', { exact: true })
    await expect(available).toBeDisabled()
    await window.selectOption(String(start + 1800000))
    await page.getByLabel('Select ' + title, { exact: true }).check()
    await available.check()
    await button(page, 'Preview assignments').click()
    const booked = page.waitForResponse(
      (r) =>
        r.url().endsWith('/api/workspace') &&
        r.request().postDataJSON()?.action === 'planReviews',
    )
    await button(page, 'Confirm and book').click()
    expect((await booked).ok()).toBeTruthy()
    const saved = (await call(page, { action: 'state' })).workspace
    expect(saved.slots).toHaveLength(2)
    expect(saved.slots[1].start).toBe(start + 1800000)
    expect(
      saved.items.find((i: { title: string }) => i.title === title)
        .assignedReviewer,
    ).toBe(saved.slots[1].reviewer)
    await button(peer, 'Clear selection').click()
    await publish('Pause new bookings')
    await expect(peer.getByText('New bookings paused')).toBeVisible()
    peer.once('dialog', (d) => d.dismiss())
    await button(peer, 'Return to manual scheduling').click()
    await expect(peer.getByText('New bookings paused')).toBeVisible()
    await publish('Return to manual scheduling')
    await expect(
      peer.getByText('Manual scheduling', { exact: true }),
    ).toBeVisible()
    await expect(button(peer, 'Return to manual scheduling')).toHaveCount(0)
    await button(peer, 'Contributions').click()
    await button(peer, 'Refresh').click()
    await expect(
      peer.getByRole('article').filter({ hasText: title }),
    ).toBeVisible()
    await expect(
      peer.locator(
        'article time[datetime="' +
          new Date(saved.slots[1].start).toISOString() +
          '"]',
      ),
    ).toBeVisible()
    const returned = (await call(page, { action: 'state' })).workspace
    expect(returned.availability[0].manual).toBe(true)
    expect(returned.slots).toHaveLength(2)
    const old = returned.slots[0]
    const row = returned.items.find(
      (item: { id: string }) => item.id === old.item,
    )
    await call(page, {
      ...owner,
      action: 'release',
      id: row.id,
      revision: row.history.length,
      version: row.version,
      start: old.start,
      reviewer,
      booking: old.booking,
    })
    await button(peer, 'Refresh').click()
    const notices = peer.getByRole('region', { name: 'Cancelled bookings' })
    await expect(notices.locator('time')).toHaveAttribute(
      'datetime',
      new Date(old.start).toISOString(),
    )
    await expect(notices).not.toContainText(row.title)
    await expect(page.locator('.slot-notices')).toHaveCount(0)
    const refreshed = await call(page, {
      ...owner,
      action: 'reserve',
      reviewer,
      id: row.id,
      revision: row.history.length,
      version: row.version,
      start: old.start,
      manualRevision: returned.availability[0].revision,
    })
    const replacement = refreshed.workspace.slots.find(
      (s: { item: string }) => s.item === row.id,
    )
    await peer.reload()
    await notices.getByRole('button', { name: /View new booking/ }).click()
    await expect(peer.locator('#record-' + row.id)).toBeFocused()
    await notices.getByRole('button', { name: /Mark as read/ }).click()
    await expect(notices).toHaveCount(0)
    await peer.reload()
    await expect(button(peer, 'Refresh')).toBeVisible()
    await expect(notices).toHaveCount(0)
    await call(page, {
      ...owner,
      action: 'release',
      reviewer,
      id: row.id,
      revision: row.history.length,
      version: row.version,
      start: old.start,
      booking: replacement.booking,
    })
    await button(page, 'Refresh').click()
    await button(page, 'Contributions').click()
    const card = page.getByRole('article').filter({ hasText: row.title })
    await card.getByText('Book a reviewer', { exact: true }).click()
    await card.locator('select[name=start]').selectOption({ index: 3 })
    const approvals: string[] = []
    page.once('dialog', (d) => {
      approvals.push(d.message())
      return d.dismiss()
    })
    await button(page, 'Reserve slot').click()
    expect(approvals[0]).toContain('Demo Peer')
    expect(
      (await call(page, { action: 'state' })).workspace.slots,
    ).toHaveLength(1)
    const submitManual = async (name: string, action: string) => {
      const saved = page.waitForResponse(
        (r) =>
          r.url().endsWith('/api/workspace') &&
          r.request().postDataJSON()?.action === action,
      )
      page.once('dialog', (d) => {
        approvals.push(d.message())
        return d.accept()
      })
      await button(page, name).click()
      const res = await saved
      expect(res.ok()).toBe(true)
      expect(approvals.at(-1)).toContain('Demo Peer')
      const payload = res.request().postDataJSON()
      expect((payload.entries?.[0] ?? payload).manualRevision).toBe(
        returned.availability[0].revision,
      )
    }
    await submitManual('Reserve slot', 'reserve')
    await call(page, {
      ...owner,
      action: 'create',
      title: 'Manual review',
      source: 'Example 04',
      role: 'write',
      evidence: 'Synthetic only',
    })
    await button(page, 'Refresh').click()
    await button(page, 'Plan reviews').click()
    await window.selectOption({ index: 6 })
    await page.getByLabel('Select Manual review', { exact: true }).check()
    await available.check()
    await button(page, 'Preview assignments').click()
    await expect(page.getByText(/Confirmed by reviewer/)).toHaveCount(0)
    await submitManual('Confirm and book', 'planReviews')
    await button(peer, 'Refresh').click()
    const reviewCard = (p: Page) =>
      p.getByRole('article').filter({ hasText: 'Manual review' })
    const reply = (name: string) =>
      reviewCard(peer).getByRole('button', { name, exact: true })
    await expect(reply('Accept slot')).toBeVisible()
    peer.once('dialog', (d) => d.dismiss())
    await reply('Decline slot').click()
    await expect(reply('Accept slot')).toBeVisible()
    await reply('Accept slot').click()
    await expect(reply('Withdraw acceptance')).toBeVisible()
    await button(page, 'Refresh').click()
    await button(page, 'Contributions').click()
    await expect(reviewCard(page)).toContainText('Slot accepted')
    await expect(button(page, 'Withdraw acceptance')).toHaveCount(0)
    await peer.locator('.slot-summary summary').click()
    await expect(
      peer.locator('.slot-counts [data-phase=accepted] b'),
    ).toHaveText('1')
    expect(
      await peer.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    peer.once('dialog', (d) => d.accept())
    await reply('Withdraw acceptance').click()
    await expect(reviewCard(peer)).toContainText('Slot declined')
    await expect(reply('Accept slot')).toHaveCount(0)
    await button(page, 'Refresh').click()
    await expect(reviewCard(page)).toContainText('Choose another time')
    expect(
      (await call(page, { action: 'state' })).workspace.slots,
    ).toHaveLength(2)
  } finally {
    await peer.close()
  }
})
