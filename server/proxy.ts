// A small local door to the factory API. It serves the built console and forwards only read-only
// routes to the factory: nineteen actions with POST (status also answers one item for a {"key"} body)
// and one item's explain.json with GET, adding the read key itself (the console's own key, never the CLI's: a read
// waits until read-key.ts has checked with the factory that the key names no person); an item's visuals (mocks) go through visuals.ts
// with GET, on this computer only, with the console key. On this computer only, needs-you,
// history and status go with the console key when there is one (the console door shows raised titles),
// and the /_console/ routes in decide.ts add a GitHub sign-in, whoami, the owner's decisions and run
// control, sent with the console key, and review-web.ts the console's GitHub reviews. The reads that answer for a
// person (PERSON_READS: the three access reads of Security & access and the review card) follow the factory's
// access.fromGitHub: off, the read key alone, as every read, except the review card, which goes with the signed-in
// person on this computer when there is one; on, only with the console key and the signed-in person's GitHub token on
// this computer, and the console itself refuses them with no person. Every other read (explain.json, visuals and
// Sync included) follows the same rule while the switch is on, or was when last known: it names the signed-in person on
// this computer, or the console refuses it (422), remote ones too. Only /v1/config goes with no person. Whatever the
// switch, a read that began with a session and lost it is a 401, never sent with no person (Reader in decide.ts).
// Keys are read once at startup and never reach the browser, a response or a log line.
// Every POST first passes the guard in guard.ts (Host, Origin or Referer, JSON only); see docs/security.md.
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { extname, normalize, resolve, sep } from 'node:path'
import { AWAY_SIGN_IN, createDecide, ENDED_ANSWER, redactSecrets, signInAnswer, stripNonce, USER_TOKEN_HEADER, type Decide } from './decide.ts'
import type { ReviewAppSecret } from './review-web.ts'
import { awayOf, checkPostHeaders, createBudget, isRemoteRequest, jsonBodyOk, repeatsHeader, sessionCookieFor, viaProxy, type Place } from './guard.ts'
import { type ReadKeyCheck, stripRaisedTitles } from './read-key.ts'
import { JWT_HEADER, type RemoteAccess } from './remote.ts'
import { createVisuals } from './visuals.ts'

export const HOST = '127.0.0.1'
export const FACTORY_API = 'http://127.0.0.1:7461'

/** Read-only facts about this console (which factory API port it talks to), for the status strip. */
export const CONSOLE_INFO_PATH = '/_console.json'

/**
 * The only actions forwarded with POST. With EXPLAIN_PATH they are the whole allowlist: every other path or method gets 404.
 * Each is a read-only action of @asf/api (listed in docs/api/v1-schemas.json): slots, vm/toolchains and
 * learn/suggestions feed the Machines and Context screens, context/files and context/file the Context screen's
 * file browser, pipeline the Pipeline screen, skills the Skills & tools screen, machines the Machines screen, agents the
 * Agents screen, operations Factory settings, history the Inbox's Done group, access/* Security & access, review/card the
 * Inbox's review card. All nineteen are on the factory's console door, so the console's own key reads them. All nineteen
 * go remote too, with the read key, while access.fromGitHub is off; on, all but config need a signed-in person
 * on this computer (docs/security.md).
 * `/v1/whoami` is never here: only the console server asks it, through POST /_console/whoami. Nor are the two review
 * actions, `/v1/review/approve` and `/v1/review/request-changes`: only POST /_console/review/submit sends them.
 */
