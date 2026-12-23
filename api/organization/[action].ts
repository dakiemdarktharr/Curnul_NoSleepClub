import type { IncomingMessage, ServerResponse } from 'node:http'
import * as oidc from 'openid-client'
import { EncryptJWT, jwtDecrypt } from 'jose'
import { organization, type Organization } from '../../server/organization.js'
import { federatedLogin, lifetime } from '../../server/service.js'

const callback = '/api/organization/callback'
function provider(c: Organization) {
  const client = new oidc.Configuration(
    {
      issuer: c.issuer,
      authorization_endpoint: c.authorize,
      token_endpoint: c.token,
      jwks_uri: c.jwks,
      response_types_supported: ['code'],
      id_token_signing_alg_values_supported: ['RS256'],
    },
    c.clientId,
    { client_secret: c.clientSecret, id_token_signed_response_alg: 'RS256' },
    oidc.ClientSecretBasic(c.clientSecret),
  )
  if (c.appOrigin.startsWith('http://')) oidc.allowInsecureRequests(client)
  client.timeout = 7
  oidc.enableNonRepudiationChecks(client)
  return client
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
  localAction?: string,
) {
  const path = req.url?.split('?')[0]
  const action =
    typeof localAction === 'string' ? localAction : path?.split('/').at(-1)
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  const send = (status: number, payload: object) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.statusCode = status
    res.end(JSON.stringify(payload))
  }
  const redirect = (ok: boolean) => {
    res.statusCode = 303
    res.setHeader(
      'Location',
      ok ? '/#workspace' : '/?organization=failed#workspace',
    )
    res.end()
  }
  const secure =
    !!process.env.VERCEL || !!(req.socket as { encrypted?: boolean }).encrypted
  const origin = (secure ? 'https://' : 'http://') + req.headers.host
  const c = organization()
  if (action === 'status' && req.method === 'GET')
    return send(200, { available: !!c && c.appOrigin === origin })
  if (!c || c.appOrigin !== origin) return send(404, { available: false })
  const name = secure ? '__Host-curnul-oidc' : 'curnul-oidc-local'
  const attributes = '; Path=/; HttpOnly' + (secure ? '; Secure' : '')
  const flowCookie = (value: string) =>
    name +
    '=' +
    value +
    attributes +
    '; SameSite=Lax; Max-Age=' +
    (value ? 300 : 0)
  const key = Buffer.from(c.flowKey, 'hex')
  const audience = JSON.stringify([
    c.appOrigin,
    c.workspace,
    c.clientId,
    c.issuer,
  ])
  if (action === 'start' && req.method === 'POST') {
    if (
      req.headers.origin !== origin ||
      !/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')
    )
      return send(403, { available: false })
    try {
      const verifier = oidc.randomPKCECodeVerifier()
      const state = oidc.randomState(),
        nonce = oidc.randomNonce()
      const url = oidc.buildAuthorizationUrl(provider(c), {
        redirect_uri: origin + callback,
        response_type: 'code',
        scope: 'openid',
        state,
        nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
        code_challenge_method: 'S256',
      })
      const flow = await new EncryptJWT({ verifier, state, nonce })
        .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
        .setAudience(audience)
        .setIssuedAt()
        .setExpirationTime('5m')
        .encrypt(key)
      res.setHeader('Set-Cookie', flowCookie(flow))
      return send(200, { url: url.href })
    } catch {
      return send(503, { available: false })
    }
  }
  if (action !== 'callback' || req.method !== 'GET')
    return send(405, { available: false })
  res.setHeader('Set-Cookie', flowCookie(''))
  try {
    const cookie = req.headers.cookie
      ?.split(/;\s*/)
      .find((v) => v.startsWith(name + '='))
      ?.slice(name.length + 1)
    if (!cookie || !req.url || req.url.length > 4096) return redirect(false)
    const { payload: p } = await jwtDecrypt(cookie, key, {
      audience,
      keyManagementAlgorithms: ['dir'],
      contentEncryptionAlgorithms: ['A256GCM'],
      maxTokenAge: '5m',
    })
    if (
      typeof p.nonce !== 'string' ||
      typeof p.verifier !== 'string' ||
      typeof p.state !== 'string'
    )
      return redirect(false)
    const uri = new URL(origin + callback)
    uri.search = req.url.includes('?')
      ? req.url.slice(req.url.indexOf('?'))
      : ''
    if (
      uri.searchParams.getAll('code').length !== 1 ||
      uri.searchParams.getAll('state').length !== 1 ||
      uri.searchParams.get('state') !== p.state
    )
      return redirect(false)
    const tokens = await oidc.authorizationCodeGrant(provider(c), uri, {
      expectedNonce: p.nonce,
      expectedState: p.state,
      pkceCodeVerifier: p.verifier,
      idTokenExpected: true,
    })
    const claims = tokens.claims()
    if (
      !claims ||
      claims.iss !== c.issuer ||
      typeof claims.sub !== 'string' ||
      claims.aud !== c.clientId ||
      (claims.azp !== undefined && claims.azp !== c.clientId)
    )
      return redirect(false)
    const sid = await federatedLogin(c.issuer, c.clientId, claims.sub)
    res.setHeader('Set-Cookie', [
      flowCookie(''),
      (secure ? '__Host-curnul' : 'curnul-local') +
        '=' +
        sid +
        attributes +
        '; SameSite=Strict; Max-Age=' +
        lifetime,
    ])
    return redirect(true)
  } catch {
    return redirect(false)
  }
}
