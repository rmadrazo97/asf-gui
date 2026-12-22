import { createHash } from 'node:crypto'
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { request, type IncomingHttpHeaders, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { LIVE_CONFIG } from '../src/fixtures/v1-live.ts'
import {
  APPROVE_INPUT, APPROVED, CHANGES_REQUESTED, REVIEW_APP_TOKEN, REVIEW_CARD, REVIEW_CLIENT_ID, REVIEW_HEAD, REVIEW_KEY, REVIEW_NONCE, REVIEW_PERSON_TOKEN,
} from '../src/fixtures/v1-review.ts'
import schemas from '../docs/api/v1-schemas.json' with { type: 'json' }
import { GITHUB_DEVICE_CODE_URL, GITHUB_TOKEN_URL, redactSecrets, redactTokenFields } from './decide.ts'
import { ALLOWED_ACTIONS, createProxyServer } from './proxy.ts'
import type { RemoteAccess } from './remote.ts'
import {
  NOTE_MAX, noteOf, readReviewSecret, REVIEW_ACTIONS, REVIEW_CALLBACK_HEADERS, REVIEW_CARD_PATH, REVIEW_CALLBACK_HTML, REVIEW_CALLBACK_PATH, REVIEW_TOKEN_MS, type ReviewAppSecret,
} from './review-web.ts'
import { resolveSettings } from './settings.ts'
import { GITHUB_API, GITHUB_AUTHORIZE_URL } from './signin-web.ts'

// Made-up values, joined at run time so no file holds a whole secret-looking value.
const REVIEW_SECRET = ['review', 'secret', 'made', 'up', '9e1f'].join('-')
const READ_KEY = ['read', 'key', 'made', 'up', '11aa'].join('-')
const CONSOLE_KEY = ['console', 'key', 'made', 'up', '22bb'].join('-')
const PERSON_TOKEN = REVIEW_PERSON_TOKEN
const REVIEW_TOKEN = REVIEW_APP_TOKEN
const REVIEW_REFRESH = ['review', 'refresh', 'made', 'up', '55ee'].join('-')
const NONCE = REVIEW_NONCE
const UPSTREAM = 'http://127.0.0.1:7461'
const SIGNIN_CLIENT = 'Iv1.signinexample'
const REVIEW_CLIENT = REVIEW_CLIENT_ID
const KEY = REVIEW_KEY
const HEAD = REVIEW_HEAD
const OTHER_HEAD = 'b2'.repeat(20)
const CONFIG_ON = { ...LIVE_CONFIG, consoleSignIn: { clientId: SIGNIN_CLIENT, kind: 'github-app' }, decisionDoors: { doors: ['cli', 'console'], origin: 'policy' } }
const CONFIG_DOOR_OFF = { ...CONFIG_ON, decisionDoors: { doors: ['cli'], origin: 'policy' } }
const REDIRECT = 'http://127.0.0.1:5174/_console/review/callback'
const SECRET: ReviewAppSecret = { secret: REVIEW_SECRET, clientId: REVIEW_CLIENT }

/** The factory's reviewCard answer (src/fixtures/v1-review.ts, checked against the vendored schema in src/api.test.ts). */
const card = (over: Record<string, unknown> = {}) => ({ ...structuredClone(REVIEW_CARD), ...over })

interface Call { url: string; method: string; auth: string | undefined; user: string | undefined; body: string }
interface World {
  config: unknown
  card: unknown
  cardStatus: number
  /** The review code swaps, in order: GitHub's answer, or 'down'. */
  tokens: (unknown | 'down')[]
  /** The factory's status {key} answer. */
  status: unknown
  /** The factory's answer to approve / request-changes. */
  submit: { status: number; body: unknown }
  /** GitHub's answers to the revokes, in order: a status, or 'down' (the fetch throws). Empty: 204. */
  revoke: (number | 'down')[]
  /** Thrown by the factory's approve / request-changes instead of an answer. */
  submitThrows: Error | null
}
let calls: Call[] = []
let world: World

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const stub: typeof fetch = async (input, init) => {
  const url = String(input)
  const headers = (init?.headers ?? {}) as Record<string, string>
  const body = String(init?.body ?? '')
  calls.push({ url, method: init?.method ?? 'GET', auth: headers.authorization, user: headers['x-asf-user-token'], body })
  if (url === GITHUB_DEVICE_CODE_URL) {
    return reply({ device_code: 'dc-example', user_code: 'ABCD-EFGH', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 })
  }
  if (url === GITHUB_TOKEN_URL) {
    if (new URLSearchParams(body).get('device_code')) return reply({ access_token: PERSON_TOKEN, expires_in: 28800, token_type: 'bearer', scope: '' })
    const next = world.tokens.shift() ?? { error: 'bad_verification_code' }
    if (next === 'down') throw new TypeError('fetch failed')
    return reply(next)
  }
  if (url.startsWith(`${GITHUB_API}/applications/`)) {
    const next = world.revoke.shift() ?? 204
    if (next === 'down') throw new TypeError('fetch failed')
    return new Response(null, { status: next })
  }
  if (url === `${UPSTREAM}/v1/config`) return reply(world.config)
  if (url === `${UPSTREAM}/v1/review/card`) return reply(world.card, world.cardStatus)
  if (url === `${UPSTREAM}/v1/status`) return reply(world.status)
  if (url === `${UPSTREAM}/v1/review/approve` || url === `${UPSTREAM}/v1/review/request-changes`) {
    if (world.submitThrows) throw world.submitThrows
    return reply(world.submit.body, world.submit.status)
  }
  return reply({ ok: true })
}

const TOKENS = { access_token: REVIEW_TOKEN, expires_in: 28800, refresh_token: REVIEW_REFRESH, refresh_token_expires_in: 15897600, token_type: 'bearer', scope: '' }

beforeEach(() => {
  calls = []
  world = {
    config: CONFIG_ON, card: card(), cardStatus: 200, tokens: [TOKENS],
    status: { kind: 'item', key: KEY, decisionNonce: NONCE },
    submit: { status: 200, body: APPROVED },
    revoke: [], submitThrows: null,
  }
})
afterEach(() => { vi.useRealTimers() })

let tmp = ''
let n = 0
beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'asf-gui-review-web-'))
  await mkdir(join(tmp, 'dist'), { recursive: true })
  await writeFile(join(tmp, 'dist', 'index.html'), '<!doctype html>')
})
afterAll(async () => { await rm(tmp, { recursive: true, force: true }) })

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
async function start(opts: { secret?: ReviewAppSecret | null; remote?: RemoteAccess | null } = {}): Promise<Proxy> {
  const logs: string[] = []
  const server = createProxyServer({
    distDir: join(tmp, 'dist'), token: READ_KEY, consoleToken: CONSOLE_KEY, consoleTokenFile: '/home/someone/.config/asf/api-token-console',
    upstream: UPSTREAM, fetch: stub, log: l => logs.push(l), remote: opts.remote ?? null, port: 5174,
    reviewApp: opts.secret === undefined ? SECRET : opts.secret,
  })
  const sock = join(tmp, `r${n++}.sock`)
  await new Promise<void>(ok => server.listen(sock, () => ok()))
  return { sock, logs, replies: [], server }
}
const stop = (p: Proxy) => new Promise<void>(ok => p.server.close(() => ok()))
async function go(p: Proxy, method: string, path: string, cookie: string | null, opts: { body?: unknown; headers?: Record<string, string> } = {}): Promise<Reply> {
  const r = await call(p.sock, method, path, { ...opts, headers: { ...(cookie ? { cookie } : {}), ...opts.headers } })
  p.replies.push(r)
  return r
}
const cookieOf = (r: Reply) => (r.headers['set-cookie']?.[0] ?? '').split(';')[0]
const bodyOf = (r: Reply) => JSON.parse(r.body) as Record<string, unknown>

