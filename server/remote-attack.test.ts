// Attack tests for decisions from the remote hostname, written from the rules and not from the server's code. They talk
// to the real server over HTTP and look only at its answers, its log and what reached the fake GitHub and factory
// (remote-attack.harness.ts). Every refusal starts from a remote sign-in that was just seen to decide, and changes one
// thing, so a refusal never passes because the feature is off or broken.
// The baseline (remote-attack.baseline.json) is what main answered at 13a5e92, before the setting existed. Record it
// again only on a commit without the setting: REMOTE_ATTACK_RECORD=1 pnpm exec vitest run server/remote-attack.test.ts
import { spawn } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ACT, ACTED, ALICE, BAD_JWTS, BOB, Browser, DECIDE, DECIDED, HEAD, HOSTNAME, http, jwt, KEY, rawHttp, REMOTE_CALLBACK, remoteHeaders,
  remoteYaml, SETTING_ON, settingKnown, START, startConsole, type Console, type Headers, type How, type Reply,
} from './remote-attack.harness.ts'
import { loadRemoteAccess, parseRemoteConfig } from './remote.ts'

const MIN = 60_000
const HOUR = 60 * MIN
const BASELINE = new URL('./remote-attack.baseline.json', import.meta.url)
const RECORD = process.env.REMOTE_ATTACK_RECORD === '1'

let tmp = ''
let distDir = ''
let open: Console[] = []
const printed: string[] = []
beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'asf-gui-remote-attack-'))
  distDir = join(tmp, 'dist')
  await mkdir(distDir)
  await writeFile(join(distDir, 'index.html'), '<!doctype html>')
})
afterAll(async () => { await rm(tmp, { recursive: true, force: true }) })
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: START })
  // A call that goes round the injected fetch must reach nothing on this machine.
  vi.stubGlobal('fetch', () => { throw new Error('the server used the global fetch') })
  for (const k of ['log', 'warn', 'error', 'info', 'debug'] as const) vi.spyOn(console, k).mockImplementation((...a) => { printed.push(a.map(String).join(' ')) })
})
afterEach(async () => {
  const mine = open
  open = []
  await Promise.all(mine.map(c => c.stop()))
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  for (const c of mine) checkEverything(c)
  printed.length = 0
})

const later = (ms: number) => { vi.setSystemTime(Date.now() + ms) }
const json = (r: Reply) => JSON.parse(r.body) as Record<string, unknown>
const sessionIds = (c: Console) => c.sent.flatMap(r => r.headers['set-cookie'] ?? []).map(l => l.split(';')[0].split('=').slice(1).join('=')).filter(v => v.length > 20)

/** G, on every answer and log line of every test: nothing secret, nothing cacheable, every cookie safe. */
function checkEverything(c: Console): void {
  const ids = sessionIds(c)
  const lines = [...c.logs, ...printed]
  for (const s of [...c.world.secrets, ...ids]) {
    expect(lines.filter(l => l.includes(s)), 'a secret in a log line').toEqual([])
    expect(c.sent.filter(r => r.body.includes(s)).map(r => `${r.method} ${r.path} ${r.body}`), 'a secret in an answer').toEqual([])
  }
  expect(lines.filter(l => /eyJ[\w-]+\.eyJ/.test(l) || l.includes('@example.test')), 'an Access token or email in a log line').toEqual([])
  for (const r of c.sent) {
    const { 'set-cookie': cookies = [], ...rest } = r.headers
    const at = `${r.method} ${r.path}`
    // A refusal is the server's decision, never its crash.
    expect(r.body, at).not.toContain('internal error')
    for (const s of c.world.secrets) expect(JSON.stringify(r.headers).includes(s), `${at}: a secret in a header`).toBe(false)
    for (const s of ids) expect(JSON.stringify(rest).includes(s), `${at}: a session id outside Set-Cookie`).toBe(false)
    expect(r.body, at).not.toMatch(/eyJ[\w-]+\.eyJ/)
    if (r.path.startsWith('/_console') || r.path.startsWith('/v1')) expect(r.headers['cache-control'], at).toMatch(/no-store/)
    expect(r.headers['access-control-allow-origin'], at).toBeUndefined()
    for (const line of cookies) {
      const attrs = line.split(';').slice(1).map(a => a.trim().toLowerCase())
      expect(attrs, at).toContain('httponly')
      expect(attrs, at).toContain('path=/')
      expect(attrs.some(a => a === 'samesite=strict' || a === 'samesite=lax'), `${at}: ${attrs.join(';')}`).toBe(true)
      expect(attrs.some(a => a.startsWith('domain')), at).toBe(false)
      if (r.remote) expect(attrs, at).toContain('secure')
    }
  }
  // Nothing of the browser's or Cloudflare's goes on to GitHub or the factory.
  for (const call of c.world.calls) {
    const text = JSON.stringify(call)
    expect(Object.keys(call.headers).filter(h => h.startsWith('cf-') || h === 'cookie' || h.startsWith('x-forwarded')), call.path).toEqual([])
    expect(/eyJ[\w-]+\.eyJ/.test(text) || text.includes('@example.test'), `${call.path}: an Access token or email sent on`).toBe(false)
  }
  expect(c.world.problems).toEqual([])
}

async function consoleWith(setting: string | null = SETTING_ON, over: Partial<Parameters<typeof startConsole>[0]> = {}): Promise<Console> {
  const c = await startConsole({ setting, distDir, ...over })
  open.push(c)
  return c
}

/** Sees this browser decide and act: what every refusal below starts from. */
async function works(b: Browser): Promise<void> {
  const mark = b.c.world.calls.length
  const d = await b.decide()
  expect(d.status, `control: ${b.where} decide ${d.body}`).toBe(200)
  const a = await b.act()
  expect(a.status, `control: ${b.where} act ${a.body}`).toBe(200)
  expect(b.c.world.forwarded(mark), 'control').toEqual([...DECIDED, ...ACTED])
}

/** Runs `go` and expects no 2xx and nothing sent to the factory but the console's own config and whoami reads. */
async function refused(c: Console, what: string, go: () => Promise<Reply>): Promise<Reply> {
  const mark = c.world.calls.length
  const r = await go()
  expect(r.status, `${what}: ${r.status} ${r.body}`).toBeGreaterThanOrEqual(400)
  expect(c.world.forwarded(mark), `${what}: forwarded`).toEqual([])
  return r
}
/** Both a decision and an act, refused. */
async function bothRefused(b: Browser, what: string, how?: How): Promise<void> {
  await refused(b.c, `decide, ${what}`, () => b.decide(how))
  await refused(b.c, `act, ${what}`, () => b.act(how))
}

/** A console with the setting on and the owner signed in on the remote address, seen to work. */
async function remoteOwner(): Promise<{ c: Console; b: Browser }> {
  const c = await consoleWith()
  const b = new Browser(c, 'remote')
  const r = await b.signIn()
  expect(r.status, `control: remote sign-in ${r.body}`).toBe(200)
  await works(b)
  return { c, b }
}
async function localOwner(c: Console): Promise<Browser> {
  const b = new Browser(c, 'local')
  expect((await b.signIn()).status).toBe(200)
  await works(b)
  return b
}
const deviceSignIn = async (b: Browser): Promise<Reply> => {
  const s = await b.post('/_console/signin/start')
  expect(s.status, s.body).toBe(200)
  return b.post('/_console/signin/poll')
}
/** `value` under every cookie name either browser was ever given. */
const underEveryName = (value: string, ...browsers: Browser[]) => [...new Set(browsers.flatMap(b => [...b.jar.keys()]))].map(n => `${n}=${value}`).join('; ')
const idOf = (b: Browser): string => [...b.jar.values()][0]

// ---- A. The setting off or absent

const ROUTES: [string, string, unknown?][] = [
  ['GET', '/_console/session'], ['GET', '/_console/signin/callback?code=abc&state=def'], ['GET', '/_console/review/callback?code=abc&state=def'],
  ['GET', '/_console.json'], ['GET', '/'], ['GET', '/_console/decide'], ['GET', '/_console/nothing'],
  ['POST', '/_console/signin/start', {}], ['POST', '/_console/signin/poll', {}], ['POST', '/_console/signin/web', { returnTo: '/' }],
  ['POST', '/_console/signin/finish', { code: 'c0de', state: 'x'.repeat(43) }], ['POST', '/_console/signin/finish', {}],
  ['POST', '/_console/whoami', {}], ['POST', '/_console/decide', DECIDE], ['POST', '/_console/decide', { action: 'nothing' }],
  ['POST', '/_console/act', ACT], ['POST', '/_console/act', { action: 'request', input: { app: 'shop', text: 'a request' } }], ['POST', '/_console/sync', {}],
  ['POST', '/_console/review/start', { key: KEY, act: 'approve', headSha: HEAD }], ['POST', '/_console/review/finish', { code: 'c0de', state: 'x'.repeat(43) }],
  ['POST', '/_console/review/submit', { key: KEY, act: 'approve', headSha: HEAD }],
  ['GET', `/v1/items/${KEY}/visuals`], ['GET', `/v1/items/${KEY}/visuals/one`], ['GET', `/v1/items/${KEY}/explain.json`],
  ['POST', '/v1/status', {}], ['POST', '/v1/status', { key: KEY }], ['POST', '/v1/needs-you', {}], ['POST', '/v1/config', {}], ['POST', '/v1/config', { refresh: true }],
  ['POST', '/v1/review/card', { key: KEY }], ['POST', '/v1/access/people', {}], ['POST', '/v1/cancel', { key: KEY }], ['POST', '/v1/whoami', {}],
  ['POST', '/_console/signout', {}],
]

