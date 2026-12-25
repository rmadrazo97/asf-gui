import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { request, type IncomingHttpHeaders, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { GH101 } from '../src/fixtures.ts'
import { LIVE_CONFIG } from '../src/fixtures/v1-live.ts'
import { AWAY_MAX, AWAY_NOT_OWNER, AWAY_SIGNINS_PER_MIN, GITHUB_TOKEN_URL, NOT_OWNER_MS, SESSION_MS } from './decide.ts'
import { awayItemReads, createProxyServer } from './proxy.ts'
import { createRemoteAccess, loadRemoteAccess, parseRemoteConfig, REMOTE_DECISIONS, RemoteDecisionsError, type RemoteConfig } from './remote.ts'
import { GITHUB_API } from './signin-web.ts'

// Decisions from the remote address (`decisions: github-sign-in`). Access tokens are signed with a key made here and
// checked by the real verifier; GitHub and the factory are a stub fetch. Every secret is made up and joined at run time.
const secret = (...w: string[]) => [...w, 'made', 'up'].join('-')
const SECRET = secret('client', 'secret')
const READ_KEY = secret('read', 'key')
const CONSOLE_KEY = secret('console', 'key')
const REFRESH = secret('refresh', 'token')
const NONCE = 'N'.repeat(21) + '_' + 'n'.repeat(21)
const CODE = 'c0de1234abcd5678ef90'
const HOST = 'console.example.com'
const ORIGIN = `https://${HOST}`
const LOCAL = '127.0.0.1:5174'
const REDIRECT = `${ORIGIN}/_console/signin/callback`
const OWNER = 'owner@example.com'
const VIEWER = 'viewer@example.com'
const UPSTREAM = 'http://127.0.0.1:7461'
const CLIENT_ID = 'Iv1.remotetest'
const KEY = 'GH-101'
const SEEN = { version: GH101.brief.version, sha256: GH101.brief.sha256 }
const ACCEPT = { action: 'accept', input: { key: KEY, confirmKey: KEY, ...SEEN }, seen: SEEN }
const RETRY = { action: 'retry', input: { key: KEY } }
const DECIDE_REFUSED = { error: 'decisions are only possible on this computer' }
const ACT_REFUSED = { error: 'run control is only possible on this computer' }

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 })
const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 })
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
const TEAM = 'team.cloudflareaccess.com'
const CONFIG: RemoteConfig = { hostname: HOST, access: { teamDomain: TEAM, aud: 'aud-1' }, approvedEmails: [OWNER, VIEWER], decisions: REMOTE_DECISIONS }
/** An Access token for `email`, good for ten minutes from now. */
function jwt(email: string, key = keys.privateKey, exp = 600): string {
  const now = Math.floor(Date.now() / 1000)
  const head = `${b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' })}.${b64({ aud: ['aud-1'], email, iss: `https://${TEAM}`, iat: now, nbf: now, exp: now + exp })}`
  return `${head}.${sign('RSA-SHA256', Buffer.from(head), key).toString('base64url')}`
}
const accessFor = (config: RemoteConfig) => createRemoteAccess(config, {
  fetch: async () => new Response(JSON.stringify({ keys: [{ ...keys.publicKey.export({ format: 'jwk' }), kid: 'k1' }] })), now: () => Date.now(),
})

interface Call { url: string; user: string | undefined; body: string }
type Whoami = 'owner' | 'other' | 'no-login' | 'no-access' | 'ended' | 'malformed' | 'error' | 'down'
interface World {
  whoami: Whoami
  rolesOn: boolean
  doors: string[]
  signIn: boolean
  configDown: boolean
  token: Record<string, unknown>
  /** Runs while the factory answers whoami, or the plan read of a decision. */
  during: Partial<Record<'whoami' | 'plan', () => Promise<void>>>
}
let calls: Call[] = []
let world: World
let minted = 0
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const stub: typeof fetch = async (input, init) => {
  const url = String(input)
  const headers = (init?.headers ?? {}) as Record<string, string>
  const user = headers['x-asf-user-token']
  const body = String(init?.body ?? '')
  calls.push({ url, user, body })
  if (url === GITHUB_TOKEN_URL) return reply({ access_token: secret('access', String(++minted)), expires_in: 28800, refresh_token: REFRESH, refresh_token_expires_in: 15897600, token_type: 'bearer', scope: '', ...world.token })
  if (url === `${GITHUB_API}/applications/${CLIENT_ID}/token`) return new Response(null, { status: 204 })
  if (url === `${UPSTREAM}/v1/config`) {
    if (world.configDown) throw new TypeError('fetch failed')
    return reply({
      ...LIVE_CONFIG, ...(world.signIn ? { consoleSignIn: { clientId: CLIENT_ID, kind: 'github-app' } } : {}),
      decisionDoors: { doors: world.doors, origin: 'policy' }, access: { fromGitHub: world.rolesOn },
    })
  }
  if (url === `${UPSTREAM}/v1/whoami`) {
    await world.during.whoami?.()
    const view = { login: 'someone', level: null, owner: true, canDecide: true, canAct: true, decisionDoors: ['cli', 'console'] }
    switch (world.whoami) {
      case 'owner': return reply(view)
      case 'other': return reply({ ...view, owner: false })
      case 'no-login': return reply({ ...view, login: null })
      case 'no-access': return reply({ error: { code: 'refused', message: 'no access' } }, 422)
      case 'ended': return reply({ error: { code: 'unauthorized', message: 'no', rule: 'user-token' } }, 401)
      case 'malformed': return reply({ owner: 'true' })
      case 'error': return reply({ error: { code: 'unavailable', message: 'no' } }, 503)
      case 'down': throw new TypeError('fetch failed')
    }
  }
  if (url === `${UPSTREAM}/v1/status`) {
    if (user) await world.during.plan?.()
    return reply({ ...GH101, decisionNonce: NONCE })
  }
  return reply({ ok: true })
}

