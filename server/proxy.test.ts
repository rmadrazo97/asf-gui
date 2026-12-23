import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { request, type IncomingHttpHeaders, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACTIONS, TIMEOUT_MS } from '../src/live.ts'
import {
  ALLOWED_ACTIONS, CONSOLE_INFO_PATH, CONSOLE_KEY_READS, createProxyServer, EXPLAIN_PATH, DEFAULT_UPSTREAM_TIMEOUT_MS, HOST, PERSON_READS, PERSON_READS_OFF, readToken, upstreamTimeoutMs,
} from './proxy.ts'
import { createReadKeyCheck, gateKeys, type ReadKeyCheck } from './read-key.ts'

const TOKEN = 'tok_test_6f1c2d9e8a7b4c3d'

// The proxy is exercised over a Unix socket and the factory API is a stub fetch, so the tests
// need no TCP port. The stub is hostile: it echoes the Authorization header in body and headers.
interface Seen { method: string; url: string; headers: Record<string, string>; body: string }
let seen: Seen[] = []
let tmp = ''
let dist = ''
let tokenFile = ''
let n = 0

const UPSTREAM = 'http://127.0.0.1:7461'
const echoFetch: typeof fetch = async (input, init) => {
  const headers = { ...(init?.headers as Record<string, string>) }
  seen.push({ method: init?.method ?? 'GET', url: String(input), headers, body: String(init?.body ?? '') })
  return new Response(JSON.stringify({ ok: true, path: String(input), echo: headers.authorization }), {
    status: 200, headers: { 'content-type': 'application/json', 'x-echo-auth': String(headers.authorization), 'set-cookie': 'a=b' },
  })
}

const listen = (s: Server, path: string) => new Promise<string>(ok => s.listen(path, () => ok(path)))
const close = (s: Server) => new Promise<void>(ok => s.close(() => ok()))

interface Reply { status: number; headers: IncomingHttpHeaders; body: string }
// A POST carries what the console's own page sends (its Origin and a JSON Content-Type) unless a
// test overrides them; server/guard.test.ts covers the POST guard itself.
const PAGE_POST = { origin: 'http://127.0.0.1:5174', 'content-type': 'application/json' }
function call(socketPath: string, method: string, path: string, opts: { body?: string; headers?: Record<string, string> } = {}): Promise<Reply> {
  return new Promise((ok, fail) => {
    const headers = { host: '127.0.0.1:5174', ...(method === 'POST' ? PAGE_POST : {}), ...opts.headers }
    const req = request({ socketPath, method, path, headers }, res => {
      const chunks: Buffer[] = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => ok({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }))
    })
    req.on('error', fail)
    req.end(opts.body)
  })
}

beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'asf-gui-'))
  dist = join(tmp, 'dist')
  await mkdir(join(dist, 'assets'), { recursive: true })
  await writeFile(join(dist, 'index.html'), '<!doctype html><title>Factory Console</title>')
  await writeFile(join(dist, 'assets', 'app.js'), 'console.log(1)')
  await writeFile(join(tmp, 'secret.txt'), 'outside dist')
  tokenFile = join(tmp, 'read-key')
  await writeFile(tokenFile, `${TOKEN}\n`)
})

afterAll(async () => {
  await rm(tmp, { recursive: true, force: true })
})

beforeEach(() => { seen = [] })
/** The first call is the console's own read of access.fromGitHub (/v1/config, body {}); the rest is what was forwarded. */
const forwarded = () => {
  expect([seen[0].url, seen[0].body]).toEqual([`${UPSTREAM}/v1/config`, '{}'])
  return seen.slice(1)
}

async function withProxy(
  fn: (port: string, logs: string[]) => Promise<void>, token: string | null = TOKEN, fetchImpl: typeof fetch = echoFetch, readKeyCheck?: ReadKeyCheck,
) {
  const logs: string[] = []
  const proxy = createProxyServer({ distDir: dist, token, upstream: UPSTREAM, fetch: fetchImpl, log: l => logs.push(l), readKeyCheck })
  const port = await listen(proxy, join(tmp, `p${n++}.sock`))
  try { await fn(port, logs) } finally { await close(proxy) }
}

