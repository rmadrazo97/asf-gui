// Decisions from the console on this computer: a GitHub device sign-in, the four owner decisions
// (answer, accept, adjust, cancel) and Sync (the factory reads its control repo now). The console server holds every secret: the read key, the console
// key, the GitHub token of each signed-in person and the pending device codes. The browser only ever
// gets a random id in an HttpOnly cookie. Sessions live in memory only, so a restart signs everyone out.
// Remote requests (the Cloudflare address, or anything carrying a Cloudflare header) never decide.
// See docs/security.md.
import { randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'

export const SESSION_COOKIE = 'asf_console'
/** A sign-in lasts 8 hours, or less when GitHub's token expires earlier. */
export const SESSION_MS = 8 * 60 * 60 * 1000
/** How long the factory's /v1/config is reused for the sign-in checks. */
export const CONFIG_CACHE_MS = 15_000
export const GITHUB_DEVICE_CODE_URL = 'https://github.com/login/device/code'
export const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token'
export const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
export const REMOTE_REFUSED = 'decisions are only possible on this computer'
export const SYNC_REMOTE_REFUSED = 'sync is only possible on this computer'
/** The header that carries the signed-in person's GitHub token to the factory (USER_TOKEN_HEADER in @asf/api). */
export const USER_TOKEN_HEADER = 'x-asf-user-token'
export const DECIDE_ACTIONS: readonly string[] = ['answer', 'accept', 'adjust', 'cancel']
const UPSTREAM_TIMEOUT_MS = 10_000

/** Why the console cannot decide here; `no-console-key` is the only one the panel names. */
export type OffCode = 'remote' | 'no-console-key' | 'no-sign-in' | 'door-closed' | 'unavailable'

export interface DecideOptions {
  /** Read key: /v1/config for the sign-in checks. */
  token: string | null
  /** Console key: the decision's own /v1/status read and the decision itself. */
  consoleToken: string | null
  /** Where the console key was looked for, named (never its value) when it is missing. */
  consoleTokenFile: string | null
  upstream: string
  fetch: typeof fetch
  /** Builds the session cookie for this request (guard.ts sessionCookieFor). */
  cookie: (req: IncomingMessage, value: string, maxAgeS?: number) => string
}

interface Pending { clientId: string; deviceCode: string; interval: number; nextPollAt: number; expiresAt: number }
interface Session { githubToken: string; signedInAt: number; expiresAt: number }
type Gate = { ok: true; clientId: string } | { ok: false; code: OffCode; reason: string }

/** Replaces every occurrence of each secret with [redacted]. Empty and null entries are skipped. */
export function redactSecrets(text: string, secrets: readonly (string | null | undefined)[]): string {
  let out = text
  for (const s of secrets) if (s) out = out.split(s).join('[redacted]')
  return out
}

/** Takes `decisionNonce` out of a /v1/status answer, and its value from anywhere else in it; other text passes unchanged. */
export function stripNonce(text: string): string {
  try {
    const body: unknown = JSON.parse(text)
    if (body && typeof body === 'object' && !Array.isArray(body) && 'decisionNonce' in body) {
      const rest: Record<string, unknown> = { ...body }
      const nonce = rest.decisionNonce
      delete rest.decisionNonce
      return redactSecrets(JSON.stringify(rest), [typeof nonce === 'string' ? nonce : null])
    }
  } catch { /* not JSON: nothing to strip */ }
  return text
}

const KEY = /^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,9}$/
const SHA256 = /^[0-9a-f]{64}$/
const NONCE = /^[A-Za-z0-9_-]{43}$/
const CLIENT_ID = /^[A-Za-z0-9._-]{1,64}$/
const CANCEL_REASONS = new Set(['wrong', 'not-worth-it', 'duplicate', 'later'])

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const isKey = (x: unknown): x is string => typeof x === 'string' && KEY.test(x)
const isVersion = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x > 0
const isSha = (x: unknown): x is string => typeof x === 'string' && SHA256.test(x)
const isText = (x: unknown, max: number): x is string => typeof x === 'string' && x.length >= 1 && x.length <= max
const onlyFields = (o: Record<string, unknown>, allowed: readonly string[]) => Object.keys(o).every(k => allowed.includes(k))

