// Pure mapping for the Results page (the Metrics view): the three result numbers, KPI tiles, weekly digest series, the Observability card,
// ISO weeks and URL sanitising. Only whitelisted fields are read; nothing renders a response generically.
import type { DigestResponse, ExportHealth, FailedRunRow, HeartbeatRow, NeedsYouResponse, StatusItem, StatusResponse } from './api.ts'
import type { MetricsData, Observability, Tile, Tone, TraceRun } from './data.ts'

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

export type SeriesId = 'merged' | 'leadTime' | 'mergeRate' | 'cost' | 'refusals'
export type SeriesUnit = 'count' | 'hours' | 'ratio' | 'usd'
export interface SeriesSpec {
  id: SeriesId
  label: string
  unit: SeriesUnit
  /** A heartbeat row picked by its fixed number `n`, or the sum of `refusals[].count`. */
  from: { heartbeat: number } | { refusals: true }
  /** Shown only when at least one week reports a number. */
  optional?: boolean
}

/**
 * The digest fields the Metrics view reads, by the shape @asf/api serves (DigestViewSchema): heartbeat
 * rows by `n` and the week's gate refusals. A missing row or field shows "not reported", never a wrong number.
 */
export const DIGEST_SERIES: readonly SeriesSpec[] = [
  { id: 'merged', label: 'Merged changes', unit: 'count', from: { heartbeat: 1 } },
  { id: 'leadTime', label: 'Lead time (median)', unit: 'hours', from: { heartbeat: 2 } },
  { id: 'mergeRate', label: 'Merge rate', unit: 'ratio', from: { heartbeat: 5 } },
  { id: 'cost', label: 'Cost per accepted change', unit: 'usd', from: { heartbeat: 6 }, optional: true },
  { id: 'refusals', label: 'Gate refusals', unit: 'count', from: { refusals: true } },
]

/** The heartbeat row numbered `n`, if any; with `numeric`, only when its value is a number. */
export function heartbeatRow(dg: DigestResponse | null | undefined, n: number, numeric = true): HeartbeatRow | null {
  if (!dg || typeof dg !== 'object' || !Array.isArray(dg.heartbeat)) return null
  return dg.heartbeat.find(r => r && typeof r === 'object' && r.n === n && (!numeric || num(r.value) !== null)) ?? null
}

/**
 * True when the answer's numbers cover four weeks (`window.weeks: 4`, a quiet week): they are not that
 * week's own, so charts and the weekly tiles treat them as a gap rather than a wrong weekly number.
 */
export const fourWeekWindow = (dg: DigestResponse | null | undefined): boolean => {
  const w = dg && typeof dg === 'object' ? dg.window : null
  return !!w && typeof w === 'object' && (w as { weeks?: unknown }).weeks === 4
}

/**
 * One series value from one week's digest; null when not reported or not a one-week number. Refusals are always
 * the week's own, so a 4-week answer still counts them; its heartbeat rows cover four weeks and are left out.
 */
export function seriesValue(dg: DigestResponse | null | undefined, spec: SeriesSpec): number | null {
  if (!dg || typeof dg !== 'object') return null
  if ('refusals' in spec.from) {
    if (!Array.isArray(dg.refusals)) return null
    return dg.refusals.reduce((sum, r) => sum + (num(r?.count) ?? 0), 0)
  }
  if (fourWeekWindow(dg)) return null
  const row = heartbeatRow(dg, spec.from.heartbeat)
  return row ? num(row.value) : null
}

const SPEC = (id: SeriesId) => DIGEST_SERIES.find(s => s.id === id)!

/* ---------- range results ---------- */

/** Every label up to 7 weeks; past that every other one, always with the first and the last week. */
export function axisShown(i: number, n: number): boolean {
  const step = n > 7 ? 2 : 1
  return i === 0 || i === n - 1 || (i % step === 0 && n - 1 - i >= step)
}

/** The Metrics range reads digests only while the view is shown and the factory is live (or only out of date). */
export const rangeReadsOn = (view: string, link: 'connecting' | 'live' | 'stale' | 'offline'): boolean =>
  (view === 'dashboard' || view === 'metrics') && (link === 'live' || link === 'stale')


/** `unreachable`: not read because the console is offline (no digest is read then). */
export type WeekResult = { state: 'loading' } | { state: 'failed' } | { state: 'unreachable' } | { state: 'ok'; data: DigestResponse }
export interface RangeView { days: RangeDays; weeks: string[]; results: Record<string, WeekResult | undefined> }

