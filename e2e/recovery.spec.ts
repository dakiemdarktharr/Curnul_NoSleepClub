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

test('A stale device cannot replace or revoke a newer code, even with clock skew', async ({
  page,
  browser,
}) => {
  test.setTimeout(60000)
  // Keep the existing password-reset suite within its own burst budget.
  const origin = 'http://127.0.0.1:43175'
  const remote = await browser.newPage({
    locale: 'en-US',
    viewport: { width: 320, height: 812 },
  })
  const password = randomUUID()
  const name = 'Synthetic device pair'
  const call = async (p: Page, data: object) => {
    const r = await p.request.post(origin + '/api/workspace', {
      headers: { Origin: origin },
      data,
      maxRedirects: 0,
    })
    expect(r.status()).toBe(200)
    return r.json()
  }
  try {
    const { workspace: first } = await call(page, {
      action: 'register',
      name,
      password,
      organization: 'Demo revision',
    })
    const { workspace: other } = await call(remote, {
      action: 'login',
      name,
      password,
      code: first.code,
    })
    const read = async () => (await call(page, { action: 'state' })).workspace
    const rotate = async () => {
      const { recoveryRevision: expectedRecovery } = await read()
      const { workspace: w } = await call(page, {
        action: 'issueRecovery',
        actorId: first.actor.id,
        sessionTag: first.sessionTag,
        currentPassword: password,
        expectedRecovery,
      })
      return w.recoveryRevision
    }
    await rotate()
    await remote.clock.setFixedTime(new Date(Date.now() + 35 * 86400000))
    await remote.goto(origin + '/#workspace')
    const button = (name: string) =>
      remote.getByRole('button', { name, exact: true })
    await button('Account').click()
    const revoke = button('Revoke recovery code')
    await expect(revoke).toBeVisible()
    const generate = button('Generate recovery code')
    const field = remote.getByLabel('Password for recovery code', {
      exact: true,
    })
    const changed = remote.getByText(/Recovery settings changed/)
    let writes = 0
    remote.on('request', (r) => {
      if (
        r.url().endsWith('/api/workspace') &&
        ['issueRecovery', 'revokeRecovery'].includes(r.postDataJSON()?.action)
      )
        writes++
    })
    for (const action of ['issueRecovery', 'revokeRecovery']) {
      const current = await rotate()
      if (action === 'issueRecovery') await field.fill(password)
      const response = remote.waitForResponse(
        (r) =>
          r.url().endsWith('/api/workspace') &&
          r.request().postDataJSON()?.action === action,
      )
      let confirmation = ''
      remote.once('dialog', async (d) => {
        confirmation = d.message()
        await d.accept()
      })
      await (action === 'issueRecovery' ? generate : revoke).click()
      const stale = await response
      expect(stale.status()).toBe(409)
      expect((await stale.json()).error).toBe('STALE_VERSION')
      expect(confirmation).toContain('unfinished two-step setup')
      await expect(changed).toBeVisible()
      await expect(field).toHaveValue('')
      await expect(remote.locator('.ws-recovery-secret')).toHaveCount(0)
      expect((await read()).recoveryRevision === current).toBe(true)
    }
    expect(writes).toBe(2)
    remote.once('dialog', (d) => d.accept())
    await revoke.click()
    await expect(revoke).toHaveCount(0)
    expect((await read()).recoveryRevision).toBeUndefined()
    expect(writes).toBe(3)
    await call(remote, {
      action: 'logout',
      actorId: other.actor.id,
      sessionTag: other.sessionTag,
    })
    await call(page, {
      action: 'logout',
      actorId: first.actor.id,
      sessionTag: first.sessionTag,
    })
  } finally {
    await remote.close()
  }
})
