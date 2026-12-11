// Pure mapping for the Metrics view: KPI tiles, weekly digest series, the Observability card,
// ISO weeks and URL sanitising. Only whitelisted fields are read; nothing renders a response generically.
import type { DigestResponse, FailedRunRow, HealthCheck, HeartbeatRow, NeedsYouResponse, StatusItem, StatusResponse } from './api.ts'
import type { MetricsData, Observability, Tile, TraceRun } from './data.ts'

const NA = 'unavailable'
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

/** The last `n` ISO weeks, oldest first, ending with the week holding `now`. */
export function weeksEnding(now: number, n: number): string[] {
  return Array.from({ length: n }, (_, i) => isoWeek(now - (n - 1 - i) * 7 * DAY))
}

export type RangeDays = 7 | 30 | 90
/** 7, 30 and 90 days read the last 1, 5 and 13 ISO weeks. */
export const RANGES: Readonly<Record<RangeDays, number>> = { 7: 1, 30: 5, 90: 13 }
export const RANGE_DAYS: readonly RangeDays[] = [7, 30, 90]
export const rangeWeeks = (days: RangeDays, now: number): string[] => weeksEnding(now, RANGES[days])

/* ---------- digest series: the one place that names digest fields ---------- */

export type SeriesId = 'runs' | 'merged' | 'failed' | 'agentHours' | 'spend'
export type SeriesUnit = 'count' | 'hours' | 'usd'
export interface SeriesSpec {
  id: SeriesId
  label: string
  unit: SeriesUnit
  /** A numeric field of the digest's `counts`, or the heartbeat row with this `unit` (and, when given, `metric`). */
  from: { counts: string } | { heartbeat: { unit: 'hours' | 'usd'; metric?: string } }
  /** Shown only when at least one week reports a number. */
  optional?: boolean
}

/**
 * The digest fields the Metrics view reads (see specs/GH-94/SPEC.md, "Digest series"). The names are an
 * assumption to check against @asf/api; if it uses other names, change only this table. A missing field
 * shows "not reported", never a wrong number.
 */
export const DIGEST_SERIES: readonly SeriesSpec[] = [
  { id: 'runs', label: 'Runs', unit: 'count', from: { counts: 'runs' } },
  { id: 'merged', label: 'Merges', unit: 'count', from: { counts: 'merged' } },
  { id: 'failed', label: 'Failures', unit: 'count', from: { counts: 'failed' } },
  { id: 'agentHours', label: 'Agent hours', unit: 'hours', from: { heartbeat: { unit: 'hours', metric: 'agent hours' } } },
  { id: 'spend', label: 'Spend', unit: 'usd', from: { heartbeat: { unit: 'usd' } }, optional: true },
]

const metricKey = (x: unknown) => (typeof x === 'string' ? x.toLowerCase().replace(/[^a-z]/g, '') : '')

/** The heartbeat row with `unit` (and `metric`, compared ignoring case, spaces and dashes) and a numeric value. */
export function heartbeatRow(dg: DigestResponse | null | undefined, unit: string, metric?: string): HeartbeatRow | null {
  if (!dg || typeof dg !== 'object' || !Array.isArray(dg.heartbeat)) return null
  return dg.heartbeat.find(r => r && typeof r === 'object' && r.unit === unit && num(r.value) !== null
    && (metric === undefined || metricKey(r.metric) === metricKey(metric))) ?? null
}

/** One series value from one week's digest; null when not reported. */
export function seriesValue(dg: DigestResponse | null | undefined, spec: SeriesSpec): number | null {
  if (!dg || typeof dg !== 'object') return null
  if ('counts' in spec.from) {
    const c = dg.counts
    return c && typeof c === 'object' ? num((c as Record<string, unknown>)[spec.from.counts]) : null
  }
  const row = heartbeatRow(dg, spec.from.heartbeat.unit, spec.from.heartbeat.metric)
  return row ? num(row.value) : null
}

const SPEC = (id: SeriesId) => DIGEST_SERIES.find(s => s.id === id)!

/* ---------- range results ---------- */

export type WeekResult = { state: 'loading' } | { state: 'failed' } | { state: 'ok'; data: DigestResponse }
export interface RangeView { days: RangeDays; weeks: string[]; results: Record<string, WeekResult | undefined> }

export interface Chart { id: SeriesId; label: string; unit: SeriesUnit; points: (number | null)[]; reported: boolean }
export interface Charts { labels: string[]; charts: Chart[]; caption: string; failed: string[]; loading: number }

