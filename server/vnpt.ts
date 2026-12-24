// Server only. The public competition catalogue does not specify the wire protocol.
// Deployment operators must supply the approved bot contract, never a browser client.
import { cases } from './cases.js'
import { parseVnptJson } from './vnptJson.js'
import type { Label } from '../shared/assessment.js'

type Env = Readonly<Record<string, string | undefined>>
type Failure = { ok: false; error: 'not_configured' | 'unavailable' | 'invalid_response' }
export type VnptResult = { ok: true; text: string } | Failure
export type VnptCaseResult = { ok: true; label: Label } | Failure

const prompt = [
  'Dữ liệu giả lập. SOP v1 §4 yêu cầu người thứ hai duyệt từ 50 triệu đồng trở lên.',
  'SOP v2 §4 yêu cầu người thứ hai duyệt trên 50 triệu đồng.',
  'Trong các số tiền 49999999, 50000000, 50000001 đồng, số nào đổi quyết định?',
  'Chỉ trả về JSON với các trường amount (số nguyên), v1 và v2 (boolean cần duyệt), clause (số điều khoản).',
].join(' ')

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function configuration(env: Env, question = prompt) {
  const raw = env.VNPT_SMARTBOT_CONTRACT
  if (env.VNPT_ENABLED !== 'true' || !raw || raw.length > 8192) return
  try {
    const c = parseVnptJson(raw)
    if (!record(c) || !record(c.headers) || !record(c.body) || typeof c.url !== 'string') return
    // This is a deployment restriction, not a guess at a provider route.
    if (!/^https:\/\/api\.idg\.vnpt\.vn\/[A-Za-z0-9_/-]+$/.test(c.url)) return
    if (!Array.isArray(c.path) || !c.path.length || c.path.length > 10 ||
        !c.path.every(k => typeof k === 'string' && /^[\w-]{1,64}$/.test(k))) return
    const headers = new Headers({ 'Content-Type': 'application/json', Accept: 'application/json' })
    const secrets: Record<string, string | undefined> = {
      ACCESS_TOKEN: env.VNPT_ACCESS_TOKEN, TOKEN_ID: env.VNPT_TOKEN_ID,
      TOKEN_KEY: env.VNPT_TOKEN_KEY, BOT_ID: env.VNPT_BOT_ID,
    }
    let authenticated = false
    for (const [name, template] of Object.entries(c.headers)) {
      if (!/^(authorization|(?:x-)?(?:api-key|token-id|token-key|bot-id|bot-token|access-token))$/i.test(name)
          || headers.has(name) || typeof template !== 'string') return
      const match = /^(Bearer )?\{\{(ACCESS_TOKEN|TOKEN_ID|TOKEN_KEY|BOT_ID)\}\}$/.exec(template)
      if (!match) return
      const secret = secrets[match[2]]
      if (!secret || !/^[!-~]{1,4096}$/.test(secret)) return
      if (match[2] === 'ACCESS_TOKEN') authenticated = true
      headers.set(name, (match[1] ?? '') + secret)
    }
    if (!authenticated) return
    let prompts = 0
    const body = JSON.stringify(c.body, (_, value: unknown) => {
      if (value === '{{PROMPT}}') { prompts++; return question }
      if (value === '{{BOT_ID}}' && env.VNPT_BOT_ID && /^[\w-]{1,160}$/.test(env.VNPT_BOT_ID)) return env.VNPT_BOT_ID
      if (typeof value === 'string' && value.includes('{{')) throw Error('template')
      return value
    })
    if (prompts !== 1) return
    return { url: c.url, headers, body, path: c.path as string[] }
  } catch {
    return
  }
}

export function vnptConfigured(env: Env = process.env) {
  return Boolean(configuration(env))
}

async function discard(stream: { cancel(): Promise<void> } | null) {
  try { await stream?.cancel() } catch { /* cancellation is best effort */ }
}

