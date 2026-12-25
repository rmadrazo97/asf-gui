import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { request, type IncomingHttpHeaders, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { GH101 } from '../src/fixtures.ts'
import { LIVE_CONFIG } from '../src/fixtures/v1-live.ts'
import {
  AWAY_CONFIG_RETRY_MS, AWAY_COOKIE, AWAY_MAX, AWAY_NO_EXPIRY, AWAY_NOT_OWNER, AWAY_OUTCOME_UNKNOWN, AWAY_SIGN_IN, AWAY_SIGNINS_PER_MIN, AWAY_UNKNOWN, GITHUB_TOKEN_URL, NOT_OWNER_MS, SESSION_MS,
} from './decide.ts'
import { awayItemReads, createProxyServer } from './proxy.ts'
import { createRemoteAccess, loadRemoteAccess, parseRemoteConfig, RemoteDecisionsError, type RemoteConfig } from './remote.ts'
import { GITHUB_API } from './signin-web.ts'

// Decisions from the remote address (the `decisions` block of remote.yaml). Access tokens are signed with a key made here and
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
const CONFIG: RemoteConfig = { hostname: HOST, access: { teamDomain: TEAM, aud: 'aud-1' }, approvedEmails: [OWNER, VIEWER], decider: OWNER }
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
type Whoami = 'owner' | 'other' | 'no-login' | 'stranger' | 'refused' | 'ended' | 'malformed' | 'error' | 'down' | 'old'
interface World {
  whoami: Whoami
  rolesOn: boolean
  doors: string[]
  signIn: boolean
  configDown: boolean
  token: Record<string, unknown>
  /** Runs while the factory answers whoami, or the plan read of a decision. */
  /** GitHub's answer to a revoke. */
  revoke: number
  /** How the factory answers accept and retry: fully, or breaking off before or inside its answer. */
  breaks: 'refused' | 'before' | 'inside' | null
  during: Partial<Record<'whoami' | 'plan' | 'config' | 'token', () => Promise<void>>>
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
  if (url === GITHUB_TOKEN_URL) await world.during.token?.()
  if (url === GITHUB_TOKEN_URL) return reply({ access_token: secret('access', String(++minted)), expires_in: 28800, refresh_token: REFRESH, refresh_token_expires_in: 15897600, token_type: 'bearer', scope: '', ...world.token })
  if (url === `${GITHUB_API}/applications/${CLIENT_ID}/token`) return new Response(null, { status: world.revoke })
  if (url === `${UPSTREAM}/v1/config`) {
    await world.during.config?.()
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
      case 'stranger': return reply({ error: { code: 'refused', message: 'you hold no level in this factory', rule: 'not-a-member' } }, 422)
      case 'refused': return reply({ error: { code: 'refused', message: 'try later', rule: 'level-unreadable' } }, 422)
      case 'ended': return reply({ error: { code: 'unauthorized', message: 'no', rule: 'user-token' } }, 401)
      case 'malformed': return reply({ owner: 'true' })
      case 'error': return reply({ error: { code: 'unavailable', message: 'no' } }, 503)
      case 'down': throw new TypeError('fetch failed')
      case 'old': return reply({ error: 'not-found' }, 404)
    }
  }
  if (url === `${UPSTREAM}/v1/status`) {
    if (user) await world.during.plan?.()
    return reply({ ...GH101, decisionNonce: NONCE })
  }
  if (world.breaks && (url.endsWith('/v1/accept') || url.endsWith('/v1/retry'))) {
    if (world.breaks === 'refused') throw new TypeError('fetch failed', { cause: Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }) })
    if (world.breaks === 'before') throw new DOMException('timed out', 'TimeoutError')
    return new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"ok"')); c.error(new Error('broke off')) } }))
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
  world = { whoami: 'owner', rolesOn: false, doors: ['cli', 'console'], signIn: true, configDown: false, token: {}, revoke: 204, breaks: null, during: {} }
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

