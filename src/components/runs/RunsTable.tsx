// The Runs table of the approved Runs mock: a header with the count and a search, quick state chips, and one row per
// run with its state, request, app, step, pull request, who asked, spend and age. Sorting and the column filters are
// local; every value is the factory's (src/runsTable.ts), and one it does not send shows as "—".
// Hook-free but for the filter popovers' open state, so the server render in tests shows every row.
import {
  ArrowDownIcon, ArrowUpIcon, CheckIcon, CircleCheckIcon, CircleDashedIcon, CircleXIcon, ClockIcon, FilterIcon, HourglassIcon,
  LoaderCircleIcon, SearchIcon, SquareIcon, Undo2Icon, XIcon, type LucideIcon,
} from 'lucide-react'
import type { CSSProperties, MouseEvent, ReactNode } from 'react'
import { LIST_PRICE } from '../../dashboard.ts'
import { ago } from '../../live.ts'
import { EXTERNAL_REL } from '../../links.ts'
import {
  ended, QUICK_STATUSES, RUN_STATUSES, STATUS_LABEL, type RunQuery, type RunStatus, type RunTableRow, type SortKey,
} from '../../runsTable.ts'
import { Input } from '../ui/input.tsx'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover.tsx'
import './runs.css'

const ICON: Record<RunStatus, { Icon: LucideIcon; spin?: boolean }> = {
  running: { Icon: LoaderCircleIcon, spin: true }, waiting: { Icon: ClockIcon }, queued: { Icon: CircleDashedIcon },
  blocked: { Icon: SquareIcon }, failed: { Icon: CircleXIcon }, done: { Icon: CircleCheckIcon }, merged: { Icon: CheckIcon },
  'taken-back': { Icon: Undo2Icon }, cancelled: { Icon: XIcon }, expired: { Icon: HourglassIcon },
}

/** A run state as its coloured mark, named for screen readers. */
export function StatusMark({ status, size = 16 }: { status: RunStatus; size?: number }) {
  const { Icon, spin } = ICON[status]
  return (
    <span className="rt-mark" data-status={status} title={STATUS_LABEL[status]}>
      <Icon size={size} strokeWidth={2.4} className={spin ? 'rt-spin' : undefined} aria-hidden="true" />
      <span className="sr-only">{STATUS_LABEL[status]}</span>
    </span>
  )
}

const WHO: Record<'person' | 'agent', string> = { person: 'you', agent: 'agent' }
const DASH = <span className="rt-faint">—</span>
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

type Toggle<T> = { values: readonly T[]; on: ReadonlySet<T>; label: (v: T) => ReactNode; set: (next: Set<T>) => void }

/** A filter of checkboxes in a popover: a column's (State, App, By), and the same in the narrow controls. */
function FilterPop<T extends string>({ k, label, filter, text = false }: { k: SortKey; label: string; filter: Toggle<T>; text?: boolean }) {
  if (filter.values.length === 0) return null
  const n = filter.on.size
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className={`${text ? 'rt-chip' : 'rt-fb'}${n ? ' on' : ''}`} aria-label={`Filter ${label}`} title={`Filter ${label}`}
          data-filter={text ? undefined : k} data-narrow-filter={text ? k : undefined}>
          <FilterIcon size={13} aria-hidden="true" />{text && <span>{label}</span>}{n > 0 && <b>{n}</b>}
        </button>
      </PopoverTrigger>
      <PopoverContent className="rt-pop" data-filter-pop={text ? undefined : k} data-narrow-filter-pop={text ? k : undefined}>
        {filter.values.map(v => (
          <label key={v}>
            <input type="checkbox" checked={filter.on.has(v)} onChange={e => {
              const next = new Set(filter.on)
              if (e.target.checked) next.add(v)
              else next.delete(v)
              filter.set(next)
            }} />
            {filter.label(v)}
          </label>
        ))}
        <button type="button" className="btn rt-pop-clear" onClick={() => filter.set(new Set())}>Clear</button>
      </PopoverContent>
    </Popover>
  )
}

/** A column header: its sort button, and for State, App and By a filter popover of checkboxes. */
function Head<T extends string>({ k, label, query, onQuery, filter, className, srLabel }: {
  k: SortKey; label: string; query: RunQuery; onQuery: (q: RunQuery) => void; filter?: Toggle<T>; className?: string; srLabel?: boolean
}) {
  const on = query.sort === k
  const sort = () => onQuery({ ...query, sort: k, dir: on ? (query.dir === 1 ? -1 : 1) : 1 })
  const Arrow = query.dir === 1 ? ArrowUpIcon : ArrowDownIcon
  return (
    <th scope="col" className={className} aria-sort={on ? (query.dir === 1 ? 'ascending' : 'descending') : undefined} data-col={k}>
      <span className="rt-h">
        <button type="button" className={on ? 'rt-sort on' : 'rt-sort'} onClick={sort} data-sort={k}>
          {srLabel ? <span className="sr-only">{label}</span> : label}{on && <Arrow size={12} aria-hidden="true" />}
        </button>
        {filter && <FilterPop k={k} label={label} filter={filter} />}
      </span>
    </th>
  )
}

