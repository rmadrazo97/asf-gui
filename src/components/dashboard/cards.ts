// Card models (src/dashboard.ts) onto the chart components' props (./types.ts). Pure, so the screen only lays out what
// these return. The two layers differ on purpose: the models keep the digest's meaning (a delta's halves, a 'times'
// unit, fixed notes), the components only draw.
import {
  LIST_PRICE, NO_MODEL, type Card, type Tab, type Delta, type KpiCard, type LineCard, type SlotCard, type StackCard, type BarListCard,
  type Unit as ModelUnit, type WeekBarsCard,
} from '../../dashboard.ts'
import type { BarListRow, ChartTone, KpiCardProps, KpiDelta, StackWeeksProps, Unit, WeekPoint } from './types.ts'

/** A model unit as the charts write it. Model rates are 0..1, so nothing maps to `percent`. */
export const UNIT: Record<ModelUnit, Unit> = { count: 'count', hours: 'hours', minutes: 'minutes', ratio: 'ratio', usd: 'usd', times: 'count' }

/** The chip's read and its field: "digest · results.hoursToLive" is the factory digest, field results.hoursToLive. */
export function sourceOf(chip: string): { source: string; detail: string } {
  const [read, ...field] = chip.split(' · ')
  return { source: read === 'status' ? 'Factory status' : 'Factory digest', detail: `/v1/${read}${field.length ? ` · ${field.join(' · ')}` : ''}` }
}

/** The badge of a delta: a signed percent of the older half. From a 0 half the percent is not finite and KpiCard hides it. */
export function kpiDelta(d: Delta | null): KpiDelta | null {
  if (!d) return null
  const percent = d.direction === 'flat' ? 0 : ((d.to - d.from) / Math.abs(d.from)) * 100
  return { percent, good: d.good === true, versus: d.label }
}

/**
 * The KPIs of a tab: the first four cards of Overview, Spend, Speed and Quality (PRD §4.2). The N slots among them are
 * KPIs too; every other slot is a chart.
 */
export const KPI_SLOTS: ReadonlySet<string> = new Set(['merged', 'spendPeriod', 'spendWeek', 'buildMedian', 'stepsRun', 'takenBack', 'failedRuns'])
export const isKpi = (c: Card): c is KpiCard | SlotCard => c.kind === 'kpi' || (c.kind === 'slot' && KPI_SLOTS.has(c.id))

/** The '?' tooltip: the fixed notes (list price, merge-rate lag), which apps are measured, and the field read. */
const helpOf = (c: Card): string => {
  const parts = [...c.notes, ...(c.kind === 'kpi' && c.measuredOn ? [c.measuredOn] : []), `Read from ${sourceOf(c.source.chip).detail}`]
  return parts.join('. ')
}

/** What a KPI's number is, as the mock's line under it says it; the period or "last 4 weeks" is added by `kpiNote`. */
const KPI_WHAT: Record<string, string> = {
  hoursToLive: 'median', buildMedian: 'median', costPerMerged: LIST_PRICE, spendPeriod: LIST_PRICE, timesNeeded: 'per merged change',
  mergeRate: 'of PRs merged within 30 days', failRate: 'merges reverted', spendWeek: 'list price, incl. failed runs',
  takenBack: 'merged, then undone', failedRuns: 'incl. retried',
}

/**
 * The line under a KPI's value. A week KPI says what it is ("median, this week"), and "last 4 weeks" from a quiet answer
 * (PRD 4.3). A period KPI says what it is, and its weeks when not all of them reported. With nothing else to say, a
 * shown change badge's "vs previous N weeks" takes the line (KpiCard), as on the mock's Changes merged.
 */
function kpiNote(c: KpiCard, period: number | null, badge: boolean): string | undefined {
  const what = c.measuredOn ?? KPI_WHAT[c.id]
  if (c.when === 'today') return what
  const week = c.when === 'this week' || c.when === 'last 4 weeks'
  if (week) return what === 'median' ? `median, ${c.when}` : c.when === 'this week' ? what : what ? `${c.when} · ${what}` : c.when
  const whole = period !== null && c.when === `last ${period} weeks`
  if (c.id === 'failedRuns') return `${c.when}, ${what}`
  if (what) return whole ? what : `${c.when} · ${what}`
  return whole && badge ? undefined : c.when
}

/** A KPI or a KPI slot as KpiCard props. `period`: the weeks shown, so a period KPI that covers them all says only what it is. */
export function kpiProps(c: KpiCard | SlotCard, period: number | null = null): KpiCardProps {
  const { source, detail } = sourceOf(c.source.chip)
  const common = { label: c.title, source, sourceDetail: detail, allApps: c.allApps, help: helpOf(c) }
  if (c.kind === 'slot') return { ...common, value: null, unit: 'count', reason: c.reason, newField: true }
  const delta = kpiDelta(c.delta)
  const badge = c.value !== null && delta !== null && Number.isFinite(delta.percent)
  const of = c.cap ? `/ ${c.cap.cap} cap` : undefined
  const meter = c.cap ? { ratio: c.cap.ratio, tone: c.cap.tone === 'ok' ? 'ink' as const : c.cap.tone === 'warn' ? 'orange' as const : 'red' as const } : undefined
  return { ...common, value: c.value, unit: UNIT[c.unit], of, meter, reason: c.reason ?? undefined, delta, note: kpiNote(c, period, badge) }
}

/** A line or week-bars card's points, oldest first; quiet points keep `quiet`, null ones their reason. */
export const linePoints = (c: LineCard | WeekBarsCard): WeekPoint[] =>
  c.points.map(p => ({ label: p.label, value: p.value, quiet: p.quiet, ...(p.reason ? { reason: p.reason } : {}) }))

