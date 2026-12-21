// The console's read key is its own: never a key the factory reads as a person (the owner).
// Two checks keep it so, both failing closed with a message that names the fix:
// - by file name, at start (settings.ts): the CLI's `api-token` and the Slack doors' token files are refused;
// - by the factory's own answer, before the first forwarded read: `/v1/whoami` with the key alone must name
//   nobody (`owner: false`, `login: null`), as the console door's key does. A key that names the owner (the
//   CLI's token copied under another name) is refused until the console is restarted with its own key. A factory
//   that cannot be asked leaves the key unchecked: reads wait and the next read asks again; nothing is forwarded
//   with an unchecked key.
// The key's value is never logged or sent anywhere but the factory's loopback API.
import { basename } from 'node:path'

/**
 * Key files the factory reads as a person: the CLI door's token (`~/.config/asf/api-token`, and the same name in
 * every instance folder) and the Slack doors'. The console holds none of them; its key is `api-token-console`.
 */
export const PERSON_KEY_FILE_NAMES: ReadonlySet<string> = new Set(['api-token', 'api-token-slack', 'api-token-slack-team'])

/** True when the file's name, or the name of the file a link points to, is one of PERSON_KEY_FILE_NAMES. */
export function isPersonKeyFile(path: string, realPath: string | null = null): boolean {
  // Case-insensitive: on a case-insensitive disk (APFS by default) `API-TOKEN` opens `api-token`.
  const named = (p: string) => PERSON_KEY_FILE_NAMES.has(basename(p).toLowerCase())
  return named(path) || (realPath !== null && named(realPath))
}

/** The fix, named in every refusal. */
export const READ_KEY_FIX = 'start the console without --token-file and ASF_API_TOKEN_FILE, so it reads its own key '
  + '(~/.config/asf/api-token-console, written by factory setup), or point --token-file at that file'

export const personKeyFileMessage = (flag: string, path: string): string =>
  `${flag} ${path} is a key the factory reads as the owner (the CLI's or a Slack door's token); the console never holds it. `
  + `Fix: ${/console/i.test(flag) ? CONSOLE_KEY_FIX : READ_KEY_FIX}`

export const OWNER_KEY_REFUSED = `the console's read key acts as the owner at the factory (it is the CLI's token, or a copy); `
  + `the console refuses to use it and forwards no read. Fix: ${READ_KEY_FIX}, then restart the console`

/** The fix when the console key (decisions, run control, local reads) is the one that acts as the owner. */
export const CONSOLE_KEY_FIX = 'start the console without --console-token-file, --token-file, ASF_API_CONSOLE_TOKEN_FILE and '
  + 'ASF_API_TOKEN_FILE, so it uses its own key (~/.config/asf/api-token-console, written by factory setup), or point --console-token-file at that file'

export const CONSOLE_KEY_REFUSED = `the console key acts as the owner at the factory (it is the CLI's token, or a copy); `
  + `the console refuses to use it and sends nothing with it. Fix: ${CONSOLE_KEY_FIX}, then restart the console`

/** The factory has no whoami for the key (404) or keeps it off the key's door (403): it is older than this console. */
export const whoamiMissing = (status: number): string =>
  `the factory cannot say who the console's key is (HTTP ${status} on /v1/whoami); no request goes with the key. `
  + 'Fix: update the factory to a version whose console door answers /v1/whoami, restart the factory service, then the console'

/** The factory does not take the key (401): not this factory's console door key, or a key setup has since replaced. */
export const KEY_NOT_TAKEN = `the factory does not take the console's read key (HTTP 401); no read is forwarded. `
  + 'Fix: run factory setup again (it writes ~/.config/asf/api-token-console when it is missing; restart the factory service if it was new), '
  + 'then restart the console without --token-file and ASF_API_TOKEN_FILE'

export type ReadKeyState = { ok: true } | { ok: false; status: number; error: string }
export type ReadKeyCheck = () => Promise<ReadKeyState>

