// The console server's Inbox routes (PRD specs/inbox/prd.md §8.2): the history forward, local reads with the
// console key, POST /_console/whoami, POST /_console/act, the gate split and the questions check before an answer.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { request, type IncomingHttpHeaders, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { HistoryView, WhoamiView } from '../src/api.ts'
import { questionsDigest } from '../src/decide.ts'
import { GH98 } from '../src/fixtures.ts'
import { LIVE_CONFIG } from '../src/fixtures/v1-live.ts'
import { actInput, ACT_ACTIONS, ACT_REMOTE_REFUSED, REQUEST_DESIGN_MAX_BYTES, REQUEST_TEXT_MAX, GITHUB_DEVICE_CODE_URL, GITHUB_TOKEN_URL, questionsSha256, SESSION_MS, seenInput, WHOAMI_CACHE_MS } from './decide.ts'
import { createProxyServer } from './proxy.ts'
import type { RemoteAccess } from './remote.ts'

// Planted values, put together at run time so no file holds a whole secret-looking value.
const READ_KEY = ['read', 'key', 'planted', '61c4'].join('-')
const CONSOLE_KEY = ['console', 'key', 'planted', '0b7e'].join('-')
const GH_TOKEN = ['github', 'token', 'planted', 'd29a'].join('-')
const DEVICE_CODE = ['device', 'code', 'planted', '8f13'].join('-')
const NONCE = 'Q'.repeat(21) + '_' + 'q'.repeat(21)
const PLANTED = [READ_KEY, CONSOLE_KEY, GH_TOKEN, DEVICE_CODE, NONCE]
/** What the server holds after a sign-in: both keys, the GitHub token and the used device code. */
const HELD = [READ_KEY, CONSOLE_KEY, GH_TOKEN, DEVICE_CODE]
const UPSTREAM = 'http://127.0.0.1:7461'
const KEY = 'GH-98'

// The factory's config with the console sign-in set up and the console door open (docs/api/v1-schemas.json).
const SIGN_IN = { clientId: 'Iv1.consoletest', kind: 'github-app' }
const CONFIG_ON = { ...LIVE_CONFIG, consoleSignIn: SIGN_IN, decisionDoors: { doors: ['cli', 'console'], origin: 'policy' } }
const CONFIG_DOOR_OFF = { ...LIVE_CONFIG, consoleSignIn: SIGN_IN, decisionDoors: { doors: ['cli'], origin: 'policy' } }

// GH-98 parked on two questions (ItemRun in the status schema: `questions` are {n, text, recommended}).
const QUESTIONS = [
  { n: 1, text: 'Should the vendor folder hold the upstream LICENSE too?', recommended: 'Yes' },
  { n: 2, text: 'Which port should the validator test against?', recommended: '7461' },
]
const PARKED = { ...GH98, run: { ...GH98.run, state: 'waiting', waitKind: 'answer', questions: QUESTIONS } }
const PLAN = { version: GH98.brief.version, sha256: GH98.brief.sha256 }

const WHOAMI_BUILD = {
  login: 'octo-builder', level: 'build', owner: false, canDecide: false, canAct: true,
  signInFreshUntil: '2026-12-14T17:00:05.000Z', decisionDoors: ['cli', 'console'],
} satisfies WhoamiView
const WHOAMI_OWNER = { login: null, level: null, owner: true, canDecide: true, canAct: true, decisionDoors: ['cli', 'console'] } satisfies WhoamiView
const HISTORY = {
  items: [{ key: 'GH-90', app: 'factory', title: null, state: 'merged', reason: null, actor: 'service', at: '2026-12-10T10:00:00.000Z', prUrl: 'https://github.com/o/r/pull/90' }],
  next: null,
} satisfies HistoryView

interface Call { url: string; auth: string | undefined; user: string | undefined; body: string }
interface World {
  config: unknown
  status: unknown
  whoami: { status: number; body: unknown } | 'throw'
  act: { status: number; body: unknown } | 'throw'
  /** The factory no longer takes the console key: its reads answer 401. */
  consoleKeyRefused?: boolean
  /** Runs while the factory answers /v1/whoami, before the answer comes back. */
  duringWhoami?: () => Promise<void>
  /** What /v1/needs-you answers, instead of the default echo. */
  needs?: unknown
}
let calls: Call[] = []
let world: World

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const stub: typeof fetch = async (input, init) => {
  const url = String(input)
  const headers = (init?.headers ?? {}) as Record<string, string>
  calls.push({ url, auth: headers.authorization, user: headers['x-asf-user-token'], body: String(init?.body ?? '') })
  if (url === GITHUB_DEVICE_CODE_URL) {
    return reply({ device_code: DEVICE_CODE, user_code: 'WDJB-MJHT', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 })
  }
  if (url === GITHUB_TOKEN_URL) return reply({ access_token: GH_TOKEN, token_type: 'bearer', scope: '' })
  if (url === `${UPSTREAM}/v1/config`) return reply(world.config)
  if (world.consoleKeyRefused && headers.authorization === `Bearer ${CONSOLE_KEY}` && url.startsWith(UPSTREAM)) {
    return reply({ error: { code: 'unauthorized', message: 'missing or bad API token' } }, 401)
  }
  if (url === `${UPSTREAM}/v1/status`) return reply(world.status)
  if (url === `${UPSTREAM}/v1/needs-you`) return reply(world.needs ?? { items: [], echo: [READ_KEY, CONSOLE_KEY] })
  if (url === `${UPSTREAM}/v1/history`) return reply(HISTORY)
  if (url === `${UPSTREAM}/v1/whoami` && world.duringWhoami) {
    const during = world.duringWhoami
    world.duringWhoami = undefined
    await during()
  }
  const answer = url === `${UPSTREAM}/v1/whoami` ? world.whoami : world.act
  if (answer === 'throw') throw new DOMException('The operation timed out.', 'TimeoutError')
  return reply(answer.body, answer.status)
}

