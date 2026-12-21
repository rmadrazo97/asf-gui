import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  checkKeyFile, DEFAULT_API_URL, defaultConsoleTokenFile, isLoopbackHost, listenOnFreePort, parseApiUrl, PORT_FIRST, PORT_LAST,
  resolveSettings, SettingsError,
} from './settings.ts'

const MAIN = fileURLToPath(new URL('./main.ts', import.meta.url))
let tmp = ''
let dist = ''

beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'asf-gui-settings-'))
  dist = join(tmp, 'dist')
  await mkdir(dist, { recursive: true })
  await writeFile(join(dist, 'index.html'), '<!doctype html><title>Factory Console</title>')
})

afterAll(async () => {
  await rm(tmp, { recursive: true, force: true })
})

describe('API URL and token file', () => {
  it('defaults to http://127.0.0.1:7461 and the console key ~/.config/asf/api-token-console, never the CLI token', () => {
    const s = resolveSettings([], {})
    expect(DEFAULT_API_URL).toBe('http://127.0.0.1:7461')
    expect(s.apiUrl).toBe('http://127.0.0.1:7461')
    expect(s.apiPort).toBe(7461)
    expect(s.tokenFile).toBe(defaultConsoleTokenFile())
    expect(s.tokenFile).toMatch(/[/\\]\.config[/\\]asf[/\\]api-token-console$/)
    expect(s.port).toBeNull()
  })

  it('ASF_API_URL and ASF_API_TOKEN_FILE override the defaults', () => {
    const s = resolveSettings([], { ASF_API_URL: 'http://127.0.0.1:7471', ASF_API_TOKEN_FILE: '/tmp/b/api-token-console' })
    expect(s).toMatchObject({ apiUrl: 'http://127.0.0.1:7471', apiPort: 7471, tokenFile: '/tmp/b/api-token-console' })
  })

  it('--api-url and --token-file override the env vars', () => {
    const env = { ASF_API_URL: 'http://127.0.0.1:7471', ASF_API_TOKEN_FILE: '/tmp/b/api-token-console' }
    const s = resolveSettings(['--api-url', 'http://localhost:7481/', '--token-file', '/tmp/c/read-key'], env)
    expect(s).toMatchObject({ apiUrl: 'http://localhost:7481', apiPort: 7481, tokenFile: '/tmp/c/read-key' })
    expect(resolveSettings(['--api-url=http://[::1]:7491'], env).apiUrl).toBe('http://[::1]:7491')
  })

  it('an empty env var falls back to the default', () => {
    expect(resolveSettings([], { ASF_API_URL: '', ASF_API_TOKEN_FILE: '' })).toMatchObject({ apiUrl: DEFAULT_API_URL, tokenFile: defaultConsoleTokenFile() })
  })

  it('the console key file: --console-token-file > ASF_API_CONSOLE_TOKEN_FILE > ~/.config/asf/api-token-console', () => {
    expect(resolveSettings([], {}).consoleTokenFile).toBe(defaultConsoleTokenFile())
    expect(defaultConsoleTokenFile()).toMatch(/[/\\]\.config[/\\]asf[/\\]api-token-console$/)
    const env = { ASF_API_CONSOLE_TOKEN_FILE: '/tmp/b/api-token-console' }
    expect(resolveSettings([], env).consoleTokenFile).toBe('/tmp/b/api-token-console')
    expect(resolveSettings(['--console-token-file', '/tmp/c/console'], env).consoleTokenFile).toBe('/tmp/c/console')
    expect(resolveSettings([], { ASF_API_CONSOLE_TOKEN_FILE: '' }).consoleTokenFile).toBe(defaultConsoleTokenFile())
    // With no read key setting, the read key is the console key, wherever it is.
    expect(resolveSettings(['--console-token-file', '/tmp/c/console'], {}).tokenFile).toBe('/tmp/c/console')
    expect(resolveSettings(['--console-token-file', '/tmp/c/console', '--token-file', '/tmp/c/read'], {}).tokenFile).toBe('/tmp/c/read')
  })

  it('refuses the CLI token and the Slack doors\' tokens as either key, naming the flag, the path and the fix', () => {
    const cases: [string[], Record<string, string>, string][] = [
      [['--token-file', '/home/o/.config/asf/api-token'], {}, '--token-file /home/o/.config/asf/api-token'],
      [[], { ASF_API_TOKEN_FILE: '/home/o/.config/asf-b/api-token' }, 'ASF_API_TOKEN_FILE /home/o/.config/asf-b/api-token'],
      [['--token-file', '/home/o/.config/asf/instances/work/api-token'], {}, '--token-file'],
      [['--token-file', '/home/o/.config/asf/api-token-slack'], {}, 'api-token-slack'],
      [['--console-token-file', '/home/o/.config/asf/api-token-slack-team'], {}, '--console-token-file'],
      [[], { ASF_API_CONSOLE_TOKEN_FILE: '/home/o/.config/asf/api-token' }, 'ASF_API_CONSOLE_TOKEN_FILE'],
    ]
    for (const [argv, env, named] of cases) {
      expect(() => resolveSettings(argv, env)).toThrow(SettingsError)
      expect(() => resolveSettings(argv, env)).toThrow(named)
      expect(() => resolveSettings(argv, env)).toThrow(/console/i.test(named)
        ? /the console never holds it\. Fix: start the console without --console-token-file, --token-file, ASF_API_CONSOLE_TOKEN_FILE and ASF_API_TOKEN_FILE/
        : /the console never holds it\. Fix: start the console without --token-file and ASF_API_TOKEN_FILE/)
    }
    // Any letter case: on a case-insensitive disk keys/API-TOKEN opens api-token.
    expect(() => resolveSettings(['--console-token-file', '/home/o/keys/API-TOKEN'], {})).toThrow(SettingsError)
  })

  it('refuses a link to the CLI token under another name; a plain console key passes', async () => {
    const dir = join(tmp, 'keys')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'api-token'), 'fake-cli-token', { mode: 0o600 })
    await symlink(join(dir, 'api-token'), join(dir, 'read-key'))
    await writeFile(join(dir, 'api-token-console'), 'fake-console-key', { mode: 0o600 })
    expect(() => checkKeyFile('--token-file', join(dir, 'read-key'))).toThrow(SettingsError)
    expect(() => checkKeyFile('--token-file', join(dir, 'api-token-console'))).not.toThrow()
    expect(() => checkKeyFile('--token-file', join(dir, 'missing-console-key'))).not.toThrow()
  })

  it('parses --port, including 0', () => {
    expect(resolveSettings(['--port', '5180'], {}).port).toBe(5180)
    expect(resolveSettings(['--port', '0'], {}).port).toBe(0)
    for (const bad of ['-1', '65536', 'abc', '5174.5', '']) expect(() => resolveSettings([`--port=${bad}`], {})).toThrow(SettingsError)
  })

  it('refuses an unknown flag with a SettingsError', () => {
    expect(() => resolveSettings(['--nope'], {})).toThrow(SettingsError)
  })
})

