// Pure helpers shared by the Dashboard charts: number formats, scales and the tooltip texts.
import type { ChartTone, Unit, WeekPoint } from './types.ts'

export const TONE_VAR: Record<ChartTone, string> = {
  accent: 'var(--accent)', info: 'var(--info)', ok: 'var(--ok)', warn: 'var(--warn)', bad: 'var(--bad)', muted: 'var(--muted)',
  violet: 'var(--d-violet)', blue: 'var(--d-blue)', orange: 'var(--d-orange)', green: 'var(--d-green)', red: 'var(--d-red)',
  pink: 'var(--d-pink)', grey: 'var(--d-grey)', silver: 'var(--d-silver)', slate: 'var(--d-slate)', ink: 'var(--d-ink)',
}

/**
 * The fill of the weeks other than the current one when BarWeeks has no value pills (above 13 weeks): the bar is
 * then the only mark, so it takes a token that reaches 3:1 on --panel (src/contrast.test.ts checks it).
 */
export const BAR_FILL_UNLABELLED = 'faint'

/** The tooltip word of a quiet week (PRD §4.3, AC 3). */
export const QUIET = '4-week window'
export const NOT_REPORTED = 'not reported'
/** Shown in place of a null value. */
export const DASH = '—'

const trim = (v: number, digits: number) => String(Number(v.toFixed(digits)))

/**
 * A value in its unit: "$3.10", "9.2 h", "21 min", "6%", "14". Hours under one are written in minutes, so a time
 * that is not 0 never reads "0 h" (PRD §4.3).
 */
export function formatValue(v: number, unit: Unit): string {
  switch (unit) {
    case 'usd': return Math.abs(v) >= 100 ? `$${Math.round(v)}` : `$${v.toFixed(2)}`
    case 'hours': return v !== 0 && Math.abs(v) < 1 ? formatValue(v * 60, 'minutes') : `${trim(v, Math.abs(v) >= 10 ? 0 : 1)} h`
    case 'minutes': return `${trim(v, Math.abs(v) >= 10 ? 0 : 1)} min`
    case 'percent': return `${Math.round(v)}%`
    case 'ratio': return `${Math.round(v * 100)}%`
    case 'count': return trim(v, 1)
  }
}

/**
 * Dollars as the period totals and the bar lists write them: whole dollars, as the mock does ("$113", "$91"), so one
 * list never mixes "$113" with "$91.08". An amount under a dollar that is not 0 keeps its cents, so it never reads "$0".
 */
export function wholeDollars(v: number): string {
  return v !== 0 && Math.abs(v) < 1 ? `$${v.toFixed(2)}` : `$${Math.round(v)}`
}

/** The tooltip of one week: its value, "(4-week window)" on a quiet week, or why it is missing. */
export function pointTitle(title: string, p: WeekPoint, unit: Unit): string {
  if (p.value === null) return `${title}, ${p.label}: ${DASH} ${p.reason ?? NOT_REPORTED}`
  return `${title}, ${p.label}: ${formatValue(p.value, unit)}${p.quiet ? ` (${QUIET})` : ''}`
}

/** The top of a scale with some headroom; 1 when every value is 0 or below, so nothing divides by 0. */
export function scaleTop(values: readonly number[], headroom = 1.15): number {
  const max = Math.max(0, ...values.filter(Number.isFinite))
  return max > 0 ? max * headroom : 1
}

/** The smallest tick step of a unit, in what the unit writes: whole counts and percents, cents, tenths of time. */
const MIN_STEP: Record<Unit, number> = { count: 1, percent: 1, ratio: 1, usd: 0.01, hours: 0.1, minutes: 0.1 }

/**
 * The y-axis of LineWeeks and StackWeeks: ticks at 0 and a 1/2/5 step up to the first tick at or above the
 * largest value, and that last tick as the top of the scale. Every label is distinct and sits on its own
 * gridline. With nothing above 0 the axis is four of the unit's smallest whole steps, so the grid still draws.
 */
export function axisTicks(values: readonly number[], unit: Unit): { ticks: number[]; top: number } {
  const max = Math.max(0, ...values.filter(Number.isFinite))
  // Work in what the label writes (a ratio as percent), so whole steps stay whole and nothing rounds up a step.
  const k = unit === 'ratio' ? 100 : 1
  // With nothing above 0 the axis still draws: four of the unit's smallest whole steps (0 to 4%, 0 to 4).
  const m = max > 0 ? max * k : 4 * Math.max(1, MIN_STEP[unit])
  const raw = m / 4
  const p = 10 ** Math.floor(Math.log10(raw))
  let step = [1, 2, 5, 10].map(f => f * p).find(s => s >= raw * (1 - 1e-9)) ?? 10 * p
  let min = MIN_STEP[unit]
  if ((unit === 'hours' || unit === 'minutes') && m >= 10) min = 1 // formatValue writes whole hours and minutes from 10
  step = Math.max(min, step)
  const count = Math.max(1, Math.ceil(m / step - 1e-9))
  const ticks = Array.from({ length: count + 1 }, (_, i) => Number((i * step).toPrecision(12)) / k)
  return { ticks, top: ticks[ticks.length - 1] }
}

