// The Dashboard screen (specs/dashboard/prd.md §4): pill tabs, the app and period pickers, a KPI strip and cards per
// tab built from the card models of src/dashboard.ts, the states of §4.4, the Observability card under Overview and
// the Planned strip. It reads nothing itself: App.tsx reads the period's digests and passes what the cache holds.
import { ChevronDownIcon, LayoutGridIcon } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import {
  type BarListCard, type Card, type DailyRuns, type LineCard, type Period, type PeriodView, PERIODS, type SlotCard, type SplitCard, type StackCard,
  type StepTableCard, type Tab, TABS, toDashboard, type WeekBarsCard,
} from '../../dashboard.ts'
import type { Observability } from '../../data.ts'
import type { Link } from '../../live.ts'
import { appHash } from '../../nav.ts'
import { LoadingState } from '../bui/loading-state.tsx'
import { SegmentedControl } from '../bui/segmented-control.tsx'
import { ShimmerBar } from '../bui/shimmer.tsx'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover.tsx'
import { BarList } from './BarList.tsx'
import { BarWeeks } from './BarWeeks.tsx'
import { isKpi, kpiProps, linePoints, PLANNED, sourceOf, splitRows, stackProps, TAB_LABELS, UNIT } from './cards.ts'
import { DASH } from './chart.ts'
import { AllAppsChip, NewFieldChip, SourceChip } from './chips.tsx'
import { KpiCard } from './KpiCard.tsx'
import { LineWeeks } from './LineWeeks.tsx'
import { ObsCard } from './Observability.tsx'
import { StackWeeks } from './StackWeeks.tsx'
import { StepTable } from './StepTable.tsx'
import type { ChartTone } from './types.ts'

const LINE_TONE: Record<string, ChartTone> = { costLine: 'warn', hoursLine: 'info', waitingLine: 'warn', failRateLine: 'bad' }

const box = 'relative grid content-start gap-3 rounded-[18px] border border-solid border-border bg-card px-5 py-[18px]'

/** A chart card: title and its chips, the fixed notes, the chart, and the source chip. */
function ChartCard({ c, wide, children }: { c: Card; wide?: boolean; children: ReactNode }) {
  const { source, detail } = sourceOf(c.source.chip)
  return (
    <section className={`${box}${wide ? ' min-[1000px]:col-span-2' : ''}`} data-card={c.id} data-kind={c.kind}>
      <div className="flex flex-wrap items-center gap-1.5">
        <h2 className="m-0 text-[15px] font-semibold text-foreground">{c.title}</h2>
        {c.kind === 'slot' && <NewFieldChip />}
        {c.allApps && <AllAppsChip />}
      </div>
      {c.notes.length > 0 && <p className="m-0 text-[12.5px] text-muted-foreground" data-card-note>{c.notes.join(' · ')}</p>}
      {children}
      <SourceChip source={source} detail={detail} />
    </section>
  )
}

const Slot = ({ c }: { c: SlotCard }) =>
  <p className="m-0 text-[13px] text-muted-foreground" data-slot>{DASH} {c.reason}</p>

function Chart({ c }: { c: Card }) {
  switch (c.kind) {
    case 'line':
      return <ChartCard c={c} wide><LineWeeks title={c.title} points={linePoints(c as LineCard)} unit={UNIT[c.unit]} tone={LINE_TONE[c.id] ?? 'accent'} /></ChartCard>
    case 'split': {
      const s = c as SplitCard
      return <ChartCard c={c}>
        <BarList title={c.title} rows={splitRows(s)} unit="ratio" />
        <p className="m-0 text-[12.5px] text-muted-foreground" data-when>{s.when}</p>
      </ChartCard>
    }
    case 'bars': {
      const b = c as BarListCard
      return <ChartCard c={c}><BarList title={c.title} rows={b.rows} unit={UNIT[b.unit]} empty={b.reason ?? undefined} /></ChartCard>
    }
    case 'weekBars': {
      const b = c as WeekBarsCard
      return <ChartCard c={c} wide><BarWeeks title={c.title} points={linePoints(b)} unit={UNIT[b.unit]} /></ChartCard>
    }
    case 'stack': {
      const st = c as StackCard
      return <ChartCard c={c} wide>{st.series.length === 0
        ? <p className="m-0 text-[13px] text-muted-foreground" data-chart-empty>{DASH} {st.reason ?? 'no model spend in the period'}</p>
        : <StackWeeks {...stackProps(st)} />}</ChartCard>
    }
    case 'steps': {
      const t = c as StepTableCard
      return <ChartCard c={c} wide>
        <StepTable title={c.title} rows={t.rows} empty={t.reason ?? undefined} />
      </ChartCard>
    }
    case 'slot':
      return <ChartCard c={c} wide={c.id === 'mergedWeeks' || c.id === 'spendByModel' || c.id === 'stepTable'}><Slot c={c} /></ChartCard>
    default:
      return null
  }
}

