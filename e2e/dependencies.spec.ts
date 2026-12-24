import { randomUUID } from 'node:crypto'
import { test, expect, type Page, type Browser } from '@playwright/test'

test.use({
  trace: 'off',
  video: 'off',
  screenshot: 'off',
  locale: 'en-US',
  viewport: { width: 375, height: 812 },
})
async function setup(page: Page, browser: Browser) {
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
    expect(
      response.ok(),
      String((data as { action: string }).action) + ' ' + response.status(),
    ).toBe(true)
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
    return { origin, member, call, admin, ownerFields, user, create }
  } catch (error) {
    await member.close()
    throw error
  }
}
test('Reopened approvals require independent review and new sharing permissions', async ({
  page,
  browser,
}) => {
  const { origin, member, call, ownerFields, user, create } = await setup(
    page,
    browser,
  )
  try {
    const authorFields = { actorId: user.actor.id, sessionTag: user.sessionTag }
    const upstream = await create(
      member,
      user.actor.id,
      user.sessionTag,
      'Check balances',
    )
    const report = await create(
      member,
      user.actor.id,
      user.sessionTag,
      'Final ledger',
    )
    const command = async (
      action: string,
      id: string,
      version: number,
      revision: number,
      author = false,
      extra: object = {},
    ) =>
      call(author ? member : page, {
        action,
        id,
        version,
        revision,
        ...(author ? authorFields : ownerFields),
        ...extra,
      })
    await command('setDependency', report, 1, 1, false, {
      requires: upstream,
      enabled: true,
    })
    await page.goto(origin + '/#workspace')
    const planner = page.getByRole('button', {
      name: 'Plan reviews',
      exact: true,
    })
    await planner.click()
    const totals = page.locator('.planner-counts strong')
    await expect(totals).toHaveText(['1', '1', '0'])
    await expect(
      page.locator('.ws-planner-list').getByText('Final ledger'),
    ).toHaveCount(0)
    await page.locator('.planner-wait summary').click()
    await page.locator('.planner-wait button').click()
    await expect(page.locator('#record-' + report)).toBeFocused()
    await command('verify', upstream, 1, 1)
    await command('verify', report, 1, 2)
    await command('grant', report, 1, 3)
    await command('confirm', report, 1, 4, true)
    await command('share', report, 1, 5, true)
    await command('changes', upstream, 1, 2, false, { note: 'Check totals' })
    await page.reload()
    const card = page.locator('#record-' + report)
    await page.getByRole('button', { name: 'Review again · 1' }).click()
    await expect(card).toBeFocused()
    await expect(card.locator('.dep-again')).toContainText(
      'prerequisite changed',
    )
    const review = card.getByRole('button', { name: 'Verify role' })
    await expect(review).toBeDisabled()
    await command('revise', upstream, 1, 3, true, {
      title: 'Check balances',
      role: 'write',
      source: 'Sample',
      evidence: 'Updated totals',
    })
    await command('verify', upstream, 2, 4)
    await page.reload()
    await planner.click()
    await expect(totals).toHaveText(['1', '0', '0'])
    await expect(page.locator('.ws-planner-list').first()).toContainText(
      'Final ledger',
    )
    await page.reload()
    await expect(review).toBeEnabled()
    await review.click()
    await expect(card.locator('.badge.verified')).toBeVisible()
    await expect(card.locator('.dep-again')).toHaveCount(0)
    const state = await call(member, { ...authorFields, action: 'state' })
    expect(
      state.workspace.items.find((i: { id: string }) => i.id === report),
    ).toMatchObject({
      version: 2,
      shared: false,
      granted: false,
      confirmed: false,
    })
  } finally {
    await member.close()
  }
})