let tmp = ''
let n = 0
beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'asf-gui-remote-decide-'))
  await mkdir(join(tmp, 'dist'), { recursive: true })
  await writeFile(join(tmp, 'dist', 'index.html'), '<!doctype html>')
})
afterAll(async () => { await rm(tmp, { recursive: true, force: true }) })
beforeEach(() => {
  calls = []
  world = { whoami: 'owner', rolesOn: false, doors: ['cli', 'console'], signIn: true, configDown: false, token: {}, during: {} }
})
afterEach(async () => {
  vi.useRealTimers()
  // Nothing secret reached a browser or the log, whatever the test did.
  for (const p of open.splice(0)) {
    const seen = [...p.replies.map(r => r.body + JSON.stringify(r.headers)), ...p.logs].join('\n')
    for (const s of [SECRET, READ_KEY, CONSOLE_KEY, REFRESH, NONCE, CODE, secret('access', '')]) expect(seen).not.toContain(s.replace(/-made-up$/, ''))
    await new Promise<void>(ok => p.server.close(() => ok()))
  }
})

interface Reply { status: number; headers: IncomingHttpHeaders; body: string; json: Record<string, unknown> }
interface Proxy { sock: string; logs: string[]; replies: Reply[]; server: Server }
const open: Proxy[] = []
async function start(over: { config?: RemoteConfig | null; signInSecret?: string | null; consoleToken?: string | null } = {}): Promise<Proxy> {
  const logs: string[] = []
  const config = over.config === undefined ? CONFIG : over.config
  const server = createProxyServer({
    distDir: join(tmp, 'dist'), token: READ_KEY, consoleToken: over.consoleToken === undefined ? CONSOLE_KEY : over.consoleToken,
    consoleTokenFile: '/home/someone/.config/asf/api-token-console', upstream: UPSTREAM, fetch: stub, log: l => logs.push(l), port: 5174,
    remote: config && accessFor(config), reviewApp: { secret: secret('review', 'secret'), clientId: null }, signInSecret: over.signInSecret === undefined ? SECRET : over.signInSecret,
  })
  const sock = join(tmp, `p${n++}.sock`)
  await new Promise<void>(ok => server.listen(sock, () => ok()))
  const p = { sock, logs, replies: [], server }
  open.push(p)
  return p
}

type Headers = Record<string, string | undefined>
async function send(p: Proxy, method: string, path: string, headers: Headers, body?: unknown): Promise<Reply> {
  const r = await new Promise<Reply>((ok, fail) => {
    const clean = Object.fromEntries(Object.entries(headers).filter((e): e is [string, string] => e[1] !== undefined))
    const req = request({ socketPath: p.sock, method, path, headers: clean }, res => {
      const chunks: Buffer[] = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let json: Record<string, unknown> = {}
        try { json = JSON.parse(text) as Record<string, unknown> } catch { /* not JSON */ }
        ok({ status: res.statusCode ?? 0, headers: res.headers, body: text, json })
      })
    })
    req.on('error', fail)
    req.end(body === undefined ? undefined : JSON.stringify(body))
  })
  p.replies.push(r)
  return r
}
/** A request at the remote address, as the tunnel sends it; `over` changes or (undefined) leaves out one header. */
const away = (p: Proxy, method: string, path: string, body?: unknown, over: Headers = {}, email = OWNER) => send(p, method, path, {
  host: HOST, 'cf-access-jwt-assertion': jwt(email), 'cf-ray': 'r1', ...(method === 'POST' ? { origin: ORIGIN, 'content-type': 'application/json' } : {}), ...over,
}, body)
const local = (p: Proxy, method: string, path: string, body?: unknown, over: Headers = {}) => send(p, method, path, {
  host: LOCAL, ...(method === 'POST' ? { origin: `http://${LOCAL}`, 'content-type': 'application/json' } : {}), ...over,
}, body)
const setCookie = (r: Reply) => r.headers['set-cookie']?.[0] ?? ''
const cookieOf = (r: Reply) => setCookie(r).split(';')[0]

