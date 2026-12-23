import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { request, type IncomingHttpHeaders, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { LIVE_CONFIG } from '../src/fixtures/v1-live.ts'
import { GITHUB_DEVICE_CODE_URL, GITHUB_TOKEN_URL } from './decide.ts'
import { createProxyServer } from './proxy.ts'
import type { RemoteAccess } from './remote.ts'
import { resolveSettings } from './settings.ts'
import {
  CALLBACK_HEADERS, CALLBACK_HTML, CALLBACK_PATH, GITHUB_API, GITHUB_AUTHORIZE_URL, pkcePair, readClientSecret, readSignInSecret, REFRESH_EARLY_MS, returnPath,
} from './signin-web.ts'

// Made-up values, joined at run time so no file holds a whole secret-looking value.
const SECRET = ['client', 'secret', 'made', 'up', '0d9c'].join('-')
const READ_KEY = ['read', 'key', 'made', 'up', '11aa'].join('-')
const CONSOLE_KEY = ['console', 'key', 'made', 'up', '22bb'].join('-')
const ACCESS_1 = ['access', 'one', 'made', 'up', '33cc'].join('-')
const REFRESH_1 = ['refresh', 'one', 'made', 'up', '44dd'].join('-')
const ACCESS_2 = ['access', 'two', 'made', 'up', '55ee'].join('-')
const REFRESH_2 = ['refresh', 'two', 'made', 'up', '66ff'].join('-')
const DEVICE_TOKEN = ['device', 'token', 'made', 'up', '77aa'].join('-')
const CODE = 'c0de1234abcd5678ef90'
const UPSTREAM = 'http://127.0.0.1:7461'
const CLIENT_ID = 'Iv1.signintest'
const CONFIG_ON = { ...LIVE_CONFIG, consoleSignIn: { clientId: CLIENT_ID, kind: 'github-app' }, decisionDoors: { doors: ['cli', 'console'], origin: 'policy' } }
const REDIRECT = 'http://127.0.0.1:5174/_console/signin/callback'

interface Call { url: string; method: string; auth: string | undefined; user: string | undefined; body: string }
interface World {
  /** GitHub's answers to the token endpoint, in order: an object, or 'down' for a network error. */
  tokens: (unknown | 'down')[]
  /** The revoke's status, or 'down'. */
  revoke: number | 'down'
  /** Held open until released, to make two refreshes overlap. */
  gate: Promise<void> | null
  /** The factory's access.fromGitHub is on (absent: not reported). */
  rolesOn?: boolean
}
let calls: Call[] = []
let world: World

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const stub: typeof fetch = async (input, init) => {
  const url = String(input)
  const headers = (init?.headers ?? {}) as Record<string, string>
  calls.push({ url, method: init?.method ?? 'GET', auth: headers.authorization, user: headers['x-asf-user-token'], body: String(init?.body ?? '') })
  if (url === GITHUB_TOKEN_URL) {
    if (world.gate) await world.gate
    const next = world.tokens.shift() ?? { error: 'bad_verification_code' }
    if (next === 'down') throw new TypeError('fetch failed')
    return reply(next)
  }
  if (url === GITHUB_DEVICE_CODE_URL) {
    return reply({ device_code: 'dc', user_code: 'ABCD-EFGH', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 })
  }
  if (url === `${GITHUB_API}/applications/${CLIENT_ID}/token`) {
    if (world.revoke === 'down') throw new TypeError('fetch failed')
    return new Response(null, { status: world.revoke })
  }
  if (url === `${UPSTREAM}/v1/config`) return reply(world.rolesOn ? { ...CONFIG_ON, access: { fromGitHub: true } } : CONFIG_ON)
  if (url === `${UPSTREAM}/v1/whoami`) {
    return reply({ login: 'someone', level: null, owner: true, canDecide: true, canAct: true, decisionDoors: ['cli', 'console'] })
  }
  return reply({ ok: true })
}

const TOKENS_1 = { access_token: ACCESS_1, expires_in: 28800, refresh_token: REFRESH_1, refresh_token_expires_in: 15897600, token_type: 'bearer', scope: '' }
const TOKENS_2 = { access_token: ACCESS_2, expires_in: 28800, refresh_token: REFRESH_2, refresh_token_expires_in: 15897600, token_type: 'bearer', scope: '' }

function fresh(over: Partial<World> = {}): void {
  calls = []
  world = { tokens: [TOKENS_1], revoke: 204, gate: null, ...over }
}

let tmp = ''
let n = 0
beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'asf-gui-signin-web-'))
  await mkdir(join(tmp, 'dist'), { recursive: true })
  await writeFile(join(tmp, 'dist', 'index.html'), '<!doctype html>')
})
afterAll(async () => { await rm(tmp, { recursive: true, force: true }) })
afterEach(() => { vi.useRealTimers() })