describe('allowlist', () => {
  const ALLOWED = ['/v1/access/checks', '/v1/access/decisions', '/v1/access/people', '/v1/agents', '/v1/config', '/v1/context/file', '/v1/context/files', '/v1/digest', '/v1/history', '/v1/learn/suggestions', '/v1/machines', '/v1/needs-you', '/v1/operations', '/v1/pipeline', '/v1/review/card', '/v1/skills', '/v1/slots', '/v1/status', '/v1/vm/toolchains']
  it('forwards exactly the nineteen read-only actions with POST and a bearer token', async () => {
    expect([...ALLOWED_ACTIONS].sort()).toEqual(ALLOWED)
    await withProxy(async port => {
      for (const path of ALLOWED_ACTIONS) {
        const r = await call(port, 'POST', path, { body: '{}', headers: { 'content-type': 'application/json' } })
        expect(r.status).toBe(200)
      }
    })
    // The first read asks /v1/config for access.fromGitHub (then cached), so /v1/config is asked twice.
    expect([...new Set(seen.map(s => s.url))].sort()).toEqual(ALLOWED.map(p => UPSTREAM + p))
    expect(seen).toHaveLength(ALLOWED.length + 1)
    for (const s of seen) {
      expect(s.method).toBe('POST')
      expect(s.headers.authorization).toBe(`Bearer ${TOKEN}`)
    }
  })

  it('the three access reads and the review card are the person reads, not console-key reads', () => {
    expect([...PERSON_READS].sort()).toEqual(['/v1/access/checks', '/v1/access/decisions', '/v1/access/people', '/v1/review/card'])
    expect([...PERSON_READS_OFF]).toEqual(['/v1/review/card'])
    for (const path of PERSON_READS) {
      expect(ALLOWED_ACTIONS.has(path)).toBe(true)
      expect(CONSOLE_KEY_READS.has(path)).toBe(false)
    }
  })

  it.each([
    ['POST', '/v1/accept'], ['POST', '/v1/answer'], ['POST', '/v1/merge'], ['POST', '/v1/kill'],
    // whoami and run control only through the console server's own /_console/ routes.
    ['POST', '/v1/whoami'], ['POST', '/v1/retry'], ['POST', '/v1/close'], ['GET', '/v1/history'],
    ['POST', '/v1/request'], ['POST', '/v1/pause'],
    // The two review actions only through /_console/review/submit, never from the browser.
    ['POST', '/v1/review/approve'], ['POST', '/v1/review/request-changes'], ['POST', '/v1/review/'], ['GET', '/v1/review/card'], ['POST', '/v1'], ['POST', '/v1/'],
    ['POST', '/v1/status/'], ['POST', '/v1/status/../accept'], ['POST', '/v1/%73tatus'], ['POST', '/V1/status'],
    ['POST', '/v2/status'], ['POST', '/status'], ['POST', '/'], ['POST', '/index.html'],
    ['GET', '/v1/status'], ['PUT', '/v1/status'], ['DELETE', '/v1/status'], ['PATCH', '/v1/digest'],
    ['GET', '/v1/accept'], ['GET', '/nope.js'], ['GET', '/../secret.txt'], ['GET', '/%2e%2e/secret.txt'],
    // Other /v1 routes stay rejected, including read-looking POSTs next to the three new ones.
    ['POST', '/v1/step-input'], ['POST', '/v1/learn'], ['POST', '/v1/learn/apply'], ['POST', '/v1/learn/suggestions/accept'],
    ['POST', '/v1/vm'], ['POST', '/v1/vm/apply'], ['POST', '/v1/vm/toolchains/install'], ['POST', '/v1/slots/1'],
    ['POST', '/v1/slots/'], ['POST', '/v1/raise'], ['POST', '/v1/items/GH-1/explain.json'],
    ['GET', '/v1/slots'], ['GET', '/v1/vm/toolchains'], ['GET', '/v1/learn/suggestions'], ['DELETE', '/v1/slots'], ['PUT', '/v1/vm/toolchains'],
    // Next to the access reads: nothing else under /v1/access, no GET, and never the review actions (only the console
    // server's own review route reaches those).
    ['POST', '/v1/access'], ['POST', '/v1/access/'], ['POST', '/v1/access/people/'], ['POST', '/v1/access/roles'], ['GET', '/v1/access/people'],
    ['GET', '/v1/access/checks'], ['POST', '/v1/review/approve'], ['POST', '/v1/review/request-changes'], ['POST', '/v1/approve'],
  ])('%s %s returns 404 and is not forwarded', async (method, path) => {
    await withProxy(async port => {
      const r = await call(port, method, path, { body: method === 'GET' ? undefined : '{}' })
      expect(r.status).toBe(404)
      expect(r.body).not.toContain('outside dist')
    })
    expect(seen).toEqual([])
  })

  it('forwards GET explain.json for one item key with GET, no body and the bearer token, and passes its 404 back', async () => {
    const notFound: typeof fetch = async (input, init) => {
      const headers = { ...(init?.headers as Record<string, string>) }
      seen.push({ method: init?.method ?? 'GET', url: String(input), headers, body: String(init?.body ?? '') })
      return new Response(JSON.stringify({ error: 'not found', echo: headers.authorization }), { status: 404, headers: { 'x-echo-auth': String(headers.authorization) } })
    }
    const spy = vi.spyOn(AbortSignal, 'timeout')
    try {
      await withProxy(async port => {
        const r = await call(port, 'GET', '/v1/items/GH-92/explain.json', { headers: { cookie: 'session=x', authorization: 'Bearer from-browser' } })
        expect(r.status).toBe(404)
        expect(r.headers['content-type']).toBe('application/json')
        expect(r.body).not.toContain(TOKEN)
        expect(JSON.parse(r.body).echo).toBe('Bearer [redacted]')
        expect(r.headers['x-echo-auth']).toBeUndefined()
      }, TOKEN, notFound)
      // The switch's config read, then the explain read.
      expect(spy.mock.calls).toEqual([[10_000], [10_000]])
    } finally {
      spy.mockRestore()
    }
    expect(forwarded()).toEqual([{
      method: 'GET', url: `${UPSTREAM}/v1/items/GH-92/explain.json`,
      headers: { accept: 'application/json', authorization: `Bearer ${TOKEN}` }, body: '',
    }])
    await withProxy(async port => {
      const r = await call(port, 'GET', '/v1/items/GH-92/explain.json')
      expect(r.status).toBe(200)
      expect(r.body).not.toContain(TOKEN)
    })
  })

  it('passes a {"key"} body on POST /v1/status through unchanged', async () => {
    await withProxy(async port => {
      expect((await call(port, 'POST', '/v1/status', { body: '{"key":"GH-92"}' })).status).toBe(200)
    })
    expect(forwarded().map(s => [s.method, s.url, s.body])).toEqual([['POST', `${UPSTREAM}/v1/status`, '{"key":"GH-92"}']])
  })

  it('the explain route matches only an item key path', () => {
    expect(EXPLAIN_PATH.test('/v1/items/GH-92/explain.json')).toBe(true)
    expect(EXPLAIN_PATH.test('/v1/items/ASF2-1/explain.json')).toBe(true)
    for (const p of ['/v1/items/gh-92/explain.json', '/v1/items/GH-92/explain.json/x', '/v1/items/GH-92/brief.json',
      '/v1/items/GH-92%2F..%2Fx/explain.json', '/v1/items//explain.json', '/v1/items/GH-92/explainXjson', 'x/v1/items/GH-92/explain.json']) {
      expect(EXPLAIN_PATH.test(p)).toBe(false)
    }
  })

  it.each([
    ['POST', '/v1/items/GH-92/explain.json'], ['PUT', '/v1/items/GH-92/explain.json'], ['DELETE', '/v1/items/GH-92/explain.json'],
    ['HEAD', '/v1/items/GH-92/explain.json'], ['GET', '/v1/items/gh-92/explain.json'], ['GET', '/v1/items/GH-92/brief.json'],
    ['GET', '/v1/items/GH-92/explain.json/x'], ['GET', '/v1/items/GH-92%2F..%2Fx/explain.json'], ['GET', '/v1/items/GH-92'],
    ['GET', '/v1/items/GH-92/'], ['GET', '/v1/items'], ['POST', '/v1/items/GH-92'], ['GET', '/v1/items/GH-92/explain.json%00'],
  ])('%s %s (outside the allowlist) returns 404 and is not forwarded', async (method, path) => {
    await withProxy(async port => {
      const r = await call(port, method, path, { body: method === 'GET' || method === 'HEAD' ? undefined : '{}' })
      expect(r.status).toBe(404)
    })
    expect(seen).toEqual([])
  })

  it('does not pass browser headers such as cookies upstream', async () => {
    await withProxy(async port => {
      await call(port, 'POST', '/v1/status', { body: '{}', headers: { cookie: 'session=x', authorization: 'Bearer from-browser' } })
    })
    expect(forwarded()).toHaveLength(1)
    for (const s of seen) expect(s.headers.cookie).toBeUndefined()
    expect(forwarded()[0].headers.authorization).toBe(`Bearer ${TOKEN}`)
  })

  it('refuses a non-loopback Host header (DNS rebinding)', async () => {
    await withProxy(async port => {
      const r = await call(port, 'POST', '/v1/status', { body: '{}', headers: { host: 'evil.example:5174' } })
      expect(r.status).toBe(403)
    })
    expect(seen).toEqual([])
  })
})

