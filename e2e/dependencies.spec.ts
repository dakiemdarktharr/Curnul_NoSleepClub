import { randomUUID } from 'node:crypto'
import { test, expect, type Page } from '@playwright/test'

test.use({
  trace: 'off',
  video: 'off',
  screenshot: 'off',
  locale: 'en-US',
  viewport: { width: 375, height: 812 },
})
test('Owner can trace and clear a cycle without revealing the second contribution to the first author', async ({
  page,
  browser,
}) => {
  const origin = 'http://127.0.0.1:43174'
  const member = await browser.newPage({
    locale: 'en-US',
    viewport: { width: 320, height: 800 },
  })
  const call = async (p: Page, data: object) => {
    const response = await p.request.post(origin + '/api/workspace', {
      headers: { Origin: origin },
      data,
    })
    expect(response.ok()).toBe(true)
    return response.json()
  }
  try {
    const { workspace: admin } = await call(page, {
      action: 'register',
      organization: 'Synthetic workflow',
      name: 'Demo owner',
      password: randomUUID(),
    })
    const ownerFields = {
      actorId: admin.actor.id,
      sessionTag: admin.sessionTag,
    }
    const { invite } = await call(page, {
      action: 'invite',
      role: 'member',
      ...ownerFields,
    })
    const { workspace: user } = await call(member, {
      action: 'join',
      invite,
      name: 'Demo author',
      password: randomUUID(),
    })
    const create = async (
      p: Page,
      actorId: string,
      sessionTag: string,
      title: string,
    ) => {
      const { workspace } = await call(p, {
        action: 'create',
        actorId,
        sessionTag,
        title,
        requestId: randomUUID(),
        source: title,
        role: 'write',
        evidence: 'Synthetic',
      })
      return workspace.items.find(
        (item: { title: string }) => item.title === title,
      ).id
    }
    const a = await create(member, user.actor.id, user.sessionTag, 'Report A')
    const b = await create(
      page,
      admin.actor.id,
      admin.sessionTag,
      'Private check B',
    )
    await page.goto(origin + '/#workspace')
    const first = page.locator('#record-' + a)
    const second = page.locator('#record-' + b)
    const add = async (id: string, requires: string) => {
      const box = page.locator('#record-' + id)
      await box.locator('.dep-header').click()
      await box.getByLabel('Wait for').selectOption(requires)
      await box.getByRole('button', { name: 'Add prerequisite' }).click()
      await expect(box.locator('.dep-header')).toContainText('Blocked')
    }
    await add(a, b)
    const verify = first.getByRole('button', { name: 'Verify role' })
    await expect(verify).toBeDisabled()
    await add(b, a)
    await expect(first.locator('.dep-cycle')).toContainText('Dependency cycle')
    await expect(first.locator('.dep-cycle button')).toHaveCount(3)
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    await expect(page.locator('.dep-summary strong')).toHaveText(['2', '0'])
    const picker = page.getByLabel('Go to blocked contribution')
    await expect(picker).toHaveCSS('color', 'rgb(32, 28, 38)')
    await expect(picker).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    await picker.selectOption(a)
    await expect(first).toBeFocused()
    const cycle = first.locator('.dep-cycle button')
    await cycle.filter({ hasText: 'Private check B' }).first().click()
    await expect(second).toBeFocused()
    await member.goto(origin + '/#workspace')
    await expect(member.locator('.dep-warning')).toBeVisible()
    await expect(member.locator('body')).not.toContainText('Private check B')
    await expect(member.locator('.dep-cycle')).toHaveCount(0)
    await second.getByRole('button', { name: /Remove prerequisite/ }).click()
    await expect(page.locator('.dep-cycle')).toHaveCount(0)
    await expect(verify).toBeDisabled()
    await first.getByRole('button', { name: /Remove prerequisite/ }).click()
    await expect(verify).toBeEnabled()
    await verify.click()
    await expect(first.locator('.badge.verified')).toBeVisible()
    await expect(page.locator('.dep-summary')).toHaveCount(0)
    await page.getByRole('button', { name: 'Audit log', exact: true }).click()
    await expect(page.locator('.audit-grid')).toContainText(
      'Prerequisite removed',
    )
  } finally {
    await member.close()
  }
})
