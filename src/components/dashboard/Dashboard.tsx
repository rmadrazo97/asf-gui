// The Dashboard screen (specs/dashboard/prd.md §4) in the approved mock's look: the title with the pill tabs on its
// right, the app picker on the left and the period dropdown on the right, a KPI strip and cards per tab built from the
// card models of src/dashboard.ts, the states of §4.4, the export health card under Overview and the Planned strip.
// It reads nothing itself: App.tsx reads the period's digests and passes what the cache holds.
import './dashboard.css'
import { CheckIcon, ChevronDownIcon } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import {
  type BarListCard, type Card, type DailyRuns, type LineCard, type Period, type PeriodView, PERIODS, type SlotCard, type SplitCard, type StackCard,
  type StepTableCard, type Tab, TABS, toDashboard, type WeekBarsCard, MIN_MERGES_FOR_RATIO,
} from '../../dashboard.ts'
import { useAppLabel } from '../../apps/label.ts'
import type { ColorName } from '../../apps/model.ts'
import type { Observability } from '../../data.ts'
import type { Link } from '../../live.ts'
import { cn } from '../../lib/utils.ts'
import { appHash } from '../../nav.ts'
import { LoadingState } from '../bui/loading-state.tsx'
import { ShimmerBar } from '../bui/shimmer.tsx'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover.tsx'
import { BarList } from './BarList.tsx'
import { BarWeeks } from './BarWeeks.tsx'
import {
  barRows, isKpi, kpiProps, LINE_AREA, LINE_TONE, linePoints, PLANNED, sourceOf, STEP_TONE, stackProps, stepRows, subtitleOf, TAB_LABELS, UNIT,
} from './cards.ts'
import { DASH, formatValue } from './chart.ts'
import { AllAppsChip, NewFieldChip, SourceChip } from './chips.tsx'
import { KpiCard } from './KpiCard.tsx'
import { LineWeeks } from './LineWeeks.tsx'
import { ObsCard } from './Observability.tsx'
import { StackWeeks } from './StackWeeks.tsx'
import { StepTable } from './StepTable.tsx'

/** The mock's card: 18 px corners, 18/20 px padding, the title block on the left and the source chip on the right. */
export const CARD = 'relative rounded-[18px] border border-solid border-border bg-card px-5 pt-[18px] pb-4'
const NOTE = 'mt-2.5 text-xs text-faint'

/** A card's header: title with its chips, the subtitle under it, the source chip(s) top-right. */
export function CardHead({ title, chips, sub, source }: { title: string; chips?: ReactNode; sub?: string; source: ReactNode }) {
  return (
    <header className="mb-2 flex items-start justify-between gap-2.5">
      <div className="min-w-0">
        <h2 className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold leading-[22px] text-foreground">{title}{chips}</h2>
        {sub && <p className="mt-[3px] text-[12.5px] leading-[18px] text-muted-foreground" data-card-note>{sub}</p>}
      </div>
      {source}
    </header>
  )
}

/** A chart card: the header, then the chart. `reported`: the weeks that answered, for the summed cards' subtitles. */
function ChartCard({ c, period, reported, wide, children }: { c: Card; period: number; reported: number; wide?: boolean; children: ReactNode }) {
  const { source, detail } = sourceOf(c.source.chip)
  return (
    <section className={cn(CARD, wide && 'min-[1000px]:col-span-2')} data-card={c.id} data-kind={c.kind}>
      <CardHead title={c.title} sub={subtitleOf(c, period, reported)} source={<SourceChip source={source} detail={detail} />}
        chips={<>{c.kind === 'slot' && <NewFieldChip />}{c.allApps && <AllAppsChip />}</>} />
      {children}
    </section>
  )
}

const Slot = ({ c }: { c: SlotCard }) =>
  <p className="text-[13px] text-muted-foreground" data-slot>{DASH} {c.reason}</p>

/** Where the time goes: the waiting share as the mock's two-part block, striped amber and ink. */
function Split({ s }: { s: SplitCard }) {
  if (s.waiting === null || s.rest === null) {
    return <p className="mt-1.5 text-[13px] text-muted-foreground" data-split-null title={s.reason ?? undefined}>{DASH} {s.reason}</p>
  }
  const parts = [
    { key: 'waiting', label: 'Waiting for a person', share: s.waiting, cls: 'd-wait' },
    { key: 'rest', label: 'Everything else', share: s.rest, cls: 'd-rest' },
  ]
  // A part under 18% is too narrow for its words: they move into the caption.
  const narrow = parts.filter(p => p.share < 0.18)
  const pct = (v: number) => formatValue(v, 'ratio')
  return <>
    <div className="mt-1.5 flex h-24 overflow-hidden rounded-[14px]" data-split role="img"
      aria-label={parts.map(p => `${p.label} ${pct(p.share)}`).join(', ')}>
      {parts.map(p => p.share > 0 && <div key={p.key} data-part={p.key} title={`${p.label}: ${pct(p.share)}`}
        className={cn(p.cls, 'flex min-w-0 flex-col justify-end px-3.5 py-3 text-[12.5px] leading-[18px]')} style={{ width: `${Math.round(p.share * 1000) / 10}%` }}>
        {p.share >= 0.18 && <><b className="num text-2xl font-[650] leading-8">{pct(p.share)}</b><span className="truncate">{p.label}</span></>}
      </div>)}
    </div>
    <p className={NOTE} data-when>
      {narrow.length > 0 && <>{narrow.map(p => `${p.label} ${pct(p.share)}`).join(' · ')}. </>}
      Everything else includes the factory working, CI and the queue.
      {s.ago && <> {s.ago.weeks} weeks ago: {pct(s.ago.waiting)} waiting.</>}
    </p>
  </>
}

