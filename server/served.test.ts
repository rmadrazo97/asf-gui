import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { request, type IncomingHttpHeaders, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { LIVE_CONFIG } from '../src/fixtures/v1-live.ts'
import {
  GITHUB_TOKEN_URL, SERVED_BUSY, SERVED_NOT_YET, SERVED_OFF, SERVED_SESSIONS_MAX, SERVED_SIGN_IN, SERVED_SIGNIN_PER_MIN, WEB_PENDING_MAX,
} from './decide.ts'
import { createProxyServer } from './proxy.ts'
import type { RemoteAccess } from './remote.ts'
import { MAX_SERVED_URLS, NO_SERVED_URLS, parseServedUrls, servedUrl, type ServedUrls } from './served.ts'
import { CALLBACK_HTML, CALLBACK_PATH, GITHUB_API } from './signin-web.ts'
import { VISUALS_REMOTE_REFUSED } from './visuals.ts'

describe('servedUrl: the HTTPS rule', () => {
  it('serves an https origin, with its Host headers and its callback', () => {
    expect(servedUrl('https://Console.Example.com')).toEqual({
      origin: 'https://console.example.com', hosts: ['console.example.com', 'console.example.com:443'],
      callback: 'https://console.example.com/_console/signin/callback',
    })
    expect(servedUrl('https://console.example.com/')).toMatchObject({ origin: 'https://console.example.com' })
    expect(servedUrl('https://factory.tail1234.ts.net:8443')).toEqual({
      origin: 'https://factory.tail1234.ts.net:8443', hosts: ['factory.tail1234.ts.net:8443'],
      callback: 'https://factory.tail1234.ts.net:8443/_console/signin/callback',
    })
    // The default port written out is the same origin.
    expect(servedUrl('https://console.example.com:443')).toMatchObject({ origin: 'https://console.example.com' })
  })

  it('leaves out plain http off 127.0.0.1, and says 127.0.0.1 is this computer', () => {
    expect(servedUrl('http://console.example.com')).toEqual({ problem: 'http://console.example.com: a URL off 127.0.0.1 must be https' })
    expect(servedUrl('http://localhost:5174')).toEqual({ problem: 'http://localhost:5174: a URL off 127.0.0.1 must be https' })
    expect(servedUrl('http://[::1]:5174')).toEqual({ problem: 'http://[::1]:5174: a URL off 127.0.0.1 must be https' })
    expect(servedUrl('http://127.0.0.1:5174')).toEqual({ problem: 'http://127.0.0.1:5174 is this computer, served as before' })
  })

  it('leaves out a path, query, fragment, user, IP address, localhost, other schemes and non-strings', () => {
    for (const raw of [
      'https://console.example.com/console', 'https://console.example.com/?a=1', 'https://console.example.com/#x',
      'https://someone:pw@console.example.com', 'https://203.0.113.7', 'https://[2001:db8::1]', 'https://localhost',
      'https://app.localhost', 'https://intranet', 'ftp://console.example.com', 'console.example.com', '', 42, null, {},
    ]) expect(servedUrl(raw), String(raw)).toHaveProperty('problem')
  })
})

describe('parseServedUrls', () => {
  it('serves each good URL once and names each one left out', () => {
    const { served, problems } = parseServedUrls([
      'https://console.example.com', 'http://127.0.0.1:5174', 'https://CONSOLE.example.com/', 'http://console.example.org',
    ])
    expect(served.urls.map(u => u.origin)).toEqual(['https://console.example.com'])
    expect(problems).toEqual(['http://127.0.0.1:5174 is this computer, served as before', 'http://console.example.org: a URL off 127.0.0.1 must be https'])
  })

  it('serves nothing for anything that is not a list', () => {
    for (const x of [undefined, null, 'https://console.example.com', { urls: [] }]) {
      const { served, problems } = parseServedUrls(x)
      expect(served.urls).toEqual([])
      expect(problems).toEqual([])
    }
  })

  it('reads at most ten URLs, as GitHub keeps ten callbacks per App', () => {
    const list = Array.from({ length: MAX_SERVED_URLS + 2 }, (_, i) => `https://c${i}.example.com`)
    const { served, problems } = parseServedUrls(list)
    expect(served.urls).toHaveLength(MAX_SERVED_URLS)
    expect(problems).toHaveLength(2)
  })

  it('finds a URL by its exact Host header only', () => {
    const { served } = parseServedUrls(['https://console.example.com', 'https://other.example.com:8443'])
    expect(served.byHost('console.example.com')?.origin).toBe('https://console.example.com')
    expect(served.byHost('CONSOLE.example.com:443')?.origin).toBe('https://console.example.com')
    expect(served.byHost('other.example.com:8443')?.origin).toBe('https://other.example.com:8443')
    for (const h of ['other.example.com', 'console.example.com:80', 'console.example.com.evil.test', 'x.console.example.com', '', undefined]) {
      expect(served.byHost(h), String(h)).toBeNull()
    }
    expect(NO_SERVED_URLS.byHost('console.example.com')).toBeNull()
  })
})

// ---- the console served on a listed URL ----

// Made-up values, joined at run time so no file holds a whole secret-looking value.
const SECRET = ['client', 'secret', 'made', 'up', 'a1b2'].join('-')
const READ_KEY = ['read', 'key', 'made', 'up', 'c3d4'].join('-')
const CONSOLE_KEY = ['console', 'key', 'made', 'up', 'e5f6'].join('-')
const ACCESS = ['access', 'made', 'up', 'a7b8'].join('-')
const REFRESH = ['refresh', 'made', 'up', 'c9d0'].join('-')
const CODE = 'code5678abcd1234ef90'
const KEY_FILE = '/home/someone/.config/asf/console-key-file'
const UPSTREAM = 'http://127.0.0.1:7461'
const CLIENT_ID = 'Iv1.servedtest'
const HOST = 'console.example.com'
const ORIGIN = `https://${HOST}`
const CONFIG_ON = { ...LIVE_CONFIG, consoleSignIn: { clientId: CLIENT_ID, kind: 'github-app' }, decisionDoors: { doors: ['cli', 'console'], origin: 'policy' } }
const TOKENS = { access_token: ACCESS, expires_in: 28800, refresh_token: REFRESH, refresh_token_expires_in: 15897600, token_type: 'bearer', scope: '' }

interface Call { url: string; auth: string | undefined; user: string | undefined; body: string }
let calls: Call[] = []
/** What the factory's whoami says of the signed-in person. */
let whoami: { status: number; body: unknown } = { status: 200, body: {} }
const person = (owner: boolean) => ({
  status: 200, body: { login: owner ? 'the-owner' : 'a-collaborator', level: null, owner, canDecide: owner, canAct: owner, decisionDoors: ['cli', 'console'] },
})

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const stub: typeof fetch = async (input, init) => {
  const url = String(input)
  const headers = (init?.headers ?? {}) as Record<string, string>
  calls.push({ url, auth: headers.authorization, user: headers['x-asf-user-token'], body: String(init?.body ?? '') })
  if (url === GITHUB_TOKEN_URL) return reply(TOKENS)
  if (url === `${GITHUB_API}/applications/${CLIENT_ID}/token`) return new Response(null, { status: 204 })
  if (url === `${UPSTREAM}/v1/config`) return reply(CONFIG_ON)
  if (url === `${UPSTREAM}/v1/whoami`) return reply(whoami.body, whoami.status)
  if (url === `${UPSTREAM}/v1/needs-you`) return reply({ items: [] })
  if (url === `${UPSTREAM}/v1/items/GH-1/explain.json`) return reply({ key: 'GH-1' })
  return reply({ ok: true })
}

let tmp = ''
let n = 0
beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'asf-gui-served-'))
  await mkdir(join(tmp, 'dist'), { recursive: true })
  await writeFile(join(tmp, 'dist', 'index.html'), '<!doctype html><title>Factory Console</title>')
})
afterAll(async () => { await rm(tmp, { recursive: true, force: true }) })