let tmp = ''
let n = 0
beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'asf-gui-inbox-'))
  await mkdir(join(tmp, 'dist'), { recursive: true })
  await writeFile(join(tmp, 'dist', 'index.html'), '<!doctype html>')
})
afterAll(async () => { await rm(tmp, { recursive: true, force: true }) })
afterEach(() => { vi.useRealTimers() })

function fresh(over: Partial<World> = {}): void {
  calls = []
  world = {
    config: CONFIG_ON,
    status: { ...PARKED, decisionNonce: NONCE },
    whoami: { status: 200, body: WHOAMI_BUILD },
    act: { status: 200, body: { key: KEY, runId: '00000000-0000-4000-8000-000000000000', state: 'queued' } },
    ...over,
  }
}

interface Reply { status: number; headers: IncomingHttpHeaders; body: string }
const LOCAL = { host: '127.0.0.1:5174' }
const REMOTE_HOST = { host: 'console.example.com', origin: 'https://console.example.com', 'cf-access-jwt-assertion': 'x' }
const CF_LOOPBACK = { 'cf-ray': '8a1b2c3d', 'cf-access-jwt-assertion': 'x' }
const REMOTE: RemoteAccess = {
  config: { hostname: 'console.example.com' },
  isRemoteHost: (h: string) => h === 'console.example.com',
  verify: async () => 'owner@example.com',
} as unknown as RemoteAccess

interface Proxy { sock: string; logs: string[]; server: Server }
async function start(opts: { consoleToken?: string | null; remote?: RemoteAccess | null } = {}): Promise<Proxy> {
  const logs: string[] = []
  const server = createProxyServer({
    distDir: join(tmp, 'dist'), token: READ_KEY, consoleToken: opts.consoleToken === undefined ? CONSOLE_KEY : opts.consoleToken,
    consoleTokenFile: '/home/owner/.config/asf/api-token-console', upstream: UPSTREAM, fetch: stub, log: l => logs.push(l), remote: opts.remote ?? REMOTE,
  })
  const sock = join(tmp, `i${n++}.sock`)
  await new Promise<void>(ok => server.listen(sock, () => ok()))
  return { sock, logs, server }
}
const stop = (p: Proxy) => new Promise<void>(ok => p.server.close(() => ok()))
function go(p: Proxy, method: string, path: string, opts: { body?: unknown; headers?: Record<string, string> } = {}): Promise<Reply> {
  return new Promise((ok, fail) => {
    const headers = { ...LOCAL, ...(method === 'POST' ? { origin: 'http://127.0.0.1:5174', 'content-type': 'application/json' } : {}), ...opts.headers }
    const req = request({ socketPath: p.sock, method, path, headers }, res => {
      const chunks: Buffer[] = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => ok({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }))
    })
    req.on('error', fail)
    req.end(opts.body === undefined ? undefined : JSON.stringify(opts.body))
  })
}
const cookieOf = (r: Reply) => (r.headers['set-cookie']?.[0] ?? '').split(';')[0]
const factoryCalls = () => calls.filter(c => c.url.startsWith(UPSTREAM)).map(c => c.url.replace(UPSTREAM, ''))

/** Drives the device flow to signed-in and returns the session cookie. */
async function signIn(p: Proxy): Promise<string> {
  const s = await go(p, 'POST', '/_console/signin/start', { body: {} })
  expect(s.status).toBe(200)
  vi.setSystemTime(Date.now() + 5_000)
  const done = await go(p, 'POST', '/_console/signin/poll', { body: {}, headers: { cookie: cookieOf(s) } })
  expect(JSON.parse(done.body).state).toBe('signed-in')
  return cookieOf(done)
}

const expectNoSecret = (p: Proxy, ...replies: Reply[]) => {
  for (const r of replies) for (const s of PLANTED) expect(r.body + JSON.stringify(r.headers)).not.toContain(s)
  for (const s of PLANTED) expect(p.logs.join('\n')).not.toContain(s)
}

