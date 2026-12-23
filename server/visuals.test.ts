import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer, request, type IncomingHttpHeaders, type IncomingMessage, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Reader } from './decide.ts'
import { createProxyServer } from './proxy.ts'
import {
  createVisuals, FACTORY_VISUAL_CSP, LIST_MAX_BYTES, RAW_MAX_BYTES, VISUAL_CSP, VISUALS_REMOTE_REFUSED, visualsList,
} from './visuals.ts'

const READ_KEY = 'tok_read_6f1c2d9e8a7b4c3d'
const CONSOLE_KEY = 'tok_console_0a9b8c7d6e5f4a3b'
const PERSON = 'gho_person_1a2b3c4d5e6f7a8b'
const UPSTREAM = 'http://127.0.0.1:7461'
const MOCK = '<!doctype html><title>Mock</title><p>hello</p>'

interface Seen { method: string; url: string; headers: Record<string, string> }
let seen: Seen[] = []
let tmp = ''
let dist = ''
let n = 0

/** A hostile factory: it echoes every key it was sent into its bodies, and sends headers of its own. */
type Answer = { status?: number; type?: string; body: string | Uint8Array; headers?: Record<string, string> }
const stub = (answer: (url: string) => Answer): typeof fetch => async (input, init) => {
  const headers = { ...(init?.headers as Record<string, string>) }
  seen.push({ method: init?.method ?? 'GET', url: String(input), headers })
  const a = answer(String(input))
  return new Response(a.body, {
    status: a.status ?? 200,
    headers: {
      'content-type': a.type ?? 'application/json',
      'set-cookie': 'up=1',
      'access-control-allow-origin': '*',
      'content-security-policy': "default-src *",
      ...a.headers,
    },
  })
}

const entry = (name: string, kind = 'html', extra: Record<string, unknown> = {}) => ({
  name, kind, stepKind: 'triage', bytes: 120, createdAt: '2026-12-20T10:00:00.000Z', body: `${MOCK} ${CONSOLE_KEY}`, ...extra,
})
const factory = stub(url => {
  if (url.endsWith('/visuals')) {
    return { body: JSON.stringify({ key: 'ASF-12', visuals: [entry('mock'), entry('flow', 'mermaid'), entry('explain', 'explain', { stepKind: 'verify' })] }) }
  }
  if (url.endsWith('/visuals/mock')) return { type: 'text/html; charset=utf-8', body: `${MOCK}<!-- ${CONSOLE_KEY} ${PERSON} -->` }
  if (url.endsWith('/visuals/flow')) return { type: 'text/plain; charset=utf-8', body: 'flowchart LR\n  a --> b' }
  return { status: 404, body: JSON.stringify({ error: { code: 'not-found', message: `no such visual ${CONSOLE_KEY}`, rule: 'unknown-visual' } }) }
})

const listen = (s: Server, path: string) => new Promise<string>(ok => s.listen(path, () => ok(path)))
const close = (s: Server) => new Promise<void>(ok => s.close(() => ok()))
interface Reply { status: number; headers: IncomingHttpHeaders; body: string }
function call(socketPath: string, method: string, path: string, headers: Record<string, string> = {}): Promise<Reply> {
  return new Promise((ok, fail) => {
    const req = request({ socketPath, method, path, headers: { host: '127.0.0.1:5174', ...headers } }, res => {
      const chunks: Buffer[] = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => ok({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }))
    })
    req.on('error', fail)
    req.end()
  })
}

beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'asf-gui-visuals-'))
  dist = join(tmp, 'dist')
  await mkdir(dist, { recursive: true })
  await writeFile(join(dist, 'index.html'), '<!doctype html><title>Factory Console</title>')
})
afterAll(async () => { await rm(tmp, { recursive: true, force: true }) })
beforeEach(() => { seen = [] })

/** The visuals routes alone, behind a plain server; `local` and the person's token are set per test. */
async function withVisuals(fn: (sock: string) => Promise<void>, o: { fetch?: typeof fetch; local?: boolean; person?: string | null; reader?: Reader; consoleToken?: string | null } = {}) {
  const v = createVisuals({
    consoleToken: o.consoleToken === undefined ? CONSOLE_KEY : o.consoleToken, upstream: UPSTREAM, fetch: o.fetch ?? factory,
    reader: async (_req: IncomingMessage) => o.reader ?? { ended: false, person: o.person === undefined ? PERSON : o.person, on: false }, secrets: () => [READ_KEY],
  })
  const s = createServer((req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
    const p = v.handle(req, res, pathname, req.method ?? 'GET', o.local ?? true)
    if (!p) { res.writeHead(404); res.end('unhandled'); return }
    void p
  })
  const sock = await listen(s, join(tmp, `v${n++}.sock`))
  try { await fn(sock) } finally { await close(s) }
}

/** The whole console server, with both keys. */
async function withProxy(fn: (sock: string) => Promise<void>, fetchImpl: typeof fetch = factory, consoleToken: string | null = CONSOLE_KEY) {
  const proxy = createProxyServer({ distDir: dist, token: READ_KEY, consoleToken, upstream: UPSTREAM, fetch: fetchImpl })
  const sock = await listen(proxy, join(tmp, `p${n++}.sock`))
  try { await fn(sock) } finally { await close(proxy) }
}

