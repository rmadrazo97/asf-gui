// Card models (src/dashboard.ts) onto the chart components' props (./types.ts). Pure, so the screen only lays out what
// these return. The two layers differ on purpose: the models keep the digest's meaning (a delta's halves, a 'times'
// unit, fixed notes), the components only draw.
import {
  MERGE_RATE_NOTE, NO_MODEL, type Card, type Tab, type Delta, type KpiCard, type LineCard, type SlotCard, type SplitCard, type StackCard,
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

/** The '?' tooltip: the fixed notes (list price, merge-rate lag) and which apps are measured, also when the value is null. */
const helpOf = (c: Card): string | undefined => {
  const parts = [...c.notes, ...(c.kind === 'kpi' && c.measuredOn ? [c.measuredOn] : [])]
  return parts.length ? parts.join('. ') : undefined
}

/** A KPI or a KPI slot as KpiCard props. */
export function kpiProps(c: KpiCard | SlotCard): KpiCardProps {
  const { source, detail } = sourceOf(c.source.chip)
  const common = { label: c.title, source, sourceDetail: detail, allApps: c.allApps, help: helpOf(c) }
  if (c.kind === 'slot') return { ...common, value: null, unit: 'count', reason: c.reason, newField: true }
  // The note line under a value: what it covers, the fixed notes but the merge-rate lag (that one is the '?'), apps measured.
  const note = [c.when, ...c.notes.filter(n => n !== MERGE_RATE_NOTE), ...(c.measuredOn ? [c.measuredOn] : [])].join(' · ')
  const of = c.cap ? `/ ${c.cap.cap} cap` : undefined
  return { ...common, value: c.value, unit: UNIT[c.unit], of, reason: c.reason ?? undefined, delta: kpiDelta(c.delta), note }
}

/** A line or week-bars card's points, oldest first; quiet points keep `quiet`, null ones their reason. */
export const linePoints = (c: LineCard | WeekBarsCard): WeekPoint[] =>
  c.points.map(p => ({ label: p.label, value: p.value, quiet: p.quiet, ...(p.reason ? { reason: p.reason } : {}) }))

// One tone per model band: the mapper draws at most MODEL_BANDS of them, so none repeats.
const STACK_TONES: ChartTone[] = ['accent', 'info', 'ok', 'warn', 'bad']

/** Spend by model as stacked bands: a tone per model in turn, the run-less band (triage and session reviews) muted. */
export function stackProps(c: StackCard): StackWeeksProps {
  let i = 0
  return {
    title: c.title, unit: UNIT[c.unit],
    series: c.series.map(name => ({ name, tone: name === NO_MODEL ? 'muted' : STACK_TONES[i++ % STACK_TONES.length] })),
    weeks: c.weeks.map(w => ({ label: w.label, values: w.values, ...(w.reason ? { reason: w.reason } : {}) })),
  }
}

/** The waiting split as two bars on one 0..1 scale. */
export function splitRows(c: SplitCard): BarListRow[] {
  const reason = c.reason ?? undefined
  return [
    { label: 'Waiting for a person', value: c.waiting, tone: 'warn', reason },
    { label: 'Everything else', value: c.rest, tone: 'accent', reason },
  ]
}

export const TAB_LABELS: Record<Tab, string> = { overview: 'Overview', spend: 'Spend', speed: 'Speed', autonomy: 'Autonomy', quality: 'Quality' }

/** What the page does not draw, and why (PRD §3 non-goals, research card I-040). */
export const PLANNED: readonly { what: string; why: string }[] = [
  { what: 'Tokens and cache-read share', why: 'not recorded on the seat route' },
  { what: 'Review wait and review minutes', why: 'hidden for a single owner (inv-74)' },
  { what: 'Lane filter', why: 'no factory read takes or returns a lane' },
  { what: 'Langfuse link', why: 'the factory reports no Langfuse address' },
  { what: 'Merged as built, adoption, cost per person or door, stage times, compute spend', why: 'research card I-040' },
]
