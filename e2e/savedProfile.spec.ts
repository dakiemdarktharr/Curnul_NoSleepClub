import { expect, test } from '@playwright/test'
test.use({ trace: 'off', screenshot: 'off', video: 'off' })
test('Saved credentials stay local, group identical entries and never present unsigned rows as detachable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/#wallet')
  const input = page.getByLabel('Credential file')
  await expect(input).toBeVisible()
  const requests: string[] = []
  page.on('request', (r) => {
    if (['xhr', 'fetch'].includes(r.resourceType())) requests.push(r.method())
  })
  const row = { name: 'Synthetic member', version: 2, role: 'test' }
  const load = (value: unknown) =>
    input.setInputFiles({
      name: 'demo.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(value)),
    })
  await load({
    format: 'curnul-private-v1',
    credentials: [row, { ...row, role: 'detect', version: 1 }, row],
  })
  await expect(page.getByText('Unsigned sample copy')).toBeVisible()
  const profile = page.locator('.saved-profile')
  await expect(profile.getByRole('listitem')).toHaveCount(2)
  await expect(profile.getByRole('link')).toHaveCount(0)
  await expect(profile.getByText('× 2')).toBeVisible()
  await profile.getByRole('button', { name: /Testing/ }).click()
  await expect(profile.getByRole('listitem')).toHaveCount(1)
  await expect(profile.getByRole('listitem')).toContainText('Testing · v2')
  await profile.getByRole('button', { name: 'Show all' }).click()
  await expect(profile.getByRole('listitem')).toHaveCount(2)
  await page.getByRole('button', { name: 'VI', exact: true }).click()
  await expect(profile.getByText('Kiểm thử', { exact: true })).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
  await page.getByRole('button', { name: 'EN', exact: true }).click()
  await load({
    format: 'curnul-portable-v1',
    credentials: [row],
    signatures: [],
  })
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(profile).toHaveCount(0)
  await load(row)
  await expect(profile).toBeVisible()
  await page.getByRole('button', { name: 'Clear preview' }).click()
  await expect(profile).toHaveCount(0)
  expect(requests).toEqual([])
})