interface Reply { status: number; headers: IncomingHttpHeaders; body: string }
const LOCAL = '127.0.0.1:5174'
function call(sock: string, method: string, path: string, opts: { body?: unknown; headers?: Record<string, string> } = {}): Promise<Reply> {
  return new Promise((ok, fail) => {
    const host = opts.headers?.host ?? LOCAL
    const headers = { host, ...(method === 'POST' ? { origin: `http://${host}`, 'content-type': 'application/json' } : {}), ...opts.headers }
    const req = request({ socketPath: sock, method, path, headers }, res => {
      const chunks: Buffer[] = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => ok({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }))
    })
    req.on('error', fail)
    req.end(opts.body === undefined ? undefined : JSON.stringify(opts.body))
  })
}

const REMOTE: RemoteAccess = {
  config: { hostname: 'console.example.com' },
  isRemoteHost: (h: string) => h === 'console.example.com',
  verify: async () => 'someone@example.com',
} as unknown as RemoteAccess

interface Proxy { sock: string; logs: string[]; replies: Reply[]; server: Server }
async function start(opts: { secret?: string | null; remote?: RemoteAccess | null } = {}): Promise<Proxy> {
  const logs: string[] = []
  const server = createProxyServer({
    distDir: join(tmp, 'dist'), token: READ_KEY, consoleToken: CONSOLE_KEY, consoleTokenFile: '/home/someone/.config/asf/api-token-console',
    upstream: UPSTREAM, fetch: stub, log: l => logs.push(l), remote: opts.remote ?? null, port: 5174,
    signInSecret: opts.secret === undefined ? SECRET : opts.secret,
  })
  const sock = join(tmp, `w${n++}.sock`)
  await new Promise<void>(ok => server.listen(sock, () => ok()))
  return { sock, logs, replies: [], server }
}
const stop = (p: Proxy) => new Promise<void>(ok => p.server.close(() => ok()))
async function go(p: Proxy, method: string, path: string, opts: { body?: unknown; headers?: Record<string, string> } = {}): Promise<Reply> {
  const r = await call(p.sock, method, path, opts)
  p.replies.push(r)
  return r
}
const cookieOf = (r: Reply) => (r.headers['set-cookie']?.[0] ?? '').split(';')[0]
const form = (c: Call) => new URLSearchParams(c.body)
const tokenCalls = () => calls.filter(c => c.url === GITHUB_TOKEN_URL)

/** Starts a web sign-in and returns its pending cookie and the authorize URL's query. */
async function startWeb(p: Proxy, body: unknown = {}): Promise<{ cookie: string; q: URLSearchParams; reply: Reply }> {
  const r = await go(p, 'POST', '/_console/signin/web', { body })
  expect(r.status).toBe(200)
  const url = new URL(JSON.parse(r.body).authorizeUrl as string)
  return { cookie: cookieOf(r), q: url.searchParams, reply: r }
}

/** Drives the web sign-in to signed-in and returns the session cookie. */
async function signInWeb(p: Proxy): Promise<string> {
  const { cookie, q } = await startWeb(p)
  const done = await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: q.get('state') }, headers: { cookie } })
  expect(done.status).toBe(200)
  return cookieOf(done)
}