type Send = typeof away
async function startWeb(p: Proxy, via: Send | typeof local = away, email = OWNER, cookie?: string): Promise<{ cookie: string; q: URLSearchParams; reply: Reply }> {
  const r = await (via as Send)(p, 'POST', '/_console/signin/web', { returnTo: '/#home' }, { cookie }, email)
  expect(r.status).toBe(200)
  return { cookie: cookieOf(r), q: new URL(r.json.authorizeUrl as string).searchParams, reply: r }
}
async function signIn(p: Proxy, via: Send | typeof local = away, email = OWNER): Promise<string> {
  const { cookie, q } = await startWeb(p, via, email)
  const r = await (via as Send)(p, 'POST', '/_console/signin/finish', { code: CODE, state: q.get('state') }, { cookie }, email)
  expect(r.json).toMatchObject({ state: 'signed-in', returnTo: '/#home' })
  return cookieOf(r)
}
const session = async (p: Proxy, cookie?: string, via: Send | typeof local = away, email = OWNER) => (await (via as Send)(p, 'GET', '/_console/session', undefined, { cookie }, email)).json
const sent = (path: string) => calls.filter(c => c.url === `${UPSTREAM}${path}`)
const revoked = () => calls.filter(c => c.url.includes('/applications/'))
const asked = () => calls.filter(c => c.url.startsWith(UPSTREAM) && !c.url.endsWith('/v1/config'))

describe('the setting', () => {
  const yaml = (line: string, host = HOST) => `hostname: ${host}\naccess:\n  teamDomain: ${TEAM}\n  aud: aud-1\napprovedEmails:\n  - ${OWNER}\n${line}`

  it('absent or off is off; github-sign-in is on', () => {
    expect(parseRemoteConfig(yaml(''))).not.toHaveProperty('decisions')
    expect(parseRemoteConfig(yaml('decisions: off\n'))).not.toHaveProperty('decisions')
    expect(parseRemoteConfig(yaml('decisions: github-sign-in\n')).decisions).toBe('github-sign-in')
  })

  it.each(['decisions:', 'decisions: on', 'decisions: true', 'decisions: GitHub-Sign-In', 'decisions: github', 'decisions:\n  - github-sign-in'])('%j stops the start, not a warning', async line => {
    expect(() => parseRemoteConfig(yaml(`${line}\n`))).toThrow(RemoteDecisionsError)
    const file = join(tmp, `bad-${n++}.yaml`)
    await writeFile(file, yaml(`${line}\n`))
    const warned: string[] = []
    await expect(loadRemoteAccess(file, l => warned.push(l))).rejects.toThrow(`${file}: decisions must be github-sign-in or off`)
    expect(warned).toEqual([])
  })

  it.each(['localhost', 'console.localhost', '127.0.0.1', '10.0.0.7', 'console', '-a.example.com'])('needs a public host name, not %s', host => {
    expect(() => parseRemoteConfig(yaml('decisions: github-sign-in\n', host))).toThrow(RemoteDecisionsError)
  })
})

describe('the setting off: the remote address is view only, as before', () => {
  const { decisions: _on, ...OFF } = CONFIG

  it('answers word for word as before, and asks nobody', async () => {
    const p = await start({ config: OFF })
    const off = { decide: 'off', decisions: 'off', code: 'remote', reason: DECIDE_REFUSED.error }
    const table: [string, string, unknown, number, unknown][] = [
      ['GET', '/_console/session', undefined, 200, off],
      ['POST', '/_console/whoami', {}, 200, { viewer: 'remote' }],
      ['POST', '/_console/signin/web', {}, 403, DECIDE_REFUSED],
      ['POST', '/_console/signin/start', {}, 403, DECIDE_REFUSED],
      ['POST', '/_console/signin/poll', {}, 403, DECIDE_REFUSED],
      ['POST', '/_console/signin/finish', { code: CODE, state: 'x' }, 403, DECIDE_REFUSED],
      ['POST', '/_console/signout', {}, 403, DECIDE_REFUSED],
      ['POST', '/_console/decide', ACCEPT, 403, DECIDE_REFUSED],
      ['POST', '/_console/act', RETRY, 403, ACT_REFUSED],
      ['POST', '/_console/sync', {}, 403, { error: 'sync is only possible on this computer' }],
      ['GET', '/_console.json', undefined, 200, { apiPort: 7461, email: OWNER, signIn: { web: 'on' }, review: { secret: 'missing' } }],
    ]
    for (const [method, path, body, status, answer] of table) {
      const r = await away(p, method, path, body)
      expect([path, r.status, r.json]).toEqual([path, status, answer])
      expect(r.headers['set-cookie']).toBeUndefined()
    }
    expect(calls).toEqual([])
    expect((await away(p, 'GET', '/_console/signin/callback')).status).toBe(403)
  })

  it('does not count item reads', async () => {
    const p = await start({ config: { ...OFF, approvedEmails: [OWNER, ...Array.from({ length: 399 }, (_, i) => `v${i}@example.com`)] } })
    for (let i = 0; i < 5; i++) expect((await away(p, 'POST', '/v1/status', { key: KEY })).status).toBe(200)
  })
})

