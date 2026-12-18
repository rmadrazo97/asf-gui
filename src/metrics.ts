// Helpers shared by the Dashboard, the digest cache and the Health view: ISO weeks, the two digest fields read by number
// and window, when the period reads run, the per-week read result, the Observability card's model and URL sanitising.
// Only whitelisted fields are read; nothing renders a response generically.
import type { DigestResponse, ExportHealth, FailedRunRow, HeartbeatRow, NeedsYouResponse, StatusItem, StatusResponse } from './api.ts'
import type { Observability, Tone, TraceRun } from './data.ts'

const str = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x : null)
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)

/* ---------- ISO weeks (UTC) ---------- */

const DAY = 86_400_000

/** "YYYY-Www" of the ISO week holding `t` (UTC). */
export function isoWeek(t: number | Date): string {
  const d = new Date(typeof t === 'number' ? t : t.getTime())
  const day = (d.getUTCDay() + 6) % 7 // Monday 0 … Sunday 6
  // The Thursday of this week decides the ISO year.
  const thu = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - day * DAY + 3 * DAY
  const year = new Date(thu).getUTCFullYear()
  const week = 1 + Math.floor((thu - Date.UTC(year, 0, 1)) / (7 * DAY))
  return `${year}-W${String(week).padStart(2, '0')}`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** 00:00 UTC on the Monday of an ISO week ("2026-W50"), or null when the text is not one. */
export function weekMonday(week: string): number | null {
  const m = /^(\d{4})-W(\d{2})$/.exec(week)
  if (!m) return null
  const year = Number(m[1]), n = Number(m[2])
  // 4 January is always in week 1; its Monday starts week 1.
  const jan4 = Date.UTC(year, 0, 4)
  return jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * DAY + (n - 1) * 7 * DAY
}

/** The Monday of an ISO week ("2026-W50"), as an axis label: "Dec 7". The week as given when it is not one. */
export function weekLabel(week: string): string {
  const t = weekMonday(week)
  if (t === null) return week
  const monday = new Date(t)
  return `${MONTHS[monday.getUTCMonth()]} ${monday.getUTCDate()}`
}

/** The last `n` ISO weeks, oldest first, ending with the week holding `now`. */
export function weeksEnding(now: number, n: number): string[] {
  return Array.from({ length: n }, (_, i) => isoWeek(now - (n - 1 - i) * 7 * DAY))
}

/* ---------- digest fields ---------- */

/** The heartbeat row numbered `n`, if any; with `numeric`, only when its value is a number. */
export function heartbeatRow(dg: DigestResponse | null | undefined, n: number, numeric = true): HeartbeatRow | null {
  if (!dg || typeof dg !== 'object' || !Array.isArray(dg.heartbeat)) return null
  return dg.heartbeat.find(r => r && typeof r === 'object' && r.n === n && (!numeric || num(r.value) !== null)) ?? null
}

/**
 * True when the answer's numbers cover four weeks (`window.weeks: 4`, a quiet week): they are not that
 * week's own, so the Dashboard draws them as a 4-week window rather than a weekly number.
 */
export const fourWeekWindow = (dg: DigestResponse | null | undefined): boolean => {
  const w = dg && typeof dg === 'object' ? dg.window : null
  return !!w && typeof w === 'object' && (w as { weeks?: unknown }).weeks === 4
}

/* ---------- the Dashboard period's reads ---------- */

/** The Dashboard period reads digests only while the Dashboard (or its old `metrics` name) is shown and the factory is live (or only out of date). */
export const rangeReadsOn = (view: string, link: 'connecting' | 'live' | 'stale' | 'offline'): boolean =>
  (view === 'dashboard' || view === 'metrics') && (link === 'live' || link === 'stale')

/** `unreachable`: not read because the console is offline (no digest is read then). */
export type WeekResult = { state: 'loading' } | { state: 'failed' } | { state: 'unreachable' } | { state: 'ok'; data: DigestResponse }

/** While offline no digest is read: a week not already read says the factory can't be reached, never "loading". */
export function offlineRange<R extends { weeks: string[]; results: Record<string, WeekResult | undefined> }>(r: R): R {
  const results: Record<string, WeekResult | undefined> = {}
  for (const w of r.weeks) {
    const x = r.results[w]
    results[w] = x && x.state !== 'loading' ? x : { state: 'unreachable' }
  }
  return { ...r, results }
}

/* ---------- Observability (Langfuse) ---------- */

const parseHttp = (x: unknown): URL | null => {
  const s = str(x)
  if (!s) return null
  try {
    const u = new URL(s)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u : null
  } catch {
    return null
  }
}

/** Scheme, host name and port only; user info, path, query and fragment are dropped. Non-http(s): null. */
export const safeOrigin = (x: unknown): string | null => parseHttp(x)?.origin ?? null

/** An http(s) link without user info, query or fragment; anything else: null. */
export function safeLink(x: unknown): string | null {
  const u = parseHttp(x)
  return u ? `${u.origin}${u.pathname}` : null
}

const time = (x: unknown) => { const t = typeof x === 'string' ? Date.parse(x) : NaN; return Number.isNaN(t) ? -Infinity : t }

/** Oldest queued export age above this many seconds is a warning. */
export const EXPORT_OLDEST_WARN_S = 600

/** "45s", "12m" or "3h". */
export function ageSeconds(sec: number): string {
  const s = Math.max(0, Math.round(sec))
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h`
}

/**
 * The export check, as shown on the Health view and the Observability card. Only on, backlog and oldestAgeSeconds
 * are read. `tone` is the Health line's (warn when the oldest queued item is old); `onTone` the on/off pill's.
 */
export function exportSummary(ex: { on?: boolean | null; backlog?: number | null; oldestAgeSeconds?: number | null } | null | undefined): {
  value: string; tone: Tone; onTone: Tone; backlog: string | null; oldest: string | null; oldestWarn: boolean
} {
  const on = typeof ex?.on === 'boolean' ? ex.on : null
  const backlog = num(ex?.backlog), oldest = num(ex?.oldestAgeSeconds)
  const oldestWarn = oldest !== null && oldest > EXPORT_OLDEST_WARN_S
  return {
    value: on === null ? 'unknown' : on ? 'on' : 'off',
    tone: oldestWarn ? 'warn' : on ? 'ok' : 'mute',
    onTone: on ? 'ok' : 'mute',
    backlog: backlog === null ? null : `backlog ${backlog}`,
    oldest: oldest === null ? null : `oldest ${ageSeconds(oldest)}`,
    oldestWarn,
  }
}

export function toObservability(s: StatusResponse, n?: NeedsYouResponse | null): Observability {
  const ex: Partial<ExportHealth> | undefined = s.health && typeof s.health === 'object' ? s.health.export : undefined
  const failed = new Map<string, FailedRunRow>()
  for (const r of Array.isArray(n?.rows) ? n.rows : []) if (r && r.kind === 'failed-run' && str(r.key)) failed.set(r.key as string, r as FailedRunRow)
  const items: StatusItem[] = Array.isArray(s.items) ? s.items.filter(i => i && typeof i === 'object') : []
  const runs: TraceRun[] = [...items].sort((a, b) => time(b.updatedAt) - time(a.updatedAt)).slice(0, 10).map(i => {
    const f = failed.get(i.key)
    return {
      key: str(i.key) ?? '—', title: str(i.title) ?? '(no title)', state: str(i.state) ?? '—',
      traceUrl: safeLink(i.traceUrl) ?? safeLink(f?.traceUrl),
      traceId: str(i.traceId) ?? str(f?.traceId),
    }
  })
  return {
    on: typeof ex?.on === 'boolean' ? ex.on : null,
    backlog: num(ex?.backlog),
    oldestAgeSeconds: num(ex?.oldestAgeSeconds),
    host: safeOrigin(ex?.host),
    runs,
  }
}

export const currentWeekOf = (now: number): string => isoWeek(now)
