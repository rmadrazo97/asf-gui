// Decisions and run control from the console on this computer: a GitHub device sign-in, who the
// signed-in person is (whoami), the four owner decisions (answer, accept, adjust, cancel), run control
// (retry, close, kill one item; pause and resume the factory), a new request, and Sync (the factory reads its control repo now). The console server holds every secret: the read key,
// the console key, the GitHub token of each signed-in person and the pending device codes. The browser only ever
// gets a random id in an HttpOnly cookie. Sessions live in memory only, so a restart signs everyone out.
// Remote requests (the Cloudflare address, or anything carrying a Cloudflare header) never decide or act, except, with a
// `decisions` block in remote.yaml, the factory's owner after a GitHub web sign-in made there (`Away`, guard.ts):
// the session is bound to the verified Access email, and the factory's whoami must name its owner before every action.
// Two gates: the sign-in gate (local, the console key, the factory's consoleSignIn) lets a person sign
// in, ask whoami and act; the decision gate adds the console in the factory's decisionDoors.
// With the sign-in App's client secret file present, the console also offers GitHub's web sign-in (signin-web.ts):
// one click, a session that refreshes in memory, and a revoke at sign-out. Without the file nothing changes.
// With the review App's client secret file present, a signed-in person can also approve or request changes on a run's
// pull request as a real GitHub review (review-web.ts, the /_console/review/ routes).
// See docs/security.md.
import { createHash, randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createBudget, type Away, type Place } from './guard.ts'
import type { ReadKeyCheck } from './read-key.ts'
import {
  authorizeUrl, CALLBACK_HEADERS, CALLBACK_HTML, CALLBACK_PATH, exchangeCode, newState, pkcePair, redirectUri, REFRESH_EARLY_MS,
  refreshToken, returnPath, revokeToken, sameText, tokenAnswer, WEB_FLOW_MS, type TokenAnswer,
} from './signin-web.ts'
import { createReview, redactTokenFields, type Review, type ReviewAppSecret } from './review-web.ts'

export { redactTokenFields, TOKEN_FIELDS } from './review-web.ts'

export const SESSION_COOKIE = 'asf_console'
/** The remote address's own cookie, for the owner's sign-in there: browsers take a `__Host-` one only Secure, with Path=/ and no Domain. */
export const AWAY_COOKIE = '__Host-asf_console_remote'
/** The cookie read and set where a request comes from; a view-only remote request has none. */
const cookieName = (at: Place): string | null => (at === 'local' ? SESSION_COOKIE : at === 'remote' ? null : AWAY_COOKIE)
/** A sign-in lasts 8 hours, or less when GitHub's token expires earlier. */
export const SESSION_MS = 8 * 60 * 60 * 1000
/** How long the factory's /v1/config is reused for the sign-in checks. */
export const CONFIG_CACHE_MS = 15_000
/** After a config read for the remote address failed, how long it waits before it asks again. */
export const AWAY_CONFIG_RETRY_MS = 3_000
export const GITHUB_DEVICE_CODE_URL = 'https://github.com/login/device/code'
export const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token'
export const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
export const REMOTE_REFUSED = 'decisions are only possible on this computer'
export const SYNC_REMOTE_REFUSED = 'sync is only possible on this computer'
export const ACT_REMOTE_REFUSED = 'run control is only possible on this computer'
/** The code of a sign-in at the remote address by someone who is not the factory's owner: no session was made. */
export const NOT_OWNER = 'not-owner'
export const AWAY_NOT_OWNER = 'only the factory’s owner decides and acts from the remote address'
/** At the remote address, when the factory cannot say who this is or its config cannot be read. Fixed: no path, no cause. */
export const AWAY_UNKNOWN = 'the factory could not check who you are; try again'
/** The code of that answer when a sign-in ends with it: no session was made and no cookie is left. */
export const COULD_NOT_CHECK = 'could-not-check'
/** The rule of the factory's whoami refusal (422 `refused`) for a person it does not know. Its other refusals say nothing about who it is. */
const STRANGER_RULE = 'not-a-member'
export const AWAY_UNAVAILABLE = 'the factory config could not be read'
/** What the owner's own address says, signed out, while access.fromGitHub is on. */
export const AWAY_SIGN_IN = 'sign in with GitHub to see this'
/**
 * The code (502) of a decision or an act at the remote address that was sent, but whose answer never fully came: the factory
 * may have done it.
 */
export const OUTCOME_UNKNOWN = 'outcome-unknown'
export const AWAY_OUTCOME_UNKNOWN = 'the factory’s answer did not arrive, and the action may have been taken; reload before you try again'
/** The code (502) when GitHub's token for the remote address says no end: such a token is revoked, never kept. */
export const NO_EXPIRY = 'no-expiry'
export const AWAY_NO_EXPIRY = 'GitHub gave a sign-in that does not expire; turn on expiring user tokens for the sign-in App'
export const AWAY_BUSY = 'too many sign-ins; try again in a minute'
/** Web sign-in starts, and finishes, one Access email may make at the remote address in a minute. */
export const AWAY_SIGNINS_PER_MIN = 10
/** Pending sign-ins, live sessions and `not-owner` marks kept per Access email; a new one ends that email's oldest. */
export const AWAY_MAX = 8
/** How long a browser is told that its last sign-in was not the owner's (no token is kept for it). */
export const NOT_OWNER_MS = 10 * 60 * 1000
/** How long a whoami answer is reused for the same session. */
export const WHOAMI_CACHE_MS = 15_000
/**
 * How long a read waits for the config read that says whether `access.fromGitHub` is on, counted from when that read
 * began, so reads waiting on the same one wait at most this long together. Past it the last known state holds: on, the
 * read is named or refused; off or never known, it goes as with the switch off. The config read itself runs on, and its
 * answer counts for the next read.
 */
export const SWITCH_WAIT_MS = 2_000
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
  cookie: (req: IncomingMessage, name: string, value: string, maxAgeS?: number) => string
  /**
   * The sign-in App's client secret (signin-web.ts readSignInSecret), or null: no web sign-in, the device sign-in only.
   * Held in memory, on the redaction list, never logged or sent anywhere but GitHub's token and revoke endpoints.
   */
  signInSecret?: string | null
  /** The port this console is bound to, for the web sign-in's redirect (http://127.0.0.1:<port>/_console/signin/callback). */
  port?: () => number | null
  /**
   * The review App's client secret (review-web.ts readReviewSecret), or null: no reviews from the console. Held in
   * memory, on the redaction list, never logged or sent anywhere but GitHub's token and revoke endpoints.
   */
  reviewApp?: ReviewAppSecret | null
  /** Whether remote.yaml lets the owner decide at the remote address (its `decisions` block). */
  remoteDecisions?: boolean
  /** Log sink for codes only (review-web.ts says a failed revoke); never a token or a secret. */
  log?: (line: string) => void
}