/** A Spend cell with no priced spend shows the harness-reported cost, marked as the Dashboard marks its dollars. */
const REPORTED_TITLE = `Harness-reported, all steps, ${LIST_PRICE}`
const SORT_LABEL: Record<SortKey, string> = { status: 'State', title: 'Request', app: 'App', step: 'Step', pr: 'PR', origin: 'By', spend: 'Spend', at: 'Updated' }

export interface RunsTableProps {
  /** The table's rows before the filters; `queryRuns` gives `shown`. */
  rows: readonly RunTableRow[]
  shown: readonly RunTableRow[]
  query: RunQuery
  onQuery: (q: RunQuery) => void
  openKey: string | null
  onOpen: (key: string) => void
  now: number
  /** One app's Runs: no App column and no App filter. */
  app: string | null
  /** The address of a run's row (its deep link). */
  hrefOf: (key: string) => string
  /** The app's colour variables (`--c2` is its dot), from /v1/config. */
  styleOf: (app: string) => CSSProperties
  /** What to show for an app (`display.name`, else its id); filters, keys and links keep the id. */
  labelOf?: (app: string) => string
  /** Said under the table: where the rows come from, Load older, or why finished runs are missing. */
  footer?: ReactNode
  /** Shown under the heading row, above the chips: the missing-run notice. */
  notice?: ReactNode
  /** History has older pages not loaded yet: the count and an empty result say the list is not all. */
  more?: boolean
}