describe('loopback only', () => {
  it.each(['127.0.0.1', '127.1.2.3', 'localhost', 'LOCALHOST', '[::1]'])('%s is loopback', h => {
    expect(isLoopbackHost(h)).toBe(true)
  })

  it.each(['example.com', '0.0.0.0', '10.0.0.1', '192.168.1.2', '127.0.0.256', '127.0.0.1.example.com', '[::]', 'localhost.example.com'])('%s is not loopback', h => {
    expect(isLoopbackHost(h)).toBe(false)
  })

  it.each([
    'http://example.com:7461', 'http://0.0.0.0:7461', 'http://192.168.1.2:7461', 'http://127.0.0.1.nip.io:7461',
    'ftp://127.0.0.1:7461', 'http://user:pw@127.0.0.1:7461', 'not a url',
  ])('refuses %s', url => {
    expect(() => parseApiUrl(url)).toThrow(SettingsError)
  })

  it('refuses a non-loopback URL from env and from flag', () => {
    expect(() => resolveSettings([], { ASF_API_URL: 'http://example.com:7461' })).toThrow(/not on loopback/)
    expect(() => resolveSettings(['--api-url', 'http://example.com:7461'], {})).toThrow(/not on loopback/)
    // The flag is checked even when the env var is fine.
    expect(() => resolveSettings(['--api-url', 'http://example.com:7461'], { ASF_API_URL: 'http://127.0.0.1:7461' })).toThrow(SettingsError)
  })
})

const listenAny = (s: Server) => new Promise<number>(ok => s.listen(0, '127.0.0.1', () => {
  const a = s.address()
  ok(a && typeof a === 'object' ? a.port : 0)
}))
const close = (s: Server) => new Promise<void>(ok => s.close(() => ok()))

