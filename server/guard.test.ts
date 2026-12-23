import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { request, type IncomingMessage, type Server } from 'node:http'
import { createServer as createNetServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { allowedOrigins, contentTypeOk, jsonBodyOk, localOrigins, postHostOk, sessionCookie, sessionCookieFor } from './guard.ts'
import { ALLOWED_ACTIONS, createProxyServer } from './proxy.ts'
import type { RemoteAccess, RemoteConfig } from './remote.ts'

const TOKEN = 'tok_test_guard_5a4b3c2d1e'
const HOSTNAME = 'console.example.test'
const JWT = 'valid.jwt.stub'

// Remote access stub: the remote hostname, and one token that verifies to an approved email.
const CONFIG: RemoteConfig = { hostname: HOSTNAME, access: { teamDomain: 'team.cloudflareaccess.com', aud: 'aud' }, approvedEmails: ['owner@example.test'] }
const REMOTE: RemoteAccess = {
  config: CONFIG,
  isRemoteHost: name => name.toLowerCase() === HOSTNAME,
  verify: async t => (t === JWT ? 'owner@example.test' : null),
}

interface Seen { url: string; body: string }
let seen: Seen[] = []
let tmp = ''
let dist = ''
let n = 0

const stubFetch: typeof fetch = async (input, init) => {
  seen.push({ url: String(input), body: String(init?.body ?? '') })
  // The stub sends CORS headers, so the tests also show the proxy never passes them on.
  return new Response('{"ok":true}', {
    status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-credentials': 'true' },
  })
}

interface Reply { status: number; headers: IncomingMessage['headers']; body: string }
function call(target: string | number, method: string, path: string, opts: { body?: string; headers?: Record<string, string> } = {}): Promise<Reply> {
  return new Promise((ok, fail) => {
    const to = typeof target === 'number' ? { host: '127.0.0.1', port: target } : { socketPath: target }
    const req = request({ ...to, method, path, headers: { host: '127.0.0.1:5174', ...opts.headers } }, res => {
      const chunks: Buffer[] = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => ok({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }))
    })
    req.on('error', fail)
    req.end(opts.body)
  })
}

const listen = (s: Server, path: string) => new Promise<string>(ok => s.listen(path, () => ok(path)))
const close = (s: Server) => new Promise<void>(ok => s.close(() => ok()))

async function withProxy(fn: (sock: string) => Promise<void>, remote: RemoteAccess | null = null) {
  const proxy = createProxyServer({ distDir: dist, token: TOKEN, upstream: 'http://127.0.0.1:7461', fetch: stubFetch, remote })
  const sock = await listen(proxy, join(tmp, `g${n++}.sock`))
  try { await fn(sock) } finally { await close(proxy) }
}

const JSON_TYPE = { 'content-type': 'application/json' }

beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'asf-gui-guard-'))
  dist = join(tmp, 'dist')
  await mkdir(dist, { recursive: true })
  await writeFile(join(dist, 'index.html'), '<!doctype html><title>Factory Console</title>')
})

afterAll(async () => {
  await rm(tmp, { recursive: true, force: true })
})

beforeEach(() => { seen = [] })
/** What reached the factory without the console's own read of access.fromGitHub (/v1/config, body {}). */
const forwarded = () => seen.filter(s => !(s.url.endsWith('/v1/config') && s.body === '{}'))

