// Pure card models for the Dashboard (specs/dashboard/prd.md §4, §5, §7): one /v1/digest answer per ISO week of the
// period, plus /v1/status. Components render these models only; nothing here renders a response generically.
// D cards read the digest fields the vendored schema has; S cards read status. N cards (PRD 8.1: digest fields the
// factory does not serve yet) are slots that say "not reported by this factory": their fields are neither typed nor read.
import type { DigestResponse, StatusResponse } from './api.ts'
import type { DigestCache } from './live.ts'
import { fourWeekWindow, heartbeatRow, weeksEnding, type WeekResult } from './metrics.ts'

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

export type Unit = 'count' | 'hours' | 'ratio' | 'usd' | 'times'
/** Which way is better for a metric; it colours its delta. */
export type Good = 'up' | 'down'

/** The tooltip of a point (or the "when" of a KPI) whose answer covers the last 4 weeks, not that week alone. */
export const QUIET_TIP = '4-week window'
/** What an N card says until the factory serves its field (PRD 8.1). */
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

/** Why a week that did not answer has no values. */
function weekReason(w: Exclude<WeekResult, { state: 'ok' }> | undefined): string {
  if (!w || w.state === 'loading') return 'loading'
  return w.state === 'failed' ? 'the factory did not answer for this week' : "the factory can't be reached"
}

function cellOf(w: WeekResult | undefined, pick: Reader): Cell {
  if (w?.state !== 'ok') return missing(weekReason(w))
  const c = pick.read(w.data)
  return { ...c, quiet: fourWeekWindow(w.data) } as Cell
}

const countsOnly = (dg: DigestResponse) => !!dg.window && typeof dg.window === 'object' && (dg.window as { countsOnly?: unknown }).countsOnly === true
const inPeriod = (dg: DigestResponse) => (fourWeekWindow(dg) ? ' in the last 4 weeks' : ' this week')

type ResultField = 'timesNeeded' | 'hoursToLive' | 'waitingShare'

/** `results.<field>`; the reasons for null are the Results page's (`resultsView`), in its order. */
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
export interface SplitCard extends CardBase { kind: 'split'; waiting: number | null; rest: number | null; reason: string | null; when: string }

export interface BarRow { label: string; value: number }
export interface BarListCard extends CardBase { kind: 'bars'; unit: Unit; rows: BarRow[]; reason: string | null }

/** An N card (PRD 8.1): its field is not served yet, so it says "not reported by this factory". */
export interface SlotCard extends CardBase { kind: 'slot'; reason: typeof NOT_REPORTED }

export type Card = KpiCard | LineCard | SplitCard | BarListCard | SlotCard