describe('signing in at the remote address', () => {
  it('signs the owner in: callback from the config, a Secure host-only cookie, 8 hours at most, no refresh token kept', async () => {
    const p = await start()
    expect(await session(p)).toEqual({ decide: 'signed-out', decisions: 'on', signIn: 'web' })
    expect((await away(p, 'GET', '/_console.json')).json).toMatchObject({ email: OWNER, remoteDecisions: 'on' })
    expect((await local(p, 'GET', '/_console.json')).json).not.toHaveProperty('remoteDecisions')
    const { cookie, q } = await startWeb(p)
    expect(q.get('redirect_uri')).toBe(REDIRECT)
    const page = await away(p, 'GET', `/_console/signin/callback?code=${CODE}&state=${q.get('state')}`, undefined, { cookie: undefined })
    expect(page.status).toBe(200)
    world.token = { expires_in: 100_000 }
    const done = await away(p, 'POST', '/_console/signin/finish', { code: CODE, state: q.get('state') }, { cookie })
    expect(done.json).toMatchObject({ state: 'signed-in', returnTo: '/#home' })
    expect(Date.parse(done.json.expiresAt as string) - Date.now()).toBeLessThanOrEqual(SESSION_MS)
    expect(setCookie(done)).toMatch(/; ?HttpOnly/)
    expect(setCookie(done)).toMatch(/; ?Secure/)
    expect(setCookie(done)).toMatch(/; ?SameSite=Strict/)
    expect(setCookie(done)).not.toMatch(/Domain/i)
    expect(calls.find(c => c.url === GITHUB_TOKEN_URL)?.body).toContain(encodeURIComponent(REDIRECT))
    expect(await session(p, cookieOf(done))).toMatchObject({ decide: 'signed-in', decisions: 'on' })
    expect((await away(p, 'POST', '/_console/whoami', {}, { cookie: cookieOf(done) })).json).toMatchObject({ viewer: 'signed-in' })
  })

  it('decides and acts as the owner, with whoami asked again just before each', async () => {
    const p = await start()
    const cookie = await signIn(p)
    calls = []
    expect((await away(p, 'POST', '/_console/decide', ACCEPT, { cookie })).status).toBe(200)
    expect(calls.map(c => c.url.replace(UPSTREAM, ''))).toEqual(['/v1/config', '/v1/whoami', '/v1/status', '/v1/accept'])
    expect(JSON.parse(sent('/v1/accept')[0].body)).toMatchObject({ key: KEY, nonce: NONCE, ...SEEN })
    calls = []
    expect((await away(p, 'POST', '/_console/act', RETRY, { cookie })).status).toBe(200)
    expect(calls.map(c => c.url.replace(UPSTREAM, ''))).toEqual(['/v1/config', '/v1/whoami', '/v1/retry'])
  })

  it('the device sign-in stays on this computer', async () => {
    const p = await start()
    for (const path of ['/_console/signin/start', '/_console/signin/poll']) {
      const r = await away(p, 'POST', path, {})
      expect([r.status, r.json]).toEqual([403, DECIDE_REFUSED])
    }
    expect(calls).toEqual([])
  })

  it.each<[string, Parameters<typeof start>[0], Partial<World>]>([
    ['no client secret file', { signInSecret: null }, {}],
    ['no console key', { consoleToken: null }, {}],
    ['no sign-in App in the factory', {}, { signIn: false }],
  ])('%s: view only, naming no file', async (_, over, w) => {
    Object.assign(world, w)
    const p = await start(over)
    expect(await session(p)).toEqual({ decide: 'off', decisions: 'off', code: 'remote', reason: DECIDE_REFUSED.error })
    expect((await away(p, 'POST', '/_console/signin/web', {})).status).toBeGreaterThanOrEqual(403)
    expect(p.replies.map(r => r.body).join()).not.toContain('.config')
  })

  it('config unreadable: off for now, and no decision', async () => {
    const p = await start()
    const cookie = await signIn(p)
    world.configDown = true
    calls = []
    expect((await away(p, 'POST', '/_console/decide', ACCEPT, { cookie })).status).toBe(403)
    expect((await away(p, 'POST', '/_console/act', RETRY, { cookie })).status).toBe(403)
    expect(asked()).toEqual([])
    const q = await start()
    expect(await session(q)).toMatchObject({ decide: 'off', code: 'unavailable' })
  })

  it('a wrong state, a replay, an unknown and an expired flow are 400 and make no session', async () => {
    const p = await start()
    const a = await startWeb(p)
    const state = a.q.get('state') as string
    const wrong = (state[0] === 'A' ? 'B' : 'A') + state.slice(1)
    const finish = (s: string, cookie?: string) => away(p, 'POST', '/_console/signin/finish', { code: CODE, state: s }, { cookie })
    expect((await finish(wrong, a.cookie)).status).toBe(400)
    // Spent on its first answer, so the right state no longer works.
    expect((await finish(state, a.cookie)).status).toBe(400)
    expect((await finish(state)).status).toBe(400)
    const b = await startWeb(p)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 11 * 60_000 })
    expect((await finish(b.q.get('state') as string, b.cookie)).status).toBe(400)
    expect(calls.filter(c => c.url === GITHUB_TOKEN_URL)).toEqual([])
    vi.useRealTimers()
    const c = await startWeb(p)
    expect((await finish(c.q.get('state') as string, c.cookie)).status).toBe(200)
    expect((await finish(c.q.get('state') as string, c.cookie)).status).toBe(400)
  })

  it('a flow finishes only where, and for the Access email, it was started', async () => {
    const p = await start()
    const a = await startWeb(p)
    const l = await startWeb(p, local)
    const body = (f: typeof a) => ({ code: CODE, state: f.q.get('state') })
    expect((await local(p, 'POST', '/_console/signin/finish', body(a), { cookie: a.cookie })).status).toBe(400)
    expect((await away(p, 'POST', '/_console/signin/finish', body(a), { cookie: a.cookie }, VIEWER)).status).toBe(400)
    expect((await away(p, 'POST', '/_console/signin/finish', body(l), { cookie: l.cookie })).status).toBe(400)
    expect(calls.filter(c => c.url === GITHUB_TOKEN_URL)).toEqual([])
    // Neither attempt ended the flow it did not own.
    expect((await away(p, 'POST', '/_console/signin/finish', body(a), { cookie: a.cookie })).status).toBe(200)
    expect((await local(p, 'POST', '/_console/signin/finish', body(l), { cookie: l.cookie })).status).toBe(200)
  })

  it('a stray callback does not sign the owner out', async () => {
    const p = await start()
    const cookie = await signIn(p)
    const r = await away(p, 'POST', '/_console/signin/finish', { code: CODE, state: 'S'.repeat(43) }, { cookie })
    expect([r.status, r.headers['set-cookie']]).toEqual([400, undefined])
    expect(await session(p, cookie)).toMatchObject({ decide: 'signed-in' })
  })
})