test('Owner can trace and clear a cycle without revealing the second contribution to the first author', async ({
  page,
  browser,
}) => {
  const { origin, member, admin, user, create } = await setup(page, browser)
  try {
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

test('E · the owner can follow A to D and release B before A without exposing the path to its author', async ({
  page,
  browser,
}) => {
  const { origin, member, call, ownerFields, user, create } = await setup(
    page,
    browser,
  )
  const colleague = await browser.newPage()
  try {
    const { invite } = await call(page, {
      action: 'invite',
      role: 'member',
      ...ownerFields,
    })
    const { workspace: other } = await call(colleague, {
      action: 'join',
      invite,
      name: 'Demo analyst',
      password: randomUUID(),
    })
    const submit = (title: string) =>
      create(colleague, other.actor.id, other.sessionTag, title)
    const e = await submit('E · Old backlog')
    const d = await submit('D · Receipt')
    const c = await submit('C · Approval')
    const b = await submit('B · Reconciliation')
    const a = await create(member, user.actor.id, user.sessionTag, 'A · Ledger')
    const edge = (id: string, requires: string, revision = 1) =>
      call(page, {
        ...ownerFields,
        action: 'setDependency',
        id,
        requires,
        enabled: true,
        version: 1,
        revision,
      })
    await edge(a, b)
    await edge(a, c, 2)
    await edge(b, d)
    await call(page, {
      ...ownerFields,
      action: 'verify',
      id: c,
      version: 1,
      revision: 1,
    })
    await page.goto(origin + '/#workspace')
    const card = (id: string) => page.locator('#record-' + id)
    const verify = (id: string) =>
      card(id).getByRole('button', { name: 'Verify role' })
    const path = card(a).locator('.dep-path')
    const labels = [/A · Ledger/, /B · Reconciliation/, /D · Receipt/]
    await expect(path.locator('li')).toHaveText(labels)
    await page.setViewportSize({ width: 375, height: 900 })
    await page.getByRole('button', { name: 'VI', exact: true }).click()
    await expect(path.getByText('Chuỗi điều kiện đang chờ')).toBeVisible()
    await path
      .getByRole('button', { name: 'Xem phiếu cần duyệt' })
      .press('Enter')
    await expect(card(d)).toBeFocused()
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(375)
    await page.getByRole('button', { name: 'EN', exact: true }).click()
    await expect(card(a).locator('.dep-header')).toContainText('1/2 · Blocked')
    await expect(verify(a)).toBeDisabled()
    await expect(verify(b)).toBeDisabled()
    for (const width of [375, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 })
      await expect(path).toBeVisible()
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true)
    }

    const { workspace } = await call(member, {
      action: 'state',
      actorId: user.actor.id,
      sessionTag: user.sessionTag,
    })
    expect(workspace.dependencies).toEqual([{ id: a, blocked: true }])
    for (const hidden of [b, d, 'Reconciliation', 'Receipt'])
      expect(JSON.stringify(workspace)).not.toContain(hidden)
    await member.goto(origin + '/#workspace')
    await expect(member.locator('.dep-warning')).toBeVisible()
    await expect(member.locator('.dep-path')).toHaveCount(0)

    await call(page, {
      ...ownerFields,
      action: 'changes',
      id: e,
      version: 1,
      revision: 1,
      note: 'Update memo',
    })
    await call(colleague, {
      actorId: other.actor.id,
      sessionTag: other.sessionTag,
      action: 'revise',
      id: e,
      version: 1,
      revision: 2,
      title: 'E · Updated backlog',
      role: 'write',
      source: 'Sample',
      evidence: 'Updated memo',
    })
    await page.reload()
    await expect(card(e)).toContainText('Updated backlog')
    await expect(path.locator('li')).toHaveText(labels)
    await expect(verify(a)).toBeDisabled()
    await path
      .getByRole('button', { name: 'Review prerequisite' })
      .press('Enter')
    await expect(card(d)).toBeFocused()
    await verify(d).click()
    await expect(verify(b)).toBeEnabled()
    await expect(verify(a)).toBeDisabled()
    await expect(path).toHaveCount(0)
    await expect(card(a).locator('.dep-header')).toContainText('1/2 · Blocked')
    await verify(b).click()
    await expect(card(a).locator('.dep-header')).toContainText('2/2 · Ready')
    await expect(verify(a)).toBeEnabled()

    const chain = [a]
    for (const title of ['File', 'Batch', 'Report', 'Release']) {
      const id = await submit(title)
      await edge(id, chain[0])
      chain.unshift(id)
    }
    await page.reload()
    const longPath = card(chain[0]).locator('.dep-path')
    await expect(longPath.locator('li')).toHaveCount(2)
    await expect(longPath).toContainText('via 3 other contributions')
    await card(chain[0]).locator('.dep-header').click()
    await expect(longPath.locator('li')).toHaveText([
      /Release/,
      /Report/,
      /Batch/,
      /File/,
      /A · Ledger/,
    ])
    await longPath.getByRole('button', { name: 'Review prerequisite' }).click()
    await expect(card(a)).toBeFocused()
  } finally {
    await colleague.close()
    await member.close()
  }
})