describe('reads', () => {
  /** What was forwarded: the first call is the console's own read of access.fromGitHub, with the read key and no person. */
  const forwarded = () => {
    expect(calls[0]).toEqual({ url: `${UPSTREAM}/v1/config`, auth: `Bearer ${READ_KEY}`, user: undefined, body: '{}' })
    return calls.slice(1)
  }

  it('forwards POST /v1/history with its body', async () => {
    fresh()
    const p = await start()
    try {
      const input = { app: 'factory', states: ['merged', 'taken-back', 'cancelled', 'expired'], limit: 50 }
      const r = await go(p, 'POST', '/v1/history', { body: input })
      expect(r.status).toBe(200)
      expect(JSON.parse(r.body)).toEqual(HISTORY)
      expect(forwarded()).toHaveLength(1)
      expect(forwarded()[0].url).toBe(`${UPSTREAM}/v1/history`)
      expect(JSON.parse(forwarded()[0].body)).toEqual(input)
      expect(forwarded()[0].user).toBeUndefined()
      expect(p.logs).toEqual(['POST /v1/history 200'])
    } finally { await stop(p) }
  })

  it('locally, needs-you, history and status go with the console key; the other reads with the read key', async () => {
    fresh()
    const p = await start()
    try {
      for (const path of ['/v1/needs-you', '/v1/history', '/v1/status', '/v1/config', '/v1/digest']) {
        expect((await go(p, 'POST', path, { body: {} })).status).toBe(200)
      }
      expect(forwarded().map(c => [c.url.replace(UPSTREAM, ''), c.auth])).toEqual([
        ['/v1/needs-you', `Bearer ${CONSOLE_KEY}`],
        ['/v1/history', `Bearer ${CONSOLE_KEY}`],
        ['/v1/status', `Bearer ${CONSOLE_KEY}`],
        ['/v1/config', `Bearer ${READ_KEY}`],
        ['/v1/digest', `Bearer ${READ_KEY}`],
      ])
    } finally { await stop(p) }
  })

  it('a status read with the console key still loses its nonce, and an echoed key is redacted', async () => {
    fresh()
    const p = await start()
    try {
      const s = await go(p, 'POST', '/v1/status', { body: { key: KEY } })
      expect(JSON.parse(s.body).decisionNonce).toBeUndefined()
      expect(JSON.parse(s.body).run.questions).toEqual(QUESTIONS)
      const needs = await go(p, 'POST', '/v1/needs-you', { body: {} })
      expect(JSON.parse(needs.body).echo).toEqual(['[redacted]', '[redacted]'])
      expectNoSecret(p, s, needs)
    } finally { await stop(p) }
  })

  it.each([['the remote hostname', REMOTE_HOST], ['a loopback Host carrying a Cloudflare header', CF_LOOPBACK]])(
    'through %s, needs-you, history and status go with the read key', async (_name, headers) => {
      fresh()
      const p = await start()
      try {
        for (const path of ['/v1/needs-you', '/v1/history', '/v1/status']) {
          expect((await go(p, 'POST', path, { body: {}, headers })).status).toBe(200)
        }
        expect(forwarded().map(c => c.auth)).toEqual([`Bearer ${READ_KEY}`, `Bearer ${READ_KEY}`, `Bearer ${READ_KEY}`])
      } finally { await stop(p) }
    })

  it.each([['the remote hostname', REMOTE_HOST], ['a loopback Host carrying a Cloudflare header', CF_LOOPBACK]])(
    'through %s, needs-you drops the brief title of agent-raised rows (the CLI door\'s shape); locally it stays', async (_name, headers) => {
      const rows = [{ kind: 'raised', key: 'GH-15', title: 'agent-written title' }, { kind: 'brief', key: 'GH-16', title: 'a brief' }]
      fresh({ needs: { rows, briefsTotal: 1 } })
      const p = await start()
      try {
        const remote = JSON.parse((await go(p, 'POST', '/v1/needs-you', { body: {}, headers })).body)
        expect(remote.rows).toEqual([{ kind: 'raised', key: 'GH-15' }, { kind: 'brief', key: 'GH-16', title: 'a brief' }])
        const local = JSON.parse((await go(p, 'POST', '/v1/needs-you', { body: {}, headers: LOCAL })).body)
        expect(local.rows).toEqual(rows)
      } finally { await stop(p) }
    })

  it.each([['the remote hostname', REMOTE_HOST], ['a loopback Host carrying a Cloudflare header', CF_LOOPBACK]])(
    'through %s, the context file, pipeline, skills, machines, agents and operations reads are forwarded with the read key (on purpose, see docs/security.md)', async (_name, headers) => {
      fresh()
      const p = await start()
      try {
        expect((await go(p, 'POST', '/v1/context/files', { body: { app: 'shop' }, headers })).status).toBe(200)
        expect((await go(p, 'POST', '/v1/context/file', { body: { app: 'shop', scope: 'app', path: 'AGENTS.md' }, headers })).status).toBe(200)
        expect((await go(p, 'POST', '/v1/pipeline', { body: { app: 'shop' }, headers })).status).toBe(200)
        expect((await go(p, 'POST', '/v1/skills', { body: { app: 'shop' }, headers })).status).toBe(200)
        expect((await go(p, 'POST', '/v1/machines', { body: {}, headers })).status).toBe(200)
        expect((await go(p, 'POST', '/v1/agents', { body: { app: 'shop' }, headers })).status).toBe(200)
        expect((await go(p, 'POST', '/v1/operations', { body: {}, headers })).status).toBe(200)
        expect(forwarded().map(c => [c.url.replace(UPSTREAM, ''), c.auth])).toEqual([
          ['/v1/context/files', `Bearer ${READ_KEY}`], ['/v1/context/file', `Bearer ${READ_KEY}`], ['/v1/pipeline', `Bearer ${READ_KEY}`], ['/v1/skills', `Bearer ${READ_KEY}`],
          ['/v1/machines', `Bearer ${READ_KEY}`], ['/v1/agents', `Bearer ${READ_KEY}`], ['/v1/operations', `Bearer ${READ_KEY}`],
        ])
      } finally { await stop(p) }
    })

  it('a console key the factory refuses falls back to the read key for local reads', async () => {
    fresh({ consoleKeyRefused: true })
    const p = await start()
    try {
      for (const path of ['/v1/needs-you', '/v1/history', '/v1/status']) {
        expect((await go(p, 'POST', path, { body: {} })).status).toBe(200)
      }
      expect(forwarded().map(c => [c.url.replace(UPSTREAM, ''), c.auth])).toEqual([
        ['/v1/needs-you', `Bearer ${CONSOLE_KEY}`], ['/v1/needs-you', `Bearer ${READ_KEY}`],
        ['/v1/history', `Bearer ${CONSOLE_KEY}`], ['/v1/history', `Bearer ${READ_KEY}`],
        ['/v1/status', `Bearer ${CONSOLE_KEY}`], ['/v1/status', `Bearer ${READ_KEY}`],
      ])
      expect(p.logs).toEqual(['POST /v1/needs-you 200', 'POST /v1/history 200', 'POST /v1/status 200'])
    } finally { await stop(p) }
  })

  it('without a console key, local reads use the read key', async () => {
    fresh()
    const p = await start({ consoleToken: null })
    try {
      for (const path of ['/v1/needs-you', '/v1/history', '/v1/status']) await go(p, 'POST', path, { body: {} })
      expect(forwarded().map(c => c.auth)).toEqual([`Bearer ${READ_KEY}`, `Bearer ${READ_KEY}`, `Bearer ${READ_KEY}`])
    } finally { await stop(p) }
  })

  it.each(['/v1/whoami', '/v1/retry', '/v1/kill', '/v1/close'])('POST %s from the browser is 404 and never forwarded', async path => {
    fresh()
    const p = await start()
    try {
      expect((await go(p, 'POST', path, { body: path === '/v1/whoami' ? {} : { key: KEY } })).status).toBe(404)
      expect(calls).toEqual([])
    } finally { await stop(p) }
  })
})

