// Reviews from the console (PRD §5.2, spec RV §4.3): Approve and Request changes on a run's pull request are real
// GitHub reviews by the signed-in person, sent with a one-use token of a third GitHub App, the review App
// (pull_requests: write, nothing else, device flow off). The console server holds the App's client secret and every
// review token in memory: never in a response, a log line, a URL or the browser. On this computer only.
//
// The flow, one redirect per review:
//   POST /_console/review/start {key, act, headSha, returnTo?}: signed in, the decision gate open, the factory's
//     reviewCard says this person may do `act` on this head and names the review App. Answers GitHub's authorize URL
//     (state + PKCE S256) and keeps what was asked (key, act, head) for this session, single use, 10 minutes.
//   GET /_console/review/callback: a fixed page, no data, no server work. Its script posts {code, state} same origin.
//   POST /_console/review/finish {code, state}: the state must be the one this session started (spent on first use,
//     right or wrong). The code is swapped with the client secret and the exact verifier. GitHub's answer must carry
//     `expires_in`; the refresh token is dropped. The access token is kept for this session for at most 10 minutes,
//     then revoked if unused.
//   POST /_console/review/submit {key, act, headSha, note?}: the same key, act and head as asked. Reads `status {key}`
//     with the console key and the person's GitHub token for a fresh decision nonce, sends `approve` or
//     `requestChanges` with the console key, then revokes the review token at GitHub whatever the answer.
// `approve` and `requestChanges` are never in the proxy's ALLOWED_ACTIONS: only submit reaches them. See docs/security.md.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { authorizeUrl, newState, pkcePair, readClientSecret, returnPath, revokeToken, sameText } from './signin-web.ts'

export const REVIEW_CALLBACK_PATH = '/_console/review/callback'
export const REVIEW_START_PATH = '/_console/review/start'
export const REVIEW_FINISH_PATH = '/_console/review/finish'
export const REVIEW_SUBMIT_PATH = '/_console/review/submit'
/** The factory's read the start checks first; it is also a forwarded read (ALLOWED_ACTIONS). */
export const REVIEW_CARD_PATH = '/v1/review/card'
/** The two review actions, sent only by submit, never forwarded from the browser. */
export const REVIEW_ACTIONS: Readonly<Record<ReviewAct, string>> = {
  approve: '/v1/review/approve',
  requestChanges: '/v1/review/request-changes',
}
export type ReviewAct = 'approve' | 'requestChanges'
/** Longest a review token is kept: 10 minutes, or less when GitHub's own expiry is sooner. Then it is revoked. */
export const REVIEW_TOKEN_MS = 10 * 60 * 1000
/** How long a started review sign-in waits for GitHub to send the browser back (GitHub's code lives 10 minutes). */
export const REVIEW_FLOW_MS = 10 * 60 * 1000
/** A review token, verifier or nonce stays on the redaction list this long after it was dropped. */
export const RETIRED_MS = 60 * 60 * 1000
/** The longest note (request changes), after trim: the factory's limit. */
export const NOTE_MAX = 4000
export const REVIEW_REMOTE_REFUSED = 'reviews are only possible on this computer'
/** The header that carries the signed-in person's GitHub token to the factory (USER_TOKEN_HEADER in @asf/api). */
const USER_TOKEN_HEADER = 'x-asf-user-token'
const UPSTREAM_TIMEOUT_MS = 10_000
/**
 * approve and requestChanges: the factory makes several GitHub calls in turn for one (spec RV §5.3), so they get longer.
 * Past it the console answers 504 `review-timeout`: the review may have landed, so the card is read again.
 */
export const REVIEW_ACTION_TIMEOUT_MS = 60_000

/** The review App's client secret, and the client ID setup wrote beside it (null when that file is missing). */
export interface ReviewAppSecret { secret: string; clientId: string | null }

const CLIENT_ID = /^[A-Za-z0-9._-]{1,64}$/
const KEY = /^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,9}$/
const HEAD = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const NONCE = /^[A-Za-z0-9_-]{43}$/
const STATE = /^[A-Za-z0-9_-]{43}$/
const CODE = /^[A-Za-z0-9_-]{1,256}$/
const RULE = /^[a-z][a-z0-9-]{0,63}$/

