import { randomUUID } from 'node:crypto'
import { test, expect, type Page } from '@playwright/test'

const origin = 'http://127.0.0.1:43176'
const api = origin + '/api/workspace'
const action = 'revokeMemberSessions'
test.use({
  locale: 'en-US',
  trace: 'off',
  video: 'off',
  screenshot: 'off',
  viewport: { width: 375, height: 800 },
})

async function call(page: Page, action: string, fields: object = {}) {
  const response = await page.request.post(api, {
    headers: { Origin: origin },
    data: { action, ...fields },
  })
  expect(response.status(), action).toBe(200)
  return response.json()
}

test('Owner confirms a fresh sign-out, checks the audit after a lost response and leaves membership intact', async ({
  page,
  browser,
}) => {
  test.setTimeout(45000)
  const first = await browser.newPage()
  const second = await browser.newPage()
  try {
    const { workspace: owner } = await call(page, 'register', {
      name: 'Demo Owner',
      organization: 'Demo team',
      password: randomUUID(),
    })
    const { invite } = await call(page, 'invite', {
      actorId: owner.actor.id,
      sessionTag: owner.sessionTag,
      role: 'member',
    })
    const name = 'Demo Author'
    const credentials = { name, password: randomUUID() }
    const { workspace: member } = await call(first, 'join', {
      ...credentials,
      invite,
    })
    expect(member).not.toHaveProperty('memberSessionGuards')
    const login = { ...credentials, code: owner.code }
    const button = (name: string) =>
      page.getByRole('button', { name, exact: true })
    const open = async () => {
      await page.goto(origin + '/#workspace')
      await button('Members').click()
    }
    await open()
    const force = button('Force sign-out for ' + name)
    await expect(force).toBeEnabled()
    await expect(button('Force sign-out for Demo Owner')).toHaveCount(0)
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    let writes = 0
    let loseResponse = false
    await page.route(api, async (route) => {
      if (route.request().postDataJSON()?.action !== action)
        return route.continue()
      writes++
      if (!loseResponse) return route.continue()
      const reply = await route.fetch()
      expect(reply.status()).toBe(200)
      await route.abort('failed')
    })
    let dialog = ''
    page.once('dialog', async (d) => {
      dialog = d.message()
      await d.dismiss()
    })
    await force.focus()
    await force.press('Enter')
    expect(dialog).toContain(
      'Sign ' + name + ' out of this workspace on all devices?',
    )
    expect(dialog).toContain('They can sign in again.')
    expect(writes).toBe(0)
    expect((await call(first, 'state')).workspace.actor.id).toBe(
      member.actor.id,
    )
    const submit = async () => {
      const response = page.waitForResponse(
        (r) => r.url() === api && r.request().postDataJSON()?.action === action,
      )
      page.once('dialog', (d) => d.accept())
      await force.click()
      return (await response).status()
    }
    await call(second, 'login', login)
    expect(await submit()).toBe(409)
    await expect(page.getByText(/Member details changed\./)).toBeVisible()
    expect((await call(first, 'state')).workspace.sessions).toHaveLength(2)
    expect(await submit()).toBe(200)
    await expect(
      page.getByText('Sign-out request completed for ' + name + '.', {
        exact: true,
      }),
    ).toBeVisible()
    for (const device of [first, second])
      expect((await call(device, 'state')).workspace).toBeNull()
    const { workspace: back } = await call(first, 'login', login)
    expect(back.actor).toEqual(member.actor)
    await page.reload()
    await button('Members').click()
    loseResponse = true
    page.once('dialog', (d) => d.accept())
    await force.click()
    await expect(page.getByText(/Sign-out unconfirmed\./)).toBeVisible()
    expect((await call(first, 'state')).workspace).toBeNull()
    await button('Audit log').click()
    const events = page
      .getByRole('row')
      .filter({ hasText: 'Forced member sign-out' })
    await expect(events).toHaveCount(2)
    await expect(events.filter({ hasText: name })).toHaveCount(2)
    expect(writes).toBe(3)
  } finally {
    await first.close()
    await second.close()
  }
})
