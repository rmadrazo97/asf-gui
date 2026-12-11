// Remote access through a Cloudflare Tunnel guarded by Cloudflare Access. The console still binds
// loopback only; cloudflared forwards requests for one public hostname to it. Such a request is
// served only when it carries a Cf-Access-Jwt-Assertion that verifies against the Access team's
// signing keys, has the configured aud and iss, is unexpired, and names an approved email.
// The config lives in .factory/console/remote.yaml; when it is missing, remote access stays off.
import { createPublicKey, verify, type JsonWebKey, type KeyObject } from 'node:crypto'
import { readFile } from 'node:fs/promises'

export const JWT_HEADER = 'cf-access-jwt-assertion'
/** How long fetched Access signing keys are reused before they are read again. */
export const CERTS_TTL_MS = 60 * 60 * 1000

export interface RemoteConfig {
  /** Public hostname served through the tunnel, e.g. console.example.com. */
  hostname: string
  access: {
    /** Access team domain, e.g. myteam.cloudflareaccess.com (no scheme). */
    teamDomain: string
    /** Access application audience (aud) tag. */
    aud: string
  }
  /** Emails allowed in, lower-cased. Must match the Access policy's allow list. */
  approvedEmails: string[]
}

export class RemoteConfigError extends Error {}

type Yaml = string | string[] | { [k: string]: Yaml }

function scalar(raw: string): string {
  let v = raw.trim()
  if ((v.startsWith('"') && v.endsWith('"') && v.length >= 2) || (v.startsWith("'") && v.endsWith("'") && v.length >= 2)) return v.slice(1, -1)
  const hash = v.search(/\s#/)
  if (hash >= 0) v = v.slice(0, hash).trim()
  return v
}

/** Reads the small YAML subset remote.yaml uses: maps by indentation, `- item` lists, comments, quoted scalars. */
export function parseSimpleYaml(text: string): { [k: string]: Yaml } {
  const lines = text.split(/\r?\n/)
    .map((l, i) => ({ n: i + 1, indent: l.length - l.trimStart().length, body: l.trim() }))
    .filter(l => l.body && !l.body.startsWith('#'))
  let i = 0
  const block = (indent: number): Yaml => {
    if (lines[i]?.body.startsWith('- ') || lines[i]?.body === '-') {
      const list: string[] = []
      while (i < lines.length && lines[i].indent === indent && lines[i].body.startsWith('-')) {
        list.push(scalar(lines[i].body.slice(1)))
        i++
      }
      return list
    }
    const map: { [k: string]: Yaml } = {}
    while (i < lines.length && lines[i].indent === indent) {
      const { n, body } = lines[i]
      const m = /^([A-Za-z_][\w-]*)\s*:(.*)$/.exec(body)
      if (!m) throw new RemoteConfigError(`line ${n}: expected "key: value"`)
      i++
      const rest = m[2].trim()
      if (rest && !rest.startsWith('#')) map[m[1]] = scalar(rest)
      else if (i < lines.length && lines[i].indent > indent) map[m[1]] = block(lines[i].indent)
      else map[m[1]] = ''
    }
    return map
  }
  const root = lines.length ? block(lines[0].indent) : {}
  if (i < lines.length) throw new RemoteConfigError(`line ${lines[i].n}: unexpected indentation`)
  if (Array.isArray(root) || typeof root === 'string') throw new RemoteConfigError('expected a map at the top level')
  return root
}

const str = (v: Yaml | undefined): string | null => typeof v === 'string' && v ? v : null

/** Checks remote.yaml's content: hostname, access.teamDomain, access.aud and approvedEmails are all required. */
export function parseRemoteConfig(text: string): RemoteConfig {
  const y = parseSimpleYaml(text)
  const hostname = str(y.hostname)?.toLowerCase()
  const access = y.access && typeof y.access === 'object' && !Array.isArray(y.access) ? y.access : {}
  const teamDomain = str(access.teamDomain)?.toLowerCase().replace(/^https:\/\//, '').replace(/\/+$/, '')
  const aud = str(access.aud)
  const emails = Array.isArray(y.approvedEmails) ? y.approvedEmails.map(e => e.trim().toLowerCase()).filter(Boolean) : []
  if (!hostname || !/^[a-z0-9.-]+$/.test(hostname)) throw new RemoteConfigError('hostname is missing or not a host name')
  if (!teamDomain || !/^[a-z0-9.-]+$/.test(teamDomain)) throw new RemoteConfigError('access.teamDomain is missing or not a host name')
  if (!aud) throw new RemoteConfigError('access.aud is missing')
  if (!emails.length) throw new RemoteConfigError('approvedEmails is missing or empty')
  return { hostname, access: { teamDomain, aud }, approvedEmails: emails }
}

/** Reads remote.yaml; null when the file is absent (remote access off). Throws RemoteConfigError when it is invalid. */
export async function loadRemoteConfig(path: string): Promise<RemoteConfig | null> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw new RemoteConfigError(`cannot read ${path}`)
  }
  try {
    return parseRemoteConfig(text)
  } catch (e) {
    throw new RemoteConfigError(`${path}: ${e instanceof Error ? e.message : String(e)}`)
  }
}