type Headers = Record<string, string | string[] | undefined>
async function send(p: Proxy, method: string, path: string, headers: Headers, body?: unknown): Promise<Reply> {
  const r = await new Promise<Reply>((ok, fail) => {
    const clean = Object.fromEntries(Object.entries(headers).filter((e): e is [string, string | string[]] => e[1] !== undefined))
    // Raw name and value pairs, so a repeated header is sent as that many lines.
    const lines = Object.entries(clean).flatMap(([k, v]) => [v].flat().flatMap(x => [k, x]))
    const req = request({ socketPath: p.sock, method, path, headers: lines as unknown as Record<string, string>, setHost: false }, res => {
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
    req.end(body === undefined || Buffer.isBuffer(body) ? body : JSON.stringify(body))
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
  const yaml = (lines: string, host = HOST) => `hostname: ${host}\naccess:\n  teamDomain: ${TEAM}\n  aud: aud-1\napprovedEmails:\n  - ${OWNER}\n${lines}`
  const ON = `decisions:\n  signIn: github\n  ownerEmail: ${OWNER}\n`

  it('no block is off; the block names the one email, in any case', () => {
    expect(parseRemoteConfig(yaml(''))).not.toHaveProperty('decider')
    expect(parseRemoteConfig(yaml(ON)).decider).toBe(OWNER)
    expect(parseRemoteConfig(yaml(ON.replace(OWNER, 'Owner@Example.com'))).decider).toBe(OWNER)
  })

  it.each([
    ['decisions:', 'must be a block'], ['decisions: off', 'must be a block'], ['decisions: false', 'must be a block'], ['decisions: github', 'must be a block'],
    ['decisions:\n  - github', 'must be a block'],
    [`decisions:\n  ownerEmail: ${OWNER}`, 'signIn must be github'], [`decisions:\n  signIn: GitHub\n  ownerEmail: ${OWNER}`, 'signIn must be github'],
    [`decisions:\n  signin: github\n  ownerEmail: ${OWNER}`, 'not signin'], [`${ON}  extra: 1`, 'not extra'],
    ['decisions:\n  signIn: github', 'ownerEmail must be one of approvedEmails'], ['decisions:\n  signIn: github\n  ownerEmail:', 'ownerEmail must be one of approvedEmails'],
    ['decisions:\n  signIn: github\n  ownerEmail: other@example.com', 'ownerEmail must be one of approvedEmails'],
  ])('%j stops the start, not a warning', async (lines, why) => {
    const file = join(tmp, `bad-${n++}.yaml`)
    await writeFile(file, yaml(`${lines}\n`))
    const warned: string[] = []
    const got = await loadRemoteAccess(file, l => warned.push(l)).catch((e: unknown) => e)
    expect(got).toBeInstanceOf(RemoteDecisionsError)
    expect((got as Error).message).toContain(file)
    expect((got as Error).message).toContain(why)
    expect(warned).toEqual([])
  })

  it.each([
    ['the block indented by one space', (t: string) => t.replace('decisions:', ' decisions:')],
    ['another mistake in a file with the block', (t: string) => t.replace('  aud: aud-1\n', '')],
    ['the setting written inside `access`', (t: string) => t.replace(/decisions:\n(?: .*\n)*/, '').replace('  aud: aud-1\n', '  aud: aud-1\n  decisions: github\n')],
    ['a line it cannot read', (t: string) => `${t}what is this\n`],
  ])('%s stops the start', async (_, spoil) => {
    const file = join(tmp, `spoilt-${n++}.yaml`)
    const warned: string[] = []
    await writeFile(file, spoil(yaml(ON)))
    await expect(loadRemoteAccess(file, l => warned.push(l))).rejects.toBeInstanceOf(RemoteDecisionsError)
    expect(warned).toEqual([])
  })

  it('a mistake in a file with no `decisions` line only warns, as before', async () => {
    const file = join(tmp, `spoilt-${n++}.yaml`)
    const warned: string[] = []
    await writeFile(file, yaml('# decisions:\n').replace('  aud: aud-1\n', ''))
    expect(await loadRemoteAccess(file, l => warned.push(l))).toBeNull()
    expect(warned).toEqual([`asf-gui: ${file}: access.aud is missing; remote access is off`])
  })

  it('a key that only starts like `decisions` is an unknown key: one warning, no stop', async () => {
    const file = join(tmp, `alike-${n++}.yaml`)
    await writeFile(file, yaml('decisions-old: x\n'))
    const warned: string[] = []
    expect((await loadRemoteAccess(file, l => warned.push(l)))?.config).not.toHaveProperty('decider')
    expect(warned).toEqual([expect.stringContaining('not known: decisions-old (')])
  })

  it('a top-level key it does not know is ignored, with one warning', async () => {
    const file = join(tmp, `unknown-${n++}.yaml`)
    await writeFile(file, yaml(`${ON.replace('decisions', 'decision')}other: x\n`))
    const warned: string[] = []
    const got = await loadRemoteAccess(file, l => warned.push(l))
    expect(got?.config).not.toHaveProperty('decider')
    expect(warned).toEqual([`asf-gui: ${file}: ignored, not known: decision, other (known: hostname, access, approvedEmails, decisions)`])
    await writeFile(file, yaml(ON))
    await loadRemoteAccess(file, l => warned.push(l))
    expect(warned).toHaveLength(1)
  })

  it.each(['localhost', 'console.localhost', '127.0.0.1', '10.0.0.7', 'console', '-a.example.com'])('needs a public host name, not %s', host => {
    expect(() => parseRemoteConfig(yaml(ON, host))).toThrow(RemoteDecisionsError)
  })
})

describe('view only, as before: the setting off, or on for anyone but its one email', () => {
  const { decider: _on, ...OFF } = CONFIG

  it.each([['off', OFF, OWNER], ['on, another approved email', CONFIG, VIEWER]])('%s: answers word for word as before, and asks nobody', async (_, config, email) => {
    const p = await start({ config })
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
      ['GET', '/_console.json', undefined, 200, { apiPort: 7461, email, signIn: { web: 'on' }, review: { secret: 'missing' } }],
    ]
    for (const [method, path, body, status, answer] of table) {
      const r = await away(p, method, path, body, {}, email)
      expect([path, r.status, r.json]).toEqual([path, status, answer])
      expect(r.headers['set-cookie']).toBeUndefined()
    }
    expect(calls).toEqual([])
    expect((await away(p, 'GET', '/_console/signin/callback', undefined, {}, email)).status).toBe(403)
  })

  it('off: no new header, any allowed Origin with any allowed Host, repeated and proxy headers as before', async () => {
    const p = await start({ config: OFF })
    const page = await away(p, 'GET', '/')
    expect([page.status, page.headers['content-security-policy']]).toEqual([200, undefined])
    expect((await local(p, 'POST', '/v1/status', {}, { origin: ORIGIN })).status).toBe(200)
    expect((await local(p, 'POST', '/v1/status', {}, { 'x-forwarded-for': '10.0.0.7' })).status).toBe(200)
    expect((await local(p, 'GET', '/_console.json', undefined, { host: [LOCAL, 'evil.example'] })).status).toBe(200)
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
    expect(cookieOf(done).split('=')[0]).toBe(AWAY_COOKIE)
    expect(AWAY_COOKIE).toMatch(/^__Host-/)
    expect(setCookie(done)).toContain('; Path=/;')
    expect(Number(/Max-Age=(\d+)/.exec(setCookie(done))?.[1])).toBeLessThanOrEqual(SESSION_MS / 1000)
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
    expect((await local(p, 'POST', '/_console/signin/finish', body(a), { cookie: `asf_console=${a.cookie.split('=')[1]}` })).status).toBe(400)
    expect((await away(p, 'POST', '/_console/signin/finish', body(a), { cookie: a.cookie }, VIEWER)).status).toBe(403)
    expect((await away(p, 'POST', '/_console/signin/finish', body(l), { cookie: `${AWAY_COOKIE}=${l.cookie.split('=')[1]}` })).status).toBe(400)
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
  it.each<Whoami>(['other', 'stranger'])('%s: no session, the token revoked at once, back to the page as not-owner', async who => {
    world.whoami = who
    const p = await start()
    const { cookie, q } = await startWeb(p)
    const r = await away(p, 'POST', '/_console/signin/finish', { code: CODE, state: q.get('state') }, { cookie })
    expect([r.status, r.json]).toEqual([200, { state: 'not-owner', code: 'not-owner', returnTo: '/#home' }])
    expect(revoked()).toHaveLength(1)
    const mark = cookieOf(r)
    expect(await session(p, mark)).toEqual({ decide: 'signed-out', decisions: 'on', signIn: 'web', code: 'not-owner' })
    calls = []
    expect((await away(p, 'POST', '/_console/whoami', {}, { cookie: mark })).json).toEqual({ viewer: 'remote' })
    expect((await away(p, 'POST', '/_console/decide', ACCEPT, { cookie: mark })).status).toBe(401)
    expect((await away(p, 'POST', '/_console/act', RETRY, { cookie: mark })).status).toBe(401)
    expect(calls).toEqual([])
    // It ends by itself.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + NOT_OWNER_MS + 1000 })
    expect(await session(p, mark)).not.toHaveProperty('code')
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

  it.each<Whoami>(['ended', 'malformed', 'no-login', 'refused', 'error', 'down'])('%s: the factory cannot say, so no session and the token is revoked', async who => {
    world.whoami = who
    const p = await start()
    const { cookie, q } = await startWeb(p)
    const r = await away(p, 'POST', '/_console/signin/finish', { code: CODE, state: q.get('state') }, { cookie })
    expect([r.status, r.json]).toEqual([503, { state: 'could-not-check', code: 'could-not-check', error: AWAY_UNKNOWN }])
    expect(setCookie(r)).toMatch(/^__Host-asf_console_remote=; .*Max-Age=0/)
    expect(revoked()).toHaveLength(1)
    expect(await session(p, cookie)).toMatchObject({ decide: 'signed-out' })
  })

  it.each([['/_console/decide', ACCEPT], ['/_console/act', RETRY]] as const)('%s: a session no longer the owner\'s is refused, ended and revoked', async (path, body) => {
    const p = await start()
    const cookie = await signIn(p)
    for (const who of ['error', 'down', 'malformed', 'no-login', 'refused'] as const) {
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

  it.each([['other', 'not-owner'], ['stranger', 'not-owner'], ['ended', undefined]] as const)('whoami %s ends the session', async (who, code) => {
    const p = await start()
    const cookie = await signIn(p)
    world.whoami = who
    const r = await away(p, 'POST', '/_console/whoami', {}, { cookie })
    expect(['remote', 'signed-out']).toContain(r.json.viewer)
    expect((await session(p, cookieOf(r))).code).toBe(code)
    expect(await session(p, cookie)).toMatchObject({ decide: 'signed-out' })
  })

  it.each([
    ['owner', 'signed-in', 0, false], ['other', 'remote', 1, true], ['stranger', 'remote', 1, true], ['ended', 'signed-out', 0, true],
    ['no-login', 'unknown', 0, false], ['refused', 'unknown', 0, false], ['malformed', 'unknown', 0, false], ['error', 'unknown', 0, false],
    ['down', 'unknown', 0, false], ['old', 'old-factory', 0, false],
  ] as const)('whoami %s: viewer %s, %i revoked, cookie changed %s', async (who, viewer, revokes, changed) => {
    const p = await start()
    const cookie = await signIn(p)
    world.whoami = who
    const r = await away(p, 'POST', '/_console/whoami', {}, { cookie })
    expect([r.status, r.json.viewer, revoked().length, r.headers['set-cookie'] !== undefined]).toEqual([200, viewer, revokes, changed])
    // Whatever it says, only the owner acts.
    expect((await away(p, 'POST', '/_console/act', RETRY, { cookie })).status === 200).toBe(who === 'owner')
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
    ['an unknown session', () => ({ cookie: `${AWAY_COOKIE}=${'A'.repeat(43)}` })],
    ['the remote name, then a loopback Host line', () => ({ host: [HOST, LOCAL] })],
    ['a loopback Host line, then the remote name', () => ({ host: [LOCAL, HOST] })],
    ['the remote Host line twice', () => ({ host: [HOST, HOST] })],
    ['the Origin line twice', () => ({ origin: [ORIGIN, ORIGIN] })],
    ['the Access token line twice', () => ({ 'cf-access-jwt-assertion': [jwt(OWNER), jwt(OWNER)] })],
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
    expect(asked()).toEqual([])
  })

  it('a sign-out while whoami is read stops an act', async () => {
    const p = await start()
    const cookie = await signIn(p)
    world.during.whoami = async () => { world.during = {}; await away(p, 'POST', '/_console/signout', {}, { cookie }) }
    expect((await away(p, 'POST', '/_console/act', RETRY, { cookie })).status).toBe(401)
    expect(sent('/v1/retry')).toEqual([])
  })

  it.each([['/_console/decide', ACCEPT], ['/_console/act', RETRY]] as const)('%s: a token revoked at GitHub is refused and ends the session', async (path, body) => {
    const p = await start()
    const cookie = await signIn(p)
    world.whoami = 'ended'
    expect((await away(p, 'POST', path, body, { cookie })).status).toBe(401)
    world.whoami = 'owner'
    expect((await away(p, 'POST', path, body, { cookie })).status).toBe(401)
    expect([...sent('/v1/accept'), ...sent('/v1/retry')]).toEqual([])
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
    // The two cookies have their own names; the ids are swapped too, so the place itself is checked.
    const mineAway = `${AWAY_COOKIE}=${mine.split('=')[1]}`
    const farHere = `asf_console=${far.split('=')[1]}`
    calls = []
    for (const c of [mine, mineAway]) expect(await session(p, c)).toMatchObject({ decide: 'signed-out' })
    expect(await session(p, farHere, local)).toMatchObject({ decide: 'signed-out' })
    expect((await away(p, 'POST', '/_console/decide', ACCEPT, { cookie: mineAway })).status).toBe(401)
    expect((await local(p, 'POST', '/_console/decide', ACCEPT, { cookie: farHere })).status).toBe(401)
    expect(await session(p, far, local)).toMatchObject({ decide: 'signed-out' })
    expect((await away(p, 'POST', '/_console/decide', ACCEPT, { cookie: mine })).status).toBe(401)
    expect((await away(p, 'POST', '/_console/act', RETRY, { cookie: mine })).status).toBe(401)
    expect((await local(p, 'POST', '/_console/decide', ACCEPT, { cookie: far })).status).toBe(401)
    expect((await local(p, 'POST', '/_console/act', RETRY, { cookie: far })).status).toBe(401)
    expect(asked()).toEqual([])
    expect(await session(p, mine, local)).toMatchObject({ decide: 'signed-in' })
    expect(await session(p, far)).toMatchObject({ decide: 'signed-in' })
  })

  it('a start or a sign-out with the other place\'s id ends nothing there', async () => {
    const p = await start()
    const mine = await signIn(p, local)
    const flow = await startWeb(p, local)
    const far = await signIn(p)
    calls = []
    const id = (c: string) => c.split('=')[1]
    for (const c of [mine, flow.cookie]) {
      await startWeb(p, away, OWNER, `${AWAY_COOKIE}=${id(c)}`)
      await away(p, 'POST', '/_console/signout', {}, { cookie: `${AWAY_COOKIE}=${id(c)}` })
    }
    await away(p, 'POST', '/_console/signout', {}, { cookie: far }, VIEWER)
    await startWeb(p, local, OWNER, `asf_console=${id(far)}`)
    await local(p, 'POST', '/_console/signout', {}, { cookie: `asf_console=${id(far)}` })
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
  it('starts and finishes a minute at the remote address; other emails and this computer are not counted', async () => {
    const p = await start()
    vi.useFakeTimers({ toFake: ['Date'], now: Math.ceil(Date.now() / 60_000) * 60_000 })
    const from = Date.now()
    const burst = async (path: string, body: unknown) => {
      for (let i = 0; i < AWAY_SIGNINS_PER_MIN + 2; i++) expect((await away(p, 'POST', path, body, {}, VIEWER)).status).toBe(403)
      for (let i = 0; i < AWAY_SIGNINS_PER_MIN; i++) expect((await away(p, 'POST', path, body)).status).not.toBe(429)
      expect((await away(p, 'POST', path, body)).status).toBe(429)
    }
    await burst('/_console/signin/web', {})
    await burst('/_console/signin/finish', {})
    await signIn(p, local)
    vi.setSystemTime(from + 60_000)
    await signIn(p)
  })

  it('remote pending sign-ins push out only the oldest remote one', async () => {
    const p = await start()
    const mine = await startWeb(p, local)
    const flows = []
    for (let i = 0; i <= AWAY_MAX; i++) flows.push(await startWeb(p))
    const finish = (f: typeof mine, via: Send | typeof local) => (via as Send)(p, 'POST', '/_console/signin/finish', { code: CODE, state: f.q.get('state') }, { cookie: f.cookie })
    expect((await finish(flows[0], away)).status).toBe(400)
    expect((await finish(flows[1], away)).status).toBe(200)
    expect((await finish(mine, local)).status).toBe(200)
  })

  it('running finishes: a new one past the cap ends the oldest, whose token is revoked', async () => {
    const p = await start()
    vi.useFakeTimers({ toFake: ['Date'], now: Math.ceil(Date.now() / 60_000) * 60_000 })
    const waiting: (() => void)[] = []
    world.during.whoami = () => new Promise(ok => { waiting.push(ok) })
    const runs: Promise<Reply>[] = []
    for (let i = 0; i <= AWAY_MAX; i++) {
      const f = await startWeb(p)
      runs.push(away(p, 'POST', '/_console/signin/finish', { code: CODE, state: f.q.get('state') }, { cookie: f.cookie }))
      await vi.waitFor(() => expect(waiting).toHaveLength(i + 1))
    }
    for (const ok of waiting) ok()
    expect((await Promise.all(runs)).map(r => r.status)).toEqual([503, ...Array.from({ length: AWAY_MAX }, () => 200)])
    expect(revoked()).toHaveLength(1)
  })

  it('remote sessions push out only the oldest remote one, revoked', async () => {
    const p = await start()
    vi.useFakeTimers({ toFake: ['Date'], now: Math.ceil(Date.now() / 60_000) * 60_000 })
    const mine = await signIn(p, local)
    const first = await signIn(p)
    for (let i = 0; i < AWAY_MAX - 1; i++) await signIn(p)
    expect(await session(p, first)).toMatchObject({ decide: 'signed-in' })
    expect(revoked()).toEqual([])
    const last = await signIn(p)
    expect(await session(p, first)).toMatchObject({ decide: 'signed-out' })
    expect(revoked()).toHaveLength(1)
    for (const [c, via] of [[last, away], [mine, local]] as const) expect(await session(p, c, via)).toMatchObject({ decide: 'signed-in' })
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
    for (const path of ['/v1/needs-you', '/v1/access/people', '/v1/review/card']) {
      const r = await away(p, 'POST', path, {})
      expect([r.status, r.json.error]).toMatchObject([422, { message: AWAY_SIGN_IN, rule: 'sign-in-again' }])
      expect(AWAY_SIGN_IN).not.toContain('this computer')
    }
    expect((await away(p, 'POST', '/v1/needs-you', {}, {}, VIEWER)).json.error).toMatchObject({ message: 'sign in on this computer to see this' })
    expect((await away(p, 'POST', '/v1/needs-you', {}, { cookie }, VIEWER)).status).toBe(422)
    expect(asked()).toEqual([])
  })
})

describe('the rest, with the setting on', () => {
  it('Host and Origin must be the same place\'s', async () => {
    const p = await start()
    expect((await local(p, 'POST', '/v1/status', {}, { origin: ORIGIN })).status).toBe(403)
    expect((await local(p, 'POST', '/v1/status', {}, { origin: undefined, referer: `${ORIGIN}/` })).status).toBe(403)
    expect((await away(p, 'POST', '/v1/status', {}, { origin: `http://${LOCAL}` })).status).toBe(403)
    expect((await away(p, 'POST', '/v1/status', {}, { origin: undefined, referer: `http://${LOCAL}/` })).status).toBe(403)
    expect((await local(p, 'POST', '/v1/status', {})).status).toBe(200)
    expect((await away(p, 'POST', '/v1/status', {})).status).toBe(200)
  })

  it.each(['forwarded', 'via', 'x-real-ip', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto'])('a loopback Host with %s is not local', async name => {
    const p = await start()
    const cookie = await signIn(p, local)
    expect((await local(p, 'POST', '/_console/act', RETRY, { cookie, [name]: 'x' })).status).toBe(403)
    expect((await local(p, 'GET', '/', undefined, { [name]: 'x' })).status).toBe(403)
    expect(sent('/v1/retry')).toEqual([])
  })

  it('a GET with two Host lines is refused too', async () => {
    const p = await start()
    for (const host of [[HOST, LOCAL], [LOCAL, HOST], [LOCAL, LOCAL]]) expect((await away(p, 'GET', '/_console/session', undefined, { host })).status).toBe(403)
  })

  it('the page and every answer at the remote address may not be framed; the page runs its own scripts only', async () => {
    const p = await start()
    const page = `<!doctype html><script>var a = 1</script><script type="module" src="/a.js"></script>`
    await writeFile(join(tmp, 'dist', 'page.html'), page)
    const csp = (await away(p, 'GET', '/page.html')).headers['content-security-policy']
    expect(csp).toBe(`default-src 'none'; script-src 'self' 'sha256-${createHash('sha256').update('var a = 1').digest('base64')}'; connect-src 'self'; img-src 'self' data:; `
      + "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
    for (const r of [await away(p, 'GET', '/_console/session'), await away(p, 'POST', '/v1/status', {}), await away(p, 'GET', '/nothing'), await away(p, 'GET', '/', undefined, { 'cf-access-jwt-assertion': undefined })]) {
      expect(r.headers['content-security-policy']).toBe("frame-ancestors 'none'")
    }
    expect((await local(p, 'GET', '/page.html')).headers).not.toHaveProperty('content-security-policy')
  })

  it('logs one line for a remote sign-in, decision and act, with no email', async () => {
    const p = await start()
    const cookie = await signIn(p)
    await away(p, 'POST', '/_console/decide', ACCEPT, { cookie })
    await away(p, 'POST', '/_console/act', RETRY, { cookie })
    await away(p, 'POST', '/_console/act', { action: 'retry\nx', input: { key: 'no key' } }, { cookie })
    world.whoami = 'other'
    await away(p, 'POST', '/_console/act', RETRY, { cookie })
    expect(p.logs.filter(l => l.startsWith('remote '))).toEqual(['remote sign-in signed-in', `remote accept ${KEY} 200`, `remote retry ${KEY} 200`, 'remote unknown - 400', `remote retry ${KEY} 403`])
    expect(p.logs.join()).not.toContain('@')
  })
})

describe('the shared code: a finish with no flow of its own', () => {
  it.each([null, { ...CONFIG, decider: undefined }, CONFIG])('leaves a live local session signed in', async config => {
    const p = await start({ config })
    const cookie = await signIn(p, local)
    const r = await local(p, 'POST', '/_console/signin/finish', { code: CODE, state: 'S'.repeat(43) }, { cookie })
    expect([r.status, r.headers['set-cookie']]).toEqual([400, undefined])
    expect(await session(p, cookie, local)).toMatchObject({ decide: 'signed-in' })
  })

  it.each([['remote', away], ['local', local]] as const)('%s: a second finish that answers late does not clear the first one\'s cookie', async (_, via) => {
    const p = await start()
    const f = await startWeb(p, via)
    const finish = () => (via as Send)(p, 'POST', '/_console/signin/finish', { code: CODE, state: f.q.get('state') }, { cookie: f.cookie })
    const first = await finish()
    const second = await finish()
    expect([first.status, second.status, second.headers['set-cookie']]).toEqual([200, 400, undefined])
    expect(await session(p, cookieOf(first), via)).toMatchObject({ decide: 'signed-in' })
  })
})

describe('the shared code: a body with a byte-order mark', () => {
  it.each([['no remote.yaml', null], ['off', { ...CONFIG, decider: undefined }], ['on', CONFIG]])('%s: 400, and the factory is not asked', async (_, config) => {
    const p = await start({ config })
    const bom = (text: string) => Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text)])
    for (const [path, text] of [['/v1/config', '{"refresh":true}'], ['/v1/status', `{"key":"${KEY}"}`], ['/_console/act', '{}'], ['/v1/status', '']] as const) {
      expect((await local(p, 'POST', path, bom(text))).status).toBe(400)
      if (config) expect((await away(p, 'POST', path, bom(text), {}, VIEWER)).status).toBe(400)
    }
    expect(calls).toEqual([])
  })
})

describe('when an answer does not come, or a session ends', () => {
  it.each([['before', '/_console/decide', ACCEPT, 'accept'], ['inside', '/_console/decide', ACCEPT, 'accept'], ['before', '/_console/act', RETRY, 'retry'], ['inside', '/_console/act', RETRY, 'retry']] as const)(
    'the factory breaks off %s its answer (%s): 502 outcome-unknown, and the log has its line', async (breaks, path, body, action) => {
      const p = await start()
      const cookie = await signIn(p)
      world.breaks = breaks
      const r = await away(p, 'POST', path, body, { cookie })
      expect([r.status, r.json]).toEqual([502, { error: AWAY_OUTCOME_UNKNOWN, code: 'outcome-unknown' }])
      expect(sent(`/v1/${action}`)).toHaveLength(1)
      expect(p.logs).toContain(`remote ${action} ${KEY} 502`)
      // On this computer the answer is as before.
      const mine = await signIn(p, local)
      expect((await local(p, 'POST', path, body, { cookie: mine })).json).not.toHaveProperty('code')
    })

  it.each([['/_console/decide', ACCEPT], ['/_console/act', RETRY]] as const)('%s: a connection never made is still `factory unreachable`', async (path, body) => {
    const p = await start()
    const cookie = await signIn(p)
    world.breaks = 'refused'
    const r = await away(p, 'POST', path, body, { cookie })
    expect([r.status, r.json]).toEqual([502, { error: 'factory unreachable' }])
  })

  it('a remote session is never refreshed, near its token\'s end too', async () => {
    const p = await start()
    const cookie = await signIn(p)
    const swaps = () => calls.filter(c => c.url === GITHUB_TOKEN_URL).length
    expect(swaps()).toBe(1)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + SESSION_MS - 60_000 })
    expect((await away(p, 'POST', '/_console/act', RETRY, { cookie })).status).toBe(200)
    expect(await session(p, cookie)).toMatchObject({ decide: 'signed-in' })
    expect(swaps()).toBe(1)
    vi.setSystemTime(Date.now() + 61_000)
    expect(await session(p, cookie)).toMatchObject({ decide: 'signed-out' })
    expect(swaps()).toBe(1)
  })

  it('a throw before the action is sent is logged too', async () => {
    const p = await start()
    const cookie = await signIn(p)
    world.during.plan = async () => { throw new Error('x') }
    expect((await away(p, 'POST', '/_console/decide', ACCEPT, { cookie })).status).toBe(502)
    expect(p.logs).toContain(`remote accept ${KEY} 502`)
  })

  it('a remote sign-out ends the finish still running, whose token is revoked; a local one does not', async () => {
    const p = await start()
    for (const [via, status] of [[local, 200], [away, 503]] as const) {
      let go = () => {}
      const held = new Promise<void>(ok => { go = ok })
      world.during.whoami = () => held
      calls = []
      const f = await startWeb(p)
      const run = away(p, 'POST', '/_console/signin/finish', { code: CODE, state: f.q.get('state') }, { cookie: f.cookie })
      await vi.waitFor(() => expect(sent('/v1/whoami')).toHaveLength(1))
      expect((await (via as Send)(p, 'POST', '/_console/signout', {})).status).toBe(200)
      go()
      expect((await run).status).toBe(status)
      expect(revoked()).toHaveLength(status === 200 ? 0 : 1)
      world.during = {}
    }
  })

  it('a remote session that reaches its end has its token revoked', async () => {
    world.token = { expires_in: 100_000 }
    const p = await start()
    const cookie = await signIn(p)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + SESSION_MS + 1000 })
    expect(revoked()).toEqual([])
    expect(await session(p, cookie)).toMatchObject({ decide: 'signed-out' })
    await vi.waitFor(() => expect(revoked()).toHaveLength(1))
  })

  it('and that needs no request', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'performance'] })
    const p = await start()
    await signIn(p)
    // GitHub's answer for a token that has ended by itself: not a failure to log.
    world.revoke = 404
    await vi.advanceTimersByTimeAsync(SESSION_MS + 2000)
    expect(revoked()).toHaveLength(1)
    expect(p.logs).not.toContain('sign-in revoke failed')
  })

  it('setting this computer\'s clock back does not make a remote session longer', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] })
    const from = Date.now()
    const p = await start()
    const cookie = await signIn(p)
    vi.advanceTimersByTime(SESSION_MS - 60_000)
    vi.setSystemTime(from)
    expect(await session(p, cookie)).toMatchObject({ decide: 'signed-in' })
    vi.advanceTimersByTime(120_000)
    expect((await away(p, 'POST', '/_console/act', RETRY, { cookie })).status).toBe(401)
    expect(sent('/v1/retry')).toEqual([])
  })

  it.each([undefined, 0, -1, '28800', null])('a GitHub token with expires_in %j is revoked, with no session', async expires_in => {
    world.token = { expires_in }
    const p = await start()
    const f = await startWeb(p)
    const r = await away(p, 'POST', '/_console/signin/finish', { code: CODE, state: f.q.get('state') }, { cookie: f.cookie })
    expect([r.status, r.json]).toEqual([502, { state: 'no-expiry', code: 'no-expiry', error: AWAY_NO_EXPIRY }])
    expect(revoked()).toHaveLength(1)
    expect(sent('/v1/whoami')).toEqual([])
    // On this computer it is as before.
    await signIn(p, local)
  })

  it('a failed revoke at sign-out is logged, and the session ends all the same', async () => {
    const p = await start()
    const cookie = await signIn(p)
    world.revoke = 500
    await away(p, 'POST', '/_console/signout', {}, { cookie })
    expect(p.logs).toContain('sign-in revoke failed')
    expect(await session(p, cookie)).toMatchObject({ decide: 'signed-out' })
  })

  it('a failed config read is asked again after 3 seconds, not on every request', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const p = await start()
    world.configDown = true
    for (let i = 0; i < 5; i++) expect(await session(p)).toMatchObject({ decide: 'off', code: 'unavailable' })
    expect(sent('/v1/config')).toHaveLength(1)
    world.configDown = false
    vi.setSystemTime(Date.now() + AWAY_CONFIG_RETRY_MS)
    expect(await session(p)).toMatchObject({ decide: 'signed-out' })
    expect(sent('/v1/config')).toHaveLength(2)
  })

  it('a config read that failed for the remote address does not turn this computer\'s sign-in off', async () => {
    const p = await start()
    world.configDown = true
    expect(await session(p)).toMatchObject({ decide: 'off', code: 'unavailable' })
    await away(p, 'POST', '/v1/needs-you', {}, {}, VIEWER)
    world.configDown = false
    expect(await session(p, '', local)).toMatchObject({ decide: 'signed-out' })
  })

  it('remote requests never make this computer wait for a config read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const p = await start()
    world.configDown = true
    await local(p, 'POST', '/v1/needs-you', {})
    const before = sent('/v1/config').length
    // From here every config read hangs. This computer's own last read is 15 seconds young at most, so it asks for none.
    let go = () => {}
    const held = new Promise<void>(ok => { go = ok })
    world.during.config = () => held
    const waiting = []
    for (let i = 0; i < 4; i++) {
      vi.setSystemTime(Date.now() + AWAY_CONFIG_RETRY_MS)
      waiting.push(session(p), away(p, 'POST', '/v1/needs-you', {}, {}, VIEWER))
      await vi.waitFor(() => expect(sent('/v1/config').length).toBeGreaterThan(before))
      const began = performance.now()
      expect((await local(p, 'POST', '/v1/needs-you', {})).status).toBe(200)
      expect(await session(p, '', local)).toMatchObject({ code: 'unavailable' })
      expect(performance.now() - began).toBeLessThan(1000)
    }
    // And they share one read among themselves.
    expect(sent('/v1/config')).toHaveLength(before + 1)
    go()
    await Promise.all(waiting)
  })

  it.each([
    ['remote', away, 'could-not-check', () => { world.whoami = 'error' }], ['remote', away, 'not-owner', () => { world.whoami = 'other' }],
    ['remote', away, 'no-expiry', () => { world.token = { expires_in: undefined } }], ['remote', away, 'refused', () => { world.token = { access_token: undefined, error: 'bad_verification_code' } }],
    ['local', local, 'refused', () => { world.token = { access_token: undefined, error: 'bad_verification_code' } }],
  ] as const)('%s: a finish that fails late leaves the cookie of a newer sign-in alone', async (_, via, _why, spoil) => {
    const send = via as Send
    const p = await start()
    const f = await startWeb(p, send)
    let go = () => {}
    const held = new Promise<void>(ok => { go = ok })
    spoil()
    world.during.token = () => held
    const late = send(p, 'POST', '/_console/signin/finish', { code: CODE, state: f.q.get('state') }, { cookie: f.cookie })
    await vi.waitFor(() => expect(calls.filter(c => c.url === GITHUB_TOKEN_URL)).toHaveLength(1))
    const bad = { whoami: world.whoami, token: world.token }
    Object.assign(world, { whoami: 'owner', token: {}, during: {} })
    const cookie = await signIn(p, send)
    Object.assign(world, bad)
    go()
    const r = await late
    expect(r.json.state === 'signed-in').toBe(false)
    expect(r.headers['set-cookie']).toBeUndefined()
    world.whoami = 'owner'
    expect(await session(p, cookie, send)).toMatchObject({ decide: 'signed-in' })
  })

  it('a finish that fails with no newer sign-in still clears its cookie', async () => {
    const p = await start()
    const f = await startWeb(p)
    world.whoami = 'error'
    const r = await away(p, 'POST', '/_console/signin/finish', { code: CODE, state: f.q.get('state') }, { cookie: f.cookie })
    expect(String(r.headers['set-cookie'])).toContain('Max-Age=0')
  })
})