describe('upstream timeout', () => {
  it('the browser waits longer than the proxy for every read it polls, so a read the proxy still waits for is not dropped', () => {
    for (const a of ACTIONS) expect(TIMEOUT_MS[a], a).toBeGreaterThan(upstreamTimeoutMs(`/v1/${a}`))
  })

  it('allows /v1/digest and /v1/needs-you 30 s and keeps 10 s for the other actions', async () => {
    expect(DEFAULT_UPSTREAM_TIMEOUT_MS).toBe(10_000)
    expect(upstreamTimeoutMs('/v1/digest')).toBe(30_000)
    expect(upstreamTimeoutMs('/v1/needs-you')).toBe(30_000)
    for (const p of ['/v1/status', '/v1/config']) expect(upstreamTimeoutMs(p)).toBe(10_000)

    const spy = vi.spyOn(AbortSignal, 'timeout')
    try {
      await withProxy(async port => {
        // The switch's own config read is cached from here on.
        await call(port, 'POST', '/v1/status', { body: '{}' })
        for (const path of ['/v1/digest', '/v1/status', '/v1/needs-you', '/v1/config']) {
          spy.mockClear()
          expect((await call(port, 'POST', path, { body: '{}' })).status).toBe(200)
          expect(spy.mock.calls).toEqual([[path === '/v1/digest' || path === '/v1/needs-you' ? 30_000 : 10_000]])
        }
      })
    } finally {
      spy.mockRestore()
    }
  })

  it('aborts the factory read when the browser closes its request first, and logs it as 499, not 502', async () => {
    let upstreamSignal: AbortSignal | undefined
    let asked!: () => void
    const reached = new Promise<void>(ok => { asked = ok })
    const slow: typeof fetch = (input, init) => String(input).endsWith('/v1/config') ? echoFetch(input, init) : new Promise((_ok, fail) => {
      upstreamSignal = init?.signal ?? undefined
      upstreamSignal?.addEventListener('abort', () => fail(upstreamSignal?.reason))
      asked()
    })
    await withProxy(async (port, logs) => {
      const req = request({ socketPath: port, method: 'POST', path: '/v1/digest', headers: { host: '127.0.0.1:5174', ...PAGE_POST } })
      req.on('error', () => {})
      req.end('{}')
      await reached
      expect(upstreamSignal?.aborted).toBe(false)
      req.destroy()
      await vi.waitFor(() => expect(upstreamSignal?.aborted).toBe(true))
      // The timeout did not fire: the browser's close aborted the read.
      expect((upstreamSignal?.reason as Error | undefined)?.name).not.toBe('TimeoutError')
      await vi.waitFor(() => expect(logs).toEqual(['POST /v1/digest 499']))
    }, TOKEN, slow)
  })
})