/** A device sign-in, to have a session: returns its cookie. */
async function signIn(p: Proxy): Promise<string> {
  const s = await go(p, 'POST', '/_console/signin/start', null, { body: {} })
  expect(s.status).toBe(200)
  const r = await go(p, 'POST', '/_console/signin/poll', cookieOf(s), { body: {} })
  expect(bodyOf(r).state).toBe('signed-in')
  return cookieOf(r)
}

const ASK = { key: KEY, act: 'approve', headSha: HEAD }
/** Starts a review sign-in and returns the authorize URL's query. */
async function startReview(p: Proxy, cookie: string, body: unknown = ASK): Promise<URLSearchParams> {
  const r = await go(p, 'POST', '/_console/review/start', cookie, { body })
  expect(r.status, r.body).toBe(200)
  const url = new URL(bodyOf(r).authorizeUrl as string)
  expect(`${url.origin}${url.pathname}`).toBe(GITHUB_AUTHORIZE_URL)
  return url.searchParams
}
const finish = (p: Proxy, cookie: string, state: string, code = 'code1234') => go(p, 'POST', '/_console/review/finish', cookie, { body: { code, state } })
const submit = (p: Proxy, cookie: string, body: unknown = ASK) => go(p, 'POST', '/_console/review/submit', cookie, { body })

const exchanges = () => calls.filter(c => c.url === GITHUB_TOKEN_URL && new URLSearchParams(c.body).has('code'))
const revokes = () => calls.filter(c => c.url === `${GITHUB_API}/applications/${REVIEW_CLIENT}/token`)
const revoked = () => revokes().map(c => JSON.parse(c.body).access_token as string)
const upstream = (path: string) => calls.filter(c => c.url === `${UPSTREAM}${path}`)

/** No secret, token, verifier or nonce in any answer or log line. */
function clean(p: Proxy, extra: string[] = []) {
  const text = [...p.replies.map(r => `${JSON.stringify(r.headers)}${r.body}`), ...p.logs].join('\n')
  for (const s of [REVIEW_SECRET, REVIEW_TOKEN, REVIEW_REFRESH, PERSON_TOKEN, CONSOLE_KEY, READ_KEY, NONCE, ...extra]) expect(text).not.toContain(s)
}

