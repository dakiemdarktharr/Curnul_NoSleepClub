import { test, expect, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'

test.use({ trace: 'off', screenshot: 'off', video: 'off' })
test('Recovery codes are shown once and reset only the intended account', async ({
  page,
  browser,
}) => {
  const origin = 'http://127.0.0.1:4175'
  const name = 'Recovery Demo'
  const password = randomUUID(),
    newPassword = randomUUID()
  const remote = await browser.newPage({
    locale: 'en-US',
    viewport: { width: 375, height: 740 },
  })
  const button = (p: Page, label: string) =>
    p.getByRole('button', { name: label, exact: true })
  const input = (p: Page, label: string) => p.getByLabel(label, { exact: true })
  async function call(p: Page, data: object, status = 200) {
    const r = await p.request.post(origin + '/api/workspace', {
      data,
      headers: { Origin: origin },
      maxRedirects: 0,
    })
    expect(r.status()).toBe(status)
    expect(r.headers()['cache-control']).toContain('no-store')
    return r.json()
  }
  const fit = async (p: Page) =>
    expect(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
  try {
    await page.setViewportSize({ width: 375, height: 740 })
    const {
      workspace: { code },
    } = await call(page, {
      action: 'register',
      name,
      password,
      organization: 'Synthetic recovery',
    })
    await page.goto(origin + '/#workspace')
    await button(page, 'Account').click()
    const display = page.locator('code[aria-label="One-time recovery code"]')
    async function generate(replace = false) {
      await input(page, 'Password for recovery code').fill(password)
      if (replace) page.once('dialog', (d) => d.accept())
      await button(page, 'Generate recovery code').click()
      await expect(display).toBeVisible()
      const value = (await display.innerText()).trim()
      expect(/^[0-9a-f]{64}$/.test(value)).toBe(true)
      await fit(page)
      const response = await call(page, { action: 'state' })
      expect(JSON.stringify(response).includes(value)).toBe(false)
      expect(response.workspace.recoveryExpires).toBeGreaterThan(Date.now())
      return value
    }
    const first = await generate()
    await button(page, 'Hide recovery code').click()
    await expect(display).toHaveCount(0)
    const second = await generate(true)
    expect(second === first).toBe(false)
    await page.reload()
    await button(page, 'Account').click()
    await expect(display).toHaveCount(0)
    const reset = { action: 'recover', code, name, newPassword }
    expect(
      (await call(remote, { ...reset, recoveryCode: first }, 401)).error,
    ).toBe('INVALID_RECOVERY')
    // Both refusals must preserve the code for a legitimate recovery.
    for (const reused of [password, second.toUpperCase()]) {
      const reply = await call(
        remote,
        { ...reset, recoveryCode: second, newPassword: reused },
        401,
      )
      expect(reply.error).toBe('INVALID_RECOVERY')
    }
    await remote.goto(origin + '/#workspace')
    await remote.getByRole('radio', { name: 'Recover account' }).check()
    for (const [label, value] of Object.entries({
      'Workspace code': code,
      'Display name': name,
      'Recovery code': second,
      'New password': newPassword,
      'Confirm new password': newPassword,
    })) {
      await input(remote, label).fill(value)
    }
    await fit(remote)
    remote.once('dialog', (d) => d.accept())
    const pending = remote.waitForResponse(
      (r) =>
        r.url().endsWith('/api/workspace') &&
        r.request().postDataJSON()?.action === 'recover',
    )
    await button(remote, 'Reset password').click()
    const result = await pending
    expect(result.status()).toBe(200)
    expect(result.headers()['set-cookie']).toBeUndefined()
    await expect(input(remote, 'Recovery code')).toHaveCount(0)
    for (const p of [page, remote])
      expect((await call(p, { action: 'state' })).workspace).toBeNull()
    expect(
      (await call(remote, { ...reset, recoveryCode: second }, 401)).error,
    ).toBe('INVALID_RECOVERY')
    const login = { action: 'login', code, name, password }
    await call(remote, login, 401)
    const { workspace: w } = await call(remote, {
      ...login,
      password: newPassword,
    })
    expect(w.recoveryExpires).toBeUndefined()
    await call(remote, {
      action: 'logout',
      actorId: w.actor.id,
      sessionTag: w.sessionTag,
    })
  } finally {
    await remote.close()
  }
})