/** While offline no digest is read: a week not already read says the factory can't be reached, never "loading". */
export function offlineRange<R extends Pick<RangeView, 'weeks' | 'results'>>(r: R): R {
  const results: Record<string, WeekResult | undefined> = {}
  for (const w of r.weeks) {
    const x = r.results[w]
    results[w] = x && x.state !== 'loading' ? x : { state: 'unreachable' }
  }
  return { ...r, results }
}

export interface Chart { id: SeriesId; label: string; unit: SeriesUnit; points: (number | null)[]; reported: boolean }
export interface Charts { labels: string[]; charts: Chart[]; caption: string; failed: string[]; loading: number }

const windowEnds = (w: unknown): [string | null, string | null] => {
  if (!w || typeof w !== 'object') return [null, null]
  const o = w as Record<string, unknown>
  return [str(o.start) ?? str(o.from), str(o.end) ?? str(o.to)]
}

const isoDate = (t: number) => new Date(t).toISOString().slice(0, 10)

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
  const unreachable = r.weeks.filter(w => r.results[w]?.state === 'unreachable').length
  let start: string | null = null, end: string | null = null
  for (const d of data) {
    const [a, b] = windowEnds(d?.window)
    if (a && !Number.isNaN(Date.parse(a)) && (start === null || Date.parse(a) < Date.parse(start))) start = a
    if (b && !Number.isNaN(Date.parse(b)) && (end === null || Date.parse(b) > Date.parse(end))) end = b
  }
  const first = r.weeks[0] ?? '—', last = r.weeks[r.weeks.length - 1] ?? '—'
  // Dates only; the window end is exclusive, so the last day shown is the day before it.
  const span = start && end ? `${isoDate(Date.parse(start))} to ${isoDate(Math.max(Date.parse(start), Date.parse(end) - DAY))}` : first === last ? first : `${first} to ${last}`
  const caption = [`Window ${span}`, ...failed.map(w => `${w} unavailable`), ...(loading ? [`${loading} week${loading > 1 ? 's' : ''} loading`] : []),
    ...(unreachable ? [`${unreachable} week${unreachable > 1 ? 's' : ''} not read: the factory can't be reached`] : [])].join(' · ')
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
  !w || w.state === 'loading' ? 'loading from /v1/digest' : w.state === 'failed' ? '/v1/digest did not answer'
  : w.state === 'unreachable' ? "the factory can't be reached" : 'not reported by /v1/digest'

/** Merged this week (heartbeat n1) and change fail rate (n3), from the current ISO week's digest. */
export function digestTiles(week: WeekResult | undefined): Tile[] {
  const raw = week?.state === 'ok' ? week.data : null
  if (fourWeekWindow(raw)) {
    const note = 'quiet week: the factory reports a 4-week window'
    return [{ label: 'Merged this week', value: '—', note }, { label: 'Change fail rate', value: '—', note }]
  }
  const dg = raw
  const merged = seriesValue(dg, SPEC('merged'))
  const fail = heartbeatRow(dg, 3, false)
  const failValue = num(fail?.value)
  const mergedTile: Tile = merged === null
    ? { label: 'Merged this week', value: NA, note: weekNote(week) }
    : { label: 'Merged this week', value: String(merged), note: 'current ISO week' }
  const rate: Tile = fail === null
    ? { label: 'Change fail rate', value: NA, note: weekNote(week) }
    : failValue === null
      ? { label: 'Change fail rate', value: '—', note: str(fail.note) ?? 'not measured this week' }
      : { label: 'Change fail rate', value: `${Math.round(failValue * 100)}%`, note: str(fail.note) ?? 'current ISO week' }
  return [mergedTile, rate]
}

/* ---------- the three result numbers ---------- */

export interface ResultsView {
  /** What the numbers cover, or why there are none. */
  lede: string
  tiles: Tile[]
}

const hoursText = (h: number): string => (h < 1 ? `${Math.round(h * 60)} min` : `${h} h`)

/**
 * The three numbers of the digest's `results`, as the factory worked them out: nothing is added up here, and a
 * four-week window is named, not left out. A number that is null or absent says why in words, never 0.
 */
