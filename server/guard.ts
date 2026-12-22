// Guards for every POST route and for session cookies, so a website open in the owner's browser
// cannot make the console act for it (cross-site request forgery, DNS rebinding).
// A POST passes only when its Host is the console's own, its Origin (or, without one, its Referer)
// is the console's own, and its body is application/json that parses. The console's own hosts and
// origins are built from the port it is bound to (5174 to 5199, or --port) plus 5174, where the Vite
// dev server and `vite preview` serve the page. See docs/security.md.
import type { IncomingMessage } from 'node:http'
import type { RemoteAccess } from './remote.ts'
import type { ServedUrls } from './served.ts'

/** The port the Vite dev server and `vite preview` serve on; their pages POST through it, so it is always allowed. */
export const DEV_PORT = 5174

/** The local ports whose pages may POST: the bound port (when known) and DEV_PORT. */
function localPorts(port: number | null | undefined): number[] {
  return port && port !== DEV_PORT ? [port, DEV_PORT] : [DEV_PORT]
}

/** The Host headers of the console's own local pages: 127.0.0.1:<port> and localhost:<port>, for the bound port and 5174. */
export function localHosts(port?: number | null): string[] {
  return localPorts(port).flatMap(p => [`127.0.0.1:${p}`, `localhost:${p}`])
}

/** The console's own local origins: http://127.0.0.1:<port> and http://localhost:<port>, for the bound port and 5174. */
export function localOrigins(port?: number | null): string[] {
  return localHosts(port).map(h => `http://${h}`)
}

/** Why a POST was refused: 403 for a foreign host, origin or referer, 415 for a body that is not JSON, 400 for bad JSON. */
export type PostCheck = { ok: true } | { ok: false; status: 403 | 415 | 400; error: string }

const remoteName = (remote: RemoteAccess | null | undefined): string | null => remote?.config.hostname.toLowerCase() ?? null

/**
 * True when the Host header is exactly one of the console's own hosts: 127.0.0.1 or localhost on the
 * bound port or 5174, the remote hostname (port 443 or none), or a URL the factory lists (served.ts).
 */
export function postHostOk(host: string | undefined, remote: RemoteAccess | null | undefined, port?: number | null, served?: ServedUrls | null): boolean {
  if (!host) return false
  const h = host.toLowerCase()
  if (localHosts(port).includes(h)) return true
  if (served?.byHost(h)) return true
  const name = remoteName(remote)
  return name !== null && (h === name || h === `${name}:443`)
}

/**
 * The origins allowed to POST: the local ones, https://<remote hostname> when remote access is on, and the origin of
 * each URL the factory lists.
 */
export function allowedOrigins(remote: RemoteAccess | null | undefined, port?: number | null, served?: ServedUrls | null): Set<string> {
  const name = remoteName(remote)
  const local = localOrigins(port)
  return new Set([...local, ...(name ? [`https://${name}`] : []), ...(served?.urls.map(u => u.origin) ?? [])])
}

/** The origin (scheme://host[:port]) of a URL, or null when it is not an http(s) URL. */
function originOf(url: string): string | null {
  try {
    const u = new URL(url)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : null
  } catch {
    return null
  }
}

/**
 * Origin check: the Origin header must be an allowed origin. Without an Origin header, the Referer
 * must be on an allowed origin. A request with neither is refused: browsers send at least one on the
 * console's own POSTs, and local scripts call the factory API directly, not the console. A URL the factory lists
 * (served.ts) goes with itself only: its Host with its own origin, its origin with its own Host.
 */
export function originOk(req: IncomingMessage, remote: RemoteAccess | null | undefined, port?: number | null, served?: ServedUrls | null): boolean {
  const allowed = allowedOrigins(remote, port, served)
  const o = requestOrigin(req)
  if (o === null || !allowed.has(o)) return false
  // A listed URL pairs with itself only: its Host needs its own origin, and its origin needs its own Host.
  const listedHost = served?.byHost(req.headers.host) ?? null
  const listedOrigin = served?.urls.find(u => u.origin === o) ?? null
  return listedHost === listedOrigin
}

/** The origin a POST says it came from: its Origin header, else its Referer's origin, else null. */
function requestOrigin(req: IncomingMessage): string | null {
  const origin = req.headers.origin
  if (origin !== undefined) return origin.toLowerCase()
  const referer = req.headers.referer
  return referer !== undefined ? originOf(referer) : null
}

/**
 * Content type check: only application/json (optionally with charset=utf-8). Form-encoded,
 * multipart, text/plain, a missing Content-Type and every other type are refused.
 */
export function contentTypeOk(type: string | undefined): boolean {
  if (type === undefined) return false
  const [media, ...params] = type.split(';').map(p => p.trim().toLowerCase())
  if (media !== 'application/json') return false
  return params.every(p => p === '' || p === 'charset=utf-8' || p === 'charset="utf-8"')
}

/** Strict JSON parse of a request body: valid UTF-8 and valid JSON. An empty body counts as {}. */
export function jsonBodyOk(body: Buffer): boolean {
  if (body.length === 0) return true
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(body)
  } catch {
    return false
  }
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

/** The header checks every POST must pass before its body is read: Host, Origin or Referer, Content-Type. */
export function checkPostHeaders(req: IncomingMessage, remote: RemoteAccess | null | undefined, port?: number | null, served?: ServedUrls | null): PostCheck {
  if (!postHostOk(req.headers.host, remote, port, served)) return { ok: false, status: 403, error: 'forbidden' }
  if (!originOk(req, remote, port, served)) return { ok: false, status: 403, error: 'forbidden' }
  if (!contentTypeOk(req.headers['content-type'])) return { ok: false, status: 415, error: 'content type must be application/json' }
  return { ok: true }
}

/** True when the request came for the configured remote hostname (served over https by Cloudflare). */
export function isRemoteRequest(req: IncomingMessage, remote: RemoteAccess | null | undefined): boolean {
  const host = req.headers.host
  if (!host || !remote) return false
  const name = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.split(':')[0]
  return remote.isRemoteHost(name.toLowerCase())
}

const COOKIE_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/
const COOKIE_VALUE = /^[!#$%&'()*+\-./0-9:<=>?@A-Z[\]^_`a-z{|}~]*$/

/**
 * A session cookie's Set-Cookie value: always HttpOnly, SameSite=Strict, Path=/ and no Domain;
 * Secure when served on the remote host (https). Local origins are plain http, where browsers drop
 * Secure cookies, so they get no Secure.
 */
export function sessionCookie(name: string, value: string, opts: { secure: boolean; maxAgeS?: number }): string {
  if (!COOKIE_NAME.test(name)) throw new Error('invalid cookie name')
  if (!COOKIE_VALUE.test(value)) throw new Error('invalid cookie value')
  const parts = [`${name}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Strict']
  if (opts.maxAgeS !== undefined) parts.push(`Max-Age=${Math.max(0, Math.floor(opts.maxAgeS))}`)
  if (opts.secure) parts.push('Secure')
  return parts.join('; ')
}

/** The session cookie for this request: Secure exactly when it came for the remote hostname or a listed (https) URL. */
export function sessionCookieFor(
  req: IncomingMessage, remote: RemoteAccess | null | undefined, name: string, value: string, maxAgeS?: number, served?: ServedUrls | null,
): string {
  return sessionCookie(name, value, { secure: isRemoteRequest(req, remote) || !!served?.byHost(req.headers.host), maxAgeS })
}
