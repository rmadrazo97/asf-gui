// Pure card models for the Dashboard (specs/dashboard/prd.md §4, §5, §7): one /v1/digest answer per ISO week of the
// period, plus /v1/status. Components render these models only; nothing here renders a response generically.
// D cards read the digest fields the vendored schema has; S cards read status. N cards read the digest's dashboard fields
// (PRD 8.1: `window.mergedInWeek`, `ended`, `takenBack`, `spend`, `steps`, `failedRuns`), which are the strict week and
// split by app; a factory that sends none of them in any week answered gets a slot that says "not reported by this factory".
import type { DigestResponse, StatusResponse, StepKind } from './api.ts'
import type { DigestCache } from './live.ts'
import { fourWeekWindow, heartbeatRow, weekLabel, weekMonday, weeksEnding, type WeekResult } from './metrics.ts'

const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)
const str = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x : null)

/* ---------- the period ---------- */

/** The Dashboard's period in whole ISO weeks (the digest is weekly). */
export type Period = 4 | 12 | 26
export const PERIODS: readonly Period[] = [4, 12, 26]
export const DEFAULT_PERIOD: Period = 12

/** The period's ISO weeks, newest first: the order they are read in (`createDigestCache` reads in the order given). */
export const periodWeeks = (period: Period, now: number): string[] => weeksEnding(now, period).reverse()

/** The weekly answers of one period. `weeks` is newest first; the charts draw oldest first. */
export interface PeriodView { period: Period; weeks: string[]; results: Record<string, WeekResult | undefined> }

/** Reads the period's weeks through the digest cache: 4 at a time, newest first, ended weeks once, the current one every 60 s. */
export const loadPeriod = (cache: DigestCache, period: Period, now: number, signal?: AbortSignal, onUpdate?: () => void): Promise<void> =>
  cache.load(periodWeeks(period, now), signal, onUpdate)

/** What the cache holds for the period now. */
export function periodView(cache: DigestCache, period: Period, now: number): PeriodView {
  const weeks = periodWeeks(period, now)
  return { period, weeks, results: Object.fromEntries(weeks.map(w => [w, cache.get(w)])) }
}

/* ---------- one value of one week ---------- */

export type Unit = 'count' | 'hours' | 'minutes' | 'ratio' | 'usd' | 'times'
/** Which way is better for a metric; it colours its delta. */
export type Good = 'up' | 'down'

/** The tooltip of a point (or the "when" of a KPI) whose answer covers the last 4 weeks, not that week alone. */
export const QUIET_TIP = '4-week window'
/** What an N card says when the factory does not send its field (PRD 8.1): an older factory, or that part failed. */
export const NOT_REPORTED = 'not reported by this factory'
export const LIST_PRICE = 'list price, not a bill'
export const MERGE_RATE_NOTE = 'recent weeks read low until 30 days pass'

/**
 * One week's value. `quiet`: the answer is a 4-week window (`window.weeks: 4`), so the number is a rolling 4-week value,
 * drawn as a hollow dashed point and never counted as that week's own. Null always carries the reason, never 0.
 */
export type Cell = { value: number; quiet: boolean; reason: null } | { value: null; quiet: boolean; reason: string }

const missing = (reason: string, quiet = false): Cell => ({ value: null, quiet, reason })

/** How one digest field is read; a 4-week answer marks the value quiet. */
interface Reader { read: (dg: DigestResponse) => Cell }

/** Why a week before the factory's first run has no values (see `preInstallWeeks`). */
export const BEFORE_INSTALL = 'before the factory was installed'

/** A week as the cards read it: the cache's answer, or a week that ended before the factory was installed. */
export type Week = WeekResult | { state: 'before' } | undefined

/** Why a week that did not answer has no values. */
function weekReason(w: Exclude<Week, { state: 'ok' }>): string {
  if (!w || w.state === 'loading') return 'loading'
  if (w.state === 'before') return BEFORE_INSTALL
  return w.state === 'failed' ? 'the factory did not answer for this week' : "the factory can't be reached"
}

const WEEK_MS = 7 * 24 * 3600 * 1000

/** Whether the answer says `window.early`: the run log holds no row from before the Monday three weeks ahead of its week. */
const earlyWeek = (dg: DigestResponse): boolean =>
  !!dg.window && typeof dg.window === 'object' && (dg.window as { early?: unknown }).early === true

/** True when an answer holds nothing of its own week: no merge, no ending, no spend, no step. */
function emptyWeek(dg: DigestResponse): boolean {
  const none = (x: unknown) => x === undefined || x === null || (Array.isArray(x) && x.length === 0)
  return (mergedInWeek(dg) ?? 0) === 0 && none(dg.ended) && none(dg.spend) && none(dg.steps)
}

/**
 * The weeks of the period that ended before the factory was installed. An answer with `window.early` true says the run
 * log holds no row from before the Monday three weeks ahead of its own week (the factory's `isEarly`), so every week
 * that ended by then predates the first run: the newest such answer gives the latest bound. Those weeks are not idle
 * weeks with 0, so the cards show them as "—" with that reason. Only an answer with nothing in it is ever marked.
 */
