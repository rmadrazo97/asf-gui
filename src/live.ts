// Reads the live factory through the local proxy (/v1, same origin) and maps the four
// read-only responses onto the console's view data. Pure mapping lives here so it can be tested.
import {
  HEALTH_COMPONENTS,
  type ConfigResponse, type DigestResponse, type FailedRunRow, type HealthCheck, type HeartbeatRow,
  type NeedsYouResponse, type NeedsYouRow, type RunPrRow, type SessionBranchRow, type StatusItem, type StatusResponse,
} from './api.ts'
import type { ConsoleData, Heart, HealthLine, Item, Need, Tone } from './data.ts'

export const REFRESH_MS = 15_000
export const ACTIONS = ['status', 'needs-you', 'digest', 'config'] as const

const arr = <T>(x: T[] | null | undefined): T[] => (Array.isArray(x) ? x : [])
const str = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x : null)
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)
const usd = (x: unknown): string | null => { const n = num(x); return n === null ? null : `$${n.toFixed(2)}` }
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

/** The command the Work view offers to file a new request; never prints "--app undefined". */
export function requestCommand(app: string | null | undefined): string {
  const a = str(app)
  return a && a !== '—' ? `factory request --app ${a} ""` : 'factory request ""'
}

/** Maps one /v1/status item. Route, agent and steps are not in the live API: null means unavailable. */
export function toItem(r: StatusItem, now: number): Item {
  const facts: [string, string][] = []
  const add = (label: string, v: string | null) => { if (v) facts.push([label, v]) }
  add('origin', str(r.origin))
  add('model route', str(r.modelRoute))
  add('isolation', str(r.isolation))
  add('egress', str(r.egress))
  add('containment', str(r.containment))
  const denied = Array.isArray(r.deniedEgress) ? (r.deniedEgress.length ? r.deniedEgress.join(', ') : null) : num(r.deniedEgress) ? String(r.deniedEgress) : null
  add('denied egress', denied)
  add('spend', usd(r.spendUsd))
  add('reported', usd(r.reportedUsd))
  if (typeof r.wouldAutoMerge === 'boolean') add('would auto-merge', r.wouldAutoMerge ? 'yes' : 'no')
  const blockers = arr(r.autoMergeBlockers).filter(b => typeof b === 'string')
  add('auto-merge blockers', blockers.length ? blockers.join(', ') : null)
  return {
    key: r.key, title: str(r.title) ?? '(no title)', state: r.state, run: r.runState ?? null,
    route: null, agent: null, steps: null,
    pr: num(r.prNumber), prUrl: str(r.prUrl), tier: str(r.tier), wait: str(r.waitKind),
    reason: str(r.reason) ?? undefined, updated: ago(r.updatedAt, now), facts,
  }
}

const isRunPr = (r: NeedsYouRow): r is RunPrRow => r.kind === 'run-pr'
const isFailedRun = (r: NeedsYouRow): r is FailedRunRow => r.kind === 'failed-run'
const isSessionBranch = (r: NeedsYouRow): r is SessionBranchRow => r.kind === 'session-branch'