export const ALLOWED_ACTIONS: ReadonlySet<string> = new Set([
  '/v1/status', '/v1/needs-you', '/v1/history', '/v1/config', '/v1/digest',
  '/v1/slots', '/v1/vm/toolchains', '/v1/learn/suggestions',
  // The app's context files (the Context screen): the list, and one file's text. Both are on the cli and console
  // doors, so the read key reaches them; they are not on MCP, the session door or Slack.
  '/v1/context/files', '/v1/context/file',
  // The blueprint the factory runs and one app's counts per stage (the Pipeline screen). On the cli and console doors
  // like the context reads, not on MCP.
  '/v1/pipeline',
  // Every skill and tool the factory gives its agents, with who uses each (the Skills & tools screen). On the cli and
  // console doors like the pipeline read, not on MCP.
  '/v1/skills',
  // The machines the factory uses (the Machines screen): limactl's view of its workspace and CI VMs. On the cli and
  // console doors, not on MCP.
  '/v1/machines',
  // The factory's agents, from code, and one app's stats, live step and statuses (the Agents screen). Same doors.
  '/v1/agents',
  // Pause, cap, restart-needed and drift as the factory runs them (Factory settings). Served only on an OFS tree;
  // read-only, on the cli, mcp and console doors.
  '/v1/operations',
  // Security & access: the people and their GitHub roles per app, the sign-in App and MCP door checks, and recent
  // decisions by person. On the cli and console doors, not on MCP. See PERSON_READS for the key they go with.
  '/v1/access/people', '/v1/access/checks', '/v1/access/decisions',
  // One run's pull request as a review card: its head, checks, who may approve or request changes and what follows
  // (the Inbox's review card). Read-only, on the console door only, not on MCP. The review actions are not here.
  // See PERSON_READS for the key it goes with.
  '/v1/review/card',
])

/**
 * Reads that answer for a person: the access reads (the apps they hold a role on) and the review card (its `can` and
 * `mine` say what the signed-in person may do and did). They follow the factory's `access.fromGitHub`
 * (decide.readerOf, from /v1/config):
 * - Off: they go with the read key alone, as every read, and carry no person; except the review card (PERSON_READS_OFF),
 *   which goes with the console key and the person's GitHub token (x-asf-user-token) for a signed-in session on this
 *   computer, so the factory can tell the owner, and falls back to the read key alone on a 401.
 * - On: they go only for a signed-in session on this computer, with the console key and the person's GitHub token, and
 *   with no fallback; with no person (signed out, no console key, or remote) the console refuses them itself (422
 *   sign-in-again) and nothing reaches the factory.
 * The switch unreadable: 503, not forwarded, unless it was on when last read: then as on.
 * Every other read but /v1/config is named or refused the same way while the switch is on. It waits for the switch at
 * most SWITCH_WAIT_MS, and while the switch is not known it goes as with the switch off.
 */
export const PERSON_READS: ReadonlySet<string> = new Set(['/v1/access/people', '/v1/access/checks', '/v1/access/decisions', '/v1/review/card'])

/** The PERSON_READS that go with a signed-in person even while access.fromGitHub is off (see PERSON_READS). */
export const PERSON_READS_OFF: ReadonlySet<string> = new Set(['/v1/review/card'])

/** What the console says when it refuses one of these with no person while access.fromGitHub is on (else signInAnswer's own words). */
const SIGN_IN_TO_READ: Readonly<Record<string, string>> = {
  ...Object.fromEntries(['people', 'checks', 'decisions'].map(a => [`/v1/access/${a}`, 'sign in on this computer to see who has access'])),
  '/v1/review/card': 'sign in on this computer to see this review',
}

/** The one read that goes with no person while access.fromGitHub is on: it says so, and what sign-in needs. */
const CONFIG_PATH = '/v1/config'

/** Reads forwarded with the console key, when there is one, for a local request only; remote requests always use the read key. */
export const CONSOLE_KEY_READS: ReadonlySet<string> = new Set(['/v1/needs-you', '/v1/history', '/v1/status'])

/** One item's design diagram, forwarded with GET only. The key is the tracker's (GH-92); nothing else matches. */
export const EXPLAIN_PATH = /^\/v1\/items\/[A-Z][A-Z0-9]*-[0-9]+\/explain\.json$/

const MAX_BODY = 64 * 1024
/** How long the factory may take per action before the proxy answers 502. Digest is slow on a busy factory. */
export const DEFAULT_UPSTREAM_TIMEOUT_MS = 10_000
export const UPSTREAM_TIMEOUT_MS: Readonly<Record<string, number>> = { '/v1/digest': 30_000, '/v1/needs-you': 30_000 }
export const upstreamTimeoutMs = (path: string): number => UPSTREAM_TIMEOUT_MS[path] ?? DEFAULT_UPSTREAM_TIMEOUT_MS

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
}

