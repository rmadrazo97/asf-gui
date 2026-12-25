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
/** A token with an unknown key id makes the keys be read again at once, but at most this often (key rotation). */
export const CERTS_REFETCH_MIN_MS = 60 * 1000
/** Clock skew allowed on a token's exp and nbf, in seconds. */
export const CLOCK_SKEW_S = 60
/** Access team domains all end with this. */
export const TEAM_DOMAIN_SUFFIX = '.cloudflareaccess.com'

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
  /**
   * The one Access email, of `approvedEmails`, that may sign in with GitHub, decide and act at the remote address as the
   * factory's owner (docs/security.md, "Deciding from the remote address"): `decisions.ownerEmail` in the file, with
   * `decisions.signIn: github`. Absent (no `decisions` block): the remote address is view only for everyone.
   */
  decider?: string
}

export class RemoteConfigError extends Error {}
/** The `decisions` block is not one the console knows, or cannot hold with this hostname or email: the console stops at start. */
export class RemoteDecisionsError extends RemoteConfigError {}

type Yaml = string | string[] | { [k: string]: Yaml }

/** Keys that could reach an object's prototype; refused even though maps have none. */
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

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
    const map: { [k: string]: Yaml } = Object.create(null) as { [k: string]: Yaml }
    while (i < lines.length && lines[i].indent === indent) {
      const { n, body } = lines[i]
      const m = /^([A-Za-z_][\w-]*)\s*:(.*)$/.exec(body)
      if (!m) throw new RemoteConfigError(`line ${n}: expected "key: value"`)
      if (FORBIDDEN_KEYS.has(m[1])) throw new RemoteConfigError(`line ${n}: key "${m[1]}" is not allowed`)
      i++
      const rest = m[2].trim()
      if (rest && !rest.startsWith('#')) map[m[1]] = scalar(rest)
      else if (i < lines.length && lines[i].indent > indent) map[m[1]] = block(lines[i].indent)
      else map[m[1]] = ''
    }
    return map
  }
  const root = lines.length ? block(lines[0].indent) : Object.create(null) as { [k: string]: Yaml }
  if (i < lines.length) throw new RemoteConfigError(`line ${lines[i].n}: unexpected indentation`)
  if (Array.isArray(root) || typeof root === 'string') throw new RemoteConfigError('expected a map at the top level')
  return root
}

const str = (v: Yaml | undefined): string | null => typeof v === 'string' && v ? v : null

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/
const DNS_NAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/

/**
 * `decisions`: null without the block, else the owner's Access email. The block holds exactly `signIn: github` and
 * `ownerEmail`, one of approvedEmails, with a hostname that is a public DNS name; anything else is an error.
 */
function deciderOf(y: { [k: string]: Yaml }, hostname: string | undefined): string | null {
  if (!('decisions' in y)) return null
  const d = y.decisions
  if (typeof d !== 'object' || Array.isArray(d)) throw new RemoteDecisionsError('decisions must be a block with signIn: github and ownerEmail; leave it out to turn it off')
  const unknown = Object.keys(d).find(k => k !== 'signIn' && k !== 'ownerEmail')
  if (unknown !== undefined) throw new RemoteDecisionsError(`decisions holds signIn and ownerEmail only, not ${unknown}`)
  if (d.signIn !== 'github') throw new RemoteDecisionsError('decisions.signIn must be github')
  const email = str(d.ownerEmail)?.toLowerCase()
  if (!email || !Array.isArray(y.approvedEmails) || !y.approvedEmails.some(e => e.toLowerCase() === email)) {
    throw new RemoteDecisionsError('decisions.ownerEmail must be one of approvedEmails')
  }
  // The sign-in callback and the Origin check are built from this name, so it is never this computer's own.
  if (hostname && (!DNS_NAME.test(hostname) || IPV4.test(hostname) || hostname.endsWith('.localhost'))) {
    throw new RemoteDecisionsError('decisions needs a public host name in hostname')
  }
  return email
}