interface Reply { status: number; headers: IncomingHttpHeaders; body: string }
function call(sock: string, method: string, path: string, opts: { body?: unknown; headers?: Record<string, string | undefined> } = {}): Promise<Reply> {
  return new Promise((ok, fail) => {
    const host = opts.headers?.host ?? HOST
    const origin = host === HOST ? ORIGIN : `http://${host}`
    const all: Record<string, string | undefined> = { host, ...(method === 'POST' ? { origin, 'content-type': 'application/json' } : {}), ...opts.headers }
    // A header given as undefined is left out (a POST with a Referer and no Origin).
    const headers = Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined)) as Record<string, string>
    const req = request({ socketPath: sock, method, path, headers }, res => {
      const chunks: Buffer[] = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => ok({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }))
    })
    req.on('error', fail)
    req.end(opts.body === undefined ? undefined : JSON.stringify(opts.body))
  })
}

/** A Cloudflare Access config whose every token verifies: only to show a listed URL takes GitHub's gate anyway. */
const REMOTE: RemoteAccess = {
  config: { hostname: HOST },
  isRemoteHost: (h: string) => h === HOST,
  verify: async () => 'someone@example.com',
} as unknown as RemoteAccess

interface Proxy { sock: string; logs: string[]; replies: Reply[]; server: Server }
async function start(opts: { secret?: string | null; remote?: RemoteAccess | null; served?: ServedUrls; consoleToken?: string | null } = {}): Promise<Proxy> {
  const logs: string[] = []
  const served = opts.served ?? parseServedUrls([ORIGIN]).served
  const server = createProxyServer({
    distDir: join(tmp, 'dist'), token: READ_KEY, consoleToken: opts.consoleToken === undefined ? CONSOLE_KEY : opts.consoleToken,
    consoleTokenFile: KEY_FILE,
    upstream: UPSTREAM, fetch: stub, log: l => logs.push(l), remote: opts.remote ?? null, port: 5174,
    signInSecret: opts.secret === undefined ? SECRET : opts.secret, served: () => served,
  })
  const sock = join(tmp, `s${n++}.sock`)
  await new Promise<void>(ok => server.listen(sock, () => ok()))
  return { sock, logs, replies: [], server }
}
const stop = (p: Proxy) => new Promise<void>(ok => p.server.close(() => ok()))
async function go(p: Proxy, method: string, path: string, opts: { body?: unknown; headers?: Record<string, string | undefined> } = {}): Promise<Reply> {
  const r = await call(p.sock, method, path, opts)
  p.replies.push(r)
  return r
}
const cookieOf = (r: Reply) => (r.headers['set-cookie']?.[0] ?? '').split(';')[0]

