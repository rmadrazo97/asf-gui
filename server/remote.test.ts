import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { request, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createProxyServer } from './proxy.ts'
import { certsUrl, createRemoteAccess, loadRemoteConfig, parseRemoteConfig, RemoteConfigError, type RemoteConfig } from './remote.ts'

// Tokens are signed with keys made here and the Access certs endpoint is a stub fetch:
// nothing reaches the network and no Cloudflare credentials are needed.
const HOSTNAME = 'console.example.test'
const TEAM = 'team.example.test'
const AUD = 'aud-tag-0123456789abcdef'
const ALICE = 'alice@example.test'
const BOB = 'bob@example.test'
const CONFIG: RemoteConfig = { hostname: HOSTNAME, access: { teamDomain: TEAM, aud: AUD }, approvedEmails: [ALICE, BOB] }
const NOW = Date.parse('2026-12-11T12:00:00Z')
const SEC = NOW / 1000

const good = generateKeyPairSync('rsa', { modulusLength: 2048 })
const other = generateKeyPairSync('rsa', { modulusLength: 2048 })
const KID = 'kid-1'

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
function jwt(claims: Record<string, unknown>, { key = good.privateKey, kid = KID, alg = 'RS256' }: { key?: KeyObject; kid?: string; alg?: string } = {}): string {
  const head = `${b64({ alg, kid, typ: 'JWT' })}.${b64(claims)}`
  return `${head}.${sign('RSA-SHA256', Buffer.from(head), key).toString('base64url')}`
}
const claims = (over: Record<string, unknown> = {}) => ({
  aud: [AUD], email: ALICE, exp: SEC + 600, iat: SEC - 60, nbf: SEC - 60, iss: `https://${TEAM}`, sub: 'u1', type: 'app', ...over,
})

let certCalls: string[] = []
const certsFetch: typeof fetch = async input => {
  certCalls.push(String(input))
  return new Response(JSON.stringify({ keys: [{ ...good.publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' }] }), { status: 200 })
}
const access = () => createRemoteAccess(CONFIG, { fetch: certsFetch, now: () => NOW })

let tmp = ''
let dist = ''
let n = 0
beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'asf-gui-remote-'))
  dist = join(tmp, 'dist')
  await mkdir(dist, { recursive: true })
  await writeFile(join(dist, 'index.html'), '<!doctype html><title>Factory Console</title>')
})
afterAll(async () => { await rm(tmp, { recursive: true, force: true }) })

interface Reply { status: number; body: string }
function call(socketPath: string, path: string, headers: Record<string, string>): Promise<Reply> {
  return new Promise((ok, fail) => {
    const req = request({ socketPath, method: 'GET', path, headers }, res => {
      const chunks: Buffer[] = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => ok({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }))
    })
    req.on('error', fail)
    req.end()
  })
}
const listen = (s: Server, path: string) => new Promise<string>(ok => s.listen(path, () => ok(path)))
const close = (s: Server) => new Promise<void>(ok => s.close(() => ok()))

async function withProxy(remote: ReturnType<typeof access> | null, fn: (sock: string, logs: string[]) => Promise<void>) {
  const logs: string[] = []
  const proxy = createProxyServer({ distDir: dist, token: 'tok_x', remote, log: l => logs.push(l), fetch: async () => new Response('{}') })
  const sock = await listen(proxy, join(tmp, `r${n++}.sock`))
  try { await fn(sock, logs) } finally { await close(proxy) }
}

