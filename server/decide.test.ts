import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { request, type IncomingHttpHeaders, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { GH101 } from '../src/fixtures.ts'
import { LIVE_CONFIG } from '../src/fixtures/v1-live.ts'
import { decisionInput, GITHUB_DEVICE_CODE_URL, GITHUB_TOKEN_URL, DEVICE_GRANT, SESSION_MS, SWITCH_WAIT_MS, SYNC_REMOTE_REFUSED } from './decide.ts'
import { ALLOWED_ACTIONS, CONSOLE_KEY_READS, createProxyServer, PERSON_READS } from './proxy.ts'
import type { RemoteAccess } from './remote.ts'

// Planted values, put together at run time so no file holds a whole secret-looking value.
const READ_KEY = ['read', 'key', 'planted', '7a1e'].join('-')
const CONSOLE_KEY = ['console', 'key', 'planted', '93bd'].join('-')
const GH_TOKEN = ['github', 'token', 'planted', '4c0f'].join('-')
const DEVICE_CODE = ['device', 'code', 'planted', '5e2a'].join('-')
const NONCE = 'N'.repeat(21) + '_' + 'n'.repeat(21)
const PLANTED = [READ_KEY, CONSOLE_KEY, GH_TOKEN, DEVICE_CODE, NONCE]
const UPSTREAM = 'http://127.0.0.1:7461'
const KEY = 'GH-101'
const SEEN = { version: GH101.brief.version, sha256: GH101.brief.sha256 }

// The factory's config with the console sign-in set up and the console door open (docs/api/v1-schemas.json).
const CONFIG_ON = { ...LIVE_CONFIG, consoleSignIn: { clientId: 'Iv1.consoletest', kind: 'github-app' }, decisionDoors: { doors: ['cli', 'console'], origin: 'policy' } }

interface Call { url: string; auth: string | undefined; user: string | undefined; body: string }
interface World {
  config: unknown
  /** The HTTP status of the factory's /v1/config answer (200 unless a test sets it). */
  configStatus?: number
  /** Holds the factory's /v1/config answers until it settles; what they say was fixed when they were asked. */
  configHeld?: Promise<void>
  status: unknown
  /** GitHub's answers to the token polls, in order. */
  polls: unknown[]
  decision: { status: number; body: unknown }
  /** The factory answers 401 (rule user-token) to any call carrying a person's token: an ended sign-in, or GitHub down. */
  refuseUser?: boolean
}
let calls: Call[] = []
let world: World

const reply = (body: unknown, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const stub: typeof fetch = async (input, init) => {
  const url = String(input)
  const headers = (init?.headers ?? {}) as Record<string, string>
  calls.push({ url, auth: headers.authorization, user: headers['x-asf-user-token'], body: String(init?.body ?? '') })
  if (world.refuseUser && headers['x-asf-user-token']) {
    return reply({ error: { code: 'unauthorized', message: 'sign in again', rule: 'user-token' } }, 401)
  }
  if (url === GITHUB_DEVICE_CODE_URL) {
    return reply({ device_code: DEVICE_CODE, user_code: 'WDJB-MJHT', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 })
  }
  if (url === GITHUB_TOKEN_URL) return reply(world.polls.shift() ?? { error: 'authorization_pending' })
  if (url === `${UPSTREAM}/v1/config`) {
    const answer = reply(world.config, world.configStatus ?? 200)
    await world.configHeld
    return answer
  }
  if (url === `${UPSTREAM}/v1/status`) return reply(world.status)
  if (url === `${UPSTREAM}/v1/needs-you`) return reply({ items: [], echo: [READ_KEY, CONSOLE_KEY, GH_TOKEN, DEVICE_CODE] })
  return reply(world.decision.body, world.decision.status)
}

let tmp = ''
let n = 0
beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'asf-gui-decide-'))
  await mkdir(join(tmp, 'dist'), { recursive: true })
  await writeFile(join(tmp, 'dist', 'index.html'), '<!doctype html>')
})
afterAll(async () => { await rm(tmp, { recursive: true, force: true }) })
afterEach(() => { vi.useRealTimers() })

function fresh(over: Partial<World> = {}): void {
  calls = []
  world = {
    config: CONFIG_ON,
    status: { ...GH101, decisionNonce: NONCE },
    polls: [{ error: 'authorization_pending' }, { access_token: GH_TOKEN, token_type: 'bearer', scope: '' }],
    decision: { status: 200, body: { key: KEY, runId: '00000000-0000-4000-8000-000000000000', state: 'queued' } },
    ...over,
  }
}

