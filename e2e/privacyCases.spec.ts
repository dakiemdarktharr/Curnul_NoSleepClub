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

test('Author checks a private request once despite a lost response, owner closes it', async ({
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
    const invitation = await execute(
      {
        action: 'invite',
        actorId: w.actor.id,
        sessionTag: w.sessionTag,
        role: 'member',
      },
      result.cookie,
      dir,
    )
    if (!invitation.body.ok || !invitation.body.invite) throw Error('invite')
    const author = await execute(
      {
        action: 'join',
        name: 'Author',
        invite: invitation.body.invite,
        password: randomUUID(),
      },
      '',
      dir,
    )
    if (!author.body.ok || !author.body.workspace || !author.cookie)
      throw Error('join')
    const session = {
      actorId: author.body.workspace.actor.id,
      sessionTag: author.body.workspace.sessionTag,
    }
    const create = {
      ...session,
      action: 'create',
      title: 'QA checklist',
      role: 'test',
      source: 'DEMO-A',
      evidence: 'Clean sample',
    }
    const first = await execute(create, author.cookie, dir)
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
      author.cookie,
      dir,
    )
    const third = await execute(
      {
        ...create,
        action: 'revise',
        id,
        version: 2,
        revision: 2,
        evidence: 'Latest sample',
      },
      author.cookie,
      dir,
    )
    if (!third.body.ok) throw Error('third revision')
    const marker = 'history@example.invalid'
    await access(
      w.code,
      false,
      async (db) => {
        db.prepare(
          "UPDATE work_history SET revision=json_set(revision,'$.title',?) WHERE item=? AND json_extract(event,'$.version') IN (1,2)",
        ).run(marker, id)
      },
      dir,
    )
    let snapshot = 0
    let cookie = result.cookie
    const sent: string[] = []
    await page.route('**/api/workspace', async (route) => {
      const payload = route.request().postDataJSON()
      sent.push(JSON.stringify(payload))
      const { body } = await execute(payload, cookie, dir)
      expect(JSON.stringify(body)).not.toContain(marker)
      if (payload.action === 'ackPrivacy')
        return route.fulfill({
          status: 503,
          json: { ok: false, error: 'UNAVAILABLE' },
        })
      await route.fulfill({
        json: body,
        headers: { 'X-Curnul-Snapshot-At': String(snapshot || Date.now()) },
      })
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
        '2 / 3',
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
    const save = async (version: number, status: string, hours?: string) => {
      const form = list
        .locator('form')
        .filter({ hasText: 'Record 1 · v' + version })
      await form.locator('select[name=status]').selectOption(status)
      if (hours) {
        const due = form.getByLabel('Time to check')
        await expect(due).toHaveValue('')
        await due.selectOption(hours)
      }
      await form.getByRole('button', { name: 'Save status' }).click()
      await expect(form.locator('[data-step]')).toHaveAttribute(
        'data-step',
        status,
      )
    }
    await save(1, 'assigned', '48')
    await save(2, 'assigned', '24')
    await expect(list.locator('form').first()).toContainText('Record 1 · v2')
    const deadline = await list
      .locator('time.case-deadline')
      .first()
      .getAttribute('datetime')
    expect(deadline).toBeTruthy()
    snapshot = Date.parse(deadline!) - 60000
    // Client clock is two hours fast. The server snapshot takes precedence.
    await page.clock.install({ time: new Date(snapshot + 7200000) })
    cookie = author.cookie
    await page.reload()
    const tasks = page.locator('.author-checks')
    await expect(tasks).toContainText('email address')
    await expect(tasks.locator('form')).toHaveCount(2)
    await expect(tasks.locator('time.case-deadline').first()).toHaveAttribute(
      'datetime',
      deadline!,
    )
    await expect(
      tasks.getByRole('button', { name: 'Overdue 0' }),
    ).toBeDisabled()
    snapshot += 61000
    await page.clock.fastForward(61000)
    await tasks.getByRole('button', { name: 'Overdue 1' }).click()
    await expect(tasks.locator('form')).toHaveCount(1)
    await expect(tasks).toContainText('Record 1 · v2')
    await expect(tasks.locator('time.case-deadline')).toContainText('Overdue')
    await expect(page.locator('.privacy-cases select')).toHaveCount(0)
    await tasks.getByRole('button', { name: /Open current record/ }).click()
    await expect(page.locator('#record-' + id)).toBeFocused()
    await tasks.getByRole('checkbox').check()
    await tasks.getByRole('button', { name: 'Confirm check' }).click()
    await expect(page.getByText(/Receipt unconfirmed/)).toBeVisible()
    await expect(tasks).toContainText('Awaiting owner review')
    await expect(tasks.locator('.case-deadline')).toHaveCount(1)
    await expect(tasks.getByRole('checkbox')).toHaveCount(1)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320)
    cookie = result.cookie
    await page.reload()
    await scan()
    await save(2, 'closed')
    await save(1, 'open')
    await expect(panel.locator('.revision-summary dd')).toHaveText([
      '1 / 1',
      '2 / 3',
    ])
    cookie = author.cookie
    await page.reload()
    await expect(page.locator('.ws-stats')).toBeVisible()
    await expect(tasks).toHaveCount(0)
    expect(
      sent.filter((s) => JSON.parse(s).action === 'ackPrivacy'),
    ).toHaveLength(1)
    expect(sent.join('')).not.toContain(marker)
  } finally {
    await page.close()
    await rm(dir, { recursive: true, force: true })
  }
})