describe('POST origin check', () => {
  it.each([
    'https://evil.example', 'http://evil.example:5174', 'http://127.0.0.1:5175', 'http://127.0.0.1', 'https://127.0.0.1:5174',
    'null', `http://${HOSTNAME}`, `https://${HOSTNAME}.evil.example`,
  ])('refuses Origin %s with 403 and does not run the handler', async origin => {
    await withProxy(async sock => {
      const r = await call(sock, 'POST', '/v1/status', { body: '{}', headers: { ...JSON_TYPE, origin } })
      expect(r.status).toBe(403)
    })
    expect(seen).toEqual([])
  })

  it('refuses a foreign Origin even when the Referer is the console', async () => {
    await withProxy(async sock => {
      const r = await call(sock, 'POST', '/v1/status', { body: '{}', headers: { ...JSON_TYPE, origin: 'https://evil.example', referer: 'http://127.0.0.1:5174/' } })
      expect(r.status).toBe(403)
    })
    expect(seen).toEqual([])
  })

  it.each([
    'https://evil.example/page', 'http://localhost:5175/', 'http://127.0.0.1.evil.example:5174/', 'not a url', 'file:///etc/hosts',
  ])('without an Origin, refuses Referer %s with 403', async referer => {
    await withProxy(async sock => {
      const r = await call(sock, 'POST', '/v1/status', { body: '{}', headers: { ...JSON_TYPE, referer } })
      expect(r.status).toBe(403)
    })
    expect(seen).toEqual([])
  })

  it('without an Origin, accepts a Referer on the console', async () => {
    await withProxy(async sock => {
      const r = await call(sock, 'POST', '/v1/status', { body: '{}', headers: { ...JSON_TYPE, referer: 'http://localhost:5174/#home' } })
      expect(r.status).toBe(200)
    })
    expect(forwarded()).toHaveLength(1)
  })

  it('refuses a POST with neither Origin nor Referer with 403 (local scripts call the factory API directly)', async () => {
    await withProxy(async sock => {
      expect((await call(sock, 'POST', '/v1/status', { body: '{}', headers: JSON_TYPE })).status).toBe(403)
      expect((await call(sock, 'POST', '/v1/status', { body: '{}', headers: { ...JSON_TYPE, host: 'localhost:5174' } })).status).toBe(403)
    })
    expect(seen).toEqual([])
  })

  it('allows the remote hostname over https only when remote access is on', () => {
    expect([...allowedOrigins(null)]).toEqual(['http://127.0.0.1:5174', 'http://localhost:5174'])
    expect(allowedOrigins(REMOTE).has(`https://${HOSTNAME}`)).toBe(true)
    expect(allowedOrigins(REMOTE).has(`http://${HOSTNAME}`)).toBe(false)
  })
})

describe('POST host check', () => {
  it.each([
    '127.0.0.1:5175', 'localhost:5199', '127.0.0.1', 'localhost', '[::1]:5174', 'evil.example:5174', HOSTNAME,
  ])('refuses Host %s with 403 (remote access off)', async host => {
    await withProxy(async sock => {
      const r = await call(sock, 'POST', '/v1/status', { body: '{}', headers: { ...JSON_TYPE, host, origin: 'http://127.0.0.1:5174' } })
      expect(r.status).toBe(403)
    })
    expect(seen).toEqual([])
  })

  it('accepts only 127.0.0.1:5174, localhost:5174 and the remote hostname', () => {
    expect(postHostOk('127.0.0.1:5174', null)).toBe(true)
    expect(postHostOk('localhost:5174', null)).toBe(true)
    expect(postHostOk('LOCALHOST:5174', null)).toBe(true)
    expect(postHostOk(HOSTNAME, null)).toBe(false)
    expect(postHostOk(HOSTNAME, REMOTE)).toBe(true)
    expect(postHostOk(`${HOSTNAME}:443`, REMOTE)).toBe(true)
    expect(postHostOk(`${HOSTNAME}:8080`, REMOTE)).toBe(false)
    expect(postHostOk('127.0.0.1:5175', REMOTE)).toBe(false)
    expect(postHostOk(undefined, REMOTE)).toBe(false)
  })

  it('serves a same-origin POST on the remote hostname with a valid Access token', async () => {
    await withProxy(async sock => {
      const r = await call(sock, 'POST', '/v1/status', {
        body: '{}', headers: { ...JSON_TYPE, host: HOSTNAME, origin: `https://${HOSTNAME}`, 'cf-access-jwt-assertion': JWT },
      })
      expect(r.status).toBe(200)
      const foreign = await call(sock, 'POST', '/v1/status', {
        body: '{}', headers: { ...JSON_TYPE, host: HOSTNAME, origin: 'https://evil.example', 'cf-access-jwt-assertion': JWT },
      })
      expect(foreign.status).toBe(403)
    }, REMOTE)
    expect(forwarded()).toHaveLength(1)
  })
})