const decimals = (step: number) => { const t = String(Number(step.toPrecision(12))); return t.includes('.') ? t.split('.')[1].length : 0 }

/**
 * The y-axis labels of `ticks` (from axisTicks): compact and alike, as the mock writes them ("$0 … $300", "0h … 36h",
 * "0% … 30%"), with as many decimals as the step needs and no more. Under an hour the time axis is in minutes ("0m …
 * 18m"), so no label mixes units. Values and tooltips keep formatValue.
 */
export function axisLabels(ticks: readonly number[], unit: Unit): string[] {
  const step = ticks.length > 1 ? ticks[1] - ticks[0] : 1
  const top = ticks[ticks.length - 1] ?? 0
  const fix = (v: number, by: number) => String(Number(v.toFixed(decimals(step * by))))
  switch (unit) {
    case 'usd': return ticks.map(v => '$' + fix(v, 1))
    case 'hours': return top > 0 && top < 1 ? ticks.map(v => fix(v * 60, 60) + 'm') : ticks.map(v => fix(v, 1) + 'h')
    case 'minutes': return ticks.map(v => fix(v, 1) + 'm')
    case 'percent': return ticks.map(v => fix(v, 1) + '%')
    case 'ratio': return ticks.map(v => fix(v * 100, 100) + '%')
    case 'count': return ticks.map(v => fix(v, 1))
  }
}

/** The x of point i of n between left and right; a single point sits in the middle. */
export function xAt(i: number, n: number, left: number, right: number): number {
  return n <= 1 ? (left + right) / 2 : left + (i * (right - left)) / (n - 1)
}

/**
 * Whether week i's axis label is written: every week up to `most` (13 for bars), then every k-th, always the last.
 * Lines take `most` 7, so 12 weeks label every other week as the mock does.
 */
export function axisShown(i: number, n: number, most = 13): boolean {
  const step = Math.ceil(n / most)
  return (n - 1 - i) % step === 0
}

/** Rounds an SVG coordinate so the markup stays short and stable. */
export const r1 = (v: number) => Math.round(v * 10) / 10

/** Runs of consecutive indexes whose entry is kept, e.g. reported weeks between gaps. */
export function runs<T>(items: readonly T[], keep: (t: T) => boolean): number[][] {
  const out: number[][] = []
  let cur: number[] = []
  items.forEach((t, i) => {
    if (keep(t)) cur.push(i)
    else if (cur.length) { out.push(cur); cur = [] }
  })
  if (cur.length) out.push(cur)
  return out
}

/** The least room between two pills. */
const PILL_GAP = 4

/** A value pill's width for its text. */
export const pillWidth = (text: string): number => Math.max(34, text.length * 7.5 + 14)

/**
 * Which weeks carry a pill: every week up to `all` weeks; above that the current week, then from newest to oldest
 * each non-zero week whose pill clears the pills already placed.
 */
export function pillWeeks(values: readonly (number | null)[], texts: readonly string[], slot: number, current: number, all: number): boolean[] {
  const n = values.length
  if (n <= all) return values.map(() => true)
  const keep = values.map(() => false)
  const placed: { cx: number; w: number }[] = []
  const fits = (i: number) => placed.every(p => Math.abs(p.cx - (i + 0.5) * slot) >= (p.w + pillWidth(texts[i])) / 2 + PILL_GAP)
  const order = [current, ...Array.from({ length: n }, (_, k) => n - 1 - k).filter(i => i !== current)]
  for (const i of order) {
    const v = values[i]
    if (v === null || v === undefined || (i !== current && v === 0) || !fits(i)) continue
    keep[i] = true
    placed.push({ cx: (i + 0.5) * slot, w: pillWidth(texts[i]) })
  }
  return keep
}

/** "10 of 12 weeks: too few merged changes": when more than half the weeks are null, how many and why, most first. */
export function nullNote(points: readonly { value: number | null; reason?: string }[]): string | null {
  const nulls = points.filter(p => p.value === null)
  if (nulls.length * 2 <= points.length) return null
  const by = new Map<string, number>()
  for (const p of nulls) { const r = p.reason ?? 'not reported'; by.set(r, (by.get(r) ?? 0) + 1) }
  const n = points.length
  return [...by].sort((a, b) => b[1] - a[1]).map(([r, k]) => `${k} of ${n} week${n === 1 ? '' : 's'}: ${r}`).join(' · ')
}
