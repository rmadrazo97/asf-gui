// Startup settings for one console: which factory API it talks to, where its key file is,
// and which local port it serves on. The console holds only its own key (api-token-console): the read key defaults
// to it, and a key file the factory reads as a person (the CLI's api-token, the Slack doors') is refused at start. Flags win over environment variables, which win over the
// defaults. Several consoles can run side by side, one per factory, each on its own port.
import { once } from 'node:events'
import { realpathSync } from 'node:fs'
import type { Server } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { isPersonKeyFile, personKeyFileMessage } from './read-key.ts'
import { defaultReviewSecretFile, defaultSignInSecretFile } from './signin-web.ts'

export const DEFAULT_API_URL = 'http://127.0.0.1:7461'
/** Ports tried in order when no --port is given. */
export const PORT_FIRST = 5174
export const PORT_LAST = 5199

/**
 * The console key, the factory's `console` door token written by setup: decisions, run control and, unless
 * --token-file names another console-door key, every read. Never the CLI's `api-token`.
 */
export const defaultConsoleTokenFile = (): string => join(homedir(), '.config', 'asf', 'api-token-console')

/** A startup problem the owner can fix; main prints the message and exits without a stack trace. */
export class SettingsError extends Error {}

export interface Settings {
  /** Factory API origin, loopback only, e.g. http://127.0.0.1:7461. */
  apiUrl: string
  /** Port of the factory API, for display. */
  apiPort: number
  /** The read key file: --token-file, else ASF_API_TOKEN_FILE, else the console key file. */
  tokenFile: string
  /** The console key file, for decisions and their nonce-carrying item status. */
  consoleTokenFile: string
  /**
   * The sign-in App's client secret file (0600), for GitHub's web sign-in: --signin-secret-file >
   * ASF_CONSOLE_SIGNIN_SECRET_FILE > ~/.config/asf/signin-client-secret. No file there: the device sign-in only.
   */
  signInSecretFile: string
  /**
   * The review App's client secret file (0600), written by `factory setup review`, for approve and request changes as
   * GitHub reviews: --review-secret-file > ASF_CONSOLE_REVIEW_SECRET_FILE > ~/.config/asf/review-client-secret. No file
   * there: no reviews from the console. Its state is said in GET /_console.json.
   */
  reviewSecretFile: string
  /** Explicit --port, or null to pick the first free port in PORT_FIRST..PORT_LAST. */
  port: number | null
  distDir: string | null
}

const LOOPBACK_NAMES = new Set(['localhost', '[::1]'])

/** True for 127.0.0.0/8, ::1 and localhost. */
export function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase()
  if (LOOPBACK_NAMES.has(h)) return true
  const m = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h)
  return !!m && m.slice(1).every(p => Number(p) <= 255)
}

/** Parses and checks a factory API URL; refuses anything that is not http(s) on loopback. */
export function parseApiUrl(raw: string): { apiUrl: string; apiPort: number } {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    throw new SettingsError(`API URL ${JSON.stringify(raw)} is not a valid URL`)
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new SettingsError(`API URL ${u.origin} must use http or https`)
  if (u.username || u.password) throw new SettingsError('API URL must not contain a user name or password')
  if (!isLoopbackHost(u.hostname)) {
    throw new SettingsError(`API URL ${u.origin} is not on loopback; the console only talks to a factory on this machine (127.0.0.1, ::1 or localhost)`)
  }
  const apiPort = u.port ? Number(u.port) : u.protocol === 'https:' ? 443 : 80
  return { apiUrl: u.origin, apiPort }
}

export function parsePort(raw: string): number {
  const port = /^\d+$/.test(raw) ? Number(raw) : NaN
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new SettingsError(`invalid --port ${raw}`)
  return port
}

const realPathOrNull = (path: string): string | null => {
  try {
    return realpathSync.native(path)
  } catch {
    return null
  }
}

/** Refuses a key file the factory reads as a person, by its name or the name of the file it links to. */
export function checkKeyFile(flag: string, path: string): void {
  if (isPersonKeyFile(path, realPathOrNull(path))) throw new SettingsError(personKeyFileMessage(flag, path))
}

