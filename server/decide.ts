// Decisions and run control from the console on this computer: a GitHub device sign-in, who the
// signed-in person is (whoami), the four owner decisions (answer, accept, adjust, cancel), run control
// (retry, close, kill one item; pause and resume the factory), a new request, and Sync (the factory reads its control repo now). The console server holds every secret: the read key,
// the console key, the GitHub token of each signed-in person and the pending device codes. The browser only ever
// gets a random id in an HttpOnly cookie. Sessions live in memory only, so a restart signs everyone out.
// Remote requests (the Cloudflare address, or anything carrying a Cloudflare header) never decide or act.
// Two gates: the sign-in gate (local, the console key, the factory's consoleSignIn) lets a person sign
// in, ask whoami and act; the decision gate adds the console in the factory's decisionDoors.
// With the sign-in App's client secret file present, the console also offers GitHub's web sign-in (signin-web.ts):
// one click, a session that refreshes in memory, and a revoke at sign-out. Without the file nothing changes.
// See docs/security.md.
import { createHash, randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ReadKeyCheck } from './read-key.ts'
import type { ServedUrl } from './served.ts'
import {
  authorizeUrl, CALLBACK_HEADERS, CALLBACK_HTML, CALLBACK_PATH, exchangeCode, newState, pkcePair, redirectUri, REFRESH_EARLY_MS,
  refreshToken, returnPath, revokeToken, sameText, tokenAnswer, WEB_FLOW_MS,
} from './signin-web.ts'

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
export const ACT_REMOTE_REFUSED = 'run control is only possible on this computer'
/** A read on a listed URL (served.ts) with no live sign-in there. */
export const SERVED_SIGN_IN = 'sign in with GitHub to see this factory'
/**
 * A read on a listed URL by a signed-in person who is not the factory's owner. Only the owner reads there for now:
 * reads filtered by each person's GitHub role come in a later step (github-signin.md §8, gap 2).
 */
export const SERVED_NOT_YET = 'this factory shows its work at this address to its owner only for now'
/**
 * Why sign-in is off on a listed URL, whatever the cause: the reason is fixed there, as the caller may be anyone (a
 * missing console key's file path, for one, is told only on this computer).
 */
export const SERVED_OFF = 'sign-in is not available at this address'
/** A listed URL's web sign-in starts or finishes past its budget (SERVED_SIGNIN_PER_MIN). */
export const SERVED_BUSY = 'too many sign-ins at this address; try again in a minute'
/** Most web sign-in starts, and most finishes, each listed URL takes per minute, all callers together (github-signin.md §9.3). */
export const SERVED_SIGNIN_PER_MIN = 30
/** Most sessions kept for each listed URL; a new one there ends the oldest there, never one on this computer. */
export const SERVED_SESSIONS_MAX = 32
/** How long a whoami answer is reused for the same session. */
export const WHOAMI_CACHE_MS = 15_000
/** The header that carries the signed-in person's GitHub token to the factory (USER_TOKEN_HEADER in @asf/api). */
export const USER_TOKEN_HEADER = 'x-asf-user-token'
export const DECIDE_ACTIONS: readonly string[] = ['answer', 'accept', 'adjust', 'cancel']
/**
 * What the console sends through `act`: run control for one item (runControl in docs/api/v1-schemas.json),
 * pause and resume, and a new request. All are in the factory's CONSOLE_SIGNED_IN_ACTIONS, so each runs at
 * the signed-in person's level: with an applied config `request` needs Propose and run control Build; with
 * none, only the configured owner. The console adds no level or owner check. `onboard` is not here on
 * purpose: adding a repo or a new product is config as code in the control repo, never the console.
 */
export const ACT_ACTIONS: readonly string[] = ['retry', 'kill', 'close', 'request', 'pause', 'resume']
/** The longest request text the factory takes (STEP_LIMITS.requestText in @asf/api). */
export const REQUEST_TEXT_MAX = 8000
/** The largest design body the factory takes, in UTF-8 bytes (DESIGN_LIMITS.htmlBytes in @asf/api). */
export const REQUEST_DESIGN_MAX_BYTES = 32 * 1024
const UPSTREAM_TIMEOUT_MS = 10_000

/** Why the console cannot decide here; `no-console-key` is the only one the panel names. */
export type OffCode = 'remote' | 'no-console-key' | 'no-sign-in' | 'door-closed' | 'unavailable'

export interface DecideOptions {
  /** Read key: /v1/config for the sign-in checks. */
  token: string | null
  /** The read key's check (read-key.ts); the config read waits for it. */
  readKeyCheck?: ReadKeyCheck
  /** Console key: the decision's own /v1/status read and the decision itself. */
  consoleToken: string | null
  /** Where the console key was looked for, named (never its value) when it is missing. */
  consoleTokenFile: string | null
  upstream: string
  fetch: typeof fetch
  /** Builds the session cookie for this request (guard.ts sessionCookieFor). */
  cookie: (req: IncomingMessage, value: string, maxAgeS?: number) => string
  /**
   * The sign-in App's client secret (signin-web.ts readSignInSecret), or null: no web sign-in, the device sign-in only.
   * Held in memory, on the redaction list, never logged or sent anywhere but GitHub's token and revoke endpoints.
   */
  signInSecret?: string | null
  /** The port this console is bound to, for the web sign-in's redirect (http://127.0.0.1:<port>/_console/signin/callback). */
  port?: () => number | null
  /**
   * The listed URL (the factory's `signIn.urls`, served.ts) a request came on, or null: this computer, the Cloudflare
   * address, or any other host. On a listed URL only the web sign-in, whoami and sign-out answer; nothing decides or acts.
   */
  servedAt?: (req: IncomingMessage) => ServedUrl | null
}

