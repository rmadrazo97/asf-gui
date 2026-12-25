// Guards for every POST route and for session cookies, so a website open in the owner's browser
// cannot make the console act for it (cross-site request forgery, DNS rebinding).
// A POST passes only when its Host is the console's own, its Origin (or, without one, its Referer)
// is the console's own, and its body is application/json that parses. The console's own hosts and
// origins are built from the port it is bound to (5174 to 5199, or --port) plus 5174, where the Vite
// dev server and `vite preview` serve the page. See docs/security.md.
import type { IncomingMessage } from 'node:http'
import { JWT_HEADER, type RemoteAccess } from './remote.ts'
import { awayRedirectUri } from './signin-web.ts'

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
 * bound port or 5174, or the remote hostname (port 443 or none).
 */
export function postHostOk(host: string | undefined, remote: RemoteAccess | null | undefined, port?: number | null): boolean {
  if (!host) return false
  const h = host.toLowerCase()
  if (localHosts(port).includes(h)) return true
  const name = remoteName(remote)
  return name !== null && (h === name || h === `${name}:443`)
}

/** The origins allowed to POST: the local ones and, when remote access is on, https://<remote hostname>. */
export function allowedOrigins(remote: RemoteAccess | null | undefined, port?: number | null): Set<string> {
  const name = remoteName(remote)
  const local = localOrigins(port)
  return new Set(name ? [...local, `https://${name}`] : local)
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
 * console's own POSTs, and local scripts call the factory API directly, not the console.
 */
export function originOk(req: IncomingMessage, remote: RemoteAccess | null | undefined, port?: number | null): boolean {
  const allowed = allowedOrigins(remote, port)
  const origin = req.headers.origin
  if (origin !== undefined) return allowed.has(origin.toLowerCase())
  const referer = req.headers.referer
  if (referer !== undefined) {
    const o = originOf(referer)
    return o !== null && allowed.has(o)
  }
  return false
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

/**
 * Strict JSON parse of a request body: valid UTF-8 and valid JSON. An empty body counts as {}. A byte-order mark is kept,
 * so it is not JSON here either: the routes read the body without dropping it, and the factory might drop it.
 */
export function jsonBodyOk(body: Buffer): boolean {
  if (body.length === 0) return true
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body)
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

// The headers this server takes one value of. Node keeps the first Host line and drops the rest, without a word.
const SINGLE = ['host', 'origin', 'referer', 'content-type', JWT_HEADER]
// Headers any other tunnel or proxy adds; cf-* is always checked (proxy.ts viaCloudflare).
const PROXIED = /^(?:forwarded|via|x-real-ip|x-forwarded-.+)$/

/** With remote decisions on: true when a header this server relies on came more than once. Such a request is refused before anything else. */
export const repeatsHeader = (req: IncomingMessage, remote: RemoteAccess | null | undefined): boolean =>
  !!remote?.config.decider && SINGLE.some(name => (req.headersDistinct[name]?.length ?? 0) > 1)

/** With remote decisions on: true when some proxy or tunnel passed this request on, so its loopback Host does not make it local. */
export const viaProxy = (req: IncomingMessage, remote: RemoteAccess | null | undefined): boolean =>
  !!remote?.config.decider && Object.keys(req.headers).some(name => PROXIED.test(name))

/**
 * With remote decisions on, a POST's Origin (or Referer) must be its own Host's: the remote hostname's https origin with
 * the remote Host, a local one with a local Host. Off, any allowed origin goes with any allowed Host, as before.
 */
function paired(req: IncomingMessage, remote: RemoteAccess | null | undefined): boolean {
  if (!remote?.config.decider) return true
  const from = req.headers.origin?.toLowerCase() ?? originOf(req.headers.referer ?? '')
  return (from === `https://${remoteName(remote)}`) === isRemoteRequest(req, remote)
}

/** The header checks every POST must pass before its body is read: Host, Origin or Referer, Content-Type. */
export function checkPostHeaders(req: IncomingMessage, remote: RemoteAccess | null | undefined, port?: number | null): PostCheck {
  if (!postHostOk(req.headers.host, remote, port)) return { ok: false, status: 403, error: 'forbidden' }
  if (!originOk(req, remote, port) || !paired(req, remote)) return { ok: false, status: 403, error: 'forbidden' }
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

/** The owner's Access email at the remote address, who may sign in with GitHub there, and the sign-in's callback. */
export interface Away { email: string; redirect: string }
/** Where a request comes from: this computer, the remote address with sign-in (`Away`), or `remote`, which is view only. */
export type Place = 'local' | 'remote' | Away

/**
 * The remote person who may sign in, decide and act on this request, or null: view only, as every remote request was.
 * All of these hold: a `decisions` block in remote.yaml; `email`, from the Access token verified on this very
 * request (proxy.ts hostOk), is the `ownerEmail` it names; a Host that is exactly the configured hostname, with no port, so a loopback Host with a
 * cf-* header is never one; and on a POST, that hostname's own https Origin header (checkPostHeaders alone also takes
 * the local origins, and a Referer).
 */
export function awayOf(req: IncomingMessage, remote: RemoteAccess | null | undefined, email: string | null): Away | null {
  if (!remote || !email || email !== remote.config.decider) return null
  const name = remote.config.hostname.toLowerCase()
  if (req.headers.host?.toLowerCase() !== name) return null
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin?.toLowerCase() !== `https://${name}`) return null
  return { email, redirect: awayRedirectUri(name) }
}

/** Counts uses per key and clock minute: false once `max` are used. Callers use fixed names or verified emails as keys, so it stays small. */
export function createBudget(): (key: string, max: number) => boolean {
  const used = new Map<string, { minute: number; n: number }>()
  return (key, max) => {
    const minute = Math.floor(Date.now() / 60_000)
    const u = used.get(key)
    if (!u || u.minute !== minute) { used.set(key, { minute, n: 1 }); return max > 0 }
    if (u.n >= max) return false
    u.n++
    return true
  }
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