/**
 * Reads the review App's client secret file with the sign-in secret's reader and checks (regular file, this user's,
 * 0600, one line), and the client ID in `<file>.client-id` when it is there. `null`: no secret file, so reviews from
 * the console are off. `problem`: unsafe or malformed; the caller logs it (path only) and reviews stay off.
 */
export async function readReviewSecret(path: string): Promise<ReviewAppSecret | { problem: string } | null> {
  const s = await readClientSecret(path, 'review')
  if (!s || 'problem' in s) return s
  let clientId: string | null = null
  try {
    const t = (await readFile(`${path}.client-id`, 'utf8')).trim()
    if (!CLIENT_ID.test(t)) return { problem: `the review client ID file ${path}.client-id does not hold one client ID` }
    clientId = t
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') return { problem: `the review client ID file ${path}.client-id cannot be read` }
  }
  return { secret: s.secret, clientId }
}

/** What GitHub's token endpoint gave for a review: a token that ends, or why not. A refresh token is never kept. */
export type ReviewTokenAnswer =
  | { ok: true; accessToken: string; expiresInMs: number }
  | { ok: false; why: 'refused' | 'down' | 'no-expiry'; accessToken?: string }

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const tokenOk = (x: unknown): x is string => typeof x === 'string' && x.length >= 1 && x.length <= 512

/**
 * Reads a review token answer. `expires_in` is required: the review App has expiring user tokens on, and a token with
 * no end is refused (its `accessToken` is given back only so the caller can revoke it).
 */
export async function reviewTokenAnswer(r: Response | null): Promise<ReviewTokenAnswer> {
  if (!r) return { ok: false, why: 'down' }
  let b: unknown = null
  try { b = JSON.parse(await r.text()) } catch { b = null }
  if (r.ok && isObj(b) && tokenOk(b.access_token)) {
    if (typeof b.expires_in !== 'number' || !Number.isFinite(b.expires_in) || b.expires_in <= 0) {
      return { ok: false, why: 'no-expiry', accessToken: b.access_token }
    }
    return { ok: true, accessToken: b.access_token, expiresInMs: b.expires_in * 1000 }
  }
  return { ok: false, why: isObj(b) && typeof b.error === 'string' ? 'refused' : 'down' }
}

/** Fields that carry a person's GitHub token or a review token in a factory input; never sent back to the browser. */
export const TOKEN_FIELDS: readonly string[] = ['userToken', 'reviewToken']
const TOKEN_FIELD = /"(?:userToken|reviewToken)"/

/** Replaces the value of every TOKEN_FIELDS field, at any depth of a JSON text, with [redacted]. Other text is unchanged. */
export function redactTokenFields(text: string): string {
  if (!TOKEN_FIELD.test(text)) return text
  let body: unknown
  try { body = JSON.parse(text) } catch { return text }
  const walk = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(walk)
    if (!x || typeof x !== 'object') return x
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, TOKEN_FIELDS.includes(k) ? '[redacted]' : walk(v)]))
  }
  return JSON.stringify(walk(body))
}

/** Swaps a review code: the client secret, the code, the same redirect and the exact verifier bytes, form-encoded. */
async function exchange(fetcher: typeof fetch, tokenUrl: string, p: { clientId: string; secret: string; code: string; redirect: string; verifier: string }): Promise<Response | null> {
  return fetcher(tokenUrl, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: p.clientId, client_secret: p.secret, code: p.code, redirect_uri: p.redirect, code_verifier: p.verifier }).toString(),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    redirect: 'error',
  }).catch(() => null)
}

/** The redirect GitHub sends the browser back to: always 127.0.0.1 and the console's own port, never the Host header. */
export const reviewRedirectUri = (port: number): string => `http://127.0.0.1:${port}${REVIEW_CALLBACK_PATH}`

// The callback page. It takes nothing from the request: its script reads code and state from its own address, takes
// them out of the address bar and history, posts them same origin, then goes where the server says (a path only).
const CALLBACK_SCRIPT = `(async()=>{const q=new URLSearchParams(location.search);history.replaceState(null,'',location.pathname);
const say=t=>{document.getElementById('t').textContent=t;document.getElementById('s').hidden=true;document.getElementById('a').hidden=false};
const code=q.get('code'),state=q.get('state');if(!code||!state){say(q.get('error')==='access_denied'?'Reviews from the console were not allowed on GitHub.':'GitHub did not send a review code.');return}
try{const r=await fetch('${REVIEW_FINISH_PATH}',{method:'POST',headers:{'content-type':'application/json'},credentials:'same-origin',body:JSON.stringify({code,state})});
const b=await r.json().catch(()=>({}));if(r.ok&&typeof b.returnTo==='string'&&b.returnTo.startsWith('/')&&!b.returnTo.startsWith('//')){location.replace(b.returnTo);return}
say(typeof b.error==='string'?b.error:'The review sign-in did not finish.')}catch{say('The review sign-in did not finish.')}})()`