interface Pending { clientId: string; deviceCode: string; interval: number; nextPollAt: number; expiresAt: number }
/** A web sign-in waiting for GitHub to send the browser back. Single use: taken out before the code is swapped. */
interface WebPending { clientId: string; state: string; verifier: string; redirect: string; returnTo: string; expiresAt: number; origin: string | null }
/** A web sign-in's tokens: the access token (githubToken) ends at tokenExpiresAt and is refreshed in memory before then. */
interface WebTokens { clientId: string; refreshToken: string | null; tokenExpiresAt: number; refreshing: Promise<void> | null }
/** `origin`: the listed URL the person signed in on, or null for this computer; a session answers only there. */
interface Session {
  githubToken: string; signedInAt: number; expiresAt: number; web?: WebTokens; origin: string | null
  /** On a listed URL: the factory named this person its owner (servedRead). Kept past others when the cap is reached. */
  owner?: true
}
type Gate = { ok: true; clientId: string; decisions: 'on' | 'off' } | { ok: false; code: OffCode; reason: string }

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
const STATE = /^[A-Za-z0-9_-]{43}$/
const CODE = /^[A-Za-z0-9_-]{1,256}$/
const CANCEL_REASONS = new Set(['wrong', 'not-worth-it', 'duplicate', 'later'])
const RUN_ID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/
const LEVELS = new Set(['ship', 'build', 'propose'])
const DOORS = new Set(['cli', 'console', 'mcp', 'chat'])
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/

/** AppNameSchema in @asf/api. */
const APP_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const isKey = (x: unknown): x is string => typeof x === 'string' && KEY.test(x)
const isVersion = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x > 0
const isSha = (x: unknown): x is string => typeof x === 'string' && SHA256.test(x)
const isRunId = (x: unknown): x is string => typeof x === 'string' && RUN_ID.test(x)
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

const isApp = (x: unknown): x is string => typeof x === 'string' && APP_NAME.test(x)

/**
 * request.design: `{kind: 'html', body}` and nothing else, the body 1 byte to 32 KiB of UTF-8. Only the bounds are
 * checked here; the factory checks the body itself (scripts, handlers, outside URLs, hidden text) and refuses the whole
 * request when it breaks a rule. The body is passed on as sent: the console never reads, shows or stores it.
 */
function designOk(x: unknown): x is { kind: 'html'; body: string } {
  return isObj(x) && onlyFields(x, ['kind', 'body']) && x.kind === 'html' && typeof x.body === 'string'
    && x.body.length >= 1 && Buffer.byteLength(x.body, 'utf8') <= REQUEST_DESIGN_MAX_BYTES
}

/**
 * Checks an `act` input against the factory's input schema for the action (@asf/api ACTIONS):
 * `retry {key}`, `kill {key}` (never `{app}` or `{all}`), `close {key, reason}` with the reason required,
 * `request {app, text, design?}` (text 1 to 8000 characters; design `{kind: 'html', body}`, 1 byte to 32 KiB), and `pause {}`, `resume {}` or `resume {app}`.
 * `onboard` is refused like any other action. Returns a new object with only those fields, or null for
 * any other action, field or value.
 */
export function actInput(action: string, input: unknown): Record<string, unknown> | null {
  if (!isObj(input)) return null
  switch (action) {
    case 'retry':
    case 'kill':
      return onlyFields(input, ['key']) && isKey(input.key) ? { key: input.key } : null
    case 'close':
      return onlyFields(input, ['key', 'reason']) && isKey(input.key) && typeof input.reason === 'string' && CANCEL_REASONS.has(input.reason)
        ? { key: input.key, reason: input.reason } : null
    case 'request':
      if (!onlyFields(input, ['app', 'text', 'design']) || !isApp(input.app) || !isText(input.text, REQUEST_TEXT_MAX)) return null
      if (input.design === undefined) return { app: input.app, text: input.text }
      return designOk(input.design) ? { app: input.app, text: input.text, design: { kind: 'html', body: input.design.body } } : null
    case 'pause':
      return Object.keys(input).length === 0 ? {} : null
    case 'resume':
      if (Object.keys(input).length === 0) return {}
      return onlyFields(input, ['app']) && isApp(input.app) ? { app: input.app } : null
    default:
      return null
  }
}

/**
 * The sha256 (hex) of a run's questions as the person read them: the JSON array of their texts, in
 * order. The browser's `questionsDigest` (src/decide.ts) computes the same value.
 */
export function questionsSha256(questions: readonly unknown[]): string {
  const texts = questions.map(q => (isObj(q) && typeof q.text === 'string' ? q.text : ''))
  return createHash('sha256').update(JSON.stringify(texts), 'utf8').digest('hex')
}

/** What a decision was made on: the plan's version and sha256, and for `answer` the run's questions. */
export interface Seen { version?: number; sha256?: string; runId?: string; questionsSha256?: string }

/**
 * Checks `seen`: null, or the plan's `{version, sha256}`, and for `answer` also (or only)
 * `{runId, questionsSha256}`. Each pair comes whole. Returns undefined when it is malformed.
 */
