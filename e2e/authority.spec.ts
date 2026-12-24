import { test, expect, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
test.use({ trace: 'off', screenshot: 'off', video: 'off' })
test('Controlled projects block excess, allow the exact limit, and remove review access on revocation', async ({
  page,
  browser,
}) => {
  test.setTimeout(60000)
  const origin = 'http://127.0.0.1:4175'
  const context = await browser.newContext({
    locale: 'en-US',
    viewport: { width: 375, height: 740 },
  })
  const peer = await context.newPage()
  const button = (p: Page, name: string) =>
    p.getByRole('button', { name, exact: true })
  const field = (name: string) => page.getByLabel(name, { exact: true })
  const fit = async (p: Page) =>
    expect(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
  async function call(p: Page, data: object, status = 200) {
    const r = await p.request.post(origin + '/api/workspace', {
      data,
      headers: { Origin: origin },
      maxRedirects: 0,
    })
    expect(r.status()).toBe(status)
    return r.json()
  }
  const state = async () => (await call(page, { action: 'state' })).workspace
  const save = async (name: string, action: string, confirm = false) => {
    if (confirm) page.once('dialog', (d) => d.accept())
    const saved = page.waitForResponse(
      (r) =>
        r.url().endsWith('/api/workspace') &&
        r.request().postDataJSON()?.action === action,
    )
    await button(page, name).click()
    expect((await saved).status()).toBe(200)
  }
  try {
    await page.setViewportSize({ width: 375, height: 740 })
    const { workspace: w } = await call(page, {
      action: 'register',
      name: 'Demo Owner',
      organization: 'Limits drill',
      password: randomUUID(),
    })
    const owner = { actorId: w.actor.id, sessionTag: w.sessionTag }
    const { invite } = await call(page, {
      ...owner,
      action: 'invite',
      role: 'reviewer',
    })
    const { workspace: r } = await call(peer, {
      action: 'join',
      name: 'Demo Reviewer',
      invite,
      password: randomUUID(),
    })
    await page.goto(origin + '/#workspace')
    await button(page, 'Projects').click()
    await field('Project name').fill('Demo caps')
    await field('Require review limits').check()
    await save('Create project', 'createProject')
    await save('Add Demo Reviewer', 'setProjectMember')
    await field('Reviewer for limit').selectOption(r.actor.id)
    await field('Contribution role for limit').selectOption('test')
    await field('Review limit (VND)').fill('500000')
    const date = new Date(Date.now() + 86400000)
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16)
    await field('Limit expires').fill(local)
    await field('Recheck interval (hours)').fill('2')
    await save('Save review limit', 'setAuthority', true)
    await fit(page)
    const project = (await state()).projects[0]
    expect(project.controlled).toBe(true)
    expect(project.authorities[0].limit).toBe(500000)
    expect(project.authorities[0].maxAgeHours).toBe(2)
    await expect(page.getByText(/Recheck by/)).toBeVisible()
    await field('Reviewer for limit').selectOption(r.actor.id)
    await field('Contribution role for limit').selectOption('test')
    await expect(field('Recheck interval (hours)')).toHaveValue('2')
    await save('Recheck limit', 'setAuthority', true)
    const checked = (await state()).projects[0].authorities[0]
    expect(checked.checkedAt).toBeGreaterThan(project.authorities[0].checkedAt)
    expect(checked.expires).toBe(project.authorities[0].expires)
    await call(page, {
      ...owner,
      action: 'create',
      projectId: project.id,
      title: 'Limit check',
      source: 'Synthetic sample',
      role: 'test',
      evidence: 'Example only',
    })
    await button(page, 'Refresh').click()
    await button(page, 'Contributions').click()
    await field('Amount (VND)').fill('500001')
    await save('Save amount', 'setAmount')
    const item = (await state()).items[0]
    expect(item.amount).toBe(500001)
    expect(
      (
        await call(
          page,
          {
            ...owner,
            action: 'assignReviewer',
            id: item.id,
            version: item.version,
            revision: item.history.length,
            reviewer: r.actor.id,
          },
          403,
        )
      ).error,
    ).toBe('FORBIDDEN')
    await field('Amount (VND)').fill('500000')
    await save('Save amount', 'setAmount')
    await field('Assign reviewer').selectOption(r.actor.id)
    await save('Save assignment', 'assignReviewer')
    await fit(page)
    await peer.goto(origin + '/#workspace')
    await expect(button(peer, 'Verify role')).toBeVisible()
    await fit(peer)
    const slot = 1800000 * (Math.floor(Date.now() / 1800000) + 2)
    await call(peer, {
      action: 'setAvailability',
      actorId: r.actor.id,
      sessionTag: r.sessionTag,
      revision: 0,
      starts: [slot],
    })
    await button(page, 'Refresh').click()
    await button(page, 'Projects').click()
    const team = page.locator('.team-sop')
    await team.locator('summary').click()
    await field('Team before VND').fill('500000')
    await field('Team after VND').fill('500000')
    await save('Simulate team schedule', 'simulateSop')
    await expect(team.locator('tbody time')).toHaveAttribute(
      'datetime',
      new Date(slot).toISOString(),
    )
    await expect(team.locator('tbody')).toContainText('Demo Reviewer')
    await expect(team.locator('.team-totals b')).toHaveText(['0/1', '1/1'])
    await team.getByRole('button', { name: /Changes/ }).click()
    await expect(team.locator('tbody tr')).toHaveCount(1)
    await page.setViewportSize({ width: 320, height: 760 })
    await fit(page)
    await field('Team after VND').fill('0')
    await expect(team.getByRole('table')).toHaveCount(0)
    await team.locator('summary').click()
    const sop = page.locator('.ws-project .sop')
    await sop.locator('summary').click()
    await field('Before VND').fill('500000')
    await field('After VND').fill('500000')
    await expect(sop.getByText('2 → 1')).toBeVisible()
    await sop.getByRole('button', { name: 'Schedule', exact: true }).click()
    await expect(sop.locator('tbody time')).toHaveAttribute(
      'datetime',
      new Date(slot).toISOString(),
    )
    await expect(sop.locator('tbody')).toContainText('Short')
    await expect(
      sop.getByRole('img', { name: /After · Slot found 1/ }),
    ).toBeVisible()
    await sop.getByRole('button', { name: /Unknown/ }).click()
    await expect(sop.locator('tbody tr')).toHaveCount(0)
    await sop.getByRole('button', { name: /Slot found/ }).click()
    await expect(sop.locator('tbody tr')).toHaveCount(1)
    for (const width of [320, 375, 1220]) {
      await page.setViewportSize({ width, height: 740 })
      await fit(page)
    }
    await sop.getByRole('button', { name: 'Authority', exact: true }).click()
    await field('After operator').selectOption('≥')
    await expect(sop.getByText('1 · Short')).toBeVisible()
    await field('Before VND').fill('10000000000000000')
    await expect(sop.getByRole('alert')).toBeVisible()
    await field('Before VND').fill('0')
    await expect(sop.getByRole('alert')).toBeVisible()
    await expect(sop.getByRole('table')).toHaveCount(0)
    await field('Before VND').fill('500001')
    await sop.getByRole('button', { name: /Add reviewer/ }).click()
    await expect(sop.getByText('1 → 2')).toBeVisible()
    await expect(sop.getByText('Add reviewer · 1/1')).toBeVisible()
    await expect(peer.locator('.sop')).toHaveCount(0)
    for (const width of [320, 375, 1220]) {
      await page.setViewportSize({ width, height: 740 })
      await fit(page)
    }
    await save('Revoke review limit', 'setAuthority', true)
    const stale = peer.waitForResponse(
      (r) =>
        r.url().endsWith('/api/workspace') &&
        r.request().postDataJSON()?.action === 'verify',
    )
    await button(peer, 'Verify role').click()
    expect((await stale).status()).toBe(404)
    await expect(peer.getByText('Limit check', { exact: true })).toHaveCount(0)
    const final = await state()
    expect(final.items[0].state).toBe('pending')
    expect(final.items[0].assignedReviewer).toBeUndefined()
    expect(final.projects[0].authorities).toHaveLength(0)
    const expires = Date.now() + 86400000
    await call(page, {
      ...owner,
      action: 'setAuthority',
      projectId: project.id,
      revision: final.projects[0].revision,
      uid: r.actor.id,
      role: 'test',
      limit: 500000,
      maxAgeHours: 1,
      expires,
    })
    expect(
      (await call(peer, { action: 'state' })).workspace.items,
    ).toHaveLength(0)
    const pending = final.items[0]
    await call(page, {
      ...owner,
      action: 'assignReviewer',
      id: pending.id,
      version: pending.version,
      revision: pending.history.length,
      reviewer: r.actor.id,
    })
    await peer.clock.install()
    await peer.reload()
    await expect(button(peer, 'Verify role')).toBeVisible()
    await button(peer, 'Verify role').click()
    await expect(peer.getByRole('article')).toContainText('Verified')
    expect((await state()).items[0].state).toBe('verified')
    const profile = await context.newPage()
    await profile.goto(origin + '/#workspace')
    await button(profile, 'My profile').click()
    const event = profile
      .locator('.pa-event')
      .filter({ hasText: 'Limit check' })
    await expect(event).toBeVisible()
    await peer.context().setOffline(true)
    await peer.clock.fastForward(3601000)
    await expect(
      peer.getByRole('article').filter({ hasText: 'Limit check' }),
    ).toHaveCount(0)
    await expect(peer.getByText('Example only', { exact: true })).toHaveCount(0)
    await expect(event).toHaveCount(0)
    await peer.context().setOffline(false)
    await call(page, {
      ...owner,
      action: 'create',
      projectId: project.id,
      title: 'Second case',
      source: 'Another sample',
      role: 'test',
      evidence: 'New example',
    })
    await page.clock.install()
    await page.reload()
    await button(page, 'Projects').click()
    await expect(button(page, 'Recheck limit')).toBeVisible()
    await sop.locator('summary').click()
    await expect(sop.locator('table')).toBeVisible()
    await page.clock.fastForward(3601000)
    await expect(sop.getByRole('alert')).toContainText('Select Refresh')
    await expect(sop.locator('table')).toHaveCount(0)
    await expect(
      page.getByText('Recheck required', { exact: true }),
    ).toBeVisible()
    await page.clock.fastForward(86400000)
    await expect(button(page, 'Recheck limit')).toHaveCount(0)
    await expect(page.getByText('Expired', { exact: true })).toBeVisible()
    await call(peer, {
      actorId: r.actor.id,
      sessionTag: r.sessionTag,
      action: 'logout',
    })
    await call(page, { ...owner, action: 'logout' })
  } finally {
    await context.close()
  }
})
