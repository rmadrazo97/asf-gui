// One KPI of a Dashboard tab (PRD §4.1, §4.3), in the approved mock's shape: label with its chips and '?', the value,
// one line with the change badge (green when the change is good for this metric, red when bad) and the card's note,
// and the source chip. The badge compares with the previous half of the period; its tooltip says so, and so does
// the line when the card has no note of its own.
import { ArrowDownIcon, ArrowUpIcon, MinusIcon } from 'lucide-react'
import { cn } from '../../lib/utils.ts'
import { DASH, formatValue, NOT_REPORTED, TONE_VAR, wholeDollars } from './chart.ts'
import { AllAppsChip, Help, NewFieldChip, SourceChip } from './chips.tsx'
import type { KpiCardProps, KpiDelta } from './types.ts'

function DeltaBadge({ d }: { d: KpiDelta }) {
  const pct = Math.round(d.percent)
  const Icon = pct > 0 ? ArrowUpIcon : pct < 0 ? ArrowDownIcon : MinusIcon
  const tone = pct === 0 ? 'flat' : d.good ? 'good' : 'bad'
  return (
    <span data-delta={tone} title={d.versus} className={cn('num inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-px text-xs font-semibold leading-4',
      tone === 'good' ? 'bg-[var(--d-up-bg)] text-[var(--d-up)]' : tone === 'bad' ? 'bg-[var(--d-down-bg)] text-[var(--d-down)]' : 'bg-muted text-muted-foreground')}>
      <Icon aria-hidden="true" className="size-3" strokeWidth={2.5} />
      <span className="sr-only">{pct > 0 ? 'up ' : pct < 0 ? 'down ' : 'flat '}</span>{Math.abs(pct)}%
      {tone !== 'flat' && <span className="sr-only">{tone === 'good' ? ', better' : ', worse'}</span>}
    </span>
  )
}

export function KpiCard({ label, value, unit, of, meter, reason, delta, note, source, sourceDetail, allApps, newField, help, whole, tallLabel }: KpiCardProps) {
  // No badge for a null value, nor for a change from a half that summed to 0 (an infinite or undefined percent).
  const shown = value !== null && delta && Number.isFinite(delta.percent) ? delta : null
  return (
    <section data-kpi={label} className="relative grid content-start gap-1.5 rounded-[18px] border border-solid border-border bg-card px-5 py-[18px]">
      {/* With `tallLabel` the row keeps two lines, so a strip whose labels wrap (the "all apps" chips) keeps its values level. */}
      <div className={cn('flex items-start gap-1.5 text-[13px] leading-[19px] text-muted-foreground', tallLabel && 'min-h-[38px]')} data-kpi-label>
        <span className="min-w-0">{label}</span>
        {/* The chips and the '?' stay together after the label: the label wraps, they never drop onto a line alone. */}
        {(newField || allApps || help) && <span className="inline-flex h-[19px] shrink-0 items-center gap-1.5" data-kpi-marks>
          {newField && <NewFieldChip />}
          {allApps && <AllAppsChip />}
          {help && <Help text={help} />}
        </span>}
      </div>
      {value === null
        ? <div className="text-[32px] font-[650] leading-[1.1] tracking-[-.02em] text-faint" data-kpi-value="null" title={reason ?? NOT_REPORTED}>{DASH}</div>
        : <div className="num text-[32px] font-[650] leading-[1.1] tracking-[-.02em] text-foreground" data-kpi-value>
            {whole && unit === 'usd' ? wholeDollars(value) : formatValue(value, unit)}{of && <span className="text-base font-medium tracking-normal text-faint"> {of}</span>}
          </div>}
      <div className="flex min-h-[18px] flex-wrap items-center gap-1.5 text-[12.5px] leading-[18px] text-muted-foreground">
        {value === null && <span data-kpi-reason>{reason ?? NOT_REPORTED}</span>}
        {value !== null && meter && <span aria-hidden="true" data-meter className="block h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <b className="block h-full rounded-full" style={{ width: `${Math.round(meter.ratio * 1000) / 10}%`, background: TONE_VAR[meter.tone ?? 'ink'] }} />
        </span>}
        {shown && <><DeltaBadge d={shown} />{!note && <span data-kpi-versus>{shown.versus}</span>}<span className="sr-only">{note ? ` ${shown.versus}` : ''}</span></>}
        {value !== null && !meter && note && <span data-kpi-note>{note}</span>}
      </div>
      <div className="mt-1"><SourceChip source={source} detail={sourceDetail} /></div>
    </section>
  )
}