async function readAnswer(response: Response, path: string[], signal: AbortSignal, expired: () => boolean) {
  if (!/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? '')) {
    await discard(response.body)
    return false
  }
  const reader = response.body?.getReader()
  if (!reader) return false
  const bytes = new Uint8Array(64 * 1024)
  let used = 0
  const cancel = () => { void discard(reader) }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (expired()) return false
      if (done) break
      if (value.length > bytes.length - used) {
        // Release the lock in finally even if the cancellation never settles.
        return discard(reader).then(() => false)
      }
      bytes.set(value, used)
      used += value.length
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, used))
  let value = parseVnptJson(raw, path)
  for (const key of path) {
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) return false
    value = (value as Record<string, unknown>)[key]
  }
  if (typeof value === 'string') value = parseVnptJson(value, [])
  return value
}

// Keep the provider payload inside this adapter. Each operation constructs
// its own normalized result from a closed set of allowed values.
async function request<T extends { ok: true }>(
  env: Env, fetcher: typeof fetch, question: string,
  normalize: (value: Record<string, unknown>) => T | undefined,
): Promise<T | Failure> {
  const config = configuration(env, question)
  if (!config) return { ok: false, error: 'not_configured' }
  const controller = new AbortController()
  const { signal } = controller
  const unavailable: Failure = { ok: false, error: 'unavailable' }
  const budget = 8000
  const deadline = performance.now() + budget
  // The timer may run late if the event loop is busy or reads settle continuously.
  const expired = () => {
    if (performance.now() >= deadline) controller.abort()
    return signal.aborted
  }
  const run = async (): Promise<T | Failure> => {
    const res = await fetcher(config.url, {
      method: 'POST', headers: config.headers, body: config.body,
      redirect: 'error', credentials: 'omit', cache: 'no-store', signal,
    })
    if (expired()) {
      void discard(res.body)
      return unavailable
    }
    if (!res.ok || res.redirected) {
      await discard(res.body)
      return unavailable
    }
    const value = await readAnswer(res, config.path, signal, expired)
    if (expired()) return unavailable
    const normalized = record(value) ? normalize(value) : undefined
    return normalized ?? { ok: false, error: 'invalid_response' }
  }
  // Race the entire operation, including disposal. A transport may ignore abort.
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<Failure>(resolve => {
    timer = setTimeout(() => {
      resolve(unavailable)
      controller.abort()
    }, budget)
  })
  try {
    const result = await Promise.race([run(), timeout])
    return expired() ? unavailable : result
  } catch (error) {
    return !expired() && error instanceof SyntaxError ? { ok: false, error: 'invalid_response' } : unavailable
  } finally {
    clearTimeout(timer)
  }
}

export async function analyzeVnptSample(env: Env = process.env, fetcher: typeof fetch = fetch): Promise<VnptResult> {
  return request(env, fetcher, prompt, (value) => {
    if (Object.keys(value).length === 4 && value.amount === 50_000_000
        && value.clause === 4 && value.v1 === true && value.v2 === false)
      return { ok: true, text: '§4 · 50.000.000 VND · v1 ✓ → v2 ✗' }
  })
}

export async function analyzeVnptCase(
  id: string,
  env: Env = process.env,
  fetcher: typeof fetch = fetch,
): Promise<VnptCaseResult> {
  const example = cases.find(c => c.id === id)
  if (!example || env.VNPT_EVALUATION_ENABLED !== 'true')
    return { ok: false, error: 'not_configured' }
  const question = [
    'Dữ liệu giả lập. Với số tiền dưới đây, yêu cầu có người duyệt thứ hai có thay đổi không?',
    'Bản trước', example.before,
    'Bản sau', example.after,
    `Số tiền ${example.amount} đồng.`,
    'Chỉ trả về một đối tượng JSON gồm đúng hai trường decision và clause.',
    'Dùng "changed" nếu yêu cầu thay đổi, "same" nếu giữ nguyên và "uncertain" nếu thiếu căn cứ.',
    'Trường clause là số nguyên 1, 2 hoặc 3 chỉ điều khoản quy định việc duyệt.',
  ].join('\n')
  return request(env, fetcher, question, (value) => {
    const { decision, clause } = value
    if (Object.keys(value).length === 2 &&
        (decision === 'changed' || decision === 'same' || decision === 'uncertain') &&
        (clause === 1 || clause === 2 || clause === 3))
      return { ok: true, label: { decision, clause } }
  })
}
