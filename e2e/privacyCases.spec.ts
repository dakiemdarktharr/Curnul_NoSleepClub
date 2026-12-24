import { expect, test } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execute } from '../server/service'
import { access } from '../server/storage'

test.use({ trace: 'off', screenshot: 'off', video: 'off' })
test('Owner tracks a historic warning without revealing its former contents', async ({
  page,
}) => {
  const dir = await mkdtemp(join(tmpdir(), 'curnul-cases-'))
  try {
    const result = await execute(
      {
        action: 'register',
        name: 'Demo tester',
        organization: 'QA team',
        password: randomUUID(),
      },
      '',
      dir,
    )
    if (!result.body.ok || !result.body.workspace || !result.cookie)
      throw Error('setup')
    const w = result.body.workspace
    const session = { actorId: w.actor.id, sessionTag: w.sessionTag }
    const create = {
      ...session,
      action: 'create',
      title: 'QA checklist',
      role: 'test',
      source: 'DEMO-A',
      evidence: 'Clean sample',
    }
    const first = await execute(create, result.cookie, dir)
    if (!first.body.ok || !first.body.workspace) throw Error('missing fixture')
    const id = first.body.workspace.items[0].id
    await execute(
      {
        ...create,
        action: 'revise',
        id,
        version: 1,
        revision: 1,
        evidence: 'New sample',
      },
      result.cookie,
      dir,
    )
    const marker = 'history@example.invalid'
    await access(
      w.code,
      false,
      async (db) => {
        db.prepare(
          "UPDATE work_history SET revision=json_set(revision,'$.title',?) WHERE item=? AND json_extract(event,'$.version')=1",
        ).run(marker, id)
      },
      dir,
    )
    // Use a disposable synthetic DB so fixtures never touch the user's local workspace.
    let dropResponse = false
    const sent: string[] = []
    await page.route('**/api/workspace', async (route) => {
      const payload = route.request().postDataJSON()
      sent.push(JSON.stringify(payload))
      const { body } = await execute(payload, result.cookie, dir)
      expect(JSON.stringify(body)).not.toContain(marker)
      if (dropResponse && payload.action === 'triagePrivacy')
        return route.fulfill({
          status: 503,
          json: { ok: false, error: 'UNAVAILABLE' },
        })
      await route.fulfill({ json: body })
    })
    await page.setViewportSize({ width: 320, height: 740 })
    await page.goto('/#workspace')
    const panel = page.locator('.privacy-inventory')
    const scan = async () => {
      await panel.locator('summary').click()
      await panel
        .getByRole('button', { name: 'Scan saved versions on server' })
        .click()
      await expect(panel.locator('.revision-summary dd')).toHaveText([
        '1 / 1',
        '1 / 2',
      ])
      await panel
        .getByRole('button', { name: 'Review flagged versions' })
        .click()
    }
    await scan()
    const list = panel.locator('.privacy-cases')
    await expect(list).toContainText('Record 1 · v1')
    await expect(list).toContainText('email address')
    await expect(list).not.toContainText(marker)
    await list.locator('select').selectOption('investigating')
    await list.getByRole('button', { name: 'Save status' }).click()
    await expect(list.locator('[data-step]')).toHaveText('Investigating')
    await page.reload()
    await scan()
    await expect(list.locator('[data-step]')).toHaveText('Investigating')
    await list.locator('select').selectOption('falseAlarm')
    await list.getByRole('button', { name: 'Save status' }).click()
    await expect(list.locator('[data-step]')).toHaveText('False alarm')
    await expect(panel.locator('.revision-summary dd')).toHaveText([
      '1 / 1',
      '1 / 2',
    ])
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320)
    await list.getByRole('button', { name: /Open current record/ }).click()
    await expect(page.locator('#record-' + id)).toBeFocused()
    dropResponse = true
    await list.locator('select').selectOption('open')
    await list.getByRole('button', { name: 'Save status' }).click()
    await expect(page.getByText(/Status update unconfirmed/)).toBeVisible()
    await expect(list).toHaveCount(0)
    await page.reload()
    await scan()
    await expect(list.locator('[data-step]')).toHaveText('Open')
    expect(
      sent.filter((s) => JSON.parse(s).action === 'triagePrivacy'),
    ).toHaveLength(3)
    expect(sent.join('')).not.toContain(marker)
  } finally {
    await page.close()
    await rm(dir, { recursive: true, force: true })
  }
})