describe('POST /_console/whoami', () => {
  const whoami = (p: Proxy, headers: Record<string, string> = {}) => go(p, 'POST', '/_console/whoami', { body: {}, headers })

  it('is a POST only: GET is 404, and a foreign Origin is 403, without asking the factory', async () => {
    fresh()
    const p = await start()
    try {
      expect((await go(p, 'GET', '/_console/whoami')).status).toBe(404)
      expect((await whoami(p, { origin: 'https://evil.example' })).status).toBe(403)
      expect((await go(p, 'POST', '/_console/whoami', { body: { login: 'x' } })).status).toBe(400)
      expect(factoryCalls().filter(u => u === '/v1/whoami')).toEqual([])
    } finally { await stop(p) }
  })

  it.each([['the remote hostname', REMOTE_HOST], ['a loopback Host carrying a Cloudflare header', CF_LOOPBACK]])(
    'through %s answers {viewer: "remote"} without calling the factory', async (_name, headers) => {
      vi.useFakeTimers({ toFake: ['Date'] })
      fresh()
      const p = await start()
      try {
        const cookie = await signIn(p)
        calls = []
        const r = await whoami(p, { ...headers, cookie })
        expect(r.status).toBe(200)
        expect(JSON.parse(r.body)).toEqual({ viewer: 'remote' })
        expect(calls).toEqual([])
      } finally { await stop(p) }
    })

  it('signed out: asks with the console key, no user token and {}', async () => {
    fresh({ whoami: { status: 200, body: WHOAMI_OWNER } })
    const p = await start()
    try {
      const r = await whoami(p)
      expect(JSON.parse(r.body)).toEqual({ viewer: 'signed-out', whoami: WHOAMI_OWNER })
      const c = calls.find(x => x.url === `${UPSTREAM}/v1/whoami`)!
      expect(c.auth).toBe(`Bearer ${CONSOLE_KEY}`)
      expect(c.user).toBeUndefined()
      expect(JSON.parse(c.body)).toEqual({})
    } finally { await stop(p) }
  })

  it('signed in: the token goes in the header only, with signedInAt; only WhoamiView fields come back, redacted', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-12-14T09:00:00Z'))
    fresh({ whoami: { status: 200, body: { ...WHOAMI_BUILD, login: GH_TOKEN, extra: CONSOLE_KEY } } })
    const p = await start()
    try {
      const cookie = await signIn(p)
      calls = []
      const r = await whoami(p, { cookie })
      expect(r.status).toBe(200)
      expect(JSON.parse(r.body)).toEqual({ viewer: 'signed-in', whoami: { ...WHOAMI_BUILD, login: '[redacted]' } })
      expect(calls.map(c => c.url.replace(UPSTREAM, ''))).toEqual(['/v1/whoami'])
      expect(calls[0].auth).toBe(`Bearer ${CONSOLE_KEY}`)
      expect(calls[0].user).toBe(GH_TOKEN)
      expect(JSON.parse(calls[0].body)).toEqual({ signedInAt: '2026-12-14T09:00:05.000Z' })
      expectNoSecret(p, r)
    } finally { await stop(p) }
  })

  it('passes the roles through field by field while the factory sends them; malformed ones make the answer unknown', async () => {
    const roles = { factory: 'write', apps: [{ app: 'shop', role: 'admin' }], unreadable: true }
    const answer = async (sent: unknown) => {
      fresh({ whoami: { status: 200, body: { ...WHOAMI_BUILD, roles: sent } } })
      const p = await start()
      try { return JSON.parse((await whoami(p)).body) as { viewer: string; whoami?: { roles?: unknown } } } finally { await stop(p) }
    }
    expect((await answer({ ...roles, extra: 1, apps: [{ app: 'shop', role: 'admin', repo: 'example/shop' }] })).whoami?.roles).toEqual(roles)
    expect((await answer({ factory: null, apps: [] })).whoami?.roles).toEqual({ factory: null, apps: [] })
    expect((await answer(undefined)).whoami).not.toHaveProperty('roles')
    for (const bad of [null, {}, { factory: 'owner', apps: [] }, { factory: null, apps: [{ app: 'shop', role: null }] }, { factory: null, apps: [], unreadable: false }]) {
      expect(await answer(bad)).toEqual({ viewer: 'unknown' })
    }
  })

  it('reuses the answer for 15 s per session, and drops it after an act, a sign-out and a new sign-in', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const p = await start()
    const asked = () => calls.filter(c => c.url === `${UPSTREAM}/v1/whoami`).length
    try {
      const cookie = await signIn(p)
      await whoami(p, { cookie })
      await whoami(p, { cookie })
      expect(asked()).toBe(1)
      // Another session (here: none) is never served this one's answer.
      expect(JSON.parse((await whoami(p)).body).viewer).toBe('signed-out')
      expect(asked()).toBe(2)
      vi.setSystemTime(Date.now() + WHOAMI_CACHE_MS)
      await whoami(p, { cookie })
      expect(asked()).toBe(3)
      // A refused act drops it too.
      world.act = { status: 422, body: { error: { code: 'refused', message: 'your level does not allow this action', rule: 'level-too-low' } } }
      await go(p, 'POST', '/_console/act', { body: { action: 'retry', input: { key: KEY } }, headers: { cookie } })
      await whoami(p, { cookie })
      expect(asked()).toBe(4)
      await go(p, 'POST', '/_console/signout', { body: {}, headers: { cookie } })
      expect(JSON.parse((await whoami(p, { cookie })).body).viewer).toBe('signed-out')
      expect(asked()).toBe(5)
      const again = await signIn(p)
      expect(JSON.parse((await whoami(p, { cookie: again })).body).viewer).toBe('signed-in')
      expect(asked()).toBe(6)
    } finally { await stop(p) }
  })

  it('a signed-out answer is dropped by a sign-out and by a sign-in start', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const p = await start()
    const asked = () => calls.filter(c => c.url === `${UPSTREAM}/v1/whoami`).length
    try {
      await whoami(p)
      await whoami(p)
      expect(asked()).toBe(1)
      await go(p, 'POST', '/_console/signout', { body: {} })
      await whoami(p)
      expect(asked()).toBe(2)
      await go(p, 'POST', '/_console/signin/start', { body: {} })
      await whoami(p)
      expect(asked()).toBe(3)
    } finally { await stop(p) }
  })

  it.each([
    ['accepted', { status: 200, body: { key: KEY, state: 'queued' } }],
    ['refused by the factory', { status: 422, body: { error: { code: 'refused', message: 'only the owner decides', rule: 'not-owner' } } }],
  ] as const)('a decision %s drops the answer', async (_name, answer) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh({ act: answer })
    const p = await start()
    const asked = () => calls.filter(c => c.url === `${UPSTREAM}/v1/whoami`).length
    try {
      const cookie = await signIn(p)
      await whoami(p, { cookie })
      await whoami(p, { cookie })
      expect(asked()).toBe(1)
      const d = await go(p, 'POST', '/_console/decide', { body: { action: 'cancel', input: { key: KEY }, seen: PLAN }, headers: { cookie } })
      expect(d.status).toBe(answer.status)
      await whoami(p, { cookie })
      expect(asked()).toBe(2)
    } finally { await stop(p) }
  })

  it('an answer still in flight across an act or a sign-out is not cached', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const p = await start()
    const asked = () => calls.filter(c => c.url === `${UPSTREAM}/v1/whoami`).length
    try {
      const cookie = await signIn(p)
      world.duringWhoami = async () => { await go(p, 'POST', '/_console/act', { body: { action: 'retry', input: { key: KEY } }, headers: { cookie } }) }
      await whoami(p, { cookie })
      await whoami(p, { cookie })
      expect(asked()).toBe(2)
      // A signed-out answer in flight across a sign-out.
      world.duringWhoami = async () => { await go(p, 'POST', '/_console/signout', { body: {} }) }
      await whoami(p)
      await whoami(p)
      expect(asked()).toBe(4)
    } finally { await stop(p) }
  })

  it('a refused user token ends the session: the cookie is cleared and the answer is signed-out', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh({ whoami: { status: 401, body: { error: { code: 'unauthorized', message: 'the user token was refused; sign in again', rule: 'user-token' } } } })
    const p = await start()
    try {
      const cookie = await signIn(p)
      const r = await whoami(p, { cookie })
      expect(JSON.parse(r.body)).toEqual({ viewer: 'signed-out' })
      expect(r.headers['set-cookie']?.[0]).toBe('asf_console=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0')
      expect(JSON.parse((await go(p, 'GET', '/_console/session', { headers: { cookie } })).body).decide).toBe('signed-out')
      expect((await go(p, 'POST', '/_console/act', { body: { action: 'retry', input: { key: KEY } }, headers: { cookie } })).status).toBe(401)
    } finally { await stop(p) }
  })

  it.each([
    ['refused (not on the people list)', { status: 422, body: { error: { code: 'refused', message: 'you hold no level in this factory', rule: 'not-a-member' } } },
      { viewer: 'no-access', message: 'you hold no level in this factory' }],
    ['unavailable', { status: 503, body: { error: { code: 'unavailable', message: 'GitHub could not be reached' } } }, { viewer: 'unknown' }],
    ['a 502', { status: 502, body: { error: 'bad gateway' } }, { viewer: 'unknown' }],
    ['a malformed answer', { status: 200, body: { login: 'x' } }, { viewer: 'unknown' }],
    ['a 401 without the user-token rule', { status: 401, body: { error: { code: 'unauthorized', message: 'bad key' } } }, { viewer: 'unknown' }],
    ['a 404 (an older factory)', { status: 404, body: { error: { code: 'not-found', message: 'no such route' } } }, { viewer: 'old-factory' }],
    ['the door refused (an older factory)', { status: 403, body: { error: { code: 'forbidden', message: 'the console door does not hold whoami', rule: 'door' } } },
      { viewer: 'old-factory' }],
  ] as const)('%s maps to its viewer, and the session stays', async (_name, answer, viewer) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh({ whoami: answer })
    const p = await start()
    try {
      const cookie = await signIn(p)
      const r = await whoami(p, { cookie })
      expect(r.status).toBe(200)
      expect(JSON.parse(r.body)).toEqual(viewer)
      expect(JSON.parse((await go(p, 'GET', '/_console/session', { headers: { cookie } })).body).decide).toBe('signed-in')
    } finally { await stop(p) }
  })

  it('a timeout is unknown', async () => {
    fresh({ whoami: 'throw' })
    const p = await start()
    try {
      expect(JSON.parse((await whoami(p)).body)).toEqual({ viewer: 'unknown' })
    } finally { await stop(p) }
  })

  it('an unreadable factory config is unknown, and the factory is not asked', async () => {
    fresh({ config: null })
    const p = await start()
    try {
      const r = await whoami(p)
      expect(r.status).toBe(200)
      expect(JSON.parse(r.body)).toEqual({ viewer: 'unknown' })
      expect(factoryCalls().filter(u => u === '/v1/whoami')).toEqual([])
    } finally { await stop(p) }
  })

  it('a factory with no console sign-in is 403, and the factory is not asked', async () => {
    fresh({ config: LIVE_CONFIG })
    const p = await start()
    try {
      expect((await whoami(p)).status).toBe(403)
      expect(factoryCalls().filter(u => u === '/v1/whoami')).toEqual([])
    } finally { await stop(p) }
  })

  it('needs the sign-in gate: without a console key it is 403 and the factory is not asked', async () => {
    fresh()
    const p = await start({ consoleToken: null })
    try {
      expect((await whoami(p)).status).toBe(403)
      expect(factoryCalls().filter(u => u === '/v1/whoami')).toEqual([])
    } finally { await stop(p) }
  })
})