describe('static app', () => {
  it('serves the built app', async () => {
    await withProxy(async port => {
      const root = await call(port, 'GET', '/')
      expect(root.status).toBe(200)
      expect(root.headers['content-type']).toContain('text/html')
      expect(root.body).toContain('Factory Console')
      const js = await call(port, 'GET', '/assets/app.js')
      expect(js.status).toBe(200)
      expect(js.headers['content-type']).toContain('javascript')
    })
  })

  it('tells the console which factory API port it talks to and the two App secrets\' states, and nothing else', async () => {
    await withProxy(async port => {
      const r = await call(port, 'GET', CONSOLE_INFO_PATH)
      expect(r.status).toBe(200)
      expect(JSON.parse(r.body)).toEqual({ apiPort: 7461, signIn: { web: 'off' }, review: { secret: 'missing' } })
      expect(r.body).not.toContain(TOKEN)
      expect((await call(port, 'POST', CONSOLE_INFO_PATH, { body: '{}' })).status).toBe(404)
    })
    expect(seen).toEqual([])
  })

  it.each([
    [{ signInSecret: 'planted-signin-secret-0123456789' }, { web: 'on' }, { secret: 'missing' }],
    [{ signInWeb: 'problem' as const, reviewSecret: 'problem' as const }, { web: 'problem' }, { secret: 'problem' }],
    [{ signInSecret: 'planted-signin-secret-0123456789', signInWeb: 'on' as const, reviewSecret: 'ok' as const }, { web: 'on' }, { secret: 'ok' }],
  ])('says the sign-in and review App secrets as codes only (%o)', async (over, signIn, review) => {
    const proxy = createProxyServer({ distDir: dist, token: TOKEN, upstream: UPSTREAM, fetch: echoFetch, ...over })
    const port = await listen(proxy, join(tmp, `p${n++}.sock`))
    try {
      const r = await call(port, 'GET', CONSOLE_INFO_PATH)
      expect(JSON.parse(r.body)).toEqual({ apiPort: 7461, signIn, review })
      expect(r.body).not.toContain('planted')
    } finally { await close(proxy) }
  })
})

