// An item's visuals (the visual pack's mocks and flows), forwarded with GET on this computer only:
// `GET /v1/items/<KEY>/visuals` (the list, without bodies) and `GET /v1/items/<KEY>/visuals/<name>`
// (one raw body, for `<iframe sandbox="">`). Unlike the JSON forward in proxy.ts, this one sets its
// own response headers from a fixed list and never passes an upstream header on. It sends the console
// key and the signed-in person's GitHub token, never the read key; remote requests get nothing.
// See docs/security.md (Mocks).
import type { IncomingMessage, ServerResponse } from 'node:http'
import { ENDED_ANSWER, redactSecrets, signInAnswer, USER_TOKEN_HEADER, type Reader } from './decide.ts'

/** The factory's work item key (WORK_ITEM_KEY_RE in @asf/api). */
export const VISUAL_KEY_RE = /^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,9}$/
/** A visual's name (VISUAL_NAME_RE in @asf/api). */
export const VISUAL_NAME_RE = /^[a-z0-9][a-z0-9-]{0,39}$/
/** Names the visuals routes never serve: `explain` is the explainer record's (RESERVED_VISUAL_NAMES). */
export const RESERVED_VISUAL_NAMES: readonly string[] = ['explain']
/** The two routes; the key and name are checked against the patterns above before anything is forwarded. */
export const VISUALS_PATH = /^\/v1\/items\/([^/]+)\/visuals(?:\/([^/]+))?$/

/** The factory's visual CSP (VISUAL_HTML_CSP in @asf/api): no script, fetch, form or base, and a sandbox. */
export const FACTORY_VISUAL_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; sandbox"
/** What the console sends with a raw visual: the factory's CSP, framed by the console only. */
export const VISUAL_CSP = `${FACTORY_VISUAL_CSP}; frame-ancestors 'self'`
/** Every header of a raw visual answer. No upstream header is passed on. */
export const VISUAL_RAW_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  'content-security-policy': VISUAL_CSP,
  'x-content-type-options': 'nosniff',
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin',
})
const JSON_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  'content-type': 'application/json',
  'x-content-type-options': 'nosniff',
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin',
})

/** Largest raw body read from the factory: an HTML mock is at most 60 KiB (VISUAL_LIMITS.htmlBytes). */
export const RAW_MAX_BYTES = 64 * 1024
/** Largest list read from the factory: 6 visuals of up to 60 KiB each, JSON-escaped. */
export const LIST_MAX_BYTES = 1024 * 1024
/** Largest error answer read from the factory. */
export const ERROR_MAX_BYTES = 16 * 1024
export const VISUALS_TIMEOUT_MS = 10_000
/** At most this many entries come back in the list (VISUAL_LIMITS.perItem). */
export const MAX_VISUALS = 6
export const VISUALS_REMOTE_REFUSED = 'mocks are only shown on this computer'

const KINDS = new Set(['html', 'mermaid'])
const STEP_KINDS = new Set(['triage', 'spec', 'verify'])
const RAW_TYPES: Readonly<Record<string, string>> = { html: 'text/html; charset=utf-8', mermaid: 'text/plain; charset=utf-8' }

export interface VisualsOptions {
  /** Console key; null keeps the routes off (the read key is never used for them). */
  consoleToken: string | null
  upstream: string
  fetch: typeof fetch
  /** Who this (local) request reads as: the signed-in person whatever the switch says, or nobody. */
  reader: (req: IncomingMessage) => Promise<Reader>
  /** Every secret the server holds now, redacted from any body sent to the browser. */
  secrets: () => readonly string[]
}

/** One list entry as the console passes it on: the factory's fields without `body`. */
export interface VisualEntry { name: string; kind: string; stepKind: string; bytes: number; createdAt: string }

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)

/**
 * The factory's list answer for `key`, rebuilt field by field without `body`; null when it is not one.
 * Entries of an unknown kind (the explainer record) are left out.
 */
export function visualsList(b: unknown, key: string): { key: string; visuals: VisualEntry[] } | null {
  if (!isObj(b) || b.key !== key || !Array.isArray(b.visuals) || b.visuals.length > MAX_VISUALS) return null
  const visuals: VisualEntry[] = []
  for (const v of b.visuals) {
    if (!isObj(v)) return null
    const { name, kind, stepKind, bytes, createdAt } = v
    if (typeof name !== 'string' || !VISUAL_NAME_RE.test(name) || typeof kind !== 'string' || typeof stepKind !== 'string'
      || !STEP_KINDS.has(stepKind) || typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes <= 0
      || typeof createdAt !== 'string' || createdAt.length > 64) return null
    if (!KINDS.has(kind) || RESERVED_VISUAL_NAMES.includes(name)) continue
    visuals.push({ name, kind, stepKind, bytes, createdAt })
  }
  return { key, visuals }
}