describe('POST /_console/act', () => {
  const act = (p: Proxy, body: unknown, headers: Record<string, string> = {}) => go(p, 'POST', '/_console/act', { body, headers })
  const forwarded = () => factoryCalls().filter(u => ACT_ACTIONS.some(a => u === `/v1/${a}`))
  const REPO = 'https://github.com/octo/shop'

  it('checks in order: remote 403, then a live session 401, then the input 400, before anything is forwarded', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const p = await start()
    try {
      // Remote with no session and a bad input: the remote refusal comes first.
      const remote = await act(p, { action: 'kill', input: { all: true } }, REMOTE_HOST)
      expect(remote.status).toBe(403)
      expect(JSON.parse(remote.body)).toEqual({ error: ACT_REMOTE_REFUSED })
      // No session and a bad input: the session comes first.
      expect((await act(p, { action: 'kill', input: { all: true } })).status).toBe(401)
      const cookie = await signIn(p)
      // A remote request with a live local session is still refused.
      expect((await act(p, { action: 'retry', input: { key: KEY } }, { ...CF_LOOPBACK, cookie })).status).toBe(403)
      calls = []
      expect((await act(p, { action: 'kill', input: { all: true } }, { cookie })).status).toBe(400)
      expect(calls).toEqual([])
    } finally { await stop(p) }
  })

  it.each([
    ['kill {all}', { action: 'kill', input: { all: true } }],
    ['kill {app}', { action: 'kill', input: { app: 'factory' } }],
    ['kill {key, all}', { action: 'kill', input: { key: KEY, all: true } }],
    ['retry with another field', { action: 'retry', input: { key: KEY, userToken: 'x' } }],
    ['retry with a bad key', { action: 'retry', input: { key: 'gh-98' } }],
    ['close without a reason', { action: 'close', input: { key: KEY } }],
    ['close with another reason', { action: 'close', input: { key: KEY, reason: 'bored' } }],
    ['pause with a field', { action: 'pause', input: { app: 'factory' } }],
    ['pause with no input', { action: 'pause' }],
    ['resume {all}', { action: 'resume', input: { all: true } }],
    ['resume {app, key}', { action: 'resume', input: { app: 'factory', key: KEY } }],
    ['resume with a bad app', { action: 'resume', input: { app: '../x' } }],
    ['request with empty text', { action: 'request', input: { app: 'factory', text: '' } }],
    ['request with text too long', { action: 'request', input: { app: 'factory', text: 'x'.repeat(REQUEST_TEXT_MAX + 1) } }],
    ['request without an app', { action: 'request', input: { text: 'Add a footer' } }],
    ['request with another field', { action: 'request', input: { app: 'factory', text: 'Add a footer', chatUser: 'u' } }],
    ['request with a design of another kind', { action: 'request', input: { app: 'factory', text: 'Add a footer', design: { kind: 'png', body: 'x' } } }],
    ['request with a design without a kind', { action: 'request', input: { app: 'factory', text: 'Add a footer', design: { body: '<p>x</p>' } } }],
    ['request with a design with another field', { action: 'request', input: { app: 'factory', text: 'Add a footer', design: { kind: 'html', body: '<p>x</p>', name: 'a.html' } } }],
    ['request with an empty design', { action: 'request', input: { app: 'factory', text: 'Add a footer', design: { kind: 'html', body: '' } } }],
    ['request with a design as text', { action: 'request', input: { app: 'factory', text: 'Add a footer', design: '<p>x</p>' } }],
    ['request with a null design', { action: 'request', input: { app: 'factory', text: 'Add a footer', design: null } }],
    ['request with a design over 32 KiB', { action: 'request', input: { app: 'factory', text: 'Add a footer', design: { kind: 'html', body: 'x'.repeat(REQUEST_DESIGN_MAX_BYTES + 1) } } }],
    // 11 000 characters but 33 000 bytes of UTF-8: the cap is in bytes, as the factory's.
    ['request with a design over 32 KiB of UTF-8', { action: 'request', input: { app: 'factory', text: 'Add a footer', design: { kind: 'html', body: '€'.repeat(11_000) } } }],
    ['onboard (config as code, never the console)', { action: 'onboard', input: { repo: REPO, name: 'shop' } }],
    ['takeover', { action: 'takeover', input: { key: KEY } }],
    ['a decision', { action: 'accept', input: { key: KEY } }],
    ['another top-level field', { action: 'retry', input: { key: KEY }, seen: null }],
    ['no input', { action: 'retry' }],
  ])('%s is 400 and never forwarded', async (_name, body) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const p = await start()
    try {
      const cookie = await signIn(p)
      calls = []
      expect((await act(p, body, { cookie })).status).toBe(400)
      expect(calls).toEqual([])
    } finally { await stop(p) }
  })

  it.each([
    ['retry', { key: KEY }],
    ['kill', { key: KEY }],
    ['close', { key: KEY, reason: 'not-worth-it' }],
    ['request', { app: 'factory', text: 'Add a footer with the year' }],
    ['request', { app: 'factory', text: 'Add a footer with the year', design: { kind: 'html', body: '<body><p style="color:#a33">Footer here</p></body>' } }],
    ['request', { app: 'factory', text: 'Add a footer', design: { kind: 'html', body: 'x'.repeat(REQUEST_DESIGN_MAX_BYTES) } }],
    ['pause', {}],
    ['resume', {}],
    ['resume', { app: 'factory' }],
  ])('%s: the console key, the token in the header only, the exact input; the answer comes back redacted', async (action, input) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh({ act: { status: 200, body: { key: KEY, state: 'cancelled', echo: HELD } } })
    const p = await start()
    try {
      const cookie = await signIn(p)
      calls = []
      const r = await act(p, { action, input }, { cookie })
      expect(r.status).toBe(200)
      expect(JSON.parse(r.body).echo).toEqual(HELD.map(() => '[redacted]'))
      // The sign-in gate is checked again from a fresh config, then the action goes.
      expect(calls.map(c => [c.url.replace(UPSTREAM, ''), c.auth])).toEqual([
        ['/v1/config', `Bearer ${READ_KEY}`],
        [`/v1/${action}`, `Bearer ${CONSOLE_KEY}`],
      ])
      expect(calls[1].user).toBe(GH_TOKEN)
      expect(JSON.parse(calls[1].body)).toEqual(input)
      expect(calls[1].body).not.toContain(GH_TOKEN)
      expect(p.logs.at(-1)).toBe('POST /_console/act 200')
      expectNoSecret(p, r)
    } finally { await stop(p) }
  })

  it('a refusal comes back with the factory status and message unchanged', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const refusal = { error: { code: 'refused', message: 'your level does not allow this action', rule: 'level-too-low' } }
    fresh({ act: { status: 422, body: refusal } })
    const p = await start()
    try {
      const cookie = await signIn(p)
      const r = await act(p, { action: 'retry', input: { key: KEY } }, { cookie })
      expect(r.status).toBe(422)
      expect(JSON.parse(r.body)).toEqual(refusal)
    } finally { await stop(p) }
  })

  it('a design that escapes past the 64 KiB body cap (32 KiB of quotes) is 413, and nothing is forwarded', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const p = await start()
    try {
      const cookie = await signIn(p)
      calls = []
      const design = { kind: 'html', body: '"'.repeat(REQUEST_DESIGN_MAX_BYTES) }
      expect((await act(p, { action: 'request', input: { app: 'factory', text: 'Add a footer', design } }, { cookie })).status).toBe(413)
      expect(calls).toEqual([])
    } finally { await stop(p) }
  })

  it('an unreachable factory is 502', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh({ act: 'throw' })
    const p = await start()
    try {
      const cookie = await signIn(p)
      expect((await act(p, { action: 'kill', input: { key: KEY } }, { cookie })).status).toBe(502)
    } finally { await stop(p) }
  })

  it('an expired session is refused before anything is read or forwarded', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const p = await start()
    try {
      const cookie = await signIn(p)
      vi.setSystemTime(Date.now() + SESSION_MS + 1_000)
      calls = []
      expect((await act(p, { action: 'retry', input: { key: KEY } }, { cookie })).status).toBe(401)
      expect(calls).toEqual([])
    } finally { await stop(p) }
  })

  it.each([
    ['request', { app: 'factory', text: 'Add a footer' }],
    ['request', { app: 'factory', text: 'Add a footer', design: { kind: 'html', body: '<p>Footer</p>' } }],
    ['pause', {}],
    ['resume', {}],
  ])('%s is refused remote (403) and signed out (401), and nothing is forwarded', async (action, input) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const p = await start()
    try {
      calls = []
      const remote = await act(p, { action, input }, REMOTE_HOST)
      expect(remote.status).toBe(403)
      expect(JSON.parse(remote.body)).toEqual({ error: ACT_REMOTE_REFUSED })
      expect((await act(p, { action, input })).status).toBe(401)
      expect(calls).toEqual([])
      const cookie = await signIn(p)
      calls = []
      expect((await act(p, { action, input }, { ...CF_LOOPBACK, cookie })).status).toBe(403)
      await go(p, 'POST', '/_console/signout', { body: {}, headers: { cookie } })
      expect((await act(p, { action, input }, { cookie })).status).toBe(401)
      expect(forwarded()).toEqual([])
    } finally { await stop(p) }
  })

  it('a request the factory refuses for the person\'s level comes back unchanged', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const refusal = { error: { code: 'refused', message: 'your level does not allow this action', rule: 'level-too-low' } }
    fresh({ act: { status: 422, body: refusal } })
    const p = await start()
    try {
      const cookie = await signIn(p)
      const r = await act(p, { action: 'request', input: { app: 'factory', text: 'Add a footer' } }, { cookie })
      expect(r.status).toBe(422)
      expect(JSON.parse(r.body)).toEqual(refusal)
    } finally { await stop(p) }
  })

  it('a factory that dropped its console sign-in since is 403, and nothing is forwarded', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const p = await start()
    try {
      const cookie = await signIn(p)
      world.config = LIVE_CONFIG
      expect((await act(p, { action: 'retry', input: { key: KEY } }, { cookie })).status).toBe(403)
      expect(forwarded()).toEqual([])
    } finally { await stop(p) }
  })

  it('actInput takes exactly request {app, text, design?}, pause {} and resume {} or {app}, and never onboard', () => {
    expect(actInput('request', { app: 'factory', text: 'x'.repeat(REQUEST_TEXT_MAX) })).toEqual({ app: 'factory', text: 'x'.repeat(REQUEST_TEXT_MAX) })
    expect(actInput('pause', {})).toEqual({})
    expect(actInput('pause', null)).toBeNull()
    expect(actInput('resume', {})).toEqual({})
    expect(actInput('resume', { app: 'factory' })).toEqual({ app: 'factory' })
    expect(actInput('request', [{ app: 'factory', text: 'x' }])).toBeNull()
    // The design is passed on as sent, rebuilt with only its two fields.
    const body = '<p>"quoted" \u2014 €</p>'
    expect(actInput('request', { app: 'factory', text: 'x', design: { kind: 'html', body } })).toEqual({ app: 'factory', text: 'x', design: { kind: 'html', body } })
    expect(actInput('request', { app: 'factory', text: 'x', design: { kind: 'html', body: '€'.repeat(10_922) } })).not.toBeNull()
    expect(actInput('request', { app: 'factory', text: 'x', design: { kind: 'html', body: '€'.repeat(10_923) } })).toBeNull()
    expect(actInput('onboard', { repo: REPO, name: 'shop' })).toBeNull()
    expect(ACT_ACTIONS).not.toContain('onboard')
  })

  it('actInput takes exactly retry {key}, kill {key} and close {key, reason}', () => {
    expect(actInput('retry', { key: KEY })).toEqual({ key: KEY })
    expect(actInput('kill', { key: KEY })).toEqual({ key: KEY })
    expect(actInput('close', { key: KEY, reason: 'later' })).toEqual({ key: KEY, reason: 'later' })
    expect(actInput('kill', { all: true })).toBeNull()
    expect(actInput('kill', { app: 'factory' })).toBeNull()
    expect(actInput('resume', { key: KEY })).toBeNull()
    expect(actInput('retry', [KEY])).toBeNull()
  })
})