const CALLBACK_STYLE = `body{margin:0;min-height:100vh;display:grid;place-items:center;font:14px/1.5 system-ui,sans-serif;background:#f6f6f4;color:#1c1c1a}
@media(prefers-color-scheme:dark){body{background:#151514;color:#ecece8}}main{display:grid;gap:6px;justify-items:center;text-align:center;padding:24px}
b{font-size:16px}span{opacity:.7}a{color:inherit}`

export const REVIEW_CALLBACK_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Review</title><style>${CALLBACK_STYLE}</style></head><body><main><b id="t">Back from GitHub…</b><span id="s">One moment.</span>
<a id="a" href="/" hidden>Back to the console</a></main><script>${CALLBACK_SCRIPT}</script></body></html>`

const hash = (s: string) => createHash('sha256').update(s, 'utf8').digest('base64')

/** The callback page's headers: only its own script and style run, it may only call this origin, and no referrer leaves. */
export const REVIEW_CALLBACK_HEADERS: Readonly<Record<string, string>> = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  // same-origin, not no-referrer: a same-origin POST must still carry its Origin for the POST guard.
  'referrer-policy': 'same-origin',
  'content-security-policy': `default-src 'none'; script-src 'sha256-${hash(CALLBACK_SCRIPT)}'; style-src 'sha256-${hash(CALLBACK_STYLE)}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
}

/** The live session of a request: its id and the person's GitHub token (identity only). */
export interface ReviewSession { id: string; githubToken: string }

export interface ReviewOptions {
  /** The review App's client secret, or null: reviews from the console are off (start answers 409). */
  secret: ReviewAppSecret | null
  consoleToken: string | null
  consoleTokenFile: string | null
  upstream: string
  fetch: typeof fetch
  /** GitHub's token endpoint (decide.ts GITHUB_TOKEN_URL). */
  tokenUrl: string
  /** The port this console is bound to, for the redirect. */
  port: () => number | null
  /** This request's live session, its web token refreshed when due; null when signed out. */
  session: (req: IncomingMessage) => Promise<ReviewSession | null>
  /** True while the session id is live (a review token outliving its session is revoked). */
  alive: (id: string) => boolean
  /** The decision gate (local, console key, console sign-in, console in decisionDoors), from a fresh /v1/config. */
  gate: (local: boolean) => Promise<{ ok: true } | { ok: false; reason: string }>
  /** Every secret the server holds now (this module's included), for redacting what goes to the browser. */
  secrets: () => string[]
  /** Puts a value on the server's redaction list until `until` (the nonce). */
  retire: (value: string, until: number) => void
  /** Drops the cached whoami of this request's session (its access may have changed). */
  dropWhoami: (req: IncomingMessage) => void
  /** Log sink for codes only (never a token, a secret or an error's text); defaults to nothing. */
  log?: (line: string) => void
}

export interface Review {
  /** The review client secret, every live review token and verifier, and recently dropped ones. */
  secrets(): string[]
  /** Ends this session's review sign-in and revokes its token (sign-out, a new sign-in, a dropped session). */
  endSession(id: string): Promise<void>
  /** Answers a /_console/review/... route; null when the path is not one of them. */
  handle(req: IncomingMessage, res: ServerResponse, pathname: string, method: string, local: boolean, body: Buffer | null): Promise<number> | null
}

/** What a review sign-in was started for: one act on one key's head. */
interface Ask { key: string; act: ReviewAct; headSha: string }
interface Pending extends Ask { clientId: string; state: string; verifier: string; redirect: string; returnTo: string; expiresAt: number }
interface Grant extends Ask { clientId: string; token: string; expiresAt: number; timer: ReturnType<typeof setTimeout> | null }

function json(res: ServerResponse, status: number, body: unknown): number {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
  res.end(JSON.stringify(body))
  return status
}