describe('POST content type', () => {
  it.each([
    ['application/x-www-form-urlencoded', 'a=1'],
    ['multipart/form-data; boundary=x', '--x\r\nContent-Disposition: form-data; name="a"\r\n\r\n1\r\n--x--\r\n'],
    ['text/plain', '{}'],
    ['text/plain; charset=utf-8', '{"key":"GH-1"}'],
    ['application/json-patch+json', '{}'],
    ['application/json; charset=latin1', '{}'],
  ])('refuses %s with 415 and does not run the handler', async (type, body) => {
    await withProxy(async sock => {
      const r = await call(sock, 'POST', '/v1/status', { body, headers: { 'content-type': type, origin: 'http://127.0.0.1:5174' } })
      expect(r.status).toBe(415)
    })
    expect(seen).toEqual([])
  })

  it('refuses a POST without a Content-Type with 415, even with a JSON body', async () => {
    await withProxy(async sock => {
      expect((await call(sock, 'POST', '/v1/status', { body: '{}', headers: { origin: 'http://127.0.0.1:5174' } })).status).toBe(415)
      expect((await call(sock, 'POST', '/v1/status', { headers: { origin: 'http://127.0.0.1:5174' } })).status).toBe(415)
    })
    expect(seen).toEqual([])
    expect(contentTypeOk(undefined)).toBe(false)
    expect(contentTypeOk('')).toBe(false)
  })

  it.each(['{', '{"key":', "{'key':'GH-1'}", 'key=GH-1', '{}garbage'])('refuses malformed JSON %s before the handler', async body => {
    await withProxy(async sock => {
      const r = await call(sock, 'POST', '/v1/status', { body, headers: { ...JSON_TYPE, origin: 'http://127.0.0.1:5174' } })
      expect(r.status).toBe(400)
    })
    expect(seen).toEqual([])
  })

  it('accepts application/json with or without charset=utf-8', () => {
    expect(contentTypeOk('application/json')).toBe(true)
    expect(contentTypeOk('Application/JSON; charset=UTF-8')).toBe(true)
    expect(contentTypeOk('application/x-www-form-urlencoded')).toBe(false)
    expect(contentTypeOk('multipart/form-data')).toBe(false)
    expect(contentTypeOk('text/plain')).toBe(false)
    expect(jsonBodyOk(Buffer.from('{"key":"GH-1"}'))).toBe(true)
    expect(jsonBodyOk(Buffer.from([0x7b, 0xff, 0x7d]))).toBe(false)
  })
})

describe('same-origin JSON POST', () => {
  it.each(['http://127.0.0.1:5174', 'http://localhost:5174'])('from %s reaches every allowed handler with its body', async origin => {
    const host = origin.slice('http://'.length)
    await withProxy(async sock => {
      for (const path of ALLOWED_ACTIONS) {
        const r = await call(sock, 'POST', path, { body: '{"key":"GH-129"}', headers: { 'content-type': 'application/json; charset=utf-8', origin, host } })
        expect(r.status).toBe(200)
      }
    })
    expect(seen.length - forwarded().length).toBe(1)
    expect(forwarded().map(s => s.body)).toEqual([...ALLOWED_ACTIONS].map(() => '{"key":"GH-129"}'))
  })

  it('the guard runs on every POST route, not only the allowlist', async () => {
    await withProxy(async sock => {
      expect((await call(sock, 'POST', '/v1/accept', { body: '{}', headers: { ...JSON_TYPE, origin: 'https://evil.example' } })).status).toBe(403)
      expect((await call(sock, 'POST', '/v1/accept', { body: 'a=1', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'http://127.0.0.1:5174' } })).status).toBe(415)
      expect((await call(sock, 'POST', '/v1/accept', { body: '{}', headers: JSON_TYPE })).status).toBe(403)
      expect((await call(sock, 'POST', '/v1/accept', { body: '{}', headers: { ...JSON_TYPE, origin: 'http://127.0.0.1:5174' } })).status).toBe(404)
    })
    expect(seen).toEqual([])
  })

  it('leaves GET requests as before', async () => {
    await withProxy(async sock => {
      expect((await call(sock, 'GET', '/', { headers: { origin: 'https://evil.example' } })).status).toBe(200)
    })
  })
})