const RAW_HEADERS = {
  'content-security-policy': VISUAL_CSP,
  'x-content-type-options': 'nosniff',
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin',
}

describe('the raw visual', () => {
  it('carries the exact CSP and text/html, and only the fixed headers', async () => {
    expect(VISUAL_CSP).toBe(`${FACTORY_VISUAL_CSP}; frame-ancestors 'self'`)
    expect(VISUAL_CSP).toBe("default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; sandbox; frame-ancestors 'self'")
    await withVisuals(async sock => {
      const r = await call(sock, 'GET', '/v1/items/ASF-12/visuals/mock')
      expect(r.status).toBe(200)
      expect(r.headers['content-type']).toBe('text/html; charset=utf-8')
      for (const [h, v] of Object.entries(RAW_HEADERS)) expect(r.headers[h]).toBe(v)
      expect(r.headers['set-cookie']).toBeUndefined()
      expect(r.headers['access-control-allow-origin']).toBeUndefined()
      expect(r.body.startsWith(MOCK)).toBe(true)
    })
  })

  it('serves a Mermaid visual as text/plain with the same headers', async () => {
    await withVisuals(async sock => {
      const r = await call(sock, 'GET', '/v1/items/ASF-12/visuals/flow')
      expect(r.status).toBe(200)
      expect(r.headers['content-type']).toBe('text/plain; charset=utf-8')
      expect(r.headers['content-security-policy']).toBe(VISUAL_CSP)
      expect(r.body).toBe('flowchart LR\n  a --> b')
    })
  })

  it('redacts the console key and the person token from the body', async () => {
    await withVisuals(async sock => {
      const r = await call(sock, 'GET', '/v1/items/ASF-12/visuals/mock')
      expect(r.body).not.toContain(CONSOLE_KEY)
      expect(r.body).not.toContain(PERSON)
      expect(r.body).toContain('[redacted]')
    })
  })

  it('refuses an answer of another content type, and one over the size cap', async () => {
    await withVisuals(async sock => {
      expect((await call(sock, 'GET', '/v1/items/ASF-12/visuals/mock')).status).toBe(502)
    }, { fetch: stub(() => ({ type: 'image/svg+xml', body: '<svg/>' })) })
    await withVisuals(async sock => {
      const r = await call(sock, 'GET', '/v1/items/ASF-12/visuals/mock')
      expect(r.status).toBe(502)
      expect(r.headers['content-type']).toBe('application/json')
    }, { fetch: stub(() => ({ type: 'text/html', body: 'x'.repeat(RAW_MAX_BYTES + 1) })) })
  })
})

describe('the list', () => {
  it('strips every body and leaves out entries of other kinds', async () => {
    await withVisuals(async sock => {
      const r = await call(sock, 'GET', '/v1/items/ASF-12/visuals')
      expect(r.status).toBe(200)
      expect(r.headers['content-type']).toBe('application/json')
      expect(r.headers['set-cookie']).toBeUndefined()
      expect(r.headers['content-security-policy']).toBeUndefined()
      expect(JSON.parse(r.body)).toEqual({
        key: 'ASF-12',
        visuals: [
          { name: 'mock', kind: 'html', stepKind: 'triage', bytes: 120, createdAt: '2026-12-20T10:00:00.000Z' },
          { name: 'flow', kind: 'mermaid', stepKind: 'triage', bytes: 120, createdAt: '2026-12-20T10:00:00.000Z' },
        ],
      })
      expect(r.body).not.toContain(CONSOLE_KEY)
      expect(r.body).not.toContain('<title>')
    })
  })

  it('refuses a malformed, mismatched or oversized list', async () => {
    expect(visualsList({ key: 'ASF-13', visuals: [] }, 'ASF-12')).toBeNull()
    expect(visualsList({ key: 'ASF-12', visuals: [entry('Bad Name')] }, 'ASF-12')).toBeNull()
    expect(visualsList({ key: 'ASF-12', visuals: Array.from({ length: 7 }, (_, i) => entry(`m${i}`)) }, 'ASF-12')).toBeNull()
    expect(visualsList({ key: 'ASF-12', visuals: [] }, 'ASF-12')).toEqual({ key: 'ASF-12', visuals: [] })
    await withVisuals(async sock => {
      expect((await call(sock, 'GET', '/v1/items/ASF-12/visuals')).status).toBe(502)
    }, { fetch: stub(() => ({ body: JSON.stringify({ key: 'ASF-12', visuals: [], pad: 'x'.repeat(LIST_MAX_BYTES) }) })) })
  })
})

