import { expect, test, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
const button = (p: Page, name: string) =>
  p.getByRole('button', { name, exact: true })
test.use({ trace: 'off', screenshot: 'off' })
test('Private project membership limits what the author sees after removal', async ({
  browser,
  page,
  baseURL,
}) => {
  const origin = 'http://127.0.0.1:43173'
  expect(baseURL).toBe(origin)
  const peer = await browser.newPage({
    locale: 'en-US',
    viewport: { width: 375, height: 740 },
  })
  async function call(p: Page, data: object) {
    const res = await p.request.post(origin + '/api/workspace', {
      data,
      headers: { Origin: origin },
      maxRedirects: 0,
    })
    expect(res.ok()).toBeTruthy()
    return res.json()
  }
  try {
    const { workspace: w } = await call(page, {
      action: 'register',
      name: 'Demo Owner',
      organization: 'Project drill',
      password: randomUUID(),
    })
    const { invite } = await call(page, {
      action: 'invite',
      role: 'member',
      actorId: w.actor.id,
      sessionTag: w.sessionTag,
    })
    await call(peer, {
      action: 'join',
      invite,
      name: 'Demo Author',
      password: randomUUID(),
    })
    await page.setViewportSize({ width: 375, height: 740 })
    for (const p of [page, peer]) await p.goto(origin + '/#workspace')
    await button(page, 'Projects').click()
    await page.getByLabel('Project name').fill('Private Alpha')
    await button(page, 'Create project').click()
    await expect(button(page, 'Add Demo Author')).toBeVisible()
    expect((await call(peer, { action: 'state' })).workspace.projects).toEqual(
      [],
    )
    await button(page, 'Add Demo Author').click()
    await expect(button(page, 'Remove Demo Author')).toBeVisible()
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    await button(peer, 'Refresh').click()
    await peer.getByText('Add contribution', { exact: true }).click()
    const choice = peer.getByLabel('Contribution project')
    await expect(choice).toHaveValue('')
    await choice.selectOption({ label: 'Private Alpha' })
    await peer.getByLabel('Contribution title').fill('Scoped evidence')
    await peer.getByLabel('Source reference').fill('Sample 1')
    await peer
      .getByLabel('Evidence', { exact: true })
      .fill('Synthetic project example')
    await button(peer, 'Submit for review').click()
    await expect(peer.getByRole('article')).toContainText('Scoped evidence')
    expect(
      await peer.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    page.once('dialog', (dialog) => dialog.accept())
    await button(page, 'Remove Demo Author').click()
    await expect(button(page, 'Add Demo Author')).toBeVisible()
    await button(peer, 'Refresh').click()
    await expect(peer.getByText('Scoped evidence')).toHaveCount(0)
    const fresh = (await call(peer, { action: 'state' })).workspace
    expect(fresh.items).toHaveLength(0)
    expect(fresh.projects).toHaveLength(0)
    await button(page, 'Contributions').click()
    await expect(page.getByText(/Author outside project/)).toBeVisible()
    await expect(button(page, 'Verify role')).toHaveCount(0)
    const owner = (await call(page, { action: 'state' })).workspace
    expect(owner.items[0].projectId).toBe(owner.projects[0].id)
    await button(page, 'Projects').click()
    await page.getByLabel('Project role for Demo Author').selectOption('viewer')
    await button(page, 'Add Demo Author').click()
    await expect(button(page, 'Remove Demo Author')).toBeVisible()
    const readOnly = (await call(peer, { action: 'state' })).workspace
    expect(readOnly.projects).toEqual([
      { id: owner.projects[0].id, name: 'Private Alpha', role: 'viewer' },
    ])
    expect(readOnly.items).toHaveLength(0)
    for (const [p, s] of [
      [peer, fresh],
      [page, owner],
    ] as const)
      await call(p, {
        action: 'logout',
        actorId: s.actor.id,
        sessionTag: s.sessionTag,
      })
  } finally {
    await peer.close()
  }
})

test('Scoped review authority does not grant workspace access and ends on downgrade', async ({
  browser,
  page,
  baseURL,
}) => {
  test.setTimeout(60000)
  const origin = 'http://127.0.0.1:43173'
  expect(baseURL).toBe(origin)
  const peer = await browser.newPage({
    locale: 'en-US',
    viewport: { width: 375, height: 740 },
  })
  async function call(p: Page, data: object) {
    const res = await p.request.post(origin + '/api/workspace', {
      data,
      headers: { Origin: origin },
      maxRedirects: 0,
    })
    expect(res.ok()).toBeTruthy()
    return res.json()
  }
  try {
    const { workspace: w } = await call(page, {
      action: 'register',
      name: 'Demo Owner',
      organization: 'Role drill',
      password: randomUUID(),
    })
    const owner = { actorId: w.actor.id, sessionTag: w.sessionTag }
    const { invite } = await call(page, {
      action: 'invite',
      role: 'member',
      ...owner,
    })
    const { workspace: m } = await call(peer, {
      action: 'join',
      invite,
      name: 'Demo Reader',
      password: randomUUID(),
    })
    const { workspace: a } = await call(page, {
      action: 'createProject',
      name: 'Project Alpha',
      ...owner,
    })
    const projectId = a.projects[0].id
    const project = { id: projectId, name: 'Project Alpha' }
    await call(page, {
      action: 'setProjectMember',
      projectId,
      uid: m.actor.id,
      revision: 1,
      enabled: true,
      ...owner,
    })
    await call(page, {
      action: 'create',
      projectId,
      title: 'Project approval',
      role: 'write',
      source: 'Example A',
      evidence: 'Demo only',
      ...owner,
    })
    await page.setViewportSize({ width: 375, height: 740 })
    for (const p of [page, peer]) await p.goto(origin + '/#workspace')
    const update = async (role: string) => {
      await button(page, 'Projects').click()
      await page.getByLabel('Project role for Demo Reader').selectOption(role)
      const result = page.waitForResponse(
        (r) =>
          r.url().endsWith('/api/workspace') &&
          r.request().postDataJSON()?.action === 'setProjectRole',
      )
      await button(page, 'Save role for Demo Reader').click()
      expect((await result).ok()).toBe(true)
      await expect(button(page, 'Save role for Demo Reader')).toBeDisabled()
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true)
    }
    await update('reviewer')
    await button(page, 'Contributions').click()
    const sibling = await page.context().newPage()
    await sibling.goto(page.url())
    await expect(
      sibling.getByText('Assigned · 0', { exact: true }),
    ).toBeVisible()
    await page
      .getByLabel('Assign reviewer')
      .selectOption({ label: 'Demo Reader' })
    await button(page, 'Save assignment').click()
    await expect(button(page, 'Clear assignment')).toBeVisible()
    await expect(
      sibling.getByText('Assigned · 1', { exact: true }),
    ).toBeVisible()
    await sibling.close()
    const refresh = peer.waitForResponse(
      (r) =>
        r.url().endsWith('/api/workspace') &&
        r.request().postDataJSON()?.action === 'state',
    )
    await button(peer, 'Refresh').click()
    const { workspace: reviewer } = await (await refresh).json()
    expect(reviewer.projects).toEqual([{ ...project, role: 'reviewer' }])
    await expect(button(peer, 'Verify role')).toBeVisible()
    await expect(button(peer, 'SOP review')).toHaveCount(0)
    await button(peer, 'Verify role').click()
    await expect(button(peer, 'Verify role')).toHaveCount(0)
    await button(page, 'Refresh').click()
    await expect(page.getByRole('article')).toContainText('Verified')
    await update('member')
    await button(peer, 'Refresh').click()
    await expect(peer.getByText('Project approval')).toHaveCount(0)
    const { workspace: fresh } = await call(peer, { action: 'state' })
    expect(fresh.actor.role).toBe('member')
    expect(fresh.projects).toEqual([{ ...project, role: 'member' }])
    expect(fresh.items).toHaveLength(0)
    const { workspace: current } = await call(page, { action: 'state' })
    expect(current.projects[0]).toMatchObject({
      ...project,
      role: 'owner',
      revision: 4,
      memberIds: [m.actor.id],
      memberRoles: { [m.actor.id]: 'member' },
    })
    expect(current.items[0].state).toBe('verified')
    expect(current.items[0].assignedReviewer).toBeUndefined()
    await test.step('A stale wallet selection is cleared after a second downgrade', async () => {
      const user = { actorId: m.actor.id, sessionTag: m.sessionTag }
      const result = await call(peer, {
        action: 'create',
        ...user,
        projectId,
        title: 'Old receipt',
        role: 'write',
        source: 'Example A',
        evidence: 'Demo only',
      })
      expect(result.workspace.projects).toEqual([
        { ...project, role: 'member' },
      ])
      const id = result.workspace.items[0].id
      await call(page, {
        action: 'verify',
        ...owner,
        id,
        version: 1,
        revision: 1,
      })
      await call(page, {
        action: 'grant',
        ...owner,
        id,
        version: 1,
        revision: 2,
      })
      await call(peer, {
        action: 'confirm',
        ...user,
        id,
        version: 1,
        revision: 3,
      })
      await peer.goto(origin + '/#workspace')
      await button(peer, 'My profile').click()
      await peer.getByLabel(/Old receipt · v1/).check()
      await call(page, {
        ...owner,
        action: 'setProjectRole',
        uid: m.actor.id,
        revision: current.projects[0].revision,
        projectId,
        role: 'viewer',
      })
      const downloads: string[] = []
      peer.on('download', (file) => downloads.push(file.suggestedFilename()))
      const denied = peer.waitForResponse(
        (r) =>
          r.url().endsWith('/api/workspace') &&
          r.request().postDataJSON()?.action === 'wallet',
      )
      await button(peer, 'Download selected').click()
      expect((await denied).status()).toBe(409)
      await expect(button(peer, 'Contributions')).toBeVisible()
      await expect(peer.getByText('No visible records yet.')).toBeVisible()
      await expect(peer.getByText(/Old receipt/)).toHaveCount(0)
      expect(downloads).toEqual([])
    })
    for (const [p, s] of [
      [peer, fresh],
      [page, current],
    ] as const)
      await call(p, {
        action: 'logout',
        actorId: s.actor.id,
        sessionTag: s.sessionTag,
      })
  } finally {
    await peer.close()
  }
})