describe('port choice', () => {
  it('scans 5174 to 5199 by default', () => {
    expect([PORT_FIRST, PORT_LAST]).toEqual([5174, 5199])
  })

  it('takes the next free port when the first is busy', async () => {
    const busy = createServer()
    const taken = await listenAny(busy)
    const server = createServer()
    try {
      const got = await listenOnFreePort(server, '127.0.0.1', null, taken, taken + 10)
      expect(got).toBeGreaterThan(taken)
      expect(got).toBeLessThanOrEqual(taken + 10)
    } finally {
      await close(server)
      await close(busy)
    }
  })

  it('fails with a SettingsError when every port in the range is busy', async () => {
    const busy = createServer()
    const taken = await listenAny(busy)
    try {
      await expect(listenOnFreePort(createServer(), '127.0.0.1', null, taken, taken)).rejects.toThrow(SettingsError)
    } finally {
      await close(busy)
    }
  })

  it('fails with a SettingsError when an explicit port is busy, and accepts port 0', async () => {
    const busy = createServer()
    const taken = await listenAny(busy)
    const server = createServer()
    try {
      await expect(listenOnFreePort(createServer(), '127.0.0.1', taken)).rejects.toThrow(/already in use/)
      const got = await listenOnFreePort(server, '127.0.0.1', 0)
      expect(got).toBeGreaterThan(0)
    } finally {
      await close(server)
      await close(busy)
    }
  })
})

interface Child { out: () => string; code: Promise<number | null>; kill: () => Promise<void> }
function start(args: string[], env: Record<string, string> = {}): Child {
  const child = spawn(process.execPath, [MAIN, '--dist', dist, ...args], {
    env: {
      ...process.env, ASF_API_TOKEN_FILE: join(tmp, 'missing-token'), ASF_API_CONSOLE_TOKEN_FILE: join(tmp, 'missing-console-key'),
      ASF_CONSOLE_SIGNIN_SECRET_FILE: join(tmp, 'missing-signin-secret'), ASF_CONSOLE_REVIEW_SECRET_FILE: join(tmp, 'missing-review-secret'),
      ASF_API_URL: '', ...env,
    },
  })
  let out = ''
  child.stdout.on('data', c => { out += c })
  child.stderr.on('data', c => { out += c })
  const code = new Promise<number | null>(ok => child.once('exit', c => ok(c)))
  return { out: () => out, code, kill: async () => { child.kill(); await code } }
}

async function servingPort(c: Child): Promise<number> {
  const deadline = Date.now() + 8_000
  while (Date.now() < deadline) {
    const m = /serving http:\/\/127\.0\.0\.1:(\d+)/.exec(c.out())
    if (m) return Number(m[1])
    await new Promise(ok => setTimeout(ok, 50))
  }
  throw new Error(`no listen line: ${c.out()}`)
}