export interface DashboardModel {
  period: Period
  /** Week labels, oldest first ("W49"). */
  labels: string[]
  tabs: Record<Tab, Card[]>
  /** Weeks failed, loading or not read; empty when every week answered. */
  caption: string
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
export function gateMeasuredOn(w: WeekResult | undefined): string {
  if (w?.state !== 'ok') return `apps measured: ${weekReason(w)}`
  const apps = Array.isArray(w.data.heartbeats) ? w.data.heartbeats.filter(h => h && typeof h === 'object') : null
  if (!apps) return `apps measured: ${NOT_REPORTED}`
  const k = apps.filter(h => (Array.isArray(h.rows) ? h.rows : []).some(r => r?.n === 8 && r.state !== 'not-measured')).length
  return `measured on ${k} of ${apps.length} app${apps.length === 1 ? '' : 's'}`
}

/** What the Runs today card reads of /v1/status: `dailyRuns`, which an answer may lack. */
export type DailyRuns = { dailyRuns?: Partial<StatusResponse['dailyRuns']> | null }

/** Builds every card of every tab. `status`: the last /v1/status answer's `dailyRuns`, or null when none answered.
 *  `app`: the app picked, or null for all apps. */
export function toDashboard(v: PeriodView, status: DailyRuns | null, app: string | null): DashboardModel {
  const { period, weeks } = v
  const newest = v.results[weeks[0]]
  const cells = (m: Metric) => weeks.map(w => cellOf(v.results[w], m.pick))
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
      const c = cellOf(v.results[w], m.pick)
      return { week: w, label: w.slice(5), value: c.value, quiet: c.quiet, reason: c.reason, tip: c.reason ?? (c.quiet ? QUIET_TIP : w) }
    }).reverse()
    return { ...base(id, title, m.source, m.notes), kind: 'line', unit: m.unit, good: m.good, points, reported: points.some(p => p.value !== null) }
  }
  const slot = (id: string, title: string, field: string, notes: string[] = []): SlotCard =>
    ({ ...base(id, title, N(field), notes), kind: 'slot', reason: NOT_REPORTED })

  const runsToday = (): KpiCard => {
    const card = { ...base('runsToday', 'Runs today vs cap', S('dailyRuns')), kind: 'kpi' as const, unit: 'count' as const, when: 'today', delta: null }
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
    return { ...base('waitingSplit', 'Waiting for a person / everything else', WAITING.source), kind: 'split',
      waiting: c.value, rest: c.value === null ? null : 1 - c.value, reason: c.reason, when: c.quiet ? 'last 4 weeks' : 'this week' }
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

  const tabs: Record<Tab, Card[]> = {
    overview: [
      slot('merged', 'Changes merged', 'window.mergedInWeek'),
      kpi('hoursToLive', 'Request to live', HOURS_TO_LIVE),
      kpi('costPerMerged', 'Cost per merged change', COST),
      kpi('timesNeeded', 'Times you were needed', TIMES_NEEDED),
      slot('mergedWeeks', 'Merged per week', 'window.mergedInWeek'),
      split(),
      slot('endings', 'How requests ended', 'ended'),
    ],
    spend: [
      slot('spendPeriod', 'Model spend', 'spend', [LIST_PRICE]),
      kpi('costPerMerged', 'Cost per merged change', COST),
      slot('spendWeek', 'Spend this week', 'spend', [LIST_PRICE]),
      runsToday(),
      slot('spendByModel', 'Spend per week by model', 'spend', [LIST_PRICE]),
      slot('spendByApp', 'Spend by app', 'spend', [LIST_PRICE]),
      slot('spendByStep', 'Spend by step kind', 'spend', [LIST_PRICE]),
      line('costLine', 'Cost per merged change', COST),
    ],
    speed: [
      kpi('hoursToLive', 'Request to live', HOURS_TO_LIVE),
      kpi('mergeRate', 'Merge rate', MERGE_RATE),
      slot('buildMedian', 'Build step median', 'steps'),
      slot('stepsRun', 'Steps run', 'steps'),
      line('hoursLine', 'Request to live', HOURS_TO_LIVE),
      slot('stepTable', 'Median minutes per step kind', 'steps'),
    ],
    autonomy: [
      line('timesNeededLine', 'Times you were needed', TIMES_NEEDED),
      line('waitingLine', 'Waiting share', WAITING),
    ],
    quality: [
      kpi('failRate', 'Change fail rate', FAIL_RATE),
      slot('takenBack', 'Taken back', 'takenBack'),
      gateTrips(),
      slot('failedRuns', 'Failed runs', 'failedRuns'),
      line('failRateLine', 'Change fail rate', FAIL_RATE),
      refusals(),
      slot('failReasons', 'Why runs failed', 'failedRuns'),
    ],
  }

  // The Autonomy tab says why instead of drawing two empty lines: the newest answered week's reason.
  const answered = weeks.filter(w => v.results[w]?.state === 'ok')
  const people = answered.map(w => [cellOf(v.results[w], TIMES_NEEDED.pick), cellOf(v.results[w], WAITING.pick)])
  const autonomyWhy = answered.length > 0 && people.every(([a, b]) => a.value === null && b.value === null) ? people[0][0].reason : null

  const failed = weeks.filter(w => v.results[w]?.state === 'failed').length
  const loading = weeks.filter(w => !v.results[w] || v.results[w]?.state === 'loading').length
  const unreachable = weeks.filter(w => v.results[w]?.state === 'unreachable').length
  const plural = (n: number) => `${n} week${n === 1 ? '' : 's'}`
  const caption = [
    ...(failed ? [`${plural(failed)} failed`] : []),
    ...(loading ? [`${plural(loading)} loading`] : []),
    ...(unreachable ? [`${plural(unreachable)} not read: the factory can't be reached`] : []),
  ].join(' · ')

  return { period, labels: [...weeks].reverse().map(w => w.slice(5)), tabs, caption, failed, loading, autonomyWhy }
}