function answersOk(x: unknown, recommendedAllowed: boolean): boolean {
  if (!Array.isArray(x) || x.length < 1 || x.length > 5) return false
  return x.every(a => {
    if (!isObj(a) || typeof a.n !== 'number' || !Number.isInteger(a.n) || a.n < 1 || a.n > 5) return false
    if ('text' in a) return onlyFields(a, ['n', 'text']) && isText(a.text, 1000)
    return recommendedAllowed && onlyFields(a, ['n', 'recommended']) && a.recommended === true
  })
}

/**
 * Checks a decision's input against its schema in docs/api/v1-schemas.json (decisions), without
 * userToken, nonce and signedInAt, which the server adds. Returns the input with only the schema's
 * fields, or null when it is malformed or carries any other field.
 */
export function decisionInput(action: string, input: unknown): Record<string, unknown> | null {
  if (!isObj(input) || !isKey(input.key)) return null
  switch (action) {
    case 'answer':
      return onlyFields(input, ['key', 'answers']) && answersOk(input.answers, true) ? { key: input.key, answers: input.answers } : null
    case 'accept':
      return onlyFields(input, ['key', 'confirmKey', 'version', 'sha256']) && isKey(input.confirmKey) && isVersion(input.version) && isSha(input.sha256)
        ? { key: input.key, confirmKey: input.confirmKey, version: input.version, sha256: input.sha256 } : null
    case 'adjust':
      if (input.mode === 'accept') {
        return onlyFields(input, ['key', 'mode', 'confirmKey', 'version', 'sha256', 'answers']) && isKey(input.confirmKey)
          && isVersion(input.version) && isSha(input.sha256) && answersOk(input.answers, false)
          ? { key: input.key, mode: 'accept', confirmKey: input.confirmKey, version: input.version, sha256: input.sha256, answers: input.answers } : null
      }
      if (input.mode === 'triage') {
        return onlyFields(input, ['key', 'mode', 'version', 'note']) && isVersion(input.version) && isText(input.note, 2000)
          ? { key: input.key, mode: 'triage', version: input.version, note: input.note } : null
      }
      return null
    case 'cancel':
      if (!onlyFields(input, ['key', 'reason'])) return null
      if (input.reason === undefined) return { key: input.key }
      return typeof input.reason === 'string' && CANCEL_REASONS.has(input.reason) ? { key: input.key, reason: input.reason } : null
    default:
      return null
  }
}

function json(res: ServerResponse, status: number, body: unknown, cookie?: string): number {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
  if (cookie) headers['set-cookie'] = cookie
  res.writeHead(status, headers)
  res.end(JSON.stringify(body))
  return status
}

function cookieId(req: IncomingMessage): string | null {
  const raw = req.headers.cookie
  if (!raw) return null
  for (const part of raw.split(';')) {
    const [name, ...v] = part.trim().split('=')
    if (name === SESSION_COOKIE) return v.join('=') || null
  }
  return null
}

const newId = () => randomBytes(32).toString('base64url')

async function readJson(r: Response): Promise<unknown> {
  try { return JSON.parse(await r.text()) } catch { return null }
}

export interface Decide {
  /** Every secret the server holds now, for redacting any body sent to the browser. */
  secrets(): string[]
  /** Answers a /_console/... route; null when the path is not one of them. */
  handle(req: IncomingMessage, res: ServerResponse, pathname: string, method: string, local: boolean, body: Buffer | null): Promise<number> | null
}