/** Nothing secret reached the browser or the log. */
function expectNoLeak(p: Proxy): void {
  const seen = [...p.replies.map(r => r.body + JSON.stringify(r.headers)), ...p.logs].join('\n')
  for (const s of [SECRET, ACCESS_1, REFRESH_1, ACCESS_2, REFRESH_2, CODE]) expect(seen).not.toContain(s)
}

describe('readSignInSecret', () => {
  it('no file: null, so the device sign-in stays', async () => {
    expect(await readSignInSecret(join(tmp, 'absent'))).toBeNull()
  })

  it('reads a 0600 file and drops one trailing newline, so the exact bytes are sent', async () => {
    const f = join(tmp, 'ok-secret')
    await writeFile(f, `${SECRET}\n`, { mode: 0o600 })
    await chmod(f, 0o600)
    expect(await readSignInSecret(f)).toEqual({ secret: SECRET })
    await writeFile(f, `${SECRET}\r\n`)
    expect(await readSignInSecret(f)).toEqual({ secret: SECRET })
  })

  it.each([0o644, 0o640, 0o604, 0o660])('refuses mode %o and names the path, never the value', async mode => {
    const f = join(tmp, `lax-${mode.toString(8)}`)
    await writeFile(f, SECRET)
    await chmod(f, mode)
    const r = await readSignInSecret(f)
    expect(r && 'problem' in r ? r.problem : '').toContain(`chmod 600 ${f}`)
    expect(JSON.stringify(r)).not.toContain(SECRET)
  })

  it('refuses a link, a folder, an empty file and two lines', async () => {
    const real = join(tmp, 'real-secret')
    await writeFile(real, SECRET, { mode: 0o600 })
    const link = join(tmp, 'link-secret')
    await symlink(real, link)
    const dir = join(tmp, 'dir-secret')
    await mkdir(dir, { mode: 0o700 })
    const empty = join(tmp, 'empty-secret')
    await writeFile(empty, '', { mode: 0o600 })
    const two = join(tmp, 'two-secret')
    await writeFile(two, `${SECRET}\n${SECRET}\n`, { mode: 0o600 })
    for (const f of [link, dir, empty, two]) {
      const r = await readSignInSecret(f)
      expect(r && 'problem' in r).toBe(true)
      expect(JSON.stringify(r)).not.toContain(SECRET)
    }
  })

  it('a link to a good 0600 file is refused by the open itself (O_NOFOLLOW), named as not a regular file', async () => {
    const real = join(tmp, 'real-secret-2')
    await writeFile(real, SECRET, { mode: 0o600 })
    await chmod(real, 0o600)
    const link = join(tmp, 'link-secret-2')
    await symlink(real, link)
    expect(await readSignInSecret(real)).toEqual({ secret: SECRET })
    expect(await readSignInSecret(link)).toEqual({ problem: `the sign-in client secret file ${link} is not a regular file` })
  })

  it('a FIFO is refused at once, never waited on', async () => {
    const fifo = join(tmp, 'fifo-secret')
    execFileSync('mkfifo', ['-m', '600', fifo])
    expect(await readSignInSecret(fifo)).toEqual({ problem: `the sign-in client secret file ${fifo} is not a regular file` })
  })
})

describe('readClientSecret (the review App\'s secret, for its state on Security & access)', () => {
  it('reads like the sign-in secret and names the review App in a problem', async () => {
    expect(await readClientSecret(join(tmp, 'absent-review'), 'review')).toBeNull()
    const f = join(tmp, 'review-secret')
    await writeFile(f, `${SECRET}\n`, { mode: 0o600 })
    await chmod(f, 0o600)
    expect(await readClientSecret(f, 'review')).toEqual({ secret: SECRET })
    await chmod(f, 0o644)
    const r = await readClientSecret(f, 'review')
    expect(r && 'problem' in r ? r.problem : '').toBe(`the review client secret file ${f} is open to others (mode 644); run chmod 600 ${f}`)
    expect(JSON.stringify(r)).not.toContain(SECRET)
  })
})

