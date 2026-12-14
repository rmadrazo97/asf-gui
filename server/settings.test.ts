import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  DEFAULT_API_URL, defaultConsoleTokenFile, defaultTokenFile, isLoopbackHost, listenOnFreePort, parseApiUrl, PORT_FIRST, PORT_LAST,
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
  it('defaults to http://127.0.0.1:7461 and ~/.config/asf/api-token', () => {
    const s = resolveSettings([], {})
    expect(DEFAULT_API_URL).toBe('http://127.0.0.1:7461')
    expect(s.apiUrl).toBe('http://127.0.0.1:7461')
    expect(s.apiPort).toBe(7461)
    expect(s.tokenFile).toBe(defaultTokenFile())
    expect(s.tokenFile).toMatch(/[/\\]\.config[/\\]asf[/\\]api-token$/)
    expect(s.port).toBeNull()
  })

  it('ASF_API_URL and ASF_API_TOKEN_FILE override the defaults', () => {
    const s = resolveSettings([], { ASF_API_URL: 'http://127.0.0.1:7471', ASF_API_TOKEN_FILE: '/tmp/b/api-token' })
    expect(s).toMatchObject({ apiUrl: 'http://127.0.0.1:7471', apiPort: 7471, tokenFile: '/tmp/b/api-token' })
  })

  it('--api-url and --token-file override the env vars', () => {
    const env = { ASF_API_URL: 'http://127.0.0.1:7471', ASF_API_TOKEN_FILE: '/tmp/b/api-token' }
    const s = resolveSettings(['--api-url', 'http://localhost:7481/', '--token-file', '/tmp/c/api-token'], env)
    expect(s).toMatchObject({ apiUrl: 'http://localhost:7481', apiPort: 7481, tokenFile: '/tmp/c/api-token' })
    expect(resolveSettings(['--api-url=http://[::1]:7491'], env).apiUrl).toBe('http://[::1]:7491')
  })

  it('an empty env var falls back to the default', () => {
    expect(resolveSettings([], { ASF_API_URL: '', ASF_API_TOKEN_FILE: '' })).toMatchObject({ apiUrl: DEFAULT_API_URL, tokenFile: defaultTokenFile() })
  })

  it('the console key file: --console-token-file > ASF_API_CONSOLE_TOKEN_FILE > ~/.config/asf/api-token-console', () => {
    expect(resolveSettings([], {}).consoleTokenFile).toBe(defaultConsoleTokenFile())
    expect(defaultConsoleTokenFile()).toMatch(/[/\\]\.config[/\\]asf[/\\]api-token-console$/)
    const env = { ASF_API_CONSOLE_TOKEN_FILE: '/tmp/b/api-token-console' }
    expect(resolveSettings([], env).consoleTokenFile).toBe('/tmp/b/api-token-console')
    expect(resolveSettings(['--console-token-file', '/tmp/c/console'], env).consoleTokenFile).toBe('/tmp/c/console')
    expect(resolveSettings([], { ASF_API_CONSOLE_TOKEN_FILE: '' }).consoleTokenFile).toBe(defaultConsoleTokenFile())
    // The read key setting is untouched by the console key's.
    expect(resolveSettings(['--console-token-file', '/tmp/c/console'], {}).tokenFile).toBe(defaultTokenFile())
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
    env: { ...process.env, ASF_API_TOKEN_FILE: join(tmp, 'missing-token'), ASF_API_URL: '', ...env },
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
