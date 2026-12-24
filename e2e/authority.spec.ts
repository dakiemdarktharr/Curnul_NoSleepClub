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
    await button(page, 'Projects').click()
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
    await page.clock.install()
    await page.reload()
    await button(page, 'Projects').click()
    await expect(button(page, 'Recheck limit')).toBeVisible()
    await page.clock.fastForward(3601000)
    await expect(page.getByText('Recheck required', { exact:true })).toBeVisible()
    await page.clock.fastForward(86400000)
    await expect(button(page, 'Recheck limit')).toHaveCount(0)
    await expect(page.getByText('Expired', { exact:true })).toBeVisible()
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