describe('pieces', () => {
  it('PKCE: a 43-character verifier and its S256 challenge', () => {
    const { verifier, challenge } = pkcePair()
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'))
    expect(pkcePair().verifier).not.toBe(verifier)
  })

  it('returnPath keeps a same-origin path and nothing else', () => {
    expect(returnPath('/#app/console')).toBe('/#app/console')
    expect(returnPath('/runs?x=1')).toBe('/runs?x=1')
    for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example/', 'javascript:alert(1)', '', '/a b', 7, null]) {
      expect(returnPath(bad)).toBe('/')
    }
  })

  it('the setting: flag over env over ~/.config/asf/signin-client-secret', () => {
    expect(resolveSettings([], {}).signInSecretFile).toMatch(/\/\.config\/asf\/signin-client-secret$/)
    expect(resolveSettings([], { ASF_CONSOLE_SIGNIN_SECRET_FILE: '/x/env' }).signInSecretFile).toBe('/x/env')
    expect(resolveSettings(['--signin-secret-file', '/x/flag'], { ASF_CONSOLE_SIGNIN_SECRET_FILE: '/x/env' }).signInSecretFile).toBe('/x/flag')
  })

  it('the review App\'s secret file: flag over env over ~/.config/asf/review-client-secret', () => {
    expect(resolveSettings([], {}).reviewSecretFile).toMatch(/\/\.config\/asf\/review-client-secret$/)
    expect(resolveSettings([], { ASF_CONSOLE_REVIEW_SECRET_FILE: '/x/env' }).reviewSecretFile).toBe('/x/env')
    expect(resolveSettings(['--review-secret-file', '/x/flag'], { ASF_CONSOLE_REVIEW_SECRET_FILE: '/x/env' }).reviewSecretFile).toBe('/x/flag')
    expect(resolveSettings([], { ASF_CONSOLE_REVIEW_SECRET_FILE: '' }).reviewSecretFile).toMatch(/review-client-secret$/)
  })
})

describe('no secret file: exactly as before', () => {
  it('the session names no web sign-in and the web routes are not there', async () => {
    fresh()
    const p = await start({ secret: null })
    try {
      expect(JSON.parse((await go(p, 'GET', '/_console/session')).body)).toEqual({ decide: 'signed-out', decisions: 'on' })
      expect((await go(p, 'POST', '/_console/signin/web', { body: {} })).status).toBe(404)
      expect((await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: 'x'.repeat(43) } })).status).toBe(404)
      // The callback path is just a path: the static files answer it (404 here), no sign-in page.
      const cb = await go(p, 'GET', `${CALLBACK_PATH}?code=${CODE}&state=${'s'.repeat(43)}`)
      expect(cb.status).toBe(404)
      expect(calls.some(c => c.url === GITHUB_TOKEN_URL)).toBe(false)
    } finally { await stop(p) }
  })
})