// One tone per model band, the mock's: the mapper draws at most MODEL_BANDS of them, so none repeats.
const STACK_TONES: ChartTone[] = ['violet', 'blue', 'orange', 'green', 'red']

/** Spend by model as stacked bands: a tone per model in turn, the run-less band (triage and session reviews) grey. */
export function stackProps(c: StackCard): StackWeeksProps {
  let i = 0
  return {
    title: c.title, unit: UNIT[c.unit],
    series: c.series.map(name => ({ name, tone: name === NO_MODEL ? 'grey' : STACK_TONES[i++ % STACK_TONES.length] })),
    weeks: c.weeks.map(w => ({ label: w.label, values: w.values, ...(w.reason ? { reason: w.reason } : {}) })),
  }
}

/** The colour of a line chart: the mock draws every line violet but the change fail rate, which is red. */
export const LINE_TONE: Record<string, ChartTone> = { failRateLine: 'red' }
/** Lines the mock fills under; the cost line is a bare line. */
export const LINE_AREA: ReadonlySet<string> = new Set(['hoursLine', 'timesNeededLine', 'waitingLine', 'failRateLine'])

/** How requests ended: the mock's colour per ending. */
const ENDING_TONE: Record<string, ChartTone> = { merged: 'green', cancelled: 'grey', expired: 'silver', failed: 'red' }
/** The colours of a bar list, in row order, per card (the mock's palettes); the others cycle the default. */
const BAR_TONES: Record<string, ChartTone[]> = {
  refusals: ['red', 'orange', 'violet', 'grey'],
  failReasons: ['red', 'orange', 'violet', 'grey'],
  spendByApp: ['violet', 'blue', 'orange', 'green', 'pink'],
}
export const BAR_CYCLE: ChartTone[] = ['violet', 'green', 'blue', 'orange', 'pink']

/** A bar list card's rows with their colours. */
export function barRows(c: BarListCard): BarListRow[] {
  const tones = BAR_TONES[c.id] ?? BAR_CYCLE
  return c.rows.map((r, i) => ({ ...r, tone: c.id === 'endings' ? (ENDING_TONE[r.label] ?? 'slate') : tones[i % tones.length] }))
}

/** The colour of each step kind in the steps table: the mock's five, then a muted tone each for the kinds it does not draw. */
export const STEP_TONE: Record<string, ChartTone> = {
  build: 'violet', verify: 'blue', fix: 'pink', spec: 'green', triage: 'orange', onboard: 'slate', ask: 'grey', undo: 'silver',
}
/** The mock's row order: build, verify, fix, spec, triage; the other kinds follow in schema order. */
const STEP_ORDER = ['build', 'verify', 'fix', 'spec', 'triage']

/** The steps table's rows in the mock's order, kinds with no median this week last. Stable, so ties keep schema order. */
export function stepRows<R extends { kind: string; median: number | null }>(rows: readonly R[]): R[] {
  const rank = (r: R) => (r.median === null ? 100 : 0) + (STEP_ORDER.includes(r.kind) ? STEP_ORDER.indexOf(r.kind) : STEP_ORDER.length)
  return [...rows].sort((a, b) => rank(a) - rank(b))
}

/**
 * The line under a card's title (the mock's subtitles), with the card's fixed notes after it: "list price, not a bill"
 * on dollars, "endings, not distinct requests" on endings. `period` is the weeks shown.
 */
export function subtitleOf(c: Card, period: number): string {
  const weeks = `Last ${period} weeks`
  const quiet = 'Hollow points: 4-week window.'
  const sub: Record<string, string> = {
    mergedWeeks: 'Merges inside each week. This week is the filled bar.',
    waitingSplit: c.kind === 'split' && c.when === 'last 4 weeks' ? 'From request to live, last 4 weeks' : 'From request to live, this week',
    endings: weeks,
    spendByModel: 'One model per run; triage and session reviews run before a run exists and show as no model',
    spendByApp: `${weeks} · per merged change from 10 merges`,
    spendByStep: 'What the money was spent on',
    costLine: 'Weekly. Hollow points are quiet weeks: the factory answers with a 4-week window.',
    hoursLine: `Median hours, weekly. ${quiet}`,
    stepTable: 'Median minutes of each step kind, weekly',
    timesNeededLine: 'Accepts, answers, reviews and other touches, weekly mean',
    waitingLine: 'Share of request-to-live time',
    failRateLine: `Merged changes later reverted, weekly. ${quiet}`,
    refusals: `Which check stopped a request, ${weeks.toLowerCase()}`,
    failReasons: weeks,
  }
  // After a sentence a note is a sentence too; after a phrase it follows a middle dot, as the mock writes them.
  return c.notes.reduce((out, n) => !out ? n[0].toUpperCase() + n.slice(1)
    : out.endsWith('.') ? `${out} ${n[0].toUpperCase()}${n.slice(1)}.` : `${out} · ${n}`, sub[c.id] ?? '')
}

export const TAB_LABELS: Record<Tab, string> = { overview: 'Overview', spend: 'Spend', speed: 'Speed', autonomy: 'Autonomy', quality: 'Quality' }

/** What the page does not draw, and why (PRD §3 non-goals, research card I-040). */
export const PLANNED: readonly { what: string; why: string }[] = [
  { what: 'Tokens and cache-read share', why: 'not recorded on the seat route' },
  { what: 'Review wait and review minutes', why: 'hidden for a single owner, inv-74' },
  { what: 'Lane filter', why: 'no factory read takes or returns a lane' },
  { what: 'Langfuse link', why: 'the factory reports no Langfuse address' },
  { what: 'Merged as built, adoption, cost per person or door, stage times, compute spend', why: 'research card I-040' },
]
