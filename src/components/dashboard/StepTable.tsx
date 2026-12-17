// The steps table (PRD §4.2, Speed): one row per step kind with the steps run in the period, this week's median minutes
// and a sparkline of the weekly medians. A median that is not known is "—" with its reason, never 0. The table, th and
// td rules of src/styles.css give it the console's table look.
import { DASH, formatValue } from './chart.ts'
import { Spark } from './Spark.tsx'
import type { StepTableProps } from './types.ts'

const right = { textAlign: 'right' } as const

export function StepTable({ title, rows, empty = 'No step ended in this period.' }: StepTableProps) {
  if (rows.length === 0) return <p className="m-0 text-[13px] text-muted-foreground" data-chart-empty>{empty}</p>
  return (
    <table aria-label={title} data-chart="step-table">
      <thead>
        <tr>
          <th scope="col">Step</th>
          <th scope="col" style={right}>Steps run</th>
          <th scope="col" style={right}>Median, this week</th>
          <th scope="col">Weekly median</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(r => <tr key={r.kind} data-row={r.kind}>
          <td className="text-foreground">{r.kind}</td>
          <td className="num text-right text-foreground">{formatValue(r.count, 'count')}</td>
          <td className="num text-right font-semibold text-foreground" data-median={r.median ?? 'null'}>
            {r.median === null ? <span className="font-normal text-faint" title={r.reason ?? undefined}>{DASH}</span> : formatValue(r.median, 'minutes')}
          </td>
          <td><Spark title={`${title}: ${r.kind}, minutes per week`} values={r.medians} /></td>
        </tr>)}
      </tbody>
    </table>
  )
}