describe('web sign-in', () => {
  it('offers the web sign-in only at 127.0.0.1 on the console port, on this computer', async () => {
    fresh()
    const p = await start({ remote: REMOTE })
    try {
      expect(JSON.parse((await go(p, 'GET', '/_console/session')).body)).toEqual({ decide: 'signed-out', decisions: 'on', signIn: 'web' })
      // localhost would lose the cookie on GitHub's way back to 127.0.0.1: the device sign-in only.
      const lh = { host: 'localhost:5174' }
      expect(JSON.parse((await go(p, 'GET', '/_console/session', { headers: lh })).body)).toEqual({ decide: 'signed-out', decisions: 'on' })
      expect((await go(p, 'POST', '/_console/signin/web', { body: {}, headers: lh })).status).toBe(409)
      const remote = { host: 'console.example.com', origin: 'https://console.example.com' }
      expect((await go(p, 'POST', '/_console/signin/web', { body: {}, headers: remote })).status).toBe(403)
      expect((await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: 'x'.repeat(43) }, headers: remote })).status).toBe(403)
      expect((await go(p, 'GET', CALLBACK_PATH, { headers: remote })).status).toBe(403)
      expect(calls.some(c => c.url.startsWith('https://github.com/'))).toBe(false)
    } finally { await stop(p) }
  })

  it('start: GitHub authorize URL with state and PKCE S256, no scope, redirect to 127.0.0.1; a 10-minute pending cookie', async () => {
    fresh()
    const p = await start()
    try {
      const { q, reply } = await startWeb(p)
      const url = new URL(JSON.parse(reply.body).authorizeUrl as string)
      expect(`${url.origin}${url.pathname}`).toBe(GITHUB_AUTHORIZE_URL)
      expect([...q.keys()].sort()).toEqual(['client_id', 'code_challenge', 'code_challenge_method', 'redirect_uri', 'state'])
      expect(q.get('client_id')).toBe(CLIENT_ID)
      expect(q.get('redirect_uri')).toBe(REDIRECT)
      expect(q.get('code_challenge_method')).toBe('S256')
      expect(q.get('state')).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(q.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(reply.headers['set-cookie']?.[0]).toMatch(/^asf_console=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=600$/)
      expect(Object.keys(JSON.parse(reply.body))).toEqual(['authorizeUrl'])
      expect((await go(p, 'POST', '/_console/signin/web', { body: { other: 1 } })).status).toBe(400)
    } finally { await stop(p) }
  })

  it('the callback page echoes nothing from the address, runs only its own script, and sends no referrer off-site', async () => {
    fresh()
    const p = await start()
    try {
      const r = await go(p, 'GET', `${CALLBACK_PATH}?code=${CODE}&state=${'s'.repeat(43)}&x=%3Cscript%3E`)
      expect(r.status).toBe(200)
      expect(r.body).toBe(CALLBACK_HTML)
      expect(r.body).not.toContain(CODE)
      expect(r.headers['content-security-policy']).toBe(CALLBACK_HEADERS['content-security-policy'])
      expect(r.headers['content-security-policy']).toMatch(/default-src 'none'; script-src 'sha256-[A-Za-z0-9+/=]{44}'/)
      expect(r.headers['referrer-policy']).toBe('same-origin')
      expect(r.headers['cache-control']).toBe('no-store')
      expect(r.headers['x-frame-options']).toBe('DENY')
      // The log has the path only, never the code or the state.
      expect(p.logs.at(-1)).toBe(`GET ${CALLBACK_PATH} 200`)
      expect(calls.some(c => c.url === GITHUB_TOKEN_URL)).toBe(false)
    } finally { await stop(p) }
  })

  it('finish: swaps the code with the secret and the exact verifier, signs in until the refresh token ends', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-12-21T09:00:00Z'))
    fresh()
    const p = await start()
    try {
      const { cookie: pending, q } = await startWeb(p, { returnTo: '/#app/console' })
      const done = await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: q.get('state') }, headers: { cookie: pending } })
      expect(done.status).toBe(200)
      expect(JSON.parse(done.body)).toEqual({ state: 'signed-in', expiresAt: new Date(Date.parse('2026-12-21T09:00:00Z') + 15897600_000).toISOString(), returnTo: '/#app/console' })
      expect(done.headers['set-cookie']?.[0]).toMatch(/; Max-Age=15897600$/)
      const cookie = cookieOf(done)
      expect(cookie).not.toBe(pending)
      const ex = form(tokenCalls()[0])
      expect(Object.fromEntries(ex)).toEqual({ client_id: CLIENT_ID, client_secret: SECRET, code: CODE, redirect_uri: REDIRECT, code_verifier: ex.get('code_verifier') })
      expect(createHash('sha256').update(ex.get('code_verifier')!).digest('base64url')).toBe(q.get('code_challenge'))
      expect(JSON.parse((await go(p, 'GET', '/_console/session', { headers: { cookie } })).body)).toMatchObject({ decide: 'signed-in', signIn: 'web' })
      // The person's token goes to the factory in the header, as with the device sign-in.
      await go(p, 'POST', '/_console/whoami', { body: {}, headers: { cookie } })
      expect(calls.find(c => c.url === `${UPSTREAM}/v1/whoami`)?.user).toBe(ACCESS_1)
      expectNoLeak(p)
    } finally { await stop(p) }
  })

  it('state is single use: a wrong state spends the flow, a replay finds nothing, and no code is swapped', async () => {
    fresh()
    const p = await start()
    try {
      const { cookie, q } = await startWeb(p)
      const wrong = await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: 'A'.repeat(43) }, headers: { cookie } })
      expect(wrong.status).toBe(400)
      expect(wrong.headers['set-cookie']?.[0]).toMatch(/Max-Age=0/)
      const replay = await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: q.get('state') }, headers: { cookie } })
      expect(replay.status).toBe(400)
      expect(JSON.parse(replay.body)).toEqual({ error: 'this sign-in has expired; sign in again' })
      expect(tokenCalls()).toHaveLength(0)

      // A good finish, then the same answer again: refused, the code is never swapped twice.
      const second = await startWeb(p)
      const ok = await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: second.q.get('state') }, headers: { cookie: second.cookie } })
      expect(ok.status).toBe(200)
      const again = await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: second.q.get('state') }, headers: { cookie: second.cookie } })
      expect(again.status).toBe(400)
      expect(tokenCalls()).toHaveLength(1)
      // No pending cookie at all, or a malformed answer: refused before anything else.
      expect((await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: second.q.get('state') } })).status).toBe(400)
      expect((await go(p, 'POST', '/_console/signin/finish', { body: { code: 'a b', state: 'x' }, headers: { cookie: second.cookie } })).status).toBe(400)
    } finally { await stop(p) }
  })

  it('a flow older than 10 minutes is gone; GitHub refusing the code signs nobody in', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh({ tokens: [{ error: 'bad_verification_code' }] })
    const p = await start()
    try {
      const old = await startWeb(p)
      vi.setSystemTime(Date.now() + 10 * 60 * 1000 + 1)
      expect((await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: old.q.get('state') }, headers: { cookie: old.cookie } })).status).toBe(400)
      const { cookie, q } = await startWeb(p)
      const r = await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: q.get('state') }, headers: { cookie } })
      expect(r.status).toBe(400)
      expect(JSON.parse(r.body)).toEqual({ error: 'GitHub refused the sign-in; sign in again' })
      expect(JSON.parse((await go(p, 'GET', '/_console/session', { headers: { cookie } })).body).decide).toBe('signed-out')
    } finally { await stop(p) }
  })

  it('refreshes once before the access token ends, even for two requests at once; signedInAt stays the sign-in time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-12-21T09:00:00Z'))
    fresh({ tokens: [TOKENS_1, TOKENS_2] })
    const p = await start()
    try {
      const cookie = await signInWeb(p)
      // Not due yet: no refresh.
      vi.setSystemTime(Date.parse('2026-12-21T09:00:00Z') + 28800_000 - REFRESH_EARLY_MS - 1_000)
      await go(p, 'GET', '/_console/session', { headers: { cookie } })
      expect(tokenCalls()).toHaveLength(1)
      // Due: two requests at once share one refresh (GitHub rotates both tokens).
      vi.setSystemTime(Date.parse('2026-12-21T09:00:00Z') + 28800_000 - 60_000)
      let release = () => {}
      world.gate = new Promise<void>(ok => { release = ok })
      const a = go(p, 'POST', '/_console/whoami', { body: {}, headers: { cookie } })
      const b = go(p, 'POST', '/_console/act', { body: { action: 'pause', input: {} }, headers: { cookie } })
      await vi.waitFor(() => expect(tokenCalls()).toHaveLength(2))
      release()
      await Promise.all([a, b])
      expect(tokenCalls()).toHaveLength(2)
      expect(Object.fromEntries(form(tokenCalls()[1]))).toEqual({ client_id: CLIENT_ID, client_secret: SECRET, grant_type: 'refresh_token', refresh_token: REFRESH_1 })
      const whoami = calls.filter(c => c.url === `${UPSTREAM}/v1/whoami`).at(-1)!
      expect(whoami.user).toBe(ACCESS_2)
      expect(JSON.parse(whoami.body)).toEqual({ signedInAt: '2026-12-21T09:00:00.000Z' })
      expect(calls.find(c => c.url === `${UPSTREAM}/v1/pause`)?.user).toBe(ACCESS_2)
      expectNoLeak(p)
    } finally { await stop(p) }
  })

  it('with access.fromGitHub on, a read about to go with an ending token refreshes it first, once for reads at once', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-12-21T09:00:00Z'))
    fresh({ tokens: [TOKENS_1, TOKENS_2], rolesOn: true })
    const p = await start()
    try {
      const cookie = await signInWeb(p)
      vi.setSystemTime(Date.parse('2026-12-21T09:00:00Z') + 28800_000 - 60_000)
      calls = []
      await Promise.all(['/v1/status', '/v1/needs-you', '/v1/digest'].map(path => go(p, 'POST', path, { body: {}, headers: { cookie } })))
      expect(tokenCalls()).toHaveLength(1)
      const reads = calls.filter(c => ['/v1/status', '/v1/needs-you', '/v1/digest'].includes(c.url.replace(UPSTREAM, '')))
      expect(reads.map(c => c.user)).toEqual([ACCESS_2, ACCESS_2, ACCESS_2])
      expectNoLeak(p)
    } finally { await stop(p) }
  })

  it.each([['on', true], ['off', false]])('switch %s: GitHub refusing the refresh during a read answers 401, and the read is not sent with no person', async (_name, rolesOn) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    // With the switch off only these name the person, so only these refresh.
    const always = [['POST', '/v1/review/card'], ['GET', '/v1/items/GH-1/visuals'], ['POST', '/_console/sync']] as const
    const whenOn = [['POST', '/v1/status'], ['POST', '/v1/digest'], ['GET', '/v1/items/GH-1/explain.json'], ['POST', '/v1/access/people']] as const
    for (const [method, path] of rolesOn ? [...always, ...whenOn] : always) {
      vi.setSystemTime(Date.parse('2026-12-21T09:00:00Z'))
      fresh({ tokens: [TOKENS_1, { error: 'bad_refresh_token' }], rolesOn })
      const p = await start()
      try {
        const cookie = await signInWeb(p)
        vi.setSystemTime(Date.parse('2026-12-21T09:00:00Z') + 28800_000 - 60_000)
        calls = []
        const r = await go(p, method, path, { ...(method === 'POST' ? { body: {} } : {}), headers: { cookie } })
        expect([path, r.status, JSON.parse(r.body).error.rule]).toEqual([path, 401, 'sign-in-again'])
        expect(tokenCalls()).toHaveLength(1)
        // Only the console's own config read reached the factory.
        expect(calls.filter(c => c.url.startsWith(UPSTREAM)).map(c => [c.url, c.body])).toEqual([[`${UPSTREAM}/v1/config`, '{}']])
      } finally { await stop(p) }
    }
  })

  it('GitHub refusing the refresh token ends the session; GitHub unreachable keeps it for the next try', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-12-21T09:00:00Z'))
    fresh({ tokens: [TOKENS_1, 'down', TOKENS_2] })
    const p = await start()
    try {
      const cookie = await signInWeb(p)
      vi.setSystemTime(Date.parse('2026-12-21T17:00:00Z'))
      expect(JSON.parse((await go(p, 'GET', '/_console/session', { headers: { cookie } })).body).decide).toBe('signed-in')
      expect(JSON.parse((await go(p, 'GET', '/_console/session', { headers: { cookie } })).body).decide).toBe('signed-in')
      expect(tokenCalls()).toHaveLength(3)
    } finally { await stop(p) }

    fresh({ tokens: [TOKENS_1, { error: 'bad_refresh_token' }] })
    const q = await start()
    try {
      const cookie = await signInWeb(q)
      vi.setSystemTime(Date.parse('2026-12-22T09:00:00Z'))
      expect(JSON.parse((await go(q, 'GET', '/_console/session', { headers: { cookie } })).body).decide).toBe('signed-out')
      expect((await go(q, 'POST', '/_console/act', { body: { action: 'pause', input: {} }, headers: { cookie } })).status).toBe(401)
    } finally { await stop(q) }
  })

  it('sign-out revokes the access token (not the grant) with Basic auth, and signs out even when GitHub fails', async () => {
    for (const revoke of [204, 500, 'down'] as const) {
      fresh({ revoke })
      const p = await start()
      try {
        const cookie = await signInWeb(p)
        const out = await go(p, 'POST', '/_console/signout', { body: {}, headers: { cookie } })
        expect(out.status).toBe(200)
        expect(JSON.parse(out.body)).toEqual({ decide: 'signed-out' })
        expect(out.headers['set-cookie']?.[0]).toMatch(/Max-Age=0/)
        const del = calls.filter(c => c.method === 'DELETE')
        expect(del).toHaveLength(1)
        expect(del[0].url).toBe(`${GITHUB_API}/applications/${CLIENT_ID}/token`)
        expect(del[0].auth).toBe(`Basic ${Buffer.from(`${CLIENT_ID}:${SECRET}`).toString('base64')}`)
        expect(JSON.parse(del[0].body)).toEqual({ access_token: ACCESS_1 })
        expect(JSON.parse((await go(p, 'GET', '/_console/session', { headers: { cookie } })).body).decide).toBe('signed-out')
        expectNoLeak(p)
      } finally { await stop(p) }
    }
  })

  it('a sign-out while a refresh runs also revokes the new access token the refresh brings back', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-12-21T09:00:00Z'))
    fresh({ tokens: [TOKENS_1, TOKENS_2] })
    const p = await start()
    try {
      const cookie = await signInWeb(p)
      vi.setSystemTime(Date.parse('2026-12-21T17:00:00Z'))
      let release = () => {}
      world.gate = new Promise<void>(ok => { release = ok })
      const during = go(p, 'POST', '/_console/whoami', { body: {}, headers: { cookie } })
      await vi.waitFor(() => expect(tokenCalls()).toHaveLength(2))
      expect((await go(p, 'POST', '/_console/signout', { body: {}, headers: { cookie } })).status).toBe(200)
      release()
      await during
      await vi.waitFor(() => expect(calls.filter(c => c.method === 'DELETE')).toHaveLength(2))
      expect(calls.filter(c => c.method === 'DELETE').map(c => JSON.parse(c.body).access_token)).toEqual([ACCESS_1, ACCESS_2])
      expect(JSON.parse((await go(p, 'GET', '/_console/session', { headers: { cookie } })).body).decide).toBe('signed-out')
      expectNoLeak(p)
    } finally { await stop(p) }
  })

  it('holds at most 32 sign-ins waiting for GitHub: a new start drops the oldest', async () => {
    fresh()
    const p = await start()
    try {
      const first = await startWeb(p)
      for (let i = 0; i < 32; i++) await startWeb(p)
      const r = await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: first.q.get('state') }, headers: { cookie: first.cookie } })
      expect(r.status).toBe(400)
      expect(tokenCalls()).toHaveLength(0)
      const last = await startWeb(p)
      expect((await go(p, 'POST', '/_console/signin/finish', { body: { code: CODE, state: last.q.get('state') }, headers: { cookie: last.cookie } })).status).toBe(200)
    } finally { await stop(p) }
  })

  it('with the secret present, the device sign-in still works and its sign-out revokes nothing', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh({ tokens: [{ access_token: DEVICE_TOKEN }] })
    const p = await start()
    try {
      const s = await go(p, 'POST', '/_console/signin/start', { body: {} })
      expect(JSON.parse(s.body).userCode).toBe('ABCD-EFGH')
      const done = await go(p, 'POST', '/_console/signin/poll', { body: {}, headers: { cookie: cookieOf(s) } })
      expect(JSON.parse(done.body).state).toBe('signed-in')
      expect(form(tokenCalls()[0]).has('client_secret')).toBe(false)
      await go(p, 'POST', '/_console/signout', { body: {}, headers: { cookie: cookieOf(done) } })
      expect(calls.some(c => c.method === 'DELETE')).toBe(false)
    } finally { await stop(p) }
  })
})