interface Reply { status: number; headers: IncomingHttpHeaders; body: string }
const LOCAL = { host: '127.0.0.1:5174' }
function call(sock: string, method: string, path: string, opts: { body?: unknown; headers?: Record<string, string> } = {}): Promise<Reply> {
  return new Promise((ok, fail) => {
    const headers = { ...LOCAL, ...(method === 'POST' ? { origin: 'http://127.0.0.1:5174', 'content-type': 'application/json' } : {}), ...opts.headers }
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
  verify: async () => 'owner@example.com',
} as unknown as RemoteAccess

interface Proxy { sock: string; logs: string[]; replies: Reply[]; server: Server }
async function start(opts: { token?: string | null; consoleToken?: string | null; remote?: RemoteAccess | null } = {}): Promise<Proxy> {
  const logs: string[] = []
  const server = createProxyServer({
    distDir: join(tmp, 'dist'), token: opts.token === undefined ? READ_KEY : opts.token, consoleToken: opts.consoleToken === undefined ? CONSOLE_KEY : opts.consoleToken,
    consoleTokenFile: '/home/owner/.config/asf/api-token-console', upstream: UPSTREAM, fetch: stub, log: l => logs.push(l), remote: opts.remote ?? null,
  })
  const sock = join(tmp, `d${n++}.sock`)
  await new Promise<void>(ok => server.listen(sock, () => ok()))
  const replies: Reply[] = []
  const p: Proxy = { sock, logs, replies, server }
  return p
}
const stop = (p: Proxy) => new Promise<void>(ok => p.server.close(() => ok()))
async function go(p: Proxy, method: string, path: string, opts: { body?: unknown; headers?: Record<string, string> } = {}): Promise<Reply> {
  const r = await call(p.sock, method, path, opts)
  p.replies.push(r)
  return r
}
const cookieOf = (r: Reply) => (r.headers['set-cookie']?.[0] ?? '').split(';')[0]

/** Drives the device flow to signed-in and returns the session cookie. */
async function signIn(p: Proxy): Promise<string> {
  const s = await go(p, 'POST', '/_console/signin/start', { body: {} })
  expect(s.status).toBe(200)
  const pendingCookie = cookieOf(s)
  const first = await go(p, 'POST', '/_console/signin/poll', { body: {}, headers: { cookie: pendingCookie } })
  expect(JSON.parse(first.body)).toEqual({ state: 'pending' })
  vi.setSystemTime(Date.now() + 5_000)
  const done = await go(p, 'POST', '/_console/signin/poll', { body: {}, headers: { cookie: pendingCookie } })
  expect(JSON.parse(done.body).state).toBe('signed-in')
  return cookieOf(done)
}

describe('sign-in', () => {
  it('shows a device code and GitHub link, reaches signed-in, and the session lasts 8 hours', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-12-14T09:00:00Z'))
    fresh()
    const p = await start()
    try {
      expect(JSON.parse((await go(p, 'GET', '/_console/session')).body)).toEqual({ decide: 'signed-out', decisions: 'on' })
      const s = await go(p, 'POST', '/_console/signin/start', { body: {} })
      expect(JSON.parse(s.body)).toEqual({ userCode: 'WDJB-MJHT', verificationUri: 'https://github.com/login/device', expiresAt: '2026-12-14T09:15:00.000Z', interval: 5 })
      expect(s.headers['set-cookie']?.[0]).toMatch(/^asf_console=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=900$/)
      const device = calls.find(c => c.url === GITHUB_DEVICE_CODE_URL)!
      expect(new URLSearchParams(device.body).get('client_id')).toBe('Iv1.consoletest')
      expect(new URLSearchParams(device.body).has('scope')).toBe(false)

      const pendingCookie = cookieOf(s)
      expect(JSON.parse((await go(p, 'POST', '/_console/signin/poll', { body: {}, headers: { cookie: pendingCookie } })).body)).toEqual({ state: 'pending' })
      // Polling again before the interval has passed does not ask GitHub.
      const asked = calls.filter(c => c.url === GITHUB_TOKEN_URL).length
      expect(JSON.parse((await go(p, 'POST', '/_console/signin/poll', { body: {}, headers: { cookie: pendingCookie } })).body)).toEqual({ state: 'pending' })
      expect(calls.filter(c => c.url === GITHUB_TOKEN_URL)).toHaveLength(asked)
      vi.setSystemTime(Date.now() + 5_000)
      const done = await go(p, 'POST', '/_console/signin/poll', { body: {}, headers: { cookie: pendingCookie } })
      expect(JSON.parse(done.body)).toEqual({ state: 'signed-in', expiresAt: '2026-12-14T17:00:05.000Z' })
      expect(done.headers['set-cookie']?.[0]).toMatch(/; Max-Age=28800$/)
      const cookie = cookieOf(done)
      expect(cookie).not.toBe(pendingCookie)
      const poll = calls.filter(c => c.url === GITHUB_TOKEN_URL).at(-1)!
      expect(new URLSearchParams(poll.body).get('grant_type')).toBe(DEVICE_GRANT)
      expect(JSON.parse((await go(p, 'GET', '/_console/session', { headers: { cookie } })).body))
        .toEqual({ decide: 'signed-in', decisions: 'on', expiresAt: '2026-12-14T17:00:05.000Z' })

      // 8 h and 1 s later the session is gone and a decision is refused.
      vi.setSystemTime(Date.now() + SESSION_MS + 1_000)
      expect(JSON.parse((await go(p, 'GET', '/_console/session', { headers: { cookie } })).body)).toEqual({ decide: 'signed-out', decisions: 'on' })
      const d = await go(p, 'POST', '/_console/decide', { body: { action: 'accept', input: { key: KEY, confirmKey: KEY, ...SEEN }, seen: SEEN }, headers: { cookie } })
      expect(d.status).toBe(401)
      expect(JSON.parse(d.body)).toEqual({ error: 'sign in again' })
    } finally { await stop(p) }
  })

  it('a shorter GitHub token life shortens the session; slow_down widens the poll interval; denied ends the flow', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-12-14T09:00:00Z'))
    fresh({ polls: [{ error: 'slow_down', interval: 10 }, { access_token: GH_TOKEN, expires_in: 3600 }] })
    const p = await start()
    try {
      const pendingCookie = cookieOf(await go(p, 'POST', '/_console/signin/start', { body: {} }))
      const poll = () => go(p, 'POST', '/_console/signin/poll', { body: {}, headers: { cookie: pendingCookie } })
      expect(JSON.parse((await poll()).body)).toEqual({ state: 'pending' })
      vi.setSystemTime(Date.now() + 5_000)
      expect(JSON.parse((await poll()).body)).toEqual({ state: 'pending' })
      expect(calls.filter(c => c.url === GITHUB_TOKEN_URL)).toHaveLength(1)
      vi.setSystemTime(Date.now() + 5_000)
      expect(JSON.parse((await poll()).body)).toEqual({ state: 'signed-in', expiresAt: '2026-12-14T10:00:10.000Z' })
    } finally { await stop(p) }

    fresh({ polls: [{ error: 'access_denied' }] })
    const q = await start()
    try {
      const pendingCookie = cookieOf(await go(q, 'POST', '/_console/signin/start', { body: {} }))
      expect(JSON.parse((await go(q, 'POST', '/_console/signin/poll', { body: {}, headers: { cookie: pendingCookie } })).body)).toEqual({ state: 'denied' })
    } finally { await stop(q) }
  })

  it('sign-out clears the session at once', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const p = await start()
    try {
      const cookie = await signIn(p)
      const out = await go(p, 'POST', '/_console/signout', { body: {}, headers: { cookie } })
      expect(out.headers['set-cookie']?.[0]).toBe('asf_console=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0')
      expect(JSON.parse((await go(p, 'GET', '/_console/session', { headers: { cookie } })).body)).toEqual({ decide: 'signed-out', decisions: 'on' })
    } finally { await stop(p) }
  })

  it('a restarted console server does not know the old session', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const a = await start()
    let cookie = ''
    try {
      cookie = await signIn(a)
      expect(JSON.parse((await go(a, 'GET', '/_console/session', { headers: { cookie } })).body).decide).toBe('signed-in')
    } finally { await stop(a) }
    const b = await start()
    try {
      expect(JSON.parse((await go(b, 'GET', '/_console/session', { headers: { cookie } })).body)).toEqual({ decide: 'signed-out', decisions: 'on' })
      expect((await go(b, 'POST', '/_console/decide', { body: { action: 'cancel', input: { key: KEY }, seen: SEEN }, headers: { cookie } })).status).toBe(401)
    } finally { await stop(b) }
  })
})

