// Horizontal bars on one scale (PRD §4.2: how requests ended, spend by app or step, refusals, why runs failed):
// label, bar, value and an optional second value. A null row has no bar and a "—" with its reason, never 0.
// Dollars are whole dollars in every row (the second value keeps its cents: it is a per-change cost).
import { DASH, formatValue, NOT_REPORTED, TONE_VAR, wholeDollars } from './chart.ts'
import type { BarListProps, ChartTone } from './types.ts'

/** The mock's default bar colours, in row order. */
const CYCLE: ChartTone[] = ['violet', 'green', 'blue', 'orange', 'pink']

export function BarList({ title, rows, unit, empty = 'Nothing in this period.' }: BarListProps) {
  if (rows.length === 0) return <p className="m-0 text-[13px] text-muted-foreground" data-chart-empty>{empty}</p>
  const max = Math.max(0, ...rows.flatMap(r => r.value === null ? [] : [r.value]))
  return (
    // The tracks are on the list and each row is a subgrid, so the bar track is as wide in every row whatever its value text.
    <ul aria-label={title} className="m-0 grid list-none grid-cols-[minmax(0,150px)_1fr_auto] gap-x-3.5 gap-y-3 p-0" data-chart="bar-list">
      {rows.map((r, i) => {
        const pct = r.value === null || max <= 0 ? 0 : Math.max(0, Math.min(100, (r.value / max) * 100))
        return <li key={`${i}-${r.label}`} data-row={r.label} data-null={r.value === null || undefined}
          className="col-span-3 grid grid-cols-subgrid items-center text-[13.5px] leading-5">
          <span className="truncate text-foreground" title={r.hint}>
            {r.dot && <i className="app-square mr-2 size-2 align-[1px]" style={{ ...r.dot, borderRadius: 999 }} aria-hidden="true" data-dot />}
            {r.text ?? r.label}
          </span>
          <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-[var(--d-track,var(--sunk))]">
            {r.value !== null && <b className="block h-full rounded-full" data-bar style={{ width: `${Math.round(pct * 10) / 10}%`, background: TONE_VAR[r.tone ?? CYCLE[i % CYCLE.length]] }} />}
          </span>
          {r.value === null
            ? <span className="text-faint" title={r.reason ?? NOT_REPORTED}>{DASH} <small className="text-xs">{r.reason ?? NOT_REPORTED}</small></span>
            : <span className="num text-right font-semibold text-foreground">{unit === 'usd' ? wholeDollars(r.value) : formatValue(r.value, unit)}{r.sub && <small className="text-xs font-medium text-faint"> · {r.sub}</small>}</span>}
        </li>
      })}
    </ul>
  )
}