describe('the review secret file', () => {
  it('is read like the sign-in secret, with the client ID beside it', async () => {
    const dir = await mkdtemp(join(tmp, 'sec-'))
    const file = join(dir, 'review-client-secret')
    expect(await readReviewSecret(file)).toBeNull()
    await writeFile(file, `${REVIEW_SECRET}\n`, { mode: 0o644 })
    await chmod(file, 0o644)
    const open = await readReviewSecret(file)
    expect(open && 'problem' in open && open.problem).toContain('the review client secret file')
    expect(JSON.stringify(open)).not.toContain(REVIEW_SECRET)
    await chmod(file, 0o600)
    expect(await readReviewSecret(file)).toEqual({ secret: REVIEW_SECRET, clientId: null })
    await writeFile(`${file}.client-id`, `${REVIEW_CLIENT}\n`)
    expect(await readReviewSecret(file)).toEqual({ secret: REVIEW_SECRET, clientId: REVIEW_CLIENT })
    await writeFile(`${file}.client-id`, 'not one id\n')
    const bad = await readReviewSecret(file)
    expect(bad && 'problem' in bad).toBe(true)
  })

  it('is set by --review-secret-file, then ASF_CONSOLE_REVIEW_SECRET_FILE, then the default', () => {
    expect(resolveSettings(['--review-secret-file', '/x/flag'], { ASF_CONSOLE_REVIEW_SECRET_FILE: '/x/env' }).reviewSecretFile).toBe('/x/flag')
    expect(resolveSettings([], { ASF_CONSOLE_REVIEW_SECRET_FILE: '/x/env' }).reviewSecretFile).toBe('/x/env')
    expect(resolveSettings([], {}).reviewSecretFile).toMatch(/\.config\/asf\/review-client-secret$/)
  })
})

/** The parts of the vendored JSON Schemas these tests read. */
interface Json { properties?: Record<string, Json>; required?: string[]; additionalProperties?: boolean; anyOf?: Json[]; enum?: string[]; pattern?: string; minLength?: number; maxLength?: number }
const vendored = schemas as unknown as { actions: Record<string, { action: string; input: Json; output: Json }>; reviews: Record<string, { action: string; input: Json; output: Json }> }

describe('the vendored contract (docs/api/v1-schemas.json, @asf/api review-actions.ts)', () => {
  it('names the card read and the two review actions at the paths the server uses', () => {
    expect(vendored.actions[REVIEW_CARD_PATH]?.action).toBe('reviewCard')
    expect(Object.fromEntries(Object.entries(vendored.reviews).map(([path, a]) => [a.action, path]))).toEqual(REVIEW_ACTIONS)
  })

  it('takes from submit exactly the fields it sends: approve no note, a request for changes a note of 1 to 4000', () => {
    const approve = vendored.reviews[REVIEW_ACTIONS.approve].input
    const changes = vendored.reviews[REVIEW_ACTIONS.requestChanges].input
    for (const i of [approve, changes]) expect(i.additionalProperties).toBe(false)
    expect(Object.keys(approve.properties!).sort()).toEqual(Object.keys(APPROVE_INPUT).sort())
    expect([...approve.required!].sort()).toEqual(Object.keys(APPROVE_INPUT).sort())
    expect([...changes.required!].sort()).toEqual([...Object.keys(APPROVE_INPUT), 'note'].sort())
    expect(changes.properties!.note).toMatchObject({ minLength: 1, maxLength: NOTE_MAX })
    for (const [k, v] of Object.entries(APPROVE_INPUT)) {
      const pattern = approve.properties![k].pattern
      if (pattern) expect(new RegExp(pattern, 'u').test(v), k).toBe(true)
    }
  })

  it('the card has the fields start reads', () => {
    const out = vendored.actions[REVIEW_CARD_PATH].output
    for (const k of ['key', 'headSha', 'reviewApp', 'can']) expect(out.required).toContain(k)
    expect(Object.keys(out.properties!.can.properties!)).toEqual(Object.keys(REVIEW_ACTIONS))
    expect(out.properties!.reviewApp.anyOf![0].properties!.clientId.pattern).toBe('^[A-Za-z0-9._-]{1,64}$')
  })
})

describe('the allow-list', () => {
  it('forwards the review card and never the review actions', () => {
    expect(ALLOWED_ACTIONS.has('/v1/review/card')).toBe(true)
    expect(ALLOWED_ACTIONS.has('/v1/review/approve')).toBe(false)
    expect(ALLOWED_ACTIONS.has('/v1/review/request-changes')).toBe(false)
  })
})