describe('the gate split', () => {
  it('with the console door off in decisionDoors, sign-in, whoami and act work, and decide is refused', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh({ config: CONFIG_DOOR_OFF })
    const p = await start()
    try {
      expect(JSON.parse((await go(p, 'GET', '/_console/session')).body)).toEqual({ decide: 'signed-out', decisions: 'off' })
      const cookie = await signIn(p)
      expect(JSON.parse((await go(p, 'GET', '/_console/session', { headers: { cookie } })).body)).toMatchObject({ decide: 'signed-in', decisions: 'off' })
      expect(JSON.parse((await go(p, 'POST', '/_console/whoami', { body: {}, headers: { cookie } })).body).viewer).toBe('signed-in')
      expect((await go(p, 'POST', '/_console/act', { body: { action: 'retry', input: { key: KEY } }, headers: { cookie } })).status).toBe(200)
      calls = []
      const d = await go(p, 'POST', '/_console/decide', { body: { action: 'cancel', input: { key: KEY }, seen: PLAN }, headers: { cookie } })
      expect(d.status).toBe(403)
      expect(JSON.parse(d.body)).toEqual({ error: 'the factory takes no decisions from the console' })
      expect(factoryCalls()).toEqual(['/v1/config'])
    } finally { await stop(p) }
  })

  it('with no decisionDoors at all, decisions are off too', async () => {
    fresh({ config: { ...LIVE_CONFIG, consoleSignIn: SIGN_IN } })
    const p = await start()
    try {
      expect(JSON.parse((await go(p, 'GET', '/_console/session')).body)).toEqual({ decide: 'signed-out', decisions: 'off' })
      expect((await go(p, 'POST', '/_console/signin/start', { body: {} })).status).toBe(200)
    } finally { await stop(p) }
  })
})