/** Reads the token file; returns null when it is missing or empty. Never logs the value. */
export async function readToken(path: string): Promise<string | null> {
  try {
    const t = (await readFile(path, 'utf8')).trim()
    return t || null
  } catch {
    return null
  }
}

export interface ProxyOptions {
  /** Built app to serve (dist/). */
  distDir: string
  /** Read key: bearer token for every forwarded read, or null when none could be read. */
  token: string | null
  /**
   * Checks the read key names no person before any read goes with it (read-key.ts); main.ts always passes it.
   * While it says no, nothing is forwarded with the read key and the browser gets its status and error.
   */
  readKeyCheck?: ReadKeyCheck
  /** Console key: the server's own whoami, decision and run control calls, and local needs-you, history and status reads. */
  consoleToken?: string | null
  /** Where the console key was looked for; named (never its value) when it is missing. */
  consoleTokenFile?: string | null
  /** Factory API base URL; defaults to http://127.0.0.1:7461. */
  upstream?: string
  /** Factory API port, shown in the status strip via GET /_console.json; defaults to 7461. */
  apiPort?: number
  /** Log sink; receives method, path and status only. */
  log?: (line: string) => void
  /** HTTP client for the factory API; defaults to the global fetch (tests pass a stub). */
  fetch?: typeof fetch
  /** Remote access through Cloudflare Access (from .factory/console/remote.yaml); null or absent keeps it off. */
  remote?: RemoteAccess | null
  /**
   * The sign-in App's client secret (signin-web.ts), or null/absent: the device sign-in only, as before. Never logged.
   */
  signInSecret?: string | null
  /**
   * The review App's client secret and client ID (review-web.ts), or null/absent: no reviews from the console. Never logged.
   */
  reviewApp?: ReviewAppSecret | null
  /**
   * The console's own port, for the POST guard's allowed hosts and origins (next to 5174). Defaults
   * to the TCP port the server is bound to; tests on a Unix socket pass it.
   */
  port?: number
  /**
   * The web sign-in's state for GET /_console.json: `on` with the sign-in App's client secret, `problem` when its file
   * is there but unsafe or malformed (main.ts), else `off`. Defaults from signInSecret.
   */
  signInWeb?: SignInWeb
  /** The review App's client secret file, for GET /_console.json: `ok`, `missing` or `problem` (main.ts). Default `missing`. */
  reviewSecret?: ReviewSecret
}

export type SignInWeb = 'on' | 'off' | 'problem'
export type ReviewSecret = 'ok' | 'missing' | 'problem'

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

/** Who may use this request: a loopback request (no email), a verified remote person, or nobody. */
export type Access = { ok: true; email: string | null } | { ok: false }

const hostName = (host: string): string =>
  (host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.split(':')[0]).toLowerCase()

/**
 * Headers Cloudflare adds to a request that came through its edge, all named `cf-...` (cf-ray,
 * cf-connecting-ip, cf-access-jwt-assertion, cf-ipcountry, cf-visitor, ...). A request carrying any
 * header with that prefix is treated as remote whatever its Host says, so a tunnel that rewrites Host
 * to localhost gets no free pass.
 */
export const CLOUDFLARE_PREFIX = 'cf-'

export const viaCloudflare = (req: IncomingMessage): boolean =>
  Object.keys(req.headers).some(h => h.toLowerCase().startsWith(CLOUDFLARE_PREFIX)) || req.headers[JWT_HEADER] !== undefined

/**
 * Guard against DNS rebinding. Loopback host names pass at once, as before, unless the request
 * carries a Cloudflare header: then, like a request for the configured remote hostname, it passes
 * only with a valid Cloudflare Access token naming an approved email (a promise, as the token is
 * checked against the team's signing keys), and is refused when remote access is off. Every other
 * host is refused.
 */