export interface ReadKeyCheckOptions {
  /** The read key, or null when none could be read (nothing to check: reads answer 503 as before). */
  token: string | null
  /** Factory API base URL. */
  upstream: string
  fetch: typeof fetch
  /** Receives one line when the key is refused; never the key. */
  log?: (line: string) => void
  timeoutMs?: number
  /** The refusal when the key acts as the owner; defaults to OWNER_KEY_REFUSED (the read key). */
  ownerRefused?: string
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * Asks the factory once who the read key is. `ok` is kept for the life of the server, and so is a refusal
 * (the key file is read once at start). Anything else (unreachable, 401, an answer it cannot read) is not
 * kept: that read is refused and the next one asks again. Concurrent reads share one question.
 */
export function createReadKeyCheck(o: ReadKeyCheckOptions): ReadKeyCheck {
  let settled: ReadKeyState | null = o.token ? null : { ok: true }
  let asking: Promise<ReadKeyState> | null = null
  const ask = async (): Promise<ReadKeyState> => {
    let res: Response
    try {
      res = await o.fetch(`${o.upstream}/v1/whoami`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${o.token}` },
        body: '{}',
        signal: AbortSignal.timeout(o.timeoutMs ?? 10_000),
        redirect: 'error',
      })
    } catch {
      return { ok: false, status: 502, error: 'factory unreachable' }
    }
    let body: unknown = null
    try {
      body = await res.json()
    } catch { /* not JSON */ }
    if (res.status === 401) return { ok: false, status: 503, error: KEY_NOT_TAKEN }
    if (res.status === 404 || res.status === 403) return { ok: false, status: 503, error: whoamiMissing(res.status) }
    if (res.status !== 200 || !isObj(body)) {
      return { ok: false, status: 503, error: `the factory did not confirm the console's read key (HTTP ${res.status}); no read is forwarded until it does, and the next read asks again` }
    }
    if (body.owner === false && body.login === null) return (settled = { ok: true })
    const refused = o.ownerRefused ?? OWNER_KEY_REFUSED
    o.log?.(`asf-gui: ${refused}`)
    return (settled = { ok: false, status: 403, error: refused })
  }
  return () => {
    if (settled) return Promise.resolve(settled)
    asking ??= ask().finally(() => { asking = null })
    return asking
  }
}

/** One key and its check: a request carrying the key waits for the check. */
export interface KeyGate { token: string | null; check: ReadKeyCheck }

const bearerOf = (init?: RequestInit): string | null => {
  const auth = new Headers(init?.headers).get('authorization')
  return auth?.startsWith('Bearer ') ? auth.slice('Bearer '.length) : null
}

/**
 * Wraps the fetch every console route uses (forwarded reads, decisions, run control, sync, visuals), so that no
 * request goes with a key before that key's check has passed. A key that fails its check gets a local answer with
 * the check's status and error (which names the fix); the factory never sees it. Other requests pass unchanged.
 */
export function gateKeys(inner: typeof fetch, gates: readonly KeyGate[]): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const bearer = bearerOf(init)
    if (bearer) {
      for (const g of gates) {
        if (!g.token || g.token !== bearer) continue
        const k = await g.check()
        // A key the factory does not take answers as the factory would (401), so a 401 fallback still applies.
        const status = k.ok ? 200 : k.error === KEY_NOT_TAKEN ? 401 : k.status
        if (!k.ok) return new Response(JSON.stringify({ error: k.error }), { status, headers: { 'content-type': 'application/json' } })
      }
    }
    return inner(input, init)
  }) as typeof fetch
}

/**
 * The console door's needs-you names an unaccepted agent item's brief title on its `raised` rows; the CLI door's
 * does not. Remote viewers get the CLI door's shape, as before the console read with its own key.
 */
export function stripRaisedTitles(text: string): string {
  try {
    const body: unknown = JSON.parse(text)
    if (!isObj(body) || !Array.isArray(body.rows)) return text
    let changed = false
    const rows = body.rows.map(r => {
      if (!isObj(r) || r.kind !== 'raised' || !('title' in r)) return r
      changed = true
      const { title: _title, ...rest } = r
      return rest
    })
    return changed ? JSON.stringify({ ...body, rows }) : text
  } catch {
    return text
  }
}