/** Checks remote.yaml's content: hostname, access.teamDomain, access.aud and approvedEmails are all required; the decisions block is not. */
export function parseRemoteConfig(text: string): RemoteConfig {
  const y = parseSimpleYaml(text)
  const hostname = str(y.hostname)?.toLowerCase()
  const decider = deciderOf(y, hostname)
  const access: { [k: string]: Yaml } = y.access && typeof y.access === 'object' && !Array.isArray(y.access) ? y.access : Object.create(null)
  const teamDomain = str(access.teamDomain)?.toLowerCase().replace(/^https:\/\//, '').replace(/\/+$/, '')
  const aud = str(access.aud)
  const emails = Array.isArray(y.approvedEmails) ? y.approvedEmails.map(e => e.trim().toLowerCase()).filter(Boolean) : []
  if (!hostname || !/^[a-z0-9.-]+$/.test(hostname)) throw new RemoteConfigError('hostname is missing or not a host name')
  if (!teamDomain || !/^[a-z0-9.-]+$/.test(teamDomain)) throw new RemoteConfigError('access.teamDomain is missing or not a host name')
  if (!teamDomain.endsWith(TEAM_DOMAIN_SUFFIX) || teamDomain.length <= TEAM_DOMAIN_SUFFIX.length) {
    throw new RemoteConfigError(`access.teamDomain must be a Cloudflare Access team domain (<team>${TEAM_DOMAIN_SUFFIX})`)
  }
  if (!aud) throw new RemoteConfigError('access.aud is missing')
  if (!emails.length) throw new RemoteConfigError('approvedEmails is missing or empty')
  return { hostname, access: { teamDomain, aud }, approvedEmails: emails, ...(decider ? { decider } : {}) }
}

const KNOWN_KEYS = ['hostname', 'access', 'approvedEmails', 'decisions']

/**
 * Reads remote.yaml; null when the file is absent (remote access off). Throws RemoteConfigError when it is invalid. Top-level
 * keys it does not know are ignored, and named in one warning: a misspelt `decisions` leaves remote decisions off.
 */
export async function loadRemoteConfig(path: string, warn: (line: string) => void = () => {}): Promise<RemoteConfig | null> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw new RemoteConfigError(`cannot read ${path}`)
  }
  // Whoever wrote a `decisions` line meant it: a mistake anywhere in that file stops the start, not only in the block.
  const meant = /^\s*["']?decisions["']?\s*:/m.test(text)
  try {
    const config = parseRemoteConfig(text)
    if (meant && !config.decider) throw new RemoteConfigError('decisions must be a top-level key, at the start of its line')
    const unknown = Object.keys(parseSimpleYaml(text)).filter(k => !KNOWN_KEYS.includes(k))
    if (unknown.length) warn(`asf-gui: ${path}: ignored, not known: ${unknown.join(', ')} (known: ${KNOWN_KEYS.join(', ')})`)
    return config
  } catch (e) {
    const Problem = meant ? RemoteDecisionsError : RemoteConfigError
    throw new Problem(`${path}: ${e instanceof Error ? e.message : String(e)}`)
  }
}

/**
 * Remote access for the console at startup: on when the file exists and is valid, off (null) when it
 * is absent. An invalid file is warned about and also leaves remote access off, except one with a `decisions`
 * line: that is thrown (RemoteDecisionsError), so the console stops rather than guess.
 */
export async function loadRemoteAccess(path: string, warn: (line: string) => void, opts: RemoteAccessOptions = {}): Promise<RemoteAccess | null> {
  try {
    const config = await loadRemoteConfig(path, warn)
    return config ? createRemoteAccess(config, opts) : null
  } catch (e) {
    if (!(e instanceof RemoteConfigError) || e instanceof RemoteDecisionsError) throw e
    warn(`asf-gui: ${e.message}; remote access is off`)
    return null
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

/**
 * Verifies Cloudflare Access tokens for one config. Signing keys are fetched once and cached for
 * CERTS_TTL_MS; a token with an unknown key id reads them again at once, at most every CERTS_REFETCH_MIN_MS.
 */
export function createRemoteAccess(config: RemoteConfig, opts: RemoteAccessOptions = {}): RemoteAccess {
  const now = opts.now ?? Date.now
  const approved = new Set(config.approvedEmails.map(e => e.toLowerCase()))
  const iss = issuer(config.access.teamDomain)
  let cache: { at: number; keys: Promise<Map<string, KeyObject>> } | null = null
  let lastRefetch = -Infinity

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

  const keys = (force = false): Promise<Map<string, KeyObject>> => {
    if (force || !cache || now() - cache.at >= CERTS_TTL_MS) {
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
        // An unknown kid may mean Access rotated its keys: read them again once, rate-limited.
        if (!key && now() - lastRefetch >= CERTS_REFETCH_MIN_MS) {
          lastRefetch = now()
          key = (await keys(true)).get(header.kid)
        }
      } catch {
        return null
      }
      if (!key) return null
      if (!verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, sig)) return null
      const aud = claims.aud
      if (!(aud === config.access.aud || (Array.isArray(aud) && aud.includes(config.access.aud)))) return null
      if (claims.iss !== iss) return null
      const t = now() / 1000
      if (typeof claims.exp !== 'number' || claims.exp <= t - CLOCK_SKEW_S) return null
      if (claims.nbf !== undefined && (typeof claims.nbf !== 'number' || claims.nbf > t + CLOCK_SKEW_S)) return null
      const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : null
      return email && approved.has(email) ? email : null
    },
  }
}
