import { createHmac, generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { request, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createProxyServer } from './proxy.ts'
import { certsUrl, createRemoteAccess, loadRemoteAccess, loadRemoteConfig, parseRemoteConfig, parseSimpleYaml, RemoteConfigError, type RemoteConfig } from './remote.ts'

// Tokens are signed with keys made here and the Access certs endpoint is a stub fetch:
// nothing reaches the network and no Cloudflare credentials are needed.
const HOSTNAME = 'console.example.test'
const TEAM = 'team.cloudflareaccess.com'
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

/** Flips one bit in the middle of the signature bytes; header and payload stay as signed. */
function tamperSignature(token: string): string {
  const [h, p, s] = token.split('.')
  const sig = Buffer.from(s, 'base64url')
  sig[sig.length >> 1] ^= 0x01
  return `${h}.${p}.${sig.toString('base64url')}`
}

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
      expect(JSON.parse(info.body)).toEqual({ apiPort: 7461, signIn: { web: 'off' }, review: { secret: 'missing' } })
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
    ['an expired token', () => jwt(claims({ exp: SEC - 61 }))],
    ['a not-before more than 60 s ahead', () => jwt(claims({ nbf: SEC + 61 }))],
    ['an email not in approvedEmails', () => jwt(claims({ email: 'mallory@example.test' }))],
    ['no email claim', () => jwt(claims({ email: undefined }))],
    ['an unknown key id', () => jwt(claims(), { kid: 'kid-unknown' })],
    ['alg none', () => `${b64({ alg: 'none', kid: KID })}.${b64(claims())}.`],
    ['a tampered signature', () => tamperSignature(jwt(claims()))],
    ['a payload swapped under a valid signature', () => { const [h, , s] = jwt(claims()).split('.'); return `${h}.${b64(claims({ email: BOB }))}.${s}` }],
    ['HS256 signed with the public key as the secret', () => {
      const head = `${b64({ alg: 'HS256', kid: KID, typ: 'JWT' })}.${b64(claims())}`
      const secret = good.publicKey.export({ type: 'spki', format: 'pem' })
      return `${head}.${createHmac('sha256', secret).update(head).digest('base64url')}`
    }],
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
      expect(JSON.parse(info.body)).toEqual({ apiPort: 7461, email: BOB, signIn: { web: 'off' }, review: { secret: 'missing' }, remoteDecisions: 'off' })
      expect(logs.join('\n')).not.toContain(token)
    })
  })

  it('the tampered-signature case changes only the signature, and the untampered token is valid', async () => {
    const token = jwt(claims())
    const bad = tamperSignature(token)
    expect(bad.split('.').slice(0, 2)).toEqual(token.split('.').slice(0, 2))
    expect(bad).not.toBe(token)
    expect(await access().verify(token)).toBe(ALICE)
    expect(await access().verify(bad)).toBeNull()
  })

  it('allows 60 s of clock skew on exp and nbf', async () => {
    const ra = access()
    expect(await ra.verify(jwt(claims({ exp: SEC - 30 })))).toBe(ALICE)
    expect(await ra.verify(jwt(claims({ exp: SEC - 61 })))).toBeNull()
    expect(await ra.verify(jwt(claims({ nbf: SEC + 30 })))).toBe(ALICE)
    expect(await ra.verify(jwt(claims({ nbf: SEC + 60 })))).toBe(ALICE)
    expect(await ra.verify(jwt(claims({ nbf: SEC + 61 })))).toBeNull()
  })

  it('reads the keys again once on an unknown kid (rotation), at most once every 60 s', async () => {
    const rotated = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const jwk = (k: KeyObject, kid: string) => ({ ...k.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' })
    let rotatedIn = false
    let calls = 0
    const rotating: typeof fetch = async () => {
      calls++
      const keys = rotatedIn ? [jwk(good.publicKey, KID), jwk(rotated.publicKey, 'kid-2')] : [jwk(good.publicKey, KID)]
      return new Response(JSON.stringify({ keys }), { status: 200 })
    }
    let clock = NOW
    const ra = createRemoteAccess(CONFIG, { fetch: rotating, now: () => clock })
    expect(await ra.verify(jwt(claims()))).toBe(ALICE)
    expect(calls).toBe(1)

    rotatedIn = true
    const fresh = jwt(claims(), { key: rotated.privateKey, kid: 'kid-2' })
    expect(await ra.verify(fresh)).toBe(ALICE)
    expect(calls).toBe(2)
    expect(await ra.verify(fresh)).toBe(ALICE)
    expect(calls).toBe(2)

    // Unknown kids within 60 s of the last forced read are refused without another fetch.
    const stranger = jwt(claims(), { key: other.privateKey, kid: 'kid-3' })
    clock += 30_000
    expect(await ra.verify(stranger)).toBeNull()
    expect(await ra.verify(stranger)).toBeNull()
    expect(calls).toBe(2)
    clock += 30_000
    expect(await ra.verify(stranger)).toBeNull()
    expect(calls).toBe(3)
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

  it.each([
    ['cf-connecting-ip', '203.0.113.7'],
    ['cf-ray', '8f0000000000abcd-LHR'],
    ['cf-access-jwt-assertion', 'not-a-jwt'],
  ])('takes the token path for a loopback Host carrying %s', async (header, value) => {
    for (const host of ['127.0.0.1:5174', 'localhost', '[::1]:5174']) {
      // Remote access off: refused outright.
      await withProxy(null, async sock => {
        expect((await call(sock, '/', { host, [header]: value })).status).toBe(403)
      })
      // Remote access on: refused without a valid token, served with one.
      await withProxy(access(), async sock => {
        const r = await call(sock, '/', { host, [header]: value })
        expect(r.status).toBe(403)
        expect(r.body).not.toContain('Factory Console')
        const ok = await call(sock, '/_console.json', { host, [header]: value, 'cf-access-jwt-assertion': jwt(claims()) })
        expect(ok.status).toBe(200)
        expect(JSON.parse(ok.body)).toEqual({ apiPort: 7461, email: ALICE, signIn: { web: 'off' }, review: { secret: 'missing' }, remoteDecisions: 'off' })
      })
    }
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
  teamDomain: https://team.cloudflareaccess.com/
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

  it('an invalid file warns and leaves remote access off', async () => {
    const f = join(tmp, 'invalid-remote.yaml')
    await writeFile(f, YAML.replace(/^ {2}aud:.*$/m, ''))
    const warn = vi.fn()
    expect(await loadRemoteAccess(f, warn, { fetch: certsFetch })).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toMatch(/access\.aud is missing; remote access is off$/)
  })

  it('a missing file leaves remote access off without a warning; a valid one turns it on', async () => {
    const warn = vi.fn()
    expect(await loadRemoteAccess(join(tmp, 'nope', 'remote.yaml'), warn)).toBeNull()
    const f = join(tmp, 'valid-remote.yaml')
    await writeFile(f, YAML)
    expect((await loadRemoteAccess(f, warn))?.config).toEqual(CONFIG)
    expect(warn).not.toHaveBeenCalled()
  })

  it('builds maps with no prototype', () => {
    const y = parseSimpleYaml('a: 1\nb:\n  c: 2\n')
    expect(Object.getPrototypeOf(y)).toBeNull()
    expect(Object.getPrototypeOf(y.b)).toBeNull()
  })

  it.each(['__proto__', 'constructor', 'prototype'])('refuses a %s key at any level', key => {
    expect(() => parseSimpleYaml(`${key}: x\n`)).toThrow(RemoteConfigError)
    expect(() => parseSimpleYaml(`access:\n  ${key}:\n    polluted: yes\n`)).toThrow(RemoteConfigError)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it.each([
    ['a team domain outside cloudflareaccess.com', YAML.replace(/^ {2}teamDomain:.*$/m, '  teamDomain: team.example.test')],
    ['a look-alike team domain', YAML.replace(/^ {2}teamDomain:.*$/m, '  teamDomain: team.cloudflareaccess.com.evil.test')],
    ['a bare cloudflareaccess.com', YAML.replace(/^ {2}teamDomain:.*$/m, '  teamDomain: .cloudflareaccess.com')],
    ['no hostname', YAML.replace(/^hostname:.*$/m, '')],
    ['no teamDomain', YAML.replace(/^ {2}teamDomain:.*$/m, '')],
    ['no aud', YAML.replace(/^ {2}aud:.*$/m, '')],
    ['no approved emails', YAML.replace(/^approvedEmails:[\s\S]*$/m, '')],
  ])('refuses a file with %s', (_, text) => {
    expect(() => parseRemoteConfig(text)).toThrow(RemoteConfigError)
  })
})
