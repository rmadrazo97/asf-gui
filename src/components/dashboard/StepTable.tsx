// The steps table (PRD §4.2, Speed), in the mock's three columns: the step kind with its colour, this week's median
// minutes and a sparkline of the weekly medians. The steps run in the period are the kind's tooltip and its screen-reader text. A median that is
// not known is "—" with its reason, never 0. Its rules are ./dashboard.css's `.d-steps`, not the console's table look.
import { DASH, formatValue, TONE_VAR } from './chart.ts'
import { Spark } from './Spark.tsx'
import type { ChartTone, StepTableProps } from './types.ts'

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function StepTable({ title, rows, empty = 'No step ended in this period.', trend = 'Weekly trend', tones = {} }: StepTableProps & {
  /** The trend column's header, e.g. "12-week trend". */
  trend?: string
  /** A colour per step kind; grey when not given. */
  tones?: Record<string, ChartTone>
}) {
  if (rows.length === 0) return <p className="m-0 text-[13px] text-muted-foreground" data-chart-empty>{empty}</p>
  return (
    <table aria-label={title} data-chart="step-table" className="d-steps">
      <thead>
        <tr>
          <th scope="col">Step</th>
          <th scope="col">Median</th>
          <th scope="col">{trend}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(r => {
          const tone = tones[r.kind] ?? 'grey'
          return <tr key={r.kind} data-row={r.kind}>
            <td className="text-foreground" title={`${r.kind}: ${formatValue(r.count, 'count')} steps run in the period`} data-count={r.count}>
              <i aria-hidden="true" className="mr-2 inline-block size-2 rounded-full align-[0.5px]" style={{ background: TONE_VAR[tone] }} />{cap(r.kind)}
              <span className="sr-only">, {formatValue(r.count, 'count')} steps run in the period</span>
            </td>
            <td className="mono text-foreground" data-median={r.median ?? 'null'}>
              {r.median === null ? <span className="text-faint" title={r.reason ?? undefined}>{DASH}</span> : formatValue(r.median, 'minutes')}
            </td>
            <td><Spark title={`${title}: ${r.kind}, minutes per week`} values={r.medians} tone={tone} /></td>
          </tr>
        })}
      </tbody>
    </table>
  )
}