/** Maps one /v1/needs-you row; kinds the console does not know render generically. */
export function toNeed(r: NeedsYouRow): Need {
  const key = str(r.key) ?? '—'
  if (isRunPr(r)) {
    const pr = num(r.prNumber)
    const facts = [str(r.app), str(r.tier) && `tier ${r.tier}`, str(r.prUrl),
      typeof r.wouldAutoMerge === 'boolean' ? (r.wouldAutoMerge ? 'would auto-merge' : 'no auto-merge') : null,
      arr(r.autoMergeBlockers).length ? `blockers: ${arr(r.autoMergeBlockers).join(', ')}` : null].filter((x): x is string => !!x)
    return {
      kind: r.kind, key, sev: 'accent', facts,
      text: `Review pull request${pr ? ` #${pr}` : ''}${str(r.title) ? `: ${r.title}` : ''}`,
      cmd: pr ? `gh pr view ${pr}` : `factory status ${key}`,
    }
  }
  if (isFailedRun(r)) {
    const facts = [str(r.app), str(r.step) && `step ${r.step}`, str(r.runId) && `run ${r.runId}`, str(r.failedAt)].filter((x): x is string => !!x)
    return {
      kind: r.kind, key, sev: 'bad', facts,
      text: `Run failed${str(r.reason) ? `: ${r.reason}` : ''}${str(r.title) ? ` · ${r.title}` : ''}`,
      cmd: `factory status ${key}`,
    }
  }
  if (isSessionBranch(r)) {
    const pr = num(r.prNumber)
    const facts = [str(r.app), pr ? `PR #${pr}` : null, str(r.prUrl)].filter((x): x is string => !!x)
    const branch = str(r.branch)
    return {
      kind: r.kind, key: str(r.key) ?? branch ?? '—', sev: 'warn', facts,
      text: `Session branch${branch ? ` ${branch}` : ''}${pr ? ` has pull request #${pr}` : ' has no pull request'}`,
      cmd: pr ? `gh pr view ${pr}` : branch ? `git log --oneline ${branch}` : 'factory status',
    }
  }
  const facts = Object.entries(r)
    .filter(([k, v]) => k !== 'kind' && k !== 'key' && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'))
    .map(([k, v]) => `${k} ${String(v)}`)
  return { kind: String(r.kind ?? 'unknown'), key, sev: 'warn', facts, text: String(r.kind ?? 'unknown'), cmd: 'factory status' }
}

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

/** Tone for a health status word; unknown words stay neutral. */
export function statusTone(status: string): Tone {
  switch (status.toLowerCase()) {
    case 'ok': case 'pass': case 'passed': case 'green': case 'healthy': case 'up': case 'on': return 'ok'
    case 'warn': case 'warning': case 'degraded': case 'stale': return 'warn'
    case 'fail': case 'failed': case 'error': case 'down': case 'red': case 'drift': return 'bad'
    case 'info': case 'running': return 'acc'
    default: return 'mute'
  }
}

/** One line per component of status.health, in the order `factory status` prints them. */
export function toHealth(health: StatusResponse['health'] | null | undefined): HealthLine[] {
  if (!health || typeof health !== 'object') return []
  return HEALTH_COMPONENTS.map(name => {
    const c: Partial<HealthCheck> | undefined = health[name]
    const status = str(c?.status) ?? 'unknown'
    return { name, tone: statusTone(status), value: status, detail: str(c?.detail) ?? str(c?.message) ?? str(c?.reason) ?? '' }
  })
}

/** "owner/name" of the factory's control repo, or "—" when the factory did not say. */
export function repoName(r: unknown): string {
  const o = r && typeof r === 'object' ? (r as { owner?: unknown; name?: unknown }) : null
  return o && typeof o.owner === 'string' && o.owner && typeof o.name === 'string' && o.name ? `${o.owner}/${o.name}` : '—'
}

export interface LiveResponses {
  status: StatusResponse
  needs: NeedsYouResponse
  digest: DigestResponse
  config: ConfigResponse
}

export function toConsoleData({ status, needs, digest, config }: LiveResponses, now: number): ConsoleData {
  const runs = status.dailyRuns
  const used = num(runs?.used), cap = num(runs?.cap)
  const totals = [
    num(needs.briefsTotal) !== null ? `${needs.briefsTotal} briefs` : null,
    num(needs.raisedTotal) !== null ? `${needs.raisedTotal} raised` : null,
    num(needs.openSessionPrs) !== null ? `${needs.openSessionPrs} open session PRs` : null,
  ].filter((x): x is string => !!x)
  return {
    owner: str(config.owner?.login) ?? '—',
    app: str(arr(config.apps)[0]?.name) ?? '—',
    pack: str(config.pack?.ref) ?? '—',
    harness: str(config.runner?.harnessVersion) ?? '—',
    dailyRuns: used !== null && cap !== null ? `${used}/${cap}` : '—',
    applied: str(config.appliedCommit)?.slice(0, 12) ?? '—',
    controlRepo: repoName(config.controlRepo),
    items: arr(status.items).map(r => toItem(r, now)),
    needs: arr(needs.rows).filter(r => r && typeof r === 'object').map(toNeed),
    heart: arr(digest.heartbeat).map(toHeart),
    health: toHealth(status.health),
    // Not in the live API: shown as unavailable, never filled with sample data.
    runs: null, agents: null, events: null, files: null, modules: null,
    needsNote: totals.length ? totals.join(' · ') : undefined,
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