describe('off states', () => {
  it.each([
    ['no consoleSignIn in /v1/config', { config: LIVE_CONFIG }, 'no-sign-in'],
  ])('%s: the session is off and sign-in is refused', async (_name, over, code) => {
    fresh(over)
    const p = await start()
    try {
      const s = JSON.parse((await go(p, 'GET', '/_console/session')).body)
      expect(s).toMatchObject({ decide: 'off', code })
      expect(typeof s.reason).toBe('string')
      expect((await go(p, 'POST', '/_console/signin/start', { body: {} })).status).toBe(403)
      expect(calls.some(c => c.url.startsWith('https://github.com/'))).toBe(false)
    } finally { await stop(p) }
  })

  it('reads /v1/config with the read key and reuses it for 15 s', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const p = await start()
    try {
      await go(p, 'GET', '/_console/session')
      await go(p, 'GET', '/_console/session')
      expect(calls.filter(c => c.url.endsWith('/v1/config'))).toHaveLength(1)
      vi.setSystemTime(Date.now() + 15_000)
      await go(p, 'GET', '/_console/session')
      const cfg = calls.filter(c => c.url.endsWith('/v1/config'))
      expect(cfg).toHaveLength(2)
      expect(cfg.every(c => c.auth === `Bearer ${READ_KEY}`)).toBe(true)
    } finally { await stop(p) }
  })

  it('a missing console key keeps the console off and names the path, never a value', async () => {
    fresh()
    const p = await start({ consoleToken: null })
    try {
      const s = JSON.parse((await go(p, 'GET', '/_console/session')).body)
      expect(s.decide).toBe('off')
      expect(s.code).toBe('no-console-key')
      expect(s.reason).toContain('/home/owner/.config/asf/api-token-console')
      expect(s.reason).toContain('--console-token-file')
      expect((await go(p, 'POST', '/_console/signin/start', { body: {} })).status).toBe(403)
    } finally { await stop(p) }
  })

  it.each([
    ['the remote hostname', { host: 'console.example.com', origin: 'https://console.example.com', 'cf-access-jwt-assertion': 'x' }],
    ['a loopback Host carrying cf-ray', { 'cf-ray': '8a1b2c3d', 'cf-access-jwt-assertion': 'x' }],
    ['a loopback Host carrying cf-connecting-ip', { 'cf-connecting-ip': '203.0.113.9', 'cf-access-jwt-assertion': 'x' }],
    // Any cf-* header, not only a known few, makes the request remote.
    ['a loopback Host carrying only cf-ipcountry', { 'cf-ipcountry': 'NL' }],
    ['a loopback Host carrying only cf-visitor', { 'cf-visitor': '{"scheme":"https"}' }],
  ])('a request through %s is remote: off, and sign-in and decide answer 403', async (_name, headers) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const p = await start({ remote: REMOTE })
    try {
      // A live local session exists; its cookie still gets nothing done remotely.
      const cookie = await signIn(p)
      calls = []
      const s = JSON.parse((await go(p, 'GET', '/_console/session', { headers: { ...headers, cookie } })).body)
      expect(s).toEqual({ decide: 'off', decisions: 'off', code: 'remote', reason: 'decisions are only possible on this computer' })
      for (const path of ['/_console/signin/start', '/_console/signin/poll', '/_console/signout']) {
        const r = await go(p, 'POST', path, { body: {}, headers: { ...headers, cookie } })
        expect(r.status).toBe(403)
        expect(JSON.parse(r.body)).toEqual({ error: 'decisions are only possible on this computer' })
      }
      const d = await go(p, 'POST', '/_console/decide', { body: { action: 'cancel', input: { key: KEY }, seen: SEEN }, headers: { ...headers, cookie } })
      expect(d.status).toBe(403)
      expect(JSON.parse(d.body)).toEqual({ error: 'decisions are only possible on this computer' })
      expect(calls).toEqual([])
      // The local session was not signed out by the remote request.
      expect(JSON.parse((await go(p, 'GET', '/_console/session', { headers: { cookie } })).body).decide).toBe('signed-in')
    } finally { await stop(p) }
  })
})