const parse = (raw: Buffer | null): unknown => {
  try { return raw?.length ? JSON.parse(raw.toString('utf8')) : null } catch { return null }
}
const onlyFields = (o: Record<string, unknown>, allowed: readonly string[]) => Object.keys(o).every(k => allowed.includes(k))
const isAct = (x: unknown): x is ReviewAct => x === 'approve' || x === 'requestChanges'

/** `{key, act, headSha}` checked: a work item key, one of the two acts, a full commit SHA. */
function askOf(b: Record<string, unknown>): Ask | null {
  if (typeof b.key !== 'string' || !KEY.test(b.key) || !isAct(b.act) || typeof b.headSha !== 'string' || !HEAD.test(b.headSha)) return null
  return { key: b.key, act: b.act, headSha: b.headSha }
}

/**
 * The note of a request for changes: 1 to 4000 characters after trim, sent trimmed and never cut. Approve takes none.
 * Undefined when the body is wrong for the act.
 */
export function noteOf(act: ReviewAct, note: unknown): string | null | undefined {
  if (act === 'approve') return note === undefined ? null : undefined
  if (typeof note !== 'string') return undefined
  const t = note.trim()
  return t.length >= 1 && t.length <= NOTE_MAX ? t : undefined
}

export function createReview(opts: ReviewOptions): Review {
  const secret = opts.secret
  // One pending review sign-in and at most one review token per console session, keyed by the session id.
  const pending = new Map<string, Pending>()
  const grants = new Map<string, Grant>()
  // Review tokens and verifiers already dropped, kept on the redaction list for an hour.
  const retired = new Map<string, number>()
  const retire = (value: string, until = Date.now() + RETIRED_MS) => retired.set(value, Math.max(until, retired.get(value) ?? 0))

  const revoke = (g: Grant): Promise<void> => {
    if (g.timer) clearTimeout(g.timer)
    g.timer = null
    retire(g.token)
    if (!secret) return Promise.resolve()
    // One retry; if GitHub still says no, the token lives to GitHub's own expiry, so the log says so (a code only).
    // revokeToken never throws, so neither does this: prune calls it without waiting.
    const p = { clientId: g.clientId, secret: secret.secret, accessToken: g.token }
    return revokeToken(opts.fetch, p)
      .then(ok => ok || revokeToken(opts.fetch, p))
      .then(ok => { if (!ok) opts.log?.('review revoke failed') })
  }
  /** Takes the session's review token out (single use) and returns it; it is still to be revoked by the caller. */
  const take = (id: string): Grant | null => {
    const g = grants.get(id) ?? null
    grants.delete(id)
    return g
  }
  const dropGrant = (id: string): Promise<void> => {
    const g = take(id)
    return g ? revoke(g) : Promise.resolve()
  }
  const dropPending = (id: string) => {
    const p = pending.get(id)
    if (p) retire(p.verifier)
    pending.delete(id)
  }

  const prune = (now: number) => {
    for (const [id, p] of pending) if (now >= p.expiresAt || !opts.alive(id)) { retire(p.verifier); pending.delete(id) }
    for (const [id, g] of grants) if (now >= g.expiresAt || !opts.alive(id)) { grants.delete(id); void revoke(g) }
    for (const [v, until] of retired) if (now >= until) retired.delete(v)
  }

  const secrets = (): string[] => [
    secret?.secret, ...[...grants.values()].map(g => g.token), ...[...pending.values()].map(p => p.verifier), ...retired.keys(),
  ].filter((s): s is string => !!s)

  const redact = (text: string, extra: readonly string[] = []): string => {
    let out = text
    for (const s of [...opts.secrets(), ...secrets(), ...extra]) if (s) out = out.split(s).join('[redacted]')
    return redactTokenFields(out)
  }

  const factory = (path: string, key: string, body: unknown, extra: Record<string, string> = {}, timeoutMs = UPSTREAM_TIMEOUT_MS) => opts.fetch(`${opts.upstream}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${key}`, ...extra },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'error',
  })

  /** The redirect for this request, or null: an unknown port, or not opened at 127.0.0.1:<port> (the cookie's host). */
  const redirectFor = (req: IncomingMessage): string | null => {
    const port = opts.port() ?? null
    if (!port) return null
    return (req.headers.host ?? '').toLowerCase() === `127.0.0.1:${port}` ? reviewRedirectUri(port) : null
  }

  /**
   * Starts a review sign-in for one act on one head. Checks, in order: remote 403, no review secret 409 `review-off`,
   * no session 401, input 400, console key 403, the decision gate 403, the address 409, then the factory's
   * reviewCard {key}: the review App named (409 `review-app-off`), the same head (409 `head-moved`), the act allowed
   * (403 with the factory's rule), and the secret's App the same as the card's (409 `secret-app`).
   */
  async function start(req: IncomingMessage, res: ServerResponse, local: boolean, raw: Buffer | null): Promise<number> {
    if (!local) return json(res, 403, { error: REVIEW_REMOTE_REFUSED, code: 'remote' })
    prune(Date.now())
    if (!secret) return json(res, 409, { error: 'reviews from the console are not set up on this computer', code: 'review-off' })
    const s = await opts.session(req)
    if (!s) return json(res, 401, { error: 'sign in again', code: 'sign-in-again' })
    const body = parse(raw)
    const ask = isObj(body) && onlyFields(body, ['key', 'act', 'headSha', 'returnTo']) ? askOf(body) : null
    if (!isObj(body) || !ask) return json(res, 400, { error: 'review/start takes {key, act, headSha, returnTo?}' })
    const consoleToken = opts.consoleToken
    if (!consoleToken) return json(res, 403, { error: `no console API key at ${opts.consoleTokenFile ?? 'the console token file'}`, code: 'no-console-key' })
    const g = await opts.gate(local)
    if (!g.ok) return json(res, 403, { error: g.reason, code: 'door-off' })
    const redirect = redirectFor(req)
    if (!redirect) return json(res, 409, { error: `open the console at http://127.0.0.1:${opts.port() ?? '<port>'} to review`, code: 'address' })

    let r: Response
    try {
      r = await factory(REVIEW_CARD_PATH, consoleToken, { key: ask.key }, { [USER_TOKEN_HEADER]: s.githubToken })
    } catch {
      return json(res, 502, { error: 'factory unreachable', code: 'unavailable' })
    }
    let card: unknown = null
    try { card = JSON.parse(await r.text()) } catch { card = null }
    if (!r.ok || !isObj(card) || card.key !== ask.key) return json(res, 502, { error: 'the factory did not answer the review card', code: 'unavailable', status: r.status })
    const app = isObj(card.reviewApp) && typeof card.reviewApp.clientId === 'string' && CLIENT_ID.test(card.reviewApp.clientId) ? card.reviewApp.clientId : null
    if (!app) return json(res, 409, { error: 'the factory has no review App set up', code: 'review-app-off' })
    if (typeof card.headSha !== 'string' || !HEAD.test(card.headSha)) return json(res, 502, { error: 'the factory did not answer the review card', code: 'unavailable' })
    if (card.headSha !== ask.headSha) return json(res, 409, { error: 'the pull request moved', code: 'head-moved', headSha: card.headSha })
    const rule = isObj(card.can) ? card.can[ask.act] : undefined
    if (rule !== null) {
      return json(res, 403, { error: 'the factory does not take this review from you', code: 'not-allowed', ...(typeof rule === 'string' && RULE.test(rule) ? { rule } : {}) })
    }
    if (secret.clientId !== null && secret.clientId !== app) {
      return json(res, 409, { error: 'the review client secret on this computer is for another App', code: 'secret-app' })
    }

    // A new ask replaces the session's old one and revokes a token it had not used.
    dropPending(s.id)
    await dropGrant(s.id)
    const { verifier, challenge } = pkcePair()
    const state = newState()
    pending.set(s.id, {
      ...ask, clientId: app, state, verifier, redirect, returnTo: returnPath(body.returnTo), expiresAt: Date.now() + REVIEW_FLOW_MS,
    })
    opts.dropWhoami(req)
    return json(res, 200, { authorizeUrl: authorizeUrl(app, redirect, state, challenge) })
  }

  /** GitHub's redirect lands here: a fixed page that posts the code same origin. Nothing in the request is read or echoed. */
  function callback(res: ServerResponse, local: boolean): number {
    if (!local) return json(res, 403, { error: REVIEW_REMOTE_REFUSED, code: 'remote' })
    res.writeHead(200, { ...REVIEW_CALLBACK_HEADERS })
    res.end(REVIEW_CALLBACK_HTML)
    return 200
  }

  /**
   * Finishes a review sign-in: this session's pending flow is taken out first (single use, right or wrong), its state
   * matched in constant time, the code swapped with the client secret and the exact verifier. A token answer without
   * `expires_in` is refused and the token revoked. The refresh token is never kept.
   */
  async function finish(req: IncomingMessage, res: ServerResponse, local: boolean, raw: Buffer | null): Promise<number> {
    if (!local) return json(res, 403, { error: REVIEW_REMOTE_REFUSED, code: 'remote' })
    prune(Date.now())
    const s = await opts.session(req)
    if (!s) return json(res, 401, { error: 'sign in again', code: 'sign-in-again' })
    const p = pending.get(s.id)
    dropPending(s.id)
    const body = parse(raw)
    if (!isObj(body) || !onlyFields(body, ['code', 'state']) || typeof body.code !== 'string' || !CODE.test(body.code)
      || typeof body.state !== 'string' || !STATE.test(body.state)) {
      return json(res, 400, { error: 'malformed review sign-in answer', code: 'malformed' })
    }
    if (!p) return json(res, 400, { error: 'this review sign-in has expired; try again', code: 'expired' })
    if (!sameText(body.state, p.state)) return json(res, 400, { error: 'this review sign-in did not start here; try again', code: 'state' })
    if (!secret) return json(res, 409, { error: 'reviews from the console are not set up on this computer', code: 'review-off' })

    const t = await reviewTokenAnswer(await exchange(opts.fetch, opts.tokenUrl, {
      clientId: p.clientId, secret: secret.secret, code: body.code, redirect: p.redirect, verifier: p.verifier,
    }))
    if (!t.ok) {
      if (t.accessToken) {
        // A token with no end: never kept, revoked at once.
        await revoke({ ...p, token: t.accessToken, expiresAt: 0, timer: null })
        return json(res, 502, { error: 'GitHub gave a review token that does not expire; turn on expiring user tokens for the review App', code: 'no-expiry' })
      }
      return t.why === 'refused'
        ? json(res, 400, { error: 'GitHub refused the review sign-in; try again', code: 'github-refused' })
        : json(res, 502, { error: 'GitHub unreachable', code: 'github-down' })
    }
    const now = Date.now()
    // Kept at most 10 minutes, and a minute short of GitHub's own expiry.
    const life = Math.max(0, Math.min(REVIEW_TOKEN_MS, t.expiresInMs - 60_000))
    const grant: Grant = { key: p.key, act: p.act, headSha: p.headSha, clientId: p.clientId, token: t.accessToken, expiresAt: now + life, timer: null }
    // Signed out, or another review started, while GitHub answered: this token is not wanted.
    if (!opts.alive(s.id) || pending.has(s.id)) {
      await revoke(grant)
      return json(res, 409, { error: 'this review sign-in was replaced; try again', code: 'expired' })
    }
    // GitHub gave a token that ends within a minute: too short to send a review with.
    if (life === 0) {
      await revoke(grant)
      return json(res, 502, { error: 'GitHub gave a review sign-in that ends within a minute; try again', code: 'short-expiry' })
    }
    await dropGrant(s.id)
    grant.timer = setTimeout(() => { if (grants.get(s.id) === grant) { grants.delete(s.id); void revoke(grant) } }, life)
    grant.timer.unref?.()
    grants.set(s.id, grant)
    return json(res, 200, {
      state: 'ready', key: grant.key, act: grant.act, headSha: grant.headSha, expiresAt: new Date(grant.expiresAt).toISOString(), returnTo: p.returnTo,
    })
  }

  /**
   * Sends the review. Checks, in order: remote 403, no session 401, input 400, this session's review token for the
   * same key, act and head (else 409 `review-sign-in`, and a token asked for something else is revoked). From then on
   * the token is revoked at GitHub whatever happens: console key 403, the decision gate 403, `status {key}` with the
   * person's token for a fresh nonce (403 without one), then `approve` or `requestChanges` with the console key. The
   * factory's status and redacted body come back.
   */
  async function submit(req: IncomingMessage, res: ServerResponse, local: boolean, raw: Buffer | null): Promise<number> {
    if (!local) return json(res, 403, { error: REVIEW_REMOTE_REFUSED, code: 'remote' })
    prune(Date.now())
    const s = await opts.session(req)
    if (!s) return json(res, 401, { error: 'sign in again', code: 'sign-in-again' })
    const body = parse(raw)
    const ask = isObj(body) && onlyFields(body, ['key', 'act', 'headSha', 'note']) ? askOf(body) : null
    const note = ask && isObj(body) ? noteOf(ask.act, body.note) : undefined
    if (!ask || note === undefined) return json(res, 400, { error: 'review/submit takes {key, act, headSha, note?}; a request for changes needs a note of 1 to 4000 characters' })
    const g = take(s.id)
    if (!g) return json(res, 409, { error: 'allow this review on GitHub first', code: 'review-sign-in' })
    let out: { status: number; body: unknown } | { status: number; text: string }
    try {
      out = await send(req, local, s, g, ask, note)
    } finally {
      // Whatever the answer, and before it goes back: the token is used once.
      await revoke(g)
    }
    if ('text' in out) {
      res.writeHead(out.status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
      res.end(out.text)
      return out.status
    }
    return json(res, out.status, out.body)
  }

  /** submit's work once the review token is taken: what to answer, with the token still to be revoked by the caller. */
  async function send(req: IncomingMessage, local: boolean, s: ReviewSession, g: Grant, ask: Ask, note: string | null): Promise<{ status: number; body: unknown } | { status: number; text: string }> {
    if (g.key !== ask.key || g.act !== ask.act || g.headSha !== ask.headSha) {
      return { status: 409, body: { error: 'the review was allowed for something else; try again', code: 'review-sign-in' } }
    }
    const consoleToken = opts.consoleToken
    if (!consoleToken) return { status: 403, body: { error: `no console API key at ${opts.consoleTokenFile ?? 'the console token file'}`, code: 'no-console-key' } }
    const gate = await opts.gate(local)
    if (!gate.ok) return { status: 403, body: { error: gate.reason, code: 'door-off' } }
    opts.dropWhoami(req)

    // A fresh nonce, bound by the factory to this key, this person and this head.
    let status: Response
    try {
      status = await factory('/v1/status', consoleToken, { key: ask.key }, { [USER_TOKEN_HEADER]: s.githubToken })
    } catch {
      return { status: 502, body: { error: 'factory unreachable', code: 'unavailable' } }
    }
    let item: unknown = null
    try { item = JSON.parse(await status.text()) } catch { item = null }
    const nonce = status.ok && isObj(item) && typeof item.decisionNonce === 'string' && NONCE.test(item.decisionNonce) ? item.decisionNonce : null
    if (nonce) opts.retire(nonce, Date.now() + RETIRED_MS)
    if (!nonce) return { status: 403, body: { error: `the factory takes no review from the console on ${ask.key} now`, code: 'no-nonce' } }

    let r: Response
    let text: string
    try {
      r = await factory(REVIEW_ACTIONS[ask.act], consoleToken, {
        key: ask.key, headSha: ask.headSha, nonce, userToken: s.githubToken, reviewToken: g.token, ...(note !== null ? { note } : {}),
      }, {}, REVIEW_ACTION_TIMEOUT_MS)
      text = await r.text()
    } catch (e) {
      if ((e as Error | null)?.name === 'TimeoutError') {
        return { status: 504, body: { error: 'the factory did not answer in time; the review may have been sent, so the card is read again', code: 'review-timeout' } }
      }
      return { status: 502, body: { error: 'factory unreachable', code: 'unavailable' } }
    } finally {
      opts.dropWhoami(req)
    }
    return { status: r.status, text: redact(text, [nonce, g.token, s.githubToken]) }
  }

  return {
    secrets,
    endSession: async id => { dropPending(id); await dropGrant(id) },
    handle(req, res, pathname, method, local, body) {
      // The callback page exists only with the review secret, as the sign-in callback does.
      if (pathname === REVIEW_CALLBACK_PATH && method === 'GET' && secret) return Promise.resolve(callback(res, local))
      if (method !== 'POST') return null
      if (pathname === REVIEW_START_PATH) return start(req, res, local, body)
      // finish and submit exist only with the review secret, like the callback; start answers 409 review-off for the UI.
      if (pathname === REVIEW_FINISH_PATH && secret) return finish(req, res, local, body)
      if (pathname === REVIEW_SUBMIT_PATH && secret) return submit(req, res, local, body)
      return null
    },
  }
}