export function preInstallWeeks(v: PeriodView): Set<string> {
  // The week's own Monday from its id: on a 4-week answer `window.start` may name the window's first Monday instead.
  let bound = Number.NEGATIVE_INFINITY
  for (const w of v.weeks) {
    const x = v.results[w], start = weekMonday(w)
    if (x?.state === 'ok' && start !== null && earlyWeek(x.data)) bound = Math.max(bound, start - 3 * WEEK_MS)
  }
  return new Set(v.weeks.filter(w => {
    const x = v.results[w], start = weekMonday(w)
    return x?.state === 'ok' && start !== null && start + WEEK_MS <= bound && emptyWeek(x.data)
  }))
}

function cellOf(w: Week, pick: Reader): Cell {
  if (w?.state !== 'ok') return missing(weekReason(w))
  const c = pick.read(w.data)
  return { ...c, quiet: fourWeekWindow(w.data) } as Cell
}

const countsOnly = (dg: DigestResponse) => !!dg.window && typeof dg.window === 'object' && (dg.window as { countsOnly?: unknown }).countsOnly === true
const inPeriod = (dg: DigestResponse) => (fourWeekWindow(dg) ? ' in the last 4 weeks' : ' this week')

type ResultField = 'timesNeeded' | 'hoursToLive' | 'waitingShare'

/** `results.<field>`; the reasons for null are the old Results page's, in its order. */
const fromResults = (field: ResultField): Reader => ({
  read(dg) {
    const r = dg.results && typeof dg.results === 'object' ? dg.results : null
    if (!r) return missing(NOT_REPORTED)
    const v = num(r[field])
    if (v !== null) return { value: v, quiet: false, reason: null }
    const merged = num(r.merged)
    if (merged === null) return missing(NOT_REPORTED)
    if (merged === 0) return missing(`no change was merged${inPeriod(dg)}`)
    if (countsOnly(dg)) return missing('too few merged changes')
    // The factory hides the two numbers about people together, and still sends the hours.
    if (field !== 'hoursToLive' && num(r.hoursToLive) !== null && num(r.timesNeeded) === null && num(r.waitingShare) === null)
      return missing('shown only to the sole owner, or with three or more reviewers')
    return missing('the factory could not work it out')
  },
})

/** The only heartbeat note that says why a row is null; the others ("reverts only", the list-price note) are labels. */
const NOT_MEASURED_NOTE = 'not measured'

/**
 * The factory-wide heartbeat row `n` (rates 0..1). Rows 3 and 6 count merged changes and row 5 opened pull requests,
 * so a count of 0 is why they are null.
 */
const fromHeartbeat = (n: number): Reader => ({
  read(dg) {
    const row = heartbeatRow(dg, n, false)
    if (!row) return missing('not reported by /v1/digest')
    const v = num(row.value)
    if (v !== null) return { value: v, quiet: false, reason: null }
    if (str(row.note) === NOT_MEASURED_NOTE) return missing(NOT_MEASURED_NOTE)
    if (num(row.count) === 0 && (n === 3 || n === 6)) return missing(`no change was merged${inPeriod(dg)}`)
    if (num(row.count) === 0 && n === 5) return missing(`no pull request was opened${inPeriod(dg)}`)
    return missing(countsOnly(dg) ? 'too few merged changes' : 'not measured this week')
  },
})

/* ---------- deltas (PRD 4.3) ---------- */

export interface Delta {
  /** "vs previous N weeks", N = period / 2. */
  label: string
  /** The older half's value and the newer half's: sums for counts and dollars, the mean of weekly values otherwise. */
  from: number
  to: number
  direction: 'up' | 'down' | 'flat'
  /** True when the change is good for the metric, false when bad, null when flat. */
  good: boolean | null
}

/** Fewer strict-week values than this in either half hides the badge. */
export const DELTA_MIN_WEEKS = 3

/**
 * The newer half of the period against the older half. Only strict-week values count (not quiet, not null); a half
 * with fewer than 3 of them hides the badge, so a 4-week period never shows one. `cells` are newest first.
 */
export function delta(cells: readonly Cell[], period: Period, agg: 'sum' | 'mean', good: Good): Delta | null {
  const half = period / 2
  const strict = (xs: readonly Cell[]) => xs.filter(c => c.value !== null && !c.quiet).map(c => c.value as number)
  const newer = strict(cells.slice(0, half)), older = strict(cells.slice(half, period))
  if (newer.length < DELTA_MIN_WEEKS || older.length < DELTA_MIN_WEEKS) return null
  const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
  const of = (xs: number[]) => (agg === 'sum' ? total(xs) : total(xs) / xs.length)
  const from = of(older), to = of(newer)
  // Means of different numbers of weeks differ in the last bits (0.1 against 0.10000000000000002): that is flat.
  const same = Math.abs(to - from) <= 1e-9 * Math.max(1, Math.abs(from), Math.abs(to))
  const direction = same ? 'flat' : to > from ? 'up' : 'down'
  return { label: `vs previous ${half} weeks`, from, to, direction, good: direction === 'flat' ? null : direction === good }
}

/* ---------- card models ---------- */

export type Tab = 'overview' | 'spend' | 'speed' | 'autonomy' | 'quality'
export const TABS: readonly Tab[] = ['overview', 'spend', 'speed', 'autonomy', 'quality']

