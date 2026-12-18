// Bars per ISO week (PRD §4.2, Overview), the mock's: wide rounded light bars, the current week solid ink, each value in
// a pill above its bar, the week's Monday under it.
// A null week has no bar and a "—" with the reason; a quiet week is a hollow dashed bar titled "4-week window".
// Bars are never wider than at 12 weeks, so 4 weeks are pills too, not slabs. Above 13 weeks a pill would overlap its
// neighbour's, so only the non-zero weeks whose pill fits clear of the last one drawn keep it (the current week always
// does), and the other weeks are drawn in a fill that reaches 3:1 on the panel.
import { axisShown, BAR_FILL_UNLABELLED, DASH, formatValue, pillWeeks, pillWidth, pointTitle, r1, scaleTop } from './chart.ts'
import type { BarWeeksProps } from './types.ts'

const W = 900
const H = 150
const PAD = 20
/** Above this many weeks every pill would overlap: only those that fit are drawn, the rest stay in the tooltips. */
const MAX_PILLS = 13
/** The widest bar: the 12-week width (the mock's). */
const MAX_BAR = ((W - 2 * PAD) / 12) * 0.56
/** The current week's bar and pill: the mock's ink, the console's foreground outside the page. */
const INK = 'var(--d-ink)'

export function BarWeeks({ title, points, unit, current }: BarWeeksProps) {
  const n = points.length
  if (n === 0) return <p className="m-0 text-[13px] text-muted-foreground" data-chart-empty>No weeks to draw.</p>
  const hi = current ?? n - 1
  const top = scaleTop(points.flatMap(p => p.value === null ? [] : [p.value]), 1.2)
  const slot = (W - 2 * PAD) / n
  const bw = Math.min(MAX_BAR, slot * 0.56)
  const pills = n <= MAX_PILLS
  const texts = points.map(p => (p.value === null ? '' : formatValue(p.value, unit)))
  const pilled = pillWeeks(points.map(p => p.value), texts, slot, hi, MAX_PILLS)
  return (
    <svg viewBox={`0 -12 ${W} ${H + 36}`} role="img" aria-label={title} className="block h-auto w-full" data-chart="bars">
      {points.map((p, i) => {
        const cx = r1(PAD + (i + 0.5) * slot)
        const now = i === hi
        const tip = pointTitle(title, p, unit)
        const axis = axisShown(i, n) && <text x={cx} y={H + 20} textAnchor="middle" fontSize={11.5} fill="var(--faint)">{p.label}</text>
        if (p.value === null) {
          return <g key={i} data-week={p.label} data-null>
            <title>{tip}</title>
            <text x={cx} y={H - 6} textAnchor="middle" fontSize={12} fill="var(--faint)">{DASH}</text>
            {axis}
          </g>
        }
        const bh = r1((Math.max(0, p.value) / top) * H)
        const text = texts[i]
        const pw = pillWidth(text)
        return <g key={i} data-week={p.label} data-current={now || undefined} data-quiet={p.quiet || undefined}>
          <title>{tip}</title>
          {p.quiet
            ? <rect x={r1(cx - bw / 2)} y={r1(H - bh)} width={r1(bw)} height={bh} rx={r1(Math.min(14, bw / 2))}
                fill="var(--panel)" stroke="var(--muted)" strokeWidth={1.5} strokeDasharray="4 3" />
            : <rect x={r1(cx - bw / 2)} y={r1(H - bh)} width={r1(bw)} height={bh} rx={r1(Math.min(14, bw / 2))}
                fill={now ? INK : pills ? 'var(--d-bar)' : `var(--${BAR_FILL_UNLABELLED})`} />}
          {pilled[i] && <g data-pill>
            <rect x={r1(cx - pw / 2)} y={r1(H - bh - 28)} width={r1(pw)} height={22} rx={11} fill="var(--panel)"
              stroke={now ? INK : 'var(--line)'} strokeWidth={now ? 1.5 : 1} />
            <text x={cx} y={r1(H - bh - 13)} textAnchor="middle" fontSize={12} fontWeight={600} fill={INK}>{text}</text>
          </g>}
          {axis}
        </g>
      })}
    </svg>
  )
}