export function createDecide(opts: DecideOptions): Decide {
  const pending = new Map<string, Pending>()
  const sessions = new Map<string, Session>()
  // Device codes after their flow ended and nonces already used, kept on the redaction list until they expire.
  const retired = new Map<string, number>()
  const retire = (value: string, until: number) => retired.set(value, Math.max(until, retired.get(value) ?? 0))
  let config: { at: number; value: Promise<unknown> } | null = null

  const prune = (now: number) => {
    for (const [id, p] of pending) if (now >= p.expiresAt) { retire(p.deviceCode, now + SESSION_MS); pending.delete(id) }
    for (const [id, s] of sessions) if (now >= s.expiresAt) sessions.delete(id)
    for (const [v, until] of retired) if (now >= until) retired.delete(v)
  }
  const endFlow = (id: string) => {
    const p = pending.get(id)
    if (p) retire(p.deviceCode, Date.now() + SESSION_MS)
    pending.delete(id)
  }
  const secrets = (): string[] => [
    opts.token, opts.consoleToken, ...[...sessions.values()].map(s => s.githubToken), ...[...pending.values()].map(p => p.deviceCode), ...retired.keys(),
  ].filter((s): s is string => !!s)

  const liveSession = (req: IncomingMessage): Session | null => {
    const now = Date.now()
    prune(now)
    const id = cookieId(req)
    return id ? sessions.get(id) ?? null : null
  }

  const factory = (path: string, key: string, body: unknown) => opts.fetch(`${opts.upstream}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    redirect: 'error',
  })

  /** `fresh` skips the cache: a decision reads the factory's config again just before it is sent. */
  const readConfig = (fresh = false): Promise<unknown> => {
    const now = Date.now()
    if (!fresh && config && now - config.at < CONFIG_CACHE_MS) return config.value
    const token = opts.token
    const value = token
      ? factory('/v1/config', token, {}).then(r => (r.ok ? readJson(r) : null), () => null)
      : Promise.resolve(null)
    config = { at: now, value }
    return value
  }

  const gate = async (local: boolean, fresh = false): Promise<Gate> => {
    if (!local) return { ok: false, code: 'remote', reason: REMOTE_REFUSED }
    if (!opts.consoleToken) {
      return {
        ok: false, code: 'no-console-key',
        reason: `no console API key at ${opts.consoleTokenFile ?? 'the console token file'}; set --console-token-file or ASF_API_CONSOLE_TOKEN_FILE`,
      }
    }
    const cfg = await readConfig(fresh)
    if (!isObj(cfg)) return { ok: false, code: 'unavailable', reason: 'the factory config could not be read' }
    const signIn = cfg.consoleSignIn
    if (!isObj(signIn) || typeof signIn.clientId !== 'string' || !CLIENT_ID.test(signIn.clientId) || (signIn.kind !== 'github-app' && signIn.kind !== 'oauth-app')) {
      return { ok: false, code: 'no-sign-in', reason: 'the factory has no console sign-in set up' }
    }
    const doors = isObj(cfg.decisionDoors) && Array.isArray(cfg.decisionDoors.doors) ? cfg.decisionDoors.doors : []
    if (!doors.includes('console')) return { ok: false, code: 'door-closed', reason: 'the factory takes no decisions from the console' }
    return { ok: true, clientId: signIn.clientId }
  }

  const github = (url: string, params: Record<string, string>) => opts.fetch(url, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    redirect: 'error',
  })

  const clearCookie = (req: IncomingMessage) => opts.cookie(req, '', 0)

  async function session(req: IncomingMessage, res: ServerResponse, local: boolean): Promise<number> {
    const g = await gate(local)
    if (!g.ok) return json(res, 200, { decide: 'off', code: g.code, reason: g.reason })
    const s = liveSession(req)
    return s
      ? json(res, 200, { decide: 'signed-in', expiresAt: new Date(s.expiresAt).toISOString() })
      : json(res, 200, { decide: 'signed-out' })
  }

  async function start(req: IncomingMessage, res: ServerResponse, local: boolean): Promise<number> {
    const g = await gate(local)
    if (!g.ok) return json(res, 403, { error: g.reason })
    const old = cookieId(req)
    if (old) { endFlow(old); sessions.delete(old) }
    let r: Response
    try {
      r = await github(GITHUB_DEVICE_CODE_URL, { client_id: g.clientId })
    } catch {
      return json(res, 502, { error: 'GitHub unreachable' })
    }
    const b = await readJson(r)
    if (!r.ok || !isObj(b) || typeof b.device_code !== 'string' || !b.device_code || typeof b.user_code !== 'string'
      || typeof b.verification_uri !== 'string' || !b.verification_uri.startsWith('https://github.com/')) {
      return json(res, 502, { error: 'GitHub sign-in could not start' })
    }
    const now = Date.now()
    const interval = typeof b.interval === 'number' && b.interval > 0 ? b.interval : 5
    const expiresIn = typeof b.expires_in === 'number' && b.expires_in > 0 ? b.expires_in : 900
    const id = newId()
    pending.set(id, { clientId: g.clientId, deviceCode: b.device_code, interval, nextPollAt: now, expiresAt: now + expiresIn * 1000 })
    return json(res, 200, {
      userCode: b.user_code, verificationUri: b.verification_uri, expiresAt: new Date(now + expiresIn * 1000).toISOString(), interval,
    }, opts.cookie(req, id, expiresIn))
  }

  async function poll(req: IncomingMessage, res: ServerResponse, local: boolean): Promise<number> {
    if (!local) return json(res, 403, { error: REMOTE_REFUSED })
    const now = Date.now()
    prune(now)
    const id = cookieId(req)
    const p = id ? pending.get(id) : undefined
    if (!id || !p) return json(res, 200, { state: liveSession(req) ? 'signed-in' : 'expired' })
    // GitHub asks for at most one poll per interval; an early poll stays pending without asking.
    if (now < p.nextPollAt) return json(res, 200, { state: 'pending' })
    let r: Response
    try {
      r = await github(GITHUB_TOKEN_URL, { client_id: p.clientId, device_code: p.deviceCode, grant_type: DEVICE_GRANT })
    } catch {
      return json(res, 502, { error: 'GitHub unreachable' })
    }
    const b = await readJson(r)
    const at = Date.now()
    if (isObj(b) && typeof b.access_token === 'string' && b.access_token.length >= 1 && b.access_token.length <= 512) {
      endFlow(id)
      const ghExpiry = typeof b.expires_in === 'number' && b.expires_in > 0 ? at + b.expires_in * 1000 : Infinity
      const expiresAt = Math.min(at + SESSION_MS, ghExpiry)
      const sid = newId()
      sessions.set(sid, { githubToken: b.access_token, signedInAt: at, expiresAt })
      return json(res, 200, { state: 'signed-in', expiresAt: new Date(expiresAt).toISOString() }, opts.cookie(req, sid, (expiresAt - at) / 1000))
    }
    const error = isObj(b) && typeof b.error === 'string' ? b.error : null
    if (error === 'authorization_pending') {
      p.nextPollAt = at + p.interval * 1000
      return json(res, 200, { state: 'pending' })
    }
    if (error === 'slow_down') {
      p.interval = isObj(b) && typeof b.interval === 'number' && b.interval > p.interval ? b.interval : p.interval + 5
      p.nextPollAt = at + p.interval * 1000
      return json(res, 200, { state: 'pending' })
    }
    if (error === 'expired_token' || error === 'access_denied') {
      endFlow(id)
      return json(res, 200, { state: error === 'expired_token' ? 'expired' : 'denied' }, clearCookie(req))
    }
    return json(res, 502, { error: 'GitHub sign-in failed' })
  }

  function signout(req: IncomingMessage, res: ServerResponse, local: boolean): number {
    if (!local) return json(res, 403, { error: REMOTE_REFUSED })
    const id = cookieId(req)
    if (id) { sessions.delete(id); endFlow(id) }
    return json(res, 200, { decide: 'signed-out' }, clearCookie(req))
  }

  async function decide(req: IncomingMessage, res: ServerResponse, local: boolean, raw: Buffer | null): Promise<number> {
    if (!local) return json(res, 403, { error: REMOTE_REFUSED })
    const s = liveSession(req)
    if (!s) return json(res, 401, { error: 'sign in again' })
    let body: unknown = null
    try { body = raw?.length ? JSON.parse(raw.toString('utf8')) : null } catch { body = null }
    if (!isObj(body) || typeof body.action !== 'string' || !DECIDE_ACTIONS.includes(body.action)) return json(res, 400, { error: 'unknown action' })
    const action = body.action
    const input = decisionInput(action, body.input)
    if (!input) return json(res, 400, { error: `malformed ${action} input` })
    const seen = body.seen
    if (seen !== null && !(isObj(seen) && isVersion(seen.version) && isSha(seen.sha256))) return json(res, 400, { error: 'malformed seen plan' })
    const consoleToken = opts.consoleToken
    if (!consoleToken) return json(res, 403, { error: `no console API key at ${opts.consoleTokenFile ?? 'the console token file'}` })
    // Sign-in being possible once is not enough: the factory may have dropped consoleSignIn or closed
    // the console door since. Check again, from a fresh /v1/config, before every decision.
    const g = await gate(local, true)
    if (!g.ok) return json(res, 403, { error: g.reason })
    const key = input.key as string

    // The nonce and the live plan, read with the console key just before the decision.
    let status: Response
    try {
      status = await factory('/v1/status', consoleToken, { key })
    } catch {
      return json(res, 502, { error: 'factory unreachable' })
    }
    const statusText = await status.text()
    if (!status.ok) {
      res.writeHead(status.status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
      res.end(redactSecrets(stripNonce(statusText), secrets()))
      return status.status
    }
    let item: unknown = null
    try { item = JSON.parse(statusText) } catch { item = null }
    const nonce = isObj(item) && typeof item.decisionNonce === 'string' && NONCE.test(item.decisionNonce) ? item.decisionNonce : null
    if (nonce) retire(nonce, Date.now() + SESSION_MS)
    if (!nonce) return json(res, 403, { error: `the factory takes no decision from the console on ${key} now` })
    const brief = isObj(item) && isObj(item.brief) ? item.brief : null
    const changed = brief
      ? !isObj(seen) || seen.version !== brief.version || seen.sha256 !== brief.sha256
      : seen !== null
    if (changed) {
      const clean = JSON.parse(redactSecrets(JSON.stringify({ error: 'plan changed', brief }), [...secrets(), nonce])) as unknown
      return json(res, 409, clean)
    }

    let r: Response
    try {
      r = await factory(`/v1/${action}`, consoleToken, {
        ...input, userToken: s.githubToken, nonce, signedInAt: new Date(s.signedInAt).toISOString(),
      })
    } catch {
      return json(res, 502, { error: 'factory unreachable' })
    }
    const text = redactSecrets(stripNonce(await r.text()), [...secrets(), nonce])
    res.writeHead(r.status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
    res.end(text)
    return r.status
  }

  /**
   * Sync: asks the factory to read the control repo now (POST /v1/config {"refresh": true}), on this computer only,
   * with the console key and the signed-in person's GitHub token when there is one. A factory that refuses (its
   * console door does not hold it yet) gives `{synced: false, refused: true}`; the answer carries only the applied
   * commit and the number of apps, never the config itself.
   */
  async function sync(req: IncomingMessage, res: ServerResponse, local: boolean): Promise<number> {
    if (!local) return json(res, 403, { error: SYNC_REMOTE_REFUSED })
    const consoleToken = opts.consoleToken
    if (!consoleToken) return json(res, 200, { synced: false, refused: true, reason: `no console API key at ${opts.consoleTokenFile ?? 'the console token file'}` })
    const s = liveSession(req)
    let r: Response
    try {
      r = await opts.fetch(`${opts.upstream}/v1/config`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${consoleToken}`,
          ...(s ? { [USER_TOKEN_HEADER]: s.githubToken } : {}),
        },
        body: JSON.stringify({ refresh: true }),
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        redirect: 'error',
      })
    } catch {
      return json(res, 502, { error: 'factory unreachable' })
    }
    const b = await readJson(r)
    if (!r.ok) return json(res, 200, { synced: false, refused: true, status: r.status })
    const apps = isObj(b) && Array.isArray(b.apps) ? b.apps.length : null
    const applied = isObj(b) && typeof b.appliedCommit === 'string' && /^[0-9a-f]{7,64}$/.test(b.appliedCommit) ? b.appliedCommit : null
    return json(res, 200, { synced: true, appliedCommit: applied, apps })
  }

  return {
    secrets,
    handle(req, res, pathname, method, local, body) {
      if (pathname === '/_console/session' && method === 'GET') return session(req, res, local)
      if (method !== 'POST') return null
      if (pathname === '/_console/signin/start') return start(req, res, local)
      if (pathname === '/_console/signin/poll') return poll(req, res, local)
      if (pathname === '/_console/signout') return Promise.resolve(signout(req, res, local))
      if (pathname === '/_console/decide') return decide(req, res, local, body)
      if (pathname === '/_console/sync') return sync(req, res, local)
      return null
    },
  }
}
