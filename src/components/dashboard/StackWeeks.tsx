// Stacked areas per ISO week with a legend (PRD §4.2, Spend by model). The bands stack in `series` order. A week
// that was not reported is a gap in every band, with a "—" and its reason; a lone reported week is a stacked bar.
import { axisLabels, axisShown, axisTicks, DASH, formatValue, NOT_REPORTED, r1, runs, TONE_VAR, xAt } from './chart.ts'
import type { StackWeeksProps } from './types.ts'

const W = 900
const H = 170
const LEFT = 44
const RIGHT = W - 24
const TOP = 10

export function StackWeeks({ title, series, weeks, unit }: StackWeeksProps) {
  const n = weeks.length
  const legend = (
    <div className="-mt-0.5 mb-1.5 flex flex-wrap gap-3.5 text-[12.5px] text-muted-foreground" data-legend>
      {series.map(s => <span key={s.name} className="inline-flex items-center gap-1.5">
        <i aria-hidden="true" className="inline-block size-2.5 rounded-[3px]" style={{ background: TONE_VAR[s.tone] }} />{s.name}
      </span>)}
    </div>
  )
  if (n === 0 || series.length === 0) return <>{legend}<p className="m-0 text-[13px] text-muted-foreground" data-chart-empty>No weeks to draw.</p></>
  // Stacked tops per week: tops[i][j] is the top of band j in week i; null for a week not reported.
  const tops = weeks.map(w => {
    if (!w.values) return null
    let sum = 0
    return series.map((_, j) => (sum += Math.max(0, w.values![j] ?? 0)))
  })
  const totals = tops.flatMap(t => t ? [t[t.length - 1]] : [])
  if (totals.length === 0) {
    const reason = weeks.find(w => w.reason)?.reason ?? 'not reported for these weeks'
    return <>{legend}<p className="m-0 text-[13px] text-muted-foreground" data-chart-null>{DASH} {reason}</p></>
  }
  const { ticks, top } = axisTicks(totals, unit)
  const labels = axisLabels(ticks, unit)
  const x = (i: number) => r1(xAt(i, n, LEFT, RIGHT))
  const y = (v: number) => r1(TOP + H - 20 - (v / top) * (H - 20))
  const base = y(0)
  const below = (i: number, j: number) => j === 0 ? 0 : tops[i]![j - 1]
  const bands = runs(tops, t => t !== null)
  const colW = (RIGHT - LEFT) / Math.max(1, n - 1)
  return <>
    {legend}
    <svg viewBox={`0 0 ${W} ${H + 22}`} role="img" aria-label={title} className="block h-auto w-full" data-chart="stack">
      {ticks.map((v, i) => <g key={i} data-tick={labels[i]}>
        <line x1={LEFT} x2={RIGHT} y1={y(v)} y2={y(v)} stroke="var(--line)" />
        <text x={LEFT - 8} y={y(v) + 4} textAnchor="end" fontSize={11.5} fill="var(--faint)">{labels[i]}</text>
      </g>)}
      {bands.map(r => series.map((s, j) => {
        const color = TONE_VAR[s.tone]
        if (r.length === 1) {
          const i = r[0]
          return <rect key={`${r[0]}-${j}`} data-band={s.name} x={r1(x(i) - 6)} y={y(tops[i]![j])} width={12}
            height={r1(y(below(i, j)) - y(tops[i]![j]))} fill={color} fillOpacity={0.5} />
        }
        const upper = r.map((i, k) => `${k ? 'L' : 'M'}${x(i)},${y(tops[i]![j])}`).join('')
        const lower = [...r].reverse().map(i => `L${x(i)},${y(below(i, j))}`).join('')
        return <g key={`${r[0]}-${j}`} data-band={s.name}>
          <path d={`${upper}${lower}Z`} fill={color} fillOpacity={0.22} />
          <path d={upper} fill="none" stroke={color} strokeWidth={2} />
        </g>
      }))}
      {weeks.map((w, i) => {
        const tip = w.values
          ? `${title}, ${w.label}: ${series.map((s, j) => `${s.name} ${formatValue(w.values![j] ?? 0, unit)}`).join(', ')}, total ${formatValue(tops[i]![series.length - 1], unit)}`
          : `${title}, ${w.label}: ${DASH} ${w.reason ?? NOT_REPORTED}`
        return <g key={i} data-week={w.label} data-null={w.values ? undefined : true}>
          <rect x={r1(x(i) - colW / 2)} y={TOP} width={r1(colW)} height={base - TOP} fill="transparent"><title>{tip}</title></rect>
          {!w.values && <text x={x(i)} y={base + 13} textAnchor="middle" fontSize={12} fill="var(--faint)">{DASH}</text>}
          {axisShown(i, n, 7) && <text x={x(i)} y={H + 18} textAnchor="middle" fontSize={11.5} fill="var(--faint)">{w.label}</text>}
        </g>
      })}
    </svg>
  </>
}