describe('token redaction', () => {
  it('drops userToken and reviewToken fields whatever they hold, at any depth', () => {
    const text = JSON.stringify({ error: { input: { key: KEY, userToken: 'u-anything', reviewToken: 'r-anything', note: 'kept' } }, list: [{ reviewToken: 'x' }] })
    const out = redactTokenFields(text)
    expect(out).not.toContain('u-anything')
    expect(out).not.toContain('r-anything')
    expect(JSON.parse(out)).toEqual({ error: { input: { key: KEY, userToken: '[redacted]', reviewToken: '[redacted]', note: 'kept' } }, list: [{ reviewToken: '[redacted]' }] })
    expect(redactSecrets(text, [])).toBe(out)
    expect(redactTokenFields('not json "userToken"')).toBe('not json "userToken"')
    expect(redactTokenFields('{"a":1}')).toBe('{"a":1}')
  })
})

describe('the note', () => {
  it('is required on a request for changes, 1 to 4000 characters after trim, never cut; approve takes none', () => {
    expect(noteOf('approve', undefined)).toBeNull()
    expect(noteOf('approve', 'x')).toBeUndefined()
    expect(noteOf('requestChanges', undefined)).toBeUndefined()
    expect(noteOf('requestChanges', '   ')).toBeUndefined()
    expect(noteOf('requestChanges', ` ${'a'.repeat(4000)} `)).toBe('a'.repeat(4000))
    expect(noteOf('requestChanges', 'a'.repeat(4001))).toBeUndefined()
  })
})