/**
 * Reads flags and environment: --api-url > ASF_API_URL > default; --signin-secret-file > ASF_CONSOLE_SIGNIN_SECRET_FILE > default;
 * --review-secret-file > ASF_CONSOLE_REVIEW_SECRET_FILE > default;
 * --console-token-file > ASF_API_CONSOLE_TOKEN_FILE > default; --token-file > ASF_API_TOKEN_FILE > the console key file.
 * Either key file naming a person's key (checkKeyFile) is a SettingsError.
 */
export function resolveSettings(argv: string[], env: NodeJS.ProcessEnv = process.env): Settings {
  let values: { port?: string; dist?: string; 'api-url'?: string; 'token-file'?: string; 'console-token-file'?: string; 'signin-secret-file'?: string
    'review-secret-file'?: string }
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        port: { type: 'string' }, dist: { type: 'string' },
        'api-url': { type: 'string' }, 'token-file': { type: 'string' }, 'console-token-file': { type: 'string' },
        'signin-secret-file': { type: 'string' }, 'review-secret-file': { type: 'string' },
      },
    }))
  } catch (e) {
    throw new SettingsError(e instanceof Error ? e.message : String(e))
  }
  const { apiUrl, apiPort } = parseApiUrl(values['api-url'] || env.ASF_API_URL || DEFAULT_API_URL)
  const consoleTokenFile = values['console-token-file'] || env.ASF_API_CONSOLE_TOKEN_FILE || defaultConsoleTokenFile()
  const tokenFile = values['token-file'] || env.ASF_API_TOKEN_FILE || consoleTokenFile
  checkKeyFile(values['console-token-file'] ? '--console-token-file' : env.ASF_API_CONSOLE_TOKEN_FILE ? 'ASF_API_CONSOLE_TOKEN_FILE' : 'the console key file', consoleTokenFile)
  checkKeyFile(values['token-file'] ? '--token-file' : env.ASF_API_TOKEN_FILE ? 'ASF_API_TOKEN_FILE' : 'the read key file', tokenFile)
  return {
    apiUrl, apiPort, tokenFile, consoleTokenFile,
    signInSecretFile: values['signin-secret-file'] || env.ASF_CONSOLE_SIGNIN_SECRET_FILE || defaultSignInSecretFile(),
    reviewSecretFile: values['review-secret-file'] || env.ASF_CONSOLE_REVIEW_SECRET_FILE || defaultReviewSecretFile(),
    port: values.port === undefined ? null : parsePort(values.port),
    distDir: values.dist ?? null,
  }
}

const isInUse = (e: unknown) => (e as NodeJS.ErrnoException | null)?.code === 'EADDRINUSE'

async function tryListen(server: Server, port: number, host: string): Promise<boolean> {
  // once() rejects when 'error' is emitted before 'listening'.
  const ready = once(server, 'listening')
  server.listen(port, host)
  try {
    await ready
    return true
  } catch (e) {
    if (isInUse(e)) return false
    throw e
  }
}

/**
 * Listens on `port` when given (0 picks any free port); a busy explicit port is a SettingsError.
 * Without a port, tries first..last in order and takes the first free one.
 * Returns the port actually bound.
 */
export async function listenOnFreePort(
  server: Server, host: string, port: number | null, first = PORT_FIRST, last = PORT_LAST,
): Promise<number> {
  const bound = () => {
    const a = server.address()
    return a && typeof a === 'object' ? a.port : 0
  }
  if (port !== null) {
    if (await tryListen(server, port, host)) return bound()
    throw new SettingsError(`port ${port} on ${host} is already in use; stop the other process, pick another --port, or leave --port out to use the next free port from ${PORT_FIRST}`)
  }
  for (let p = first; p <= last; p++) {
    if (await tryListen(server, p, host)) return bound()
  }
  throw new SettingsError(`no free port on ${host} between ${first} and ${last}; pass --port <n> (or --port 0 for any free port)`)
}