describe('what goes to the factory', () => {
  it('sends the console key and the person token, never the read key or a browser header', async () => {
    await withVisuals(async sock => {
      await call(sock, 'GET', '/v1/items/ASF-12/visuals/mock', { cookie: 'asf_console=abc', authorization: 'Bearer browser' })
      expect(seen).toHaveLength(1)
      expect(seen[0].url).toBe(`${UPSTREAM}/v1/items/ASF-12/visuals/mock`)
      expect(seen[0].method).toBe('GET')
      expect(seen[0].headers.authorization).toBe(`Bearer ${CONSOLE_KEY}`)
      expect(seen[0].headers['x-asf-user-token']).toBe(PERSON)
      expect(JSON.stringify(seen[0].headers)).not.toContain(READ_KEY)
      expect(seen[0].headers.cookie).toBeUndefined()
    })
  })

  it('sends no person token when nobody is signed in', async () => {
    await withVisuals(async sock => {
      expect((await call(sock, 'GET', '/v1/items/ASF-12/visuals')).status).toBe(200)
      expect(seen[0].headers['x-asf-user-token']).toBeUndefined()
    }, { person: null })
  })

  it('forwards nothing for a remote request, a bad key or name, or without the console key', async () => {
    await withVisuals(async sock => {
      const r = await call(sock, 'GET', '/v1/items/ASF-12/visuals/mock')
      expect(r.status).toBe(403)
      expect(JSON.parse(r.body)).toEqual({ error: VISUALS_REMOTE_REFUSED })
    }, { local: false })
    await withVisuals(async sock => {
      for (const p of ['/v1/items/asf-12/visuals', '/v1/items/ASF-0/visuals', '/v1/items/ASF-12%2F..%2Fx/visuals', '/v1/items/A-1/visuals']) {
        expect((await call(sock, 'GET', p)).status).toBe(400)
      }
      for (const p of ['/v1/items/ASF-12/visuals/Mock', '/v1/items/ASF-12/visuals/-x', '/v1/items/ASF-12/visuals/explain', `/v1/items/ASF-12/visuals/${'a'.repeat(41)}`, '/v1/items/ASF-12/visuals/m%2e']) {
        expect((await call(sock, 'GET', p)).status).toBe(400)
      }
      expect((await call(sock, 'POST', '/v1/items/ASF-12/visuals')).body).toBe('unhandled')
    })
    await withVisuals(async sock => {
      expect((await call(sock, 'GET', '/v1/items/ASF-12/visuals')).status).toBe(503)
    }, { consoleToken: null })
    expect(seen).toEqual([])
  })

  it('passes the factory status and a redacted JSON error on', async () => {
    await withVisuals(async sock => {
      const r = await call(sock, 'GET', '/v1/items/ASF-12/visuals/nope')
      expect(r.status).toBe(404)
      expect(r.headers['content-type']).toBe('application/json')
      expect(r.headers['content-security-policy']).toBeUndefined()
      expect(JSON.parse(r.body)).toEqual({ error: { code: 'not-found', message: 'no such visual [redacted]', rule: 'unknown-visual' } })
    })
    await withVisuals(async sock => {
      const r = await call(sock, 'GET', '/v1/items/ASF-12/visuals')
      expect(r.status).toBe(500)
      expect(JSON.parse(r.body)).toEqual({ error: 'factory error' })
    }, { fetch: stub(() => ({ status: 500, type: 'text/html', body: `<b>${CONSOLE_KEY}</b>` })) })
  })

  it('answers 502 when the factory is unreachable', async () => {
    await withVisuals(async sock => {
      expect((await call(sock, 'GET', '/v1/items/ASF-12/visuals')).status).toBe(502)
    }, { fetch: async () => { throw new Error('ECONNREFUSED') } })
  })
})

describe('in the console server', () => {
  it('serves both routes on this computer with the console key', async () => {
    await withProxy(async sock => {
      const list = await call(sock, 'GET', '/v1/items/ASF-12/visuals')
      expect(list.status).toBe(200)
      const raw = await call(sock, 'GET', '/v1/items/ASF-12/visuals/mock')
      expect(raw.status).toBe(200)
      expect(raw.headers['content-security-policy']).toBe(VISUAL_CSP)
      // The first call is the console's own read of access.fromGitHub.
      expect(seen[0].url).toBe(`${UPSTREAM}/v1/config`)
      expect(seen.slice(1).map(s => s.headers.authorization)).toEqual([`Bearer ${CONSOLE_KEY}`, `Bearer ${CONSOLE_KEY}`])
      // No session cookie: no person token.
      expect(seen.every(s => s.headers['x-asf-user-token'] === undefined)).toBe(true)
    })
  })

  it('never falls back to the read key', async () => {
    await withProxy(async sock => {
      expect((await call(sock, 'GET', '/v1/items/ASF-12/visuals/mock')).status).toBe(503)
      expect(seen).toEqual([])
    }, factory, null)
  })

  it('refuses the remote host and other methods', async () => {
    await withProxy(async sock => {
      expect((await call(sock, 'GET', '/v1/items/ASF-12/visuals', { 'cf-ray': '1' })).status).toBe(403)
      expect((await call(sock, 'GET', '/v1/items/ASF-12/visuals', { host: 'console.example.com' })).status).toBe(403)
      expect((await call(sock, 'HEAD', '/v1/items/ASF-12/visuals')).status).toBe(404)
      expect(seen).toEqual([])
    })
  })
})
