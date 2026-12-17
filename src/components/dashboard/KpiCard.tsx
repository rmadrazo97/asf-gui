// One KPI of a Dashboard tab (PRD §4.1, §4.3): label with its chips and '?', the value, the "vs previous N weeks"
// badge coloured by whether the change is good for this metric, a note and the source chip.
import { ArrowDownIcon, ArrowUpIcon, MinusIcon } from 'lucide-react'
import { cn } from '../../lib/utils.ts'
import { DASH, formatValue, NOT_REPORTED } from './chart.ts'
import { AllAppsChip, Help, NewFieldChip, SourceChip } from './chips.tsx'
import type { KpiCardProps, KpiDelta } from './types.ts'

function DeltaBadge({ d }: { d: KpiDelta }) {
  const pct = Math.round(d.percent)
  const Icon = pct > 0 ? ArrowUpIcon : pct < 0 ? ArrowDownIcon : MinusIcon
  const tone = pct === 0 ? 'flat' : d.good ? 'good' : 'bad'
  return (
    <span data-delta={tone} className={cn('num inline-flex items-center gap-0.5 rounded-md px-1.5 text-xs font-semibold',
      tone === 'good' ? 'bg-ok-soft text-ok' : tone === 'bad' ? 'bg-bad-soft text-bad' : 'bg-muted text-muted-foreground')}>
      <Icon aria-hidden="true" className="size-3" />
      <span className="sr-only">{pct > 0 ? 'up ' : pct < 0 ? 'down ' : 'flat '}</span>{Math.abs(pct)}%
      {tone !== 'flat' && <span className="sr-only">{tone === 'good' ? ', better' : ', worse'}</span>}
    </span>
  )
}

export function KpiCard({ label, value, unit, of, reason, delta, note, source, sourceDetail, allApps, newField, help }: KpiCardProps) {
  // No badge for a null value, nor for a change from a half that summed to 0 (an infinite or undefined percent).
  const shown = value !== null && delta && Number.isFinite(delta.percent) ? delta : null
  return (
    <section data-kpi={label} className="relative grid content-start gap-1.5 rounded-[18px] border border-border bg-card px-5 py-[18px]">
      <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">
        <span>{label}</span>
        {newField && <NewFieldChip />}
        {allApps && <AllAppsChip />}
        {help && <Help text={help} />}
      </div>
      {value === null
        ? <div className="text-[32px] font-semibold leading-tight tracking-tight text-faint" data-kpi-value="null" title={reason ?? NOT_REPORTED}>{DASH}</div>
        : <div className="num text-[32px] font-semibold leading-tight tracking-tight text-foreground" data-kpi-value>
            {formatValue(value, unit)}{of && <span className="text-base font-medium text-faint"> {of}</span>}
          </div>}
      <div className="flex min-h-[18px] flex-wrap items-center gap-1.5 text-[12.5px] text-muted-foreground">
        {value === null && <span data-kpi-reason>{reason ?? NOT_REPORTED}</span>}
        {shown && <><DeltaBadge d={shown} /><span>{shown.versus}</span></>}
        {value !== null && note && <span data-kpi-note>{shown ? `· ${note}` : note}</span>}
      </div>
      <div className="mt-1"><SourceChip source={source} detail={sourceDetail} /></div>
    </section>
  )
}