interface Pending { clientId: string; deviceCode: string; interval: number; nextPollAt: number; expiresAt: number }
/** A web sign-in waiting for GitHub to send the browser back. Single use: taken out before the code is swapped. */
interface WebPending { clientId: string; state: string; verifier: string; redirect: string; returnTo: string; expiresAt: number; email: string | null }
/** A web sign-in's tokens: the access token (githubToken) ends at tokenExpiresAt and is refreshed in memory before then. */
interface WebTokens { clientId: string; refreshToken: string | null; tokenExpiresAt: number; refreshing: Promise<void> | null }
/**
 * `email`: null on this computer; at the remote address, the verified Access email it was made with. It answers only there.
 * `until` (remote only): its end on the monotonic clock, so setting this computer's clock back does not make it longer.
 */
interface Session { githubToken: string; signedInAt: number; expiresAt: number; web?: WebTokens; email: string | null; until?: number }
/** Whether a session or a pending web sign-in was made where this request comes from, by the same Access email. */
const madeAt = (x: { email: string | null }, at: Place): boolean => (at === 'local' ? x.email === null : at !== 'remote' && x.email === at.email)
const awayAt = (at: Place): Away | null => (typeof at === 'object' ? at : null)
type Gate = { ok: true; clientId: string; decisions: 'on' | 'off' } | { ok: false; code: OffCode; reason: string }

/**
 * Replaces every occurrence of each secret with [redacted], and the value of a `userToken` or `reviewToken` field in
 * a JSON text whatever it holds. Empty and null entries are skipped.
 */