/** This week's value of an Autonomy line, big, over the line (the mock's `.dbig`). */
function Big({ c, size }: { c: LineCard; size: 'lg' | 'md' }) {
  const p = c.points[c.points.length - 1]
  if (!p || p.value === null) return null
  return <div className={cn('num font-[650] tracking-[-.02em] text-foreground', size === 'lg' ? 'mt-[-2px] mb-1 text-[38px] leading-[1.15]' : 'mt-[-2px] mb-1 text-[28px] leading-[1.2]')}
    data-big title={p.quiet ? 'last 4 weeks' : 'this week'}>
    {formatValue(p.value, UNIT[c.unit])}{p.quiet && <span className="ml-2 text-[13px] font-medium tracking-normal text-muted-foreground">last 4 weeks</span>}
  </div>
}

function Chart({ c, period, reported, colors }: { c: Card; period: number; reported: number; colors?: ReadonlyMap<string, ColorName> }) {
  const labelOf = useAppLabel()
  switch (c.kind) {
    case 'line': {
      const l = c as LineCard
      const line = <LineWeeks title={c.title} points={linePoints(l)} unit={UNIT[l.unit]} tone={LINE_TONE[c.id] ?? 'violet'} area={LINE_AREA.has(c.id)} />
      const big = c.id === 'timesNeededLine' ? 'lg' : c.id === 'waitingLine' ? 'md' : null
      return <ChartCard c={c} period={period} reported={reported} wide>{big && <Big c={l} size={big} />}{line}</ChartCard>
    }
    case 'split':
      return <ChartCard c={c} period={period} reported={reported}><Split s={c as SplitCard} /></ChartCard>
    case 'bars': {
      const b = c as BarListCard
      return <ChartCard c={c} period={period} reported={reported}><div className="mt-1.5"><BarList title={c.title} rows={barRows(b, colors, labelOf)} unit={UNIT[b.unit]} empty={b.reason ?? undefined} /></div>
        {c.id === 'spendByApp' && b.rows.some(r => r.sub) && <p className={NOTE} data-per-change>Per merged change for apps with {MIN_MERGES_FOR_RATIO} or more merges in the period.</p>}
      </ChartCard>
    }
    case 'weekBars': {
      const b = c as WeekBarsCard
      return <ChartCard c={c} period={period} reported={reported} wide><BarWeeks title={c.title} points={linePoints(b)} unit={UNIT[b.unit]} /></ChartCard>
    }
    case 'stack': {
      const st = c as StackCard
      return <ChartCard c={c} period={period} reported={reported} wide>{st.series.length === 0
        ? <p className="text-[13px] text-muted-foreground" data-chart-empty>{DASH} {st.reason ?? 'no model spend in the period'}</p>
        : <StackWeeks {...stackProps(st)} />}</ChartCard>
    }
    case 'steps': {
      const t = c as StepTableCard
      return <ChartCard c={c} period={period} reported={reported} wide>
        <StepTable title={c.title} rows={stepRows(t.rows)} empty={t.reason ?? undefined} trend={`${period}-week trend`} tones={STEP_TONE} />
        {t.rows.length > 0 && <p className={NOTE}>Wall time of the step, not time in the queue. Sparklines use their own scale.</p>}
      </ChartCard>
    }
    case 'slot':
      return <ChartCard c={c} period={period} reported={reported} wide={c.id === 'mergedWeeks' || c.id === 'spendByModel' || c.id === 'stepTable' || c.id === 'costLine'}><Slot c={c} /></ChartCard>
    default:
      return null
  }
}