/** The app picker: the existing Popover, whose entries only change the hash. */
function AppPicker({ app, apps }: { app: string | null; apps: readonly string[] }) {
  const [open, setOpen] = useState(false)
  const list = app && !apps.includes(app) ? [app, ...apps] : apps
  const entry = (href: string, label: string, current: boolean) => (
    <a key={href} href={href} aria-current={current ? 'page' : undefined} onClick={() => setOpen(false)} data-app-entry={label}
      className={`block rounded-lg px-2.5 py-1.5 text-[13px] text-foreground no-underline hover:bg-muted ${current ? 'font-semibold' : ''}`}>{label}</a>
  )
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger data-app-picker aria-label={`App: ${app ?? 'all apps'}. Change`}
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-solid border-border bg-card px-3 text-[13px] font-medium text-foreground [font:inherit]">
        <LayoutGridIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />{app ?? 'All apps'}
        <ChevronDownIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent aria-label="Show the dashboard of" data-app-menu
        className="grid min-w-48 gap-0.5 rounded-xl border border-solid border-border bg-card p-1 shadow-lg">
        {entry('#dashboard', 'All apps', app === null)}
        {list.map(a => entry(appHash(a, 'dashboard'), a, a === app))}
      </PopoverContent>
    </Popover>
  )
}

/** Cards still being read: shimmering boxes the shape of the KPI strip and a chart. */
function Skeleton() {
  return (
    <div className="grid gap-3" aria-hidden="true" data-skeleton>
      <div className="grid grid-cols-2 gap-3 min-[1000px]:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => <div key={i} className={`${box} gap-2.5`}><ShimmerBar className="w-2/5" /><ShimmerBar className="h-6 w-3/5" /><ShimmerBar className="w-1/3" /></div>)}
      </div>
      <div className={box}><ShimmerBar className="w-1/4" /><ShimmerBar className="h-28 w-full rounded-xl" /></div>
    </div>
  )
}

/** Autonomy with both of its numbers null in every week answered: why, instead of two empty charts. */
function AutonomyWhy({ why, cards }: { why: string; cards: readonly Card[] }) {
  return (
    <section className={box} data-autonomy-why>
      <div className="flex flex-wrap items-center gap-1.5">
        <h2 className="m-0 text-[15px] font-semibold text-foreground">Times you were needed and waiting share</h2>
        {cards.some(c => c.allApps) && <AllAppsChip />}
      </div>
      <p className="m-0 text-[13px] text-muted-foreground">{DASH} {why}</p>
      <div className="flex flex-wrap gap-1.5">{cards.map(c => { const s = sourceOf(c.source.chip); return <SourceChip key={c.id} source={s.source} detail={s.detail} /> })}</div>
    </section>
  )
}

function Planned() {
  return (
    <section className="grid gap-2 rounded-[18px] border border-dashed border-border px-5 py-4" aria-label="Planned" data-planned>
      <h2 className="m-0 text-[13px] font-semibold text-muted-foreground">Planned</h2>
      <ul className="m-0 grid list-none gap-1 p-0 text-[13px]">
        {PLANNED.map(p => <li key={p.what} data-planned-item><span className="text-foreground">{p.what}</span><span className="text-muted-foreground">: {p.why}</span></li>)}
      </ul>
    </section>
  )
}

export function Dashboard({ view, status, app, apps, obs, link, onPeriod, tab: shown, onTab }: {
  /** The period's weekly answers, as the digest cache holds them (offline: weeks not read say so). */
  view: PeriodView
  /** The last /v1/status `dailyRuns`, or null when status never answered. */
  status: DailyRuns | null
  /** The app picked (`#app/<id>/dashboard`), or null for all apps. */
  app: string | null
  apps: readonly string[]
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
    <div className="dashboard grid gap-4" data-view="dashboard" data-tab={tab}>
      <div className="head">
        <div>
          <h1>Dashboard</h1>
          <p className="lede">What the factory merged, what it cost, how long it took and how often you were needed, week by week.{app && ' Cards marked "all apps" have no per-app split in the factory.'}</p>
        </div>
        <div className="max-w-full overflow-x-auto">
          <SegmentedControl label="Dashboard tab" options={TABS.map(t => ({ value: t, label: TAB_LABELS[t] }))} value={tab} onChange={setTab} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3" data-filters>
        <AppPicker app={app} apps={apps} />
        <SegmentedControl label="Period" options={PERIODS.map(p => ({ value: String(p), label: `${p} weeks` }))} value={String(view.period)}
          onChange={v => onPeriod?.(Number(v) as Period)} />
        {(link === 'stale' || link === 'offline') && answered && <span className="stale" data-out-of-date>Out of date</span>}
        {m.caption && <span className="text-[12.5px] text-muted-foreground" data-caption>{m.caption}</span>}
      </div>
      {link === 'offline' && !answered && <p className="m-0 text-[13px] text-muted-foreground" data-dash-unreachable>
        The factory can&apos;t be reached: no week of this period has been read.</p>}
      {reading
        ? <><LoadingState label={`Reading ${view.weeks.length} weeks from the factory…`} /><Skeleton /></>
        : <div className="grid gap-3" data-tab-body={tab}>
          {kpis.length > 0 && <div className="grid grid-cols-2 gap-3 min-[1000px]:grid-cols-4" data-kpis>
            {kpis.map(c => <div key={c.id} className="grid" data-card={c.id} data-kind={c.kind}><KpiCard {...kpiProps(c)} /></div>)}
          </div>}
          {tab === 'autonomy' && m.autonomyWhy
            ? <AutonomyWhy why={m.autonomyWhy} cards={charts} />
            : charts.length > 0 && <div className="grid gap-3 min-[1000px]:grid-cols-2" data-charts>{charts.map(c => <Chart key={c.id} c={c} />)}</div>}
        </div>}
      {tab === 'overview' && <ObsCard o={obs} sample={false} allApps={app !== null} />}
      <Planned />
    </div>
  )
}