/** Signs in with GitHub's web flow on `host` and returns the session cookie. */
async function signIn(p: Proxy, headers: Record<string, string> = {}): Promise<string> {
  const s = await go(p, 'POST', '/_console/signin/web', { body: {}, headers })
  expect(s.status).toBe(200)
  const q = new URL(JSON.parse(s.body).authorizeUrl as string).searchParams
  const done = await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: q.get('state') }, headers: { ...headers, cookie: cookieOf(s) } })
  expect(done.status).toBe(200)
  return cookieOf(done)
}

function expectNoLeak(p: Proxy): void {
  const seen = [...p.replies.map(r => r.body + JSON.stringify(r.headers)), ...p.logs].join('\n')
  for (const s of [SECRET, ACCESS, REFRESH, CODE, READ_KEY, CONSOLE_KEY]) expect(seen).not.toContain(s)
}

describe('the console on a listed URL', () => {
  it('no listed URL: the host is refused, exactly as before', async () => {
    calls = []
    const p = await start({ served: NO_SERVED_URLS })
    try {
      expect((await go(p, 'GET', '/')).status).toBe(403)
      expect((await go(p, 'POST', '/v1/status', { body: {} })).status).toBe(403)
      expect(calls).toEqual([])
    } finally { await stop(p) }
  })

  it('serves the page and the web sign-in, and no factory data before a sign-in', async () => {
    calls = []
    const p = await start()
    try {
      const page = await go(p, 'GET', '/')
      expect(page.status).toBe(200)
      expect(page.body).toContain('Factory Console')
      expect(JSON.parse((await go(p, 'GET', '/_console/session')).body)).toEqual({ decide: 'signed-out', decisions: 'off', signIn: 'web' })
      expect(JSON.parse((await go(p, 'POST', '/_console/whoami', { body: {} })).body)).toEqual({ viewer: 'signed-out' })
      for (const path of ['/v1/status', '/v1/needs-you', '/v1/config', '/v1/history']) {
        const r = await go(p, 'POST', path, { body: {} })
        expect(r.status, path).toBe(401)
        expect(JSON.parse(r.body)).toEqual({ error: SERVED_SIGN_IN })
      }
      expect((await go(p, 'GET', '/v1/items/GH-1/explain.json')).status).toBe(401)
      expect(JSON.parse((await go(p, 'GET', '/_console.json')).body)).toEqual({ apiPort: 7461 })
      // Nothing went to the factory with a key, and no read went at all.
      expect(calls.filter(c => c.url !== `${UPSTREAM}/v1/config`)).toEqual([])
    } finally { await stop(p) }
  })

  it('the web sign-in sends GitHub back to the listed URL, never to the Host header, with a Secure cookie', async () => {
    calls = []
    whoami = person(true)
    const p = await start()
    try {
      const s = await go(p, 'POST', '/_console/signin/web', { body: {} })
      const q = new URL(JSON.parse(s.body).authorizeUrl as string).searchParams
      expect(q.get('redirect_uri')).toBe(`${ORIGIN}${CALLBACK_PATH}`)
      expect(s.headers['set-cookie']?.[0]).toMatch(/; HttpOnly; SameSite=Strict; Max-Age=600; Secure$/)
      // The same host on its explicit default port names the same URL.
      const s443 = await go(p, 'POST', '/_console/signin/web', { body: {}, headers: { host: `${HOST}:443`, origin: ORIGIN } })
      expect(new URL(JSON.parse(s443.body).authorizeUrl as string).searchParams.get('redirect_uri')).toBe(`${ORIGIN}${CALLBACK_PATH}`)
      const cb = await go(p, 'GET', `${CALLBACK_PATH}?code=${CODE}&state=${q.get('state')}`)
      expect(cb.status).toBe(200)
      expect(cb.body).toBe(CALLBACK_HTML)
      const done = await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: q.get('state') }, headers: { cookie: cookieOf(s) } })
      expect(done.status).toBe(200)
      expect(done.headers['set-cookie']?.[0]).toMatch(/; Secure$/)
      const swap = new URLSearchParams(calls.find(c => c.url === GITHUB_TOKEN_URL)?.body)
      expect(swap.get('redirect_uri')).toBe(`${ORIGIN}${CALLBACK_PATH}`)
      expectNoLeak(p)
    } finally { await stop(p) }
  })

  it('the owner signed in there reads, with the read key, and nothing decides or acts', async () => {
    calls = []
    whoami = person(true)
    const p = await start()
    try {
      const cookie = await signIn(p)
      expect(JSON.parse((await go(p, 'GET', '/_console/session', { headers: { cookie } })).body)).toMatchObject({ decide: 'signed-in', decisions: 'off', signIn: 'web' })
      const who = JSON.parse((await go(p, 'POST', '/_console/whoami', { body: {}, headers: { cookie } })).body)
      expect(who).toEqual({ viewer: 'signed-in', whoami: { login: 'the-owner', level: null, owner: true, canDecide: false, canAct: false, decisionDoors: ['cli', 'console'] } })
      const r = await go(p, 'POST', '/v1/needs-you', { body: {}, headers: { cookie } })
      expect(r.status).toBe(200)
      // Reads go with the read key, never the console key, as for the Cloudflare address.
      expect(calls.filter(c => c.url === `${UPSTREAM}/v1/needs-you`).map(c => c.auth)).toEqual([`Bearer ${READ_KEY}`])
      // whoami was asked with the console key and the person's token in the header, never the read key.
      for (const c of calls.filter(c => c.url === `${UPSTREAM}/v1/whoami`)) {
        expect(c.auth).toBe(`Bearer ${CONSOLE_KEY}`)
        expect(c.user).toBe(ACCESS)
      }
      const before = calls.length
      for (const [path, body] of [
        ['/_console/decide', { action: 'cancel', input: { key: 'GH-1' }, seen: null }], ['/_console/act', { action: 'pause', input: {} }],
        ['/_console/sync', {}], ['/_console/signin/start', {}], ['/_console/signin/poll', {}],
      ] as const) {
        expect((await go(p, 'POST', path, { body, headers: { cookie } })).status, path).toBe(403)
      }
      expect(calls.length).toBe(before)
      // A sign-in there is no refresh of the factory's config either.
      expect((await go(p, 'POST', '/v1/config', { body: { refresh: true }, headers: { cookie } })).status).toBe(403)
      expectNoLeak(p)
    } finally { await stop(p) }
  })

  it('anyone else signed in there reads nothing yet, and is told so', async () => {
    calls = []
    whoami = person(false)
    const p = await start()
    try {
      const cookie = await signIn(p)
      const r = await go(p, 'POST', '/v1/status', { body: {}, headers: { cookie } })
      expect(r.status).toBe(403)
      expect(JSON.parse(r.body)).toEqual({ error: SERVED_NOT_YET })
      expect(calls.some(c => c.url === `${UPSTREAM}/v1/status`)).toBe(false)
      // A person the factory refuses (with roles on: not on any repo) reads nothing either.
      whoami = { status: 422, body: { error: { code: 'refused', message: 'not a collaborator', rule: 'role' } } }
      const cookie2 = await signIn(p)
      expect((await go(p, 'POST', '/v1/status', { body: {}, headers: { cookie: cookie2 } })).status).toBe(403)
      // The factory not answering is not a yes.
      whoami = { status: 500, body: {} }
      const cookie3 = await signIn(p)
      expect((await go(p, 'POST', '/v1/status', { body: {}, headers: { cookie: cookie3 } })).status).toBe(503)
      expect(calls.some(c => c.url === `${UPSTREAM}/v1/status`)).toBe(false)
    } finally { await stop(p) }
  })

  it('a session answers only where it was made', async () => {
    calls = []
    whoami = person(true)
    const p = await start()
    try {
      const served = await signIn(p)
      // The same cookie carried to this computer: no session here, so no decision and no person.
      const local = { host: '127.0.0.1:5174' }
      expect(JSON.parse((await go(p, 'GET', '/_console/session', { headers: { ...local, cookie: served } })).body)).toMatchObject({ decide: 'signed-out' })
      expect((await go(p, 'POST', '/_console/act', { body: { action: 'pause', input: {} }, headers: { ...local, cookie: served } })).status).toBe(401)
      // A session made on this computer reads nothing on the listed URL.
      const mine = await signIn(p, local)
      expect((await go(p, 'POST', '/v1/status', { body: {}, headers: { cookie: mine } })).status).toBe(401)
      // A sign-in started on this computer cannot be finished on the listed URL.
      const s = await go(p, 'POST', '/_console/signin/web', { body: {}, headers: local })
      const q = new URL(JSON.parse(s.body).authorizeUrl as string).searchParams
      const done = await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: q.get('state') }, headers: { cookie: cookieOf(s) } })
      expect(done.status).toBe(400)
    } finally { await stop(p) }
  })

  it('behind Cloudflare too: the Cloudflare headers do not stop it, and GitHub is still the gate', async () => {
    calls = []
    whoami = person(true)
    const p = await start({ remote: REMOTE })
    try {
      const cf = { 'cf-ray': '0000000000000000-AAA', 'cf-access-jwt-assertion': 'a.b.c', 'cf-connecting-ip': '198.51.100.7' }
      expect((await go(p, 'GET', '/', { headers: cf })).status).toBe(200)
      expect((await go(p, 'POST', '/v1/status', { body: {}, headers: cf })).status).toBe(401)
      const cookie = await signIn(p, cf)
      expect((await go(p, 'POST', '/v1/status', { body: {}, headers: { ...cf, cookie } })).status).toBe(200)
      // The Access email is not the viewer there: no email is shown or used.
      expect(JSON.parse((await go(p, 'GET', '/_console.json', { headers: cf })).body)).toEqual({ apiPort: 7461 })
    } finally { await stop(p) }
  })

  it('without the client secret nobody can sign in there, so nothing is read', async () => {
    calls = []
    const p = await start({ secret: null })
    try {
      expect(JSON.parse((await go(p, 'GET', '/_console/session')).body)).toMatchObject({ decide: 'off', code: 'no-sign-in' })
      expect((await go(p, 'POST', '/_console/signin/web', { body: {} })).status).toBe(404)
      expect((await go(p, 'POST', '/v1/status', { body: {} })).status).toBe(403)
      expect(calls.some(c => c.url === `${UPSTREAM}/v1/status`)).toBe(false)
    } finally { await stop(p) }
  })

  it('a POST from another origin is refused on a listed URL', async () => {
    const p = await start()
    try {
      expect((await go(p, 'POST', '/_console/signin/web', { body: {}, headers: { origin: 'https://other.example.com' } })).status).toBe(403)
      expect((await go(p, 'POST', '/_console/signin/web', { body: {}, headers: { origin: `http://${HOST}` } })).status).toBe(403)
    } finally { await stop(p) }
  })

  it('the owner reads an item\'s explain.json there; anyone else does not; its visuals stay on this computer', async () => {
    calls = []
    whoami = person(true)
    const p = await start()
    try {
      const owner = await signIn(p)
      const r = await go(p, 'GET', '/v1/items/GH-1/explain.json', { headers: { cookie: owner } })
      expect(r.status).toBe(200)
      expect(calls.filter(c => c.url.endsWith('/explain.json')).map(c => c.auth)).toEqual([`Bearer ${READ_KEY}`])
      const v = await go(p, 'GET', '/v1/items/GH-1/visuals', { headers: { cookie: owner } })
      expect(v.status).toBe(403)
      expect(JSON.parse(v.body)).toEqual({ error: VISUALS_REMOTE_REFUSED })
      expect(calls.some(c => c.url.includes('/visuals'))).toBe(false)
      whoami = person(false)
      const other = await signIn(p)
      expect((await go(p, 'GET', '/v1/items/GH-1/explain.json', { headers: { cookie: other } })).status).toBe(403)
      expect(calls.filter(c => c.url.endsWith('/explain.json'))).toHaveLength(1)
    } finally { await stop(p) }
  })

  it('with no console key, the listed URL gets a fixed reason, never the key file\'s path', async () => {
    calls = []
    const p = await start({ consoleToken: null })
    try {
      const s = JSON.parse((await go(p, 'GET', '/_console/session')).body)
      expect(s).toMatchObject({ decide: 'off', code: 'no-console-key', reason: SERVED_OFF })
      expect(JSON.parse((await go(p, 'POST', '/_console/whoami', { body: {} })).body)).toEqual({ error: SERVED_OFF })
      expect(JSON.parse((await go(p, 'POST', '/_console/signin/web', { body: {} })).body)).toEqual({ error: SERVED_OFF })
      expect(JSON.parse((await go(p, 'POST', '/v1/status', { body: {} })).body)).toEqual({ error: SERVED_OFF })
      for (const r of p.replies) expect(r.body).not.toContain(KEY_FILE)
      // This computer is still told where the key should be, as before.
      expect(JSON.parse((await go(p, 'GET', '/_console/session', { headers: { host: '127.0.0.1:5174' } })).body).reason).toContain(KEY_FILE)
    } finally { await stop(p) }
  })

  it('a flood of sign-ins on a listed URL is limited there and never reaches this computer\'s sign-in', async () => {
    calls = []
    whoami = person(true)
    const realNow = Date.now.bind(Date)
    let offset = 0
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offset)
    const p = await start()
    try {
      const local = { host: '127.0.0.1:5174' }
      // This computer: one person signed in, another half-way through a sign-in.
      const mine = await signIn(p, local)
      const half = await go(p, 'POST', '/_console/signin/web', { body: {}, headers: local })
      const halfState = new URL(JSON.parse(half.body).authorizeUrl as string).searchParams.get('state')
      // Anonymous starts on the listed URL, minute after minute: the budget holds each minute, and past the pending
      // cap only the listed URL's own oldest starts go.
      let first = ''
      let firstState = ''
      for (let minute = 0; minute < 2; minute++) {
        offset = minute * 61_000
        for (let i = 0; i < SERVED_SIGNIN_PER_MIN; i++) {
          const r = await go(p, 'POST', '/_console/signin/web', { body: {} })
          expect(r.status).toBe(200)
          if (!first) {
            first = cookieOf(r)
            firstState = new URL(JSON.parse(r.body).authorizeUrl as string).searchParams.get('state') ?? ''
          }
        }
        const over = await go(p, 'POST', '/_console/signin/web', { body: {} })
        expect(over.status).toBe(429)
        expect(JSON.parse(over.body)).toEqual({ error: SERVED_BUSY })
      }
      expect(2 * SERVED_SIGNIN_PER_MIN).toBeGreaterThan(WEB_PENDING_MAX)
      // The listed URL's first start was pushed out by its own later ones.
      const gone = await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: firstState }, headers: { cookie: first } })
      expect(gone.status).toBe(400)
      expect(JSON.parse(gone.body).error).toBe('this sign-in has expired; sign in again')
      // This computer's sign-in in progress still finishes, and its session still answers.
      const done = await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: halfState }, headers: { ...local, cookie: cookieOf(half) } })
      expect(done.status).toBe(200)
      expect(JSON.parse((await go(p, 'GET', '/_console/session', { headers: { ...local, cookie: mine } })).body)).toMatchObject({ decide: 'signed-in' })
      // This computer has no budget: a start there still goes.
      expect((await go(p, 'POST', '/_console/signin/web', { body: {}, headers: local })).status).toBe(200)
    } finally {
      clock.mockRestore()
      await stop(p)
    }
  })

  it('a listed URL keeps its newest sessions only, and never ends one on this computer', async () => {
    calls = []
    whoami = person(true)
    const realNow = Date.now.bind(Date)
    let offset = 0
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offset)
    const p = await start()
    try {
      const local = { host: '127.0.0.1:5174' }
      const mine = await signIn(p, local)
      const served: string[] = []
      for (let i = 0; i <= SERVED_SESSIONS_MAX; i++) {
        // A minute on each budget's worth, so the budget does not stop the test.
        if (i > 0 && i % SERVED_SIGNIN_PER_MIN === 0) offset += 61_000
        served.push(await signIn(p))
      }
      const at = (cookie: string, headers: Record<string, string> = {}) => go(p, 'GET', '/_console/session', { headers: { ...headers, cookie } })
      expect(JSON.parse((await at(served[0])).body)).toMatchObject({ decide: 'signed-out' })
      expect(JSON.parse((await at(served[1])).body)).toMatchObject({ decide: 'signed-in' })
      expect(JSON.parse((await at(served[SERVED_SESSIONS_MAX])).body)).toMatchObject({ decide: 'signed-in' })
      expect(JSON.parse((await at(mine, local)).body)).toMatchObject({ decide: 'signed-in' })
    } finally {
      clock.mockRestore()
      await stop(p)
    }
  })

  it('a start on a listed URL does not end a sign-in made on this computer, even with its cookie', async () => {
    calls = []
    whoami = person(true)
    const p = await start()
    try {
      const local = { host: '127.0.0.1:5174' }
      const mine = await signIn(p, local)
      expect((await go(p, 'POST', '/_console/signin/web', { body: {}, headers: { cookie: mine } })).status).toBe(200)
      expect((await go(p, 'POST', '/_console/signout', { body: {}, headers: { cookie: mine } })).status).toBe(200)
      expect(JSON.parse((await go(p, 'GET', '/_console/session', { headers: { ...local, cookie: mine } })).body)).toMatchObject({ decide: 'signed-in' })
      expect(calls.some(c => c.url === `${GITHUB_API}/applications/${CLIENT_ID}/token`)).toBe(false)
    } finally { await stop(p) }
  })

  it('a listed URL\'s Host and Origin go together', async () => {
    const other = 'https://other.example.org'
    const p = await start({ served: parseServedUrls([ORIGIN, other]).served })
    try {
      // One listed URL's origin on another's Host, either way.
      expect((await go(p, 'POST', '/_console/signin/web', { body: {}, headers: { origin: other } })).status).toBe(403)
      expect((await go(p, 'POST', '/_console/signin/web', { body: {}, headers: { host: 'other.example.org', origin: ORIGIN } })).status).toBe(403)
      // This computer's origin on a listed Host, and a listed origin on this computer's Host.
      expect((await go(p, 'POST', '/_console/signin/web', { body: {}, headers: { origin: 'http://127.0.0.1:5174' } })).status).toBe(403)
      expect((await go(p, 'POST', '/_console/signin/web', { body: {}, headers: { host: '127.0.0.1:5174', origin: ORIGIN } })).status).toBe(403)
      // A Referer counts as the origin.
      expect((await go(p, 'POST', '/_console/signin/web', { body: {}, headers: { origin: undefined, referer: `${other}/` } })).status).toBe(403)
      // Each with its own.
      expect((await go(p, 'POST', '/_console/signin/web', { body: {} })).status).toBe(200)
      expect((await go(p, 'POST', '/_console/signin/web', { body: {}, headers: { host: 'other.example.org', origin: other } })).status).toBe(200)
      expect((await go(p, 'POST', '/_console/signin/web', { body: {}, headers: { host: '127.0.0.1:5174' } })).status).toBe(200)
    } finally { await stop(p) }
  })

  it('the owner\'s session there outlasts a flood of other sign-ins', async () => {
    calls = []
    whoami = person(true)
    const realNow = Date.now.bind(Date)
    let offset = 0
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offset)
    const p = await start()
    try {
      const owner = await signIn(p)
      expect((await go(p, 'POST', '/v1/status', { body: {}, headers: { cookie: owner } })).status).toBe(200)
      whoami = person(false)
      offset += 61_000
      const others: string[] = []
      for (let i = 0; i <= SERVED_SESSIONS_MAX; i++) {
        if (i > 0 && i % SERVED_SIGNIN_PER_MIN === 0) offset += 61_000
        others.push(await signIn(p))
      }
      whoami = person(true)
      const at = (cookie: string) => go(p, 'GET', '/_console/session', { headers: { cookie } })
      expect(JSON.parse((await at(owner)).body)).toMatchObject({ decide: 'signed-in' })
      expect((await go(p, 'POST', '/v1/status', { body: {}, headers: { cookie: owner } })).status).toBe(200)
      // The others' two oldest went instead (the owner and 33 others, 32 kept).
      expect(JSON.parse((await at(others[0])).body)).toMatchObject({ decide: 'signed-out' })
      expect(JSON.parse((await at(others[1])).body)).toMatchObject({ decide: 'signed-out' })
      expect(JSON.parse((await at(others[2])).body)).toMatchObject({ decide: 'signed-in' })
    } finally {
      clock.mockRestore()
      await stop(p)
    }
  })

  it('the finish budget counts only real answers, and a sign-in past it waits for the next minute', async () => {
    calls = []
    whoami = person(true)
    const realNow = Date.now.bind(Date)
    let offset = 0
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + offset)
    const p = await start()
    try {
      const flows: { cookie: string; state: string }[] = []
      const begin = async () => {
        const r = await go(p, 'POST', '/_console/signin/web', { body: {} })
        expect(r.status).toBe(200)
        flows.push({ cookie: cookieOf(r), state: new URL(JSON.parse(r.body).authorizeUrl as string).searchParams.get('state') ?? '' })
      }
      for (let i = 0; i < SERVED_SIGNIN_PER_MIN; i++) await begin()
      offset += 61_000
      await begin()
      // Answers with no sign-in behind them cost nothing and spend no budget.
      for (let i = 0; i < SERVED_SIGNIN_PER_MIN + 5; i++) {
        expect((await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: flows[0].state } })).status).toBe(400)
      }
      for (const f of flows.slice(0, SERVED_SIGNIN_PER_MIN)) {
        expect((await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: f.state }, headers: { cookie: f.cookie } })).status).toBe(200)
      }
      const last = flows[SERVED_SIGNIN_PER_MIN]
      const over = await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: last.state }, headers: { cookie: last.cookie } })
      expect(over.status).toBe(429)
      expect(JSON.parse(over.body)).toEqual({ error: SERVED_BUSY })
      offset += 61_000
      expect((await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: last.state }, headers: { cookie: last.cookie } })).status).toBe(200)
    } finally {
      clock.mockRestore()
      await stop(p)
    }
  })
})