/** The mock's filter button (`.dsel`): 10 px corners, a hairline border, 13 px medium text and a chevron. */
const SELECT = 'inline-flex h-8 cursor-pointer items-center gap-1 rounded-[10px] border border-solid border-border bg-card px-3 text-[13px] font-medium text-foreground [font-family:inherit] hover:bg-muted'
// The menu sets the size its buttons inherit (`button { font: inherit }` in styles.css beats utilities on them).
const MENU = 'grid min-w-44 gap-0.5 rounded-xl border border-solid border-border bg-card p-1 text-[13px] shadow-lg'
const ENTRY = 'flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border-0 bg-transparent px-2.5 py-1.5 text-left text-[13px] text-foreground no-underline [font-family:inherit] hover:bg-muted'

/** The app picker ("App · All ⌄", or the app picked): the existing Popover, whose entries only change the hash. */
function AppPicker({ app, apps }: { app: string | null; apps: readonly string[] }) {
  const [open, setOpen] = useState(false)
  const labelOf = useAppLabel()
  const list = app && !apps.includes(app) ? [app, ...apps] : apps
  const entry = (href: string, label: string, current: boolean, shown = label) => (
    <a key={href} href={href} aria-current={current ? 'page' : undefined} onClick={() => setOpen(false)} data-app-entry={label}
      className={cn(ENTRY, current && 'font-semibold')}>{shown}{current && <CheckIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />}</a>
  )
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger data-app-picker aria-label={`App: ${app ? labelOf(app) : 'all apps'}. Change`} className={SELECT}>
        {app ? <span data-app-picked>{labelOf(app)}</span> : <>App · <span data-app-picked>All</span></>}
        <ChevronDownIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent aria-label="Show the dashboard of" data-app-menu className={MENU}>
        {entry('#dashboard', 'All apps', app === null)}
        {list.map(a => entry(appHash(a, 'dashboard'), a, a === app, labelOf(a)))}
      </PopoverContent>
    </Popover>
  )
}

/** The period dropdown ("Last 12 weeks ⌄"): 4, 12 or 26 whole ISO weeks (PRD §3). */
function PeriodPicker({ period, onPeriod }: { period: Period; onPeriod?: (p: Period) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger data-period-picker aria-label={`Period: last ${period} weeks. Change`} className={SELECT}>
        Last {period} weeks<ChevronDownIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="end" role="group" aria-label="Period" data-period-menu className={MENU}>
        {PERIODS.map(p => <button key={p} type="button" aria-pressed={p === period} data-period={p} className={ENTRY}
          onClick={() => { setOpen(false); if (p !== period) onPeriod?.(p) }}>
          <span className={p === period ? 'font-semibold' : undefined}>Last {p} weeks</span>{p === period && <CheckIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />}
        </button>)}
      </PopoverContent>
    </Popover>
  )
}

