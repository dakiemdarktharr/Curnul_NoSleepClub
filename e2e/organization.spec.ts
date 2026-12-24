import { memberGuard } from '../tests/memberGuard'
import { test, expect, type Page } from '@playwright/test'
import { createServer } from 'node:http'
import { randomUUID, randomBytes, createHash } from 'node:crypto'
import { preview } from 'vite'
import { generateKeyPair, exportJWK, SignJWT } from 'jose'

function expectOrganizationSignOut(message: string, vi: boolean) {
  expect(message).toContain(
    vi
      ? 'Chỉ có thể đăng nhập lại khi tổ chức cho phép.'
      : 'Signing in again requires the organization’s permission.',
  )
  expect(message).not.toContain(
    vi ? 'Thành viên có thể đăng nhập lại' : 'They can sign in again',
  )
}

async function checkSuspendedAccess(page: Page) {
  const viewport = page.viewportSize()
  const row = page.locator('.member-access').filter({ hasText: 'Demo Staff' })
  for (const [width, height] of [
    [375, 667],
    [768, 1024],
    [1280, 900],
  ]) {
    await page.setViewportSize({ width, height })
    for (const vi of [true, false]) {
      await page
        .getByRole('button', { name: vi ? 'VI' : 'EN', exact: true })
        .press('Enter')
      const note = row.locator('.member-suspension-note')
      await expect(note).toContainText(
        vi
          ? 'Khôi phục cấu hình có thể kích hoạt lại các phiên chưa hết hạn.'
          : 'Restoring the configuration may reactivate unexpired sessions.',
      )
      await expect(note).toBeVisible()
      expect(
        await row.evaluate(
          (el) =>
            document.documentElement.scrollWidth <= innerWidth &&
            el.scrollWidth <= el.clientWidth,
        ),
      ).toBe(true)
      const role = row.getByRole('combobox')
      await role.press('End')
      await expect(role).toHaveValue('viewer')
      const actions = [
        vi ? 'Đổi vai trò' : 'Update role',
        vi ? 'Buộc đăng xuất Demo Staff' : 'Force sign-out for Demo Staff',
        vi ? 'Xóa' : 'Remove',
      ]
      for (const name of actions) {
        await page.keyboard.press('Tab')
        await expect(
          row.getByRole('button', { name, exact: true }),
        ).toBeFocused()
        let message = ''
        page.once('dialog', async (dialog) => {
          message = dialog.message()
          await dialog.dismiss()
        })
        await page.keyboard.press(name === actions[1] ? 'Space' : 'Enter')
        expect(message).toContain(
          vi
            ? 'Các nhóm khác và nhà cung cấp danh tính không bị ảnh hưởng.'
            : 'Other workspaces and the identity provider are unaffected.',
        )
        if (name === actions[1]) {
          expectOrganizationSignOut(message, vi)
        } else {
          expect(message).toContain(
            vi
              ? 'Chỉ các phiên và quyền truy cập dự án trong nhóm này bị thu hồi.'
              : 'Their sessions end and project access is removed only in this workspace.',
          )
        }
      }
    }
  }
  if (viewport) await page.setViewportSize(viewport)
}

