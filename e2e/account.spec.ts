import { test, expect, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'

test.use({ trace: 'off', screenshot: 'off', video: 'off' })
test('Account sessions cover individual and bulk revocation and password rotation across tabs', async ({
  page,
  browser,
}) => {
  const origin = 'http://127.0.0.1:4174'
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true })
  const name = 'Synthetic Owner'
  const password = randomUUID()
  const replacement = randomUUID()
  const peer = await browser.newPage({ locale: 'en-US' })
  const third = await browser.newPage({ locale: 'en-US' })
  async function call(p: Page, data: object, status = 200) {
    const response = await p.request.post(origin + '/api/workspace', {
      data,
      headers: { Origin: origin },
      maxRedirects: 0,
    })
    expect(response.status()).toBe(status)
    if (data === state) expect(response.headers()['set-cookie']).toBeUndefined()
    if (data === state)
      expect(response.headers()['cache-control']).toContain('no-store')
    return (await response.json()).workspace
  }
  const state = { action: 'state' }
  await page.setViewportSize({ width: 375, height: 740 })
  try {
    const { code, actor, sessionTag } = await call(page, {
      action: 'register',
      name,
      organization: 'Demo sessions',
      password,
    })
    const response = await page.request.post(origin + '/api/workspace', {
      data: { action: 'invite', role: 'viewer', actorId: actor.id, sessionTag },
      headers: { Origin: origin },
      maxRedirects: 0,
    })
    const { invite } = await response.json()
    expect(typeof invite).toBe('string')
    const login = { action: 'login', code, name, password }
    await call(peer, login)
    await page.goto(origin + '/#workspace')
    await peer.goto(origin + '/#workspace')
    await expect(
      peer.getByText('Demo sessions', { exact: true }).first(),
    ).toBeVisible()
    await button('Account').click()
    page.once('dialog', (d) => d.accept())
    await button('Revoke unused invitations').click()
    await expect
      .poll(async () => (await call(page, state)).activeInviteCount)
      .toBe(0)
    await call(
      third,
      { action: 'join', name: 'Unused invite', password: randomUUID(), invite },
      403,
    )
    await expect(button('Revoke session')).toHaveCount(1)
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    page.once('dialog', (d) => d.dismiss())
    await button('Revoke session').click()
    expect((await call(peer, state)).sessions).toHaveLength(2)
    page.once('dialog', (d) => d.accept())
    await button('Revoke session').click()
    await expect(button('Revoke session')).toHaveCount(0)
    expect(await call(peer, state)).toBeNull()
    await peer.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange')),
    )
    await expect(peer.getByLabel(/Password/)).toBeVisible()
    await expect(peer.getByText('Demo sessions', { exact: true })).toHaveCount(
      0,
    )
    await call(peer, login)
    await call(third, login)
    await button('Refresh').click()
    await expect(button('Revoke session')).toHaveCount(2)
    page.once('dialog', (d) => d.accept())
    await button('Revoke other sessions').click()
    await expect(button('Revoke session')).toHaveCount(0)
    for (const p of [peer, third]) expect(await call(p, state)).toBeNull()
    expect((await call(page, state)).sessions).toHaveLength(1)
    await call(peer, login)
    const sibling = await page.context().newPage()
    await sibling.goto(origin + '/#workspace')
    await expect(
      sibling.getByText('Demo sessions', { exact: true }).first(),
    ).toBeVisible()
    await page.getByLabel('Current password', { exact: true }).fill(password)
    await page.getByLabel('New password', { exact: true }).fill(replacement)
    const confirm = page.getByLabel('Confirm new password', { exact: true })
    await confirm.fill(randomUUID())
    await button('Change password').click()
    await expect(
      page.getByText('Passwords do not match.', { exact: true }),
    ).toBeVisible()
    await confirm.fill(replacement)
    page.once('dialog', (d) => d.accept())
    await button('Change password').click()
    for (const p of [page, sibling]) {
      await expect(p.getByLabel(/Password/)).toBeVisible()
      await expect(p.getByText('Demo sessions', { exact: true })).toHaveCount(0)
    }
    expect(await call(page, state)).toBeNull()
    expect(await call(peer, state)).toBeNull()
    await call(page, login, 401)
    const restored = await call(page, { ...login, password: replacement })
    expect(restored.sessions).toHaveLength(1)
    await call(page, {
      action: 'logout',
      actorId: restored.actor.id,
      sessionTag: restored.sessionTag,
    })
    await sibling.close()
  } finally {
    await peer.close()
    await third.close()
  }
})

test('Restored tabs fail closed and a dropped password response reconciles all tabs', async ({
  page,
}) => {
  const origin = 'http://127.0.0.1:4174'
  const password = randomUUID()
  const response = await page.request.post(origin + '/api/workspace', {
    headers: { Origin: origin },
    data: {
      action: 'register',
      name: 'Demo Recovery',
      password,
      organization: 'Session recovery test',
    },
  })
  expect(response.ok()).toBe(true)
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true })
  await page.goto(origin + '/#workspace')
  await button('My profile').click()
  await expect(
    page.getByRole('heading', { name: 'Contribution activity' }),
  ).toBeVisible()
  await page.route(
    '**/api/workspace',
    (route) =>
      route.fulfill({ status: 503, json: { ok: false, error: 'UNAVAILABLE' } }),
    { times: 1 },
  )
  await page.evaluate(() => {
    window.dispatchEvent(
      new PageTransitionEvent('pagehide', { persisted: true }),
    )
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true }),
    )
  })
  await expect(page.getByLabel(/Password/)).toBeVisible()
  await expect(
    page.getByText('Session recovery test', { exact: true }),
  ).toHaveCount(0)
  await page.reload()
  await button('Account').click()
  const sibling = await page.context().newPage()
  await sibling.goto(origin + '/#workspace')
  await expect(
    sibling.getByText('Session recovery test', { exact: true }).first(),
  ).toBeVisible()
  const replacement = randomUUID()
  await page.getByLabel('Current password', { exact: true }).fill(password)
  await page.getByLabel('New password', { exact: true }).fill(replacement)
  await page
    .getByLabel('Confirm new password', { exact: true })
    .fill(replacement)
  let committed = false
  await page.route('**/api/workspace', async (route) => {
    if (route.request().postDataJSON().action !== 'changePassword')
      return route.continue()
    const result = await route.fetch()
    committed = result.ok()
    await route.abort('failed')
  })
  page.once('dialog', (d) => d.accept())
  await button('Change password').click()
  for (const tab of [page, sibling]) {
    await expect(tab.getByLabel(/Password/)).toBeVisible()
    await expect(
      tab.getByText('Session recovery test', { exact: true }),
    ).toHaveCount(0)
  }
  expect(committed).toBe(true)
  await expect(page.getByText(/Password change unconfirmed/)).toBeVisible()
  await sibling.close()
})