/** The mock's pill tabs: a bordered strip, the picked tab filled with ink. */
function Tabs({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
  return (
    <div role="group" aria-label="Dashboard tab" data-dash-tabs
      className="ml-auto flex max-w-full gap-1 overflow-x-auto rounded-full border border-solid border-border bg-card p-1 text-[13.5px] font-medium leading-4">
      {TABS.map(t => <button key={t} type="button" aria-pressed={t === tab} data-filter={t} onClick={() => onTab(t)}
        className={cn('group inline-flex shrink-0 cursor-pointer items-center whitespace-nowrap rounded-full border-0 px-4 py-[7px]', t === tab ? 'bg-[var(--d-ink)]' : 'bg-transparent')}>
        {/* The colour sits on the label: the unlayered `button { color: inherit }` in styles.css beats a utility on the button. */}
        <span data-segment-label className={cn('leading-4',
          t === tab ? 'text-background' : 'text-muted-foreground group-hover:text-foreground')}>{TAB_LABELS[t]}</span>
      </button>)}
    </div>
  )
}

/** Cards still being read: shimmering boxes the shape of the KPI strip and a chart. */
function Skeleton() {
  return (
    <div className="grid gap-3.5" aria-hidden="true" data-skeleton>
      <div className="grid grid-cols-2 gap-3.5 min-[1000px]:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => <div key={i} className={cn(CARD, 'grid gap-2.5')}><ShimmerBar className="w-2/5" /><ShimmerBar className="h-6 w-3/5" /><ShimmerBar className="w-1/3" /></div>)}
      </div>
      <div className={cn(CARD, 'grid gap-3')}><ShimmerBar className="w-1/4" /><ShimmerBar className="h-28 w-full rounded-xl" /></div>
    </div>
  )
}

/** Autonomy with both of its numbers null in every week answered: why, instead of two empty charts. */
function AutonomyWhy({ why, cards }: { why: string; cards: readonly Card[] }) {
  return (
    <section className={CARD} data-autonomy-why>
      <CardHead title="Times you were needed and waiting share" chips={cards.some(c => c.allApps) && <AllAppsChip />}
        source={<div className="flex flex-wrap justify-end gap-1.5">{cards.map(c => { const s = sourceOf(c.source.chip); return <SourceChip key={c.id} source={s.source} detail={s.detail} /> })}</div>} />
      <p className="text-[13px] text-muted-foreground">{DASH} {why}</p>
    </section>
  )
}

/** What the page does not draw, and why: the mock's dashed card of dashed pills. */
function Planned() {
  return (
    <section className="rounded-[18px] border border-dashed border-border px-5 pt-[18px] pb-4" aria-label="Planned" data-planned>
      <CardHead title="Planned, not drawn yet" sub="No source today. Spec: research card I-040." source={null} />
      <ul className="flex flex-wrap gap-2">
        {PLANNED.map(p => <li key={p.what} data-planned-item title={p.why}
          className="rounded-full border border-dashed border-border px-3 py-[5px] text-[12.5px] text-muted-foreground">{p.what}<span className="sr-only">: {p.why}</span></li>)}
      </ul>
    </section>
  )
}

export function Dashboard({ view, status, app, apps, colors, obs, link, onPeriod, tab: shown, onTab }: {
  /** The period's weekly answers, as the digest cache holds them (offline: weeks not read say so). */
  view: PeriodView
  /** The last /v1/status `dailyRuns`, or null when status never answered. */
  status: DailyRuns | null
  /** The app picked (`#app/<id>/dashboard`), or null for all apps. */
  app: string | null
  apps: readonly string[]
  /** The colour each app sets in /v1/config (apps.<app>.display.color), for spend by app; an app without one has no dot. */
  colors?: ReadonlyMap<string, ColorName>
  obs: Observability | undefined
  link: Link
  onPeriod?: (p: Period) => void
  /** The tab, held by the caller so picking an app (a new hash) keeps it; the screen's own when not given. */
  tab?: Tab; onTab?: (t: Tab) => void
}) {
  const [own, setOwn] = useState<Tab>('overview')
  const tab = shown ?? own
  const setTab = onTab ?? setOwn
  const m = useMemo(() => toDashboard(view, status, app), [view, status, app])
  const answered = view.weeks.some(w => view.results[w]?.state === 'ok')
  const reading = m.loading === view.weeks.length && link !== 'offline'
  const cards = m.tabs[tab]
  const kpis = cards.filter(isKpi)
  const charts = cards.filter(c => !isKpi(c))
  return (
    <div className="dashboard grid min-w-0 max-w-[1240px] grid-cols-[minmax(0,1fr)] gap-3.5" data-view="dashboard" data-tab={tab}>
      <div className="mt-1 mb-0.5 flex flex-wrap items-center gap-4">
        <h1>Dashboard</h1>
        <Tabs tab={tab} onTab={setTab} />
      </div>
      {/* The console's unlayered `button { font: inherit }` beats utilities: the filter buttons take the row's 13 px medium. */}
      <div className="mb-1 flex flex-wrap items-center gap-2 text-[13px] font-medium" data-filters>
        <AppPicker app={app} apps={apps} />
        <span className="flex-1" />
        {/* Out of date only when the factory is offline (PRD 4.4). A stale link can be a slow needs-you read, which this page
            does not use; a week that failed says so in the caption. */}
        {link === 'offline' && answered && <span className="stale" data-out-of-date>Out of date</span>}
        {m.caption && <span className="text-[12.5px] font-normal text-muted-foreground" data-caption>{m.caption}</span>}
        <PeriodPicker period={view.period} onPeriod={onPeriod} />
      </div>
      {app && <p className="-mt-2 text-[12.5px] text-muted-foreground" data-app-note>Cards marked <AllAppsChip /> have no per-app split in the factory.</p>}
      {link === 'offline' && !answered && <p className="text-[13px] text-muted-foreground" data-dash-unreachable>
        The factory can&apos;t be reached: no week of this period has been read.</p>}
      {reading
        ? <><LoadingState label={`Reading ${view.weeks.length} weeks from the factory…`} /><Skeleton /></>
        : <div className="grid gap-3.5" data-tab-body={tab}>
          {kpis.length > 0 && <div className="grid grid-cols-2 gap-3.5 min-[1000px]:grid-cols-4" data-kpis>
            {kpis.map(c => <div key={c.id} className="grid" data-card={c.id} data-kind={c.kind}><KpiCard {...kpiProps(c, view.period)} tallLabel={app !== null} /></div>)}
          </div>}
          {tab === 'autonomy' && m.autonomyWhy
            ? <AutonomyWhy why={m.autonomyWhy} cards={charts} />
            : charts.length > 0 && <div className="grid gap-3.5 min-[1000px]:grid-cols-2" data-charts>{charts.map(c => <Chart key={c.id} c={c} period={view.period} reported={m.answered} colors={colors} />)}</div>}
        </div>}
      {tab === 'overview' && <ObsCard o={obs} sample={false} allApps={app !== null} />}
      <Planned />
    </div>
  )
}