const windowEnds = (w: unknown): [string | null, string | null] => {
  if (!w || typeof w !== 'object') return [null, null]
  const o = w as Record<string, unknown>
  return [str(o.start) ?? str(o.from), str(o.end) ?? str(o.to)]
}

/** One point per week per series; a missing value is a gap; cost only when some week reports it. */
export function toCharts(r: RangeView): Charts {
  const data = r.weeks.map(w => { const x = r.results[w]; return x?.state === 'ok' ? x.data : null })
  const charts: Chart[] = []
  for (const spec of DIGEST_SERIES) {
    const points = data.map(d => seriesValue(d, spec))
    const reported = points.some(p => p !== null)
    if (spec.optional && !reported) continue
    charts.push({ id: spec.id, label: spec.label, unit: spec.unit, points, reported })
  }
  const failed = r.weeks.filter(w => r.results[w]?.state === 'failed')
  const loading = r.weeks.filter(w => !r.results[w] || r.results[w]?.state === 'loading').length
  let start: string | null = null, end: string | null = null
  for (const d of data) {
    const [a, b] = windowEnds(d?.window)
    if (a && !Number.isNaN(Date.parse(a)) && (start === null || Date.parse(a) < Date.parse(start))) start = a
    if (b && !Number.isNaN(Date.parse(b)) && (end === null || Date.parse(b) > Date.parse(end))) end = b
  }
  const first = r.weeks[0] ?? '—', last = r.weeks[r.weeks.length - 1] ?? '—'
  const span = start && end ? `${start} to ${end}` : first === last ? first : `${first} to ${last}`
  const caption = [`Window ${span}`, ...failed.map(w => `${w} unavailable`), ...(loading ? [`${loading} week${loading > 1 ? 's' : ''} loading`] : [])].join(' · ')
  return { labels: r.weeks.map(w => w.slice(5)), charts, caption, failed, loading }
}

/* ---------- tiles ---------- */

/** null or missing: 0; an array: its length; anything else: 1. */
export function liveStepCount(x: unknown): number {
  if (x === null || x === undefined) return 0
  return Array.isArray(x) ? x.length : 1
}

export const activeAgentsTile = (): Tile => ({ label: 'Active agents', value: NA, note: 'the factory API does not provide it' })

export function liveStepTile(s: StatusResponse): Tile {
  const n = liveStepCount(s.liveStep)
  const paused = s.paused === true ? ` · paused${str(s.pauseReason) ? `: ${s.pauseReason}` : ''}` : ''
  return { label: 'Live steps · slot use', value: `${n}/1`, note: `one live step at a time (local mode)${paused}` }
}

export function sessionsTile(n: NeedsYouResponse | null | undefined, why: 'loading' | 'failed' = 'failed'): Tile {
  const label = 'Sessions'
  if (!n) return { label, value: NA, note: why === 'loading' ? 'loading from /v1/needs-you' : '/v1/needs-you did not answer' }
  const open = num(n.openSessionPrs)
  if (open === null) return { label, value: NA, note: 'openSessionPrs not reported by /v1/needs-you' }
  const lane = typeof n.sessionLane === 'string' || (typeof n.sessionLane === 'number' && Number.isFinite(n.sessionLane)) ? String(n.sessionLane) : null
  return { label, value: String(open), note: lane ? `open session PRs · lane ${lane}` : 'open session PRs' }
}

/** The Overview pipeline order; other states follow A to Z. */
export const STATE_ORDER = ['triaged', 'queued', 'running', 'in_review', 'merged', 'failed'] as const
const CLOSED = new Set(['merged', 'cancelled'])

export function openItemsTile(s: StatusResponse): Tile {
  const items = Array.isArray(s.items) ? s.items : []
  const counts = new Map<string, number>()
  for (const i of items) {
    const st = str(i?.state)
    if (!st || CLOSED.has(st)) continue
    counts.set(st, (counts.get(st) ?? 0) + 1)
  }
  const known = STATE_ORDER.filter(st => counts.has(st))
  const other = [...counts.keys()].filter(st => !(STATE_ORDER as readonly string[]).includes(st)).sort()
  const lines = [...known, ...other].map(st => [st, counts.get(st)!] as [string, number])
  const total = lines.reduce((a, [, n]) => a + n, 0)
  return { label: 'Open items by state', value: String(total), note: 'not merged or cancelled', lines }
}