describe('decisions', () => {
  const decide = (p: Proxy, cookie: string, body: unknown) => go(p, 'POST', '/_console/decide', { body, headers: { cookie } })

  it('accept: reads status with the console key, sends version, sha256, nonce, token and signedInAt with the console key', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-12-14T09:00:00Z'))
    fresh()
    const p = await start()
    try {
      const cookie = await signIn(p)
      calls = []
      // The panel's own reads go through the existing proxy, locally with the console key, and lose the nonce.
      const read = await go(p, 'POST', '/v1/status', { body: { key: KEY } })
      expect(JSON.parse(read.body).decisionNonce).toBeUndefined()
      expect(JSON.parse(read.body).brief.sha256).toBe(GH101.brief.sha256)
      await go(p, 'POST', '/v1/needs-you', { body: {} })
      const r = await decide(p, cookie, { action: 'accept', input: { key: KEY, confirmKey: KEY, ...SEEN }, seen: SEEN })
      expect(r.status).toBe(200)
      expect(JSON.parse(r.body)).toEqual(world.decision.body)
      expect(calls.map(c => [c.url.replace(UPSTREAM, ''), c.auth])).toEqual([
        ['/v1/status', `Bearer ${CONSOLE_KEY}`],
        ['/v1/needs-you', `Bearer ${CONSOLE_KEY}`],
        // The sign-in checks again, with a fresh config read with the read key.
        ['/v1/config', `Bearer ${READ_KEY}`],
        ['/v1/status', `Bearer ${CONSOLE_KEY}`],
        ['/v1/accept', `Bearer ${CONSOLE_KEY}`],
      ])
      expect(JSON.parse(calls[3].body)).toEqual({ key: KEY })
      // The decision's own status read names the person, so the nonce is theirs; the panel's reads name nobody (switch off).
      expect(calls.map(c => c.user)).toEqual([undefined, undefined, undefined, GH_TOKEN, undefined])
      expect(JSON.parse(calls[4].body)).toEqual({
        key: KEY, confirmKey: KEY, version: SEEN.version, sha256: SEEN.sha256, userToken: GH_TOKEN, nonce: NONCE, signedInAt: '2026-12-14T09:00:05.000Z',
      })
    } finally { await stop(p) }
  })

  it('answer, adjust and cancel send only their schema fields', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const p = await start()
    try {
      const cookie = await signIn(p)
      const sent = async (action: string, input: unknown) => {
        calls = []
        expect((await decide(p, cookie, { action, input, seen: SEEN })).status).toBe(200)
        const { userToken, nonce, signedInAt, ...rest } = JSON.parse(calls[2].body)
        expect([userToken, nonce, typeof signedInAt]).toEqual([GH_TOKEN, NONCE, 'string'])
        expect(calls[2].url).toBe(`${UPSTREAM}/v1/${action}`)
        return rest
      }
      const answers = [{ n: 1, recommended: true }, { n: 2, text: 'Port 7461' }]
      expect(await sent('answer', { key: KEY, answers })).toEqual({ key: KEY, answers })
      const adjust = { key: KEY, mode: 'accept', confirmKey: KEY, ...SEEN, answers: [{ n: 1, text: 'Build on main' }] }
      expect(await sent('adjust', adjust)).toEqual(adjust)
      expect(await sent('adjust', { key: KEY, mode: 'triage', version: 1, note: 'Split it in two' })).toEqual({ key: KEY, mode: 'triage', version: 1, note: 'Split it in two' })
      expect(await sent('cancel', { key: KEY, reason: 'later' })).toEqual({ key: KEY, reason: 'later' })
      expect(await sent('cancel', { key: KEY })).toEqual({ key: KEY })
    } finally { await stop(p) }
  })

  it.each([
    ['an unknown action', { action: 'merge', input: { key: KEY }, seen: null }],
    ['a token in the input', { action: 'cancel', input: { key: KEY, userToken: 'x' }, seen: null }],
    ['a nonce in the input', { action: 'cancel', input: { key: KEY, nonce: NONCE }, seen: null }],
    ['a bad key', { action: 'cancel', input: { key: 'gh-1' }, seen: null }],
    ['an empty answer', { action: 'answer', input: { key: KEY, answers: [{ n: 1, text: '' }] }, seen: null }],
    ['recommended on adjust', { action: 'adjust', input: { key: KEY, mode: 'accept', confirmKey: KEY, ...SEEN, answers: [{ n: 1, recommended: true }] }, seen: SEEN }],
    ['a long note', { action: 'adjust', input: { key: KEY, mode: 'triage', version: 1, note: 'x'.repeat(2001) }, seen: SEEN }],
    ['an unknown cancel reason', { action: 'cancel', input: { key: KEY, reason: 'bored' }, seen: null }],
    ['a malformed seen', { action: 'cancel', input: { key: KEY }, seen: { version: 1 } }],
  ])('%s gets 400 before any factory call', async (_name, body) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const p = await start()
    try {
      const cookie = await signIn(p)
      calls = []
      expect((await decide(p, cookie, body)).status).toBe(400)
      expect(calls).toEqual([])
    } finally { await stop(p) }
  })

  it.each([
    ['a newer version', { ...GH101.brief, version: 2 }],
    ['another sha256', { ...GH101.brief, sha256: 'b'.repeat(64) }],
  ])('the plan changed (%s): 409 with the new brief and nothing forwarded', async (_name, brief) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh({ status: { ...GH101, brief, decisionNonce: NONCE } })
    const p = await start()
    try {
      const cookie = await signIn(p)
      calls = []
      const r = await decide(p, cookie, { action: 'accept', input: { key: KEY, confirmKey: KEY, ...SEEN }, seen: SEEN })
      expect(r.status).toBe(409)
      expect(JSON.parse(r.body)).toEqual({ error: 'plan changed', brief })
      expect(calls.map(c => c.url)).toEqual([`${UPSTREAM}/v1/config`, `${UPSTREAM}/v1/status`])
    } finally { await stop(p) }
  })

  it('no decisionNonce: 403 with the reason, nothing forwarded', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh({ status: GH101 })
    const p = await start()
    try {
      const cookie = await signIn(p)
      calls = []
      const r = await decide(p, cookie, { action: 'cancel', input: { key: KEY }, seen: SEEN })
      expect(r.status).toBe(403)
      expect(JSON.parse(r.body).error).toContain(KEY)
      expect(calls.map(c => c.url)).toEqual([`${UPSTREAM}/v1/config`, `${UPSTREAM}/v1/status`])
    } finally { await stop(p) }
  })

  it.each([['on', { fromGitHub: true }], ['off', { fromGitHub: false }], ['not reported', undefined]])(
    'the status read names the person with access.fromGitHub %s, for every decision', async (_name, access) => {
      vi.useFakeTimers({ toFake: ['Date'] })
      fresh({ config: { ...CONFIG_ON, access } })
      const p = await start()
      try {
        const cookie = await signIn(p)
        for (const [action, input] of [
          ['answer', { answers: [{ n: 1, text: 'yes' }] }], ['accept', { confirmKey: KEY, ...SEEN }],
          ['adjust', { mode: 'triage', version: SEEN.version, note: 'smaller' }], ['cancel', {}],
        ] as const) {
          calls = []
          const r = await decide(p, cookie, { action, input: { key: KEY, ...input }, seen: SEEN })
          expect(r.status).toBe(200)
          const status = calls.filter(c => c.url === `${UPSTREAM}/v1/status`)
          expect(status.map(c => [c.auth, c.user, c.body])).toEqual([[`Bearer ${CONSOLE_KEY}`, GH_TOKEN, JSON.stringify({ key: KEY })]])
          expect(calls.at(-1)?.url).toBe(`${UPSTREAM}/v1/${action}`)
        }
        for (const text of [...p.logs, ...p.replies.map(x => x.body), ...calls.map(c => c.url)]) expect(text).not.toContain(GH_TOKEN)
      } finally { await stop(p) }
    })

  it('a person token the factory refuses on the status read: its 401 comes back and no decision is sent', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh({ refuseUser: true })
    const p = await start()
    try {
      const cookie = await signIn(p)
      calls = []
      const r = await decide(p, cookie, { action: 'cancel', input: { key: KEY }, seen: SEEN })
      expect(r.status).toBe(401)
      expect(calls.map(c => c.url)).toEqual([`${UPSTREAM}/v1/config`, `${UPSTREAM}/v1/status`])
    } finally { await stop(p) }
  })

  it("passes the factory's refusal through with its status", async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    // The factory's refusal shape: {error: {code, message, rule}}.
    const refusal = { error: { code: 'refused', message: 'Only the owner may accept GH-101.', rule: 'owner-only' } }
    fresh({ decision: { status: 403, body: refusal } })
    const p = await start()
    try {
      const cookie = await signIn(p)
      const r = await decide(p, cookie, { action: 'accept', input: { key: KEY, confirmKey: KEY, ...SEEN }, seen: SEEN })
      expect(r.status).toBe(403)
      expect(JSON.parse(r.body)).toEqual(refusal)
    } finally { await stop(p) }
  })

  it.each([
    ['consoleSignIn removed', { ...CONFIG_ON, consoleSignIn: undefined }, 'the factory has no console sign-in set up'],
    ['the console door closed', { ...CONFIG_ON, decisionDoors: { doors: ['cli'], origin: 'policy' } }, 'the factory takes no decisions from the console'],
  ])('checks the sign-in again before every decision: %s after sign-in gives 403 and nothing is sent', async (_name, config, reason) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const p = await start()
    try {
      const cookie = await signIn(p)
      // Within the 15 s the session check reuses the config, a decision still reads it again.
      world.config = config
      calls = []
      const r = await decide(p, cookie, { action: 'cancel', input: { key: KEY }, seen: SEEN })
      expect(r.status).toBe(403)
      expect(JSON.parse(r.body)).toEqual({ error: reason })
      expect(calls.map(c => c.url)).toEqual([`${UPSTREAM}/v1/config`])
    } finally { await stop(p) }
  })
})