/**
 * Where a card's number comes from. `chip` names the read and the field. `scope`: `app` cards follow the app picker;
 * `factory` cards have no per-app split (the source is factory-wide).
 */
export interface Source { chip: string; scope: 'app' | 'factory' }

interface CardBase {
  id: string
  title: string
  source: Source
  /** An app is picked and this card stays factory-wide: it shows an "all apps" chip. */
  allApps: boolean
  /** Fixed notes the card always shows (list price, merge-rate lag). */
  notes: string[]
}

/** One headline number. `when`: what it covers ("this week", or "last 4 weeks" from a quiet answer, "today"). */
export interface KpiCard extends CardBase {
  kind: 'kpi'
  unit: Unit
  value: number | null
  /** The value as text: "—" when null. */
  text: string
  reason: string | null
  when: string
  delta: Delta | null
  /** Runs today: the daily cap and how close it is. */
  cap?: { cap: number; ratio: number; tone: 'ok' | 'warn' | 'bad' }
  /** Health-gate trips: "measured on k of m apps", or why that is not known. */
  measuredOn?: string
}

export interface Point { week: string; label: string; value: number | null; quiet: boolean; reason: string | null; tip: string }

/** A weekly line, oldest first. Quiet points are drawn hollow and dashed with the tooltip "4-week window". */
export interface LineCard extends CardBase { kind: 'line'; unit: Unit; good: Good; points: Point[]; reported: boolean }

/** Waiting for a person against everything else, this week. */
export interface SplitCard extends CardBase {
  kind: 'split'; waiting: number | null; rest: number | null; reason: string | null; when: string
  /** The oldest week of the period's own waiting share, for "11 weeks ago: 58% waiting"; null unless it is a strict-week value. */
  ago: { weeks: number; waiting: number } | null
}

/** `sub`: a second value after the main one, e.g. "$3.10/change". */
export interface BarRow { label: string; value: number; sub?: string }
/** `everyApp`: the card compares every app while one app is picked (spend by app), so it says so instead of "all apps". */
export interface BarListCard extends CardBase { kind: 'bars'; unit: Unit; rows: BarRow[]; reason: string | null; everyApp?: boolean }

/** Bars per week, oldest first (merged per week). N values are the strict week, so no point is quiet. */
export interface WeekBarsCard extends CardBase { kind: 'weekBars'; unit: Unit; points: Point[] }

/** One week of a stacked chart: one value per series, in `series` order; null (with the reason) when not reported. */
export interface StackPoint { week: string; label: string; values: number[] | null; reason: string | null }
/** Stacked weekly values, oldest first (spend by model). */
/** `reason`: why there are no bands (no spend in the period, or not read yet), else null. */
export interface StackCard extends CardBase { kind: 'stack'; unit: Unit; series: string[]; weeks: StackPoint[]; reason: string | null }

/** One step kind: steps run in the period, this week's median minutes (or why not) and the weekly medians, oldest first. */
export interface StepRow { kind: StepKind; count: number; median: number | null; reason: string | null; medians: (number | null)[] }
export interface StepTableCard extends CardBase { kind: 'steps'; rows: StepRow[]; reason: string | null; when: string }

/** An N card (PRD 8.1) whose field no answered week carries: it says "not reported by this factory". */
export interface SlotCard extends CardBase { kind: 'slot'; reason: typeof NOT_REPORTED }

export type Card = KpiCard | LineCard | SplitCard | BarListCard | WeekBarsCard | StackCard | StepTableCard | SlotCard

export interface DashboardModel {
  period: Period
  /** Week labels, oldest first: each week's Monday ("Dec 7"). */
  labels: string[]
  tabs: Record<Tab, Card[]>
  /** Weeks failed, loading or not read; empty when every week answered. */
  caption: string
  /** Weeks of the period that answered; the summed cards say "k of n weeks reported" while it is under the period. */
  answered: number
  failed: number
  loading: number
  /** Why the Autonomy tab draws no charts (both of its numbers are null in every week answered), or null. */
  autonomyWhy: string | null
}

/** A value as the cards show it; null is "—", never 0. */
export function valueText(unit: Unit, v: number | null): string {
  if (v === null) return '—'
  switch (unit) {
    case 'count': return String(Math.round(v))
    case 'hours': return v < 1 ? `${Math.round(v * 60)} min` : `${Math.round(v * 10) / 10} h`
    case 'minutes': return `${Math.round(v * 10) / 10} min`
    case 'ratio': return `${Math.round(v * 100)}%`
    case 'usd': return `$${v.toFixed(2)}`
    case 'times': return String(Math.round(v * 10) / 10)
  }
}

const D = (field: string): Source => ({ chip: `digest · ${field}`, scope: 'factory' })
const N = (field: string): Source => ({ chip: `digest · ${field}`, scope: 'app' })
const S = (field: string): Source => ({ chip: `status · ${field}`, scope: 'factory' })

/** A D metric: one read, its unit, its good direction and how its halves compare. */
interface Metric { pick: Reader; unit: Unit; good: Good; agg: 'sum' | 'mean'; source: Source; notes?: string[] }