describe('someone who is not the owner', () => {
  it.each<Whoami>(['other', 'no-login', 'no-access'])('%s: no session, the token revoked at once, back to the page as not-owner', async who => {
    world.whoami = who
    const p = await start()
    const { cookie, q } = await startWeb(p, away, VIEWER)
    const r = await away(p, 'POST', '/_console/signin/finish', { code: CODE, state: q.get('state') }, { cookie }, VIEWER)
    expect([r.status, r.json]).toEqual([200, { state: 'not-owner', code: 'not-owner', returnTo: '/#home' }])
    expect(revoked()).toHaveLength(1)
    const mark = cookieOf(r)
    expect(await session(p, mark, away, VIEWER)).toEqual({ decide: 'signed-out', decisions: 'on', signIn: 'web', code: 'not-owner' })
    calls = []
    expect((await away(p, 'POST', '/_console/whoami', {}, { cookie: mark }, VIEWER)).json).toEqual({ viewer: 'remote' })
    expect((await away(p, 'POST', '/_console/decide', ACCEPT, { cookie: mark }, VIEWER)).status).toBe(401)
    expect((await away(p, 'POST', '/_console/act', RETRY, { cookie: mark }, VIEWER)).status).toBe(401)
    expect(calls).toEqual([])
    // The mark is this email's, and it ends by itself.
    expect(await session(p, mark)).not.toHaveProperty('code')
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + NOT_OWNER_MS + 1000 })
    expect(await session(p, mark, away, VIEWER)).not.toHaveProperty('code')
  })

  it('may sign in again at once', async () => {
    world.whoami = 'other'
    const p = await start()
    const a = await startWeb(p)
    const mark = cookieOf(await away(p, 'POST', '/_console/signin/finish', { code: CODE, state: a.q.get('state') }, { cookie: a.cookie }))
    world.whoami = 'owner'
    const b = await startWeb(p, away, OWNER, mark)
    const r = await away(p, 'POST', '/_console/signin/finish', { code: CODE, state: b.q.get('state') }, { cookie: b.cookie })
    expect(await session(p, cookieOf(r))).toMatchObject({ decide: 'signed-in' })
    expect(await session(p, mark)).not.toHaveProperty('code')
  })

  it.each<Whoami>(['ended', 'malformed', 'error', 'down'])('%s: the factory cannot say, so no session and the token is revoked', async who => {
    world.whoami = who
    const p = await start()
    const { cookie, q } = await startWeb(p)
    const r = await away(p, 'POST', '/_console/signin/finish', { code: CODE, state: q.get('state') }, { cookie })
    expect(r.status).toBe(503)
    expect(revoked()).toHaveLength(1)
    expect(await session(p, cookie)).toMatchObject({ decide: 'signed-out' })
  })

  it.each([['/_console/decide', ACCEPT], ['/_console/act', RETRY]] as const)('%s: a session no longer the owner\'s is refused, ended and revoked', async (path, body) => {
    const p = await start()
    const cookie = await signIn(p)
    for (const who of ['error', 'down', 'malformed'] as const) {
      world.whoami = who
      expect((await away(p, 'POST', path, body, { cookie })).status).toBe(503)
    }
    expect(revoked()).toEqual([])
    world.whoami = 'other'
    const r = await away(p, 'POST', path, body, { cookie })
    expect([r.status, r.json]).toEqual([403, { error: AWAY_NOT_OWNER, code: 'not-owner' }])
    expect(revoked()).toHaveLength(1)
    world.whoami = 'owner'
    expect((await away(p, 'POST', path, body, { cookie })).status).toBe(401)
    expect([...sent('/v1/accept'), ...sent('/v1/retry'), ...sent('/v1/status')]).toEqual([])
  })

  it.each([['other', 'not-owner'], ['no-access', 'not-owner'], ['ended', undefined]] as const)('whoami %s ends the session', async (who, code) => {
    const p = await start()
    const cookie = await signIn(p)
    world.whoami = who
    const r = await away(p, 'POST', '/_console/whoami', {}, { cookie })
    expect(['remote', 'signed-out']).toContain(r.json.viewer)
    expect((await session(p, cookieOf(r))).code).toBe(code)
    expect(await session(p, cookie)).toMatchObject({ decide: 'signed-out' })
  })
})