describe('review sign-in and submit', () => {
  it('approves: start, finish, submit; the token is sent once and revoked', async () => {
    const p = await start()
    try {
      const cookie = await signIn(p)
      const q = await startReview(p, cookie, { ...ASK, returnTo: '/#inbox/EX-7' })
      expect(q.get('client_id')).toBe(REVIEW_CLIENT)
      expect(q.get('redirect_uri')).toBe(REDIRECT)
      expect(q.get('code_challenge_method')).toBe('S256')
      expect(q.get('state')).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(q.has('scope')).toBe(false)
      // The card was read with the console key and the person's token.
      expect(upstream('/v1/review/card')).toEqual([expect.objectContaining({ auth: `Bearer ${CONSOLE_KEY}`, user: PERSON_TOKEN, body: JSON.stringify({ key: KEY }) })])

      const f = await finish(p, cookie, q.get('state') as string)
      expect(f.status, f.body).toBe(200)
      expect(bodyOf(f)).toMatchObject({ state: 'ready', key: KEY, act: 'approve', headSha: HEAD, returnTo: '/#inbox/EX-7' })
      // The exchange: the secret, the code, the same redirect and the exact verifier whose S256 is the challenge.
      const [x] = exchanges()
      const form = new URLSearchParams(x.body)
      expect(form.get('client_id')).toBe(REVIEW_CLIENT)
      expect(form.get('client_secret')).toBe(REVIEW_SECRET)
      expect(form.get('code')).toBe('code1234')
      expect(form.get('redirect_uri')).toBe(REDIRECT)
      const verifier = form.get('code_verifier') as string
      expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(createHash('sha256').update(verifier, 'ascii').digest('base64url')).toBe(q.get('code_challenge'))
      expect(revokes()).toHaveLength(0)

      const s = await submit(p, cookie)
      expect(s.status, s.body).toBe(200)
      expect(bodyOf(s)).toMatchObject({ reviewId: 901, state: 'approved' })
      // A fresh nonce, read with the console key and the person's token.
      expect(upstream('/v1/status')).toEqual([expect.objectContaining({ auth: `Bearer ${CONSOLE_KEY}`, user: PERSON_TOKEN, body: JSON.stringify({ key: KEY }) })])
      const [a] = upstream('/v1/review/approve')
      expect(a.auth).toBe(`Bearer ${CONSOLE_KEY}`)
      expect(JSON.parse(a.body)).toEqual(APPROVE_INPUT)
      expect(upstream('/v1/review/request-changes')).toHaveLength(0)
      // Revoked at GitHub with the review App's own Basic auth, before the answer came back.
      expect(revoked()).toEqual([REVIEW_TOKEN])
      expect(revokes()[0].auth).toBe(`Basic ${Buffer.from(`${REVIEW_CLIENT}:${REVIEW_SECRET}`).toString('base64')}`)
      expect(revokes()[0].method).toBe('DELETE')
      // Used once: a second submit has no token.
      const again = await submit(p, cookie)
      expect(again.status).toBe(409)
      expect(bodyOf(again).code).toBe('review-sign-in')
      expect(upstream('/v1/review/approve')).toHaveLength(1)
      clean(p, [verifier])
      expect(p.logs.every(l => /^(GET|POST) \/[^\s]* \d{3}$/.test(l))).toBe(true)
    } finally { await stop(p) }
  })

  it('requests changes with the note, trimmed and whole', async () => {
    const p = await start()
    try {
      const cookie = await signIn(p)
      const ask = { key: KEY, act: 'requestChanges', headSha: HEAD }
      const q = await startReview(p, cookie, ask)
      expect((await finish(p, cookie, q.get('state') as string)).status).toBe(200)
      expect((await submit(p, cookie, ask)).status).toBe(400)
      // A note that fails the input keeps the token for a corrected submit.
      expect(revokes()).toHaveLength(0)
      world.submit = { status: 200, body: CHANGES_REQUESTED }
      const note = `  Rename the field, please.\n${'x'.repeat(3970)}  `
      const s = await submit(p, cookie, { ...ask, note })
      expect(s.status, s.body).toBe(200)
      expect(JSON.parse(upstream('/v1/review/request-changes')[0].body)).toEqual({
        ...APPROVE_INPUT, note: note.trim(),
      })
      expect(revoked()).toEqual([REVIEW_TOKEN])
    } finally { await stop(p) }
  })

  it('spends a state on its first answer, right or wrong', async () => {
    const p = await start()
    try {
      const cookie = await signIn(p)
      const q = await startReview(p, cookie)
      const wrong = await finish(p, cookie, 'w'.repeat(43))
      expect(wrong.status).toBe(400)
      expect(bodyOf(wrong).code).toBe('state')
      const right = await finish(p, cookie, q.get('state') as string)
      expect(right.status).toBe(400)
      expect(bodyOf(right).code).toBe('expired')
      // And a right answer cannot be replayed either.
      const q2 = await startReview(p, cookie)
      expect((await finish(p, cookie, q2.get('state') as string)).status).toBe(200)
      expect((await finish(p, cookie, q2.get('state') as string)).status).toBe(400)
      expect(exchanges()).toHaveLength(1)
    } finally { await stop(p) }
  })

  it('ties the state to the session that started it', async () => {
    const p = await start()
    try {
      const a = await signIn(p)
      const b = await signIn(p)
      const q = await startReview(p, a)
      const other = await finish(p, b, q.get('state') as string)
      expect(other.status).toBe(400)
      expect(bodyOf(other).code).toBe('expired')
      expect((await finish(p, 'asf_console=nobody', q.get('state') as string)).status).toBe(401)
      expect(exchanges()).toHaveLength(0)
      // Session b has no token either.
      expect((await submit(p, b)).status).toBe(409)
    } finally { await stop(p) }
  })

  it('refuses a token that ends within a minute as too short, not as replaced, and revokes it', async () => {
    const p = await start()
    try {
      world.tokens = [{ ...TOKENS, expires_in: 60 }]
      const cookie = await signIn(p)
      const q = await startReview(p, cookie)
      const f = await finish(p, cookie, q.get('state') as string)
      expect(f.status).toBe(502)
      expect(bodyOf(f).code).toBe('short-expiry')
      expect(revoked()).toEqual([REVIEW_TOKEN])
      expect((await submit(p, cookie)).status).toBe(409)
      expect(upstream('/v1/review/approve')).toHaveLength(0)
      clean(p)
    } finally { await stop(p) }
  })

  it('refuses a token answer with no expires_in, and revokes that token', async () => {
    const p = await start()
    try {
      world.tokens = [{ access_token: REVIEW_TOKEN, token_type: 'bearer', scope: '' }]
      const cookie = await signIn(p)
      const q = await startReview(p, cookie)
      const f = await finish(p, cookie, q.get('state') as string)
      expect(f.status).toBe(502)
      expect(bodyOf(f).code).toBe('no-expiry')
      expect(revoked()).toEqual([REVIEW_TOKEN])
      expect((await submit(p, cookie)).status).toBe(409)
      expect(upstream('/v1/review/approve')).toHaveLength(0)
      clean(p)
    } finally { await stop(p) }
  })

  it('says why when GitHub refuses the code or cannot be reached', async () => {
    const p = await start()
    try {
      world.tokens = [{ error: 'bad_verification_code' }, 'down']
      const cookie = await signIn(p)
      let q = await startReview(p, cookie)
      expect(bodyOf(await finish(p, cookie, q.get('state') as string)).code).toBe('github-refused')
      q = await startReview(p, cookie)
      const down = await finish(p, cookie, q.get('state') as string)
      expect(down.status).toBe(502)
      expect(bodyOf(down).code).toBe('github-down')
    } finally { await stop(p) }
  })

  it('revokes the token when the factory refuses the review', async () => {
    const p = await start()
    try {
      // The factory echoes the input it refused: every token is redacted, the field names included.
      world.submit = { status: 403, body: { error: { code: 'forbidden', rule: 'self-review', message: 'you asked for this item', input: { reviewToken: REVIEW_TOKEN, userToken: 'gho_other' } } } }
      const cookie = await signIn(p)
      const q = await startReview(p, cookie)
      await finish(p, cookie, q.get('state') as string)
      const s = await submit(p, cookie)
      expect(s.status).toBe(403)
      expect(bodyOf(s)).toMatchObject({ error: { rule: 'self-review', input: { reviewToken: '[redacted]', userToken: '[redacted]' } } })
      expect(s.body).not.toContain('gho_other')
      expect(revoked()).toEqual([REVIEW_TOKEN])
      clean(p)
    } finally { await stop(p) }
  })

  it('revokes the token when no nonce comes, or the console door closed meanwhile', async () => {
    const p = await start()
    try {
      const cookie = await signIn(p)
      world.status = { kind: 'item', key: KEY }
      let q = await startReview(p, cookie)
      await finish(p, cookie, q.get('state') as string)
      const noNonce = await submit(p, cookie)
      expect(noNonce.status).toBe(403)
      expect(bodyOf(noNonce).code).toBe('no-nonce')
      expect(revoked()).toEqual([REVIEW_TOKEN])

      world.status = { kind: 'item', key: KEY, decisionNonce: NONCE }
      world.tokens = [TOKENS]
      q = await startReview(p, cookie)
      await finish(p, cookie, q.get('state') as string)
      world.config = CONFIG_DOOR_OFF
      const closed = await submit(p, cookie)
      expect(closed.status).toBe(403)
      expect(revoked()).toEqual([REVIEW_TOKEN, REVIEW_TOKEN])
      expect(upstream('/v1/review/approve')).toHaveLength(0)
    } finally { await stop(p) }
  })

  it('sends only the review that was allowed: another act or head is refused and the token revoked', async () => {
    const p = await start()
    try {
      const cookie = await signIn(p)
      const q = await startReview(p, cookie)
      await finish(p, cookie, q.get('state') as string)
      const s = await submit(p, cookie, { key: KEY, act: 'requestChanges', headSha: HEAD, note: 'fix it' })
      expect(s.status).toBe(409)
      expect(bodyOf(s).code).toBe('review-sign-in')
      expect(revoked()).toEqual([REVIEW_TOKEN])
      expect(upstream('/v1/status')).toHaveLength(0)
    } finally { await stop(p) }
  })

  it('keeps a token at most 10 minutes, then revokes it', async () => {
    const p = await start()
    try {
      const cookie = await signIn(p)
      const q = await startReview(p, cookie)
      const f = await finish(p, cookie, q.get('state') as string)
      const ends = Date.parse(bodyOf(f).expiresAt as string)
      expect(ends - Date.now()).toBeLessThanOrEqual(REVIEW_TOKEN_MS)
      expect(ends - Date.now()).toBeGreaterThan(REVIEW_TOKEN_MS - 5_000)
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(Date.now() + REVIEW_TOKEN_MS + 1_000)
      const late = await submit(p, cookie)
      expect(late.status).toBe(409)
      expect(revoked()).toEqual([REVIEW_TOKEN])
      expect(upstream('/v1/review/approve')).toHaveLength(0)
    } finally { await stop(p) }
  })

  it('keeps it less when GitHub ends it sooner', async () => {
    const p = await start()
    try {
      world.tokens = [{ ...TOKENS, expires_in: 300 }]
      const cookie = await signIn(p)
      const q = await startReview(p, cookie)
      const f = await finish(p, cookie, q.get('state') as string)
      expect(Date.parse(bodyOf(f).expiresAt as string) - Date.now()).toBeLessThanOrEqual(240_000)
    } finally { await stop(p) }
  })

  it('revokes the token at sign-out, and when a new review starts', async () => {
    const p = await start()
    try {
      const cookie = await signIn(p)
      let q = await startReview(p, cookie)
      await finish(p, cookie, q.get('state') as string)
      world.tokens = [{ ...TOKENS, access_token: `${REVIEW_TOKEN}-2` }]
      q = await startReview(p, cookie)
      expect(revoked()).toEqual([REVIEW_TOKEN])
      await finish(p, cookie, q.get('state') as string)
      expect((await go(p, 'POST', '/_console/signout', cookie, { body: {} })).status).toBe(200)
      expect(revoked()).toEqual([REVIEW_TOKEN, `${REVIEW_TOKEN}-2`])
      expect((await submit(p, cookie)).status).toBe(401)
      clean(p, [`${REVIEW_TOKEN}-2`])
    } finally { await stop(p) }
  })

  it('checks the card before sending anyone to GitHub', async () => {
    const p = await start()
    try {
      const cookie = await signIn(p)
      const refusedWith = async (code: string, status: number) => {
        const r = await go(p, 'POST', '/_console/review/start', cookie, { body: ASK })
        expect(r.status, r.body).toBe(status)
        expect(bodyOf(r).code).toBe(code)
        expect(bodyOf(r).authorizeUrl).toBeUndefined()
        return bodyOf(r)
      }
      world.card = card({ headSha: OTHER_HEAD })
      expect(await refusedWith('head-moved', 409)).toMatchObject({ headSha: OTHER_HEAD })
      world.card = card({ can: { approve: 'self-review', requestChanges: null } })
      expect(await refusedWith('not-allowed', 403)).toMatchObject({ rule: 'self-review' })
      world.card = card({ reviewApp: null })
      await refusedWith('review-app-off', 409)
      world.card = card({ reviewApp: { clientId: 'Iv1.someotherapp' } })
      await refusedWith('secret-app', 409)
      world.card = { error: { code: 'not-found' } }
      world.cardStatus = 404
      await refusedWith('unavailable', 502)
      world.card = card()
      world.cardStatus = 200
      world.config = CONFIG_DOOR_OFF
      await refusedWith('door-off', 403)
      expect(exchanges()).toHaveLength(0)
    } finally { await stop(p) }
  })

  it('passes on every rule the vendored card may give for a button it does not offer', async () => {
    const rules = vendored.actions[REVIEW_CARD_PATH].output.properties!.can.properties!.approve.anyOf!.flatMap(x => x.enum ?? [])
    expect(rules.length).toBeGreaterThan(0)
    const p = await start()
    try {
      const cookie = await signIn(p)
      for (const rule of rules) {
        world.card = card({ can: { approve: rule, requestChanges: null } })
        const r = await go(p, 'POST', '/_console/review/start', cookie, { body: ASK })
        expect(r.status, rule).toBe(403)
        expect(bodyOf(r)).toMatchObject({ code: 'not-allowed', rule })
      }
      expect(exchanges()).toHaveLength(0)
    } finally { await stop(p) }
  })

  it('takes a well-formed ask only', async () => {
    const p = await start()
    try {
      const cookie = await signIn(p)
      for (const body of [{}, { ...ASK, act: 'merge' }, { ...ASK, headSha: 'abc' }, { ...ASK, key: 'ex-7' }, { ...ASK, repo: 'other/repo' }, { ...ASK, number: 3 }]) {
        expect((await go(p, 'POST', '/_console/review/start', cookie, { body })).status).toBe(400)
      }
      expect((await submit(p, cookie, { ...ASK, note: 'no note on approve' })).status).toBe(400)
      expect(upstream('/v1/review/card')).toHaveLength(0)
    } finally { await stop(p) }
  })

  it('needs a sign-in, the secret file and the 127.0.0.1 address', async () => {
    const off = await start({ secret: null })
    try {
      const cookie = await signIn(off)
      const r = await go(off, 'POST', '/_console/review/start', cookie, { body: ASK })
      expect(r.status).toBe(409)
      expect(bodyOf(r).code).toBe('review-off')
      // No secret: no callback page, and finish and submit do not exist either.
      expect((await go(off, 'GET', REVIEW_CALLBACK_PATH, null)).status).toBe(404)
      expect((await finish(off, cookie, 's'.repeat(43))).status).toBe(404)
      expect((await submit(off, cookie)).status).toBe(404)
    } finally { await stop(off) }
    const p = await start()
    try {
      expect((await go(p, 'POST', '/_console/review/start', null, { body: ASK })).status).toBe(401)
      expect((await submit(p, 'asf_console=nobody')).status).toBe(401)
      const cookie = await signIn(p)
      const r = await go(p, 'POST', '/_console/review/start', cookie, { body: ASK, headers: { host: 'localhost:5174' } })
      expect(r.status).toBe(409)
      expect(bodyOf(r).code).toBe('address')
    } finally { await stop(p) }
  })

  it('refuses every review route to a remote request', async () => {
    const p = await start({ remote: REMOTE })
    try {
      const cookie = await signIn(p)
      const remote = { host: 'console.example.com', origin: 'https://console.example.com', 'cf-access-jwt-assertion': 'x' }
      for (const [method, path, body] of [
        ['POST', '/_console/review/start', ASK], ['POST', '/_console/review/finish', { code: 'c', state: 's'.repeat(43) }],
        ['POST', '/_console/review/submit', ASK], ['GET', REVIEW_CALLBACK_PATH, undefined],
      ] as const) {
        const r = await go(p, method, path, cookie, { body, headers: remote })
        expect(r.status, path).toBe(403)
      }
      // A loopback Host with a Cloudflare header is remote too.
      expect((await go(p, 'POST', '/_console/review/start', cookie, { body: ASK, headers: { 'cf-ray': '1' } })).status).toBe(403)
      expect(upstream('/v1/review/card')).toHaveLength(0)
    } finally { await stop(p) }
  })

  it('serves a fixed callback page that reads nothing from the request', async () => {
    const p = await start()
    try {
      const r = await go(p, 'GET', `${REVIEW_CALLBACK_PATH}?code=c0de&state=${'s'.repeat(43)}&x=<script>`, null)
      expect(r.status).toBe(200)
      expect(r.body).toBe(REVIEW_CALLBACK_HTML)
      for (const [k, v] of Object.entries(REVIEW_CALLBACK_HEADERS)) expect(r.headers[k]).toBe(v)
      expect(r.headers['content-security-policy']).toContain("connect-src 'self'")
      expect(r.body).toContain('/_console/review/finish')
      expect(p.logs).toEqual([`GET ${REVIEW_CALLBACK_PATH} 200`])
    } finally { await stop(p) }
  })

  it('retries a failed revoke once, then logs a code only', async () => {
    for (const fails of [[503, 503], ['down', 'down'], [500]] as (number | 'down')[][]) {
      world.tokens = [TOKENS]
      const p = await start()
      try {
        const cookie = await signIn(p)
        const q = await startReview(p, cookie)
        expect((await finish(p, cookie, q.get('state') as string)).status).toBe(200)
        world.revoke = [...fails]
        const r = await submit(p, cookie)
        expect(r.status, r.body).toBe(200)
        expect(revoked()).toEqual([REVIEW_TOKEN, REVIEW_TOKEN])
        const failed = p.logs.filter(l => l === 'review revoke failed')
        expect(failed, String(fails)).toHaveLength(fails.length === 2 ? 1 : 0)
        clean(p)
      } finally { await stop(p); calls = [] }
    }
  })

  it('says review-timeout when approve takes too long, and still revokes', async () => {
    const p = await start()
    try {
      const cookie = await signIn(p)
      const q = await startReview(p, cookie)
      expect((await finish(p, cookie, q.get('state') as string)).status).toBe(200)
      world.submitThrows = new DOMException('The operation was aborted due to timeout', 'TimeoutError')
      const r = await submit(p, cookie)
      expect(r.status).toBe(504)
      expect(bodyOf(r).code).toBe('review-timeout')
      expect(revoked()).toEqual([REVIEW_TOKEN])
      world.submitThrows = new TypeError('fetch failed')
      world.tokens = [TOKENS]
      const q2 = await startReview(p, cookie)
      expect((await finish(p, cookie, q2.get('state') as string)).status).toBe(200)
      const r2 = await submit(p, cookie)
      expect(r2.status).toBe(502)
      expect(bodyOf(r2).code).toBe('unavailable')
      clean(p)
    } finally { await stop(p) }
  })
})