describe('server process', () => {
  it('exits non-zero with a short message and no stack trace for a non-loopback API URL', async () => {
    for (const c of [start([], { ASF_API_URL: 'http://example.com:7461' }), start(['--port', '0', '--api-url', 'http://example.com:7461'])]) {
      expect(await c.code).not.toBe(0)
      expect(c.out()).toMatch(/asf-gui: API URL http:\/\/example\.com:7461 is not on loopback/)
      expect(c.out()).not.toMatch(/serving|\n\s+at /)
    }
  }, 10_000)

  it('exits non-zero with a short message and no stack trace when an explicit --port is busy', async () => {
    const busy = createServer()
    const taken = await listenAny(busy)
    try {
      const c = start(['--port', String(taken)])
      expect(await c.code).not.toBe(0)
      expect(c.out()).toContain(`asf-gui: port ${taken} on 127.0.0.1 is already in use`)
      expect(c.out()).not.toMatch(/EADDRINUSE|\n\s+at /)
    } finally {
      await close(busy)
    }
  }, 10_000)

  it('exits at start with the fix named when --token-file is the CLI token, and never serves', async () => {
    const c = start(['--port', '0', '--token-file', join(tmp, 'api-token')])
    expect(await c.code).not.toBe(0)
    expect(c.out()).toContain(`asf-gui: --token-file ${join(tmp, 'api-token')} is a key the factory reads as the owner`)
    expect(c.out()).toContain('api-token-console')
    expect(c.out()).not.toMatch(/serving|\n\s+at /)
  }, 10_000)

  // A stub factory: /v1/whoami answers as the door of the key (owner or nobody); every other action echoes its path.
  async function stubFactory(whoami: { owner: boolean; login: string | null }) {
    const calls: string[] = []
    const server = createServer((req, res) => {
      calls.push(req.url ?? '')
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(req.url === '/v1/whoami' ? { ...whoami, level: null, canDecide: false, canAct: false, decisionDoors: [] } : { path: req.url }))
    })
    const port = await listenAny(server)
    return { calls, port, server }
  }
  const read = (port: number, path: string) => fetch(`http://127.0.0.1:${port}${path}`, {
    method: 'POST', body: '{}',
    headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${port}` },
  })

  it('refuses every read when the read key acts as the owner (a copy of the CLI token), and says how to fix it', async () => {
    const f = await stubFactory({ owner: true, login: 'the-owner' })
    const keyFile = join(tmp, 'copied-key')
    await writeFile(keyFile, 'fake-owner-token', { mode: 0o600 })
    const c = start(['--port', '0', '--api-url', `http://127.0.0.1:${f.port}`, '--token-file', keyFile])
    try {
      const port = await servingPort(c)
      for (const path of ['/v1/status', '/v1/needs-you', '/v1/config']) {
        const r = await read(port, path)
        expect(r.status).toBe(403)
        expect(((await r.json()) as { error: string }).error).toMatch(/acts as the owner.*Fix: start the console without --token-file/)
      }
      expect(f.calls.filter(u => u !== '/v1/whoami')).toEqual([])
      expect(c.out()).toContain("asf-gui: the console's read key acts as the owner")
      expect(c.out()).not.toContain('fake-owner-token')
    } finally {
      await c.kill()
      await close(f.server)
    }
  }, 15_000)

  it('forwards reads once the factory says the read key names nobody (the console door key)', async () => {
    const f = await stubFactory({ owner: false, login: null })
    const keyFile = join(tmp, 'api-token-console')
    await writeFile(keyFile, 'fake-console-key', { mode: 0o600 })
    const c = start(['--port', '0', '--api-url', `http://127.0.0.1:${f.port}`], { ASF_API_CONSOLE_TOKEN_FILE: keyFile, ASF_API_TOKEN_FILE: '' })
    try {
      const port = await servingPort(c)
      const r = await read(port, '/v1/status')
      expect(r.status).toBe(200)
      expect(await r.json()).toEqual({ path: '/v1/status' })
      expect(f.calls.filter(u => u === '/v1/whoami').length).toBeGreaterThanOrEqual(1)
      expect(c.out()).toContain('(decisions on this computer)')
    } finally {
      await c.kill()
      await close(f.server)
    }
  }, 15_000)

  it('/_console.json says the sign-in and review App secrets as codes: missing, then ok, then an open file as a problem', async () => {
    const info = async (env: Record<string, string>) => {
      const c = start(['--port', '0'], env)
      try {
        const port = await servingPort(c)
        const body = await (await fetch(`http://127.0.0.1:${port}/_console.json`)).json() as Record<string, unknown>
        return { body, out: c.out() }
      } finally { await c.kill() }
    }
    const secret = ['planted', 'client', 'secret', '0123456789abcdef'].join('-')
    const good = join(tmp, 'review-secret-ok')
    await writeFile(good, `${secret}\n`, { mode: 0o600 })
    const open = join(tmp, 'review-secret-open')
    await writeFile(open, `${secret}\n`, { mode: 0o644 })
    const none = await info({})
    expect(none.body).toMatchObject({ signIn: { web: 'off' }, review: { secret: 'missing' } })
    const ok = await info({ ASF_CONSOLE_REVIEW_SECRET_FILE: good, ASF_CONSOLE_SIGNIN_SECRET_FILE: good })
    expect(ok.body).toMatchObject({ signIn: { web: 'on' }, review: { secret: 'ok' } })
    const bad = await info({ ASF_CONSOLE_REVIEW_SECRET_FILE: open, ASF_CONSOLE_SIGNIN_SECRET_FILE: open })
    expect(bad.body).toMatchObject({ signIn: { web: 'problem' }, review: { secret: 'problem' } })
    expect(bad.out).toContain(`asf-gui: the review client secret file ${open} is open to others`)
    for (const r of [none, ok, bad]) {
      expect(JSON.stringify(r.body)).not.toContain(secret)
      expect(r.out).not.toContain(secret)
    }
  }, 30_000)

  it('runs two consoles side by side, each on its own port and its own factory', async () => {
    const a = start(['--port', '0'], { ASF_API_URL: 'http://127.0.0.1:7461' })
    const b = start(['--port', '0', '--api-url', 'http://127.0.0.1:7471'])
    try {
      const [pa, pb] = await Promise.all([servingPort(a), servingPort(b)])
      expect(pa).not.toBe(pb)
      expect(a.out()).toContain('factory API http://127.0.0.1:7461')
      expect(b.out()).toContain('factory API http://127.0.0.1:7471')
    } finally {
      await a.kill()
      await b.kill()
    }
  }, 15_000)
})
