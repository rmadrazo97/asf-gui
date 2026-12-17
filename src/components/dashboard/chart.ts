// Pure helpers shared by the Dashboard charts: number formats, scales and the tooltip texts.
import type { ChartTone, Unit, WeekPoint } from './types.ts'

export const TONE_VAR: Record<ChartTone, string> = {
  accent: 'var(--accent)', info: 'var(--info)', ok: 'var(--ok)', warn: 'var(--warn)', bad: 'var(--bad)', muted: 'var(--muted)',
}

/** The tooltip word of a quiet week (PRD §4.3, AC 3). */
export const QUIET = '4-week window'
export const NOT_REPORTED = 'not reported'
/** Shown in place of a null value. */
export const DASH = '—'

const trim = (v: number, digits: number) => String(Number(v.toFixed(digits)))

/** A value in its unit: "$3.10", "9.2 h", "21 min", "6%", "14". */
export function formatValue(v: number, unit: Unit): string {
  switch (unit) {
    case 'usd': return Math.abs(v) >= 100 ? `$${Math.round(v)}` : `$${v.toFixed(2)}`
    case 'hours': return `${trim(v, Math.abs(v) >= 10 ? 0 : 1)} h`
    case 'minutes': return `${trim(v, Math.abs(v) >= 10 ? 0 : 1)} min`
    case 'percent': return `${Math.round(v)}%`
    case 'ratio': return `${Math.round(v * 100)}%`
    case 'count': return trim(v, 1)
  }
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

/** The x of point i of n between left and right; a single point sits in the middle. */
export function xAt(i: number, n: number, left: number, right: number): number {
  return n <= 1 ? (left + right) / 2 : left + (i * (right - left)) / (n - 1)
}

/** Whether week i's axis label is written: all up to 13 weeks, then every k-th, always the last. */
export function axisShown(i: number, n: number): boolean {
  const step = Math.ceil(n / 13)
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