export function hostOk(req: IncomingMessage, remote: RemoteAccess | null | undefined): Access | Promise<Access> {
  const host = req.headers.host
  if (!host) return { ok: false }
  const name = hostName(host)
  const loopback = LOOPBACK_HOSTS.has(name)
  if (loopback && !viaCloudflare(req) && !viaProxy(req, remote)) return { ok: true, email: null }
  if (!remote || !(loopback || remote.isRemoteHost(name))) return { ok: false }
  const raw = req.headers[JWT_HEADER]
  return remote.verify(typeof raw === 'string' ? raw : undefined).then((email): Access => (email ? { ok: true, email } : { ok: false }))
}

function send(res: ServerResponse, status: number, body: string, type = 'application/json') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
  res.end(body)
}

/** On every answer at the remote address with decisions on; the page and the callback page say more. */
const NO_FRAMES = "frame-ancestors 'none'"

const notFound = (res: ServerResponse) => send(res, 404, JSON.stringify({ error: 'not found' }))

async function readBody(req: IncomingMessage): Promise<Buffer<ArrayBuffer> | null> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of req as AsyncIterable<Buffer>) {
    size += c.length
    if (size > MAX_BODY) return null
    chunks.push(c)
  }
  return Buffer.concat(chunks)
}

/** True when a /v1/config body asks for `refresh` (any value but false). The body already parsed in the POST guard. */
export function asksRefresh(body: Buffer | null): boolean {
  if (!body?.length) return false
  try {
    const b: unknown = JSON.parse(body.toString('utf8'))
    return !!b && typeof b === 'object' && 'refresh' in b && (b as { refresh: unknown }).refresh !== false
  } catch {
    return false
  }
}

/** True when a /v1/status body names an item (`key`): the factory then issues a decision nonce. */
function asksItem(body: Buffer | null): boolean {
  if (!body?.length) return false
  const b: unknown = JSON.parse(body.toString('utf8'))
  return !!b && typeof b === 'object' && 'key' in b
}

/**
 * Item reads a minute for each of `emails` Access emails with no owner's session, while remote decisions are on: 400 for
 * all of them together, so under 1024 (the nonces the factory keeps) in any two minutes, with room for the owner's own.
 * The page reads an open item every 15 seconds: 4 a minute, and up to 40 for the run page of a very long log.
 */
export const awayItemReads = (emails: number): number => Math.max(1, Math.floor(400 / Math.max(1, emails)))

/** Removes every occurrence of the token (or of each token in a list) from a text, as a last guard against an upstream echo. */
export function redact(text: string, token: string | null | readonly (string | null)[]): string {
  return redactSecrets(text, Array.isArray(token) ? token : [token as string | null])
}

/** Logged, never sent, when the browser closed its request before the factory answered (nginx's "client closed request"). */
export const CLIENT_CLOSED = 499

/**
 * Forwards one allowed action with `token`. A POST's body was already read and checked by the POST guard.
 * A 401 to `token` is asked once more with `fallback` when there is one (a console key the factory no longer takes).
 * When the browser goes away first, the factory read is aborted too and the request is logged as 499, not 502.
 */
async function forward(
  res: ServerResponse, path: string, opts: ProxyOptions, token: string | null, secrets: readonly string[],
  method: 'POST' | 'GET' = 'POST', body: Buffer<ArrayBuffer> | null = null, fallback: string | null = null, shape: (text: string) => string = t => t,
  person: string | null = null,
): Promise<number> {
  if (!token) {
    send(res, 503, JSON.stringify({ error: 'no factory API token on this machine' }))
    return 503
  }
  // The browser's request closing before the answer is sent aborts the factory read as well.
  const gone = new AbortController()
  const onClose = () => { if (!res.writableEnded) gone.abort() }
  if (res.destroyed) return CLIENT_CLOSED
  res.once('close', onClose)
  const signal = AbortSignal.any([AbortSignal.timeout(upstreamTimeoutMs(path)), gone.signal])
  let upstream: Response
  let raw: string
  try {
    try {
      // Only content-type and our own Authorization go upstream; no browser header is passed on.
      // A GET carries no body and no content-type.
      upstream = await (opts.fetch ?? fetch)(`${opts.upstream ?? FACTORY_API}${path}`, method === 'POST'
        ? {
          method: 'POST',
          headers: {
            'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${token}`,
            ...(person ? { [USER_TOKEN_HEADER]: person } : {}),
          },
          body: body?.length ? body : '{}',
          signal,
          redirect: 'error',
        }
        : {
          method: 'GET',
          headers: {
            accept: 'application/json', authorization: `Bearer ${token}`,
            ...(person ? { [USER_TOKEN_HEADER]: person } : {}),
          },
          signal,
          redirect: 'error',
        })
    } catch {
      if (gone.signal.aborted) return CLIENT_CLOSED
      send(res, 502, JSON.stringify({ error: 'factory unreachable' }))
      return 502
    }
    if (upstream.status === 401 && fallback && fallback !== token) {
      await upstream.body?.cancel()
      if (gone.signal.aborted) return CLIENT_CLOSED
      // The fallback never carries the person: the read key alone names no one.
      return forward(res, path, opts, fallback, secrets, method, body, null, shape)
    }
    try {
      raw = await upstream.text()
    } catch (e) {
      if (gone.signal.aborted) return CLIENT_CLOSED
      throw e
    }
  } finally {
    res.off('close', onClose)
  }
  // The decision nonce stays on the server: the console's own decide route reads it with the console key.
  const text = redact(shape(path === '/v1/status' ? stripNonce(raw) : raw), [token, person, ...secrets])
  // Only the status and a fixed content type come back; no upstream header is passed on.
  send(res, upstream.status, text)
  return upstream.status
}

