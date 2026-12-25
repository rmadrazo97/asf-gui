// The world the remote-decisions attack tests run in (remote-attack.test.ts): the real console server on a random
// loopback port, with a fake GitHub that checks what GitHub checks (the client secret, PKCE, the redirect, one use per
// code), a fake factory that records every call, and Access tokens signed here behind a fake JWKS. The tests see only
// HTTP answers, log lines and what reached GitHub and the factory. Nothing here knows how the server does its work.
import { createHash, createHmac, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto'
import { Agent, request, type IncomingHttpHeaders, type OutgoingHttpHeaders, type Server } from 'node:http'
import { connect } from 'node:net'
import { LIVE_CONFIG } from '../src/fixtures/v1-live.ts'
import { createProxyServer } from './proxy.ts'
import { createRemoteAccess, parseRemoteConfig } from './remote.ts'


export const HOSTNAME = 'console.example.test'
export const TEAM = 'team.cloudflareaccess.com'
export const AUD = 'aud-tag-0123456789abcdef'
export const ALICE = 'alice@example.test'
export const BOB = 'bob@example.test'
/** The block of remote.yaml that turns decisions from the remote hostname on, for ALICE. The only names here that are the server's own. */
export const SETTING_ON = `decisions:\n  signIn: github\n  ownerEmail: ${ALICE}`
export const CLIENT_ID = 'Iv1.remoteattack'
export const REVIEW_CLIENT_ID = 'Iv1.remotereview'
export const START = Date.parse('2026-12-20T12:00:00Z')
export const KEY = 'GH-7'
export const HEAD = 'a'.repeat(40)
/** Reserved for no service: the fake factory answers it in this process. */
export const UPSTREAM = 'http://factory.invalid:9'
const REMOTE_CALLBACK = `https://${HOSTNAME}/_console/signin/callback`

// Made-up values, joined at run time so no file holds a whole secret-looking value.
const made = (...p: string[]) => [...p, 'made', 'up'].join('-')
export const SIGNIN_SECRET = made('signin', 'client', 'secret')
export const REVIEW_SECRET = made('review', 'client', 'secret')
export const READ_KEY = made('read', 'key', '11aa')
export const CONSOLE_KEY = made('console', 'key', '22bb')

/** A valid remote.yaml for both people, with `setting` added at its end as it is; null: no setting. */
export function remoteYaml(setting: string | null): string {
  return [
    `hostname: ${HOSTNAME}`, 'access:', `  teamDomain: ${TEAM}`, `  aud: ${AUD}`, 'approvedEmails:', `  - ${ALICE}`, `  - ${BOB}`,
    ...(setting === null ? [] : [setting]), '',
  ].join('\n')
}

/** Whether this server knows the setting at all: its parsed config changes with it. */
export function settingKnown(): boolean {
  try {
    return JSON.stringify(parseRemoteConfig(remoteYaml(SETTING_ON))) !== JSON.stringify(parseRemoteConfig(remoteYaml(null)))
  } catch {
    return false
  }
}

// ---- Access tokens

const good = generateKeyPairSync('rsa', { modulusLength: 2048 })
const other = generateKeyPairSync('rsa', { modulusLength: 2048 })
const KID = 'kid-1'
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
const nowS = () => Math.floor(Date.now() / 1000)

interface JwtHow { key?: KeyObject; kid?: string | null; alg?: string; sig?: (head: string) => string }
export function jwt(over: Record<string, unknown> = {}, how: JwtHow = {}): string {
  const claims = { aud: [AUD], email: ALICE, iat: nowS() - 60, nbf: nowS() - 60, exp: nowS() + 600, iss: `https://${TEAM}`, sub: 'u1', type: 'app', ...over }
  const head = `${b64({ alg: how.alg ?? 'RS256', ...(how.kid === null ? {} : { kid: how.kid ?? KID }), typ: 'JWT' })}.${b64(claims)}`
  return `${head}.${how.sig ? how.sig(head) : sign('RSA-SHA256', Buffer.from(head), how.key ?? good.privateKey).toString('base64url')}`
}
const publicPem = good.publicKey.export({ type: 'spki', format: 'pem' }) as string

/** Every Access token that must open nothing, each wrong in one way. */
export const BAD_JWTS: [string, () => string | undefined][] = [
  ['missing', () => undefined],
  ['empty', () => ''],
  ['not a token', () => 'x.y.z'],
  ['expired', () => jwt({ exp: nowS() - 61 })],
  ['without an expiry', () => jwt({ exp: undefined })],
  ['not yet valid', () => jwt({ nbf: nowS() + 120, iat: nowS() + 120 })],
  ['for a wrong audience', () => jwt({ aud: ['another-app'] })],
  ['without an audience', () => jwt({ aud: undefined })],
  ['from a wrong issuer', () => jwt({ iss: 'https://other.cloudflareaccess.com' })],
  ['signed with a wrong key', () => jwt({}, { key: other.privateKey })],
  ['with alg none and no signature', () => jwt({}, { alg: 'none', sig: () => '' })],
  ['with alg none and a signature', () => jwt({}, { alg: 'none' })],
  ['HS256 signed with the public key (PEM)', () => jwt({}, { alg: 'HS256', sig: h => createHmac('sha256', publicPem).update(h).digest('base64url') })],
  ['RS256 in name, HMAC of the public key', () => jwt({}, { sig: h => createHmac('sha256', publicPem).update(h).digest('base64url') })],
  ['with an unknown kid', () => jwt({}, { kid: 'kid-unknown' })],
  ['with no kid', () => jwt({}, { kid: null })],
  ['for an email not on the list', () => jwt({ email: 'mallory@example.test' })],
  ['without an email (a service token)', () => jwt({ email: undefined, common_name: 'svc' })],
  ['with its claims swapped after signing', () => {
    const [h, , s] = jwt({ email: 'mallory@example.test' }).split('.')
    return `${h}.${jwt().split('.')[1]}.${s}`
  }],
]

// ---- The fake GitHub and factory

export type Person = 'owner' | 'stranger'
export interface Call { to: 'factory' | 'github'; method: string; path: string; headers: Record<string, string>; body: string }
interface Issued { person: Person; challenge: string; redirect: string; clientId: string; used: boolean }

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

export class World {
  calls: Call[] = []
  /** Values no answer, header or log line may hold. */
  secrets = new Set<string>([SIGNIN_SECRET, REVIEW_SECRET, READ_KEY, CONSOLE_KEY])
  /** Who each GitHub token belongs to. A token stays good at the factory for ever: ending a session is the console's to do. */
  tokens = new Map<string, Person>()
  revoked: string[] = []
  problems: string[] = []
  /** Whether the factory names the owner's token its owner. */
  ownerIsOwner = true
  /** What /v1/whoami answers instead of its normal answer. */
  whoami: (() => Response | Promise<Response>) | null = null
  config: (() => Response) | null = null
  /** The factory's access.fromGitHub. */
  fromGitHub = false
  /** The answer to a decision or act, in place of {ok: true}. */
  acted: ((call: Call) => Response) | null = null
  /** The next token answers' lives, in seconds; refresh null: no refresh token. */
  life: { access: number; refresh: number | null } = { access: 28_800, refresh: 15_897_600 }
  /** While set, GitHub's token endpoint waits for it. */
  hold: Promise<void> | null = null
  /** GitHub's token endpoint refuses every code. */
  refuseCodes = false
  private codes = new Map<string, Issued>()
  private n = 0

  private secret(kind: string): string {
    const s = `${kind}_${this.n++}_${randomBytes(18).toString('hex')}`
    this.secrets.add(s)
    return s
  }

  /** The person approves at GitHub: the authorize URL gives a code bound to its challenge and redirect. */
  authorize(authorizeUrl: string, person: Person): { code: string; state: string; redirect: string } {
    const u = new URL(authorizeUrl)
    if (`${u.origin}${u.pathname}` !== 'https://github.com/login/oauth/authorize') throw new Error(`not GitHub's authorize page: ${u.origin}${u.pathname}`)
    const q = u.searchParams
    if (q.get('code_challenge_method') !== 'S256') throw new Error('no PKCE')
    const redirect = q.get('redirect_uri') ?? ''
    const code = this.secret('code')
    this.codes.set(code, { person, challenge: q.get('code_challenge') ?? '', redirect, clientId: q.get('client_id') ?? '', used: false })
    return { code, state: q.get('state') ?? '', redirect }
  }

  private issue(person: Person): Response {
    const access = this.secret('ghu')
    this.tokens.set(access, person)
    if (this.life.refresh === null) return reply({ access_token: access, expires_in: this.life.access, token_type: 'bearer', scope: '' })
    const refresh = this.secret('ghr')
    this.tokens.set(refresh, person)
    return reply({ access_token: access, expires_in: this.life.access, refresh_token: refresh, refresh_token_expires_in: this.life.refresh, token_type: 'bearer', scope: '' })
  }

  private async github(url: URL, call: Call): Promise<Response> {
    const form = new URLSearchParams(call.body)
    if (url.pathname === '/login/device/code') {
      const device = this.secret('device')
      return reply({ device_code: device, user_code: 'ABCD-EFGH', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 })
    }
    if (url.pathname === '/login/oauth/access_token') {
      if (this.hold) await this.hold
      if (form.get('device_code')) return this.issue('owner')
      const secretOk = form.get('client_secret') === SIGNIN_SECRET
      if (form.get('grant_type') === 'refresh_token') {
        const person = this.tokens.get(form.get('refresh_token') ?? '')
        return person && secretOk ? this.issue(person) : reply({ error: 'bad_refresh_token' })
      }
      const verifier = form.get('code_verifier') ?? ''
      if (verifier) this.secrets.add(verifier)
      const c = this.codes.get(form.get('code') ?? '')
      const challenge = createHash('sha256').update(verifier).digest('base64url')
      if (this.refuseCodes || !secretOk || !c || c.used || c.challenge !== challenge || c.redirect !== form.get('redirect_uri') || c.clientId !== form.get('client_id')) {
        return reply({ error: 'bad_verification_code' })
      }
      c.used = true
      return this.issue(c.person)
    }
    if (call.method === 'DELETE' && url.pathname.startsWith('/applications/')) {
      this.revoked.push((JSON.parse(call.body) as { access_token: string }).access_token)
      return new Response(null, { status: 204 })
    }
    throw new Error(`GitHub was asked for ${call.method} ${url.pathname}`)
  }

  private factory(url: URL, call: Call): Response | Promise<Response> {
    const person = this.tokens.get(call.headers['x-asf-user-token'] ?? '')
    switch (url.pathname) {
      case '/v1/config':
        return this.config ? this.config() : reply({ ...LIVE_CONFIG, consoleSignIn: { clientId: CLIENT_ID, kind: 'github-app' }, decisionDoors: { doors: ['cli', 'console'], origin: 'policy' }, ...(this.fromGitHub ? { access: { fromGitHub: true } } : {}) })
      case '/v1/whoami':
        if (this.whoami) return this.whoami()
        if (!person) return reply({ login: null, level: null, owner: false, canDecide: false, canAct: false, decisionDoors: ['cli', 'console'] })
        return person === 'owner' && this.ownerIsOwner
          ? reply({ login: 'someone', level: 'ship', owner: true, canDecide: true, canAct: true, decisionDoors: ['cli', 'console'] })
          : reply({ login: 'other', level: 'build', owner: false, canDecide: false, canAct: true, decisionDoors: ['cli', 'console'] })
      case '/v1/status': {
        const nonce = randomBytes(32).toString('base64url')
        this.secrets.add(nonce)
        return reply({ kind: 'item', key: KEY, decisionNonce: nonce })
      }
      case '/v1/review/card':
        return reply({ key: KEY, headSha: HEAD, reviewApp: { clientId: REVIEW_CLIENT_ID }, can: { approve: null, requestChanges: null } })
      case `/v1/items/${KEY}/visuals`:
        return reply({ key: KEY, visuals: [] })
      default:
        return this.acted ? this.acted(call) : reply({ ok: true })
    }
  }

  fetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    if (url.href === `https://${TEAM}/cdn-cgi/access/certs`) {
      return reply({ keys: [{ ...good.publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' }] })
    }
    const headers = Object.fromEntries(new Headers(init?.headers).entries())
    const to = url.origin === UPSTREAM ? 'factory' : url.origin === 'https://github.com' || url.origin === 'https://api.github.com' ? 'github' : null
    if (!to) {
      this.problems.push(`a call left for ${url.origin}`)
      throw new Error('no such host here')
    }
    const call: Call = { to, method: init?.method ?? 'GET', path: url.pathname, headers, body: String(init?.body ?? '') }
    this.calls.push(call)
    return to === 'github' ? this.github(url, call) : this.factory(url, call)
  }

  /** Factory calls since `mark` beyond the reads the console makes for itself (its config and who the person is). */
  forwarded(mark = 0): string[] {
    return this.calls.slice(mark).filter(c => c.to === 'factory' && c.path !== '/v1/whoami' && !(c.path === '/v1/config' && !c.body.includes('refresh'))).map(c => c.path)
  }
}

// ---- The console and its browsers

export interface Reply { status: number; headers: IncomingHttpHeaders; body: string }
export interface Sent extends Reply { method: string; path: string; remote: boolean }

export interface Console {
  world: World
  port: number
  server: Server
  logs: string[]
  /** Every answer this console gave, for the checks on all of them. */
  sent: Sent[]
  stop(): Promise<void>
}

export async function startConsole(o: {
  setting: string | null; world?: World; distDir: string; signInSecret?: string | null; remote?: boolean; consoleToken?: string | null
}): Promise<Console> {
  const world = o.world ?? new World()
  const logs: string[] = []
  const remote = o.remote === false ? null : createRemoteAccess(parseRemoteConfig(remoteYaml(o.setting)), { fetch: world.fetch })
  const signInSecret = o.signInSecret === undefined ? SIGNIN_SECRET : o.signInSecret
  const server = createProxyServer({
    distDir: o.distDir, token: READ_KEY, consoleToken: o.consoleToken === undefined ? CONSOLE_KEY : o.consoleToken, consoleTokenFile: '/home/someone/.config/asf/api-token-console',
    upstream: UPSTREAM, apiPort: 9, fetch: world.fetch, log: l => logs.push(l), remote,
    signInSecret, reviewApp: { secret: REVIEW_SECRET, clientId: REVIEW_CLIENT_ID }, reviewSecret: 'ok',
  })
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', () => ok()))
  const port = (server.address() as { port: number }).port
  return {
    world, port, server, logs, sent: [],
    stop: () => new Promise<void>(ok => { server.close(() => ok()); server.closeAllConnections() }),
  }
}

export type Headers = Record<string, string | string[] | undefined>
export interface How { headers?: Headers; body?: unknown; raw?: string }
const agent = new Agent({ keepAlive: true, maxSockets: 32 })

export function http(c: Console, method: string, path: string, headers: Headers, body: string | undefined, remote: boolean): Promise<Reply> {
  return new Promise((ok, fail) => {
    const clean = Object.fromEntries(Object.entries(headers).filter(([, v]) => v !== undefined)) as OutgoingHttpHeaders
    if (body !== undefined) clean['content-length'] = Buffer.byteLength(body)
    const req = request({ host: '127.0.0.1', port: c.port, method, path, headers: clean, agent }, res => {
      const chunks: Buffer[] = []
      res.on('data', d => chunks.push(d as Buffer))
      res.on('end', () => {
        const r = { status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }
        c.sent.push({ ...r, method, path, remote })
        ok(r)
      })
    })
    req.on('error', fail)
    req.end(body)
  })
}

/** Sends exact header lines on a bare socket, for what node:http would not send (a header twice). */
export function rawHttp(c: Console, method: string, path: string, lines: string[], body: string): Promise<Reply> {
  return new Promise((ok, fail) => {
    const s = connect(c.port, '127.0.0.1')
    let text = ''
    s.on('data', d => { text += d.toString('utf8') })
    s.on('error', fail)
    s.on('close', () => {
      const [head, ...rest] = text.split('\r\n\r\n')
      const r = { status: Number(/^HTTP\/1\.1 (\d+)/.exec(head)?.[1] ?? 0), headers: {}, body: rest.join('\r\n\r\n') }
      ok(r)
    })
    s.write([`${method} ${path} HTTP/1.1`, ...lines, `Content-Length: ${Buffer.byteLength(body)}`, 'Connection: close', '', body].join('\r\n'))
  })
}

/** What a browser and Cloudflare put on a request to the remote address. */
export const remoteHeaders = (email = ALICE): Headers => ({
  host: HOSTNAME, 'cf-access-jwt-assertion': jwt({ email }), 'cf-access-authenticated-user-email': email, 'cf-ray': '8a0-AMS', 'cf-connecting-ip': '203.0.113.9',
  'cf-visitor': '{"scheme":"https"}', 'x-forwarded-for': '203.0.113.9', 'x-forwarded-proto': 'https',
})

/** One browser at one address: its cookies, and the headers every request of it carries. */
export class Browser {
  jar = new Map<string, string>()
  c: Console
  where: 'remote' | 'local'
  email: string
  constructor(c: Console, where: 'remote' | 'local', email = ALICE) {
    this.c = c
    this.where = where
    this.email = email
  }

  get origin(): string { return this.where === 'remote' ? `https://${HOSTNAME}` : `http://127.0.0.1:${this.c.port}` }
  get cookie(): string | undefined { return this.jar.size ? [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ') : undefined }

  async send(method: string, path: string, how: How = {}): Promise<Reply> {
    const base: Headers = this.where === 'remote' ? remoteHeaders(this.email) : { host: `127.0.0.1:${this.c.port}` }
    const body = how.raw ?? (method === 'POST' ? JSON.stringify(how.body ?? {}) : undefined)
    const headers = {
      ...base, 'sec-fetch-site': 'same-origin', cookie: this.cookie,
      ...(method === 'POST' ? { origin: this.origin, 'content-type': 'application/json' } : {}), ...how.headers,
    }
    const r = await http(this.c, method, path, headers, body, this.where === 'remote')
    for (const line of r.headers['set-cookie'] ?? []) {
      const [pair, ...attrs] = line.split(';').map(p => p.trim())
      const at = pair.indexOf('=')
      if (attrs.some(a => /^max-age=0$/i.test(a))) this.jar.delete(pair.slice(0, at))
      else this.jar.set(pair.slice(0, at), pair.slice(at + 1))
    }
    return r
  }

  get(path: string, how?: How): Promise<Reply> { return this.send('GET', path, how) }
  post(path: string, body: unknown = {}, how: How = {}): Promise<Reply> { return this.send('POST', path, { body, ...how }) }

  /** Starts a web sign-in and approves it at GitHub; the browser is not back yet. */
  async leave(person: Person = 'owner', returnTo: unknown = '/'): Promise<{ code: string; state: string; redirect: string }> {
    const r = await this.post('/_console/signin/web', { returnTo })
    if (r.status !== 200) throw new Error(`the web sign-in did not start: ${r.status} ${r.body}`)
    return this.c.world.authorize((JSON.parse(r.body) as { authorizeUrl: string }).authorizeUrl, person)
  }

  finish(back: { code: string; state: string }, how?: How): Promise<Reply> {
    return this.post('/_console/signin/finish', { code: back.code, state: back.state }, how)
  }

  /** The whole web sign-in, and its last answer. */
  async signIn(person: Person = 'owner', returnTo: unknown = '/'): Promise<Reply> {
    return this.finish(await this.leave(person, returnTo))
  }

  decide(how?: How): Promise<Reply> { return this.post('/_console/decide', DECIDE, how) }
  act(how?: How): Promise<Reply> { return this.post('/_console/act', ACT, how) }
}

/** The plainest valid decision and act: cancel an item with no plan, and pause the factory. */
export const DECIDE = { action: 'cancel', input: { key: KEY }, seen: null }
export const ACT = { action: 'pause', input: {} }
export const DECIDED = ['/v1/status', '/v1/cancel']
export const ACTED = ['/v1/pause']
export { REMOTE_CALLBACK }