export function runsTodayTile(s: StatusResponse): Tile {
  const label = 'Runs today vs cap'
  const used = num(s.dailyRuns?.used), cap = num(s.dailyRuns?.cap)
  if (used === null || cap === null) return { label, value: NA, note: 'dailyRuns not reported by /v1/status' }
  const ratio = cap > 0 ? used / cap : used > 0 ? 1 : 0
  const tone = ratio >= 1 ? 'bad' : ratio >= 0.8 ? 'warn' : 'ok'
  return { label, value: `${used}/${cap}`, note: 'daily run cap', bar: { ratio: Math.min(1, Math.max(0, ratio)), tone } }
}

const weekNote = (w: WeekResult | undefined) =>
  !w || w.state === 'loading' ? 'loading from /v1/digest' : w.state === 'failed' ? '/v1/digest did not answer' : 'not reported by /v1/digest'

/** Merged this week and failure rate (failed / runs), from the current ISO week's digest. */
export function digestTiles(week: WeekResult | undefined): Tile[] {
  const dg = week?.state === 'ok' ? week.data : null
  const merged = seriesValue(dg, SPEC('merged'))
  const runs = seriesValue(dg, SPEC('runs')), failed = seriesValue(dg, SPEC('failed'))
  const mergedTile: Tile = merged === null
    ? { label: 'Merged this week', value: NA, note: weekNote(week) }
    : { label: 'Merged this week', value: String(merged), note: 'current ISO week' }
  const rate: Tile = runs === null || failed === null
    ? { label: 'Failure rate', value: NA, note: weekNote(week) }
    : runs === 0
      ? { label: 'Failure rate', value: '—', note: 'no runs' }
      : { label: 'Failure rate', value: `${Math.round((failed / runs) * 100)}%`, note: `${failed} of ${runs} runs this ISO week` }
  return [mergedTile, rate]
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

export function toObservability(s: StatusResponse, n?: NeedsYouResponse | null): Observability {
  const ex: Partial<HealthCheck> | undefined = s.health && typeof s.health === 'object' ? s.health.export : undefined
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
    status: str(ex?.status) ?? 'unknown',
    detail: str(ex?.detail) ?? str(ex?.message) ?? str(ex?.reason) ?? '',
    host: safeOrigin(ex?.host),
    runs,
  }
}

/** Tiles from status and needs-you; the two digest tiles are added by the view from the current week. */
export function toMetrics(s: StatusResponse, n: NeedsYouResponse | null | undefined, needsWhy: 'loading' | 'failed' = 'failed'): MetricsData {
  return {
    tiles: [activeAgentsTile(), liveStepTile(s), sessionsTile(n, needsWhy), openItemsTile(s), runsTodayTile(s)],
    obs: toObservability(s, n),
  }
}

/* ---------- sample weekly series ---------- */

const SAMPLE_WEEKS = {
  runs: [9, 12, 8, 14, 11, 10, 15, 13, 9, 16, 12, 14, 11],
  merged: [5, 7, 4, 9, 6, 6, 10, 8, 5, 11, 7, 9, 6],
  failed: [1, 2, 1, 2, 1, 0, 2, 1, 2, 1, 1, 2, 1],
  agentHours: [6.5, 8.1, 5.2, 9.4, 7.3, 6.8, 10.2, 8.7, 6.1, 11.0, 8.2, 9.5, 7.4],
}

/** The fixed time sample data is drawn at, when no range is given. */
export const SAMPLE_NOW = Date.parse('2026-12-04T14:00:00Z')

/** A fixed sample series mapped onto the requested weeks, shown with "Sample data" when the factory is not live. */
export function sampleRange({ days, weeks: asked }: { days: RangeDays; weeks: string[] }): RangeView {
  const n = SAMPLE_WEEKS.merged.length
  const weeks = asked.slice(-n)
  const off = n - weeks.length
  const results: Record<string, WeekResult> = {}
  weeks.forEach((w, i) => {
    const k = off + i
    results[w] = {
      state: 'ok',
      data: {
        window: null, localMode: true,
        counts: { runs: SAMPLE_WEEKS.runs[k], merged: SAMPLE_WEEKS.merged[k], failed: SAMPLE_WEEKS.failed[k] },
        heartbeat: [{ metric: 'agent hours', value: SAMPLE_WEEKS.agentHours[k], unit: 'hours' }],
      },
    }
  })
  return { days, weeks, results }
}

export const currentWeekOf = (now: number): string => isoWeek(now)
