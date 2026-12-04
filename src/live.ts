// Reads the live factory through the local proxy (/v1, same origin) and maps the four
// read-only responses onto the console's view data. Pure mapping lives here so it can be tested.
import type {
  AgentRow, ConfigResponse, DigestResponse, EventRow, HeartbeatRow, NeedsYouResponse, NeedsYouRow,
  OpenItemRow, RepoRef, RunListRow, StatusLevel, StatusLine, StatusResponse, StepRow, StepState,
} from './api.ts'
import type {
  Agent, ConsoleData, Heart, HealthLine, Item, Need, RunRow, Step, StepMark, Tone,
} from './data.ts'

export const REFRESH_MS = 15_000
export const ACTIONS = ['status', 'needs-you', 'digest', 'config'] as const

const arr = <T>(x: T[] | null | undefined): T[] => (Array.isArray(x) ? x : [])
const ms = (iso: string | null | undefined): number | null => {
  if (!iso) return null
  const t = Date.parse(iso)
  return Number.isNaN(t) ? null : t
}

/** "just now", "2 min ago", "3 h ago", "yesterday", "4 days ago". */
export function ago(iso: string | null | undefined, now: number): string {
  const t = ms(iso)
  if (t === null) return '—'
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  if (s < 2 * 86400) return 'yesterday'
  return `${Math.floor(s / 86400)} days ago`
}

/** "40 s", "11 min", "1.5 h"; an open span runs to `now`. */
export function duration(start: string | null | undefined, end: string | null | undefined, now: number): string {
  const a = ms(start)
  if (a === null) return ''
  const b = ms(end) ?? now
  const s = Math.max(0, Math.round((b - a) / 1000))
  if (s < 60) return `${s} s`
  if (s < 3600) return `${Math.round(s / 60)} min`
  return `${(s / 3600).toFixed(1)} h`
}

