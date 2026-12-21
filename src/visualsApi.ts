// An item's visuals as the console server forwards them (server/visuals.ts, docs/security.md "Mocks"): the list
// without bodies at GET /v1/items/<KEY>/visuals, and one raw body at GET /v1/items/<KEY>/visuals/<name>. An HTML
// mock is only ever shown by URL in `<iframe sandbox="">`, so the console's CSP for visuals applies to it; a Mermaid
// flow is read as text and shown as text. On the remote address, and without a console key, there is nothing to show.
import { useEffect, useState } from 'react'

/** One list entry, as server/visuals.ts rebuilds it (`VisualEntry`). */
export interface VisualEntry { name: string; kind: 'html' | 'mermaid'; stepKind: 'triage' | 'spec' | 'verify'; bytes: number; createdAt: string }

/**
 * Whether the factory's `request` takes a design (request.design, factory NP-D1, vendored at d230686f). From that
 * commit on the name `design` is reserved (RESERVED_VISUAL_NAMES), so no agent visual can take it and a `design` entry
 * is the person's own; before it, an agent could write one, and it would be shown as a proposal. visualsApi.test.ts
 * keeps this equal to the vendored schemas.
 */
export const REQUEST_TAKES_DESIGN = true
/** The reserved name the person's design is stored under (DESIGN_VISUAL_NAME, NP-D1). */
export const DESIGN_NAME = 'design'
/** The factory keeps a design, like other run text, for 30 days (TEXT_TTL_DAYS); then the route answers not-found. */
export const DESIGN_KEPT_DAYS = 30

/** Whether a design stored at `createdAt` is past the days the factory keeps it. An unreadable date is not. */
export function designExpired(createdAt: string, now: number): boolean {
  const t = Date.parse(createdAt)
  return Number.isFinite(t) && now - t > DESIGN_KEPT_DAYS * 24 * 60 * 60 * 1000
}

const NAME_RE = /^[a-z0-9][a-z0-9-]{0,39}$/
const KEY_RE = /^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,9}$/
const KINDS = new Set(['html', 'mermaid'])
const STEPS = new Set(['triage', 'spec', 'verify'])

/** The URL of one raw visual, or null when the key or name is not one the console server forwards. */
export function visualUrl(key: string, name: string): string | null {
  return KEY_RE.test(key) && NAME_RE.test(name) && name !== 'explain' ? `/v1/items/${key}/visuals/${name}` : null
}

/** The list answer's entries for `key`, field by field; null when the answer is not one. */
export function parseVisuals(body: unknown, key: string): VisualEntry[] | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const b = body as { key?: unknown; visuals?: unknown }
  if (b.key !== key || !Array.isArray(b.visuals)) return null
  const out: VisualEntry[] = []
  for (const v of b.visuals as unknown[]) {
    if (!v || typeof v !== 'object') continue
    const { name, kind, stepKind, bytes, createdAt } = v as Record<string, unknown>
    if (typeof name !== 'string' || !NAME_RE.test(name) || name === 'explain' || typeof kind !== 'string' || !KINDS.has(kind)
      || typeof stepKind !== 'string' || !STEPS.has(stepKind) || typeof bytes !== 'number' || typeof createdAt !== 'string') continue
    out.push({ name, kind: kind as VisualEntry['kind'], stepKind: stepKind as VisualEntry['stepKind'], bytes, createdAt })
  }
  return out
}

/**
 * The person's design (only once the factory's request takes one) and the agent's proposals: HTML mocks and Mermaid
 * flows. A `design` entry before then is an agent's.
 */
export function splitVisuals(list: readonly VisualEntry[], takesDesign = REQUEST_TAKES_DESIGN): { design: VisualEntry | null; mocks: VisualEntry[]; flows: VisualEntry[] } {
  const design = takesDesign ? list.find(v => v.name === DESIGN_NAME && v.kind === 'html') ?? null : null
  const rest = list.filter(v => v !== design)
  return { design, mocks: rest.filter(v => v.kind === 'html'), flows: rest.filter(v => v.kind === 'mermaid') }
}

/**
 * `ok`: the list (maybe empty). `none`: no visuals are served for this item (404: the visual pack is not pinned, or no
 * such item). `local-only`: the remote address (403). `off`: no console key on this computer (503).
 * `unavailable`: anything else.
 */
export type VisualsState =
  | { state: 'loading' } | { state: 'ok'; visuals: VisualEntry[] } | { state: 'none' } | { state: 'local-only' } | { state: 'off' } | { state: 'unavailable' }

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>

/** Reads the list once. Never throws. */
export async function fetchVisuals(key: string, f: Fetch, signal?: AbortSignal): Promise<VisualsState> {
  if (!KEY_RE.test(key)) return { state: 'unavailable' }
  try {
    const res = await f(`/v1/items/${key}/visuals`, { method: 'GET', headers: { accept: 'application/json' }, signal })
    if (res.status === 404) return { state: 'none' }
    if (res.status === 403) return { state: 'local-only' }
    if (res.status === 503) return { state: 'off' }
    if (!res.ok) return { state: 'unavailable' }
    const list = parseVisuals(await res.json(), key)
    return list ? { state: 'ok', visuals: list } : { state: 'unavailable' }
  } catch {
    return { state: 'unavailable' }
  }
}

/** Reads one Mermaid flow's text; null when it could not be read. Never throws. */
export async function fetchFlowText(key: string, name: string, f: Fetch, signal?: AbortSignal): Promise<string | null> {
  const url = visualUrl(key, name)
  if (!url) return null
  try {
    const res = await f(url, { method: 'GET', headers: { accept: 'text/plain' }, signal })
    const type = res.headers.get('content-type') ?? ''
    return res.ok && type.startsWith('text/plain') ? await res.text() : null
  } catch {
    return null
  }
}

/**
 * Whether one HTML visual can be read now: a 200 answered as text/html. A frame shows the body only then, so a
 * visual that expired, a restart or a sign-out never shows the server's error JSON under the mock's label. The body
 * is not read here; the frame loads it by URL. Never throws.
 */
export async function probeVisual(url: string, f: Fetch, signal?: AbortSignal): Promise<boolean> {
  return (await probeVisualState(url, f, signal)) === 'ok'
}

/** Like probeVisual, but tells not found (404: the factory no longer has it) apart from any other failed read. */
export async function probeVisualState(url: string, f: Fetch, signal?: AbortSignal): Promise<'ok' | 'gone' | 'error'> {
  try {
    const res = await f(url, { method: 'GET', headers: { accept: 'text/html' }, signal })
    const ok = res.ok && (res.headers.get('content-type') ?? '').startsWith('text/html')
    void res.body?.cancel().catch(() => {})
    return ok ? 'ok' : res.status === 404 ? 'gone' : 'error'
  } catch {
    return 'error'
  }
}

/** The browser's fetch, as one stable function (a hook's dependency). */
export const defaultFetch: Fetch = (i, init) => fetch(i, init)

/** The open item's visuals list, read once per key; aborted when the key changes or the panel closes. */
export function useItemVisuals(key: string, f: Fetch = defaultFetch): VisualsState {
  const [got, setGot] = useState<{ key: string; v: VisualsState } | null>(null)
  useEffect(() => {
    const ctl = new AbortController()
    void fetchVisuals(key, f, ctl.signal).then(v => { if (!ctl.signal.aborted) setGot({ key, v }) })
    return () => ctl.abort()
  }, [key, f])
  return got?.key === key ? got.v : { state: 'loading' }
}