export function seenInput(action: string, seen: unknown): Seen | null | undefined {
  if (seen === null) return null
  if (!isObj(seen) || !onlyFields(seen, ['version', 'sha256', 'runId', 'questionsSha256'])) return undefined
  const plan = 'version' in seen || 'sha256' in seen
  const asked = 'runId' in seen || 'questionsSha256' in seen
  if (!plan && !asked) return undefined
  if (plan && !(isVersion(seen.version) && isSha(seen.sha256))) return undefined
  if (asked && (action !== 'answer' || !isRunId(seen.runId) || !isSha(seen.questionsSha256))) return undefined
  return {
    ...(plan ? { version: seen.version as number, sha256: seen.sha256 as string } : {}),
    ...(asked ? { runId: seen.runId as string, questionsSha256: seen.questionsSha256 as string } : {}),
  }
}

/** The WhoamiView fields (docs/api/v1-schemas.json, whoami output), copied one by one; null when one is malformed. */
export function whoamiView(b: unknown): Record<string, unknown> | null {
  if (!isObj(b)) return null
  const login = b.login === null || (typeof b.login === 'string' && b.login.length >= 1 && b.login.length <= 100) ? b.login : undefined
  const level = b.level === null || (typeof b.level === 'string' && LEVELS.has(b.level)) ? b.level : undefined
  if (login === undefined || level === undefined) return null
  if (typeof b.owner !== 'boolean' || typeof b.canDecide !== 'boolean' || typeof b.canAct !== 'boolean') return null
  if (!Array.isArray(b.decisionDoors) || !b.decisionDoors.every(d => typeof d === 'string' && DOORS.has(d))) return null
  if (b.signInFreshUntil !== undefined && !(typeof b.signInFreshUntil === 'string' && DATE_TIME.test(b.signInFreshUntil))) return null
  return {
    login, level, owner: b.owner, canDecide: b.canDecide, canAct: b.canAct,
    ...(b.signInFreshUntil !== undefined ? { signInFreshUntil: b.signInFreshUntil } : {}),
    decisionDoors: [...b.decisionDoors],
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
  /** The signed-in person's GitHub token for this request's live session, or null (server side only: visuals.ts). */
  personToken(req: IncomingMessage): string | null
  /** Refreshes this request's web sign-in when its access token is about to end (before a server-side use of personToken). */
  freshen(req: IncomingMessage): Promise<void>
  /**
   * A read on a listed URL (served.ts): ok for a live sign-in there whose person the factory names its owner. Else the
   * status and error to answer with: 401 with no sign-in, 403 for anyone else, 503 when the factory could not say.
   */
  servedRead(req: IncomingMessage): Promise<{ ok: true } | { ok: false; status: 401 | 403 | 503; error: string }>
  /** Answers a /_console/... route; null when the path is not one of them. */
  handle(req: IncomingMessage, res: ServerResponse, pathname: string, method: string, local: boolean, body: Buffer | null): Promise<number> | null
}

/**
 * Most web sign-ins waiting for GitHub's redirect at once in each place (this computer, each listed URL); a new start
 * drops the oldest of its own place past this, so starts on a listed URL never push out one on this computer.
 */
export const WEB_PENDING_MAX = 32

export function createDecide(opts: DecideOptions): Decide {
  const pending = new Map<string, Pending>()
  const webPending = new Map<string, WebPending>()
  const sessions = new Map<string, Session>()
  const signInSecret = opts.signInSecret ?? null
  /** The listed URL a request came on; never for a request on this computer. */
  const servedOf = (req: IncomingMessage, local: boolean): ServedUrl | null => (local ? null : opts.servedAt?.(req) ?? null)
  /** Where a session or a pending web sign-in belongs: the listed URL's origin, or null for this computer. */
  const placeOf = (req: IncomingMessage): string | null => opts.servedAt?.(req)?.origin ?? null
  // Web sign-in starts and finishes on each listed URL in the current minute, all callers together: behind a proxy
  // or a tunnel every caller has the same address, so there is no per-caller budget. This computer has none.
  const budget = new Map<string, { minute: number; used: number }>()
  const withinBudget = (what: 'start' | 'finish', origin: string): boolean => {
    const minute = Math.floor(Date.now() / 60_000)
    const key = `${what} ${origin}`
    const b = budget.get(key)
    if (!b || b.minute !== minute) { budget.set(key, { minute, used: 1 }); return true }
    if (b.used >= SERVED_SIGNIN_PER_MIN) return false
    b.used++
    return true
  }
  // Device codes after their flow ended and nonces already used, kept on the redaction list until they expire.
  const retired = new Map<string, number>()
  const retire = (value: string, until: number) => retired.set(value, Math.max(until, retired.get(value) ?? 0))
  let config: { at: number; value: Promise<unknown> } | null = null
  // whoami answers by session id ('' with no session), each reused for WHOAMI_CACHE_MS.
  const whoamiCache = new Map<string, { at: number; body: unknown }>()
  // Bumped on every drop, so a whoami call in flight across one does not write its older answer back.
  let whoamiGen = 0
  const forgetWhoami = (id: string | null) => {
    whoamiGen++
    if (id) whoamiCache.delete(id)
  }
  // Dropped after every act or decide, refused or not, as the person's access may have changed.
  const dropWhoami = (req: IncomingMessage) => {
    forgetWhoami(cookieId(req))
    whoamiCache.delete('')
  }

  const prune = (now: number) => {
    for (const [id, p] of pending) if (now >= p.expiresAt) { retire(p.deviceCode, now + SESSION_MS); pending.delete(id) }
    for (const [id, w] of webPending) if (now >= w.expiresAt) webPending.delete(id)
    for (const [id, s] of sessions) if (now >= s.expiresAt) { sessions.delete(id); forgetWhoami(id) }
    for (const [v, until] of retired) if (now >= until) retired.delete(v)
  }
  const endFlow = (id: string) => {
    const p = pending.get(id)
    if (p) retire(p.deviceCode, Date.now() + SESSION_MS)
    pending.delete(id)
    webPending.delete(id)
  }
  /** endFlow, only for a flow that started where this request came (a device sign-in is on this computer only). */
  const endOwnFlow = (id: string, place: string | null) => {
    const w = webPending.get(id)
    if (w && w.origin !== place) return
    if (!w && place !== null) return
    endFlow(id)
  }
  const secrets = (): string[] => [
    opts.token, opts.consoleToken, signInSecret, ...[...sessions.values()].flatMap(s => [s.githubToken, s.web?.refreshToken]),
    ...[...pending.values()].map(p => p.deviceCode), ...[...webPending.values()].map(w => w.verifier), ...retired.keys(),
  ].filter((s): s is string => !!s)

  /**
   * Ends a session here and, when the client secret is held, revokes its access token at GitHub (which also ends its
   * refresh token). Best effort: the session is gone here whatever GitHub answers.
   */
  const dropSession = (id: string | null): Promise<void> => {
    const s = id ? sessions.get(id) : undefined
    if (id) sessions.delete(id)
    forgetWhoami(id)
    if (!s) return Promise.resolve()
    const until = Date.now() + SESSION_MS
    retire(s.githubToken, until)
    if (s.web?.refreshToken) retire(s.web.refreshToken, until)
    if (!signInSecret || !s.web) return Promise.resolve()
    return revokeToken(opts.fetch, { clientId: s.web.clientId, secret: signInSecret, accessToken: s.githubToken }).then(() => {})
  }

  /**
   * Refreshes a web session's access token in memory when it has less than REFRESH_EARLY_MS left. One refresh at a
   * time per session (GitHub rotates both tokens, so a second refresh with the old token would fail). GitHub refusing
   * the refresh token ends the session; GitHub being unreachable keeps it, to try again on the next use.
   */
  const refreshIfDue = (id: string, s: Session): Promise<void> => {
    const web = s.web
    if (!web || !signInSecret || !web.refreshToken || Date.now() < web.tokenExpiresAt - REFRESH_EARLY_MS) return Promise.resolve()
    if (web.refreshing) return web.refreshing
    const old = { access: s.githubToken, refresh: web.refreshToken }
    web.refreshing = (async () => {
      const r = await refreshToken(opts.fetch, GITHUB_TOKEN_URL, { clientId: web.clientId, secret: signInSecret, refreshToken: old.refresh })
      const t = await tokenAnswer(r, Date.now())
      const until = Date.now() + SESSION_MS
      if (t.ok && sessions.get(id) !== s) {
        // Signed out while the refresh ran: the revoke went to the old token, so revoke the new one too.
        retire(old.access, until)
        retire(old.refresh, until)
        retire(t.accessToken, until)
        if (t.refreshToken) retire(t.refreshToken, until)
        await revokeToken(opts.fetch, { clientId: web.clientId, secret: signInSecret, accessToken: t.accessToken })
      } else if (t.ok) {
        retire(old.access, until)
        retire(old.refresh, until)
        s.githubToken = t.accessToken
        web.tokenExpiresAt = t.accessExpiresAt
        if (t.refreshToken) {
          web.refreshToken = t.refreshToken
          s.expiresAt = t.refreshExpiresAt
        } else {
          web.refreshToken = null
          s.expiresAt = t.accessExpiresAt
        }
        forgetWhoami(id)
      } else if (t.refused && sessions.get(id) === s) {
        retire(old.access, until)
        retire(old.refresh, until)
        sessions.delete(id)
        forgetWhoami(id)
      }
    })().finally(() => { web.refreshing = null })
    return web.refreshing
  }

  /** The live session, its web token refreshed first when due. */
  const freshSession = async (req: IncomingMessage): Promise<Session | null> => {
    const s = liveSession(req)
    const id = cookieId(req)
    if (!s || !id) return null
    await refreshIfDue(id, s)
    return liveSession(req)
  }

  /**
   * The web sign-in's redirect for this request, or null: no secret, an unknown port, or not opened at 127.0.0.1:<port>
   * or at a listed URL. A listed URL's callback comes from the factory's list, never from the Host header.
   */
  const webRedirect = (req: IncomingMessage, local: boolean): string | null => {
    if (!signInSecret) return null
    const served = servedOf(req, local)
    if (served) return served.callback
    if (!local) return null
    const port = opts.port?.() ?? null
    if (!port) return null
    // Only 127.0.0.1 gets GitHub's any-port rule, and the cookie only comes back to the host it was set on.
    return (req.headers.host ?? '').toLowerCase() === `127.0.0.1:${port}` ? redirectUri(port) : null
  }

  const liveSession = (req: IncomingMessage): Session | null => {
    const now = Date.now()
    prune(now)
    const id = cookieId(req)
    const s = id ? sessions.get(id) : undefined
    // A session answers only where it was made: this computer, or the one listed URL it was signed in on.
    return s && s.origin === placeOf(req) ? s : null
  }

  const factory = (path: string, key: string, body: unknown, extra: Record<string, string> = {}) => opts.fetch(`${opts.upstream}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${key}`, ...extra },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    redirect: 'error',
  })

  /** `fresh` skips the cache: a decision reads the factory's config again just before it is sent. */
  const readConfig = (fresh = false): Promise<unknown> => {
    const now = Date.now()
    if (!fresh && config && now - config.at < CONFIG_CACHE_MS) return config.value
    const token = opts.token
    // The read key goes only once read-key.ts has found it names no person (as every forwarded read).
    const checked = opts.readKeyCheck ? opts.readKeyCheck().then(k => k.ok) : Promise.resolve(true)
    const value = token
      ? checked.then(ok => (ok ? factory('/v1/config', token, {}).then(r => (r.ok ? readJson(r) : null), () => null) : null))
      : Promise.resolve(null)
    config = { at: now, value }
    return value
  }

  /**
   * The sign-in gate: local, the console key and the factory's consoleSignIn. `decisions` says whether
   * the decision gate opens too (the console in decisionDoors); sign-in, whoami and act need only this one.
   */
  const gate = async (local: boolean, fresh = false, served: ServedUrl | null = null): Promise<Gate> => {
    const g = await localGate(local, fresh, served)
    return served && !g.ok ? { ...g, reason: SERVED_OFF } : g
  }
  const localGate = async (local: boolean, fresh: boolean, served: ServedUrl | null): Promise<Gate> => {
    if (!local && !served) return { ok: false, code: 'remote', reason: REMOTE_REFUSED }
    // A listed URL has only the web sign-in: without the client secret nobody can sign in there.
    if (served && !signInSecret) return { ok: false, code: 'no-sign-in', reason: 'this console has no GitHub web sign-in (no sign-in App client secret file)' }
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
    // Nothing decides on a listed URL in this step: decisions stay on this computer.
    return { ok: true, clientId: signIn.clientId, decisions: !served && doors.includes('console') ? 'on' : 'off' }
  }

  /** The decision gate: the sign-in gate and the console in the factory's decisionDoors. */
  const decisionGate = async (local: boolean, fresh = false): Promise<Gate> => {
    const g = await gate(local, fresh)
    if (g.ok && g.decisions === 'off') return { ok: false, code: 'door-closed', reason: 'the factory takes no decisions from the console' }
    return g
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
    const g = await gate(local, false, servedOf(req, local))
    if (!g.ok) return json(res, 200, { decide: 'off', decisions: 'off', code: g.code, reason: g.reason })
    const s = await freshSession(req)
    // `signIn: 'web'` only when this request can use the web sign-in; absent, the device sign-in as before.
    const web = webRedirect(req, local) ? { signIn: 'web' } : {}
    return s
      ? json(res, 200, { decide: 'signed-in', decisions: g.decisions, expiresAt: new Date(s.expiresAt).toISOString(), ...web })
      : json(res, 200, { decide: 'signed-out', decisions: g.decisions, ...web })
  }

  /**
   * Starts a web sign-in: a pending cookie, a fresh state and PKCE pair kept here, and GitHub's authorize URL for the
   * browser to open. Refused (409) when this request cannot use it; the device sign-in is still there.
   */
  async function startWeb(req: IncomingMessage, res: ServerResponse, local: boolean, raw: Buffer | null): Promise<number> {
    const served = servedOf(req, local)
    if (served && !withinBudget('start', served.origin)) return json(res, 429, { error: SERVED_BUSY })
    const g = await gate(local, false, served)
    if (!g.ok) return json(res, 403, { error: g.reason })
    const redirect = webRedirect(req, local)
    if (!redirect) return json(res, 409, { error: 'web sign-in is not set up here; use the device sign-in' })
    let body: unknown = null
    try { body = raw?.length ? JSON.parse(raw.toString('utf8')) : {} } catch { body = null }
    if (!isObj(body) || !onlyFields(body, ['returnTo'])) return json(res, 400, { error: 'signin/web takes {returnTo?}' })
    const place = served?.origin ?? null
    const old = cookieId(req)
    // Only a flow or a session made where this request came: a cookie carried from another address ends nothing there.
    if (old) {
      const own = liveSession(req)
      endOwnFlow(old, place)
      if (own) void dropSession(old)
      else if (!served) forgetWhoami(old)
    }
    // The signed-out answer is this computer's only (a listed URL answers signed-out without asking).
    if (!served) whoamiCache.delete('')
    const { verifier, challenge } = pkcePair()
    const state = newState()
    const id = newId()
    const now = Date.now()
    // Each start holds a pending entry for WEB_FLOW_MS; keep only the newest few of its own place.
    const mine = [...webPending].filter(([, w]) => w.origin === place).map(([k]) => k)
    while (mine.length >= WEB_PENDING_MAX) webPending.delete(mine.shift() as string)
    webPending.set(id, {
      clientId: g.clientId, state, verifier, redirect, returnTo: returnPath(body.returnTo), expiresAt: now + WEB_FLOW_MS, origin: place,
    })
    return json(res, 200, { authorizeUrl: authorizeUrl(g.clientId, redirect, state, challenge) }, opts.cookie(req, id, WEB_FLOW_MS / 1000))
  }

  /** GitHub's redirect lands here: a fixed page that posts the code same origin. Nothing in the request is read or echoed. */
  function callback(req: IncomingMessage, res: ServerResponse, local: boolean): number {
    if (!local && !servedOf(req, local)) return json(res, 403, { error: REMOTE_REFUSED })
    res.writeHead(200, { ...CALLBACK_HEADERS })
    res.end(CALLBACK_HTML)
    return 200
  }

  /**
   * Finishes a web sign-in: the pending cookie's flow, its state matched (and spent, right or wrong), the code swapped
   * with the client secret and the exact verifier. Signed in: a new session cookie, and the path to go back to.
   */
  async function finish(req: IncomingMessage, res: ServerResponse, local: boolean, raw: Buffer | null): Promise<number> {
    const served = servedOf(req, local)
    if (!local && !served) return json(res, 403, { error: REMOTE_REFUSED })
    prune(Date.now())
    let body: unknown = null
    try { body = raw?.length ? JSON.parse(raw.toString('utf8')) : null } catch { body = null }
    if (!isObj(body) || !onlyFields(body, ['code', 'state']) || typeof body.code !== 'string' || !CODE.test(body.code)
      || typeof body.state !== 'string' || !STATE.test(body.state)) {
      return json(res, 400, { error: 'malformed sign-in answer' })
    }
    const id = cookieId(req)
    const w = id ? webPending.get(id) : undefined
    if (!id || !w) return json(res, 400, { error: 'this sign-in has expired; sign in again' }, clearCookie(req))
    const right = sameText(body.state, w.state) && w.origin === (served?.origin ?? null)
    // A listed URL's budget counts only answers that would cost a config read and a code swap; past it, the sign-in
    // waits (its state is not spent) and can finish in the next minute.
    if (right && served && !withinBudget('finish', served.origin)) return json(res, 429, { error: SERVED_BUSY })
    // Single use: a state is spent on its first answer, right or wrong.
    webPending.delete(id)
    if (!right) return json(res, 400, { error: 'this sign-in did not start here; sign in again' }, clearCookie(req))
    const secret = signInSecret
    const g = await gate(local, true, served)
    if (!g.ok) return json(res, 403, { error: g.reason }, clearCookie(req))
    if (!secret || g.clientId !== w.clientId) return json(res, 409, { error: 'the sign-in setup changed; sign in again' }, clearCookie(req))
    const r = await exchangeCode(opts.fetch, GITHUB_TOKEN_URL, { clientId: w.clientId, secret, code: body.code, redirect: w.redirect, verifier: w.verifier })
    const at = Date.now()
    const t = await tokenAnswer(r, at)
    if (!t.ok) {
      return t.refused
        ? json(res, 400, { error: 'GitHub refused the sign-in; sign in again' }, clearCookie(req))
        : json(res, 502, { error: 'GitHub unreachable' }, clearCookie(req))
    }
    const expiresAt = t.refreshToken ? t.refreshExpiresAt : t.accessExpiresAt
    const sid = newId()
    if (w.origin !== null) {
      // A listed URL keeps SERVED_SESSIONS_MAX sessions: the oldest goes first, the owner's last; this computer's are
      // never counted or ended here.
      const there = [...sessions].filter(([, x]) => x.origin === w.origin)
      const order = [...there.filter(([, x]) => !x.owner), ...there.filter(([, x]) => x.owner)].map(([k]) => k)
      while (order.length >= SERVED_SESSIONS_MAX) void dropSession(order.shift() as string)
    }
    sessions.set(sid, {
      githubToken: t.accessToken, signedInAt: at, expiresAt,
      web: { clientId: w.clientId, refreshToken: t.refreshToken, tokenExpiresAt: t.accessExpiresAt, refreshing: null }, origin: w.origin,
    })
    // A new session has no whoami answer yet; one on this computer also renews the others' (as before).
    if (w.origin === null) {
      whoamiCache.clear()
      whoamiGen++
    }
    return json(res, 200, { state: 'signed-in', expiresAt: new Date(expiresAt).toISOString(), returnTo: w.returnTo }, opts.cookie(req, sid, (expiresAt - at) / 1000))
  }

  async function start(req: IncomingMessage, res: ServerResponse, local: boolean): Promise<number> {
    const g = await gate(local)
    if (!g.ok) return json(res, 403, { error: g.reason })
    const old = cookieId(req)
    if (old) { endFlow(old); void dropSession(old) }
    forgetWhoami(old)
    whoamiCache.delete('')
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
      sessions.set(sid, { githubToken: b.access_token, signedInAt: at, expiresAt, origin: null })
      whoamiCache.clear()
      whoamiGen++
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

  /** Signs out here at once; a web sign-in's token is also revoked at GitHub (best effort, it ends the refresh token too). */
  async function signout(req: IncomingMessage, res: ServerResponse, local: boolean): Promise<number> {
    if (!local && !servedOf(req, local)) return json(res, 403, { error: REMOTE_REFUSED })
    const id = cookieId(req)
    const place = placeOf(req)
    // Only a flow or a session made where this request came: a cookie carried to another address signs nobody out there.
    const own = liveSession(req)
    if (id) endOwnFlow(id, place)
    if (place === null) whoamiCache.delete('')
    await dropSession(own ? id : null)
    return json(res, 200, { decide: 'signed-out' }, clearCookie(req))
  }

  async function decide(req: IncomingMessage, res: ServerResponse, local: boolean, raw: Buffer | null): Promise<number> {
    if (!local) return json(res, 403, { error: REMOTE_REFUSED })
    const s = await freshSession(req)
    if (!s) return json(res, 401, { error: 'sign in again' })
    let body: unknown = null
    try { body = raw?.length ? JSON.parse(raw.toString('utf8')) : null } catch { body = null }
    if (!isObj(body) || typeof body.action !== 'string' || !DECIDE_ACTIONS.includes(body.action)) return json(res, 400, { error: 'unknown action' })
    const action = body.action
    const input = decisionInput(action, body.input)
    if (!input) return json(res, 400, { error: `malformed ${action} input` })
    const seen = seenInput(action, body.seen)
    if (seen === undefined) return json(res, 400, { error: 'malformed seen plan' })
    const consoleToken = opts.consoleToken
    if (!consoleToken) return json(res, 403, { error: `no console API key at ${opts.consoleTokenFile ?? 'the console token file'}` })
    // Sign-in being possible once is not enough: the factory may have dropped consoleSignIn or closed
    // the console door since. Check again, from a fresh /v1/config, before every decision.
    const g = await decisionGate(local, true)
    if (!g.ok) return json(res, 403, { error: g.reason })
    const key = input.key as string
    dropWhoami(req)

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
    const seenPlan = seen && seen.version !== undefined ? seen : null
    const changed = brief
      ? !seenPlan || seenPlan.version !== brief.version || seenPlan.sha256 !== brief.sha256
      : seenPlan !== null
    if (changed) {
      const clean = JSON.parse(redactSecrets(JSON.stringify({ error: 'plan changed', brief }), [...secrets(), nonce])) as unknown
      return json(res, 409, clean)
    }
    // An answer made on questions the person read: the run and its questions must be the live ones.
    if (seen?.runId !== undefined) {
      const run = isObj(item) && isObj(item.run) ? item.run : null
      const questions = run && Array.isArray(run.questions) ? run.questions : []
      const runId = run && typeof run.id === 'string' ? run.id : null
      if (runId !== seen.runId || questionsSha256(questions) !== seen.questionsSha256) {
        const clean = JSON.parse(redactSecrets(JSON.stringify({ error: 'questions changed', runId, questions }), [...secrets(), nonce])) as unknown
        return json(res, 409, clean)
      }
    }

    let r: Response
    try {
      r = await factory(`/v1/${action}`, consoleToken, {
        ...input, userToken: s.githubToken, nonce, signedInAt: new Date(s.signedInAt).toISOString(),
      })
    } catch {
      return json(res, 502, { error: 'factory unreachable' })
    } finally {
      dropWhoami(req)
    }
    const text = redactSecrets(stripNonce(await r.text()), [...secrets(), nonce])
    res.writeHead(r.status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
    res.end(text)
    return r.status
  }

  /**
   * The factory's whoami for this request's session (none: the console key's own flags), as the browser gets it:
   * `{viewer, whoami?}` or `{viewer, message}`, and whether the sign-in ended (the cookie is cleared then). Asked with
   * the console key, the person's GitHub token in the header and `signedInAt`; reused for the same session for 15 s.
   */
  async function askWhoami(req: IncomingMessage, s: Session | null): Promise<{ body: Record<string, unknown>; ended?: true }> {
    const consoleToken = opts.consoleToken as string
    const id = s ? cookieId(req) ?? '' : ''
    const now = Date.now()
    const hit = whoamiCache.get(id)
    if (hit && now - hit.at < WHOAMI_CACHE_MS) return { body: hit.body as Record<string, unknown> }
    const gen = whoamiGen
    let r: Response
    try {
      r = await factory('/v1/whoami', consoleToken, s ? { signedInAt: new Date(s.signedInAt).toISOString() } : {},
        s ? { [USER_TOKEN_HEADER]: s.githubToken } : {})
    } catch {
      return { body: { viewer: 'unknown' } }
    }
    const b = await readJson(r)
    const err = isObj(b) && isObj(b.error) ? b.error : null
    if (r.ok) {
      const view = whoamiView(b)
      if (!view) return { body: { viewer: 'unknown' } }
      const clean = JSON.parse(redactSecrets(JSON.stringify({ viewer: s ? 'signed-in' : 'signed-out', whoami: view }), secrets())) as Record<string, unknown>
      // Not when a drop came while the factory was asked, or the session ended meanwhile.
      if (gen === whoamiGen && (id === '' || sessions.has(id))) whoamiCache.set(id, { at: now, body: clean })
      return { body: clean }
    }
    if (r.status === 401 && s && err?.rule === 'user-token') {
      // GitHub no longer takes this person's token: the sign-in is over.
      sessions.delete(id)
      forgetWhoami(id)
      return { body: { viewer: 'signed-out' }, ended: true }
    }
    if (r.status === 422 && err?.code === 'refused') {
      const message = typeof err.message === 'string' ? redactSecrets(err.message, secrets()) : ''
      return { body: { viewer: 'no-access', message } }
    }
    if (r.status === 404 || (r.status === 403 && err?.rule === 'door')) return { body: { viewer: 'old-factory' } }
    return { body: { viewer: 'unknown' } }
  }

  /**
   * Who the person here is (askWhoami). Remote viewers get `{viewer: "remote"}` without a call. On a listed URL a
   * signed-out request gets `{viewer: "signed-out"}` without a call, and a signed-in person's `canDecide` and `canAct`
   * are false: nothing decides or acts there in this step. The answer carries only WhoamiView fields.
   */
  async function whoami(req: IncomingMessage, res: ServerResponse, local: boolean, raw: Buffer | null): Promise<number> {
    const served = servedOf(req, local)
    if (!local && !served) return json(res, 200, { viewer: 'remote' })
    let body: unknown = null
    try { body = raw?.length ? JSON.parse(raw.toString('utf8')) : {} } catch { body = null }
    if (!isObj(body) || Object.keys(body).length > 0) return json(res, 400, { error: 'whoami takes {}' })
    const g = await gate(local, false, served)
    if (!g.ok) return g.code === 'unavailable' ? json(res, 200, { viewer: 'unknown' }) : json(res, 403, { error: g.reason })
    const s = await freshSession(req)
    if (served && !s) return json(res, 200, { viewer: 'signed-out' })
    const a = await askWhoami(req, s)
    const view = served && isObj(a.body.whoami) ? { ...a.body, whoami: { ...a.body.whoami, canDecide: false, canAct: false } } : a.body
    return json(res, 200, view, a.ended ? clearCookie(req) : undefined)
  }

  /** See Decide.servedRead. */
  async function servedRead(req: IncomingMessage): Promise<{ ok: true } | { ok: false; status: 401 | 403 | 503; error: string }> {
    const served = servedOf(req, false)
    if (!served) return { ok: false, status: 403, error: 'forbidden' }
    const g = await gate(false, false, served)
    if (!g.ok) return g.code === 'unavailable' ? { ok: false, status: 503, error: g.reason } : { ok: false, status: 403, error: g.reason }
    const s = await freshSession(req)
    if (!s) return { ok: false, status: 401, error: SERVED_SIGN_IN }
    const a = await askWhoami(req, s)
    if (a.ended) return { ok: false, status: 401, error: SERVED_SIGN_IN }
    const w = a.body.viewer === 'signed-in' && isObj(a.body.whoami) ? a.body.whoami : null
    if (w?.owner === true) {
      s.owner = true
      return { ok: true }
    }
    if (a.body.viewer === 'unknown' || a.body.viewer === 'old-factory') return { ok: false, status: 503, error: 'the factory could not say who you are' }
    return { ok: false, status: 403, error: SERVED_NOT_YET }
  }

  /**
   * Run control (retry, kill or close one item; pause and resume) or a new request, on this computer
   * only, for a live session, with the console key and the person's GitHub token in the header (never
   * the body). The factory checks the person's level (`request` Propose, run control Build; owner only
   * when no config is applied); its answer is passed on redacted. Checks, in order: remote 403, session
   * 401, input 400, console key 403, a fresh sign-in gate 403; nothing is forwarded before all of them pass.
   */
  async function act(req: IncomingMessage, res: ServerResponse, local: boolean, raw: Buffer | null): Promise<number> {
    if (!local) return json(res, 403, { error: ACT_REMOTE_REFUSED })
    const s = await freshSession(req)
    if (!s) return json(res, 401, { error: 'sign in again' })
    let body: unknown = null
    try { body = raw?.length ? JSON.parse(raw.toString('utf8')) : null } catch { body = null }
    if (!isObj(body) || !onlyFields(body, ['action', 'input']) || typeof body.action !== 'string' || !ACT_ACTIONS.includes(body.action)) {
      return json(res, 400, { error: 'unknown action' })
    }
    const action = body.action
    const input = actInput(action, body.input)
    if (!input) return json(res, 400, { error: `malformed ${action} input` })
    const consoleToken = opts.consoleToken
    if (!consoleToken) return json(res, 403, { error: `no console API key at ${opts.consoleTokenFile ?? 'the console token file'}` })
    const g = await gate(local, true)
    if (!g.ok) return json(res, 403, { error: g.reason })
    dropWhoami(req)
    let r: Response
    try {
      r = await factory(`/v1/${action}`, consoleToken, input, { [USER_TOKEN_HEADER]: s.githubToken })
    } catch {
      return json(res, 502, { error: 'factory unreachable' })
    } finally {
      dropWhoami(req)
    }
    const text = redactSecrets(await r.text(), secrets())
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
    const s = await freshSession(req)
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
    personToken: req => liveSession(req)?.githubToken ?? null,
    servedRead,
    freshen: async req => { await freshSession(req) },
    handle(req, res, pathname, method, local, body) {
      if (pathname === '/_console/session' && method === 'GET') return session(req, res, local)
      // The web sign-in's routes exist only with the client secret; without it they are not there at all (as before).
      if (pathname === CALLBACK_PATH && method === 'GET' && signInSecret) return Promise.resolve(callback(req, res, local))
      if (method !== 'POST') return null
      if (pathname === '/_console/signin/start') return start(req, res, local)
      if (pathname === '/_console/signin/poll') return poll(req, res, local)
      if (pathname === '/_console/signin/web' && signInSecret) return startWeb(req, res, local, body)
      if (pathname === '/_console/signin/finish' && signInSecret) return finish(req, res, local, body)
      if (pathname === '/_console/signout') return signout(req, res, local)
      if (pathname === '/_console/decide') return decide(req, res, local, body)
      if (pathname === '/_console/whoami') return whoami(req, res, local, body)
      if (pathname === '/_console/act') return act(req, res, local, body)
      if (pathname === '/_console/sync') return sync(req, res, local)
      return null
    },
  }
}
