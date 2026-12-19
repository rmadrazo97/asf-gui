// Props of the Dashboard's chart components (PRD §6): plain data, no callbacks. C2b maps the card models of
// src/dashboard.ts onto these; the components only draw what they are given and never fill a gap with a number.
import type { CSSProperties } from 'react'

/** How a value is written. `ratio` is 0..1 (the digest's `heartbeat`), `percent` is 0..100 (`heartbeats[]`): never mix them. */
export type Unit = 'count' | 'usd' | 'hours' | 'minutes' | 'percent' | 'ratio'

/**
 * A series colour: one of the console's tokens (src/styles.css), or one of the mock's chart colours, which
 * ./dashboard.css sets on the page for light and dark.
 */
export type ChartTone = 'accent' | 'info' | 'ok' | 'warn' | 'bad' | 'muted'
  | 'violet' | 'blue' | 'orange' | 'green' | 'red' | 'pink' | 'grey' | 'silver' | 'slate' | 'ink'

/** One ISO week of one series. */
export interface WeekPoint {
  /** The week's axis label, e.g. "Dec 8". */
  label: string
  /** Null is "not reported", drawn as "—" with the reason, never as 0. */
  value: number | null
  /** A quiet week: the factory answered with a rolling 4-week window, not the week's own number (PRD §4.3). */
  quiet?: boolean
  /** Why a null value is missing; "not reported" when absent. */
  reason?: string
}

/** Bars per week; the current week is the dark bar. Each bar carries its value in a pill (up to 13 weeks). */
export interface BarWeeksProps {
  /** What the chart shows, for screen readers and the tooltips. */
  title: string
  points: readonly WeekPoint[]
  unit: Unit
  /** Index of the current week; the last point when absent. */
  current?: number
}

/** A line per week: quiet points are hollow and dashed, null points break the line. */
export interface LineWeeksProps {
  title: string
  points: readonly WeekPoint[]
  unit: Unit
  tone?: ChartTone
  /** Fill under the line. */
  area?: boolean
}

export interface StackSeries {
  name: string
  tone: ChartTone
}

/** One week of a stacked chart: one value per series, in `series` order; null when the week was not reported.
 *  In a reported week a series with no value is 0 (it had no rows that week). */
export interface StackWeek {
  label: string
  values: readonly number[] | null
  reason?: string
}

/** Stacked areas per week, with a legend. A week that was not reported is a gap in every band. */
export interface StackWeeksProps {
  title: string
  series: readonly StackSeries[]
  weeks: readonly StackWeek[]
  unit: Unit
}

/** A small trend line on its own scale; null values break it. */
export interface SparkProps {
  title: string
  values: readonly (number | null)[]
  tone?: ChartTone
}

export interface BarListRow {
  label: string
  /** Null is "not reported": no bar, "—" with the reason. */
  value: number | null
  /** A second value after the main one, e.g. "$3.10/change". */
  sub?: string
  /** The words shown for the row when they differ from `label`, which stays the row's key (e.g. a factory code). */
  text?: string
  /** The row's tooltip, e.g. the factory's code behind a plain label. */
  hint?: string
  tone?: ChartTone
  reason?: string
  /** A dot before the label in the app's own colour (its `--c1`/`--c2` gradient ends); absent: no dot. */
  dot?: CSSProperties
}

/** Horizontal bars, one per row, on one scale. */
export interface BarListProps {
  title: string
  rows: readonly BarListRow[]
  unit: Unit
  /** Shown when there are no rows. */
  empty?: string
}

/** One step kind of the steps table. */
export interface StepTableRow {
  kind: string
  /** Steps run in the period. */
  count: number
  /** This week's median minutes; null with the reason when not known. */
  median: number | null
  reason?: string | null
  /** The weekly medians, oldest first, for the sparkline. */
  medians: readonly (number | null)[]
}

/** Median minutes per step kind with a sparkline each. */
export interface StepTableProps {
  title: string
  rows: readonly StepTableRow[]
  /** Shown when there are no rows. */
  empty?: string
}

/** The change against the previous half of the period (PRD §4.3); C2b leaves it out when the rule hides it. */
export interface KpiDelta {
  /** Signed percent change, e.g. -12 for 12% down. */
  percent: number
  /** Whether the change is good for this metric (down is good for cost, time, touches, fail rate, failed runs). */
  good: boolean
  /** "vs previous 6 weeks". */
  versus: string
}

export interface KpiCardProps {
  label: string
  /** Null shows "—" with the reason, never 0. */
  value: number | null
  unit: Unit
  /** Written small after the value, e.g. "/ 20 cap". */
  of?: string
  /** A bar under the value for a used/cap pair (Runs today), 0..1; it takes the note's line. */
  meter?: { ratio: number; tone?: ChartTone }
  reason?: string
  delta?: KpiDelta | null
  /** One line under the value, e.g. "list price, not a bill" or "last 4 weeks". */
  note?: string
  /** Where the number comes from, e.g. "Factory digest". */
  source: string
  /** The field behind the number, shown as the source chip's tooltip, e.g. "results.hoursToLive". */
  sourceDetail?: string
  /** A factory-wide number shown while one app is picked. */
  allApps?: boolean
  /** Needs the new digest fields (PRD §8.1). */
  newField?: boolean
  /** The '?' tooltip. */
  help?: string
  /** Dollars in whole dollars, as the period totals are written (cents stay for per-change costs). */
  whole?: boolean
  /** The label row keeps two lines, so the values of a strip stay level when some labels wrap (one app picked). */
  tallLabel?: boolean
}
