import { test, expect, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { TOTP, Secret } from 'otpauth'

test.use({ trace: 'off', screenshot: 'off', video: 'off' })
test('Two-step sign-in, replay prevention and one-use backup on separate browsers', async ({
  page,
  browser,
}) => {
  test.setTimeout(60000)
  const origin = 'http://127.0.0.1:4176'
  const name = 'Synthetic MFA'
  const password = randomUUID()
  const other = await browser.newPage({
    locale: 'en-US',
    viewport: { width: 375, height: 740 },
  })
  const button = (p: Page, label: string) =>
    p.getByRole('button', { name: label, exact: true })
  const input = (p: Page, label: string) => p.getByLabel(label, { exact: true })
  async function call(p: Page, data: object, status = 200) {
    const response = await p.request.post(origin + '/api/workspace', {
      data,
      headers: { Origin: origin },
      maxRedirects: 0,
    })
    expect(response.status()).toBe(status)
    return response.json()
  }
  const fit = async (p: Page) =>
    expect(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
  async function signIn(p: Page, code: string) {
    await p.goto(origin + '/#workspace')
    await input(p, 'Workspace code').fill(code)
    await input(p, 'Display name').fill(name)
    await p.locator('input[name=password]').fill(password)
  }
  try {
    await page.setViewportSize({ width: 375, height: 740 })
    const { workspace: w } = await call(page, {
      action: 'register',
      name,
      password,
      organization: 'Synthetic MFA group',
    })
    expect(w.totpAvailable).toBe(true)
    const login = { action: 'login', name, password, code: w.code }
    await call(other, login)
    const { recoveryCode } = await call(page, {
      action: 'issueRecovery',
      actorId: w.actor.id,
      sessionTag: w.sessionTag,
      currentPassword: password,
    })
    expect(typeof recoveryCode).toBe('string')
    // A device clock ahead of both deadlines must still allow enrollment.
    await page.clock.setFixedTime(new Date(Date.now() + 35 * 86_400_000))
    await page.goto(origin + '/#workspace')
    await button(page, 'Account').click()
    await input(page, 'Password for two-step verification').fill(password)
    await button(page, 'Start setup').click()
    const display = page.locator('code[aria-label="Authenticator setup key"]')
    await expect(display).toBeVisible()
    const secret = (await display.innerText()).replaceAll(' ', '')
    expect(/^[A-Z2-7]{32}$/.test(secret)).toBe(true)
    await fit(page)
    const app = new TOTP({
      secret: Secret.fromBase32(secret),
      digits: 6,
      period: 30,
      algorithm: 'SHA1',
    })
    const used = app.generate()
    await input(page, 'Setup verification code').fill(used)
    page.once('dialog', (d) => d.accept())
    await button(page, 'Enable two-step verification').click()
    await expect(button(page, 'Disable two-step verification')).toBeVisible()
    await expect(display).toHaveCount(0)
    const state = { action: 'state' }
    const enabled = await call(page, state)
    expect(enabled.workspace.totpEnabled).toBe(true)
    expect(JSON.stringify(enabled).includes(secret)).toBe(false)
    expect((await call(other, state)).workspace).toBeNull()
    await call(other, login, 401)
    await call(other, { ...login, otp: used }, 401)
    await signIn(other, w.code)
    await input(other, 'Authenticator code').fill(
      app.generate({ timestamp: Date.now() + 30000 }),
    )
    await fit(other)
    await button(other, 'Sign in').click()
    await expect(button(other, 'Account')).toBeVisible()
    await button(page, 'Sign out').click()
    await expect(input(page, 'Workspace code')).toBeVisible()
    await signIn(page, w.code)
    await input(page, 'Use recovery code instead').check()
    await input(page, 'Login recovery code').fill(recoveryCode)
    page.once('dialog', (d) => d.accept())
    await button(page, 'Sign in').click()
    await expect(button(page, 'Account')).toBeVisible()
    const { workspace: restored } = await call(page, state)
    expect(restored.totpEnabled).toBe(false)
    expect(restored.recoveryExpires).toBeUndefined()
    expect((await call(other, state)).workspace).toBeNull()
    await call(other, { ...login, recoveryCode }, 401)
    await call(page, {
      action: 'logout',
      actorId: restored.actor.id,
      sessionTag: restored.sessionTag,
    })
  } finally {
    await other.close()
  }
})