/** The page's own inline scripts (index.html's theme script) as CSP hashes. */
const scriptHashes = (html: string): string =>
  [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => ` 'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`).join('')

/** `strict`: the remote address with decisions on, where the page may run its own scripts only, talk to this server only and be framed by nobody. */
async function serveStatic(res: ServerResponse, pathname: string, distDir: string, strict = false): Promise<number> {
  const root = resolve(distDir)
  let rel: string
  try {
    rel = decodeURIComponent(pathname === '/' ? '/index.html' : pathname)
  } catch {
    notFound(res)
    return 404
  }
  if (rel.includes('\0')) { notFound(res); return 404 }
  const file = resolve(root, normalize(`.${rel}`))
  if (file !== root && !file.startsWith(root + sep)) { notFound(res); return 404 }
  try {
    const data = await readFile(file)
    res.writeHead(200, {
      ...(strict && extname(file) === '.html' ? { 'content-security-policy': `default-src 'none'; script-src 'self'${scriptHashes(data.toString('utf8'))}; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; object-src 'none'; base-uri 'none'; form-action 'none'; ${NO_FRAMES}` } : {}),
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'x-content-type-options': 'nosniff',
      'cache-control': rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    })
    res.end(data)
    return 200
  } catch {
    notFound(res)
    return 404
  }
}