describe('secrets never leave the server', () => {
  it('no response body, Set-Cookie or log line holds a planted key, token, device code or nonce', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const p = await start()
    try {
      const cookie = await signIn(p)
      await go(p, 'GET', '/_console/session', { headers: { cookie } })
      // A successful decision, then a refused one whose factory body echoes every planted value.
      expect((await go(p, 'POST', '/_console/decide', { body: { action: 'cancel', input: { key: KEY }, seen: SEEN }, headers: { cookie } })).status).toBe(200)
      world.decision = { status: 403, body: { error: 'refused', message: `echo ${PLANTED.join(' ')}` } }
      const refused = await go(p, 'POST', '/_console/decide', { body: { action: 'accept', input: { key: KEY, confirmKey: KEY, ...SEEN }, seen: SEEN }, headers: { cookie } })
      expect(refused.status).toBe(403)
      expect(refused.body).toContain('[redacted]')
      // A plan-changed answer whose brief echoes them too.
      world.status = { ...GH101, brief: { ...GH101.brief, version: 2, intent: PLANTED.join(' ') }, decisionNonce: NONCE }
      expect((await go(p, 'POST', '/_console/decide', { body: { action: 'accept', input: { key: KEY, confirmKey: KEY, ...SEEN }, seen: SEEN }, headers: { cookie } })).status).toBe(409)
      // A status read whose body carries decisionNonce, and a read that echoes everything.
      const status = await go(p, 'POST', '/v1/status', { body: { key: KEY } })
      expect(JSON.parse(status.body)).not.toHaveProperty('decisionNonce')
      await go(p, 'POST', '/v1/needs-you', { body: {} })
      await go(p, 'POST', '/_console/signout', { body: {}, headers: { cookie } })

      const out = [
        ...p.replies.flatMap(r => [r.body, ...(r.headers['set-cookie'] ?? []), JSON.stringify(r.headers)]),
        ...p.logs,
      ].join('\n')
      for (const v of PLANTED) expect(out).not.toContain(v)
      for (const l of p.logs) expect(l).toMatch(/^(GET|POST) \/[\w/.-]* \d{3}$/)
    } finally { await stop(p) }
  })
})

describe('decisionInput', () => {
  it('keeps exactly the schema fields of each action', () => {
    expect(decisionInput('accept', { key: KEY, confirmKey: KEY, ...SEEN })).toEqual({ key: KEY, confirmKey: KEY, ...SEEN })
    expect(decisionInput('accept', { key: KEY, confirmKey: KEY, version: 0, sha256: SEEN.sha256 })).toBeNull()
    expect(decisionInput('answer', { key: KEY, answers: Array.from({ length: 6 }, (_, i) => ({ n: (i % 5) + 1, recommended: true })) })).toBeNull()
    expect(decisionInput('adjust', { key: KEY, mode: 'other', version: 1 })).toBeNull()
  })
})

describe('sync', () => {
  const syncs = () => calls.filter(c => c.url === `${UPSTREAM}/v1/config` && c.body.includes('refresh'))

  it('asks the factory to refresh with the console key, and with the signed-in person\'s token when there is one', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const p = await start()
    try {
      const out = await go(p, 'POST', '/_console/sync', { body: {} })
      expect(out.status).toBe(200)
      expect(JSON.parse(out.body)).toEqual({ synced: true, appliedCommit: LIVE_CONFIG.appliedCommit, apps: LIVE_CONFIG.apps.length })
      expect(syncs()).toEqual([{ url: `${UPSTREAM}/v1/config`, auth: `Bearer ${CONSOLE_KEY}`, user: undefined, body: '{"refresh":true}' }])

      const cookie = await signIn(p)
      calls = []
      await go(p, 'POST', '/_console/sync', { body: {}, headers: { cookie } })
      expect(syncs().map(c => [c.auth, c.user])).toEqual([[`Bearer ${CONSOLE_KEY}`, GH_TOKEN]])
      for (const r of p.replies) for (const v of PLANTED) expect(r.body).not.toContain(v)
      for (const l of p.logs) for (const v of PLANTED) expect(l).not.toContain(v)
    } finally { await stop(p) }
  })

  it('says refused when the factory refuses (an older console door), without passing its answer on', async () => {
    fresh({ config: { error: { code: 'door', message: `the console door does not hold config ${CONSOLE_KEY}` } }, configStatus: 403 })
    const p = await start()
    try {
      const out = await go(p, 'POST', '/_console/sync', { body: {} })
      expect(out.status).toBe(200)
      expect(JSON.parse(out.body)).toEqual({ synced: false, refused: true, status: 403 })
    } finally { await stop(p) }
  })

  it('without a console key it is refused and the factory is not asked', async () => {
    fresh()
    const p = await start({ consoleToken: null })
    try {
      const out = JSON.parse((await go(p, 'POST', '/_console/sync', { body: {} })).body)
      expect(out).toMatchObject({ synced: false, refused: true })
      expect(syncs()).toEqual([])
    } finally { await stop(p) }
  })

  it.each([
    ['the remote hostname', { host: 'console.example.com', origin: 'https://console.example.com', 'cf-access-jwt-assertion': 'x' }],
    ['a Cloudflare header on a loopback host', { 'cf-ray': '1' }],
  ])('a request through %s is refused with 403 and the factory is not asked', async (_name, headers) => {
    fresh()
    const p = await start({ remote: REMOTE })
    try {
      const out = await go(p, 'POST', '/_console/sync', { body: {}, headers })
      expect(out.status).toBe(403)
      expect(syncs()).toEqual([])
      expect(JSON.parse(out.body).error).toBe(SYNC_REMOTE_REFUSED)
    } finally { await stop(p) }
  })

  it('a /v1/config read that asks for refresh is refused; a plain read is forwarded with the read key', async () => {
    fresh()
    const p = await start()
    try {
      for (const body of [{ refresh: true }, { refresh: 'yes' }]) {
        const out = await go(p, 'POST', '/v1/config', { body })
        expect(out.status).toBe(403)
      }
      expect(syncs()).toEqual([])
      expect((await go(p, 'POST', '/v1/config', { body: {} })).status).toBe(200)
      expect((await go(p, 'POST', '/v1/config', { body: { refresh: false } })).status).toBe(200)
      expect(calls.filter(c => c.url === `${UPSTREAM}/v1/config`).map(c => c.auth)).toEqual([`Bearer ${READ_KEY}`, `Bearer ${READ_KEY}`])
    } finally { await stop(p) }
  })
})