describe('each lock on its own: with one missing, nothing is decided or done', () => {
  const cases: [string, () => Headers, string?][] = [
    ['no Access token', () => ({ 'cf-access-jwt-assertion': undefined })],
    ['an Access token signed by someone else', () => ({ 'cf-access-jwt-assertion': jwt(OWNER, stranger.privateKey) })],
    ['an expired Access token', () => ({ 'cf-access-jwt-assertion': jwt(OWNER, keys.privateKey, -120) })],
    ['an email not approved', () => ({}), 'nobody@example.com'],
    ['another approved email', () => ({}), VIEWER],
    ['no session', () => ({ cookie: undefined })],
    ['an unknown session', () => ({ cookie: `asf_console=${'A'.repeat(43)}` })],
    ['the hostname with a port', () => ({ host: `${HOST}:443` })],
    ['another port', () => ({ host: `${HOST}:8443` })],
    ['a trailing dot', () => ({ host: `${HOST}.` })],
    ['another host', () => ({ host: 'other.example.com' })],
    ['a loopback Host with Cloudflare headers', () => ({ host: LOCAL })],
    ['a loopback Host and Origin with Cloudflare headers', () => ({ host: LOCAL, origin: `http://${LOCAL}` })],
    ['a loopback Host with a cf- header and no token', () => ({ host: LOCAL, origin: `http://${LOCAL}`, 'cf-access-jwt-assertion': undefined })],
    ['the local Origin', () => ({ origin: `http://${LOCAL}` })],
    ['an http Origin', () => ({ origin: `http://${HOST}` })],
    ['another Origin', () => ({ origin: 'https://evil.example' })],
    ['Origin null', () => ({ origin: 'null' })],
    ['a Referer in place of the Origin', () => ({ origin: undefined, referer: `${ORIGIN}/` })],
    ['no Origin and no Referer', () => ({ origin: undefined })],
    ['a body that is not JSON', () => ({ 'content-type': 'text/plain' })],
  ]
  it.each(cases)('%s', async (_, over, email) => {
    const p = await start()
    const cookie = await signIn(p)
    calls = []
    for (const [path, body] of [['/_console/decide', ACCEPT], ['/_console/act', RETRY]] as const) {
      const r = await away(p, 'POST', path, body, { cookie, ...over() }, email)
      expect(r.status).toBeGreaterThanOrEqual(400)
      expect(r.status).toBeLessThan(500)
    }
    expect(calls).toEqual([])
    // The attempt did not end the owner's session.
    expect(await session(p, cookie)).toMatchObject({ decide: 'signed-in' })
  })

  it('the factory door closed to the console: no decision, run control as before', async () => {
    const p = await start()
    const cookie = await signIn(p)
    world.doors = ['cli']
    calls = []
    expect((await away(p, 'POST', '/_console/decide', ACCEPT, { cookie })).status).toBe(403)
    expect(asked()).toEqual([])
    expect((await away(p, 'POST', '/_console/act', RETRY, { cookie })).status).toBe(200)
  })

  it('an expired session is refused', async () => {
    const p = await start()
    const cookie = await signIn(p)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + SESSION_MS + 1000 })
    calls = []
    expect((await away(p, 'POST', '/_console/decide', ACCEPT, { cookie })).status).toBe(401)
    expect((await away(p, 'POST', '/_console/act', RETRY, { cookie })).status).toBe(401)
    expect(calls).toEqual([])
  })

  it.each(['whoami', 'plan'] as const)('a sign-out while the %s is read stops the decision', async at => {
    const p = await start()
    const cookie = await signIn(p)
    world.during[at] = async () => { world.during = {}; await away(p, 'POST', '/_console/signout', {}, { cookie }) }
    expect((await away(p, 'POST', '/_console/decide', ACCEPT, { cookie })).status).toBe(401)
    expect(sent('/v1/accept')).toEqual([])
  })
})