test.use({ trace: 'off', screenshot: 'off', video: 'off' })
test('Organization login requires a signed, bound identity and honors removal', async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(60000)
  const origin = 'http://127.0.0.1:4177',
    callback = origin + '/api/organization/callback'
  const issuer = 'http://127.0.0.2:4178'
  const clientId = 'curnultest',
    clientSecret = randomBytes(24).toString('hex')
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const other = await generateKeyPair('RS256')
  const jwk = {
    ...(await exportJWK(publicKey)),
    kid: 'demo',
    alg: 'RS256',
    use: 'sig',
  }
  let mode = 'state',
    exchanges = 0,
    leaks = 0
  const grants = new Map<string, URLSearchParams>()
  const mock = createServer(async (req, res) => {
    const url = new URL(req.url!, issuer)
    if (req.headers.cookie) leaks++
    const fail = () => {
      res.statusCode = 400
      res.end()
    }
    res.setHeader('Content-Type', 'application/json')
    if (url.pathname === '/jwks')
      return res.end(JSON.stringify({ keys: [jwk] }))
    if (url.pathname === '/authorize') {
      const q = url.searchParams
      if (
        q.get('client_id') !== clientId ||
        q.get('redirect_uri') !== callback ||
        q.get('response_type') !== 'code' ||
        q.get('code_challenge_method') !== 'S256' ||
        !q.get('nonce') ||
        !q.get('state')
      )
        return fail()
      const code = randomUUID()
      grants.set(code, q)
      res.writeHead(302, {
        Location:
          callback +
          '?' +
          new URLSearchParams({
            code,
            state: mode === 'state' ? 'wrong' : q.get('state')!,
          }),
      })
      return res.end()
    }
    if (
      url.pathname !== '/token' ||
      req.method !== 'POST' ||
      req.headers.authorization !==
        'Basic ' + Buffer.from(clientId + ':' + clientSecret).toString('base64')
    )
      return fail()
    exchanges++
    let body = ''
    for await (const part of req) body += part
    const data = new URLSearchParams(body)
    const code = data.get('code')!,
      q = grants.get(code)
    grants.delete(code)
    if (
      !q ||
      data.get('redirect_uri') !== callback ||
      data.get('grant_type') !== 'authorization_code' ||
      createHash('sha256')
        .update(data.get('code_verifier') ?? '')
        .digest('base64url') !== q.get('code_challenge')
    )
      return fail()
    const id_token = await new SignJWT({
      nonce: mode === 'nonce' ? 'wrong' : q.get('nonce'),
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'demo' })
      .setIssuer(issuer)
      .setAudience(mode === 'aud' ? 'other' : clientId)
      .setSubject(mode === 'subject' ? 'unknown' : 'demo-user')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(mode === 'signature' ? other.privateKey : privateKey)
    res.end(
      JSON.stringify({
        id_token,
        access_token: randomUUID(),
        token_type: 'Bearer',
        expires_in: 300,
      }),
    )
  })
  const old = process.env.CURNUL_OIDC_CONFIG
  delete process.env.CURNUL_OIDC_CONFIG
  const context = await browser.newContext({
    locale: 'en-US',
    viewport: { width: 375, height: 760 },
  })
  const peer = await context.newPage()
  const app = await preview({
    preview: { host: '127.0.0.1', port: 4177, strictPort: true },
  })
  const post = (p: Page, data: object, path = '/api/workspace', o = origin) =>
    p.request.post(origin + path, {
      data,
      headers: { Origin: o },
      maxRedirects: 0,
    })
  const call = async (p: Page, data: object) => {
    const r = await post(p, data)
    expect(r.status()).toBe(200)
    return (await r.json()).workspace
  }
  const state = { action: 'state' }
  try {
    await new Promise<void>((resolve, reject) =>
      mock.once('error', reject).listen(4178, '127.0.0.2', resolve),
    )
    const start = '/api/organization/start'
    expect((await post(peer, {}, start)).status()).toBe(404)
    const w = await call(page, {
      action: 'register',
      name: 'Demo Owner',
      password: randomUUID(),
      organization: 'Demo Organization',
    })
    process.env.CURNUL_OIDC_CONFIG = JSON.stringify({
      clientId,
      clientSecret,
      appOrigin: origin,
      issuer,
      authorize: issuer + '/authorize',
      token: issuer + '/token',
      jwks: issuer + '/jwks',
      workspace: w.code,
      flowKey: randomBytes(32).toString('hex'),
      staff: [{ sub: 'demo-user', name: 'Demo Staff', role: 'member' }],
    })
    expect((await post(peer, {}, start, issuer)).status()).toBe(403)
    const legacy = await peer.request.post(origin + start, {
      headers: { Origin: origin, 'Content-Type': 'application/json' },
    })
    expect(legacy.status()).toBe(200)
    await peer.context().clearCookies()
    const login = async () => {
      await peer.goto(origin + '/#workspace')
      await peer
        .getByRole('button', { name: 'Sign in with organization' })
        .click()
    }
    const rejected = async () => {
      await login()
      await expect(peer.getByText(/Organization sign-in failed/)).toBeVisible()
      await expect(peer).toHaveURL(origin + '/#workspace')
      expect(
        (await peer.context().cookies()).some((c) =>
          c.name.startsWith('curnul'),
        ),
      ).toBe(false)
    }
    for (mode of ['state', 'nonce', 'aud', 'signature', 'subject']) {
      await rejected()
      if (mode === 'state') expect(exchanges).toBe(0)
    }
    expect(exchanges).toBe(4)
    mode = 'valid'
    await login()
    await peer.getByRole('button', { name: 'Account', exact: true }).click()
    await expect(peer.locator('input[type=password]')).toHaveCount(0)
    await peer
      .getByRole('button', { name: 'Contributions', exact: true })
      .click()
    await peer.getByText('Add contribution', { exact: true }).click()
    const draft = peer.getByLabel('Contribution title')
    await draft.fill('Demo draft')
    const another = await peer.context().newPage()
    await another.goto(origin + '/#workspace')
    await expect(
      another.getByRole('button', { name: 'Account', exact: true }),
    ).toBeVisible()
    await another.close()
    await expect(draft).toHaveValue('Demo draft')
    const staff = await call(peer, state)
    expect(staff.federated).toBe(true)
    expect(staff.actor.role).toBe('member')
    expect((await call(page, state)).federatedIds).toEqual([staff.actor.id])
    // Upgrade a pre-existing solo lock without reopening it. A server-side
    // designation and an active workspace reviewer role are both required.
    const owner = { actorId: w.actor.id, sessionTag: w.sessionTag }
    await call(page, {
      ...owner,
      action: 'setPilot',
      locked: true,
      revision: 0,
    })
    const configured = JSON.parse(process.env.CURNUL_OIDC_CONFIG!)
    configured.pilotReview = 'organization'
    configured.staff[0].pilotApprover = true
    process.env.CURNUL_OIDC_CONFIG = JSON.stringify(configured)
    const button = (p: Page, name: string) =>
      p.getByRole('button', { name, exact: true })
    const accept = async (p: Page, name: string) => {
      p.once('dialog', (d) => d.accept())
      await button(p, name).click()
    }
    await page.goto(origin + '/#workspace')
    await button(page, 'Members').click()
    const controls = page.locator('.pilot-controls')
    await expect(controls).toContainText('Available · 0')
    await expect(button(page, 'Unlock sharing and downloads')).toHaveCount(0)
    await accept(page, 'Apply organization policy')
    await expect(controls).toContainText('Revision 2')
    await expect(button(page, 'Request unlock')).toHaveCount(0)
    await call(page, {
      ...owner,
      action: 'setRole',
      ...memberGuard(await call(page, state), staff.actor.id),
      role: 'reviewer',
    })
    await peer.goto('about:blank')
    await peer.context().clearCookies()
    // Suspend only this test server's roster while the peer is away.
    const activeConfig = process.env.CURNUL_OIDC_CONFIG
    delete process.env.CURNUL_OIDC_CONFIG
    try {
      await page.reload()
      await button(page, 'Members').press('Enter')
      await checkSuspendedAccess(page)
    } finally {
      process.env.CURNUL_OIDC_CONFIG = activeConfig
    }
    await login()
    await expect(button(peer, 'Account')).toBeVisible()
    await page.reload()
    await button(page, 'Members').click()
    await expect(controls).toContainText('Available · 1')
    await expect(page.locator('.member-suspension-note')).toHaveCount(0)
    let activeSignOut = ''
    page.once('dialog', async (dialog) => {
      activeSignOut = dialog.message()
      await dialog.dismiss()
    })
    await button(page, 'Force sign-out for Demo Staff').press('Space')
    expectOrganizationSignOut(activeSignOut, false)
    await accept(page, 'Assign current reviewers')
    await accept(page, 'Request unlock')
    await expect(button(page, 'Cancel request')).toBeVisible()
    await peer.reload()
    const review = peer.locator('.pilot-controls')
    await expect(review).toContainText('Organization approval')
    await expect(review).not.toContainText('demo-user')
    expect(
      await peer.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    await accept(peer, 'Approve unlock')
    await expect(peer.locator('[data-pilot]')).toHaveCount(0)
    expect((await call(page, state)).pilot).toEqual({
      locked: false,
      revision: 5,
    })
    await page.reload()
    await button(page, 'Audit log').click()
    const audit = page.locator('.audit-grid')
    await expect(audit).toContainText('Organization policy applied')
    await expect(audit).toContainText('Revision 5 · OIDC')
    await expect(audit).not.toContainText('demo-user')
    const secondOwner = await browser.newPage()
    const second = await call(secondOwner, {
      action: 'register',
      name: 'Second Owner',
      password: randomUUID(),
      organization: 'Demo Studio',
    })
    const { workspace, staff: roster, pilotReview, ...provider } = configured
    process.env.CURNUL_OIDC_CONFIG = JSON.stringify({
      ...provider,
      workspaces: [
        {
          workspace: second.code,
          staff: [{ sub: 'demo-user', name: 'Demo Staff', role: 'viewer' }],
        },
        { workspace, staff: roster, pilotReview },
      ],
    })
    expect(
      await (
        await peer.request.get(origin + '/api/organization/status')
      ).json(),
    ).toEqual({ available: true, requiresWorkspace: true })
    expect((await post(peer, {}, start)).status()).toBe(400)
    expect(
      (await post(peer, { workspace, role: 'member' }, start)).status(),
    ).toBe(400)
    const prior = await call(peer, state)
    expect(prior.code).toBe(w.code)
    await button(peer, 'Sign out').click()
    const enter = async (code: string) => {
      await peer.getByLabel('Organization workspace code').fill(code)
      await button(peer, 'Sign in with organization').click()
    }
    const unknown = randomBytes(10).toString('hex')
    const before = exchanges
    await enter(unknown)
    await expect(peer.getByText(/Organization sign-in failed/)).toBeVisible()
    expect(exchanges).toBe(before)
    // A workspace removed during the redirect cannot fall back to the
    // remaining singleton, even when the identity belongs to both.
    const multi = process.env.CURNUL_OIDC_CONFIG
    const initiated = await post(peer, { workspace: second.code }, start)
    expect(initiated.status()).toBe(200)
    const { url } = await initiated.json()
    expect(url).not.toContain(second.code)
    const grant = await peer.request.get(url, { maxRedirects: 0 })
    expect(grant.status()).toBe(302)
    process.env.CURNUL_OIDC_CONFIG = JSON.stringify(configured)
    const denied = await peer.request.get(grant.headers().location, {
      maxRedirects: 0,
    })
    expect(denied.headers().location).toBe('/?organization=failed#workspace')
    expect(exchanges).toBe(before)
    expect(await call(peer, state)).toBeFalsy()
    const firstOnly = JSON.parse(multi)
    firstOnly.workspaces[0].staff[0].sub = 'another-user'
    process.env.CURNUL_OIDC_CONFIG = JSON.stringify(firstOnly)
    await enter(second.code)
    await expect(peer.getByText(/Organization sign-in failed/)).toBeVisible()
    expect(exchanges).toBe(before + 1)
    expect(await call(peer, state)).toBeFalsy()
    expect((await call(secondOwner, state)).federatedIds).toEqual([])
    process.env.CURNUL_OIDC_CONFIG = multi
    await enter(second.code)
    await expect(button(peer, 'Account')).toBeVisible()
    const viewer = await call(peer, state)
    expect(viewer.code).toBe(second.code)
    expect(viewer.actor.role).toBe('viewer')
    expect(viewer.actor.id).not.toBe(prior.actor.id)
    expect(
      (
        await post(peer, {
          action: 'logout',
          actorId: prior.actor.id,
          sessionTag: prior.sessionTag,
        })
      ).status(),
    ).not.toBe(200)
    expect((await call(peer, state)).code).toBe(second.code)
    await button(peer, 'Sign out').click()
    await enter(w.code)
    await expect(button(peer, 'Account')).toBeVisible()
    expect((await call(peer, state)).actor).toEqual(prior.actor)
    const exchangeCount = exchanges
    const sibling = await context.newPage()
    await sibling.goto(origin + '/#workspace')
    await button(sibling, 'Contributions').click()
    await sibling.getByText('Add contribution', { exact: true }).click()
    await sibling.getByLabel('Contribution title').fill('Private draft')
    const switchTo = async (code: string, cancel = false) => {
      const field = peer.getByLabel('Destination workspace code')
      if (!(await field.isVisible()))
        await peer.getByText('Switch workspace', { exact: true }).click()
      await field.fill(code)
      peer.once('dialog', (d) => (cancel ? d.dismiss() : d.accept()))
      await button(peer, 'Switch').click()
    }
    const heading = (p: Page) => p.locator('h1')
    await switchTo(second.code, true)
    await expect(sibling.getByLabel('Contribution title')).toHaveValue(
      'Private draft',
    )
    await expect(heading(peer)).toHaveText('Demo Organization')
    await switchTo(second.code)
    for (const tab of [peer, sibling]) {
      await expect(heading(tab)).toHaveText('Demo Studio')
      await expect(tab.getByLabel('Contribution title')).toHaveCount(0)
      await expect(tab.locator('.ws-identity-meta')).toContainText('Viewer')
      expect(
        await tab.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true)
    }
    expect((await call(peer, state)).actor).toEqual(viewer.actor)
    await switchTo(unknown)
    await expect(peer.getByRole('alert')).toContainText(
      'Could not switch workspace',
    )
    await expect(heading(peer)).toHaveText('Demo Studio')
    let writes = 0
    await peer.route('**/api/workspace', async (route) => {
      if (route.request().postDataJSON().action !== 'switchWorkspace')
        return route.continue()
      writes++
      const response = await route.fetch()
      expect(response.status()).toBe(200)
      // Browser accepts Set-Cookie, then receives an unreadable payload.
      await route.fulfill({ response, body: '{' })
    })
    await switchTo(w.code)
    await expect(heading(peer)).toHaveText('Demo Organization')
    await expect(heading(sibling)).toHaveText('Demo Organization')
    expect(writes).toBe(1)
    expect(exchanges).toBe(exchangeCount)
    await peer.unroute('**/api/workspace')
    // Use an independent HTTP client to delay delivery of the winning cookie.
    // The other tab submits its stale session before the winner can notify it.
    const relay = async (drop: boolean) => {
      let sent = 0
      await peer.route('**/api/workspace', async (route) => {
        const req = route.request()
        if (req.postDataJSON().action !== 'switchWorkspace')
          return route.continue()
        sent++
        const response = await request.post(req.url(), {
          headers: { origin, cookie: (await req.allHeaders()).cookie },
          data: req.postDataJSON(),
        })
        expect(response.status()).toBe(200)
        if (drop) return route.abort()
        await sibling.getByText('Switch workspace', { exact: true }).click()
        await sibling.getByLabel('Destination workspace code').fill(second.code)
        await accept(sibling, 'Switch')
        await expect(heading(sibling)).toHaveText('Team workspace')
        await route.fulfill({ response })
      })
      await switchTo(drop ? w.code : second.code)
      for (const tab of [peer, sibling]) {
        await expect(heading(tab)).toHaveText(
          drop ? 'Team workspace' : 'Demo Studio',
        )
      }
      expect(sent).toBe(1)
      await peer.unroute('**/api/workspace')
    }
    await relay(false)
    await relay(true)
    expect(await call(peer, state)).toBeFalsy()
    expect(exchanges).toBe(exchangeCount)
    await sibling.close()
    await enter(w.code)
    await expect(heading(peer)).toHaveText('Demo Organization')
    await secondOwner.close()
    process.env.CURNUL_OIDC_CONFIG = JSON.stringify(configured)
    await call(page, {
      action: 'remove',
      ...memberGuard(await call(page, state), staff.actor.id),
      actorId: w.actor.id,
      sessionTag: w.sessionTag,
    })
    expect(await call(peer, state)).toBeFalsy()
    await peer.goto('about:blank')
    await peer.context().clearCookies()
    await rejected()
    expect(leaks).toBe(0)
  } finally {
    if (old === undefined) delete process.env.CURNUL_OIDC_CONFIG
    else process.env.CURNUL_OIDC_CONFIG = old
    mock.closeAllConnections()
    mock.close()
    await context.close()
    await app.close()
  }
})