export const certsUrl = (teamDomain: string) => `https://${teamDomain}/cdn-cgi/access/certs`
export const issuer = (teamDomain: string) => `https://${teamDomain}`

const b64url = (s: string): Buffer | null => /^[A-Za-z0-9_-]*$/.test(s) ? Buffer.from(s, 'base64url') : null

function json(buf: Buffer | null): Record<string, unknown> | null {
  if (!buf) return null
  try {
    const v: unknown = JSON.parse(buf.toString('utf8'))
    return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null
  } catch {
    return null
  }
}

export interface RemoteAccess {
  readonly config: RemoteConfig
  /** True when the Host header names the configured remote hostname (any port). */
  isRemoteHost(hostName: string): boolean
  /** The approved email in a valid token, or null for any invalid, expired, foreign or unlisted one. Never throws. */
  verify(token: string | undefined): Promise<string | null>
}

export interface RemoteAccessOptions {
  /** HTTP client for the certs endpoint; tests pass a stub. */
  fetch?: typeof fetch
  /** Clock in ms; tests pass a fixed one. */
  now?: () => number
}

/** Verifies Cloudflare Access tokens for one config. Signing keys are fetched once and cached for CERTS_TTL_MS. */
export function createRemoteAccess(config: RemoteConfig, opts: RemoteAccessOptions = {}): RemoteAccess {
  const now = opts.now ?? Date.now
  const approved = new Set(config.approvedEmails.map(e => e.toLowerCase()))
  const iss = issuer(config.access.teamDomain)
  let cache: { at: number; keys: Promise<Map<string, KeyObject>> } | null = null

  const loadKeys = async (): Promise<Map<string, KeyObject>> => {
    const res = await (opts.fetch ?? fetch)(certsUrl(config.access.teamDomain), {
      headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10_000), redirect: 'error',
    })
    if (!res.ok) throw new Error(`certs ${res.status}`)
    const body = await res.json() as { keys?: unknown }
    const keys = new Map<string, KeyObject>()
    for (const k of Array.isArray(body.keys) ? body.keys as (JsonWebKey & { kid?: unknown })[] : []) {
      if (typeof k?.kid !== 'string' || k.kty !== 'RSA') continue
      try { keys.set(k.kid, createPublicKey({ key: k, format: 'jwk' })) } catch { /* skip a bad key */ }
    }
    return keys
  }

  const keys = (): Promise<Map<string, KeyObject>> => {
    if (!cache || now() - cache.at >= CERTS_TTL_MS) {
      const entry = { at: now(), keys: loadKeys() }
      // A failed read is not kept: the next request tries again.
      entry.keys.catch(() => { if (cache === entry) cache = null })
      cache = entry
    }
    return cache.keys
  }

  return {
    config,
    isRemoteHost: name => name.toLowerCase() === config.hostname,
    async verify(token) {
      if (!token) return null
      const parts = token.split('.')
      if (parts.length !== 3) return null
      const header = json(b64url(parts[0]))
      const claims = json(b64url(parts[1]))
      const sig = b64url(parts[2])
      if (!header || !claims || !sig?.length) return null
      if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null
      let key: KeyObject | undefined
      try {
        key = (await keys()).get(header.kid)
      } catch {
        return null
      }
      if (!key) return null
      if (!verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, sig)) return null
      const aud = claims.aud
      if (!(aud === config.access.aud || (Array.isArray(aud) && aud.includes(config.access.aud)))) return null
      if (claims.iss !== iss) return null
      const t = now() / 1000
      if (typeof claims.exp !== 'number' || claims.exp <= t) return null
      if (claims.nbf !== undefined && (typeof claims.nbf !== 'number' || claims.nbf > t)) return null
      const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : null
      return email && approved.has(email) ? email : null
    },
  }
}