describe('console on a port other than 5174', () => {
  it('builds the allowed hosts and origins from the bound port and keeps 5174 for the Vite dev server', () => {
    expect(localOrigins(5180)).toEqual(['http://127.0.0.1:5180', 'http://localhost:5180', 'http://127.0.0.1:5174', 'http://localhost:5174'])
    expect(localOrigins(null)).toEqual(['http://127.0.0.1:5174', 'http://localhost:5174'])
    expect(postHostOk('127.0.0.1:5180', null, 5180)).toBe(true)
    expect(postHostOk('localhost:5180', null, 5180)).toBe(true)
    expect(postHostOk('127.0.0.1:5174', null, 5180)).toBe(true)
    expect(postHostOk('127.0.0.1:5181', null, 5180)).toBe(false)
    expect(postHostOk('127.0.0.1:5180', null)).toBe(false)
    expect(allowedOrigins(REMOTE, 5180).has('http://localhost:5180')).toBe(true)
    expect(allowedOrigins(REMOTE, 5180).has('http://localhost:5181')).toBe(false)
  })

  // Repeated so every run shows it passes ten times in a row without hanging (it used to time out).
  it('serves same-origin POSTs on the TCP port it is bound to and refuses other ports', { repeats: 9 }, async () => {
    const proxy = createProxyServer({ distDir: dist, token: TOKEN, upstream: 'http://127.0.0.1:7461', fetch: stubFetch })
    await new Promise<void>(ok => proxy.listen(0, '127.0.0.1', () => ok()))
    const port = (proxy.address() as AddressInfo).port
    expect(port).not.toBe(5174)
    // The proxy stays bound to its TCP port, so the guard reads that port from server.address(), but
    // the requests reach it over a Unix socket handed to it as connections: a loopback TCP connect
    // never completes in some sandboxes, which made this test hang until its timeout.
    const bridge = createNetServer(socket => { proxy.emit('connection', socket) })
    const sock = join(tmp, `g${n++}.sock`)
    await new Promise<void>(ok => bridge.listen(sock, () => ok()))
    try {
      for (const h of [`127.0.0.1:${port}`, `localhost:${port}`]) {
        const r = await call(sock, 'POST', '/v1/status', { body: '{}', headers: { ...JSON_TYPE, host: h, origin: `http://${h}` } })
        expect(r.status).toBe(200)
      }
      // The Vite dev server's page (5174) still POSTs through this proxy.
      expect((await call(sock, 'POST', '/v1/status', { body: '{}', headers: { ...JSON_TYPE, origin: 'http://127.0.0.1:5174' } })).status).toBe(200)
      const other = port === 65535 ? port - 1 : port + 1
      expect((await call(sock, 'POST', '/v1/status', { body: '{}', headers: { ...JSON_TYPE, host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${other}` } })).status).toBe(403)
      expect((await call(sock, 'POST', '/v1/status', { body: '{}', headers: { ...JSON_TYPE, host: `127.0.0.1:${other}`, origin: `http://127.0.0.1:${port}` } })).status).toBe(403)
    } finally {
      await close(proxy)
      await new Promise<void>(ok => bridge.close(() => ok()))
    }
    expect(forwarded()).toHaveLength(3)
  })

  it('uses the port option when the server is not on TCP', async () => {
    const proxy = createProxyServer({ distDir: dist, token: TOKEN, upstream: 'http://127.0.0.1:7461', fetch: stubFetch, port: 5190 })
    const sock = await listen(proxy, join(tmp, `g${n++}.sock`))
    try {
      expect((await call(sock, 'POST', '/v1/status', { body: '{}', headers: { ...JSON_TYPE, host: 'localhost:5190', origin: 'http://localhost:5190' } })).status).toBe(200)
      expect((await call(sock, 'POST', '/v1/status', { body: '{}', headers: { ...JSON_TYPE, host: 'localhost:5191', origin: 'http://localhost:5191' } })).status).toBe(403)
    } finally {
      await close(proxy)
    }
  })
})

describe('no CORS headers', () => {
  const corsHeaders = (r: Reply) => Object.keys(r.headers).filter(h => h.toLowerCase().startsWith('access-control-'))
  const preflight = (origin: string) => ({ origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' })

  it.each(['https://evil.example', 'http://127.0.0.1:5174'])('an OPTIONS preflight from %s gets no Access-Control-* header', async origin => {
    await withProxy(async sock => {
      for (const path of ['/v1/status', '/v1/accept', '/']) {
        const r = await call(sock, 'OPTIONS', path, { headers: preflight(origin) })
        expect(corsHeaders(r)).toEqual([])
      }
    }, REMOTE)
    expect(seen).toEqual([])
  })

  it('a POST gets no Access-Control-* header, whether served or refused', async () => {
    await withProxy(async sock => {
      const replies = [
        await call(sock, 'POST', '/v1/status', { body: '{}', headers: { ...JSON_TYPE, origin: 'http://127.0.0.1:5174' } }),
        await call(sock, 'POST', '/v1/status', { body: '{}', headers: { ...JSON_TYPE, origin: 'https://evil.example' } }),
        await call(sock, 'POST', '/v1/status', { body: 'a=1', headers: { 'content-type': 'text/plain', origin: 'http://127.0.0.1:5174' } }),
        await call(sock, 'POST', '/v1/accept', { body: '{}', headers: { ...JSON_TYPE, origin: 'http://127.0.0.1:5174' } }),
      ]
      expect(replies.map(r => r.status)).toEqual([200, 403, 415, 404])
      for (const r of replies) expect(corsHeaders(r)).toEqual([])
    }, REMOTE)
  })
})

describe('session cookies', () => {
  const fakeReq = (host: string) => ({ headers: { host } }) as unknown as IncomingMessage
  const attrs = (c: string) => c.split(';').map(p => p.trim())

  it('are HttpOnly, SameSite=Strict, Path=/ and have no Domain', () => {
    for (const secure of [true, false]) {
      const c = attrs(sessionCookie('asf_session', 'abc123', { secure }))
      expect(c[0]).toBe('asf_session=abc123')
      expect(c).toContain('HttpOnly')
      expect(c).toContain('SameSite=Strict')
      expect(c).toContain('Path=/')
      expect(c.some(a => /^domain=/i.test(a))).toBe(false)
      expect(c.includes('Secure')).toBe(secure)
    }
  })

  it('get Secure on the remote host only', () => {
    expect(attrs(sessionCookieFor(fakeReq(HOSTNAME), REMOTE, 's', 'v'))).toContain('Secure')
    expect(attrs(sessionCookieFor(fakeReq(`${HOSTNAME}:443`), REMOTE, 's', 'v'))).toContain('Secure')
    expect(attrs(sessionCookieFor(fakeReq('127.0.0.1:5174'), REMOTE, 's', 'v'))).not.toContain('Secure')
    expect(attrs(sessionCookieFor(fakeReq('localhost:5174'), null, 's', 'v'))).not.toContain('Secure')
  })

  it('refuse a name or value that could inject attributes', () => {
    expect(() => sessionCookie('s', 'v; Domain=evil.example', { secure: false })).toThrow()
    expect(() => sessionCookie('s=x', 'v', { secure: false })).toThrow()
  })

  it('the proxy sets no cookie of its own and passes none from upstream', async () => {
    await withProxy(async sock => {
      const r = await call(sock, 'POST', '/v1/status', { body: '{}', headers: { ...JSON_TYPE, origin: 'http://127.0.0.1:5174' } })
      expect(r.headers['set-cookie']).toBeUndefined()
    })
  })
})