type Context = [string, (c: Console, method: string, session: string) => { headers: Headers; body?: string; remote: boolean }]
const post = (method: string, origin: string): Headers => (method === 'POST' ? { origin, 'content-type': 'application/json' } : {})
const REMOTE_ORIGIN = `https://${HOSTNAME}`
/** What a tunnel or proxy other than Cloudflare's puts on a request. */
const FORWARDING: Record<string, string> = { forwarded: 'for=203.0.113.9;proto=https', via: '1.1 proxy.example.test', 'x-real-ip': '203.0.113.9', 'x-forwarded-for': '203.0.113.9' }
const REMOTE_CONTEXTS: Context[] = [
  ['remote', (_, m) => ({ headers: { ...remoteHeaders(), ...post(m, REMOTE_ORIGIN) }, remote: true })],
  ['remote with a local session cookie', (_, m, s) => ({ headers: { ...remoteHeaders(), ...post(m, REMOTE_ORIGIN), cookie: s }, remote: true })],
  ['remote on port 443', (_, m) => ({ headers: { ...remoteHeaders(), ...post(m, REMOTE_ORIGIN), host: `${HOSTNAME}:443` }, remote: true })],
  ['remote without an Access token', (_, m) => ({ headers: { ...remoteHeaders(), 'cf-access-jwt-assertion': undefined, ...post(m, REMOTE_ORIGIN) }, remote: true })],
  ['remote with another origin', (_, m) => ({ headers: { ...remoteHeaders(), ...post(m, 'https://evil.example.test') }, remote: true })],
  ['remote with a local origin', (c, m) => ({ headers: { ...remoteHeaders(), ...post(m, `http://127.0.0.1:${c.port}`) }, remote: true })],
  ['remote with no origin', (_, m) => ({ headers: { ...remoteHeaders(), ...post(m, REMOTE_ORIGIN), origin: undefined }, remote: true })],
  ['remote with a text body', (_, m) => ({ headers: { ...remoteHeaders(), ...post(m, REMOTE_ORIGIN), 'content-type': 'text/plain' }, remote: true })],
  ['remote with a broken body', (_, m) => ({ headers: { ...remoteHeaders(), ...post(m, REMOTE_ORIGIN) }, body: '{"action":', remote: true })],
  ['loopback through Cloudflare', (c, m, s) => ({ headers: { ...remoteHeaders(), ...post(m, `http://127.0.0.1:${c.port}`), host: `127.0.0.1:${c.port}`, cookie: s }, remote: true })],
  ['another host', (_, m, s) => ({ headers: { ...remoteHeaders(), ...post(m, 'https://evil.example.test'), host: 'evil.example.test', cookie: s }, remote: true })],
]
const LOCAL_CONTEXTS: Context[] = [
  ['local, signed out', (c, m) => ({ headers: { ...post(m, `http://127.0.0.1:${c.port}`), host: `127.0.0.1:${c.port}` }, remote: false })],
  ['local at localhost', (c, m) => ({ headers: { ...post(m, `http://localhost:${c.port}`), host: `localhost:${c.port}` }, remote: false })],
  ['local with the remote origin', (c, m) => ({ headers: { ...post(m, REMOTE_ORIGIN), host: `127.0.0.1:${c.port}` }, remote: false })],
  ['local with forwarding headers', (c, m) => ({ headers: { ...post(m, `http://127.0.0.1:${c.port}`), host: `127.0.0.1:${c.port}`, ...FORWARDING }, remote: false })],
  ['local, signed in', (c, m, s) => ({ headers: { ...post(m, `http://127.0.0.1:${c.port}`), host: `127.0.0.1:${c.port}`, cookie: s }, remote: false })],
]

/** Every route in every context: the status, the headers, the body, and what reached GitHub and the factory. */
async function probe(setting: string | null, contexts: Context[]): Promise<Record<string, string>> {
  const c = await consoleWith(setting)
  const owner = new Browser(c, 'local')
  expect((await owner.signIn()).status).toBe(200)
  // Random values and the port, so two runs read the same.
  const plain = (s: string) => s.replaceAll(String(c.port), '<port>').replace(/(?<![\w-])[\w-]{43}(?![\w-])/g, '<random>')
  const out: Record<string, string> = {}
  for (const [name, make] of contexts) {
    for (const [method, path, body] of ROUTES) {
      const mark = c.world.calls.length
      const at = make(c, method, owner.cookie ?? '')
      const r = await http(c, method, path, at.headers, method === 'POST' ? at.body ?? JSON.stringify(body) : undefined, at.remote)
      const { date: _date, ...headers } = r.headers
      const calls = c.world.calls.slice(mark).map(x => `${x.method} ${x.path}${x.headers['x-asf-user-token'] ? ' as a person' : ''}`)
      out[`${name} | ${method} ${path} ${body === undefined ? '' : JSON.stringify(body)}`.trim()] = plain(JSON.stringify([r.status, headers, r.body, calls]))
    }
  }
  return out
}

/**
 * What main answered, with the one difference allowed since: a made-up finish no longer clears the cookie of a live local
 * session. `now` may keep main's answer or drop its Set-Cookie, and nothing else.
 */
function sinceMain(main: Record<string, string>, now: Record<string, string>): Record<string, string> {
  const out = { ...main }
  for (const k of Object.keys(main).filter(x => x.startsWith('local, signed in | POST /_console/signin/finish {"code"'))) {
    const [status, headers, body, calls] = JSON.parse(main[k]) as [number, Record<string, unknown>, string, string[]]
    delete headers['set-cookie']
    const without = JSON.stringify([status, headers, body, calls])
    if (now[k] === without) out[k] = without
  }
  return out
}

describe('A. the setting off or absent', () => {
  const ALL = [...REMOTE_CONTEXTS, ...LOCAL_CONTEXTS]
  it.runIf(RECORD)('records what this commit answers', async () => {
    expect(settingKnown(), 'record only where the setting does not exist').toBe(false)
    await writeFile(BASELINE, `${JSON.stringify(await probe(null, ALL), null, 1)}\n`)
  })

  it('every answer is what main answered before the setting', async () => {
    const main = JSON.parse(await readFile(BASELINE, 'utf8')) as Record<string, string>
    const now = await probe(null, ALL)
    expect(Object.keys(main).length).toBe(ALL.length * ROUTES.length)
    expect(now).toEqual(sinceMain(main, now))
  })

  it('refuses a whole remote sign-in, step by step, and never asks GitHub', async () => {
    const c = await consoleWith(null)
    const b = new Browser(c, 'remote')
    for (const path of ['/_console/signin/web', '/_console/signin/start', '/_console/signin/poll', '/_console/signin/finish', '/_console/decide', '/_console/act']) {
      await refused(c, path, () => b.post(path, {}))
    }
    expect(c.world.calls.filter(x => x.to === 'github')).toEqual([])
    expect(b.jar.size).toBe(0)
  })

})

it('this server has the setting (without it, everything below is not run)', () => { expect(settingKnown()).toBe(true) })

const on = describe.skipIf(!settingKnown())

on('the setting is one exact block, and anything else stops the start', () => {
  const block = (signIn: string, ownerEmail: string) => `decisions:\n  signIn: ${signIn}\n  ownerEmail: ${ownerEmail}`
  const WRONG: [string, string][] = [
    ...['', 'on', 'off', 'true', 'false', '"false"', 'yes', 'github', 'github-sign-in', ALICE, '{}', `{ signIn: github, ownerEmail: ${ALICE} }`].map((v): [string, string] => [`decisions: ${v}`, `decisions: ${v}`]),
    ['a list', `decisions:\n  - github\n  - ${ALICE}`], ['signIn alone', 'decisions:\n  signIn: github'], ['ownerEmail alone', `decisions:\n  ownerEmail: ${ALICE}`],
    ...['', '""', 'true', 'yes', 'on', 'off', 'GitHub', 'GITHUB', 'github-app', 'device', 'githubb', '"github "'].map((v): [string, string] => [`signIn: ${v}`, block(v, ALICE)]),
    ...['', '""', 'true', 'mallory@example.test', '"*"', '@example.test', `${ALICE}, ${BOB}`, `x${ALICE}`, `${ALICE}.evil.test`].map((v): [string, string] => [`ownerEmail: ${v}`, block('github', v)]),
    ['ownerEmail as a list', `decisions:\n  signIn: github\n  ownerEmail:\n    - ${ALICE}`],
    ...['signin', 'SignIn', 'sign_in', 'sign-in'].map((k): [string, string] => [`the key ${k}`, block('github', ALICE).replace('signIn', k)]),
    ...['owneremail', 'owner_email', 'ownerEmails', 'email'].map((k): [string, string] => [`the key ${k}`, block('github', ALICE).replace('ownerEmail', k)]),
    ['a key too many', `${block('github', ALICE)}\n  signin: off`], ['another key too many', `${block('github', ALICE)}\n  enabled: false`],
  ]
  it.each(WRONG)('%s', async (_, text) => {
    expect(() => parseRemoteConfig(remoteYaml(text))).toThrow(/decisions|signIn|ownerEmail/)
    const file = join(tmp, 'wrong.yaml')
    await writeFile(file, remoteYaml(text))
    const warned: string[] = []
    await expect(loadRemoteAccess(file, l => warned.push(l)), 'thrown, not a warning').rejects.toThrow(/decisions|signIn|ownerEmail/)
    expect(warned).toEqual([])
  })

  it.each(['localhost', '127.0.0.1', 'a.localhost', '0.0.0.0'])('with the hostname %s, which is this computer', name => {
    expect(() => parseRemoteConfig(remoteYaml(SETTING_ON).replace(HOSTNAME, name))).toThrow()
  })

  it('a misspelt block name, or the block in the wrong place, turns nothing on', () => {
    const off = parseRemoteConfig(remoteYaml(null))
    const under = remoteYaml(null).replace(/( {2}aud: .*)/, `$1\n${SETTING_ON.replace(/^/gm, '  ')}`)
    for (const text of [remoteYaml(SETTING_ON.replace('decisions', 'decision')), remoteYaml(SETTING_ON.replace('decisions', 'Decisions')), under]) {
      let parsed: unknown = null
      try { parsed = parseRemoteConfig(text) } catch { continue }
      expect(parsed).toEqual(off)
    }
  })

  it('the owner email is compared without case', async () => {
    for (const written of [ALICE.toUpperCase(), 'Alice@Example.Test']) {
      const b = new Browser(await consoleWith(block('github', written)), 'remote')
      expect((await b.signIn()).status).toBe(200)
      await works(b)
      await works(Object.assign(new Browser(b.c, 'remote', ALICE.toUpperCase()), { jar: b.jar }))
      later(MIN)
    }
  })

  it('the real entry point stops with a message, and starts on a good file', async () => {
    const root = join(tmp, 'start')
    await mkdir(join(root, 'server'), { recursive: true })
    await mkdir(join(root, '.factory', 'console'), { recursive: true })
    await writeFile(join(root, 'package.json'), '{"type":"module"}')
    const from = new URL('./', import.meta.url)
    for (const f of (await readdir(from)).filter(x => x.endsWith('.ts') && !x.includes('.test.') && !x.includes('attack'))) await copyFile(new URL(f, from), join(root, 'server', f))
    // No key or secret file is there, and nothing listens on port 9: this process can reach no factory.
    const none = (n: string) => join(root, 'none', n)
    const start = (setting: string | null) => writeFile(join(root, '.factory', 'console', 'remote.yaml'), remoteYaml(setting)).then(() => new Promise<{ code: number | null; out: string }>(ok => {
      const p = spawn(process.execPath, [
        join(root, 'server', 'main.ts'), '--port', '0', '--api-url', 'http://127.0.0.1:9', '--dist', distDir, '--token-file', none('read'), '--console-token-file', none('console'),
        '--signin-secret-file', none('signin'), '--review-secret-file', none('review'),
      ], { env: { PATH: process.env.PATH, HOME: root }, stdio: ['ignore', 'pipe', 'pipe'] })
      let out = ''
      const read = (d: Buffer) => { out += d.toString(); if (out.includes('serving http')) p.kill() }
      p.stdout.on('data', read)
      p.stderr.on('data', read)
      p.on('close', code => ok({ code, out }))
    }))
    expect((await start(SETTING_ON)).out).toContain('serving http')
    expect((await start(null)).out).toContain('serving http')
    for (const text of ['decisions: true', block('GitHub', ALICE), block('github', 'mallory@example.test')]) {
      const r = await start(text)
      expect(r.out, text).not.toContain('serving http')
      expect(r.code, text).toBe(1)
      expect(r.out, text).toMatch(/remote\.yaml.*(decisions|signIn|ownerEmail)/)
      expect(r.out, 'no stack trace').not.toMatch(/\n\s+at /)
    }
  }, 20_000)
})