export function createProxyServer(opts: ProxyOptions): Server {
  const log = opts.log ?? (() => {})
  // The port the console is bound to, for the POST guard's own hosts and origins. main.ts picks it
  // only at listen time (the first free port from 5174 to 5199), so it is read per request.
  const boundPort = (): number | null => {
    if (opts.port !== undefined) return opts.port
    const a = server.address()
    return a !== null && typeof a === 'object' ? a.port : null
  }
  const itemReads = createBudget()
  // Sign-in sessions and pending device flows live in this server's memory only: a restart forgets them.
  const decide: Decide = createDecide({
    token: opts.token, readKeyCheck: opts.readKeyCheck, consoleToken: opts.consoleToken ?? null, consoleTokenFile: opts.consoleTokenFile ?? null,
    upstream: opts.upstream ?? FACTORY_API, fetch: opts.fetch ?? fetch,
    cookie: (req, name, value, maxAgeS) => sessionCookieFor(req, opts.remote, name, value, maxAgeS),
    signInSecret: opts.signInSecret ?? null, port: () => boundPort(), reviewApp: opts.reviewApp ?? null, log,
    remoteDecisions: !!opts.remote?.config.decider,
  })
  // An item's visuals (mocks), local only, with the console key and the person's token: see visuals.ts.
  const visuals = createVisuals({
    consoleToken: opts.consoleToken ?? null, upstream: opts.upstream ?? FACTORY_API, fetch: opts.fetch ?? fetch,
    reader: req => decide.readerOf(req, 'local', { always: true }), secrets: () => decide.secrets(),
  })
  const server = createServer((req, res) => {
    const method = req.method ?? 'GET'
    let pathname = '/'
    try {
      pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
    } catch { /* keep "/" */ }
    const done = (status: number) => log(`${method} ${pathname} ${status}`)

    const forbidden = () => { send(res, 403, JSON.stringify({ error: 'forbidden' })); done(403) }

    const strict = !!opts.remote?.config.decider && isRemoteRequest(req, opts.remote)
    if (strict) res.setHeader('content-security-policy', NO_FRAMES)

    const handle = async (access: { email: string | null }): Promise<number> => {
      // Local only: a loopback Host with no Cloudflare header (hostOk gave no email) and not the remote hostname.
      const local = access.email === null && !isRemoteRequest(req, opts.remote)
      // Not local: view only, unless remote.yaml lets the owner decide there and this request may (awayOf).
      const place: Place = local ? 'local' : awayOf(req, opts.remote, access.email) ?? 'remote'
      // Noted before anything is waited for: a read that arrived signed in never goes on with no person.
      if (pathname.startsWith('/v1/') || pathname.startsWith('/_console/')) decide.arrived(req, place)
      // Every POST, whatever its route, passes the POST guard before any handler runs: its Host and
      // Origin (or Referer) are the console's own, and its body is application/json that parses.
      let body: Buffer<ArrayBuffer> | null = null
      if (method === 'POST') {
        const check = checkPostHeaders(req, opts.remote, boundPort())
        if (!check.ok) {
          send(res, check.status, JSON.stringify({ error: check.error }))
          return check.status
        }
        body = await readBody(req)
        if (body === null) {
          send(res, 413, JSON.stringify({ error: 'request too large' }))
          return 413
        }
        if (!jsonBodyOk(body)) {
          send(res, 400, JSON.stringify({ error: 'body is not valid JSON' }))
          return 400
        }
      }
      if (pathname === '/v1' || pathname.startsWith('/v1/')) {
        // A read never asks the factory to apply its config: that is Sync, local only (/_console/sync).
        if (pathname === '/v1/config' && method === 'POST' && asksRefresh(body)) {
          send(res, 403, JSON.stringify({ error: 'refresh only through /_console/sync, on this computer' }))
          return 403
        }
        const forwarded = (method === 'POST' && ALLOWED_ACTIONS.has(pathname)) || (method === 'GET' && EXPLAIN_PATH.test(pathname))
        if (forwarded && opts.token && opts.readKeyCheck) {
          const key = await opts.readKeyCheck()
          if (!key.ok) {
            send(res, key.status, JSON.stringify({ error: key.error }))
            return key.status
          }
        }
        /**
         * Who this read goes as, or the status once it was answered here: 401 when its sign-in ended meanwhile, 422 when
         * access.fromGitHub is on and it names nobody. Only /v1/config goes with no person then: the
         * page needs it before anyone signs in.
         */
        const readerFor = async (patient = false): Promise<{ person: string | null; on: boolean | null } | number> => {
          const open = pathname === CONFIG_PATH
          if (open && !decide.signedIn(req, place)) return { person: null, on: null }
          const who = await decide.readerOf(req, place, { always: local && PERSON_READS_OFF.has(pathname), patient })
          if (!who.ended && (who.person || !who.on || open)) return who
          const status = who.ended ? 401 : 422
          send(res, status, JSON.stringify(who.ended ? ENDED_ANSWER : signInAnswer(typeof place === 'object' ? AWAY_SIGN_IN : SIGN_IN_TO_READ[pathname])))
          return status
        }
        // Each item read makes the factory keep a decision nonce, 1024 at most: with decisions on at the remote address, what
        // its viewers read stays under that, so none can push out the nonce of a decision being sent. The signed-in owner's
        // own reads are not counted.
        if (method === 'POST' && pathname === '/v1/status' && access.email && opts.remote?.config.decider && asksItem(body) && !decide.signedIn(req, place)
          && !itemReads(access.email, awayItemReads(opts.remote.config.approvedEmails.length))) {
          send(res, 429, JSON.stringify({ error: 'too many item reads; try again in a minute' }))
          return 429
        }
        if (method === 'POST' && ALLOWED_ACTIONS.has(pathname)) {
          const personRead = PERSON_READS.has(pathname)
          // No read key: the switch cannot be read, so say that as every other read does, not as a config failure.
          if (personRead && !opts.token) return forward(res, pathname, opts, null, decide.secrets())
          const who = await readerFor(personRead)
          if (typeof who === 'number') return who
          const { person, on } = who
          // The switch unknown: a person read fails closed, nothing is forwarded.
          if (personRead && on === null) {
            send(res, 503, JSON.stringify({ error: { code: 'unavailable', message: 'the factory config could not be read', rule: 'access-switch' } }))
            return 503
          }
          // With the switch on there is no fallback: a 401 (an ended sign-in, GitHub down, or a refused key) comes back
          // as it is, never as a read with no person. Off, only the review card names anyone (PERSON_READS_OFF).
          if (person) return forward(res, pathname, opts, opts.consoleToken ?? null, decide.secrets(), 'POST', body, on ? null : opts.token, undefined, person)
          // Remote viewers get the CLI door's needs-you shape: no brief title on agent-raised rows.
          if (!local && pathname === '/v1/needs-you') {
            return forward(res, pathname, opts, opts.token, decide.secrets(), 'POST', body, null, stripRaisedTitles)
          }
          const withConsoleKey = local && CONSOLE_KEY_READS.has(pathname) && !!opts.consoleToken
          // A console key the factory refuses must not take the local reads down: they fall back to the read key.
          return withConsoleKey
            ? forward(res, pathname, opts, opts.consoleToken ?? null, decide.secrets(), 'POST', body, opts.token)
            : forward(res, pathname, opts, opts.token, decide.secrets(), 'POST', body)
        }
        const visual = visuals.handle(req, res, pathname, method, local)
        if (visual) return visual
        if (method === 'GET' && EXPLAIN_PATH.test(pathname)) {
          const who = await readerFor()
          if (typeof who === 'number') return who
          return who.person
            ? forward(res, pathname, opts, opts.consoleToken ?? null, decide.secrets(), 'GET', null, null, undefined, who.person)
            : forward(res, pathname, opts, opts.token, decide.secrets(), 'GET')
        }
        notFound(res)
        return 404
      }
      if (pathname.startsWith('/_console/')) {
        const answered = decide.handle(req, res, pathname, method, place, body)
        if (answered) return answered
      }
      if (pathname === CONSOLE_INFO_PATH && (method === 'GET' || method === 'HEAD')) {
        const apiPort = opts.apiPort ?? Number(new URL(opts.upstream ?? FACTORY_API).port)
        // A remote request also learns the verified email it was let in with, for the rail footer. The two App secrets
        // are said as codes only (Security & access): only this server sees those files. `remoteDecisions: "on"`, at the
        // remote address only: remote.yaml lets the owner sign in and decide there. Without the setting it is not there.
        const signIn = { web: opts.signInWeb ?? (opts.signInSecret ? 'on' : 'off') }
        const review = { secret: opts.reviewSecret ?? 'missing' }
        send(res, 200, JSON.stringify(access.email ? { apiPort, email: access.email, signIn, review, ...(typeof place === 'object' ? { remoteDecisions: 'on' } : {}) } : { apiPort, signIn, review }))
        return 200
      }
      if (method === 'GET' || method === 'HEAD') return serveStatic(res, pathname, opts.distDir, strict)
      notFound(res)
      return 404
    }
    const run = (access: { email: string | null }) => handle(access).then(done, () => {
      if (!res.headersSent) send(res, 500, JSON.stringify({ error: 'internal error' }))
      else res.end()
      done(500)
    })

    if (repeatsHeader(req, opts.remote)) { forbidden(); return }
    // Guard against DNS rebinding: only loopback host names, or the remote hostname with a valid Access token.
    const access = hostOk(req, opts.remote)
    if (access instanceof Promise) {
      access.then(a => (a.ok ? run(a) : forbidden()), forbidden)
      return
    }
    if (!access.ok) { forbidden(); return }
    void run(access)
  })
  return server
}