describe('the access reads (Security & access) follow access.fromGitHub; with it on, only with a person', () => {
  const ACCESS = ['/v1/access/people', '/v1/access/checks', '/v1/access/decisions']
  const sent = () => calls.filter(c => c.url.startsWith(`${UPSTREAM}/v1/access/`)).map(c => ({ path: c.url.slice(UPSTREAM.length), auth: c.auth, user: c.user }))
  const github = () => calls.filter(c => c.url.startsWith('https://github.com/') || c.url.startsWith('https://api.github.com/'))
  // A factory that echoes every key and token back: none of them may reach the browser.
  const KEYS = [READ_KEY, CONSOLE_KEY, GH_TOKEN, DEVICE_CODE]
  const echo = { status: 200, body: { echo: KEYS } }
  const SWITCH_ON = { ...CONFIG_ON, access: { fromGitHub: true } }
  const refusal = (r: Reply) => (JSON.parse(r.body) as { error: { code: string; rule: string } }).error

  it('switch on, on this computer, signed in: the console key with the person\'s GitHub token in the header; the answer is redacted', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh({ decision: echo, config: SWITCH_ON })
    const p = await start()
    try {
      const cookie = await signIn(p)
      calls = []
      for (const path of ACCESS) {
        const r = await go(p, 'POST', path, { body: {}, headers: { cookie } })
        expect(r.status).toBe(200)
        for (const v of KEYS) expect(r.body).not.toContain(v)
      }
      expect(sent()).toEqual(ACCESS.map(path => ({ path, auth: `Bearer ${CONSOLE_KEY}`, user: GH_TOKEN })))
      expect(p.logs.join('\n')).not.toContain(GH_TOKEN)
    } finally { await stop(p) }
  })

  it('switch off, signed in: the read key alone, no person and no GitHub call, as every read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const p = await start()
    try {
      const cookie = await signIn(p)
      calls = []
      for (const path of ACCESS) expect((await go(p, 'POST', path, { body: {}, headers: { cookie } })).status).toBe(200)
      expect(sent()).toEqual(ACCESS.map(path => ({ path, auth: `Bearer ${READ_KEY}`, user: undefined })))
      expect(calls.every(c => c.user === undefined)).toBe(true)
      expect(github()).toEqual([])
    } finally { await stop(p) }
  })

  it('switch off, not signed in or remote: the read key alone, the body as sent', async () => {
    fresh()
    const p = await start({ remote: REMOTE })
    try {
      for (const path of ACCESS) expect((await go(p, 'POST', path, { body: { limit: 5 } })).status).toBe(200)
      const remote = { host: 'console.example.com', origin: 'https://console.example.com', 'cf-access-jwt-assertion': 'x' }
      expect((await go(p, 'POST', '/v1/access/people', { body: {}, headers: remote })).status).toBe(200)
      expect(sent()).toEqual([...ACCESS, '/v1/access/people'].map(path => ({ path, auth: `Bearer ${READ_KEY}`, user: undefined })))
      expect(calls.filter(c => c.url.includes('/v1/access/')).map(c => c.body).slice(0, 3)).toEqual(ACCESS.map(() => '{"limit":5}'))
    } finally { await stop(p) }
  })

  it('switch on, not signed in: the console refuses (sign-in-again) and nothing reaches the factory', async () => {
    fresh({ config: SWITCH_ON })
    const p = await start()
    try {
      for (const path of ACCESS) {
        const r = await go(p, 'POST', path, { body: {} })
        expect(r.status).toBe(422)
        expect(refusal(r)).toMatchObject({ code: 'refused', rule: 'sign-in-again' })
      }
      expect(sent()).toEqual([])
    } finally { await stop(p) }
  })

  it('switch on, no console key: refused, even for a session cookie', async () => {
    fresh({ config: SWITCH_ON })
    const p = await start({ consoleToken: null })
    try {
      const r = await go(p, 'POST', '/v1/access/people', { body: {}, headers: { cookie: 'asf_console=made-up' } })
      expect([r.status, refusal(r).rule]).toEqual([422, 'sign-in-again'])
      expect(sent()).toEqual([])
    } finally { await stop(p) }
  })

  it('switch on, a remote request carrying a local session\'s cookie: refused, no person and no read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh({ config: SWITCH_ON })
    const p = await start({ remote: REMOTE })
    try {
      const cookie = await signIn(p)
      calls = []
      const remote = { host: 'console.example.com', origin: 'https://console.example.com', 'cf-access-jwt-assertion': 'x', cookie }
      const r = await go(p, 'POST', '/v1/access/people', { body: {}, headers: remote })
      expect([r.status, refusal(r).rule]).toEqual([422, 'sign-in-again'])
      expect(sent()).toEqual([])
    } finally { await stop(p) }
  })

  for (const [name, consoleToken] of [['distinct keys', CONSOLE_KEY], ['the default single key', READ_KEY]] as const) {
    it(`switch on, a 401 to the person's read (${name}): passed through as it is, never asked again with no person`, async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      fresh({ config: SWITCH_ON, refuseUser: true })
      const p = await start({ consoleToken })
      try {
        const cookie = await signIn(p)
        calls = []
        const r = await go(p, 'POST', '/v1/access/checks', { body: {}, headers: { cookie } })
        expect([r.status, refusal(r).rule]).toEqual([401, 'user-token'])
        expect(sent()).toEqual([{ path: '/v1/access/checks', auth: `Bearer ${consoleToken}`, user: GH_TOKEN }])
      } finally { await stop(p) }
    })
  }

  it('the switch cannot be read: refused (unavailable), nothing forwarded', async () => {
    fresh({ configStatus: 500 })
    const p = await start()
    try {
      const r = await go(p, 'POST', '/v1/access/people', { body: {} })
      expect([r.status, refusal(r).code]).toEqual([503, 'unavailable'])
      expect(sent()).toEqual([])
    } finally { await stop(p) }
  })

  it('no read key: the usual "no factory API token" 503, not a config failure, and nothing is asked', async () => {
    fresh({ config: SWITCH_ON })
    const p = await start({ token: null })
    try {
      const r = await go(p, 'POST', '/v1/access/people', { body: {} })
      expect(r.status).toBe(503)
      expect(JSON.parse(r.body)).toEqual({ error: 'no factory API token on this machine' })
      expect(calls).toEqual([])
    } finally { await stop(p) }
  })
})