describe('the review card read', () => {
  const read = (p: Proxy, cookie: string | null, headers: Record<string, string> = {}) =>
    go(p, 'POST', '/v1/review/card', cookie, { body: { key: KEY }, headers })

  it('goes with the console key and the signed-in person on this computer, else with the read key alone', async () => {
    const p = await start({ remote: REMOTE })
    try {
      expect((await read(p, null)).status).toBe(200)
      expect(upstream('/v1/review/card')).toEqual([expect.objectContaining({ auth: `Bearer ${READ_KEY}`, user: undefined })])
      calls = []
      const cookie = await signIn(p)
      expect((await read(p, cookie)).status).toBe(200)
      expect(upstream('/v1/review/card')).toEqual([expect.objectContaining({ auth: `Bearer ${CONSOLE_KEY}`, user: PERSON_TOKEN })])
      calls = []
      const remote = { host: 'console.example.com', origin: 'https://console.example.com', 'cf-access-jwt-assertion': 'x' }
      expect((await read(p, cookie, remote)).status).toBe(200)
      expect(upstream('/v1/review/card')).toEqual([expect.objectContaining({ auth: `Bearer ${READ_KEY}`, user: undefined })])
      clean(p)
    } finally { await stop(p) }
  })

  it('falls back to the read key without the person when the console key is refused, and redacts an echoed token', async () => {
    const p = await start()
    try {
      const cookie = await signIn(p)
      world.card = card({ echo: PERSON_TOKEN })
      expect((await read(p, cookie)).status).toBe(200)
      world.cardStatus = 401
      const before = calls.length
      await read(p, cookie)
      const tried = calls.slice(before).filter(c => c.url === `${UPSTREAM}/v1/review/card`)
      expect(tried.map(c => [c.auth, c.user])).toEqual([[`Bearer ${CONSOLE_KEY}`, PERSON_TOKEN], [`Bearer ${READ_KEY}`, undefined]])
      clean(p)
    } finally { await stop(p) }
  })

  it('with access.fromGitHub on, goes only with a signed-in person on this computer: no person, no read, no fallback', async () => {
    world.config = { ...CONFIG_ON, access: { fromGitHub: true } }
    const p = await start({ remote: REMOTE })
    try {
      const out = await read(p, null)
      expect(out.status).toBe(422)
      expect(bodyOf(out).error).toEqual(expect.objectContaining({ code: 'refused', rule: 'sign-in-again' }))
      expect(upstream('/v1/review/card')).toHaveLength(0)
      const cookie = await signIn(p)
      const remote = { host: 'console.example.com', origin: 'https://console.example.com', 'cf-access-jwt-assertion': 'x' }
      expect((await read(p, cookie, remote)).status).toBe(422)
      expect(upstream('/v1/review/card')).toHaveLength(0)
      expect((await read(p, cookie)).status).toBe(200)
      expect(upstream('/v1/review/card')).toEqual([expect.objectContaining({ auth: `Bearer ${CONSOLE_KEY}`, user: PERSON_TOKEN })])
      calls = []
      world.cardStatus = 401
      expect((await read(p, cookie)).status).toBe(401)
      expect(upstream('/v1/review/card').map(c => [c.auth, c.user])).toEqual([[`Bearer ${CONSOLE_KEY}`, PERSON_TOKEN]])
      clean(p)
    } finally { await stop(p) }
  })

  it('is not forwarded while the factory config cannot be read (the switch unknown)', async () => {
    world.config = 'not a config'
    const p = await start()
    try {
      const out = await read(p, null)
      expect(out.status).toBe(503)
      expect(bodyOf(out).error).toEqual(expect.objectContaining({ rule: 'access-switch' }))
      expect(upstream('/v1/review/card')).toHaveLength(0)
    } finally { await stop(p) }
  })
})