describe('token stays private', () => {
  it('reads the key file once, trimmed; a missing file is no key', async () => {
    expect(await readToken(tokenFile)).toBe(TOKEN)
    expect(await readToken(join(tmp, 'missing'))).toBeNull()
  })

  it('never puts the token in a response body, header or log line, even if upstream echoes it', async () => {
    await withProxy(async (port, logs) => {
      const replies: Reply[] = []
      for (const path of ALLOWED_ACTIONS) replies.push(await call(port, 'POST', path, { body: '{}' }))
      replies.push(await call(port, 'GET', '/'))
      replies.push(await call(port, 'POST', '/v1/accept', { body: '{}' }))
      for (const r of replies) {
        expect(r.body).not.toContain(TOKEN)
        expect(JSON.stringify(r.headers)).not.toContain(TOKEN)
        expect(r.headers['x-echo-auth']).toBeUndefined()
        expect(r.headers['set-cookie']).toBeUndefined()
      }
      expect(JSON.parse(replies[0].body).echo).toBe('Bearer [redacted]')
      expect(logs.length).toBeGreaterThan(0)
      expect(logs.join('\n')).not.toContain(TOKEN)
    })
    // One more: the console's own /v1/config read of access.fromGitHub (cached).
    expect(seen).toHaveLength(ALLOWED_ACTIONS.size + 1)
  })

  it('answers 503 without contacting the factory when there is no token', async () => {
    await withProxy(async port => {
      const r = await call(port, 'POST', '/v1/status', { body: '{}' })
      expect(r.status).toBe(503)
    }, null)
    expect(seen).toEqual([])
  })

  it('answers 502 when the factory is unreachable', async () => {
    const down: typeof fetch = async () => { throw new TypeError('fetch failed') }
    await withProxy(async port => {
      const r = await call(port, 'POST', '/v1/status', { body: '{}' })
      expect(r.status).toBe(502)
      expect(r.body).not.toContain(TOKEN)
    }, TOKEN, down)
  })

  it('the server process binds 127.0.0.1 only and never prints the token', async () => {
    expect(HOST).toBe('127.0.0.1')
    const main = fileURLToPath(new URL('./main.ts', import.meta.url))
    const child = spawn(process.execPath, [main, '--port', '0', '--dist', dist], {
      // No console key: never the one this computer may hold at the default path.
      env: {
        ...process.env, ASF_API_TOKEN_FILE: tokenFile, ASF_API_CONSOLE_TOKEN_FILE: `${tokenFile}-console-missing`,
        ASF_CONSOLE_SIGNIN_SECRET_FILE: `${tokenFile}-signin-missing`, ASF_CONSOLE_REVIEW_SECRET_FILE: `${tokenFile}-review-missing`,
      },
    })
    let out = ''
    child.stdout.on('data', c => { out += c })
    child.stderr.on('data', c => { out += c })
    try {
      await new Promise<void>((ok, fail) => {
        const t = setTimeout(() => fail(new Error(`no listen line: ${out}`)), 8_000)
        child.stdout.on('data', () => { if (/serving http:\/\/127\.0\.0\.1:\d+/.test(out)) { clearTimeout(t); ok() } })
      })
    } finally {
      child.kill()
      await new Promise(ok => child.once('exit', ok))
    }
    expect(out).toMatch(/serving http:\/\/127\.0\.0\.1:\d+ \(read-only\)/)
    expect(out).not.toContain(TOKEN)
  }, 10_000)
})

