import { test, expect, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'

test.use({ trace: 'off', screenshot: 'off', video: 'off' })
test('Pilot credit decisions are reversible and reported by record only to owners', async ({
  browser,
  page,
}) => {
  test.setTimeout(60000)
  const origin = 'http://127.0.0.1:43180'
  const writer = await browser.newPage({
    locale: 'en-US',
    viewport: { width: 375, height: 780 },
  })
  const peer = await browser.newPage({ locale: 'en-US' })
  const button = (p: Page, name: string) =>
    p.getByRole('button', { name, exact: true })
  async function call(p: Page, data: object, status = 200) {
    const r = await p.request.post(origin + '/api/workspace', {
      headers: { Origin: origin },
      data,
      maxRedirects: 0,
    })
    expect(r.status()).toBe(status)
    return r.json()
  }
  try {
    const { workspace: w } = await call(page, {
      action: 'register',
      organization: 'Recognition drill',
      name: 'Demo owner',
      password: randomUUID(),
    })
    const owner = { actorId: w.actor.id, sessionTag: w.sessionTag }
    const join = async (p: Page, role: string, name: string) => {
      const { invite } = await call(page, { action: 'invite', role, ...owner })
      const { workspace } = await call(p, {
        action: 'join',
        name,
        password: randomUUID(),
        invite,
      })
      return { actorId: workspace.actor.id, sessionTag: workspace.sessionTag }
    }
    const member = await join(writer, 'member', 'Demo writer')
    const reviewer = await join(peer, 'reviewer', 'Demo peer')
    const { workspace: created } = await call(writer, {
      action: 'create',
      title: 'Check settlement approval',
      source: 'Demo procedure',
      role: 'test',
      evidence: 'Demo boundary case',
      ...member,
    })
    const ref = { id: created.items[0].id, version: 1 }

    await call(page, {
      action: 'setPilot',
      locked: true,
      revision: 0,
      ...owner,
    })
    await call(
      peer,
      { action: 'verify', revision: 1, ...ref, ...reviewer },
      404,
    )
    await call(page, {
      action: 'assignReviewer',
      revision: 1,
      reviewer: reviewer.actorId,
      ...ref,
      ...owner,
    })
    await call(peer, { action: 'verify', revision: 2, ...ref, ...reviewer })
    for (const [p, actor] of [
      [writer, member],
      [peer, reviewer],
    ] as const) {
      await call(p, { action: 'reviewReport', ...actor }, 403)
      await call(p, { action: 'state' }).then(({ workspace }) =>
        expect(workspace.recognition).toBeUndefined(),
      )
    }
    await call(page, { action: 'confirm', revision: 3, ...ref, ...owner }, 403)
    await call(
      peer,
      { action: 'confirm', revision: 3, ...ref, ...reviewer },
      403,
    )
    await writer.goto(origin + '/#workspace')
    await expect(
      writer.getByText(/Optional. Anyone with record access/),
    ).toBeVisible()
    const check = async (confirmed: number, withdrawn: number) => {
      const { workspace } = await call(page, {
        action: 'reviewReport',
        ...owner,
      })
      expect(workspace.recognition).toHaveLength(4)
      expect(
        workspace.recognition.find((r: { role: string }) => r.role === 'test'),
      ).toEqual({
        role: 'test',
        eligible: 1,
        confirmed,
        withdrawn,
        undecided: 1 - confirmed - withdrawn,
      })
      expect(workspace.credentials).toEqual([])
    }
    await check(0, 0)
    await button(writer, 'Confirm credit').click()
    await expect(button(writer, 'Withdraw consent')).toBeVisible()
    await check(1, 0)
    await button(writer, 'Withdraw consent').click()
    await expect(button(writer, 'Confirm credit')).toBeVisible()
    await check(0, 1)
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto(origin + '/#workspace')
    await button(page, 'Review outcomes').click()
    await expect(
      page.getByRole('heading', { name: 'Recognition choices' }),
    ).toBeVisible()
    await expect(
      page.getByRole('table', { name: 'Recognition by role' }),
    ).toBeVisible()
    const rates = page
      .getByRole('row', { name: /Confirmation rate/ })
      .getByRole('cell')
    await expect(rates).toHaveText(['—', '—', '0%', '—'])
    for (const locale of ['VI', 'EN']) {
      await button(page, locale).click()
      await expect(
        page.getByRole('heading', {
          name: locale === 'VI' ? 'Lựa chọn ghi công' : 'Recognition choices',
        }),
      ).toBeVisible()
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true)
    }
    await button(writer, 'Confirm credit').click()
    await expect(button(writer, 'Withdraw consent')).toBeVisible()
    await check(1, 0)
    expect(
      (await call(page, { action: 'state' })).workspace.recognition,
    ).toBeUndefined()
  } finally {
    await writer.close()
    await peer.close()
  }
})
