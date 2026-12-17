// A small trend line on its own scale (PRD §4.2, Speed: time per step). Null values break the line; a lone value
// between gaps is a dot.
import { DASH, r1, runs, TONE_VAR, xAt } from './chart.ts'
import type { SparkProps } from './types.ts'

const W = 120
const H = 28

export function Spark({ title, values, tone = 'accent' }: SparkProps) {
  const known = values.filter((v): v is number => v !== null && Number.isFinite(v))
  if (known.length === 0) return <span className="text-faint" title={`${title}: not reported`} data-spark-empty>{DASH}</span>
  const color = TONE_VAR[tone]
  const max = Math.max(...known)
  const min = Math.min(...known)
  const x = (i: number) => r1(xAt(i, values.length, 2, W - 2))
  const y = (v: number) => r1(H - 3 - ((v - min) / (max - min || 1)) * (H - 6))
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={title} data-chart="spark" className="block">
      <title>{title}</title>
      {runs(values, v => v !== null && Number.isFinite(v)).map(r => r.length === 1
        ? <circle key={r[0]} cx={x(r[0])} cy={y(values[r[0]]!)} r={1.8} fill={color} />
        : <path key={r[0]} d={r.map((i, k) => `${k ? 'L' : 'M'}${x(i)},${y(values[i]!)}`).join('')} fill="none" stroke={color}
            strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" />)}
    </svg>
  )
}