const HOURS_TO_LIVE: Metric = { pick: fromResults('hoursToLive'), unit: 'hours', good: 'down', agg: 'mean', source: D('results.hoursToLive') }
const TIMES_NEEDED: Metric = { pick: fromResults('timesNeeded'), unit: 'times', good: 'down', agg: 'mean', source: D('results.timesNeeded') }
const WAITING: Metric = { pick: fromResults('waitingShare'), unit: 'ratio', good: 'down', agg: 'mean', source: D('results.waitingShare') }
// Cost per merged change is dollars, but a per-change mean, so its halves compare means.
const COST: Metric = { pick: fromHeartbeat(6), unit: 'usd', good: 'down', agg: 'mean', source: D('heartbeat 6'), notes: [LIST_PRICE] }
const MERGE_RATE: Metric = { pick: fromHeartbeat(5), unit: 'ratio', good: 'up', agg: 'mean', source: D('heartbeat 5'), notes: [MERGE_RATE_NOTE] }
const FAIL_RATE: Metric = { pick: fromHeartbeat(3), unit: 'ratio', good: 'down', agg: 'mean', source: D('heartbeat 3') }
const GATE_TRIPS: Metric = { pick: fromHeartbeat(8), unit: 'count', good: 'down', agg: 'sum', source: D('heartbeat 8') }

/** Which apps measure health-gate trips: those whose `heartbeats[]` row 8 is not `not-measured` (they have a health job). */
export function gateMeasuredOn(w: Week): string {
  if (w?.state !== 'ok') return `apps measured: ${weekReason(w)}`
  const apps = Array.isArray(w.data.heartbeats) ? w.data.heartbeats.filter(h => h && typeof h === 'object') : null
  if (!apps) return `apps measured: ${NOT_REPORTED}`
  const k = apps.filter(h => (Array.isArray(h.rows) ? h.rows : []).some(r => r?.n === 8 && r.state !== 'not-measured')).length
  return `measured on ${k} of ${apps.length} app${apps.length === 1 ? '' : 's'}`
}

/* ---------- N fields (PRD 8.1): the strict week, by app ---------- */

/** Below this many merges of one app in the period, its spend per merged change is not shown (PRD 8.1). */
export const MIN_MERGES_FOR_RATIO = 10
/** The spend band of steps with no run, so no configured model (`model: null`). */
export const NO_MODEL = 'triage and session reviews'
export const ENDINGS_NOTE = 'endings, not distinct requests'
// Past weeks are read once and cached (only the current week is re-read), so a later undo shows after a reload.
/** The endings row of the merged changes taken back since. */
export const TAKEN_BACK = 'taken back'
export const TAKEN_BACK_NOTE = 'past weeks as of page load: a later undo shows on reload'
/** The most model bands the spend stack draws (one tone each); past it the smallest fold into OTHER_MODELS. */
export const MODEL_BANDS = 5
export const OTHER_MODELS = 'other models'
export const ENDED_STATES = ['merged', 'cancelled', 'expired', 'failed'] as const
/** The step kinds in the schema's order, for the steps table. */
export const STEP_KINDS: readonly StepKind[] = ['triage', 'spec', 'build', 'fix', 'verify', 'onboard', 'ask', 'scan', 'context-review', 'undo']

const objects = (x: unknown): Record<string, unknown>[] | null =>
  Array.isArray(x) ? x.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object') : null
const total = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0)

/** `window.mergedInWeek`, when the answer has it. */
export const mergedInWeek = (dg: DigestResponse): number | null =>
  dg.window && typeof dg.window === 'object' ? num((dg.window as { mergedInWeek?: unknown }).mergedInWeek) : null

/** The N fields one app picker value reads: `app` null is every app. Each returns null when the answer lacks the field. */
export function nFields(app: string | null) {
  const mine = (r: Record<string, unknown>) => app === null || r.app === app
  const sumOf = (rows: Record<string, unknown>[] | null, key: string, keep: (r: Record<string, unknown>) => boolean = () => true) =>
    rows === null ? null : total(rows.filter(r => mine(r) && keep(r)).map(r => num(r[key]) ?? 0))
  const failed = (dg: DigestResponse) => (dg.failedRuns && typeof dg.failedRuns === 'object' ? dg.failedRuns : null)
  return {
    /** Merges in the week: `window.mergedInWeek` for all apps; one app's `ended` merged rows. */
    merged: (dg: DigestResponse) => (app === null ? mergedInWeek(dg) : sumOf(objects(dg.ended), 'count', r => r.state === 'merged')),
    /** `ended` rows of the picked app (every app's for all apps). */
    ended: (dg: DigestResponse) => objects(dg.ended)?.filter(mine) ?? null,
    takenBack: (dg: DigestResponse) => sumOf(objects(dg.takenBack), 'count'),
    spendRows: (dg: DigestResponse) => objects(dg.spend)?.filter(mine) ?? null,
    spend: (dg: DigestResponse) => sumOf(objects(dg.spend), 'usd'),
    /** `steps` rows of the picked app; for all apps only the `app: null` rows (medians do not combine, counts would double). */
    steps: (dg: DigestResponse) => objects(dg.steps)?.filter(r => (app === null ? r.app === null : r.app === app)) ?? null,
    /** Failed runs: `failedRuns.total` for all apps; one app's `byReason` rows. */
    failedRuns: (dg: DigestResponse) => {
      const f = failed(dg)
      if (!f) return null
      return app === null ? num(f.total) : sumOf(objects(f.byReason), 'count')
    },
    failReasons: (dg: DigestResponse) => objects(failed(dg)?.byReason)?.filter(mine) ?? null,
  }
}