export function redactSecrets(text: string, secrets: readonly (string | null | undefined)[]): string {
  let out = text
  for (const s of secrets) if (s) out = out.split(s).join('[redacted]')
  return redactTokenFields(out)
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
/** GITHUB_ROLES in @asf/api. */
const GITHUB_ROLES = new Set(['read', 'triage', 'write', 'maintain', 'admin'])
/** The most apps whoami's `roles` lists (WhoamiRolesSchema in @asf/api). */
const ROLES_APPS_MAX = 200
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

/** whoami's `roles` (WhoamiRolesSchema in @asf/api), copied one by one; null when one is malformed. */
function whoamiRoles(x: unknown): Record<string, unknown> | null {
  const isRole = (r: unknown): r is string => typeof r === 'string' && GITHUB_ROLES.has(r)
  if (!isObj(x) || !(x.factory === null || isRole(x.factory)) || !Array.isArray(x.apps) || x.apps.length > ROLES_APPS_MAX) return null
  if (x.unreadable !== undefined && x.unreadable !== true) return null
  const apps: { app: string; role: string }[] = []
  for (const a of x.apps as unknown[]) {
    if (!isObj(a) || !isApp(a.app) || !isRole(a.role)) return null
    apps.push({ app: a.app, role: a.role })
  }
  return { factory: x.factory, apps, ...(x.unreadable ? { unreadable: true } : {}) }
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
  // Present exactly while access.fromGitHub is on.
  const roles = b.roles === undefined ? undefined : whoamiRoles(b.roles)
  if (roles === null) return null
  return {
    login, level, owner: b.owner, canDecide: b.canDecide, canAct: b.canAct,
    ...(b.signInFreshUntil !== undefined ? { signInFreshUntil: b.signInFreshUntil } : {}),
    decisionDoors: [...b.decisionDoors],
    ...(roles ? { roles } : {}),
  }
}

/** Whether a /v1/config answer says `access.fromGitHub` is on; not reported (an older factory) is off. */
const switchOn = (cfg: Record<string, unknown>): boolean => isObj(cfg.access) && cfg.access.fromGitHub === true
/**
 * Whether the factory answered with no config applied: `runner` is null then and only then (its buildConfigView). It is
 * so after a factory restart until the control repo was read, and says nothing about the switch.
 */
const nothingApplied = (cfg: Record<string, unknown>): boolean => cfg.runner === null

function json(res: ServerResponse, status: number, body: unknown, cookie?: string): number {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
  if (cookie) headers['set-cookie'] = cookie
  res.writeHead(status, headers)
  res.end(JSON.stringify(body))
  return status
}

function cookieId(req: IncomingMessage, at: Place): string | null {
  const wanted = cookieName(at)
  const raw = req.headers.cookie
  if (!raw) return null
  for (const part of raw.split(';')) {
    const [name, ...v] = part.trim().split('=')
    if (name === wanted) return v.join('=') || null
  }
  return null
}

const newId = () => randomBytes(32).toString('base64url')

async function readJson(r: Response): Promise<unknown> {
  try { return JSON.parse(await r.text()) } catch { return null }
}

/**
 * Who a read goes to the factory as.
 * - `ended`: the request began with a session and lost it before the read was sent (a sign-out, or GitHub refusing the
 *   refresh). It is answered with ENDED_ANSWER and never goes on with no person, whatever the switch says.
 * - Else `person`, the GitHub token to name (server side only), and `on`, the factory's `access.fromGitHub`: false when
 *   off or not reported, null when not known. With `on` true and no `person`, the read must be refused (signInAnswer).
 */
export type Reader = { ended: true } | { ended: false; person: string | null; on: boolean | null }
export interface ReaderHow {
  /** Name the signed-in person with the switch off too. */
  always?: boolean
  /** Wait for the config read as long as it takes, not SWITCH_WAIT_MS (the reads that are not sent while it is unknown). */
  patient?: boolean
}

/** The 401 of a read whose sign-in ended while it was being prepared. */
export const ENDED_ANSWER = { error: { code: 'unauthorized', message: 'your sign-in ended; sign in again', rule: 'sign-in-again' } } as const
/** The 422 of a read with no person while access.fromGitHub is on, as the factory's own. */
export const signInAnswer = (message = 'sign in on this computer to see this') => ({ error: { code: 'refused', message, rule: 'sign-in-again' } })

export interface Decide {
  /** Every secret the server holds now, for redacting any body sent to the browser. */
  secrets(): string[]
  /** Notes, when a request arrives, whether it has a live session (Reader's `ended`). */
  arrived(req: IncomingMessage, at: Place): void
  /** Whether this request has a live session made where it comes from, or arrived with one. */
  signedIn(req: IncomingMessage, at: Place): boolean
  /** Who a read goes to the factory as; asked just before it is sent (see Reader). */
  readerOf(req: IncomingMessage, at: Place, how: ReaderHow): Promise<Reader>
  /** Answers a /_console/... route; null when the path is not one of them. */
  handle(req: IncomingMessage, res: ServerResponse, pathname: string, method: string, at: Place, body: Buffer | null): Promise<number> | null
}

/** Most web sign-ins waiting for GitHub's redirect at once on this computer; a new start drops the oldest past this. */
const WEB_PENDING_MAX = 32

export function createDecide(opts: DecideOptions): Decide {
  const pending = new Map<string, Pending>()
  const webPending = new Map<string, WebPending>()
  const sessions = new Map<string, Session>()
  // Browsers at the remote address whose last sign-in was not the owner's, by cookie id. No token is kept.
  const notOwner = new Map<string, { email: string; expiresAt: number }>()
  const withinBudget = createBudget()
  // Finishes still running at the remote address, oldest first; one ended by a newer one makes no session.
  const finishing = new Set<{ ended: boolean }>()
  const signInSecret = opts.signInSecret ?? null
  // Device codes after their flow ended and nonces already used, kept on the redaction list until they expire.
  const retired = new Map<string, number>()
  const retire = (value: string, until: number) => retired.set(value, Math.max(until, retired.get(value) ?? 0))
  // The last config read, kept apart for the remote address while the owner may decide there: whatever is asked from there,
  // and however it fails, this computer neither reuses it nor waits for it. `failedAt`: the read gave no config.
  type Side = 'here' | 'away'
  const configs: Record<Side, { at: number; value: Promise<unknown>; failedAt?: number } | null> = { here: null, away: null }
  const sideOf = (at: Place): Side => (at !== 'local' && opts.remoteDecisions ? 'away' : 'here')
  // What the newest config that could be read said of access.fromGitHub, and which read that was: an older read that
  // answers late never replaces it. Kept while the config cannot be read; on is kept while the factory has none applied.
  let configReads = 0
  let known: { read: number; on: boolean } | null = null
  // whoami answers by session id ('' with no session), each reused for WHOAMI_CACHE_MS.
  const whoamiCache = new Map<string, { at: number; body: unknown }>()
  // Bumped on every drop, so a whoami call in flight across one does not write its older answer back.
  let whoamiGen = 0
  const forgetWhoami = (id: string | null) => {
    whoamiGen++
    if (id) whoamiCache.delete(id)
  }
  // Dropped after every act or decide, refused or not, as the person's access may have changed.
  const dropWhoami = (req: IncomingMessage, at: Place) => {
    forgetWhoami(cookieId(req, at))
    if (at === 'local') whoamiCache.delete('')
  }

  const prune = (now: number) => {
    for (const [id, p] of pending) if (now >= p.expiresAt) { retire(p.deviceCode, now + SESSION_MS); pending.delete(id) }
    for (const [id, w] of webPending) if (now >= w.expiresAt) webPending.delete(id)
    for (const [id, s] of sessions) {
      if (now < s.expiresAt && (s.until === undefined || performance.now() < s.until)) continue
      // At the remote address the token can outlive the session, so it is revoked, not only forgotten.
      if (s.email !== null) void dropSession(id, { email: s.email, redirect: '' })
      else { sessions.delete(id); forgetWhoami(id) }
    }
    for (const [id, m] of notOwner) if (now >= m.expiresAt) notOwner.delete(id)
    for (const [v, until] of retired) if (now >= until) retired.delete(v)
  }
  const endFlow = (id: string) => {
    const p = pending.get(id)
    if (p) retire(p.deviceCode, Date.now() + SESSION_MS)
    pending.delete(id)
    webPending.delete(id)
  }
  const secrets = (): string[] => [
    opts.token, opts.consoleToken, signInSecret, ...[...sessions.values()].flatMap(s => [s.githubToken, s.web?.refreshToken]),
    ...[...pending.values()].map(p => p.deviceCode), ...[...webPending.values()].map(w => w.verifier), ...retired.keys(),
    ...review.secrets(),
  ].filter((s): s is string => !!s)

  /**
   * Ends a session here and, when the client secret is held, revokes its access token at GitHub (which also ends its
   * refresh token). Best effort: the session is gone here whatever GitHub answers.
   */
  const dropSession = (id: string | null, at: Place): Promise<void> => {
    const s = id ? sessions.get(id) : undefined
    if (s && !madeAt(s, at)) return Promise.resolve()
    if (id) sessions.delete(id)
    forgetWhoami(id)
    // A review token of this session is revoked too, whatever kind of sign-in it was.
    const reviewEnded = id ? review.endSession(id) : Promise.resolve()
    if (!s) return reviewEnded
    const until = Date.now() + SESSION_MS
    retire(s.githubToken, until)
    if (s.web?.refreshToken) retire(s.web.refreshToken, until)
    if (!signInSecret || !s.web) return reviewEnded
    // GitHub refuses to revoke a token that already ended: nothing failed then.
    const alive = Date.now() < s.web.tokenExpiresAt
    return Promise.all([reviewEnded, revokeToken(opts.fetch, { clientId: s.web.clientId, secret: signInSecret, accessToken: s.githubToken })])
      .then(([, ok]) => { if (!ok && alive && s.email !== null) opts.log?.('sign-in revoke failed') })
  }

  /**
   * Ends the pending sign-in and the session under this request's cookie, only those made where it comes from: nothing at
   * the remote address ends a sign-in or a session on this computer or of another Access email, nor the reverse.
   */
  const leave = (id: string | null, at: Place): Promise<void> => {
    if (!id) return Promise.resolve()
    const w = webPending.get(id)
    if (w ? madeAt(w, at) : at === 'local') endFlow(id)
    if (awayAt(at) && notOwner.get(id)?.email === awayAt(at)?.email) notOwner.delete(id)
    const s = sessions.get(id)
    return s || at === 'local' ? dropSession(id, at) : Promise.resolve()
  }

  /** The ids `map` keeps for one Access email, oldest first. */
  const idsOf = (map: ReadonlyMap<string, { email: string | null }>, email: string | null) => [...map].filter(([, x]) => x.email === email).map(([id]) => id)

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
  const freshSession = async (req: IncomingMessage, at: Place): Promise<Session | null> => {
    const s = liveSession(req, at)
    const id = cookieId(req, at)
    if (!s || !id) return null
    await refreshIfDue(id, s)
    return liveSession(req, at)
  }

  /**
   * The web sign-in's redirect for this request, or null: no secret, an unknown port, or not opened at 127.0.0.1:<port>.
   * At the remote address it is that hostname's own, from remote.yaml.
   */
  const webRedirect = (req: IncomingMessage, at: Place): string | null => {
    if (!signInSecret || at === 'remote') return null
    if (at !== 'local') return at.redirect
    const port = opts.port?.() ?? null
    if (!port) return null
    // Only 127.0.0.1 gets GitHub's any-port rule, and the cookie only comes back to the host it was set on.
    return (req.headers.host ?? '').toLowerCase() === `127.0.0.1:${port}` ? redirectUri(port) : null
  }

  /** The session under this request's cookie, only when it was made where the request comes from. Every use of a session starts here. */
  const liveSession = (req: IncomingMessage, at: Place): Session | null => {
    const now = Date.now()
    prune(now)
    const id = cookieId(req, at)
    const s = id ? sessions.get(id) : undefined
    return s && madeAt(s, at) ? s : null
  }

  const factory = (path: string, key: string, body: unknown, extra: Record<string, string> = {}) => opts.fetch(`${opts.upstream}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${key}`, ...extra },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    redirect: 'error',
  })

  /** `fresh` skips the cache: a decision reads the factory's config again just before it is sent. */
  const readConfig = (side: Side, fresh = false): Promise<unknown> => {
    const now = Date.now()
    const last = configs[side]
    const again = side === 'away' && last?.failedAt !== undefined && now - last.failedAt >= AWAY_CONFIG_RETRY_MS
    if (!fresh && !again && last && now - last.at < CONFIG_CACHE_MS) return last.value
    const token = opts.token
    // The read key goes only once read-key.ts has found it names no person (as every forwarded read).
    const checked = opts.readKeyCheck ? opts.readKeyCheck().then(k => k.ok) : Promise.resolve(true)
    const value = token
      ? checked.then(ok => (ok ? factory('/v1/config', token, {}).then(r => (r.ok ? readJson(r) : null), () => null) : null))
      : Promise.resolve(null)
    const asked: { at: number; value: Promise<unknown>; failedAt?: number } = { at: now, value }
    configs[side] = asked
    void value.then(cfg => { if (!isObj(cfg)) asked.failedAt = Date.now() })
    const read = ++configReads
    void value.then(cfg => { if (isObj(cfg) && read > (known?.read ?? 0)) known = { read, on: switchOn(cfg) || (nothingApplied(cfg) && known?.on === true) } })
    return value
  }

  /** The switch, from the cached config read (see SWITCH_WAIT_MS): true or false, or null when it is not known. */
  const switchNow = async (side: Side, patient: boolean): Promise<boolean | null> => {
    const value = readConfig(side)
    const left = (configs[side]?.at ?? 0) + SWITCH_WAIT_MS - Date.now()
    let timer: ReturnType<typeof setTimeout> | undefined
    const cfg = patient ? await value : await Promise.race([
      value, new Promise<null>(done => { timer = setTimeout(() => done(null), Math.max(0, left)) }),
    ]).finally(() => clearTimeout(timer))
    if (isObj(cfg) && known) return known.on
    return known?.on ? true : null
  }

  // Requests that arrived with a live session (`arrived`).
  const cameSignedIn = new WeakSet<IncomingMessage>()
  const signedIn = (req: IncomingMessage, at: Place): boolean => cameSignedIn.has(req) || liveSession(req, at) !== null

  const readerOf = async (req: IncomingMessage, at: Place, how: ReaderHow): Promise<Reader> => {
    // A session names its person only where it was made: a view-only remote request names nobody, whatever cookie it carries.
    const began = signedIn(req, at)
    const on = await switchNow(sideOf(at), how.patient === true)
    if (!began) return { ended: false, person: null, on }
    const named = on === true || how.always === true
    // A web sign-in's token is refreshed first when it is about to end, as it goes with the read.
    const s = named ? await freshSession(req, at) : liveSession(req, at)
    if (!s) return { ended: true }
    return { ended: false, person: named ? s.githubToken : null, on }
  }

  /**
   * The sign-in gate: local, the console key and the factory's consoleSignIn. `decisions` says whether
   * the decision gate opens too (the console in decisionDoors); sign-in, whoami and act need only this one.
   * At the remote address it also needs the web sign-in's client secret. Whatever is missing there, the answer is the
   * view-only one: the reasons below name this computer's files.
   */
  const gate = async (at: Place, fresh = false): Promise<Gate> => {
    if (at === 'remote') return { ok: false, code: 'remote', reason: REMOTE_REFUSED }
    if (at !== 'local') {
      const g = signInSecret ? await signInGate('away', fresh) : null
      if (g?.ok) return g
      return g?.code === 'unavailable' ? { ok: false, code: 'unavailable', reason: AWAY_UNAVAILABLE } : { ok: false, code: 'remote', reason: REMOTE_REFUSED }
    }
    return signInGate('here', fresh)
  }
  const signInGate = async (side: Side, fresh: boolean): Promise<Gate> => {
    if (!opts.consoleToken) {
      return {
        ok: false, code: 'no-console-key',
        reason: `no console API key at ${opts.consoleTokenFile ?? 'the console token file'}; set --console-token-file or ASF_API_CONSOLE_TOKEN_FILE`,
      }
    }
    const cfg = await readConfig(side, fresh)
    if (!isObj(cfg)) return { ok: false, code: 'unavailable', reason: 'the factory config could not be read' }
    const signIn = cfg.consoleSignIn
    if (!isObj(signIn) || typeof signIn.clientId !== 'string' || !CLIENT_ID.test(signIn.clientId) || (signIn.kind !== 'github-app' && signIn.kind !== 'oauth-app')) {
      return { ok: false, code: 'no-sign-in', reason: 'the factory has no console sign-in set up' }
    }
    const doors = isObj(cfg.decisionDoors) && Array.isArray(cfg.decisionDoors.doors) ? cfg.decisionDoors.doors : []
    return { ok: true, clientId: signIn.clientId, decisions: doors.includes('console') ? 'on' : 'off' }
  }

  /** The decision gate: the sign-in gate and the console in the factory's decisionDoors. */
  const decisionGate = async (at: Place, fresh = false): Promise<Gate> => {
    const g = await gate(at, fresh)
    if (g.ok && g.decisions === 'off') return { ok: false, code: 'door-closed', reason: 'the factory takes no decisions from the console' }
    return g
  }

  // Reviews from the console (review-web.ts), on this computer only: its sessions are the ones made here, its gate the decision gate.
  const review: Review = createReview({
    secret: opts.reviewApp ?? null, log: opts.log, consoleToken: opts.consoleToken, consoleTokenFile: opts.consoleTokenFile,
    upstream: opts.upstream, fetch: opts.fetch, tokenUrl: GITHUB_TOKEN_URL, port: () => opts.port?.() ?? null,
    session: async req => {
      const s = await freshSession(req, 'local')
      const id = cookieId(req, 'local')
      return s && id ? { id, githubToken: s.githubToken } : null
    },
    alive: id => sessions.has(id),
    gate: async local => {
      const g = await decisionGate(local ? 'local' : 'remote', true)
      return g.ok ? { ok: true } : { ok: false, reason: g.reason }
    },
    secrets: () => secrets(),
    retire: (value, until) => retire(value, until),
    dropWhoami: req => dropWhoami(req, 'local'),
  })

  const github = (url: string, params: Record<string, string>) => opts.fetch(url, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    redirect: 'error',
  })

  // How many cookies each place was given: a finish that fails late must not take away one given meanwhile.
  const given = { local: 0, away: 0 }
  const givenAt = (at: Place): number => given[at === 'local' ? 'local' : 'away']
  const setCookie = (req: IncomingMessage, at: Place, value: string, maxAgeS: number) => {
    if (value) given[at === 'local' ? 'local' : 'away']++
    return opts.cookie(req, cookieName(at) ?? SESSION_COOKIE, value, maxAgeS)
  }
  const clearCookie = (req: IncomingMessage, at: Place) => setCookie(req, at, '', 0)
  /** Clears the cookie of a finish that failed, unless a newer sign-in got one since the finish began (`since`). */
  const clearOwn = (req: IncomingMessage, at: Place, since: number) => (givenAt(at) === since ? clearCookie(req, at) : undefined)

  /** What a whoami answer says of a person at the remote address: only a clear yes is `owner`, only a clear no is `other`. */
  const ownerIn = (r: Response, b: unknown): 'owner' | 'other' | 'ended' | 'unknown' => {
    if (r.ok) {
      const view = whoamiView(b)
      return view?.owner === false ? 'other' : view?.owner === true && view.login !== null ? 'owner' : 'unknown'
    }
    const err = isObj(b) && isObj(b.error) ? b.error : null
    if (r.status === 401 && err?.rule === 'user-token') return 'ended'
    return r.status === 422 && err?.code === 'refused' && err.rule === STRANGER_RULE ? 'other' : 'unknown'
  }

  /** Who the factory says a GitHub token names, asked now, never from the cache: only `owner` may go on at the remote address. */
  const askOwner = async (githubToken: string, signedInAt: number): Promise<'owner' | 'other' | 'ended' | 'unknown'> => {
    const consoleToken = opts.consoleToken
    if (!consoleToken) return 'unknown'
    let r: Response
    try {
      r = await factory('/v1/whoami', consoleToken, { signedInAt: new Date(signedInAt).toISOString() }, { [USER_TOKEN_HEADER]: githubToken })
    } catch {
      return 'unknown'
    }
    return ownerIn(r, await readJson(r))
  }

  /** Marks this browser's last sign-in as not the owner's, and returns its cookie. */
  const notOwnerCookie = (req: IncomingMessage, who: Away): string => {
    const mine = idsOf(notOwner, who.email)
    while (mine.length >= AWAY_MAX) notOwner.delete(mine.shift() as string)
    const id = newId()
    notOwner.set(id, { email: who.email, expiresAt: Date.now() + NOT_OWNER_MS })
    return setCookie(req, who, id, NOT_OWNER_MS / 1000)
  }

  /**
   * The last check before a decision or an act from the remote address: the factory names this session's person its owner,
   * asked now. Null: go on. Else the status it answered with; anyone but the owner loses the session (and its token).
   */
  const refuseUnlessOwner = async (req: IncomingMessage, res: ServerResponse, s: Session, who: Away): Promise<number | null> => {
    const o = await askOwner(s.githubToken, s.signedInAt)
    // Signed out, or past its end, while the factory was asked.
    if (liveSession(req, who) !== s) return json(res, 401, { error: 'sign in again' })
    if (o === 'owner') return null
    if (o === 'unknown') return json(res, 503, { error: AWAY_UNKNOWN })
    await dropSession(cookieId(req, who), who)
    return o === 'ended'
      ? json(res, 401, { error: 'sign in again' }, clearCookie(req, who))
      : json(res, 403, { error: AWAY_NOT_OWNER, code: NOT_OWNER }, notOwnerCookie(req, who))
  }

  async function session(req: IncomingMessage, res: ServerResponse, at: Place): Promise<number> {
    const g = await gate(at)
    if (!g.ok) return json(res, 200, { decide: 'off', decisions: 'off', code: g.code, reason: g.reason })
    const s = await freshSession(req, at)
    // `signIn: 'web'` only when this request can use the web sign-in; absent, the device sign-in as before.
    const web = webRedirect(req, at) ? { signIn: 'web' } : {}
    const id = cookieId(req, at)
    const mark = awayAt(at) && id ? notOwner.get(id) : undefined
    if (!s && mark && mark.email === awayAt(at)?.email) return json(res, 200, { decide: 'signed-out', decisions: g.decisions, ...web, code: NOT_OWNER })
    return s
      ? json(res, 200, { decide: 'signed-in', decisions: g.decisions, expiresAt: new Date(s.expiresAt).toISOString(), ...web })
      : json(res, 200, { decide: 'signed-out', decisions: g.decisions, ...web })
  }

  /**
   * Starts a web sign-in: a pending cookie, a fresh state and PKCE pair kept here, and GitHub's authorize URL for the
   * browser to open. Refused (409) when this request cannot use it; the device sign-in is still there.
   */
  async function startWeb(req: IncomingMessage, res: ServerResponse, at: Place, raw: Buffer | null): Promise<number> {
    const who = awayAt(at)
    if (who && !withinBudget(`start ${who.email}`, AWAY_SIGNINS_PER_MIN)) return json(res, 429, { error: AWAY_BUSY })
    const g = await gate(at)
    if (!g.ok) return json(res, 403, { error: g.reason })
    const redirect = webRedirect(req, at)
    if (!redirect) return json(res, 409, { error: 'web sign-in is not set up here; use the device sign-in' })
    let body: unknown = null
    try { body = raw?.length ? JSON.parse(raw.toString('utf8')) : {} } catch { body = null }
    if (!isObj(body) || !onlyFields(body, ['returnTo'])) return json(res, 400, { error: 'signin/web takes {returnTo?}' })
    void leave(cookieId(req, at), at)
    if (!who) whoamiCache.delete('')
    const { verifier, challenge } = pkcePair()
    const state = newState()
    const id = newId()
    const now = Date.now()
    // Each start holds a pending entry for WEB_FLOW_MS; keep only the newest few of this computer, or of this Access email.
    const email = who?.email ?? null
    const waiting = idsOf(webPending, email)
    while (waiting.length >= (who ? AWAY_MAX : WEB_PENDING_MAX)) webPending.delete(waiting.shift() as string)
    webPending.set(id, { clientId: g.clientId, state, verifier, redirect, returnTo: returnPath(body.returnTo), expiresAt: now + WEB_FLOW_MS, email })
    return json(res, 200, { authorizeUrl: authorizeUrl(g.clientId, redirect, state, challenge) }, setCookie(req, at, id, WEB_FLOW_MS / 1000))
  }

  /** GitHub's redirect lands here: a fixed page that posts the code same origin. Nothing in the request is read or echoed. */
  function callback(res: ServerResponse, at: Place): number {
    if (at === 'remote') return json(res, 403, { error: REMOTE_REFUSED })
    res.writeHead(200, { ...CALLBACK_HEADERS })
    res.end(CALLBACK_HTML)
    return 200
  }

  /**
   * Finishes a web sign-in: the pending cookie's flow, its state matched (and spent, right or wrong), the code swapped
   * with the client secret and the exact verifier. Signed in: a new session cookie, and the path to go back to.
   * At the remote address the flow must be this Access email's own, and the factory must name the person its owner before
   * any session is made: anyone else's token is revoked at once and they go back to the page, view only (`not-owner`).
   */
  async function finish(req: IncomingMessage, res: ServerResponse, at: Place, raw: Buffer | null): Promise<number> {
    if (at === 'remote') return json(res, 403, { error: REMOTE_REFUSED })
    const who = awayAt(at)
    if (who && !withinBudget(`finish ${who.email}`, AWAY_SIGNINS_PER_MIN)) return json(res, 429, { error: AWAY_BUSY })
    prune(Date.now())
    let body: unknown = null
    try { body = raw?.length ? JSON.parse(raw.toString('utf8')) : null } catch { body = null }
    if (!isObj(body) || !onlyFields(body, ['code', 'state']) || typeof body.code !== 'string' || !CODE.test(body.code)
      || typeof body.state !== 'string' || !STATE.test(body.state)) {
      return json(res, 400, { error: 'malformed sign-in answer' })
    }
    const id = cookieId(req, at)
    const w = id ? webPending.get(id) : undefined
    if (!id || !w || !madeAt(w, at)) {
      // A cookie that came with this stays: a link to the callback page, from any site, must not sign anyone out, nor may a
      // second finish that answers after the first one set the session's cookie.
      return json(res, 400, { error: 'this sign-in has expired; sign in again' }, id ? undefined : clearCookie(req, at))
    }
    // Single use: a state is spent on its first answer, right or wrong.
    webPending.delete(id)
    if (!sameText(body.state, w.state)) return json(res, 400, { error: 'this sign-in did not start here; sign in again' }, clearCookie(req, at))
    const since = givenAt(at)
    if (!who) return exchange(req, res, at, w, body.code, since)
    const mine = { ended: false }
    for (const f of finishing) if (finishing.size >= AWAY_MAX) { f.ended = true; finishing.delete(f) }
    finishing.add(mine)
    try {
      return await exchange(req, res, at, w, body.code, since, mine)
    } finally {
      finishing.delete(mine)
    }
  }

  /** The rest of `finish`, once the flow is taken out: the swap, then the session. `running`: this finish, at the remote address. */
  async function exchange(req: IncomingMessage, res: ServerResponse, at: Place, w: WebPending, code: string, since: number, running?: { ended: boolean }): Promise<number> {
    const secret = signInSecret
    const g = await gate(at, true)
    if (!g.ok) return json(res, 403, { error: g.reason }, clearOwn(req, at, since))
    if (!secret || g.clientId !== w.clientId) return json(res, 409, { error: 'the sign-in setup changed; sign in again' }, clearOwn(req, at, since))
    const r = await exchangeCode(opts.fetch, GITHUB_TOKEN_URL, { clientId: w.clientId, secret, code, redirect: w.redirect, verifier: w.verifier })
    const now = Date.now()
    const t = await tokenAnswer(r, now)
    if (!t.ok) {
      return t.refused
        ? json(res, 400, { error: 'GitHub refused the sign-in; sign in again' }, clearOwn(req, at, since))
        : json(res, 502, { error: 'GitHub unreachable' }, clearOwn(req, at, since))
    }
    const who = awayAt(at)
    if (who) return finishAway(req, res, who, w, secret, t, now, since, running)
    const expiresAt = t.refreshToken ? t.refreshExpiresAt : t.accessExpiresAt
    const sid = newId()
    sessions.set(sid, {
      email: null,
      githubToken: t.accessToken, signedInAt: now, expiresAt,
      web: { clientId: w.clientId, refreshToken: t.refreshToken, tokenExpiresAt: t.accessExpiresAt, refreshing: null },
    })
    whoamiCache.clear()
    whoamiGen++
    return json(res, 200, { state: 'signed-in', expiresAt: new Date(expiresAt).toISOString(), returnTo: w.returnTo }, setCookie(req, at, sid, (expiresAt - now) / 1000))
  }

  /**
   * The end of a web sign-in at the remote address. The session lasts 8 hours at most, or less when GitHub's access token
   * ends sooner, and is never refreshed: the refresh token is dropped here, and revoking the access token ends it too.
   */
  async function finishAway(req: IncomingMessage, res: ServerResponse, who: Away, w: WebPending, secret: string, t: TokenAnswer & { ok: true }, now: number, since: number, running?: { ended: boolean }): Promise<number> {
    if (t.refreshToken) retire(t.refreshToken, now + SESSION_MS)
    if (!t.dated) {
      retire(t.accessToken, now + SESSION_MS)
      if (!await revokeToken(opts.fetch, { clientId: w.clientId, secret, accessToken: t.accessToken })) opts.log?.('sign-in revoke failed')
      opts.log?.(`remote sign-in ${NO_EXPIRY}`)
      return json(res, 502, { state: NO_EXPIRY, code: NO_EXPIRY, error: AWAY_NO_EXPIRY }, clearOwn(req, who, since))
    }
    const o = running?.ended ? 'unknown' : await askOwner(t.accessToken, now)
    if (o !== 'owner' || running?.ended) {
      retire(t.accessToken, now + SESSION_MS)
      if (!await revokeToken(opts.fetch, { clientId: w.clientId, secret, accessToken: t.accessToken })) opts.log?.('sign-in revoke failed')
      opts.log?.(`remote sign-in ${o === 'other' ? NOT_OWNER : COULD_NOT_CHECK}`)
      return o === 'other'
        ? json(res, 200, { state: NOT_OWNER, code: NOT_OWNER, returnTo: w.returnTo }, givenAt(who) === since ? notOwnerCookie(req, who) : undefined)
        : json(res, 503, { state: COULD_NOT_CHECK, code: COULD_NOT_CHECK, error: AWAY_UNKNOWN }, clearOwn(req, who, since))
    }
    opts.log?.('remote sign-in signed-in')
    const mine = idsOf(sessions, who.email)
    while (mine.length >= AWAY_MAX) void dropSession(mine.shift() as string, who)
    const expiresAt = Math.min(now + SESSION_MS, t.accessExpiresAt)
    const sid = newId()
    sessions.set(sid, {
      email: who.email, githubToken: t.accessToken, signedInAt: now, expiresAt, until: performance.now() + (expiresAt - now),
      web: { clientId: w.clientId, refreshToken: null, tokenExpiresAt: t.accessExpiresAt, refreshing: null },
    })
    // Revoked at its end even when no request comes by then.
    setTimeout(() => prune(Date.now()), expiresAt - now + 1000).unref()
    return json(res, 200, { state: 'signed-in', expiresAt: new Date(expiresAt).toISOString(), returnTo: w.returnTo }, setCookie(req, who, sid, (expiresAt - now) / 1000))
  }

  async function start(req: IncomingMessage, res: ServerResponse, at: Place): Promise<number> {
    // The device sign-in is this computer's only: its code is not bound to the browser that asked for it.
    if (at !== 'local') return json(res, 403, { error: REMOTE_REFUSED })
    const g = await gate(at)
    if (!g.ok) return json(res, 403, { error: g.reason })
    const old = cookieId(req, at)
    void leave(old, at)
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
    }, setCookie(req, at, id, expiresIn))
  }

  async function poll(req: IncomingMessage, res: ServerResponse, place: Place): Promise<number> {
    if (place !== 'local') return json(res, 403, { error: REMOTE_REFUSED })
    const now = Date.now()
    prune(now)
    const id = cookieId(req, 'local')
    const p = id ? pending.get(id) : undefined
    if (!id || !p) return json(res, 200, { state: liveSession(req, place) ? 'signed-in' : 'expired' })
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
      sessions.set(sid, { email: null, githubToken: b.access_token, signedInAt: at, expiresAt })
      whoamiCache.clear()
      whoamiGen++
      return json(res, 200, { state: 'signed-in', expiresAt: new Date(expiresAt).toISOString() }, setCookie(req, 'local', sid, (expiresAt - at) / 1000))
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
      return json(res, 200, { state: error === 'expired_token' ? 'expired' : 'denied' }, clearCookie(req, 'local'))
    }
    return json(res, 502, { error: 'GitHub sign-in failed' })
  }

  /** Signs out here at once; a web sign-in's token is also revoked at GitHub (best effort, it ends the refresh token too). */
  async function signout(req: IncomingMessage, res: ServerResponse, at: Place): Promise<number> {
    if (at === 'remote') return json(res, 403, { error: REMOTE_REFUSED })
    if (at === 'local') whoamiCache.delete('')
    // A finish still running there makes no session after this: all of them are the one owner's.
    else for (const f of finishing) f.ended = true
    const id = cookieId(req, at)
    // On this computer it also voids a whoami still in flight, cookie or not.
    await (id || at !== 'local' ? leave(id, at) : dropSession(null, at))
    return json(res, 200, { decide: 'signed-out' }, clearCookie(req, at))
  }

  /** The factory's whole answer; null when it broke off at the remote address (on this computer the throw goes on, as before). */
  const answerText = (r: Response, at: Place): Promise<string | null> => r.text().catch((e: unknown) => { if (at === 'local') throw e; return null })
  // Only these mean that nothing was sent. A timeout, or a connection lost later, does not say.
  const neverConnected = (e: unknown): boolean =>
    e instanceof Error && isObj(e.cause) && typeof e.cause.code === 'string' && ['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT'].includes(e.cause.code)
  const outcomeUnknown = (res: ServerResponse) => json(res, 502, { error: AWAY_OUTCOME_UNKNOWN, code: OUTCOME_UNKNOWN })

  /** One log line for a decision or an act at the remote address: what, on which item, the status. Never who. */
  const noted = async (at: Place, raw: Buffer | null, status: Promise<number>): Promise<number> => {
    if (at === 'local' || at === 'remote') return status
    let failed: unknown = null
    // A throw is the proxy's own 500; it is noted all the same.
    const code = await status.catch((e: unknown) => { failed = e ?? new Error('failed'); return 500 })
    let body: unknown = null
    try { body = JSON.parse(raw?.toString('utf8') ?? '') } catch { body = null }
    const action = isObj(body) && typeof body.action === 'string' && /^[A-Za-z]{1,20}$/.test(body.action) ? body.action : 'unknown'
    const key = isObj(body) && isObj(body.input) && typeof body.input.key === 'string' && KEY.test(body.input.key) ? body.input.key : '-'
    opts.log?.(`remote ${action} ${key} ${code}`)
    if (failed) throw failed
    return code
  }

  async function decide(req: IncomingMessage, res: ServerResponse, at: Place, raw: Buffer | null): Promise<number> {
    if (at === 'remote') return json(res, 403, { error: REMOTE_REFUSED })
    const who = awayAt(at)
    const s = await freshSession(req, at)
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
    const g = await decisionGate(at, true)
    if (!g.ok) return json(res, 403, { error: g.reason })
    const refused = who ? await refuseUnlessOwner(req, res, s, who) : null
    if (refused !== null) return refused
    const key = input.key as string
    dropWhoami(req, at)

    // The nonce and the live plan, read with the console key just before the decision. The read names the person,
    // whatever access.fromGitHub says: the factory binds the nonce to them, and with the switch on it takes no decision
    // on a nonce bound to nobody.
    let status: Response
    try {
      status = await factory('/v1/status', consoleToken, { key }, { [USER_TOKEN_HEADER]: s.githubToken })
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

    // At the remote address a sign-out that came while the plan was read still stops the decision.
    if (who && liveSession(req, at) !== s) return json(res, 401, { error: 'sign in again' })
    let r: Response
    try {
      r = await factory(`/v1/${action}`, consoleToken, {
        ...input, userToken: s.githubToken, nonce, signedInAt: new Date(s.signedInAt).toISOString(),
      })
    } catch (e) {
      return who && !neverConnected(e) ? outcomeUnknown(res) : json(res, 502, { error: 'factory unreachable' })
    } finally {
      dropWhoami(req, at)
    }
    const planned = await answerText(r, at)
    if (planned === null) return outcomeUnknown(res)
    const text = redactSecrets(stripNonce(planned), [...secrets(), nonce])
    res.writeHead(r.status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
    res.end(text)
    return r.status
  }

  /**
   * Who the person here is, from the factory's /v1/whoami with the console key, their GitHub token in
   * the header and `signedInAt` (only when signed in). Remote viewers get `{viewer: "remote"}` without a
   * call, unless they are signed in there; one the factory does not name its owner is signed out. The answer carries
   * only WhoamiView fields, and is reused for the same session for 15 s.
   */
  async function whoami(req: IncomingMessage, res: ServerResponse, at: Place, raw: Buffer | null): Promise<number> {
    const who = awayAt(at)
    if (at === 'remote' || (who && !liveSession(req, at))) return json(res, 200, { viewer: 'remote' })
    let body: unknown = null
    try { body = raw?.length ? JSON.parse(raw.toString('utf8')) : {} } catch { body = null }
    if (!isObj(body) || Object.keys(body).length > 0) return json(res, 400, { error: 'whoami takes {}' })
    const g = await gate(at)
    if (!g.ok) return g.code === 'unavailable' ? json(res, 200, { viewer: 'unknown' }) : who ? json(res, 200, { viewer: 'remote' }) : json(res, 403, { error: g.reason })
    const consoleToken = opts.consoleToken as string
    const s = await freshSession(req, at)
    if (who && !s) return json(res, 200, { viewer: 'remote' })
    const id = s ? cookieId(req, at) ?? '' : ''
    const now = Date.now()
    const hit = whoamiCache.get(id)
    if (hit && now - hit.at < WHOAMI_CACHE_MS) return json(res, 200, hit.body)
    const gen = whoamiGen
    let r: Response
    try {
      r = await factory('/v1/whoami', consoleToken, s ? { signedInAt: new Date(s.signedInAt).toISOString() } : {},
        s ? { [USER_TOKEN_HEADER]: s.githubToken } : {})
    } catch {
      return json(res, 200, { viewer: 'unknown' })
    }
    const b = await readJson(r)
    const err = isObj(b) && isObj(b.error) ? b.error : null
    const o = who ? ownerIn(r, b) : null
    if (o === 'unknown' && (r.ok || r.status === 422)) return json(res, 200, { viewer: 'unknown' })
    if (who && o === 'other') {
      await dropSession(id, at)
      return json(res, 200, { viewer: 'remote' }, notOwnerCookie(req, who))
    }
    if (r.ok) {
      const view = whoamiView(b)
      if (!view) return json(res, 200, { viewer: 'unknown' })
      const clean = JSON.parse(redactSecrets(JSON.stringify({ viewer: s ? 'signed-in' : 'signed-out', whoami: view }), secrets())) as unknown
      // Not when a drop came while the factory was asked, or the session ended meanwhile.
      if (gen === whoamiGen && (id === '' || sessions.has(id))) whoamiCache.set(id, { at: now, body: clean })
      return json(res, 200, clean)
    }
    if (r.status === 401 && s && err?.rule === 'user-token') {
      // GitHub no longer takes this person's token: the sign-in is over.
      sessions.delete(id)
      forgetWhoami(id)
      return json(res, 200, { viewer: 'signed-out' }, clearCookie(req, at))
    }
    if (r.status === 422 && err?.code === 'refused') {
      const message = typeof err.message === 'string' ? redactSecrets(err.message, secrets()) : ''
      return json(res, 200, { viewer: 'no-access', message })
    }
    if (r.status === 404 || (r.status === 403 && err?.rule === 'door')) return json(res, 200, { viewer: 'old-factory' })
    return json(res, 200, { viewer: 'unknown' })
  }

  /**
   * Run control (retry, kill or close one item; pause and resume) or a new request, on this computer, or by the
   * factory's owner signed in at the remote address (asked again just before), for a live session, with the console
   * key and the person's GitHub token in the header (never the body). The factory checks the person's level (`request`
   * Propose, run control Build; owner only when no config is applied); its answer is passed on redacted. Checks, in order: remote 403, session
   * 401, input 400, console key 403, a fresh sign-in gate 403; nothing is forwarded before all of them pass.
   */
  async function act(req: IncomingMessage, res: ServerResponse, at: Place, raw: Buffer | null): Promise<number> {
    if (at === 'remote') return json(res, 403, { error: ACT_REMOTE_REFUSED })
    const who = awayAt(at)
    const s = await freshSession(req, at)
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
    const g = await gate(at, true)
    if (!g.ok) return json(res, 403, { error: g.reason })
    const refused = who ? await refuseUnlessOwner(req, res, s, who) : null
    if (refused !== null) return refused
    dropWhoami(req, at)
    let r: Response
    try {
      r = await factory(`/v1/${action}`, consoleToken, input, { [USER_TOKEN_HEADER]: s.githubToken })
    } catch (e) {
      return who && !neverConnected(e) ? outcomeUnknown(res) : json(res, 502, { error: 'factory unreachable' })
    } finally {
      dropWhoami(req, at)
    }
    const answered = await answerText(r, at)
    if (answered === null) return outcomeUnknown(res)
    const text = redactSecrets(answered, secrets())
    res.writeHead(r.status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
    res.end(text)
    return r.status
  }

  /**
   * Sync: asks the factory to read the control repo now (POST /v1/config {"refresh": true}), on this computer only,
   * with the console key and the signed-in person's GitHub token when there is one. With access.fromGitHub on it needs
   * one (422 sign-in-again), and a sign-in that ends meanwhile is a 401. A factory that refuses (its
   * console door does not hold it yet) gives `{synced: false, refused: true}`; the answer carries only the applied
   * commit and the number of apps, never the config itself.
   */
  async function sync(req: IncomingMessage, res: ServerResponse, at: Place): Promise<number> {
    if (at !== 'local') return json(res, 403, { error: SYNC_REMOTE_REFUSED })
    const consoleToken = opts.consoleToken
    if (!consoleToken) return json(res, 200, { synced: false, refused: true, reason: `no console API key at ${opts.consoleTokenFile ?? 'the console token file'}` })
    const who = await readerOf(req, at, { always: true })
    if (who.ended) return json(res, 401, ENDED_ANSWER)
    if (who.on && !who.person) return json(res, 422, signInAnswer('sign in on this computer to sync'))
    let r: Response
    try {
      r = await opts.fetch(`${opts.upstream}/v1/config`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${consoleToken}`,
          ...(who.person ? { [USER_TOKEN_HEADER]: who.person } : {}),
        },
        body: JSON.stringify({ refresh: true }),
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        redirect: 'error',
      })
    } catch {
      return json(res, 502, { error: 'factory unreachable' })
    }
    const b = await readJson(r)
    // A sync may have applied a new config, the switch included: the next read asks for it again.
    configs.here = configs.away = null
    if (!r.ok) return json(res, 200, { synced: false, refused: true, status: r.status })
    const apps = isObj(b) && Array.isArray(b.apps) ? b.apps.length : null
    const applied = isObj(b) && typeof b.appliedCommit === 'string' && /^[0-9a-f]{7,64}$/.test(b.appliedCommit) ? b.appliedCommit : null
    return json(res, 200, { synced: true, appliedCommit: applied, apps })
  }

  return {
    secrets,
    arrived: (req, at) => { if (liveSession(req, at)) cameSignedIn.add(req) },
    signedIn,
    readerOf,
    handle(req, res, pathname, method, at, body) {
      const local = at === 'local'
      if (pathname === '/_console/session' && method === 'GET') return session(req, res, at)
      // The web sign-in's routes exist only with the client secret; without it they are not there at all (as before).
      if (pathname === CALLBACK_PATH && method === 'GET' && signInSecret) return Promise.resolve(callback(res, at))
      if (pathname.startsWith('/_console/review/') && method === 'GET') return review.handle(req, res, pathname, method, local, body)
      if (method !== 'POST') return null
      if (pathname === '/_console/signin/start') return start(req, res, at)
      if (pathname === '/_console/signin/poll') return poll(req, res, at)
      if (pathname === '/_console/signin/web' && signInSecret) return startWeb(req, res, at, body)
      if (pathname === '/_console/signin/finish' && signInSecret) return finish(req, res, at, body)
      if (pathname === '/_console/signout') return signout(req, res, at)
      if (pathname === '/_console/decide') return noted(at, body, decide(req, res, at, body))
      if (pathname === '/_console/whoami') return whoami(req, res, at, body)
      if (pathname === '/_console/act') return noted(at, body, act(req, res, at, body))
      if (pathname === '/_console/sync') return sync(req, res, at)
      if (pathname.startsWith('/_console/review/')) return review.handle(req, res, pathname, method, local, body)
      return null
    },
  }
}
