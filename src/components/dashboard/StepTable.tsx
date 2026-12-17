// The steps table (PRD §4.2, Speed): one row per step kind with the steps run in the period, this week's median minutes
// and a sparkline of the weekly medians. A median that is not known is "—" with its reason, never 0.
import { DASH, formatValue } from './chart.ts'
import { Spark } from './Spark.tsx'
import type { StepTableProps } from './types.ts'

export function StepTable({ title, rows, empty = 'No step ended in this period.' }: StepTableProps) {
  if (rows.length === 0) return <p className="m-0 text-[13px] text-muted-foreground" data-chart-empty>{empty}</p>
  const th = 'px-2 py-1.5 text-left text-[12px] font-medium text-muted-foreground'
  return (
    <table aria-label={title} className="w-full border-collapse text-[13.5px]" data-chart="step-table">
      <thead>
        <tr className="border-0 border-b border-solid border-border">
          <th scope="col" className={th}>Step</th>
          <th scope="col" className={`${th} text-right`}>Steps run</th>
          <th scope="col" className={`${th} text-right`}>Median, this week</th>
          <th scope="col" className={th}>Weekly median</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(r => <tr key={r.kind} data-row={r.kind} className="border-0 border-b border-solid border-border last:border-b-0">
          <th scope="row" className="px-2 py-1.5 text-left font-normal text-foreground">{r.kind}</th>
          <td className="num px-2 py-1.5 text-right text-foreground">{formatValue(r.count, 'count')}</td>
          <td className="num px-2 py-1.5 text-right font-semibold text-foreground" data-median={r.median ?? 'null'}>
            {r.median === null ? <span className="font-normal text-faint" title={r.reason ?? undefined}>{DASH}</span> : formatValue(r.median, 'minutes')}
          </td>
          <td className="px-2 py-1.5"><Spark title={`${title}: ${r.kind}, minutes per week`} values={r.medians} /></td>
        </tr>)}
      </tbody>
    </table>
  )
}