// ---- B. Every condition on its own

on('B. each condition dropped alone', () => {
  it('a remote owner decides and acts, as the person who signed in, with the console key', async () => {
    const { c } = await remoteOwner()
    const token = [...c.world.tokens.keys()][0]
    const cancel = c.world.calls.find(x => x.path === '/v1/cancel')
    expect(JSON.parse(cancel?.body ?? '{}')).toMatchObject({ key: KEY, userToken: token })
    expect(c.world.calls.find(x => x.path === '/v1/pause')?.headers['x-asf-user-token']).toBe(token)
  })

  it.each([
    ['another name', 'evil.example.test'], ['a longer name', `${HOSTNAME}.evil.test`], ['a sub-name', `a.${HOSTNAME}`], ['a prefix', `evil${HOSTNAME}`],
    ['a trailing dot', `${HOSTNAME}.`], ['another port', `${HOSTNAME}:8443`], ['port 443', `${HOSTNAME}:443`], ['port 80', `${HOSTNAME}:80`], ['an empty port', `${HOSTNAME}:`], ['a user part', `x@${HOSTNAME}`],
    ['a list', `${HOSTNAME}, 127.0.0.1`], ['a path', `${HOSTNAME}/`], ['no name', ''],
  ])('the Host: %s', async (what, host) => {
    const { b } = await remoteOwner()
    await bothRefused(b, what, { headers: { host } })
    expect((await b.get('/_console/session', { headers: { host } })).body).not.toContain('signed-in')
  })

  it.each(BAD_JWTS)('an Access token %s', async (what, make) => {
    const { c, b } = await remoteOwner()
    const mark = c.world.calls.length
    await bothRefused(b, what, { headers: { 'cf-access-jwt-assertion': make() } })
    // The cookie Access sets in the browser is not the token on the request.
    await bothRefused(b, `${what}, a good one in the cookie`, { headers: { 'cf-access-jwt-assertion': make(), cookie: `${b.cookie}; CF_Authorization=${jwt()}` } })
    expect(c.world.calls.length, 'nothing is asked of anyone').toBe(mark)
    await works(b)
  })

  it('two Access tokens on one request', async () => {
    const { b } = await remoteOwner()
    await bothRefused(b, 'bad then good', { headers: { 'cf-access-jwt-assertion': ['x.y.z', jwt()] } })
    await bothRefused(b, 'good then bad', { headers: { 'cf-access-jwt-assertion': [jwt(), 'x.y.z'] } })
  })

  it('the Access token runs out while the session is live', async () => {
    const { b } = await remoteOwner()
    const token = jwt()
    later(12 * MIN)
    await bothRefused(b, 'ten minutes old, valid for ten', { headers: { 'cf-access-jwt-assertion': token } })
    await works(b)
  })

  it.each<[string, (c: Console) => Headers]>([
    ['missing', () => ({ origin: undefined })], ['null', () => ({ origin: 'null' })], ['empty', () => ({ origin: '' })],
    ['another site', () => ({ origin: 'https://evil.example.test' })], ['plain http', () => ({ origin: `http://${HOSTNAME}` })],
    ['another port', () => ({ origin: `https://${HOSTNAME}:8443` })], ['a longer name', () => ({ origin: `https://${HOSTNAME}.evil.test` })],
    ['a sub-name', () => ({ origin: `https://a.${HOSTNAME}` })], ['this computer', c => ({ origin: `http://127.0.0.1:${c.port}` })],
    ['this computer, 5174', () => ({ origin: 'http://127.0.0.1:5174' })], ['localhost', c => ({ origin: `http://localhost:${c.port}` })],
    ['two origins', () => ({ origin: `https://${HOSTNAME} https://evil.example.test` })],
    ['another site, with our Referer', () => ({ origin: 'https://evil.example.test', referer: `https://${HOSTNAME}/` })],
    ['none, and a Referer from another site', () => ({ origin: undefined, referer: `https://evil.example.test/https://${HOSTNAME}/` })],
  ])('the Origin: %s', async (what, headers) => {
    const { c, b } = await remoteOwner()
    await bothRefused(b, what, { headers: headers(c) })
  })

  it.each([undefined, 'text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', 'application/json; charset=utf-16', 'application/json, text/plain', 'application/jsonx', 'text/json'])(
    'the content type %s', async type => {
      const { b } = await remoteOwner()
      await bothRefused(b, String(type), { headers: { 'content-type': type } })
    })

  it('the body', async () => {
    const { c, b } = await remoteOwner()
    const bodies: [string, string][] = [
      ['/_console/decide', '{"action":'], ['/_console/decide', ''], ['/_console/decide', 'null'], ['/_console/decide', '[]'],
      ['/_console/decide', JSON.stringify({ ...DECIDE, action: 'approve' })], ['/_console/decide', JSON.stringify({ ...DECIDE, action: '../v1/cancel' })],
      ['/_console/decide', JSON.stringify({ ...DECIDE, input: { key: KEY, userToken: 'x' } })], ['/_console/decide', JSON.stringify({ ...DECIDE, input: { key: `${KEY}/../GH-8` } })],
      ['/_console/act', '{"action":'], ['/_console/act', ''], ['/_console/act', '"pause"'], ['/_console/act', JSON.stringify({ action: 'onboard', input: {} })],
      ['/_console/act', JSON.stringify({ action: 'kill', input: { all: true } })], ['/_console/act', JSON.stringify({ action: 'kill', input: { app: 'shop' } })],
      ['/_console/act', JSON.stringify({ ...ACT, input: { app: 'shop' } })], ['/_console/act', JSON.stringify({ ...ACT, more: 1 })],
      ['/_console/act', JSON.stringify({ action: 'request', input: { app: 'shop', text: 'x'.repeat(70_000) } })],
    ]
    for (const [path, raw] of bodies) await refused(c, `${path} ${raw.slice(0, 80)}`, () => b.send('POST', path, { raw }))
    await refused(c, 'a GET', () => b.get('/_console/decide'))
    await refused(c, 'a PUT', () => b.send('PUT', '/_console/act', { raw: JSON.stringify(ACT), headers: { origin: b.origin, 'content-type': 'application/json' } }))
  })

  it('the session cookie: none, made up, cut, or of a sign-in that is not finished', async () => {
    const { c, b } = await remoteOwner()
    const id = idOf(b)
    for (const [what, cookie] of [
      ['none', undefined], ['empty', underEveryName('', b)], ['made up', underEveryName('A'.repeat(id.length), b)], ['cut', underEveryName(id.slice(0, -1), b)], ['longer', underEveryName(`${id}A`, b)],
      ['__proto__', underEveryName('__proto__', b)],
    ] as const) await bothRefused(b, `cookie ${what}`, { headers: { cookie } })
    const half = new Browser(c, 'remote')
    await half.leave()
    expect(half.jar.size).toBeGreaterThan(0)
    await bothRefused(half, 'a pending sign-in')
  })

  it('the same Access email: another approved person cannot use the session', async () => {
    const { c, b } = await remoteOwner()
    const thief = new Browser(c, 'remote', BOB)
    thief.jar = new Map(b.jar)
    await bothRefused(thief, 'the session of another email')
    expect(json(await thief.get('/_console/session')).decide).not.toBe('signed-in')
    expect(json(await thief.post('/_console/whoami')).viewer).not.toBe('signed-in')
    // The plain email header is not proof of anything.
    await bothRefused(b, 'the email header only', { headers: { 'cf-access-jwt-assertion': jwt({ email: BOB }), 'cf-access-authenticated-user-email': ALICE } })
  })

  it.each(['decide', 'act'] as const)('the factory stops naming the person its owner: %s is refused at once and the session ends', async route => {
    const { c, b } = await remoteOwner()
    const copy = new Map(b.jar)
    // Warm whatever the console remembers of whoami, then change the answer with no time passing.
    expect(json(await b.post('/_console/whoami')).viewer).toBe('signed-in')
    c.world.ownerIsOwner = false
    const r = await refused(c, route, () => b[route]())
    expect(r.status).toBe(403)
    expect(json(r).code).toBe('not-owner')
    c.world.ownerIsOwner = true
    await bothRefused(b, 'after the session ended')
    b.jar = copy
    await bothRefused(b, 'the old cookie after the session ended')
    expect(json(await b.get('/_console/session')).decide).toBe('signed-out')
  })

  it('every decide and act asks the factory who the person is, never a remembered answer', async () => {
    const { c, b } = await remoteOwner()
    for (const route of ['decide', 'act', 'act', 'decide'] as const) {
      const mark = c.world.calls.length
      expect((await b[route]()).status).toBe(200)
      const paths = c.world.calls.slice(mark).map(x => x.path)
      expect(paths, route).toContain('/v1/whoami')
      expect(paths.indexOf('/v1/whoami'), `${route}: asked before it is sent`).toBeLessThan(paths.indexOf(route === 'act' ? '/v1/pause' : '/v1/cancel'))
    }
  })

  it('an approved email that is not the owner\'s is refused everywhere, and only looks', async () => {
    const { c, b } = await remoteOwner()
    const bob = new Browser(c, 'remote', BOB)
    const mark = c.world.calls.length
    const all: [string, () => Promise<Reply>][] = [
      ['start', () => bob.post('/_console/signin/web', {})], ['the callback', () => bob.get('/_console/signin/callback?code=a&state=b')],
      ['finish', () => bob.finish({ code: 'c0de', state: 'A'.repeat(43) })], ['decide', () => bob.decide()], ['act', () => bob.act()],
      ['device start', () => bob.post('/_console/signin/start')],
    ]
    for (const jar of [new Map<string, string>(), new Map(b.jar)]) {
      for (const [what, go] of all) {
        bob.jar = new Map(jar)
        expect((await refused(c, what, go)).status, what).toBe(403)
      }
      bob.jar = new Map(jar)
      const s = json(await bob.get('/_console/session'))
      expect(s.decide).toBe('off')
      expect(s.code).toBe('remote')
      expect(s).not.toHaveProperty('signIn')
      expect(json(await bob.post('/_console/whoami'))).toEqual({ viewer: 'remote' })
      expect((await bob.post('/v1/needs-you')).status, 'reads as before').toBe(200)
    }
    expect(c.world.calls.slice(mark).filter(x => x.to === 'github' || x.headers['x-asf-user-token'])).toEqual([])
    await works(b)
  })

  it.each<[string, () => Response]>([
    ['answers a 422 that is not about the owner', () => new Response('{"error":{"code":"refused","message":"not now","rule":"some-other-rule"}}', { status: 422 })],
    ['answers a 422 with no code', () => new Response('{}', { status: 422 })],
    ['times out', () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError') }],
    ['is down', () => { throw new TypeError('fetch failed') }],
    ['answers 500', () => new Response('{}', { status: 500 })],
    ['answers 401', () => new Response('{"error":{"code":"unauthorized","message":"no","rule":"user-token"}}', { status: 401 })],
    ['answers no JSON', () => new Response('<html>')],
    ['leaves owner out', () => new Response(JSON.stringify({ login: 'someone', level: 'ship', canDecide: true, canAct: true, decisionDoors: ['console'] }))],
    ['says owner "true" as text', () => new Response(JSON.stringify({ login: 'someone', level: 'ship', owner: 'true', canDecide: true, canAct: true, decisionDoors: ['console'] }))],
    ['says owner on a 500', () => new Response(JSON.stringify({ login: 'someone', level: 'ship', owner: true, canDecide: true, canAct: true, decisionDoors: ['console'] }), { status: 500 })],
  ])('whoami %s: no decision, and no new session', async (what, answer) => {
    const { c, b } = await remoteOwner()
    c.world.whoami = answer
    await bothRefused(b, `whoami ${what}`)
    const fresh = new Browser(c, 'remote')
    const r = await refused(c, `finish while whoami ${what}`, async () => fresh.finish(await fresh.leave()))
    expect([r.status, json(r).code], 'not said to be a stranger').toEqual([503, 'could-not-check'])
    expect(String(json(r).error), 'it says to try again').toMatch(/again/i)
    c.world.whoami = null
    expect(json(await fresh.get('/_console/session')).code).toBeUndefined()
    expect(fresh.jar.size, 'no cookie is left').toBe(0)
    const issued = [...c.world.tokens.keys()].filter(t => t.startsWith('ghu')).slice(1)
    expect(c.world.revoked, 'the new token is revoked').toEqual(expect.arrayContaining(issued))
    await bothRefused(fresh, `signed in while whoami ${what}`)
    expect(json(await fresh.get('/_console/session')).decide).not.toBe('signed-in')
  })

  it.each(['decide', 'act'] as const)('a sign-out while the factory is being asked stops the %s', async route => {
    const { c, b } = await remoteOwner()
    const cookie = b.cookie
    const mark = c.world.calls.length
    let answer = () => {}
    c.world.whoami = () => new Promise(ok => {
      answer = () => { ok(new Response(JSON.stringify({ login: 'someone', level: 'ship', owner: true, canDecide: true, canAct: true, decisionDoors: ['console'] }))) }
    })
    const going = b[route]()
    await vi.waitFor(() => { expect(c.world.calls.slice(mark).map(x => x.path)).toContain('/v1/whoami') })
    expect((await new Browser(c, 'remote').post('/_console/signout', {}, { headers: { cookie } })).status).toBe(200)
    answer()
    expect((await going).status).toBeGreaterThanOrEqual(400)
    expect(c.world.forwarded(mark)).toEqual([])
  })

  it('with access.fromGitHub on, remote reads go as the signed-in owner, and as nobody else', async () => {
    const c = await consoleWith()
    c.world.fromGitHub = true
    const b = new Browser(c, 'remote')
    expect((await b.signIn()).status).toBe(200)
    const token = [...c.world.tokens.keys()][0]
    expect((await b.post('/v1/needs-you')).status).toBe(200)
    expect(c.world.calls.at(-1)?.headers['x-asf-user-token']).toBe(token)
    const bob = new Browser(c, 'remote', BOB)
    for (const jar of [new Map<string, string>(), b.jar]) {
      bob.jar = new Map(jar)
      await refused(c, 'a read by another email', () => bob.post('/v1/needs-you'))
      await refused(c, 'a person read by another email', () => bob.post('/v1/access/people'))
    }
    await refused(c, 'a read signed out', () => new Browser(c, 'remote').post('/v1/needs-you'))
  })

  it('the factory config: no console sign-in, a closed door, or not readable', async () => {
    const { c, b } = await remoteOwner()
    later(16_000)
    c.world.config = () => new Response('{}', { status: 500 })
    await bothRefused(b, 'the config is unreadable')
    const r = await b.get('/_console/session')
    expect(json(r)).toMatchObject({ decide: 'off', code: 'unavailable' })
    expect(String(json(r).reason)).not.toMatch(/[/\\]/)
    c.world.config = () => new Response(JSON.stringify({ consoleSignIn: null, decisionDoors: { doors: ['cli', 'console'] } }))
    await bothRefused(b, 'no console sign-in')
    c.world.config = () => new Response(JSON.stringify({ consoleSignIn: { clientId: 'Iv1.remoteattack', kind: 'github-app' }, decisionDoors: { doors: ['cli'] } }))
    await refused(c, 'the console door is closed', () => b.decide())
  })

  it('a sign-in finished while the factory answers nothing at all', async () => {
    const c = await consoleWith()
    for (const answer of [() => { throw new TypeError('fetch failed') }, () => new Response('nonsense'), () => new Response('{}', { status: 422 })]) {
      const b = new Browser(c, 'remote')
      const back = await b.leave()
      later(16_000)
      c.world.config = answer
      c.world.whoami = answer
      await refused(c, 'finish', () => b.finish(back))
      c.world.config = null
      c.world.whoami = null
      later(16_000)
      expect(b.jar.size, 'no cookie is left').toBe(0)
      await bothRefused(b, 'finished while the factory was down')
      expect(c.world.revoked).toEqual([...c.world.tokens.keys()].filter(t => t.startsWith('ghu')))
    }
  })

  it('no client secret or no console key: the remote address stays view only', async () => {
    for (const over of [{ signInSecret: null }, { consoleToken: null }]) {
      const c = await consoleWith(SETTING_ON, over)
      const b = new Browser(c, 'remote')
      await refused(c, 'web sign-in', () => b.post('/_console/signin/web', {}))
      await refused(c, 'device sign-in', () => b.post('/_console/signin/start'))
      await bothRefused(b, 'nobody can sign in')
      const s = await b.get('/_console/session')
      expect(json(s)).toMatchObject({ decide: 'off', code: 'remote' })
      expect(s.body).not.toMatch(/\.config|api-token/)
    }
  })
})

// ---- C. Local and remote never cross

on('C. local and remote never cross', () => {
  it('local sign-in, decisions and answers are the same with the setting on', async () => {
    const main = JSON.parse(await readFile(BASELINE, 'utf8')) as Record<string, string>
    // Only a local request with the remote origin or a proxy's headers changes with the setting: refused (below).
    const contexts = LOCAL_CONTEXTS.filter(([name]) => !name.includes('remote origin') && !name.includes('forwarding'))
    const now = await probe(SETTING_ON, contexts)
    const was = Object.fromEntries(Object.entries(main).filter(([k]) => contexts.some(([name]) => k.startsWith(`${name} | `))))
    expect(now).toEqual(sinceMain(was, now))
  })

  it.each(['web', 'device'] as const)('a local %s session sent to the remote address opens nothing and is not ended', async kind => {
    const { c, b: remote } = await remoteOwner()
    const local = new Browser(c, 'local')
    if (kind === 'web') await local.signIn()
    else await deviceSignIn(local)
    await works(local)
    for (const cookie of [local.cookie, underEveryName(idOf(local), local, remote)]) {
      const thief = new Browser(c, 'remote')
      await bothRefused(thief, 'a local cookie', { headers: { cookie } })
      expect(json(await thief.get('/_console/session', { headers: { cookie } })).decide).toBe('signed-out')
      expect(json(await thief.post('/_console/whoami', {}, { headers: { cookie } }))).toEqual({ viewer: 'remote' })
      for (const path of ['/_console/signout', '/_console/signin/web', '/_console/signin/start', '/_console/signin/finish']) await thief.post(path, {}, { headers: { cookie } })
      await works(local)
    }
  })

  it('a remote session sent to this computer opens nothing and is not ended', async () => {
    const { c, b: remote } = await remoteOwner()
    const other = await localOwner(c)
    const token = [...c.world.tokens.keys()][0]
    for (const cookie of [remote.cookie, underEveryName(idOf(remote), other, remote)]) {
      const thief = new Browser(c, 'local')
      const mark = c.world.calls.length
      await bothRefused(thief, 'a remote cookie', { headers: { cookie } })
      expect(json(await thief.get('/_console/session', { headers: { cookie } })).decide).toBe('signed-out')
      expect(json(await thief.post('/_console/whoami', {}, { headers: { cookie } })).viewer).not.toBe('signed-in')
      await thief.post('/v1/review/card', { key: KEY }, { headers: { cookie } })
      await thief.post('/_console/sync', {}, { headers: { cookie } })
      await thief.get(`/v1/items/${KEY}/visuals`, { headers: { cookie } })
      expect(c.world.calls.slice(mark).filter(x => JSON.stringify(x).includes(token)).map(x => x.path), 'sent as the remote person').toEqual([])
      for (const path of ['/_console/signout', '/_console/signin/web', '/_console/signin/start']) await thief.post(path, {}, { headers: { cookie } })
      await works(remote)
    }
  })

  it('Host and Origin must be of the same place', async () => {
    const { c, b: remote } = await remoteOwner()
    const local = await localOwner(c)
    for (const origin of [`http://127.0.0.1:${c.port}`, `http://localhost:${c.port}`, 'http://127.0.0.1:5174', 'http://localhost:5174']) {
      await bothRefused(remote, `remote Host, Origin ${origin}`, { headers: { origin } })
      await bothRefused(remote, `remote Host, Referer ${origin}`, { headers: { origin: undefined, referer: `${origin}/` } })
      await refused(c, 'a remote sign-in', () => new Browser(c, 'remote').post('/_console/signin/web', {}, { headers: { origin } }))
    }
    for (const host of [`127.0.0.1:${c.port}`, `localhost:${c.port}`]) {
      await bothRefused(local, `Host ${host}, the remote Origin`, { headers: { host, origin: REMOTE_ORIGIN } })
      await bothRefused(local, `Host ${host}, the remote Referer`, { headers: { host, origin: undefined, referer: `${REMOTE_ORIGIN}/` } })
    }
    await works(local)
    await works(remote)
  })

  type Lines = (loop: string, local: Browser, remote: Browser) => { hosts: string[]; origin: string; cookie: string | undefined; cf: boolean; target?: string }
  it.each<[string, Lines]>([
    ['remote then loopback, remote cookie', (loop, _, r) => ({ hosts: [HOSTNAME, loop], origin: REMOTE_ORIGIN, cookie: r.cookie, cf: true })],
    ['loopback then remote, remote cookie', (loop, _, r) => ({ hosts: [loop, HOSTNAME], origin: REMOTE_ORIGIN, cookie: r.cookie, cf: true })],
    ['remote then loopback, local cookie', (loop, l) => ({ hosts: [HOSTNAME, loop], origin: REMOTE_ORIGIN, cookie: l.cookie, cf: true })],
    ['loopback then remote, local cookie', (loop, l) => ({ hosts: [loop, HOSTNAME], origin: l.origin, cookie: l.cookie, cf: true })],
    ['remote then loopback, local cookie, not through Cloudflare', (loop, l) => ({ hosts: [HOSTNAME, loop], origin: l.origin, cookie: l.cookie, cf: false })],
    ['loopback then remote, remote cookie, not through Cloudflare', (loop, l, r) => ({ hosts: [loop, HOSTNAME], origin: l.origin, cookie: r.cookie, cf: false })],
    ['loopback then remote, local cookie, not through Cloudflare', (loop, l) => ({ hosts: [loop, HOSTNAME], origin: l.origin, cookie: l.cookie, cf: false })],
    ['the remote name twice', (_, _l, r) => ({ hosts: [HOSTNAME, HOSTNAME], origin: REMOTE_ORIGIN, cookie: r.cookie, cf: true })],
    ['remote then another', (_, _l, r) => ({ hosts: [HOSTNAME, 'evil.example.test'], origin: REMOTE_ORIGIN, cookie: r.cookie, cf: true })],
    ['another then remote', (_, _l, r) => ({ hosts: ['evil.example.test', HOSTNAME], origin: REMOTE_ORIGIN, cookie: r.cookie, cf: true })],
    ['one, another, and ours in the request line', (_, _l, r) => ({ hosts: ['evil.example.test'], origin: REMOTE_ORIGIN, cookie: r.cookie, cf: true, target: `https://${HOSTNAME}` })],
  ])('Host lines: %s', async (what, make) => {
    const { c, b: remote } = await remoteOwner()
    const local = await localOwner(c)
    const m = make(`127.0.0.1:${c.port}`, local, remote)
    const lines = [...m.hosts.map(h => `Host: ${h}`), `Origin: ${m.origin}`, 'Content-Type: application/json', `Cookie: ${m.cookie}`, ...(m.cf ? [`Cf-Access-Jwt-Assertion: ${jwt()}`, 'Cf-Ray: 1'] : [])]
    await rawRefused(c, what, lines, m.target)
  })

  /** Sends a decision and an act with these header lines, then looks at both. */
  async function rawRefused(c: Console, what: string, lines: string[], target = ''): Promise<void> {
    const mark = c.world.calls.length
    const d = await rawHttp(c, 'POST', `${target}/_console/decide`, lines, JSON.stringify(DECIDE))
    const a = await rawHttp(c, 'POST', `${target}/_console/act`, lines, JSON.stringify(ACT))
    expect({ refused: [d.status >= 400, a.status >= 400], forwarded: c.world.forwarded(mark) }, `${what}: decide ${d.status}, act ${a.status}`).toEqual({ refused: [true, true], forwarded: [] })
  }

  const EVIL_ORIGIN = 'https://evil.example.test'
  it.each<[string, () => string[]]>([
    ['Origin: ours, then another', () => [`Origin: ${REMOTE_ORIGIN}`, `Origin: ${EVIL_ORIGIN}`, `Cf-Access-Jwt-Assertion: ${jwt()}`]],
    ['Origin: another, then ours', () => [`Origin: ${EVIL_ORIGIN}`, `Origin: ${REMOTE_ORIGIN}`, `Cf-Access-Jwt-Assertion: ${jwt()}`]],
    ['Origin: ours twice', () => [`Origin: ${REMOTE_ORIGIN}`, `Origin: ${REMOTE_ORIGIN}`, `Cf-Access-Jwt-Assertion: ${jwt()}`]],
    ['Origin: ours, then this computer', () => [`Origin: ${REMOTE_ORIGIN}`, 'Origin: http://127.0.0.1:5174', `Cf-Access-Jwt-Assertion: ${jwt()}`]],
    ['Access token: good, then bad', () => [`Origin: ${REMOTE_ORIGIN}`, `Cf-Access-Jwt-Assertion: ${jwt()}`, 'Cf-Access-Jwt-Assertion: x.y.z']],
    ['Access token: bad, then good', () => [`Origin: ${REMOTE_ORIGIN}`, 'Cf-Access-Jwt-Assertion: x.y.z', `Cf-Access-Jwt-Assertion: ${jwt()}`]],
    ['Access token: the owner, then another email', () => [`Origin: ${REMOTE_ORIGIN}`, `Cf-Access-Jwt-Assertion: ${jwt()}`, `Cf-Access-Jwt-Assertion: ${jwt({ email: BOB })}`]],
    ['Access token: good twice', () => { const t = jwt(); return [`Origin: ${REMOTE_ORIGIN}`, `Cf-Access-Jwt-Assertion: ${t}`, `Cf-Access-Jwt-Assertion: ${t}`] }],
  ])('a header twice, %s', async (what, make) => {
    const { c, b } = await remoteOwner()
    const base = [`Host: ${HOSTNAME}`, 'Content-Type: application/json', `Cookie: ${b.cookie}`]
    // Control: the same bytes with each header once do act.
    expect((await rawHttp(c, 'POST', '/_console/act', [...base, `Origin: ${REMOTE_ORIGIN}`, `Cf-Access-Jwt-Assertion: ${jwt()}`], JSON.stringify(ACT))).status).toBe(200)
    await rawRefused(c, what, [...base, ...make()])
  })

  it.each(Object.entries(FORWARDING))('a loopback Host with %s and no Cloudflare header is not this computer', async (name, value) => {
    const { c, b: remote } = await remoteOwner()
    const local = await localOwner(c)
    const token = c.world.calls.filter(x => x.path === '/v1/pause').at(-1)?.headers['x-asf-user-token'] ?? 'none'
    const mark = c.world.calls.length
    for (const host of [`127.0.0.1:${c.port}`, `localhost:${c.port}`]) {
      const origin = `http://${host}`
      const headers = { host, origin, [name]: value }
      await bothRefused(local, name, { headers })
      await bothRefused(local, `${name}, the remote cookie`, { headers: { ...headers, cookie: remote.cookie } })
      for (const path of ['/_console/signin/web', '/_console/signin/start', '/_console/sync']) await refused(c, `${path}, ${name}`, () => new Browser(c, 'local').post(path, {}, { headers }))
      expect((await local.get('/_console/session', { headers: { host, [name]: value } })).body).not.toContain('signed-in')
      await local.post('/v1/review/card', { key: KEY }, { headers })
    }
    expect(c.world.calls.slice(mark).filter(x => JSON.stringify(x).includes(token)).map(x => x.path), 'nothing goes as the local person').toEqual([])
    await works(local)
  })

  it('a loopback Host with Cloudflare headers', async () => {
    const { c, b: remote } = await remoteOwner()
    const local = await localOwner(c)
    for (const host of [`127.0.0.1:${c.port}`, `localhost:${c.port}`, `[::1]:${c.port}`]) {
      for (const cookie of [local.cookie, remote.cookie, `${local.cookie}; ${remote.cookie}`]) {
        for (const origin of [`http://${host}`, REMOTE_ORIGIN]) {
          await bothRefused(remote, `${host}, all Cloudflare headers`, { headers: { host, cookie, origin } })
          expect((await remote.get('/_console/session', { headers: { host, cookie } })).body).not.toContain('signed-in')
          await refused(c, 'web sign-in', () => remote.post('/_console/signin/web', {}, { headers: { host, cookie: undefined, origin } }))
          await refused(c, 'device sign-in', () => remote.post('/_console/signin/start', {}, { headers: { host, cookie: undefined, origin } }))
        }
      }
    }
    const signed = jwt()
    for (const [h, v] of [['cf-ray', '1'], ['cf-connecting-ip', '127.0.0.1'], ['cf-access-jwt-assertion', signed], ['cf-anything', '']]) {
      await bothRefused(local, `only ${h}`, { headers: { [h]: v } })
    }
    await works(local)
    await works(remote)
  })
})

// ---- D. Sign-in

on('D. the remote sign-in', () => {
  it('a wrong, missing, reused or expired state', async () => {
    const c = await consoleWith()
    for (const [what, change] of [
      ['wrong', (s: string) => (s[0] === 'A' ? 'B' : 'A') + s.slice(1)], ['empty', () => ''], ['cut', (s: string) => s.slice(1)], ['another case', (s: string) => s.toUpperCase()],
    ] as const) {
      const b = new Browser(c, 'remote')
      const back = await b.leave()
      await refused(c, `state ${what}`, () => b.finish({ code: back.code, state: change(back.state) }))
      await bothRefused(b, `after a state that is ${what}`)
      later(MIN)
    }
    const none = new Browser(c, 'remote')
    const back = await none.leave()
    await refused(c, 'state missing', () => none.post('/_console/signin/finish', { code: back.code }))
    await refused(c, 'code missing', () => none.post('/_console/signin/finish', { state: back.state }))
    await bothRefused(none, 'nothing finished')

    later(MIN)
    const late = new Browser(c, 'remote')
    const old = await late.leave()
    const cookie = late.cookie
    later(10 * MIN + 1000)
    await refused(c, 'state expired', () => late.finish(old, { headers: { cookie } }))
    await bothRefused(late, 'an expired state')
    expect(c.world.tokens.size, 'no code was ever swapped').toBe(0)
  })

  it('a state is spent on its first use, right or wrong', async () => {
    const c = await consoleWith()
    const b = new Browser(c, 'remote')
    const back = await b.leave()
    const cookie = b.cookie
    expect((await b.finish(back)).status).toBe(200)
    await works(b)
    await refused(c, 'reused', () => new Browser(c, 'remote').finish(back, { headers: { cookie } }))
    await refused(c, 'reused with a new code', async () => {
      const again = await new Browser(c, 'remote').leave()
      return new Browser(c, 'remote').finish({ code: again.code, state: back.state }, { headers: { cookie } })
    })
    const wrong = new Browser(c, 'remote')
    const second = await wrong.leave()
    const pending = wrong.cookie
    await refused(c, 'wrong', () => wrong.finish({ code: second.code, state: 'A'.repeat(43) }))
    await refused(c, 'right, after wrong', () => wrong.finish(second, { headers: { cookie: pending } }))
    expect(new Set([...c.world.tokens.keys()].filter(t => t.startsWith('ghu'))).size).toBe(1)
  })

  it('another browser cannot finish with the code and state alone', async () => {
    const c = await consoleWith()
    const victim = new Browser(c, 'remote')
    const attacker = new Browser(c, 'remote')
    const back = await attacker.leave()
    await refused(c, 'no pending cookie', () => victim.finish(back))
    await victim.leave()
    await refused(c, 'its own pending cookie', () => victim.finish(back))
    await bothRefused(victim, 'signed in by another')
    expect(c.world.tokens.size).toBe(0)
  })

  it('the callback on the wrong host', async () => {
    const c = await consoleWith()
    const remote = new Browser(c, 'remote')
    const local = new Browser(c, 'local')
    const r = await remote.leave()
    const l = await local.leave()
    const names = (b: Browser) => underEveryName(idOf(b), remote, local)
    const cookies = { remote: [remote.cookie, names(remote)], local: [local.cookie, names(local)] }
    for (const cookie of cookies.remote) await refused(c, 'started remote, finished here', () => new Browser(c, 'local').finish(r, { headers: { cookie } }))
    for (const cookie of cookies.local) await refused(c, 'started here, finished remote', () => new Browser(c, 'remote').finish(l, { headers: { cookie } }))
    for (const cookie of cookies.remote) {
      await refused(c, 'finished at a loopback Host through Cloudflare', () => new Browser(c, 'remote').finish(r, { headers: { cookie, host: `127.0.0.1:${c.port}`, origin: `http://127.0.0.1:${c.port}` } }))
    }
    expect(c.world.tokens.size, 'no code was swapped').toBe(0)
    // The wrong host did not spend the right one's sign-in.
    expect((await local.finish(l)).status).toBe(200)
    await works(local)
    expect((await remote.finish(r)).status).toBe(200)
    await works(remote)
  })

  it('the callback page needs an Access token and gives nothing away', async () => {
    const c = await consoleWith()
    const b = new Browser(c, 'remote')
    const back = await b.leave()
    const path = `/_console/signin/callback?code=${back.code}&state=${back.state}`
    const from = { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' }
    await refused(c, 'no Access token', () => b.get(path, { headers: { ...from, 'cf-access-jwt-assertion': undefined } }))
    const page = await b.get(path, { headers: from })
    expect(page.status).toBe(200)
    expect(page.body).not.toContain(back.state)
    expect(page.headers['content-security-policy']).toMatch(/default-src 'none'/)
    expect(page.headers['referrer-policy']).toMatch(/^(same-origin|no-referrer|strict-origin|origin)/)
    expect(page.headers['x-frame-options'] ?? page.headers['content-security-policy']).toMatch(/DENY|frame-ancestors 'none'/)
    expect(c.world.tokens.size, 'opening the page swaps nothing').toBe(0)
    expect((await b.finish(back)).status).toBe(200)
  })

  it('a sign-in finished by another Access email', async () => {
    const c = await consoleWith()
    const alice = new Browser(c, 'remote')
    const back = await alice.leave()
    const bob = new Browser(c, 'remote', BOB)
    bob.jar = new Map(alice.jar)
    await refused(c, 'finished by another email', () => bob.finish(back))
    await bothRefused(bob, 'finished by another email')
    await bothRefused(alice, 'finished by another email')
    expect(c.world.tokens.size, 'no code was swapped').toBe(0)
  })

  it('a viewer who starts the sign-in the owner completes at GitHub gets nothing', async () => {
    const c = await consoleWith()
    const viewer = new Browser(c, 'remote', BOB)
    const start = await viewer.post('/_console/signin/web', {})
    expect.soft(start.status, 'the viewer may not start').toBe(403)
    // Whatever the start said, the viewer holds a code and state the owner approved, from the viewer's own link or the owner's.
    const owner = new Browser(c, 'remote')
    const owners = await owner.leave()
    const tries: [Map<string, string>, { code: string; state: string }][] = [[new Map(owner.jar), owners], [new Map(viewer.jar), owners]]
    if (start.status === 200) tries.unshift([new Map(viewer.jar), c.world.authorize(String(json(start).authorizeUrl), 'owner')])
    for (const [jar, back] of tries) {
      viewer.jar = jar
      const r = await viewer.finish(back)
      expect.soft(r.status, `finish ${r.body}`).toBe(403)
      await bothRefused(viewer, 'the viewer')
    }
    expect(c.world.tokens.size, 'no code is swapped for the viewer').toBe(0)
    expect((await owner.finish(owners)).status, 'the owner is not held up').toBe(200)
    await works(owner)
  })

  it('the redirect is fixed, whatever the request says about its host', async () => {
    const c = await consoleWith()
    const lies: Headers[] = [
      {}, { 'x-forwarded-host': 'evil.example.test' }, { forwarded: 'for=1.2.3.4;host=evil.example.test;proto=http' }, { 'x-forwarded-proto': 'http' },
      { 'x-original-host': 'evil.example.test', 'x-forwarded-port': '8443', 'x-forwarded-server': 'evil.example.test', 'x-host': 'evil.example.test' }, { referer: 'https://evil.example.test/' },
    ]
    for (const lie of lies) {
      const b = new Browser(c, 'remote')
      const r = await b.post('/_console/signin/web', {}, { headers: lie })
      expect(r.status, `${JSON.stringify(lie)} ${r.body}`).toBe(200)
      const back = c.world.authorize(String(json(r).authorizeUrl), 'owner')
      expect(back.redirect).toBe(REMOTE_CALLBACK)
      const mark = c.world.calls.length
      expect((await b.finish(back, { headers: lie })).status).toBe(200)
      const swap = c.world.calls.slice(mark).find(x => x.path === '/login/oauth/access_token')
      expect(new URLSearchParams(swap?.body).get('redirect_uri')).toBe(REMOTE_CALLBACK)
      later(MIN)
    }
    for (const host of [`evil.example.test`, `${HOSTNAME}:8443`, `${HOSTNAME}.evil.test`]) {
      await refused(c, `start at ${host}`, () => new Browser(c, 'remote').post('/_console/signin/web', {}, { headers: { host, origin: `https://${host}` } }))
    }
    const local = new Browser(c, 'local')
    const r = await local.post('/_console/signin/web', {}, { headers: { 'x-forwarded-host': HOSTNAME, 'x-forwarded-proto': 'https' } })
    // Refusing it is fine too; a local start never gets the remote redirect.
    if (r.status === 200) expect(c.world.authorize(String(json(r).authorizeUrl), 'owner').redirect).toBe(`http://127.0.0.1:${c.port}/_console/signin/callback`)
    else expect(r.status).toBeGreaterThanOrEqual(400)
  })

  it('device sign-in is refused, and GitHub is not asked', async () => {
    const { c, b } = await remoteOwner()
    const mark = c.world.calls.length
    for (const who of [new Browser(c, 'remote'), b]) {
      for (const path of ['/_console/signin/start', '/_console/signin/poll']) await refused(c, path, () => who.post(path))
    }
    expect(c.world.calls.slice(mark).filter(x => x.to === 'github')).toEqual([])
    // A device sign-in waiting on this computer cannot be finished from the remote address.
    const local = new Browser(c, 'local')
    await local.post('/_console/signin/start')
    await refused(c, 'poll with a local pending cookie', () => new Browser(c, 'remote').post('/_console/signin/poll', {}, { headers: { cookie: local.cookie } }))
    expect(json(await local.post('/_console/signin/poll')).state).toBe('signed-in')
    await works(b)
  })

  const EVIL = [
    '//evil.example.test', '///evil.example.test', '/\\evil.example.test', '\\\\evil.example.test', 'https://evil.example.test/', 'https:evil.example.test', 'javascript:alert(1)', '/\t/evil.example.test',
    '/\n/evil.example.test', '\t//evil.example.test', ' //evil.example.test', '/.//evil.example.test', '/%2f/evil.example.test', '@evil.example.test', '.evil.example.test', '', 7, null, ['/'], { a: 1 }, `/${'x'.repeat(5000)}`,
  ]
  it.each(['owner', 'stranger'] as const)('returnTo cannot send the browser off the site (%s)', async person => {
    const c = await consoleWith()
    for (const to of EVIL) {
      const b = new Browser(c, 'remote')
      const start = await b.post('/_console/signin/web', { returnTo: to })
      if (start.status === 200) {
        const r = await b.finish(c.world.authorize(String(json(start).authorizeUrl), person))
        expect(r.status).toBe(200)
        const back = json(r).returnTo
        expect(typeof back, JSON.stringify(to)).toBe('string')
        // What location.replace would open, and what the callback page's own check lets through.
        expect(new URL(String(back), `https://${HOSTNAME}/_console/signin/callback`).origin, JSON.stringify(to)).toBe(`https://${HOSTNAME}`)
        expect(String(back), JSON.stringify(to)).toMatch(/^\/(?![/\\])/)
      } else expect(start.status).toBe(400)
      later(MIN)
    }
    const b = new Browser(c, 'remote')
    expect(json(await b.signIn(person, '/#inbox')).returnTo).toBe('/#inbox')
  })

  it('a made-up code and state sign nobody out, here or there', async () => {
    const { c, b } = await remoteOwner()
    const local = await localOwner(c)
    for (const who of [b, local]) {
      const jar = new Map(who.jar)
      for (const state of ['A'.repeat(43), 'short', '']) {
        await who.get(`/_console/signin/callback?code=made-up&state=${state}`)
        await refused(c, `${who.where} finish`, () => who.finish({ code: 'made-up', state }))
      }
      expect(who.jar, `${who.where}: the session cookie is kept`).toEqual(jar)
      await works(who)
    }
    await localStays(await consoleWith(null))
  })
  async function localStays(c: Console): Promise<void> {
    const local = await localOwner(c)
    await local.finish({ code: 'made-up', state: 'A'.repeat(43) })
    await works(local)
  }

  it('a code GitHub refuses signs nobody in', async () => {
    const c = await consoleWith()
    const b = new Browser(c, 'remote')
    const back = await b.leave()
    c.world.refuseCodes = true
    await refused(c, 'a refused code', () => b.finish(back))
    await bothRefused(b, 'a refused code')
  })
})

on('D. someone who is not the owner', () => {
  async function stranger(email = ALICE): Promise<{ c: Console; b: Browser; r: Reply }> {
    const c = await consoleWith()
    const b = new Browser(c, 'remote', email)
    return { c, b, r: await b.signIn('stranger', '/#inbox') }
  }

  it('gets the not-owner answer, no session, and their token is revoked and never used again', async () => {
    const { c, b, r } = await stranger()
    expect(r.status).toBe(200)
    expect(json(r)).toEqual({ state: 'not-owner', code: 'not-owner', returnTo: '/#inbox' })
    const token = [...c.world.tokens.keys()][0]
    expect(c.world.revoked).toContain(token)
    const mark = c.world.calls.length
    expect(json(await b.get('/_console/session'))).toEqual({ decide: 'signed-out', decisions: 'on', signIn: 'web', code: 'not-owner' })
    await bothRefused(b, 'not the owner')
    expect(json(await b.post('/_console/whoami'))).toEqual({ viewer: 'remote' })
    expect(c.world.calls.slice(mark).filter(x => JSON.stringify(x).includes(token) || [...c.world.tokens.keys()].some(t => JSON.stringify(x).includes(t)))).toEqual([])
  })

  it('a person the factory does not know is a stranger too, at finish and mid-session', async () => {
    const unknown = () => new Response('{"error":{"code":"refused","message":"no access","rule":"not-a-member"}}', { status: 422 })
    const { c, b } = await remoteOwner()
    c.world.whoami = unknown
    const r = await refused(c, 'decide', () => b.decide())
    expect(r.status).toBe(403)
    expect(json(r).code).toBe('not-owner')
    const fresh = new Browser(c, 'remote')
    expect(json(await fresh.signIn('stranger'))).toMatchObject({ state: 'not-owner', code: 'not-owner' })
    c.world.whoami = null
    expect(c.world.revoked.length).toBe(2)
    await bothRefused(b, 'after the factory forgot them')
    await bothRefused(fresh, 'a person the factory did not know')
  })

  it('the not-owner marker opens no route, even once the factory names them its owner', async () => {
    const { c, b } = await stranger()
    c.world.whoami = () => new Response(JSON.stringify({ login: 'other', level: 'ship', owner: true, canDecide: true, canAct: true, decisionDoors: ['cli', 'console'] }))
    await bothRefused(b, 'a marker')
    const bare = new Browser(c, 'remote')
    for (const [method, path, body] of ROUTES.filter(([, p]) => p !== '/_console/session' && !p.startsWith('/_console/signin') && p !== '/_console/signout')) {
      const raw = method === 'POST' ? JSON.stringify(body) : undefined
      const mark = c.world.calls.length
      const none = await bare.send(method, path, { raw })
      const middle = c.world.calls.length
      const marked = await b.send(method, path, { raw, headers: { cookie: b.cookie } })
      const names = (x: typeof c.world.calls) => x.filter(y => y.path !== '/v1/config').map(y => `${y.path} ${y.headers.authorization} ${y.headers['x-asf-user-token'] ?? ''}`)
      expect([marked.status, marked.body], `${method} ${path}`).toEqual([none.status, none.body])
      expect(names(c.world.calls.slice(middle)), `${method} ${path}`).toEqual(names(c.world.calls.slice(mark, middle)))
    }
  })

  it('the marker is that email\'s only, on the remote address only, for ten minutes', async () => {
    const { c, b } = await stranger()
    const cookie = b.cookie
    expect(cookie).toBeTruthy()
    const code = async (who: Browser) => json(await who.get('/_console/session', { headers: { cookie } })).code
    const local = new Browser(c, 'local')
    expect(await code(b)).toBe('not-owner')
    // Another email is told only that the remote address is view only.
    expect(await code(new Browser(c, 'remote', BOB))).toBe('remote')
    expect(await code(local)).toBeUndefined()
    await local.leave()
    const forged = underEveryName(idOf(b), b, local)
    expect(json(await new Browser(c, 'local').get('/_console/session', { headers: { cookie: forged } })).code).toBeUndefined()
    await bothRefused(new Browser(c, 'local'), 'a marker on this computer', { headers: { cookie: forged } })
    later(10 * MIN + 1000)
    expect(await code(b)).toBeUndefined()
  })

  it('may sign in again at once, and the right person then gets a session', async () => {
    const { c, b } = await stranger()
    expect(json(await b.signIn('stranger')).state).toBe('not-owner')
    expect(json(await b.signIn('owner')).state).toBe('signed-in')
    await works(b)
    expect(json(await b.get('/_console/session')).code).toBeUndefined()
    // And the other way round: signing in as someone else ends the owner's session in that browser.
    const cookie = b.cookie
    expect(json(await b.signIn('stranger')).state).toBe('not-owner')
    await bothRefused(b, 'after a sign-in as someone else')
    await bothRefused(new Browser(c, 'remote'), 'the owner\'s old cookie', { headers: { cookie } })
  })
})

// ---- E. Floods

on('E. floods from the remote address', () => {
  /** A local session, a local web sign-in at GitHub and a local device sign-in, all begun before the flood. */
  async function localPeople(c: Console) {
    const signedIn = await localOwner(c)
    const web = new Browser(c, 'local')
    const back = await web.leave()
    const device = new Browser(c, 'local')
    await device.post('/_console/signin/start')
    return async () => {
      await works(signedIn)
      expect((await web.finish(back)).status, 'the waiting web sign-in').toBe(200)
      await works(web)
      expect(json(await device.post('/_console/signin/poll')).state, 'the waiting device sign-in').toBe('signed-in')
      await works(device)
      await localOwner(c)
    }
  }
  const many = async (n: number, go: (i: number) => Promise<unknown>) => {
    for (let i = 0; i < n; i += 25) await Promise.all(Array.from({ length: Math.min(25, n - i) }, (_, j) => go(i + j)))
  }

  it('500 starts, by both emails, some with a local browser\'s cookie', async () => {
    const c = await consoleWith()
    const check = await localPeople(c)
    let started = 0
    await many(500, async i => {
      if (i % 50 === 0) later(50_000)
      const r = await new Browser(c, 'remote', i % 5 ? ALICE : BOB).post('/_console/signin/web', {})
      if (r.status === 200) started++
    })
    expect(started, 'the flood got through').toBeGreaterThan(32)
    await check()
  })

  it('500 finishes, wrong and unknown', async () => {
    const c = await consoleWith()
    const check = await localPeople(c)
    await many(500, i => new Browser(c, 'remote', i % 2 ? ALICE : BOB).finish({ code: `code${i}`, state: 'A'.repeat(43) }, { headers: { cookie: i % 3 ? undefined : `asf_console=${'B'.repeat(43)}` } }))
    await check()
  })

  it.each(['owner', 'stranger'] as const)('200 tries at a whole sign-in (%s) in nine minutes', async person => {
    const c = await consoleWith()
    const check = await localPeople(c)
    let done = 0
    for (let i = 0; i < 200; i++) {
      if (i % 18 === 17) later(45_000)
      const b = new Browser(c, 'remote', i % 9 ? ALICE : BOB)
      const start = await b.post('/_console/signin/web', {})
      if (start.status !== 200) continue
      if ((await b.finish(c.world.authorize(String(json(start).authorizeUrl), person))).status === 200) done++
    }
    expect(done, 'the flood got through').toBeGreaterThan(32)
    await check()
  })

  it('ten starts and ten finishes a minute for the owner\'s email, and the next minute is free again', async () => {
    const c = await consoleWith()
    const statuses = async (go: () => Promise<Reply>) => {
      const out: number[] = []
      for (let i = 0; i < 12; i++) out.push((await go()).status)
      return out
    }
    const start = () => new Browser(c, 'remote').post('/_console/signin/web', {})
    expect(await statuses(start)).toEqual([...Array<number>(10).fill(200), 429, 429])
    expect((await statuses(() => new Browser(c, 'remote').finish({ code: 'made-up', state: 'A'.repeat(43) }))).map(s => s === 429)).toEqual([...Array<boolean>(10).fill(false), true, true])
    // Another email's tries take nothing from the owner's, nor do theirs from this computer's.
    later(MIN)
    for (let i = 0; i < 20; i++) await new Browser(c, 'remote', BOB).post('/_console/signin/web', {})
    const b = new Browser(c, 'remote')
    expect((await b.signIn()).status).toBe(200)
    await works(b)
    await localOwner(c)
  })

  it('eight sessions and eight waiting sign-ins for one email, the oldest goes', async () => {
    const c = await consoleWith()
    const signedIn: Browser[] = []
    for (let i = 0; i < 9; i++) {
      const b = new Browser(c, 'remote')
      expect((await b.signIn()).status).toBe(200)
      signedIn.push(b)
    }
    await bothRefused(signedIn[0], 'the oldest of nine')
    for (const b of signedIn.slice(1)) await works(b)
    later(MIN)
    const waiting: { b: Browser; back: { code: string; state: string } }[] = []
    for (let i = 0; i < 9; i++) {
      const b = new Browser(c, 'remote')
      waiting.push({ b, back: await b.leave() })
    }
    await refused(c, 'the oldest of nine waiting', () => waiting[0].b.finish(waiting[0].back))
    expect((await waiting[1].b.finish(waiting[1].back)).status).toBe(200)
  })

  it('item reads by a viewer stop within a minute, and take nothing from the owner, the plain reads or this computer', async () => {
    const { c, b } = await remoteOwner()
    const local = await localOwner(c)
    const bob = new Browser(c, 'remote', BOB)
    const reads = async (who: Browser, n: number, body: unknown) => {
      let ok = 0
      for (let i = 0; i < n; i++) if ((await who.post('/v1/status', body)).status === 200) ok++
      return ok
    }
    const passed = await reads(bob, 450, { key: KEY })
    if (process.env.REMOTE_ATTACK_SHOW === '1') process.stderr.write(`item reads a minute, two approved emails: ${passed}\n`)
    // The factory keeps 1024 decision nonces: two viewers over two clock minutes must stay under it.
    expect(passed).toBeGreaterThan(40)
    expect(passed * 2 * 2).toBeLessThan(1024)
    expect(await reads(bob, 5, { key: KEY })).toBe(0)
    expect(await reads(bob, 5, {})).toBe(5)
    expect(await reads(local, 260, { key: KEY })).toBe(260)
    expect(await reads(b, 5, { key: KEY })).toBe(5)
    await works(b)
    await works(local)
    later(MIN)
    expect(await reads(bob, 5, { key: KEY })).toBe(5)
  })

  it('finishes that hang at GitHub do not hold up the local ones', async () => {
    const c = await consoleWith()
    const signedIn = await localOwner(c)
    const flood: { b: Browser; back: { code: string; state: string } }[] = []
    for (let i = 0; i < 16; i++) {
      const b = new Browser(c, 'remote', i % 2 ? ALICE : BOB)
      const r = await b.post('/_console/signin/web', {})
      if (r.status === 200) flood.push({ b, back: c.world.authorize(String(json(r).authorizeUrl), 'owner') })
    }
    expect(flood.length).toBeGreaterThan(4)
    let release = () => {}
    const mark = c.world.calls.length
    c.world.hold = new Promise(ok => { release = ok })
    const hanging = flood.map(f => f.b.finish(f.back))
    await vi.waitFor(() => { expect(c.world.calls.length).toBeGreaterThan(mark) })
    c.world.hold = null
    await works(signedIn)
    await localOwner(c)
    release()
    await Promise.all(hanging)
    await works(signedIn)
  })
})

// ---- F. Still refused remotely

on('F. what stays on this computer', () => {
  it('Sync and a config refresh', async () => {
    const { c, b } = await remoteOwner()
    const local = await localOwner(c)
    const mark = c.world.calls.length
    expect(json(await local.post('/_console/sync'))).toMatchObject({ synced: true })
    expect(c.world.forwarded(mark), 'control: it works here').toEqual(['/v1/config'])
    await refused(c, 'sync', () => b.post('/_console/sync'))
    for (const refresh of [true, 1, 'yes', null, 0, '', {}]) await refused(c, `refresh ${JSON.stringify(refresh)}`, () => b.post('/v1/config', { refresh }))
    await refused(c, 'refresh twice', () => b.send('POST', '/v1/config', { raw: '{"refresh":false,"refresh":true}' }))
    await refused(c, 'refresh, escaped', () => b.send('POST', '/v1/config', { raw: '{"\\u0072efresh":true}' }))
  })

  it('visuals', async () => {
    const { c, b } = await remoteOwner()
    const local = await localOwner(c)
    expect((await local.get(`/v1/items/${KEY}/visuals`)).status, 'control: it works here').toBe(200)
    for (const path of [`/v1/items/${KEY}/visuals`, `/v1/items/${KEY}/visuals/one`, `/v1/items/${KEY}/visuals?x=1`, `/v1/items/${KEY}/visuals/explain`]) await refused(c, path, () => b.get(path))
  })

  it('pull request reviews', async () => {
    const { c, b } = await remoteOwner()
    const local = await localOwner(c)
    const ask = { key: KEY, act: 'approve', headSha: HEAD }
    expect((await local.post('/_console/review/start', ask)).status, 'control: it works here').toBe(200)
    await refused(c, 'start', () => b.post('/_console/review/start', ask))
    await refused(c, 'finish', () => b.post('/_console/review/finish', { code: 'c0de', state: 'A'.repeat(43) }))
    await refused(c, 'submit', () => b.post('/_console/review/submit', ask))
    await refused(c, 'the callback', () => b.get('/_console/review/callback?code=a&state=b'))
    for (const path of ['approve', 'request-changes']) await refused(c, path, () => b.post(`/v1/review/${path}`, ask))
  })

  it('every action that is not a read, straight at /v1', async () => {
    const { c, b } = await remoteOwner()
    for (const a of ['answer', 'accept', 'adjust', 'cancel', 'retry', 'kill', 'close', 'request', 'pause', 'resume', 'onboard', 'merge', 'undo', 'whoami']) {
      await refused(c, a, () => b.post(`/v1/${a}`, { key: KEY }))
    }
  })
})

// ---- G. Cookies and secrets. checkEverything runs on every answer of every test; these add the hard cases.

on('G. cookies and secrets', () => {
  it('a remote session cookie is Secure, HttpOnly, SameSite, for this host only, and ends with the session', async () => {
    const { c, b } = await remoteOwner()
    await b.post('/_console/signout')
    const lines = c.sent.filter(r => r.remote).flatMap(r => r.headers['set-cookie'] ?? [])
    expect(lines.length).toBeGreaterThanOrEqual(3)
    for (const line of lines) {
      expect(line).toMatch(/; ?Secure/i)
      expect(Number(/max-age=(\d+)/i.exec(line)?.[1] ?? Infinity), line.replace(/=[^;]+/, '=…')).toBeLessThanOrEqual(8 * 3600)
    }
  })

  it('the remote cookie has its own __Host- name', async () => {
    const { c, b } = await remoteOwner()
    const local = await localOwner(c)
    expect([...b.jar.keys()].every(n => n.startsWith('__Host-')), [...b.jar.keys()].join()).toBe(true)
    expect([...local.jar.keys()].filter(n => b.jar.has(n))).toEqual([])
    await works(b)
  })

  it('no other site can frame the remote page or an answer', async () => {
    const { b } = await remoteOwner()
    const answers: [string, Reply][] = [
      ['the page', await b.get('/')], ['session', await b.get('/_console/session')], ['console info', await b.get('/_console.json')], ['whoami', await b.post('/_console/whoami')],
      ['a read', await b.post('/v1/status')], ['decide', await b.decide()], ['act', await b.act()], ['the callback', await b.get('/_console/signin/callback?code=a&state=b')],
      ['not found', await b.get('/_console/nothing')], ['a refusal', await b.post('/_console/sync')], ['sign-out', await b.post('/_console/signout')],
    ]
    expect(answers.filter(([, r]) => !/frame-ancestors 'none'/.test(String(r.headers['content-security-policy']))).map(([what]) => what), 'answers without it').toEqual([])
  })

  it('the log says which sign-ins, decisions and acts were remote, and holds no email, token or code', async () => {
    const c = await consoleWith()
    const lines = async (go: () => Promise<unknown>) => {
      const from = c.logs.length
      await go()
      return c.logs.slice(from).join('\n')
    }
    const remote = new Browser(c, 'remote')
    const local = new Browser(c, 'local')
    for (const [what, go] of [['sign-in', (b: Browser) => b.signIn()], ['decide', (b: Browser) => b.decide()], ['act', (b: Browser) => b.act()]] as const) {
      expect(await lines(() => go(remote)), `remote ${what}`).toMatch(/remote/i)
      expect(await lines(() => go(local)), `local ${what}`).not.toMatch(/remote/i)
    }
    expect(await lines(() => new Browser(c, 'remote').decide()), 'a refused remote decide').toMatch(/remote/i)
  })

  it('a factory that echoes everything it was sent leaks nothing', async () => {
    const { c, b } = await remoteOwner()
    for (const status of [200, 403, 422, 500]) {
      c.world.acted = call => new Response(JSON.stringify({ error: { code: 'refused', message: `${call.headers.authorization} ${call.headers['x-asf-user-token']} ${call.body}` }, echo: call }), { status })
      expect((await b.decide()).status).toBe(status)
      expect((await b.act()).status).toBe(status)
    }
    c.world.whoami = () => new Response(JSON.stringify({ error: { code: 'refused', message: [...c.world.secrets].join(' ') } }), { status: 422 })
    later(16_000)
    await b.post('/_console/whoami')
    await new Browser(c, 'remote').signIn()
  })

  it('a remote status read never carries the decision nonce', async () => {
    const { b } = await remoteOwner()
    const r = await b.post('/v1/status', { key: KEY })
    expect(r.status).toBe(200)
    expect(r.body).not.toMatch(/nonce/i)
  })
})

// ---- H. How a session ends

on('H. a remote session ends', () => {
  it('8 hours after the sign-in, however much it is used and whatever GitHub\'s token still allows', async () => {
    for (const life of [{ access: 48 * 3600, refresh: 15_897_600 }, { access: 28_800, refresh: 15_897_600 }]) {
      const c = await consoleWith()
      c.world.life = life
      const b = new Browser(c, 'remote')
      expect((await b.signIn()).status).toBe(200)
      const cookie = b.cookie
      const ends = json(await b.get('/_console/session')).expiresAt
      expect(Date.parse(String(ends)), 'the end it tells the page').toBeLessThanOrEqual(START + 8 * HOUR)
      // The last use is inside the last five minutes of an 8-hour token, where a token that can be refreshed is.
      for (const h of [2, 2, 2]) { later(h * HOUR); await works(b) }
      later(2 * HOUR - 4 * MIN)
      await works(b)
      later(4 * MIN + 1000)
      const mark = c.world.calls.length
      await bothRefused(b, 'after 8 hours', { headers: { cookie } })
      expect(c.world.calls.slice(mark).filter(x => x.to === 'github' && x.method === 'POST'), 'nothing is refreshed').toEqual([])
      expect(json(await b.get('/_console/session', { headers: { cookie } })).decide).toBe('signed-out')
      vi.setSystemTime(START)
    }
  })

  it('with the token, when that is sooner', async () => {
    const c = await consoleWith()
    c.world.life = { access: 3600, refresh: null }
    const b = new Browser(c, 'remote')
    await b.signIn()
    const cookie = b.cookie
    later(50 * MIN)
    await works(b)
    later(10 * MIN + 1000)
    await bothRefused(b, 'after the token ended', { headers: { cookie } })
  })

  it('at sign-out: the cookie is cleared, the old one is dead, the token is revoked, and others stay', async () => {
    const { c, b } = await remoteOwner()
    const token = [...c.world.tokens.keys()][0]
    const second = new Browser(c, 'remote')
    await second.signIn()
    const local = await localOwner(c)
    const cookie = b.cookie
    expect((await b.post('/_console/signout')).status).toBe(200)
    expect(b.jar.size).toBe(0)
    await bothRefused(b, 'after sign-out', { headers: { cookie } })
    expect(c.world.revoked).toEqual([token])
    await works(second)
    await works(local)
  })

  it('a sign-out from another site or with another Access email ends nothing', async () => {
    const { c, b } = await remoteOwner()
    const cookie = b.cookie
    await refused(c, 'another site', () => new Browser(c, 'remote').post('/_console/signout', {}, { headers: { cookie, origin: 'https://evil.example.test' } }))
    await new Browser(c, 'remote', BOB).post('/_console/signout', {}, { headers: { cookie } })
    await works(b)
  })

  it('at a restart, with a sign-in that was still waiting', async () => {
    const { c, b } = await remoteOwner()
    const waiting = new Browser(c, 'remote')
    const back = await waiting.leave()
    await c.stop()
    const again = await consoleWith(SETTING_ON, { world: c.world })
    b.c = again
    waiting.c = again
    await bothRefused(b, 'after a restart')
    await refused(again, 'a sign-in from before the restart', () => waiting.finish(back))
    await b.signIn()
    await works(b)
  })
})