describe('local and remote never mix', () => {
  it('a session works only where it was made', async () => {
    const p = await start()
    const mine = await signIn(p, local)
    const far = await signIn(p)
    calls = []
    expect(await session(p, mine)).toMatchObject({ decide: 'signed-out' })
    expect(await session(p, far, local)).toMatchObject({ decide: 'signed-out' })
    expect((await away(p, 'POST', '/_console/decide', ACCEPT, { cookie: mine })).status).toBe(401)
    expect((await away(p, 'POST', '/_console/act', RETRY, { cookie: mine })).status).toBe(401)
    expect((await local(p, 'POST', '/_console/decide', ACCEPT, { cookie: far })).status).toBe(401)
    expect((await local(p, 'POST', '/_console/act', RETRY, { cookie: far })).status).toBe(401)
    expect(asked()).toEqual([])
    expect(await session(p, mine, local)).toMatchObject({ decide: 'signed-in' })
    expect(await session(p, far)).toMatchObject({ decide: 'signed-in' })
  })

  it('a remote start or sign-out with a local cookie, or another email\'s, ends nothing of theirs', async () => {
    const p = await start()
    const mine = await signIn(p, local)
    const flow = await startWeb(p, local)
    const far = await signIn(p)
    calls = []
    for (const cookie of [mine, flow.cookie, far]) {
      await startWeb(p, away, VIEWER, cookie)
      await away(p, 'POST', '/_console/signout', {}, { cookie }, VIEWER)
    }
    expect(revoked()).toEqual([])
    expect(await session(p, mine, local)).toMatchObject({ decide: 'signed-in' })
    expect(await session(p, far)).toMatchObject({ decide: 'signed-in' })
    expect((await local(p, 'POST', '/_console/signin/finish', { code: CODE, state: flow.q.get('state') }, { cookie: flow.cookie })).status).toBe(200)
  })

  it('signing out ends the session and revokes its token', async () => {
    const p = await start()
    const cookie = await signIn(p)
    expect((await away(p, 'POST', '/_console/signout', {}, { cookie })).status).toBe(200)
    expect(revoked()).toHaveLength(1)
    expect(await session(p, cookie)).toMatchObject({ decide: 'signed-out' })
  })
})

describe('still on this computer only', () => {
  it('sync, visuals and reviews are 403 for the signed-in owner, with fixed words', async () => {
    const p = await start()
    const cookie = await signIn(p)
    calls = []
    expect((await away(p, 'POST', '/_console/sync', {}, { cookie })).json).toEqual({ error: 'sync is only possible on this computer' })
    expect((await away(p, 'GET', `/v1/items/${KEY}/visuals`, undefined, { cookie })).status).toBe(403)
    for (const path of ['start', 'finish', 'submit']) expect((await away(p, 'POST', `/_console/review/${path}`, {}, { cookie })).json).toMatchObject({ error: 'reviews are only possible on this computer' })
    expect((await away(p, 'GET', '/_console/review/callback', undefined, { cookie })).status).toBe(403)
    expect((await away(p, 'POST', '/v1/config', { refresh: true }, { cookie })).status).toBe(403)
    expect(calls).toEqual([])
  })
})

