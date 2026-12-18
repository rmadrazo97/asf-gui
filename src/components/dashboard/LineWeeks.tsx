// A line per ISO week (PRD §4.2, §4.3). A quiet week (the factory answered with a rolling 4-week window) is a
// hollow dashed point titled "4-week window", and the line to and from it is dashed: it is not a gap and not a
// weekly value. A null week is a gap with a "—" and its reason, drawn under the zero line (between it and the week
// labels) so it never reads as a value. When most weeks are null, one line under the chart says how many and why.
import { axisLabels, axisShown, axisTicks, DASH, nullNote, pointTitle, r1, runs, TONE_VAR, xAt } from './chart.ts'
import type { LineWeeksProps } from './types.ts'

const W = 900
const H = 170
const LEFT = 44
const RIGHT = W - 24
const TOP = 10

export function LineWeeks({ title, points, unit, tone = 'violet', area = false }: LineWeeksProps) {
  const n = points.length
  if (n === 0) return <p className="m-0 text-[13px] text-muted-foreground" data-chart-empty>No weeks to draw.</p>
  const values = points.flatMap(p => p.value === null ? [] : [p.value])
  if (values.length === 0) {
    const reason = points.find(p => p.reason)?.reason ?? NOT_ANY
    return <p className="m-0 text-[13px] text-muted-foreground" data-chart-null>{DASH} {reason}</p>
  }
  const color = TONE_VAR[tone]
  const { ticks, top } = axisTicks(values, unit)
  const labels = axisLabels(ticks, unit)
  const x = (i: number) => r1(xAt(i, n, LEFT, RIGHT))
  const y = (v: number) => r1(TOP + H - 20 - (Math.max(0, v) / top) * (H - 20))
  const base = y(0)
  const segments = points.slice(1).flatMap((p, k) => {
    const a = points[k]
    if (a.value === null || p.value === null) return []
    return [{ k, d: `M${x(k)},${y(a.value)}L${x(k + 1)},${y(p.value)}`, quiet: Boolean(a.quiet || p.quiet) }]
  })
  const gaps = nullNote(points)
  return (<>
    <svg viewBox={`0 0 ${W} ${H + 22}`} role="img" aria-label={title} className="block h-auto w-full" data-chart="line">
      {ticks.map((v, i) => <g key={i} data-tick={labels[i]}>
        <line x1={LEFT} x2={RIGHT} y1={y(v)} y2={y(v)} stroke="var(--line)" />
        <text x={LEFT - 8} y={y(v) + 4} textAnchor="end" fontSize={11.5} fill="var(--faint)">{labels[i]}</text>
      </g>)}
      {area && runs(points, p => p.value !== null).filter(r => r.length > 1).map(r => (
        <path key={r[0]} data-area fill={color} fillOpacity={0.12}
          d={`${r.map((i, j) => `${j ? 'L' : 'M'}${x(i)},${y(points[i].value!)}`).join('')}L${x(r[r.length - 1])},${base}L${x(r[0])},${base}Z`} />
      ))}
      {segments.map(s => <path key={s.k} d={s.d} fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round"
        strokeDasharray={s.quiet ? '5 5' : undefined} data-segment={s.quiet ? 'quiet' : 'week'} />)}
      {points.map((p, i) => {
        const tip = pointTitle(title, p, unit)
        if (p.value === null) {
          return <text key={i} x={x(i)} y={base + 13} textAnchor="middle" fontSize={12} fill="var(--faint)" data-week={p.label} data-null>
            <title>{tip}</title>{DASH}
          </text>
        }
        return p.quiet
          ? <circle key={i} cx={x(i)} cy={y(p.value)} r={4} fill="var(--panel)" stroke="var(--d-quiet)" strokeWidth={1.6}
              strokeDasharray="2 2" data-week={p.label} data-quiet><title>{tip}</title></circle>
          : <circle key={i} cx={x(i)} cy={y(p.value)} r={3.2} fill={color} stroke="var(--panel)" strokeWidth={1.5}
              data-week={p.label}><title>{tip}</title></circle>
      })}
      {points.map((p, i) => axisShown(i, n, 7) && (
        <text key={i} x={x(i)} y={H + 18} textAnchor="middle" fontSize={11.5} fill="var(--faint)">{p.label}</text>
      ))}
    </svg>
    {gaps && <p className="mt-1 mb-0 text-xs text-faint" data-null-note>{gaps}</p>}
  </>)
}

const NOT_ANY = 'not reported for these weeks'