describe('remote hostname through Cloudflare Access', () => {
  it('serves a loopback host with no token as before, and shows no email', async () => {
    certCalls = []
    await withProxy(access(), async sock => {
      expect((await call(sock, '/', { host: '127.0.0.1:5174' })).status).toBe(200)
      expect((await call(sock, '/', { host: 'localhost:5174' })).status).toBe(200)
      const info = await call(sock, '/_console.json', { host: '127.0.0.1:5174' })
      expect(info.status).toBe(200)
      expect(JSON.parse(info.body)).toEqual({ apiPort: 7461 })
    })
    expect(certCalls).toEqual([])
  })

  it('refuses the remote hostname without a token', async () => {
    await withProxy(access(), async sock => {
      expect((await call(sock, '/', { host: HOSTNAME })).status).toBe(403)
      expect((await call(sock, '/_console.json', { host: HOSTNAME })).status).toBe(403)
    })
  })

  it.each([
    ['a bad signature', () => jwt(claims(), { key: other.privateKey })],
    ['a wrong aud', () => jwt(claims({ aud: ['someone-else'] }))],
    ['a wrong iss', () => jwt(claims({ iss: 'https://other.example.test' }))],
    ['an expired token', () => jwt(claims({ exp: SEC - 1 }))],
    ['an email not in approvedEmails', () => jwt(claims({ email: 'mallory@example.test' }))],
    ['no email claim', () => jwt(claims({ email: undefined }))],
    ['an unknown key id', () => jwt(claims(), { kid: 'kid-unknown' })],
    ['alg none', () => `${b64({ alg: 'none', kid: KID })}.${b64(claims())}.`],
    ['a tampered payload', () => { const [h, , s] = jwt(claims()).split('.'); return `${h}.${b64(claims({ email: ALICE, aud: AUD }))}x.${s}` }],
    ['garbage', () => 'not-a-jwt'],
  ])('refuses the remote hostname with %s', async (_, token) => {
    await withProxy(access(), async sock => {
      const r = await call(sock, '/', { host: HOSTNAME, 'cf-access-jwt-assertion': token() })
      expect(r.status).toBe(403)
      expect(r.body).not.toContain('Factory Console')
    })
  })

  it('serves the remote hostname with a valid token and tells the console the verified email', async () => {
    await withProxy(access(), async (sock, logs) => {
      const token = jwt(claims({ email: 'Bob@Example.test' }))
      const r = await call(sock, '/', { host: HOSTNAME, 'cf-access-jwt-assertion': token })
      expect(r.status).toBe(200)
      expect(r.body).toContain('Factory Console')
      expect((await call(sock, '/', { host: `${HOSTNAME}:443`, 'cf-access-jwt-assertion': token })).status).toBe(200)
      const info = await call(sock, '/_console.json', { host: HOSTNAME, 'cf-access-jwt-assertion': token })
      expect(JSON.parse(info.body)).toEqual({ apiPort: 7461, email: BOB })
      expect(logs.join('\n')).not.toContain(token)
    })
  })

  it('accepts a single-string aud claim too', async () => {
    expect(await access().verify(jwt(claims({ aud: AUD })))).toBe(ALICE)
  })

  it('fetches the signing keys from the team certs endpoint once and reuses them', async () => {
    certCalls = []
    await withProxy(access(), async sock => {
      const token = jwt(claims())
      expect((await call(sock, '/', { host: HOSTNAME, 'cf-access-jwt-assertion': token })).status).toBe(200)
      expect((await call(sock, '/', { host: HOSTNAME, 'cf-access-jwt-assertion': token })).status).toBe(200)
    })
    expect(certCalls).toEqual([certsUrl(TEAM)])
    expect(certsUrl(TEAM)).toBe(`https://${TEAM}/cdn-cgi/access/certs`)
  })

  it('reads the keys again after a failed fetch, and refuses meanwhile', async () => {
    let calls = 0
    const flaky: typeof fetch = async (input, init) => (++calls === 1 ? new Response('down', { status: 500 }) : certsFetch(input, init))
    const ra = createRemoteAccess(CONFIG, { fetch: flaky, now: () => NOW })
    expect(await ra.verify(jwt(claims()))).toBeNull()
    expect(await ra.verify(jwt(claims()))).toBe(ALICE)
    expect(calls).toBe(2)
  })

  it('refuses the remote hostname when remote access is off (no remote.yaml), and other hosts always', async () => {
    await withProxy(null, async sock => {
      expect((await call(sock, '/', { host: HOSTNAME, 'cf-access-jwt-assertion': jwt(claims()) })).status).toBe(403)
    })
    await withProxy(access(), async sock => {
      expect((await call(sock, '/', { host: 'evil.example:5174', 'cf-access-jwt-assertion': jwt(claims()) })).status).toBe(403)
    })
  })
})

describe('remote.yaml', () => {
  const YAML = `# Remote access through Cloudflare Access
hostname: Console.Example.test
access:
  teamDomain: https://team.example.test/
  aud: "${AUD}"
approvedEmails:
  - ${ALICE}
  - Bob@Example.test   # second person
`

  it('reads hostname, access.teamDomain, access.aud and approvedEmails', () => {
    expect(parseRemoteConfig(YAML)).toEqual(CONFIG)
  })

  it('is absent: remote access is off', async () => {
    expect(await loadRemoteConfig(join(tmp, 'nope', 'remote.yaml'))).toBeNull()
  })

  it('loads from a file', async () => {
    const f = join(tmp, 'remote.yaml')
    await writeFile(f, YAML)
    expect(await loadRemoteConfig(f)).toEqual(CONFIG)
  })

  it.each([
    ['no hostname', YAML.replace(/^hostname:.*$/m, '')],
    ['no teamDomain', YAML.replace(/^ {2}teamDomain:.*$/m, '')],
    ['no aud', YAML.replace(/^ {2}aud:.*$/m, '')],
    ['no approved emails', YAML.replace(/^approvedEmails:[\s\S]*$/m, '')],
  ])('refuses a file with %s', (_, text) => {
    expect(() => parseRemoteConfig(text)).toThrow(RemoteConfigError)
  })
})