/** One week of an N field: never quiet (the strict week even on a 4-week answer); a missing field is not reported. */
function nCell(w: Week, read: (dg: DigestResponse) => number | null | { reason: string }): Cell {
  if (w?.state !== 'ok') return missing(weekReason(w))
  const v = read(w.data)
  if (v === null) return missing(NOT_REPORTED)
  return typeof v === 'number' ? { value: v, quiet: false, reason: null } : missing(v.reason)
}

/** One app's (or every app's) median minutes of a step kind in the week, or why there is none. */
function stepMedian(rows: Record<string, unknown>[] | null, kind: StepKind): number | null | { reason: string } {
  if (rows === null) return null
  const row = rows.find(r => r.kind === kind)
  if (!row || num(row.count) === 0) return { reason: `no ${kind} step ended this week` }
  return num(row.medianMinutes) ?? { reason: `no ${kind} step ended ok this week` }
}

/** What the Runs today card reads of /v1/status: `dailyRuns`, which an answer may lack. */
export type DailyRuns = { dailyRuns?: Partial<StatusResponse['dailyRuns']> | null }

/** Builds every card of every tab. `status`: the last /v1/status answer's `dailyRuns`, or null when none answered.
 *  `app`: the app picked, or null for all apps. */
export function toDashboard(v: PeriodView, status: DailyRuns | null, app: string | null): DashboardModel {
  const { period, weeks } = v
  // Weeks before the factory was installed read as such, not as idle weeks of 0 (preInstallWeeks).
  const pre = preInstallWeeks(v)
  const at = (w: string): Week => (pre.has(w) ? { state: 'before' } : v.results[w])
  const newest = at(weeks[0])
  const cells = (m: Metric) => weeks.map(w => cellOf(at(w), m.pick))
  const base = (id: string, title: string, source: Source, notes: string[] = []): CardBase =>
    ({ id, title, source, allApps: app !== null && source.scope === 'factory', notes })

  const kpi = (id: string, title: string, m: Metric): KpiCard => {
    const cs = cells(m), now = cs[0] ?? missing('loading')
    return {
      ...base(id, title, m.source, m.notes), kind: 'kpi', unit: m.unit, value: now.value, text: valueText(m.unit, now.value),
      reason: now.reason, when: now.quiet ? 'last 4 weeks' : 'this week', delta: delta(cs, period, m.agg, m.good),
    }
  }
  const line = (id: string, title: string, m: Metric): LineCard => {
    const points = weeks.map(w => {
      const c = cellOf(at(w), m.pick)
      return { week: w, label: weekLabel(w), value: c.value, quiet: c.quiet, reason: c.reason, tip: c.reason ?? (c.quiet ? QUIET_TIP : w) }
    }).reverse()
    return { ...base(id, title, m.source, m.notes), kind: 'line', unit: m.unit, good: m.good, points, reported: points.some(p => p.value !== null) }
  }
  const slot = (id: string, title: string, field: string, notes: string[] = []): SlotCard =>
    ({ ...base(id, title, N(field), notes), kind: 'slot', reason: NOT_REPORTED })

  const runsToday = (): KpiCard => {
    const card = { ...base('runsToday', 'Runs today', S('dailyRuns')), kind: 'kpi' as const, unit: 'count' as const, when: 'today', delta: null }
    const used = num(status?.dailyRuns?.used), cap = num(status?.dailyRuns?.cap)
    if (used === null || cap === null) {
      return { ...card, value: null, text: '—', reason: status ? 'dailyRuns not reported by /v1/status' : '/v1/status did not answer' }
    }
    const ratio = cap > 0 ? used / cap : used > 0 ? 1 : 0
    return { ...card, value: used, text: `${used}/${cap}`, reason: null,
      cap: { cap, ratio: Math.min(1, Math.max(0, ratio)), tone: ratio >= 1 ? 'bad' : ratio >= 0.8 ? 'warn' : 'ok' } }
  }

  const split = (): SplitCard => {
    const c = cellOf(newest, WAITING.pick)
    const old = weeks.length > 1 ? cellOf(at(weeks[weeks.length - 1]), WAITING.pick) : null
    return { ...base('waitingSplit', 'Where the time goes', WAITING.source), kind: 'split',
      waiting: c.value, rest: c.value === null ? null : 1 - c.value, reason: c.reason, when: c.quiet ? 'last 4 weeks' : 'this week',
      ago: old && old.value !== null && !old.quiet && weeks.length > 1 ? { weeks: weeks.length - 1, waiting: old.value } : null }
  }

  // Refusals are the week's own in every answer, so the period's are summed per check (quiet weeks included).
  const refusals = (): BarListCard => {
    const by = new Map<string, number>()
    let read = 0
    for (const w of weeks) {
      const x = v.results[w]
      if (x?.state !== 'ok' || !Array.isArray(x.data.refusals)) continue
      read++
      for (const r of x.data.refusals) {
        const check = str(r?.check), n = num(r?.count)
        if (check && n !== null) by.set(check, (by.get(check) ?? 0) + n)
      }
    }
    const rows = [...by].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
    return { ...base('refusals', 'Refusals by check', D('refusals')), kind: 'bars', unit: 'count', rows,
      reason: read === 0 ? 'no week of the period answered' : rows.length === 0 ? 'no refusals in the period' : null }
  }

  const gateTrips = (): KpiCard => ({ ...kpi('gateTrips', 'Health-gate trips', GATE_TRIPS), measuredOn: gateMeasuredOn(newest) })

  /* N cards (PRD 8.1). A field that no answered week carries makes the card a slot; a week without it is null. */
  const nf = nFields(app)
  const answered = weeks.flatMap(w => { const x = v.results[w]; return x?.state === 'ok' ? [x.data] : [] })
  const label = weekLabel
  /** The card, or its slot when no answered week has the field `has` looks for. */
  const orSlot = <C extends Card>(has: (dg: DigestResponse) => unknown, id: string, title: string, field: string, notes: string[], make: () => C): C | SlotCard =>
    answered.length > 0 && answered.every(dg => has(dg) === null) ? slot(id, title, field, notes) : make()
  const nCells = (read: (dg: DigestResponse) => number | null | { reason: string }) => weeks.map(w => nCell(at(w), read))
  /** Why a card over the period has nothing: the newest week's reason that is not "loading", else "loading". */
  const whyNone = (cs: readonly Cell[]) => cs.find(c => c.reason !== null && c.reason !== 'loading')?.reason ?? 'loading'

  /**
   * The delta of an N card. Sums of halves that reported different numbers of weeks would show a missing week as a
   * change, so their badge hides (a narrowing of PRD 4.3, which compares the sums).
   */
  const nDelta = (cs: readonly Cell[], agg: 'sum' | 'mean', good: Good) => {
    const strict = (xs: readonly Cell[]) => xs.filter(c => c.value !== null && !c.quiet).length
    if (agg === 'sum' && strict(cs.slice(0, period / 2)) !== strict(cs.slice(period / 2, period))) return null
    return delta(cs, period, agg, good)
  }
  /** A period total (merges, dollars, counts): the sum of the weeks that reported it. */
  const sumKpi = (id: string, title: string, field: string, read: (dg: DigestResponse) => number | null, unit: Unit, good: Good | null, notes: string[] = []) =>
    orSlot(read, id, title, field, notes, (): KpiCard => {
      const cs = nCells(read)
      const known = cs.flatMap(c => (c.value === null ? [] : [c.value]))
      const value = known.length ? total(known) : null
      return {
        ...base(id, title, N(field), notes), kind: 'kpi', unit, value, text: valueText(unit, value), reason: value === null ? whyNone(cs) : null,
        // A week before the install is not missing: it is covered, with nothing in it.
        when: known.length + pre.size === period ? `last ${period} weeks` : `${known.length + pre.size} of ${period} weeks reported`,
        delta: good === null ? null : nDelta(cs, 'sum', good),
      }
    })
  /** This week's value of an N field. */
  const weekKpi = (id: string, title: string, field: string, read: (dg: DigestResponse) => number | null | { reason: string },
    has: (dg: DigestResponse) => unknown, unit: Unit, agg: 'sum' | 'mean', good: Good, notes: string[] = []) =>
    orSlot(has, id, title, field, notes, (): KpiCard => {
      const cs = nCells(read), now = cs[0] ?? missing('loading')
      return {
        ...base(id, title, N(field), notes), kind: 'kpi', unit, value: now.value, text: valueText(unit, now.value), reason: now.reason,
        when: 'this week', delta: nDelta(cs, agg, good),
      }
    })
  /** A period's rows added up by `key` (endings by state, spend by step, failed runs by reason), most first. */
  const sumBy = (id: string, title: string, field: string, rowsOf: (dg: DigestResponse) => Record<string, unknown>[] | null,
    key: string, value: string, unit: Unit, empty: string, notes: string[] = [], order?: readonly string[]) =>
    orSlot(rowsOf, id, title, field, notes, (): BarListCard => {
      const by = new Map<string, number>((order ?? []).map(k => [k, 0]))
      const cs = weeks.map(w => nCell(at(w), dg => (rowsOf(dg) === null ? null : 0)))
      for (const dg of answered) for (const r of rowsOf(dg) ?? []) {
        const k = str(r[key]), n = num(r[value])
        if (k && n !== null) by.set(k, (by.get(k) ?? 0) + n)
      }
      const rows = [...by].map(([l, n]) => ({ label: l, value: n }))
      if (!order) rows.sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
      const reported = cs.some(c => c.value !== null)
      return { ...base(id, title, N(field), notes), kind: 'bars', unit, rows: reported && rows.some(r => r.value > 0) ? rows : [],
        reason: !reported ? whyNone(cs) : rows.some(r => r.value > 0) ? null : empty }
    })

  /**
   * How requests ended, by state, and then the merged changes taken back since (the mock's last row): from `takenBack`,
   * only when the period's answers carry it. It overlaps merged (a taken-back change was merged first), so it is a row
   * of its own, never subtracted.
   */
  const endings = () => {
    const c = sumBy('endings', 'How requests ended', 'ended', nf.ended, 'state', 'count', 'count', 'nothing ended in the period', [ENDINGS_NOTE], ENDED_STATES)
    if (c.kind !== 'bars' || c.rows.length === 0) return c
    const back = answered.map(nf.takenBack).filter((n): n is number => n !== null)
    return back.length ? { ...c, rows: [...c.rows, { label: TAKEN_BACK, value: total(back) }] } : c
  }

  const mergedField = app === null ? 'window.mergedInWeek' : 'ended'
  const mergedWeeks = () => orSlot(nf.merged, 'mergedWeeks', 'Merged changes per week', mergedField, [], (): WeekBarsCard => {
    const points = weeks.map(w => {
      const c = nCell(at(w), nf.merged)
      return { week: w, label: label(w), value: c.value, quiet: false, reason: c.reason, tip: c.reason ?? w }
    }).reverse()
    return { ...base('mergedWeeks', 'Merged changes per week', N(mergedField)), kind: 'weekBars', unit: 'count', points }
  })

  const spendByModel = () => orSlot(nf.spendRows, 'spendByModel', 'Spend per week, by model', 'spend', [LIST_PRICE], (): StackCard => {
    const per = weeks.map(w => {
      const x = at(w)
      const rows = x?.state === 'ok' ? nf.spendRows(x.data) : null
      const by = new Map<string, number>()
      for (const r of rows ?? []) {
        const usd = num(r.usd)
        if (usd !== null) { const m = str(r.model) ?? NO_MODEL; by.set(m, (by.get(m) ?? 0) + usd) }
      }
      return { week: w, rows, by, reason: x?.state !== 'ok' ? weekReason(x) : rows === null ? NOT_REPORTED : null }
    })
    const sums = new Map<string, number>()
    for (const p of per) for (const [m, usd] of p.by) sums.set(m, (sums.get(m) ?? 0) + usd)
    // Biggest model first; past MODEL_BANDS the smallest share one band, so no two bands share a tone; the run-less band last.
    const named = [...sums].filter(([m]) => m !== NO_MODEL).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([m]) => m)
    const kept = named.length > MODEL_BANDS ? named.slice(0, MODEL_BANDS - 1) : named
    const series = [...kept, ...(kept.length < named.length ? [OTHER_MODELS] : []), ...(sums.has(NO_MODEL) ? [NO_MODEL] : [])]
    const band = (m: string) => (m === NO_MODEL || kept.includes(m) ? m : OTHER_MODELS)
    const valuesOf = (by: Map<string, number>) => {
      const v = new Map<string, number>()
      for (const [m, usd] of by) v.set(band(m), (v.get(band(m)) ?? 0) + usd)
      return series.map(s => v.get(s) ?? 0)
    }
    const points = per.map(p => ({ week: p.week, label: label(p.week), values: p.rows === null ? null : valuesOf(p.by), reason: p.reason })).reverse()
    const reported = per.some(p => p.rows !== null)
    return { ...base('spendByModel', 'Spend per week, by model', N('spend'), [LIST_PRICE]), kind: 'stack', unit: 'usd', series, weeks: points,
      reason: !reported ? (per.find(p => p.reason !== null && p.reason !== 'loading')?.reason ?? 'loading') : series.length === 0 ? 'no model spend in the period' : null }
  })

  // Every app's spend over the period; an app's spend per merged change only with 10+ of its merges, over the weeks that
  // reported both spend and endings. It compares the apps, so it does not follow the app picker (PRD 4.2 "n/a"): with an
  // app picked it says "all apps".
  const spendByApp = () => orSlot(dg => objects(dg.spend), 'spendByApp', 'Spend by app', 'spend', [LIST_PRICE], (): BarListCard => {
    const usd = new Map<string, number>(), both = new Map<string, number>(), merges = new Map<string, number>()
    let reported = 0
    for (const dg of answered) {
      const spend = objects(dg.spend), ended = objects(dg.ended)
      if (spend === null) continue
      reported++
      for (const r of spend) {
        const a = str(r.app), n = num(r.usd)
        if (!a || n === null) continue
        usd.set(a, (usd.get(a) ?? 0) + n)
        if (ended !== null) both.set(a, (both.get(a) ?? 0) + n)
      }
      if (ended !== null) for (const r of ended) {
        const a = str(r.app), n = num(r.count)
        if (a && n !== null && r.state === 'merged') merges.set(a, (merges.get(a) ?? 0) + n)
      }
    }
    const rows = [...usd].map(([a, n]): BarRow => {
      const m = merges.get(a) ?? 0
      return { label: a, value: n, ...(m >= MIN_MERGES_FOR_RATIO ? { sub: `${valueText('usd', (both.get(a) ?? 0) / m)}/change` } : {}) }
    }).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
    const cs = weeks.map(w => nCell(at(w), dg => (objects(dg.spend) === null ? null : 0)))
    // Its own split, so no "all apps" chip (whose tooltip says there is none): with an app picked it says "Every app".
    return { ...base('spendByApp', 'Spend by app', N('spend'), [LIST_PRICE]), kind: 'bars', unit: 'usd', rows, everyApp: app !== null,
      reason: reported === 0 ? whyNone(cs) : rows.length === 0 ? 'no model spend in the period' : null }
  })

  const stepTable = () => orSlot(nf.steps, 'stepTable', 'Time per step', 'steps', [], (): StepTableCard => {
    const cs = weeks.map(w => nCell(at(w), dg => (nf.steps(dg) === null ? null : 0)))
    const seen = new Set<string>(answered.flatMap(dg => (nf.steps(dg) ?? []).filter(r => (num(r.count) ?? 0) > 0).map(r => String(r.kind))))
    const rows = STEP_KINDS.filter(k => seen.has(k)).map((kind): StepRow => {
      const now = nCell(newest, dg => stepMedian(nf.steps(dg), kind))
      const count = total(answered.flatMap(dg => (nf.steps(dg) ?? []).filter(r => r.kind === kind).map(r => num(r.count) ?? 0)))
      const medians = [...weeks].reverse().map(w => nCell(at(w), dg => stepMedian(nf.steps(dg), kind)).value)
      return { kind, count, median: now.value, reason: now.reason, medians }
    })
    const reported = cs.some(c => c.value !== null)
    return { ...base('stepTable', 'Time per step', N('steps')), kind: 'steps', rows, when: 'this week',
      reason: !reported ? whyNone(cs) : rows.length === 0 ? 'no step ended in the period' : null }
  })

  const tabs: Record<Tab, Card[]> = {
    overview: [
      sumKpi('merged', 'Changes merged', mergedField, nf.merged, 'count', 'up'),
      kpi('hoursToLive', 'Request to live', HOURS_TO_LIVE),
      kpi('costPerMerged', 'Cost per merged change', COST),
      kpi('timesNeeded', 'Times you were needed', TIMES_NEEDED),
      mergedWeeks(),
      split(),
      endings(),
    ],
    spend: [
      sumKpi('spendPeriod', 'Model spend', 'spend', nf.spend, 'usd', 'down', [LIST_PRICE]),
      kpi('costPerMerged', 'Cost per merged change', COST),
      weekKpi('spendWeek', 'Spend this week', 'spend', nf.spend, nf.spend, 'usd', 'sum', 'down', [LIST_PRICE]),
      runsToday(),
      spendByModel(),
      spendByApp(),
      sumBy('spendByStep', 'Spend by step', 'spend', nf.spendRows, 'stepKind', 'usd', 'usd', 'no model spend in the period', [LIST_PRICE]),
      line('costLine', 'Cost per merged change', COST),
    ],
    speed: [
      kpi('hoursToLive', 'Request to live', HOURS_TO_LIVE),
      kpi('mergeRate', 'Merge rate', MERGE_RATE),
      weekKpi('buildMedian', 'Build step', 'steps', dg => stepMedian(nf.steps(dg), 'build'), nf.steps, 'minutes', 'mean', 'down'),
      // Steps run is neither good nor bad, so it has no coloured delta.
      sumKpi('stepsRun', 'Steps run', 'steps', dg => { const r = nf.steps(dg); return r === null ? null : total(r.map(x => num(x.count) ?? 0)) }, 'count', null),
      line('hoursLine', 'Request to live', HOURS_TO_LIVE),
      stepTable(),
    ],
    autonomy: [
      line('timesNeededLine', 'Times you were needed per merged change', TIMES_NEEDED),
      line('waitingLine', 'Waiting for a person', WAITING),
    ],
    quality: [
      kpi('failRate', 'Change fail rate', FAIL_RATE),
      sumKpi('takenBack', 'Taken back', 'takenBack', nf.takenBack, 'count', 'down', [TAKEN_BACK_NOTE]),
      gateTrips(),
      sumKpi('failedRuns', 'Failed runs', 'failedRuns', nf.failedRuns, 'count', 'down'),
      line('failRateLine', 'Change fail rate', FAIL_RATE),
      refusals(),
      sumBy('failReasons', 'Why runs failed', 'failedRuns', nf.failReasons, 'reason', 'count', 'count', 'no run failed in the period'),
    ],
  }

  // The Autonomy tab says why instead of drawing two empty lines: the newest answered week's reason.
  const okWeeks = weeks.filter(w => v.results[w]?.state === 'ok')
  const people = okWeeks.map(w => [cellOf(at(w), TIMES_NEEDED.pick), cellOf(at(w), WAITING.pick)])
  const autonomyWhy = okWeeks.length > 0 && people.every(([a, b]) => a.value === null && b.value === null) ? people[0][0].reason : null

  const failed = weeks.filter(w => v.results[w]?.state === 'failed').length
  const loading = weeks.filter(w => !v.results[w] || v.results[w]?.state === 'loading').length
  const unreachable = weeks.filter(w => v.results[w]?.state === 'unreachable').length
  const plural = (n: number) => `${n} week${n === 1 ? '' : 's'}`
  const caption = [
    ...(failed ? [`${plural(failed)} failed`] : []),
    ...(loading ? [`${plural(loading)} loading`] : []),
    ...(unreachable ? [`${plural(unreachable)} not read: the factory can't be reached`] : []),
  ].join(' · ')

  return { period, labels: [...weeks].reverse().map(weekLabel), tabs, caption, answered: okWeeks.length, failed, loading, autonomyWhy }
}