describe('limits', () => {
  it('starts and finishes a minute, for each Access email on its own; this computer is not counted', async () => {
    const p = await start()
    vi.useFakeTimers({ toFake: ['Date'], now: Math.ceil(Date.now() / 60_000) * 60_000 })
    const from = Date.now()
    const burst = async (path: string, body: unknown) => {
      for (let i = 0; i < AWAY_SIGNINS_PER_MIN; i++) expect((await away(p, 'POST', path, body, {}, VIEWER)).status).not.toBe(429)
      expect((await away(p, 'POST', path, body, {}, VIEWER)).status).toBe(429)
    }
    await burst('/_console/signin/web', {})
    await burst('/_console/signin/finish', {})
    await signIn(p)
    await signIn(p, local)
    vi.setSystemTime(from + 60_000)
    expect((await away(p, 'POST', '/_console/signin/web', {}, {}, VIEWER)).status).toBe(200)
  })

  it('one email\'s pending sign-ins push out only its own oldest', async () => {
    const p = await start()
    const mine = await startWeb(p, local)
    const owner = await startWeb(p)
    const flows = []
    for (let i = 0; i <= AWAY_MAX; i++) flows.push(await startWeb(p, away, VIEWER))
    const finish = (f: typeof mine, via: Send | typeof local, email = OWNER) => (via as Send)(p, 'POST', '/_console/signin/finish', { code: CODE, state: f.q.get('state') }, { cookie: f.cookie }, email)
    expect((await finish(flows[0], away, VIEWER)).status).toBe(400)
    expect((await finish(flows[1], away, VIEWER)).status).toBe(200)
    expect((await finish(owner, away)).status).toBe(200)
    expect((await finish(mine, local)).status).toBe(200)
  })

  it('one email\'s sessions push out only its own oldest, revoked', async () => {
    const p = await start()
    const mine = await signIn(p, local)
    const other = await signIn(p, away, VIEWER)
    const first = await signIn(p)
    for (let i = 0; i < AWAY_MAX - 1; i++) await signIn(p)
    expect(await session(p, first)).toMatchObject({ decide: 'signed-in' })
    expect(revoked()).toEqual([])
    const last = await signIn(p)
    expect(await session(p, first)).toMatchObject({ decide: 'signed-out' })
    expect(revoked()).toHaveLength(1)
    for (const [c, via, email] of [[last, away, OWNER], [other, away, VIEWER], [mine, local, OWNER]] as const) expect(await session(p, c, via, email)).toMatchObject({ decide: 'signed-in' })
  })

  it('a viewer\'s item reads are counted, so nobody can push out a pending decision nonce; the owner\'s are not', async () => {
    const emails = Array.from({ length: 100 }, (_, i) => `v${i}@example.com`)
    const p = await start({ config: { ...CONFIG, approvedEmails: [OWNER, VIEWER, ...emails.slice(2)] } })
    vi.useFakeTimers({ toFake: ['Date'], now: Math.ceil(Date.now() / 60_000) * 60_000 })
    const from = Date.now()
    const cookie = await signIn(p)
    const max = awayItemReads(100)
    const read = (body: unknown, email: string, over: Headers = {}) => away(p, 'POST', '/v1/status', body, over, email)
    for (let i = 0; i < max; i++) expect((await read({ key: KEY }, VIEWER)).status).toBe(200)
    expect((await read({ key: KEY }, VIEWER)).status).toBe(429)
    // Not dodged by another Host; the list read needs no nonce; the owner signed in here is not counted.
    expect((await read({ key: KEY }, VIEWER, { host: LOCAL, origin: `http://${LOCAL}` })).status).toBe(429)
    expect((await read({}, VIEWER)).status).toBe(200)
    for (let i = 0; i < max + 5; i++) expect((await read({ key: KEY }, OWNER, { cookie })).status).toBe(200)
    expect((await away(p, 'POST', '/_console/decide', ACCEPT, { cookie })).status).toBe(200)
    vi.setSystemTime(from + 60_000)
    expect((await read({ key: KEY }, VIEWER)).status).toBe(200)
  })

  it('all emails together stay under the 1024 nonces the factory keeps, over any two minutes', () => {
    for (let n = 1; n <= 400; n++) expect(2 * n * awayItemReads(n)).toBeLessThanOrEqual(800)
  })
})

describe('reads at the remote address', () => {
  it('fromGitHub off: with the read key and no person, the review card too', async () => {
    const p = await start()
    const cookie = await signIn(p)
    calls = []
    for (const [path, body] of [['/v1/status', {}], ['/v1/needs-you', {}], ['/v1/review/card', { key: KEY }]] as const) expect((await away(p, 'POST', path, body, { cookie })).status).toBe(200)
    expect(asked().map(c => c.user)).toEqual([undefined, undefined, undefined])
  })

  it('fromGitHub on: as the signed-in owner, and refused signed out', async () => {
    world.rolesOn = true
    const p = await start()
    const cookie = await signIn(p)
    calls = []
    expect((await away(p, 'POST', '/v1/needs-you', {}, { cookie })).status).toBe(200)
    expect(asked()[0].user).toContain('access-')
    calls = []
    expect((await away(p, 'POST', '/v1/needs-you', {})).status).toBe(422)
    expect((await away(p, 'POST', '/v1/needs-you', {}, { cookie }, VIEWER)).status).toBe(422)
    expect(asked()).toEqual([])
  })
})
