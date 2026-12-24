import { memberGuard } from '../tests/memberGuard'
import { randomUUID } from 'node:crypto'
import { test, expect, type Page } from '@playwright/test'

const origin = 'http://127.0.0.1:43174'
test.use({
  locale: 'en-US',
  trace: 'off',
  video: 'off',
  screenshot: 'off',
  viewport: { width: 375, height: 800 },
})

test('Viewer downgrade ends sessions and rejoining cannot revive previous grants', async ({
  page,
  browser,
}) => {
  const author = await browser.newPage()
  async function call(p: Page, action: string, fields: object = {}) {
    const r = await p.request.post(origin + '/api/workspace', {
      headers: { Origin: origin },
      data: { action, ...fields },
    })
    expect(r.ok(), action).toBe(true)
    return r.json()
  }
  try {
    const { workspace: team } = await call(page, 'register', {
      name: 'Demo owner',
      organization: 'Demo team',
      password: randomUUID(),
    })
    const owner = { actorId: team.actor.id, sessionTag: team.sessionTag }
    const { invite } = await call(page, 'invite', { ...owner, role: 'member' })
    const password = randomUUID()
    const name = 'Demo worker'
    const { workspace: w } = await call(author, 'join', {
      name,
      password,
      invite,
    })
    const person = { actorId: w.actor.id, sessionTag: w.sessionTag }
    const { workspace: created } = await call(author, 'create', {
      ...person,
      title: 'Settlement check',
      role: 'write',
      source: 'Demo ledger',
      evidence: 'Sample',
    })
    const ref = { id: created.items[0].id, version: 1 }
    await call(page, 'verify', { ...owner, ...ref, revision: 1 })
    await call(page, 'grant', { ...owner, ...ref, revision: 2 })
    await call(author, 'confirm', { ...person, ...ref, revision: 3 })
    await call(author, 'share', { ...person, ...ref, revision: 4 })
    await page.goto(origin + '/#workspace')
    await page.getByRole('button', { name: 'Members', exact: true }).click()
    const row = page.locator('.member-access').filter({ hasText: name })
    const role = row.getByRole('combobox')
    const update = row.getByRole('button', { name: 'Update role' })
    await expect(row.locator('dd')).toHaveText(['0', '1', '1', '0'])
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    await role.selectOption('viewer')
    const dialogs: string[] = []
    page.once('dialog', async (d) => {
      dialogs.push(d.message())
      await d.dismiss()
    })
    await update.click()
    expect(dialogs[0]).toContain('Downloaded copies remain')
    await expect(row.locator('dd')).toHaveText(['0', '1', '1', '0'])
    page.once('dialog', (d) => d.accept())
    await update.click()
    await expect(row.locator('dd')).toHaveText(['0', '0', '0', '0'])
    expect((await call(author, 'state')).workspace).toBeNull()
    await role.selectOption('member')
    page.once('dialog', (d) => d.accept())
    await update.click()
    await expect(row.getByText('Member', { exact: true }).first()).toBeVisible()
    await expect(role).toHaveValue('member')
    const { workspace: back } = await call(author, 'login', {
      name,
      password,
      code: team.code,
    })
    expect(back.items[0]).toMatchObject({
      state: 'verified',
      granted: false,
      confirmed: false,
      shared: false,
    })
    const changeRole = async (role: string) =>
      call(page, 'setRole', {
        ...owner,
        role,
        ...memberGuard((await call(page, 'state')).workspace, w.actor.id),
      })
    // A concurrent role change must invalidate the first owner's remove dialog.
    await changeRole('reviewer')
    page.once('dialog', (d) => d.accept())
    await row.getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(role).toHaveValue('reviewer')
    await expect(page.getByText(/Membership or review activity changed/)).toBeVisible()
    await changeRole('member')
    await changeRole('reviewer')
    const response = page.waitForResponse(
      (r) =>
        r.url().endsWith('/api/workspace') &&
        r.request().postDataJSON()?.action === 'remove',
    )
    page.once('dialog', (d) => d.accept())
    await row.getByRole('button', { name: 'Remove', exact: true }).click()
    expect((await response).status()).toBe(409)
    await expect(page.getByText(/Membership or review activity changed/)).toBeVisible()
    await expect(role).toHaveValue('reviewer')
    let writes = 0
    await page.route('**/api/workspace', async (route) => {
      if (route.request().postDataJSON()?.action !== 'setRole')
        return route.continue()
      writes++
      const res = await route.fetch()
      expect(res.ok()).toBe(true)
      await route.abort('failed')
    })
    await role.selectOption('member')
    page.once('dialog', (d) => d.accept())
    await update.click()
    await expect(
      page.getByText(/Check the refreshed member list/),
    ).toBeVisible()
    await expect(role).toHaveValue('member')
    expect(writes).toBe(1)
  } finally {
    await author.close()
  }
})