describe('the questions an answer was made on', () => {
  const answer = (p: Proxy, cookie: string, seen: unknown) => go(p, 'POST', '/_console/decide', {
    body: { action: 'answer', input: { key: KEY, answers: [{ n: 1, recommended: true }, { n: 2, text: 'Port 7461' }] }, seen }, headers: { cookie },
  })

  it('the browser and the server compute the same digest', async () => {
    const digest = await questionsDigest(QUESTIONS)
    expect(digest).toMatch(/^[0-9a-f]{64}$/)
    expect(questionsSha256(QUESTIONS)).toBe(digest)
    expect(questionsSha256([...QUESTIONS].reverse())).not.toBe(digest)
  })

  it('unchanged: the answer is sent', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh({ act: { status: 200, body: { key: KEY, state: 'running' } } })
    const p = await start()
    try {
      const cookie = await signIn(p)
      calls = []
      const r = await answer(p, cookie, { ...PLAN, runId: PARKED.run.id, questionsSha256: await questionsDigest(QUESTIONS) })
      expect(r.status).toBe(200)
      expect(factoryCalls()).toEqual(['/v1/config', '/v1/status', '/v1/answer'])
    } finally { await stop(p) }
  })

  it('an older panel that sends only the plan still answers', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const p = await start()
    try {
      const cookie = await signIn(p)
      expect((await answer(p, cookie, PLAN)).status).toBe(200)
    } finally { await stop(p) }
  })

  it.each([
    ['a question changed', { ...PARKED.run, questions: [QUESTIONS[0], { ...QUESTIONS[1], text: 'Which port, 7461 or 7471?' }] }],
    ['a question was added', { ...PARKED.run, questions: [...QUESTIONS, { n: 3, text: 'Also lint the vendor folder?', recommended: 'No' }] }],
    ['a new run asks', { ...PARKED.run, id: '11111111-2222-4333-8444-555555555555' }],
  ])('%s: 409 questions changed with the live set, and nothing is sent', async (_name, run) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh({ status: { ...PARKED, run, decisionNonce: NONCE } })
    const p = await start()
    try {
      const cookie = await signIn(p)
      calls = []
      const r = await answer(p, cookie, { ...PLAN, runId: PARKED.run.id, questionsSha256: await questionsDigest(QUESTIONS) })
      expect(r.status).toBe(409)
      expect(JSON.parse(r.body)).toEqual({ error: 'questions changed', runId: run.id, questions: run.questions })
      expect(factoryCalls()).toEqual(['/v1/config', '/v1/status'])
      expectNoSecret(p, r)
    } finally { await stop(p) }
  })

  it('seen takes each pair whole, and the questions only on answer', () => {
    const q = { runId: PARKED.run.id, questionsSha256: 'a'.repeat(64) }
    expect(seenInput('answer', null)).toBeNull()
    expect(seenInput('answer', q)).toEqual(q)
    expect(seenInput('answer', { ...PLAN, ...q })).toEqual({ ...PLAN, ...q })
    expect(seenInput('cancel', PLAN)).toEqual(PLAN)
    expect(seenInput('cancel', q)).toBeUndefined()
    expect(seenInput('answer', { runId: q.runId })).toBeUndefined()
    expect(seenInput('answer', { questionsSha256: q.questionsSha256 })).toBeUndefined()
    expect(seenInput('answer', { ...q, runId: 'not-a-run' })).toBeUndefined()
    expect(seenInput('answer', { version: PLAN.version })).toBeUndefined()
    expect(seenInput('answer', {})).toBeUndefined()
    expect(seenInput('answer', { ...PLAN, extra: 1 })).toBeUndefined()
  })

  it('a half pair is 400 over HTTP and nothing is read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    fresh()
    const p = await start()
    try {
      const cookie = await signIn(p)
      calls = []
      expect((await answer(p, cookie, { ...PLAN, runId: PARKED.run.id })).status).toBe(400)
      expect(calls).toEqual([])
    } finally { await stop(p) }
  })
})