describe('with access.fromGitHub on, no other read leaves the console with no person', () => {
  const EXPLAIN = `/v1/items/${KEY}/explain.json`
  const VISUALS = `/v1/items/${KEY}/visuals`
  const SYNC = '/_console/sync'
  const OTHER = [...[...ALLOWED_ACTIONS].filter(a => !PERSON_READS.has(a)), EXPLAIN]
  /** Every read that must name a person while the switch is on: all but /v1/config. */
  const NAMED = [...OTHER.filter(p => p !== '/v1/config'), ...PERSON_READS, VISUALS, SYNC]
  const KEYS = [READ_KEY, CONSOLE_KEY, GH_TOKEN, DEVICE_CODE]
  const config = (access?: { fromGitHub: boolean }) => ({ ...CONFIG_ON, access })
  const ON = config({ fromGitHub: true })
  const OFF = config({ fromGitHub: false })
  const BODY = '{"app":"shop"}'
  const isGet = (path: string) => path === EXPLAIN || path === VISUALS
  const read = (p: Proxy, path: string, cookie: string | null, headers: Record<string, string> = {}) => {
    const h = { ...headers, ...(cookie ? { cookie } : {}) }
    return isGet(path) ? go(p, 'GET', path, { headers: h }) : go(p, 'POST', path, { body: { app: 'shop' }, headers: h })
  }
  /** What reached the factory for the browser's reads: the console's own switch read has the body {}. */
  const sent = () => calls.filter(c => c.body !== '{}').map(c => ({ path: c.url.replace(UPSTREAM, ''), auth: c.auth, user: c.user, body: c.body }))
  const switchReads = () => calls.filter(c => c.url === `${UPSTREAM}/v1/config` && c.body === '{}')
  /** Each read as it goes with the switch off: the console key for the local item reads, else the read key. */
  const asBefore = (local: boolean) => OTHER.map(path => ({
    path, auth: `Bearer ${local && CONSOLE_KEY_READS.has(path) ? CONSOLE_KEY : READ_KEY}`, user: undefined, body: path === EXPLAIN ? '' : BODY,
  }))
  const echo = { status: 200, body: { echo: KEYS } }
  const REMOTE_HEADERS = { host: 'console.example.com', origin: 'https://console.example.com', 'cf-access-jwt-assertion': 'x' }
  const ruleOf = (r: Reply) => [r.status, (JSON.parse(r.body) as { error?: { code?: string; rule?: string } }).error?.code, (JSON.parse(r.body) as { error?: { rule?: string } }).error?.rule]
  const REFUSED = [422, 'refused', 'sign-in-again']
  const ENDED = [401, 'unauthorized', 'sign-in-again']
  /** The cached config read is over. */
  const later = () => { vi.setSystemTime(Date.now() + 15_000) }
  const held = () => {
    let release = () => {}
    world.configHeld = new Promise<void>(ok => { release = ok })
    return () => { world.configHeld = undefined; release() }
  }
  const run = async (over: Partial<World>, opts: Parameters<typeof start>[0], fn: (p: Proxy) => Promise<void>) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh(over)
    const p = await start(opts)
    try { await fn(p) } finally { await stop(p) }
  }

  it('on, signed in: the console key and the person, in the header only; one switch read for all of them', () => run({ config: ON, decision: echo }, {}, async p => {
    const cookie = await signIn(p)
    later()
    calls = []
    await Promise.all(OTHER.map(async path => expect((await read(p, path, cookie)).status).toBe(200)))
    const byPath = (a: { path: string }, b: { path: string }) => a.path.localeCompare(b.path)
    expect(sent().sort(byPath)).toEqual(asBefore(true).map(c => ({ ...c, auth: `Bearer ${CONSOLE_KEY}`, user: GH_TOKEN })).sort(byPath))
    // The switch itself is read with the read key and names nobody.
    expect(switchReads().map(c => [c.auth, c.user])).toEqual([[`Bearer ${READ_KEY}`, undefined]])
    for (const text of [...p.logs, ...p.replies.flatMap(r => [r.body, JSON.stringify(r.headers)]), ...calls.map(c => c.url)]) {
      for (const v of KEYS) expect(text).not.toContain(v)
    }
  }))

  it.each([['off', OFF], ['not reported', config()]])('%s: every read goes as before, with no person, signed in, signed out or remote', (_name, cfg) => run({ config: cfg }, { remote: REMOTE }, async p => {
    const cookie = await signIn(p)
    for (const [c, headers, local] of [[cookie, {}, true], [null, {}, true], [cookie, REMOTE_HEADERS, false], [null, REMOTE_HEADERS, false]] as const) {
      calls = []
      for (const path of OTHER) await read(p, path, c, headers)
      expect(sent()).toEqual(asBefore(local))
      expect(calls.every(x => x.user === undefined && x.url.startsWith(UPSTREAM))).toBe(true)
    }
    // Visuals and Sync go too: the person when there is one, else nobody.
    for (const [c, user] of [[cookie, GH_TOKEN], [null, undefined]] as const) {
      calls = []
      await read(p, VISUALS, c)
      expect(sent().map(x => [x.path, x.auth, x.user])).toEqual([[VISUALS, `Bearer ${CONSOLE_KEY}`, user]])
      calls = []
      expect((await read(p, SYNC, c)).status).toBe(200)
      expect(calls.filter(x => x.body.includes('refresh')).map(x => [x.auth, x.user])).toEqual([[`Bearer ${CONSOLE_KEY}`, user]])
    }
  }))

  it('on, nobody signed in: every read is refused here, visuals, explain and Sync too; only /v1/config goes', () => run({ config: ON }, {}, async p => {
    for (const cookie of [null, 'asf_console=made-up']) {
      later()
      calls = []
      for (const path of NAMED) expect([path, ...ruleOf(await read(p, path, cookie))]).toEqual([path, ...REFUSED])
      expect(calls).toEqual(switchReads())
      expect((await read(p, '/v1/config', cookie)).status).toBe(200)
      expect(sent()).toEqual([{ path: '/v1/config', auth: `Bearer ${READ_KEY}`, user: undefined, body: BODY }])
    }
    // Signing in still works from here.
    expect(JSON.parse((await go(p, 'GET', '/_console/session')).body).decide).toBe('signed-out')
    const cookie = await signIn(p)
    expect((await read(p, '/v1/digest', cookie)).status).toBe(200)
  }))

  it('on, no console key: nobody can sign in, so every read is refused', () => run({ config: ON }, { consoleToken: null }, async p => {
    for (const path of NAMED.filter(x => x !== VISUALS && x !== SYNC)) expect(ruleOf(await read(p, path, null))).toEqual(REFUSED)
    expect(calls).toEqual(switchReads())
  }))

  it("on, a remote viewer, with or without a local session's cookie: refused; visuals and Sync stay 403", () => run({ config: ON }, { remote: REMOTE }, async p => {
    const cookie = await signIn(p)
    for (const c of [cookie, null]) {
      calls = []
      for (const path of NAMED) {
        const r = await read(p, path, c, REMOTE_HEADERS)
        if (path === VISUALS || path === SYNC) expect(r.status).toBe(403)
        else expect([path, ...ruleOf(r)]).toEqual([path, ...REFUSED])
      }
      expect(sent()).toEqual([])
      expect(calls.every(x => x.user === undefined)).toBe(true)
    }
  }))

  it.each([['on', ON], ['off', OFF]])('switch %s, signed out while the switch is being read: 401, and nothing is sent', (_name, cfg) => run({ config: cfg }, {}, async p => {
    for (const path of [...NAMED, '/v1/config']) {
      const cookie = await signIn(p)
      later()
      calls = []
      const release = held()
      const reading = read(p, path, cookie)
      await vi.waitFor(() => expect(switchReads()).toHaveLength(1))
      expect((await go(p, 'POST', '/_console/signout', { body: {}, headers: { cookie } })).status).toBe(200)
      release()
      expect([path, ...ruleOf(await reading)]).toEqual([path, ...ENDED])
      expect(calls).toEqual(switchReads())
      world.polls = [{ error: 'authorization_pending' }, { access_token: GH_TOKEN }]
    }
  }))

  it('a read that arrived signed in and was signed out before its body ended: 401, and nothing is sent', () => run({ config: OFF }, {}, async p => {
    const cookie = await signIn(p)
    calls = []
    const status = await new Promise<number | undefined>((ok, fail) => {
      const req = request({ socketPath: p.sock, method: 'POST', path: '/v1/digest', headers: { ...LOCAL, origin: 'http://127.0.0.1:5174', 'content-type': 'application/json', cookie } }, res => { res.resume(); ok(res.statusCode) })
      req.on('error', fail)
      req.write('{')
      // The sign-out answers on another connection only after the first request's headers were handled.
      setTimeout(() => { void go(p, 'POST', '/_console/signout', { body: {}, headers: { cookie } }).then(() => req.end('}')) }, 50)
    })
    expect(status).toBe(401)
    expect(calls).toEqual(switchReads())
  }))

  it("on, a 401 to the person's read comes back as it is, never asked again with no person; whoami then ends the sign-in", () => run({ config: ON, refuseUser: true }, {}, async p => {
    const cookie = await signIn(p)
    for (const path of ['/v1/status', '/v1/history', '/v1/digest', EXPLAIN, VISUALS]) {
      calls = []
      expect((await read(p, path, cookie)).status).toBe(401)
      expect(sent().map(c => [c.path, c.user])).toEqual([[path, GH_TOKEN]])
    }
    const who = await go(p, 'POST', '/_console/whoami', { body: {}, headers: { cookie } })
    expect(JSON.parse(who.body)).toEqual({ viewer: 'signed-out' })
    calls = []
    expect(ruleOf(await read(p, '/v1/digest', cookie))).toEqual(REFUSED)
    expect(sent()).toEqual([])
  }))

  it('the config cannot be read, last known on: named or refused, as on, until it says off', () => run({ config: ON }, {}, async p => {
    const cookie = await signIn(p)
    await read(p, '/v1/digest', cookie)
    world.configStatus = 500
    later()
    calls = []
    await read(p, '/v1/digest', cookie)
    await read(p, '/v1/access/people', cookie)
    expect(switchReads()).toHaveLength(1)
    expect(sent().map(c => [c.path, c.user])).toEqual([['/v1/digest', GH_TOKEN], ['/v1/access/people', GH_TOKEN]])
    calls = []
    for (const path of NAMED) expect(ruleOf(await read(p, path, null))).toEqual(REFUSED)
    expect(sent()).toEqual([])
    // Readable again and off: as before.
    world.configStatus = 200
    world.config = OFF
    later()
    calls = []
    await read(p, '/v1/digest', cookie)
    expect(sent().map(c => [c.auth, c.user])).toEqual([[`Bearer ${READ_KEY}`, undefined]])
  }))

  it('the factory answers with no config applied (a restart): last known on stays on; off or never known, it is off', async () => {
    // What it says then: no runner, no lanes, no access.
    const NONE = { ...CONFIG_ON, runner: null, lanes: null, access: undefined }
    await run({ config: ON }, {}, async p => {
      const cookie = await signIn(p)
      await read(p, '/v1/digest', cookie)
      world.config = NONE
      // Twice: what is kept from the first such answer still counts for the second.
      for (let i = 0; i < 2; i++) {
        later()
        calls = []
        expect((await read(p, '/v1/digest', cookie)).status).toBe(200)
        for (const path of NAMED) expect(ruleOf(await read(p, path, null))).toEqual(REFUSED)
        expect(switchReads()).toHaveLength(1)
        expect(sent().map(c => [c.path, c.user])).toEqual([['/v1/digest', GH_TOKEN]])
      }
      // Applied again, and off: off.
      world.config = OFF
      later()
      calls = []
      await read(p, '/v1/digest', cookie)
      expect(sent().map(c => c.user)).toEqual([undefined])
    })
    for (const before of [OFF, NONE]) {
      await run({ config: before }, {}, async p => {
        await read(p, '/v1/digest', null)
        world.config = NONE
        later()
        expect((await read(p, '/v1/digest', null)).status).toBe(200)
      })
    }
  })

  it.each([['never read', null], ['last known off', OFF]])('the config cannot be read, %s: reads go as before, not refused (the access reads are 503)', (_name, before) => run({ config: before ?? ON, configStatus: before ? 200 : 500 }, {}, async p => {
    if (before) {
      await read(p, '/v1/digest', null)
      world.config = ON
      world.configStatus = 500
      later()
    }
    calls = []
    expect((await read(p, '/v1/digest', null)).status).toBe(200)
    expect(sent().map(c => [c.auth, c.user])).toEqual([[`Bearer ${READ_KEY}`, undefined]])
    expect((await read(p, '/v1/access/people', null)).status).toBe(503)
  }))

  it('a config read that does not answer holds a read for SWITCH_WAIT_MS at most: last known on, named or refused; never known, as before', async () => {
    await run({ config: ON }, {}, async p => {
      const cookie = await signIn(p)
      await read(p, '/v1/digest', cookie)
      later()
      calls = []
      const release = held()
      const from = performance.now()
      const [named, refused] = await Promise.all([read(p, '/v1/digest', cookie), read(p, '/v1/status', null)])
      expect(performance.now() - from).toBeLessThan(SWITCH_WAIT_MS + 1_500)
      expect([named.status, ruleOf(refused)]).toEqual([200, REFUSED])
      expect(sent().map(c => [c.path, c.user])).toEqual([['/v1/digest', GH_TOKEN]])
      release()
    })
    await run({ config: OFF }, {}, async p => {
      const release = held()
      // An access read is not sent while the switch is unknown, so it waits for the answer itself.
      const people = read(p, '/v1/access/people', null)
      expect((await read(p, '/v1/digest', null)).status).toBe(200)
      expect(sent().map(c => [c.path, c.user])).toEqual([['/v1/digest', undefined]])
      release()
      expect((await people).status).toBe(200)
    })
  }, 15_000)

  it('an older config read that answers after a newer one does not replace what it said', () => run({ config: OFF }, {}, async p => {
    const cookie = await signIn(p)
    later()
    calls = []
    // The older read says off, and is held.
    const release = held()
    const waiting = read(p, '/v1/digest', cookie)
    await vi.waitFor(() => expect(switchReads().length).toBe(1))
    // A decision reads the config afresh meanwhile: on.
    world.configHeld = undefined
    world.config = ON
    expect((await go(p, 'POST', '/_console/decide', { body: { action: 'cancel', input: { key: KEY }, seen: SEEN }, headers: { cookie } })).status).toBe(200)
    calls = []
    release()
    expect((await waiting).status).toBe(200)
    expect(sent().map(c => [c.path, c.user])).toEqual([['/v1/digest', GH_TOKEN]])
    // What was last known is still on once the config cannot be read.
    world.configStatus = 500
    later()
    expect(ruleOf(await read(p, '/v1/digest', null))).toEqual(REFUSED)
  }))

  it('a Sync that turns the switch on counts for the next read, not 15 s later', () => run({ config: OFF }, {}, async p => {
    expect((await read(p, '/v1/digest', null)).status).toBe(200)
    world.config = ON
    expect((await read(p, SYNC, null)).status).toBe(200)
    expect(ruleOf(await read(p, '/v1/digest', null))).toEqual(REFUSED)
  }))

  it('another person signing in with the same browser gets reads in their own name', () => run({ config: ON }, {}, async p => {
    const first = await signIn(p)
    await go(p, 'POST', '/_console/signout', { body: {}, headers: { cookie: first } })
    const OTHER_TOKEN = ['github', 'token', 'second', '9d2e'].join('-')
    world.polls = [{ error: 'authorization_pending' }, { access_token: OTHER_TOKEN }]
    const second = await signIn(p)
    calls = []
    await read(p, '/v1/digest', second)
    expect(ruleOf(await read(p, '/v1/digest', first))).toEqual(REFUSED)
    expect(sent().map(c => c.user)).toEqual([OTHER_TOKEN])
  }))
})
