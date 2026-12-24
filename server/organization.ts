import { privacyFindings } from '../shared/privacy.js'

type Staff = {
  sub: string
  name: string
  role: 'member' | 'viewer'
  pilotApprover?: boolean
}
export type Organization = {
  workspace: string
  issuer: string
  clientId: string
  appOrigin: string
  authorize: string
  token: string
  jwks: string
  clientSecret: string
  flowKey: string
  pilotReview?: 'organization'
  staff: Staff[]
}

const loopback = (u: URL) =>
  !process.env.VERCEL &&
  u.protocol === 'http:' &&
  ['127.0.0.1', '127.0.0.2'].includes(u.hostname)
function endpoint(value: string) {
  const u = new URL(value)
  if (
    (u.protocol !== 'https:' && !loopback(u)) ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    (u.href !== value && u.origin !== value)
  )
    throw Error('INVALID_CONFIG')
  return u
}

export function organization(): Organization | undefined {
  const raw = process.env.CURNUL_OIDC_CONFIG
  if (!raw || raw.length > 16384) return
  try {
    const c: Organization = JSON.parse(raw)
    if (
      !c ||
      typeof c !== 'object' ||
      typeof c.workspace !== 'string' ||
      !/^[a-f0-9]{20}$/.test(c.workspace) ||
      typeof c.clientId !== 'string' ||
      !/^[A-Za-z0-9._~-]{1,180}$/.test(c.clientId) ||
      typeof c.clientSecret !== 'string' ||
      !/^[!-~]{16,1024}$/.test(c.clientSecret) ||
      typeof c.flowKey !== 'string' ||
      !/^[a-f0-9]{64}$/.test(c.flowKey) ||
      c.clientSecret === c.flowKey ||
      (c.pilotReview !== undefined && c.pilotReview !== 'organization') ||
      !Array.isArray(c.staff) ||
      !c.staff.length ||
      c.staff.length > 49
    )
      return
    const app = endpoint(c.appOrigin),
      issuer = endpoint(c.issuer)
    if (
      app.origin !== c.appOrigin ||
      app.hostname === issuer.hostname ||
      app.protocol !== issuer.protocol
    )
      return
    if (
      [c.authorize, c.token, c.jwks].some(
        (value) => endpoint(value).origin !== issuer.origin,
      )
    )
      return
    const subs = new Set<string>(),
      names = new Set<string>()
    for (const user of c.staff) {
      if (
        !user ||
        typeof user.sub !== 'string' ||
        !/^[!-~]{1,255}$/.test(user.sub) ||
        subs.has(user.sub) ||
        typeof user.name !== 'string' ||
        user.name.length < 2 ||
        user.name.length > 50 ||
        user.name !== user.name.normalize('NFC').trim() ||
        /[\p{Cc}\p{Cf}\p{Cs}@]/u.test(user.name) ||
        privacyFindings(user.name).length ||
        names.has(user.name.toLowerCase()) ||
        (user.role !== 'member' && user.role !== 'viewer') ||
        (user.pilotApprover !== undefined &&
          typeof user.pilotApprover !== 'boolean') ||
        (user.pilotApprover === true && user.role !== 'member')
      )
        return
      subs.add(user.sub)
      names.add(user.name.toLowerCase())
    }
    return c
  } catch {
    return
  }
}

// A recognizable policy in an otherwise invalid deployment can restrict
// unlocking, but can never authorize a reviewer or enable sign-in.
export function pilotOrganization(
  workspace: string,
): Organization | null | undefined {
  const config = organization()
  if (config)
    return config.workspace === workspace &&
      config.pilotReview === 'organization'
      ? config
      : undefined
  try {
    const raw = JSON.parse(process.env.CURNUL_OIDC_CONFIG ?? '')
    if (raw?.workspace === workspace && Object.hasOwn(raw, 'pilotReview'))
      return null
  } catch {
    // No workspace can be identified. Persisted organization locks stay guarded.
  }
}