export function resultsView(week: WeekResult | undefined): ResultsView {
  const dg = week?.state === 'ok' ? week.data : null
  const r = dg?.results && typeof dg.results === 'object' ? dg.results : null
  const w = (dg?.window && typeof dg.window === 'object' ? dg.window : {}) as { weeks?: unknown; countsOnly?: unknown }
  const period = w.weeks === 4 ? ' in the last 4 weeks' : w.weeks === 1 ? ' this week' : ''
  const merged = num(r?.merged), times = num(r?.timesNeeded), hours = num(r?.hoursToLive), share = num(r?.waitingShare)

  const why: Pick<Tile, 'value' | 'note'> =
    !week || week.state === 'loading' ? { value: 'Loading', note: 'Reading the factory' }
    : week.state === 'failed' ? { value: 'Not known', note: 'The factory did not answer' }
    : week.state === 'unreachable' ? { value: 'Not known', note: "The factory can't be reached" }
    : merged === null ? { value: 'Not known', note: 'This factory does not report these numbers yet' }
    : merged === 0 ? { value: 'Not known', note: `No change was merged${period}` }
    : w.countsOnly === true ? { value: 'Not shown', note: 'Too few merged changes' }
    : { value: 'Not known', note: 'The factory could not work it out' }
  // The factory hides the two numbers about people together, and still sends the hours.
  const people = hours !== null && times === null && share === null
    ? { value: 'Not shown', note: 'The factory shows it only with three or more reviewers' } : why

  return {
    lede: !merged ? why.note : `Over ${merged} merged change${merged === 1 ? '' : 's'}${period}`,
    tiles: [
      { label: 'Times a person was needed, per change', ...(times === null ? people : { value: String(times), note: 'On average' }) },
      { label: 'From request to live, typical', ...(hours === null ? why : { value: hoursText(hours), note: 'Live means merged' }) },
      { label: 'Waiting for a person', ...(share === null ? people : { value: `${Math.round(share * 100)}%`, note: 'Of the time from request to live' }) },
    ],
  }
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

/** Tiles from status and needs-you; the two digest tiles are added by the view from the current week. */
export function toMetrics(s: StatusResponse, n: NeedsYouResponse | null | undefined, needsWhy: 'loading' | 'failed' = 'failed'): MetricsData {
  return {
    tiles: [activeAgentsTile(), liveStepTile(s), sessionsTile(n, needsWhy), openItemsTile(s), runsTodayTile(s)],
    obs: toObservability(s, n),
  }
}

/* ---------- sample weekly series ---------- */

const SAMPLE_WEEKS = {
  merged: [5, 7, 4, 9, 6, 6, 10, 8, 5, 11, 7, 9, 6],
  attempted: [9, 12, 8, 14, 11, 10, 15, 13, 9, 16, 12, 14, 11],
  leadHours: [6.5, 8.1, 5.2, 9.4, 7.3, 6.8, 10.2, 8.7, 6.1, 11.0, 8.2, 9.5, 7.4],
  failRate: [0, 0.14, 0, 0.11, 0, 0, 0.1, 0, 0.2, 0, 0, 0.11, 0],
  refusals: [1, 2, 1, 1, 2, 0, 1, 2, 1, 1, 0, 1, 1],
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
    const merged = SAMPLE_WEEKS.merged[k], attempted = SAMPLE_WEEKS.attempted[k]
    results[w] = {
      state: 'ok',
      data: {
        window: null, localMode: true,
        heartbeat: [
          { n: 1, label: 'changes released', value: merged, count: merged, note: 'merged, not released' },
          { n: 2, label: 'lead time, median', value: SAMPLE_WEEKS.leadHours[k], count: merged },
          { n: 3, label: 'change fail rate', value: SAMPLE_WEEKS.failRate[k], count: merged },
          { n: 5, label: 'merge rate', value: Math.round((merged / attempted) * 100) / 100, count: attempted },
          { n: 8, label: 'health-gate trips', value: 0, count: 0 },
        ],
        refusals: SAMPLE_WEEKS.refusals[k] ? [{ check: 'ci-check', count: SAMPLE_WEEKS.refusals[k] }] : [],
        results: { merged, timesNeeded: 2.1, hoursToLive: 8.2, waitingShare: 0.61 },
      },
    }
  })
  return { days, weeks, results }
}

export const currentWeekOf = (now: number): string => isoWeek(now)