/** Local wall-clock "HH:MM". */
export function clock(iso: string): string {
  const t = ms(iso)
  if (t === null) return '—'
  const d = new Date(t)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const MARK: Record<StepState, StepMark> = { done: 'ok', running: 'run', failed: 'bad', pending: 'todo', skipped: 'todo' }

export function toStep(s: StepRow, now: number): Step {
  const open = s.state === 'running' && !s.endedAt
  const took = duration(s.startedAt, s.endedAt, now)
  return { name: s.step, mark: MARK[s.state] ?? 'todo', took: open && took ? `${took} so far` : took, note: s.note ?? '' }
}

export function toItem(r: OpenItemRow, now: number): Item {
  return {
    key: r.key, title: r.title ?? '(no title)', state: r.state, run: r.runState, route: r.route,
    agent: r.agent ?? '—', pr: r.prNumber, tier: r.reviewTier, tierReason: r.tierReason ?? undefined,
    wait: r.waitKind, reason: r.failReason ?? undefined, updated: ago(r.updatedAt, now),
    steps: arr(r.steps).map(s => toStep(s, now)),
  }
}

const SEV: Record<NeedsYouRow['kind'], Need['sev']> = { accept: 'warn', answer: 'warn', review: 'accent', raised: 'bad' }

export function toNeed(r: NeedsYouRow): Need {
  let text: string
  switch (r.kind) {
    case 'accept': text = r.detail ?? (r.title ? `Accept the brief for "${r.title}"` : 'Accept the brief'); break
    case 'answer': text = r.detail ?? 'Questions parked, waiting for your answer'; break
    case 'review': text = r.detail ?? `Approve and merge pull request${r.prNumber ? ` #${r.prNumber}` : ''}${r.reviewTier ? ` (tier ${r.reviewTier})` : ''}`; break
    // Agent-raised items show no title by design.
    case 'raised': text = `Agent-raised${r.detail ? ` · ${r.detail}` : ''}`; break
    default: text = r.detail ?? ''
  }
  return { kind: r.kind, key: r.itemKey, text, cmd: r.command, sev: SEV[r.kind] ?? 'warn' }
}

export function toRun(r: RunListRow, now: number): RunRow {
  return {
    id: r.runId, key: r.itemKey ?? '—', agent: r.agent, step: r.step, state: r.state,
    took: duration(r.startedAt, r.endedAt, now) || '—',
    cost: r.costUsd == null ? '—' : `$${r.costUsd.toFixed(2)}`,
    isolation: r.isolation, egress: r.egress,
  }
}

export const toAgent = (r: AgentRow): Agent => ({ name: r.name, does: r.description, state: r.state, note: r.note ?? '' })

export function heartValue(h: HeartbeatRow): string {
  const v = h.value
  if (v == null || !Number.isFinite(v)) return '—'
  switch (h.unit) {
    case 'hours': return `${v.toFixed(1)} h`
    case 'percent': return `${Math.round(v)}%`
    case 'usd': return `$${v.toFixed(2)}`
    default: return String(v)
  }
}

export function toHeart(h: HeartbeatRow): Heart {
  const trend = arr(h.trend).filter(n => Number.isFinite(n))
  const note = h.note ?? (h.value == null ? 'not measured' : h.events != null ? `${h.events} events` : '')
  return { label: h.metric, value: heartValue(h), note, trend: trend.length > 1 ? trend : null }
}

const TONE: Record<StatusLevel, Tone> = { ok: 'ok', warn: 'warn', fail: 'bad', off: 'mute', info: 'acc' }

export const toHealth = (l: StatusLine): HealthLine => ({ name: l.name, tone: TONE[l.level] ?? 'mute', value: l.value, detail: l.detail ?? '' })

export const toEvent = (e: EventRow): [string, string, string] => [clock(e.at), e.kind, e.text]

/** "owner/name", or "—" when the factory did not say. */
export function repoName(r: RepoRef | null | undefined): string {
  return r && r.owner && r.name ? `${r.owner}/${r.name}` : '—'
}

export interface LiveResponses {
  status: StatusResponse
  needs: NeedsYouResponse
  digest: DigestResponse
  config: ConfigResponse
}

export function toConsoleData({ status, needs, digest, config }: LiveResponses, now: number): ConsoleData {
  const runs = status.dailyRuns
  return {
    owner: status.owner, app: status.app,
    pack: status.pack ?? '—', harness: status.harness ?? '—',
    dailyRuns: runs ? `${runs.used}/${runs.limit}` : '—',
    applied: config.appliedSha ? config.appliedSha.slice(0, 12) : '—',
    controlRepo: repoName(config.controlRepo),
    items: arr(status.items).map(r => toItem(r, now)),
    needs: arr(needs.rows).map(toNeed),
    runs: arr(status.runs).map(r => toRun(r, now)),
    agents: arr(status.agents).map(toAgent),
    events: arr(digest.events).map(toEvent),
    heart: arr(digest.heartbeat).map(toHeart),
    health: arr(status.lines).map(toHealth),
    files: Object.fromEntries(arr(config.files).map(f => [f.path, f.text])),
    modules: arr(config.modules),
  }
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>

async function call<T>(f: Fetch, action: (typeof ACTIONS)[number], signal?: AbortSignal): Promise<T> {
  const res = await f(`/v1/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal })
  if (!res.ok) throw new Error(`/v1/${action}: HTTP ${res.status}`)
  const body: unknown = await res.json()
  if (!body || typeof body !== 'object') throw new Error(`/v1/${action}: not an object`)
  return body as T
}

/** Reads the factory API port this console's proxy talks to; null when unknown (e.g. Vite without the proxy). */
export async function fetchApiPort(f: Fetch = fetch, signal?: AbortSignal): Promise<number | null> {
  try {
    const res = await f('/_console.json', { signal })
    if (!res.ok) return null
    const body: unknown = await res.json()
    const port = body && typeof body === 'object' ? (body as { apiPort?: unknown }).apiPort : null
    return typeof port === 'number' && Number.isInteger(port) && port > 0 && port <= 65535 ? port : null
  } catch {
    return null
  }
}

/** Calls the four read-only actions; throws when the factory (or the proxy) can't be reached. */
export async function fetchLive(f: Fetch = fetch, now = Date.now(), signal?: AbortSignal): Promise<ConsoleData> {
  const [status, needs, digest, config] = await Promise.all([
    call<StatusResponse>(f, 'status', signal),
    call<NeedsYouResponse>(f, 'needs-you', signal),
    call<DigestResponse>(f, 'digest', signal),
    call<ConfigResponse>(f, 'config', signal),
  ])
  return toConsoleData({ status, needs, digest, config }, now)
}
