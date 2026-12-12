// Guards for every POST route and for session cookies, so a website open in the owner's browser
// cannot make the console act for it (cross-site request forgery, DNS rebinding).
// A POST passes only when its Host is the console's own, its Origin (or, without one, its Referer)
// is the console's own, and its body is application/json that parses. See docs/security.md.
import type { IncomingMessage } from 'node:http'
import type { RemoteAccess } from './remote.ts'

/** The console's own local origins. Only these, and the remote hostname over https, may POST. */
export const LOCAL_ORIGINS: readonly string[] = ['http://127.0.0.1:5174', 'http://localhost:5174']
/** The Host headers the local origins send. */
export const LOCAL_HOSTS: readonly string[] = ['127.0.0.1:5174', 'localhost:5174']

/** Why a POST was refused: 403 for a foreign host, origin or referer, 415 for a body that is not JSON, 400 for bad JSON. */
export type PostCheck = { ok: true } | { ok: false; status: 403 | 415 | 400; error: string }

const remoteName = (remote: RemoteAccess | null | undefined): string | null => remote?.config.hostname.toLowerCase() ?? null

/** True when the Host header is exactly one of the console's own hosts: 127.0.0.1:5174, localhost:5174 or the remote hostname (port 443 or none). */
export function postHostOk(host: string | undefined, remote: RemoteAccess | null | undefined): boolean {
  if (!host) return false
  const h = host.toLowerCase()
  if (LOCAL_HOSTS.includes(h)) return true
  const name = remoteName(remote)
  return name !== null && (h === name || h === `${name}:443`)
}

/** The origins allowed to POST: the two local ones and, when remote access is on, https://<remote hostname>. */
export function allowedOrigins(remote: RemoteAccess | null | undefined): Set<string> {
  const name = remoteName(remote)
  return new Set(name ? [...LOCAL_ORIGINS, `https://${name}`] : LOCAL_ORIGINS)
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
 * must be on an allowed origin. A request with neither (not sent by a browser for a POST) passes.
 */
export function originOk(req: IncomingMessage, remote: RemoteAccess | null | undefined): boolean {
  const allowed = allowedOrigins(remote)
  const origin = req.headers.origin
  if (origin !== undefined) return allowed.has(origin.toLowerCase())
  const referer = req.headers.referer
  if (referer !== undefined) {
    const o = originOf(referer)
    return o !== null && allowed.has(o)
  }
  return true
}

/**
 * Content type check: only application/json (optionally with charset=utf-8). Form-encoded,
 * multipart, text/plain and every other type are refused. A request without a Content-Type
 * (never a cross-site form) is held to the same strict JSON parse.
 */
export function contentTypeOk(type: string | undefined): boolean {
  if (type === undefined) return true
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
export function checkPostHeaders(req: IncomingMessage, remote: RemoteAccess | null | undefined): PostCheck {
  if (!postHostOk(req.headers.host, remote)) return { ok: false, status: 403, error: 'forbidden' }
  if (!originOk(req, remote)) return { ok: false, status: 403, error: 'forbidden' }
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

/** The session cookie for this request: Secure exactly when it came for the remote hostname. */
export function sessionCookieFor(req: IncomingMessage, remote: RemoteAccess | null | undefined, name: string, value: string, maxAgeS?: number): string {
  return sessionCookie(name, value, { secure: isRemoteRequest(req, remote), maxAgeS })
}