describe('the read key is the console\'s own', () => {
  const REFUSED = { ok: false as const, status: 403, error: 'the console\'s read key acts as the owner; Fix: ...' }

  it('forwards no read, and no explain, while the check refuses the key; the browser gets the reason', async () => {
    let asked = 0
    await withProxy(async port => {
      for (const path of ALLOWED_ACTIONS) {
        const r = await call(port, 'POST', path, { body: '{}' })
        expect(r.status).toBe(403)
        expect(JSON.parse(r.body)).toEqual({ error: REFUSED.error })
      }
      expect((await call(port, 'GET', '/v1/items/GH-1/explain.json')).status).toBe(403)
    }, TOKEN, echoFetch, async () => { asked++; return REFUSED })
    expect(seen).toEqual([])
    expect(asked).toBe(ALLOWED_ACTIONS.size + 1)
  })

  it('an unchecked key (factory unreachable) answers that status and forwards nothing', async () => {
    await withProxy(async port => {
      expect((await call(port, 'POST', '/v1/status', { body: '{}' })).status).toBe(502)
    }, TOKEN, echoFetch, async () => ({ ok: false, status: 502, error: 'factory unreachable' }))
    expect(seen).toEqual([])
  })

  it('forwards as before once the check passes', async () => {
    await withProxy(async port => {
      expect((await call(port, 'POST', '/v1/status', { body: '{}' })).status).toBe(200)
      expect((await call(port, 'GET', '/v1/items/GH-1/explain.json')).status).toBe(200)
    }, TOKEN, echoFetch, async () => ({ ok: true }))
    expect(forwarded().map(s => s.headers.authorization)).toEqual([`Bearer ${TOKEN}`, `Bearer ${TOKEN}`])
  })

  it('static files and /_console.json need no check', async () => {
    await withProxy(async port => {
      expect((await call(port, 'GET', '/')).status).toBe(200)
      expect((await call(port, 'GET', CONSOLE_INFO_PATH)).status).toBe(200)
    }, TOKEN, echoFetch, async () => REFUSED)
  })
})

describe('a console key that acts as the owner (gated fetch, as main.ts wires it)', () => {
  const OWNER_KEY = ['fake', 'owner', 'key', '77b2'].join('-')
  it('local reads, visuals and sync never send it; the read key still reads', async () => {
    const whoFetch: typeof fetch = async (input, init) => {
      if (String(input).endsWith('/v1/whoami')) {
        const owner = new Headers(init?.headers).get('authorization') === `Bearer ${OWNER_KEY}`
        return new Response(JSON.stringify(owner ? { login: 'o', owner: true } : { login: null, owner: false }), { status: 200 })
      }
      return echoFetch(input, init)
    }
    const read = createReadKeyCheck({ token: TOKEN, upstream: UPSTREAM, fetch: whoFetch })
    const cons = createReadKeyCheck({ token: OWNER_KEY, upstream: UPSTREAM, fetch: whoFetch })
    const gated = gateKeys(whoFetch, [{ token: TOKEN, check: read }, { token: OWNER_KEY, check: cons }])
    const proxy = createProxyServer({ distDir: dist, token: TOKEN, readKeyCheck: read, consoleToken: OWNER_KEY, upstream: UPSTREAM, fetch: gated })
    const port = await listen(proxy, join(tmp, `p${n++}.sock`))
    try {
      for (const path of ['/v1/needs-you', '/v1/history', '/v1/status']) {
        expect((await call(port, 'POST', path, { body: '{}' })).status).toBe(403)
      }
      await call(port, 'GET', '/v1/items/GH-1/visuals')
      await call(port, 'POST', '/_console/sync', { body: '{}' })
      expect((await call(port, 'POST', '/v1/config', { body: '{}' })).status).toBe(200)
    } finally { await close(proxy) }
    expect(seen.some(s => JSON.stringify(s.headers).includes(OWNER_KEY))).toBe(false)
    expect(seen.map(s => s.url)).toContain(`${UPSTREAM}/v1/config`)
  })
})