/** The Runs table and its filters. */
export function RunsTable({ rows, shown, query, onQuery, openKey, onOpen, now, app, hrefOf, styleOf, labelOf = id => id, footer, notice, more = false }: RunsTableProps) {
  const apps = [...new Set(rows.map(r => r.app).filter((a): a is string => a !== null))].sort()
  const statuses = RUN_STATUSES.filter(s => rows.some(r => r.status === s))
  const origins = (['person', 'agent'] as const).filter(o => rows.some(r => r.origin === o))
  const filtered = query.status.size + query.app.size + query.origin.size > 0
  const quick = (s: RunStatus) => {
    const next = new Set(query.status)
    if (next.has(s)) next.delete(s)
    else next.add(s)
    onQuery({ ...query, status: next })
  }
  const follow = (key: string) => (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) { e.stopPropagation(); return }
    e.preventDefault()
    e.stopPropagation()
    onOpen(key)
  }
  const cols = app === null ? 8 : 7
  const byState: Toggle<RunStatus> = { values: statuses, on: query.status, label: s => <><StatusMark status={s} size={14} />{STATUS_LABEL[s]}</>, set: status => onQuery({ ...query, status }) }
  const byApp: Toggle<string> = { values: apps, on: query.app, label: a => <><i className="rt-dot" style={styleOf(a)} />{labelOf(a)}</>, set: a => onQuery({ ...query, app: a }) }
  const byOrigin: Toggle<'person' | 'agent'> = { values: origins, on: query.origin, label: o => WHO[o], set: origin => onQuery({ ...query, origin }) }
  const sortKeys = (Object.keys(SORT_LABEL) as SortKey[]).filter(k => app === null || k !== 'app')
  const Arrow = query.dir === 1 ? ArrowUpIcon : ArrowDownIcon
  return (
    <div className="rt" data-runs-table>
      <div className="rt-head">
        <h1 className="title-list">Runs</h1>
        <span className="rt-count" data-runs-count>{app ? labelOf(app) : 'All apps'} · {shown.length} of {rows.length}{more ? ' loaded' : ''}</span>
        <label className="rt-search">
          <SearchIcon size={15} aria-hidden="true" />
          <Input type="search" placeholder="Search title or key" aria-label="Search title or key" value={query.q}
            onChange={e => onQuery({ ...query, q: e.target.value })} data-runs-search />
        </label>
      </div>
      {notice}
      <div className="rt-chips" role="group" aria-label="Run state">
        {filtered && <button type="button" className="rt-chip rt-x" title="Clear filters" aria-label="Clear filters" data-runs-clear
          onClick={() => onQuery({ ...query, status: new Set(), app: new Set(), origin: new Set() })}><XIcon size={14} aria-hidden="true" /></button>}
        {QUICK_STATUSES.map(s => (
          <button type="button" key={s} className={query.status.has(s) ? 'rt-chip on' : 'rt-chip'} aria-pressed={query.status.has(s)}
            onClick={() => quick(s)} data-chip={s}>{STATUS_LABEL[s]}</button>
        ))}
      </div>
      {/* When the table is narrow its header is hidden: the sort and the column filters are here instead. */}
      <div className="rt-narrow" data-runs-narrow>
        <label className="rt-chip rt-sortsel">
          <span>Sort</span>
          <select value={query.sort} onChange={e => onQuery({ ...query, sort: e.target.value as SortKey, dir: 1 })} aria-label="Sort by" data-runs-sort>
            {sortKeys.map(k => <option key={k} value={k}>{SORT_LABEL[k]}</option>)}
          </select>
        </label>
        <button type="button" className="rt-chip rt-x" onClick={() => onQuery({ ...query, dir: query.dir === 1 ? -1 : 1 })}
          aria-label={query.dir === 1 ? 'Reverse the order' : 'Back to the usual order'} title="Reverse the order" aria-pressed={query.dir === -1} data-runs-dir>
          <Arrow size={14} aria-hidden="true" />
        </button>
        <FilterPop k="status" label="State" filter={byState} text />
        {app === null && <FilterPop k="app" label="App" filter={byApp} text />}
        <FilterPop k="origin" label="By" filter={byOrigin} text />
      </div>
      <table className="rt-table">
        <thead>
          <tr>
            <Head k="status" label="State" srLabel className="c-st" query={query} onQuery={onQuery} filter={byState} />
            <Head k="title" label="Request" className="c-title" query={query} onQuery={onQuery} />
            {app === null && <Head k="app" label="App" className="c-app" query={query} onQuery={onQuery} filter={byApp} />}
            <Head k="step" label="Step" className="c-step" query={query} onQuery={onQuery} />
            <Head k="pr" label="PR" className="c-pr" query={query} onQuery={onQuery} />
            <Head k="origin" label="By" className="c-by" query={query} onQuery={onQuery} filter={byOrigin} />
            <Head k="spend" label="Spend" className="c-spend" query={query} onQuery={onQuery} />
            <Head k="at" label="Updated" className="c-at" query={query} onQuery={onQuery} />
          </tr>
        </thead>
        <tbody>
          {shown.map(r => (
            // The title is the row's link (and its keyboard stop); a click anywhere else on the row opens it too.
            <tr key={r.key} data-run={r.key} data-status={r.status} data-source={r.source}
              className={r.key === openKey ? 'sel' : undefined} onClick={() => onOpen(r.key)}>
              <td className="c-st"><StatusMark status={r.status} /></td>
              <td className="c-title">
                <a className="rt-title" href={hrefOf(r.key)} onClick={follow(r.key)} data-row={r.key}
                  aria-current={r.key === openKey ? 'true' : undefined}>{r.title}</a>
                {!r.untitled && <span className="rt-key mono" data-f="key">{r.key}</span>}
                {r.note && <span className={r.note.bad ? 'rt-note bad' : 'rt-note'} data-f="note">{r.note.text}</span>}
              </td>
              {app === null && <td className="c-app" data-f="app">{r.app ? <><i className="rt-dot" style={styleOf(r.app)} />{labelOf(r.app)}</> : DASH}</td>}
              <td className="c-step" data-f="step">
                {ended(r.status) ? <span className="rt-soft">{STATUS_LABEL[r.status].toLowerCase()}</span>
                  : r.step ? <><span>{cap(r.step)}</span>{r.percent !== null && <span className="rt-soft mono"> {r.percent}%</span>}</> : DASH}
              </td>
              <td className="c-pr" data-f="pr">
                {r.pr !== null || r.prHref
                  ? r.prHref
                    ? <a className="rt-pr mono" href={r.prHref} target="_blank" rel={EXTERNAL_REL} onClick={e => e.stopPropagation()}>{r.pr !== null ? `#${r.pr}` : 'PR'}</a>
                    : <span className="mono">#{r.pr}</span>
                  : DASH}
              </td>
              <td className="c-by" data-f="origin">{r.origin ? <span className={`rt-org ${r.origin}`}>{WHO[r.origin]}</span> : DASH}</td>
              <td className="c-spend mono" data-f="spend">{r.spend
                ? r.spendReported
                  ? <span title={REPORTED_TITLE} data-spend-reported>{r.spend}<span className="rt-soft"> list</span></span>
                  : r.spend
                : DASH}</td>
              <td className="c-at" data-f="at">{r.at ? <time dateTime={r.at} title={r.at}>{ago(r.at, now)}</time> : DASH}</td>
            </tr>
          ))}
          {shown.length === 0 && (
            <tr className="rt-empty"><td colSpan={cols} data-runs-empty>{rows.length ? 'No runs match these filters.' : 'No runs yet.'}
              {more && ' Older finished runs are not loaded: Load older, under the list.'}</td></tr>
          )}
        </tbody>
      </table>
      {footer && <div className="rt-foot">{footer}</div>}
    </div>
  )
}