/** Reads at most `max` bytes of a body; null when it is longer (the rest is cancelled). */
async function readCapped(r: Response, max: number): Promise<Buffer | null> {
  if (!r.body) return Buffer.alloc(0)
  const reader = r.body.getReader()
  const chunks: Buffer[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks)
}

function json(res: ServerResponse, status: number, body: unknown): number {
  res.writeHead(status, JSON_HEADERS)
  res.end(JSON.stringify(body))
  return status
}

export interface Visuals {
  /** Answers a visuals route; null when the path and method are not one. */
  handle(req: IncomingMessage, res: ServerResponse, pathname: string, method: string, local: boolean): Promise<number> | null
}

export function createVisuals(opts: VisualsOptions): Visuals {
  async function serve(req: IncomingMessage, res: ServerResponse, key: string, name: string | null, local: boolean): Promise<number> {
    // Checks, in order: remote 403, key or name 400, console key 503, the person 401 or 422; nothing is forwarded before all pass.
    if (!local) return json(res, 403, { error: VISUALS_REMOTE_REFUSED })
    if (!VISUAL_KEY_RE.test(key)) return json(res, 400, { error: 'invalid key' })
    if (name !== null && (!VISUAL_NAME_RE.test(name) || RESERVED_VISUAL_NAMES.includes(name))) return json(res, 400, { error: 'invalid name' })
    const consoleToken = opts.consoleToken
    if (!consoleToken) return json(res, 503, { error: 'no console API key on this machine' })
    const who = await opts.reader(req)
    if (who.ended) return json(res, 401, ENDED_ANSWER)
    // access.fromGitHub on: nothing is read with no person.
    if (who.on && !who.person) return json(res, 422, signInAnswer('sign in on this computer to see this mock'))
    const person = who.person
    const path = `/v1/items/${key}/visuals${name === null ? '' : `/${name}`}`

    const gone = new AbortController()
    const onClose = () => { if (!res.writableEnded) gone.abort() }
    res.once('close', onClose)
    try {
      let r: Response
      try {
        r = await opts.fetch(`${opts.upstream}${path}`, {
          method: 'GET',
          headers: {
            accept: name === null ? 'application/json' : 'text/html, text/plain',
            authorization: `Bearer ${consoleToken}`,
            ...(person ? { [USER_TOKEN_HEADER]: person } : {}),
          },
          signal: AbortSignal.any([AbortSignal.timeout(VISUALS_TIMEOUT_MS), gone.signal]),
          redirect: 'error',
        })
      } catch {
        if (gone.signal.aborted) return 499
        return json(res, 502, { error: 'factory unreachable' })
      }
      const secrets = [consoleToken, ...(person ? [person] : []), ...opts.secrets()]
      const clean = (text: string) => redactSecrets(text, secrets)

      if (r.status !== 200) {
        // The factory's error answer, JSON only, redacted; anything else becomes a plain error.
        const raw = await readCapped(r, ERROR_MAX_BYTES).catch(() => null)
        let body: unknown = null
        try { body = raw ? JSON.parse(raw.toString('utf8')) : null } catch { body = null }
        const status = r.status >= 400 && r.status <= 599 ? r.status : 502
        return json(res, status, isObj(body) ? JSON.parse(clean(JSON.stringify(body))) as unknown : { error: 'factory error' })
      }

      if (name === null) {
        const raw = await readCapped(r, LIST_MAX_BYTES).catch(() => null)
        if (!raw) return json(res, 502, { error: 'factory answer too large' })
        let body: unknown = null
        try { body = JSON.parse(raw.toString('utf8')) } catch { body = null }
        const list = visualsList(body, key)
        if (!list) return json(res, 502, { error: 'malformed factory answer' })
        return json(res, 200, JSON.parse(clean(JSON.stringify(list))) as unknown)
      }

      const type = (r.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
      const kind = type === 'text/html' ? 'html' : type === 'text/plain' ? 'mermaid' : null
      if (!kind) {
        await r.body?.cancel().catch(() => {})
        return json(res, 502, { error: 'unexpected factory answer' })
      }
      const raw = await readCapped(r, RAW_MAX_BYTES).catch(() => null)
      if (!raw) return json(res, 502, { error: 'factory answer too large' })
      res.writeHead(200, { ...VISUAL_RAW_HEADERS, 'content-type': RAW_TYPES[kind] })
      res.end(clean(raw.toString('utf8')))
      return 200
    } finally {
      res.off('close', onClose)
    }
  }

  return {
    handle(req, res, pathname, method, local) {
      if (method !== 'GET') return null
      const m = VISUALS_PATH.exec(pathname)
      if (!m) return null
      return serve(req, res, m[1], m[2] ?? null, local)
    },
  }
}
