import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import type { WorkspaceData } from '../shared/session'

test.use({
  viewport: { width: 375, height: 667 },
  locale: 'en-US',
  trace: 'off',
  screenshot: 'off',
  video: 'off',
})

test('Private profile keeps day selection, keyboard navigation and filters in sync across 2D and 3D', async ({
  page,
  baseURL,
}) => {
  // Isolate registrations from the invite suite's authentication burst limit.
  expect(baseURL).toBe('http://127.0.0.1:43173')
  const origin = 'http://127.0.0.1:43174'
  async function call(data: object): Promise<WorkspaceData> {
    const response = await page.request.post(origin + '/api/workspace', {
      headers: { Origin: origin },
      data,
      maxRedirects: 0,
    })
    expect(response.ok()).toBe(true)
    const result = await response.json()
    expect(result.ok).toBe(true)
    return result.workspace
  }
  const owner = await call({
    action: 'register',
    name: 'Profile Owner',
    organization: 'Private activity test',
    password: randomUUID(),
  })
  const title = 'Private terrain example'
  const created = await call({
    action: 'create',
    requestId: randomUUID(),
    actorId: owner.actor.id,
    sessionTag: owner.sessionTag,
    title,
    role: 'write',
    source: 'Profile example',
    evidence: 'Synthetic only',
  })
  expect(created.items).toHaveLength(1)
  // Use the server event's Vietnam day even on a browser in a different timezone.
  const at = new Date(created.items[0].history[0].at)
  const day = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(at)
  const year = Number(day.slice(0, 4))
  const activeMonth = Number(day.slice(5, 7)) - 1
  const emptyMonth = activeMonth === 0 ? 1 : 0
  const emptyDay = year + (emptyMonth === 0 ? '-01-01' : '-02-01')
  await page.clock.setFixedTime(at)
  await page.goto(origin + '/#workspace')
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true })
  const profile = page.locator('.personal-activity')
  const date = profile.getByLabel('Activity date', { exact: true })
  const metrics = profile.locator('.pa-insights strong')
  const total = metrics.first()
  const displayedYear = profile.locator('.pa-years strong')
  const months = profile.locator('.pa-months').getByRole('button')
  const event = profile.locator('.pa-event')
  const daily = profile.getByRole('group', {
    name: 'Daily outcomes',
    exact: true,
  })
  const verified = profile.getByRole('checkbox', { name: 'Verified only' })
  const fits = async () => {
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    await expect(profile).not.toContainText(/\b(?:895|892)\b/)
  }
  await button('My profile').click()
  await expect(profile.getByText('Only you', { exact: true })).toBeVisible()
  await expect(button('2D')).toHaveAttribute('aria-pressed', 'true')
  await expect(total).toHaveText('1')
  await expect(displayedYear).toHaveText(String(year))
  await expect(metrics).toHaveText(['1', '1', '1'])
  await expect(months).toHaveCount(12)
  await expect(date).toHaveValue(day)
  await expect(event).toContainText(title)
  await fits()

  await months.nth(emptyMonth).click()
  await expect(date).toHaveValue(emptyDay)
  await expect(event).toHaveCount(0)
  await button('3D').click()
  await expect(button('3D')).toHaveAttribute('aria-pressed', 'true')
  await expect(date).toHaveValue(emptyDay)
  await expect(daily).toBeVisible()
  await expect(daily.locator('.pt-block[aria-pressed="true"]')).toBeVisible()
  await months.nth(activeMonth).click()
  await expect(date).toHaveValue(day)
  await expect(event).toContainText(title)
  await fits()

  const picker = profile.getByRole('group', { name: 'Day picker', exact: true })
  await picker.locator('button[aria-label^="' + year + '-03-14"]').click()
  await expect(date).toHaveValue(year + '-03-14')
  await expect(daily.locator('.pt-block[aria-pressed="true"]')).toHaveAccessibleName(
    new RegExp('^' + year + '-03-14'),
  )
  await date.fill(year + '-03-15')
  await expect(event).toHaveCount(day === year + '-03-15' ? 1 : 0)
  const focusTarget = daily.locator('button[tabindex="0"]')
  await expect(focusTarget).toHaveAccessibleName(
    new RegExp('^' + year + '-03-15'),
  )
  await focusTarget.focus()
  for (const [key, suffix] of [
    ['ArrowDown', '-03-16'],
    ['ArrowUp', '-03-15'],
    ['Home', '-01-01'],
    ['End', '-12-31'],
  ]) {
    await page.keyboard.press(key)
    await expect(date).toHaveValue(year + suffix)
    await expect(focusTarget).toBeFocused()
  }
  await button('2D').click()
  await expect(date).toHaveValue(year + '-12-31')
  await expect(daily.locator('[aria-pressed="true"]')).toHaveAccessibleName(
    new RegExp('^' + year + '-12-31'),
  )
  await date.fill(day)
  await expect(event).toContainText(title)
  await button('3D').click()
  await verified.check()
  await expect(metrics).toHaveText(['0', '0', '0'])
  await expect(displayedYear).toHaveText(String(year))
  await expect(event).toHaveCount(0)
  await expect(profile).not.toContainText(title)
  await fits()
  await verified.uncheck()
  await expect(event).toContainText(title)
  await button('Previous year').click()
  await expect(metrics).toHaveText(['0', '0', '0'])
  await expect(displayedYear).toHaveText(String(year - 1))
  await expect(date).toHaveValue(year - 1 + '-01-01')
  await expect(event).toHaveCount(0)
  await expect(months).toHaveCount(12)
  await button('Next year').click()
  await expect(date).toHaveValue(day)
  await expect(event).toContainText(title)
  await expect(button('Next year')).toBeDisabled()
  await fits()
  await button('Contributions').click()
  await expect(profile).toHaveCount(0)
  await button('My profile').click()
  await expect(total).toHaveText('1')
  await expect(displayedYear).toHaveText(String(year))
  await expect(event).toContainText(title)
})
