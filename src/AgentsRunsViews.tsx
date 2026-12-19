// The Agents (#agents) and Runs (#runs) screens. Read-only; missing fields read "unavailable".
// Agents is built from the Inbox's parts in src/components/ (ItemRow, ItemDetailPanel with its StepTimeline); Runs is
// the table of the approved Runs mock (src/components/runs/RunsTable.tsx), and a run opens its own page (RunDetail.tsx).
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { HistoryRow } from './api.ts'
import { toApps } from './apps/model.ts'
import { colorVars } from './apps/view.ts'
import { useAppLabel } from './apps/label.ts'
import { NA } from './chips.ts'
import { ItemDetailPanel } from './components/ItemDetailPanel.tsx'
import { ItemRow } from './components/ItemRow.tsx'
import { OriginTag } from './components/OriginTag.tsx'
import { StatePill } from './components/StatePill.tsx'
import { RunDetail } from './components/runs/RunDetail.tsx'
import { RunsTable } from './components/runs/RunsTable.tsx'
import type { ConsoleData, Item } from './data.ts'
import type { ExplainState, ItemDetail } from './live.ts'
import { appHash, itemHash } from './nav.ts'
import { runSentence, type AgentCard, type RunView } from './runs.ts'
import { EMPTY_QUERY, queryRuns, RUN_HISTORY_STATES, toRunTable, type RunQuery, type RunStatus } from './runsTable.ts'
import { useHistory, type History } from './useHistory.ts'
import { useItemDetail, type Fetch } from './useItemDetail.ts'
import { useNow } from './useNow.ts'
import { usePanelClose } from './usePanelClose.ts'

const show = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? NA : String(v))

function Head({ title, lede, size }: { title: string; lede: ReactNode; size?: 'list' }) {
  return <div className="head"><div><h1 className={size ? `title-${size}` : undefined}>{title}</h1><p className="lede">{lede}</p></div></div>
}

function Why({ what, d }: { what: string; d: ConsoleData }) {
  const why = d.unavailable?.config
  return why === 'loading'
    ? <div className="card-b sub" data-loading="config">{what} loading from /v1/config…</div>
    : <div className="card-b sub" data-unavailable>{what} {NA}: {why ? '/v1/config did not answer' : '/v1/config gave no lanes'}.</div>
}

/** The detail of the open run, read by the caller (hooks stay out of the pure bodies). */
export interface OpenDetail { detail: ItemDetail; explain: ExplainState }

/**
 * One run as main's ItemRow: title, run sentence, tags, app and time. The tags are the key, origin and
 * run state; `compact` (the narrow Agents cards) keeps only the run state. The wrapper carries the divider.
 */
function RunRow({ run, now, selected, onOpen, compact = false }: { run: RunView; now: number; selected: boolean; onOpen: (key: string) => void; compact?: boolean }) {
  const state = <span data-f="state"><StatePill state={run.state} /></span>
  return (
    <div data-run={run.key} data-group={run.group} className="border-b border-border last:border-b-0">
      <ItemRow itemKey={run.key} title={run.item.title} sentence={runSentence(run)} app={run.app}
        updatedAt={run.item.updatedAt} now={now} fallbackTime={run.item.updated} selected={selected} onOpen={() => onOpen(run.key)}
        tags={compact ? state : <><span className="tag" data-f="key">{run.key}</span><OriginTag origin={run.origin} />{state}</>} />
    </div>
  )
}

/**
 * The open row's key, opened by a row click, a deep link (`link`, as `#runs/GH-12`) or the `initial` key tests use.
 * Opening or closing a row reports it to `onLink`, so the hash follows it. `listed` says whether a key is in the
 * loaded list (null while the list has not loaded): a deep link to a key that is not listed is then dropped from
 * the URL, so its panel never opens by itself later. The third value is that dropped key, kept so the screen can
 * say so, until a row is opened, the notice is closed or another key is linked.
 */
function useLinkedOpen(initial: string | null, link: string | null, onLink: ((key: string | null) => void) | undefined,
  listed: ((key: string) => boolean) | null): [string | null, (key: string | null) => void, string | null, () => void] {
  const [openKey, setOpenKey] = useState<string | null>(initial ?? link)
  const [linked, setLinked] = useState(link)
  const [missing, setMissing] = useState<string | null>(null)
  if (link !== linked) {
    setLinked(link)
    setOpenKey(link)
    // The drop itself turns the link to null: the notice stays. Another key replaces it.
    if (link !== null && link !== missing) setMissing(null)
  }
  const open = useCallback((key: string | null) => {
    setOpenKey(key)
    if (key !== null) setMissing(null)
    if (onLink) { setLinked(key); onLink(key) }
  }, [onLink])
  const unknown = !!link && listed !== null && !listed(link)
  if (unknown && openKey === link) setOpenKey(null)
  if (unknown && missing !== link) setMissing(link)
  useEffect(() => { if (unknown) onLink?.(null) }, [unknown, onLink])
  const dismiss = useCallback(() => setMissing(null), [])
  return [openKey, open, missing, dismiss]
}

/** Said in place of a run a link names that the factory did not answer for, never a silent drop; the list stays below. */
function MissingRun({ runKey, onClose }: { runKey: string; onClose: () => void }) {
  return (
    <section className="card" role="status" data-run-missing={runKey}>
      <div className="card-b flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="min-w-0 flex-1">Run <span className="mono">{runKey}</span> can't open: /v1/status did not answer for it.</span>
        <button type="button" className="btn" onClick={onClose} data-run-missing-close>Dismiss</button>
      </div>
    </section>
  )
}

/** The panel beside a list: main's ItemDetailPanel for the open run's item. It can expand to the full content area. */
function Split({ item, open, paused, now, close, children }: {
  item: Item | undefined; open: OpenDetail; paused: boolean; now: number; close: () => void; children: ReactNode
}) {
  const [expanded, setExpanded] = useState(false)
  // Expanded stays set while runs change and resets when the panel closes.
  if (!item && expanded) setExpanded(false)
  const list = useRef<HTMLDivElement>(null)
  // Stable across renders, and hands focus back to the row that opened the panel.
  const onClose = usePanelClose(list, !!item, close)
  const onExpand = useCallback(() => setExpanded(x => !x), [])
  return (
    <div className={item ? 'inbox-split grid items-start gap-4' : 'grid gap-4'} data-split={item ? 'open' : 'closed'}
      data-panel-size={item ? (expanded ? 'full' : 'normal') : undefined}>
      <div ref={list} className="grid min-w-0 gap-4" data-list>{children}</div>
      {item && <ItemDetailPanel item={item} detail={open.detail} explain={open.explain} paused={paused} now={now} onClose={onClose}
        expanded={expanded} onExpand={onExpand} />}
    </div>
  )
}

/* ---------- Agents ---------- */

/** "now: GH-100 verify, 12 min"; "idle"; or unavailable when status gave no liveStep. */
function NowLine({ now }: { now: AgentCard['now'] }) {
  if (now === undefined) return <p className="sub" data-f="now" data-unavailable>now: {NA}</p>
  if (now === null) return <p className="sub" data-f="now">now: idle</p>
  return <p className="sub" data-f="now">now: <span className="mono">{now.key}</span> {now.kind}{now.elapsed ? `, ${now.elapsed}` : ''}</p>
}

function AgentCardView({ a, now, openKey, open }: { a: AgentCard; now: number; openKey: string | null; open: (key: string) => void }) {
  const r = a.runner
  return (
    <section className="card agent" data-agent={a.id} data-lane={a.lane ?? ''}>
      <div className="card-h"><h2 className="mono">{a.agent}</h2>
        <span className="hint">{a.lane ? `lane ${a.lane} · ` : ''}<StatePill state={a.state} cls={a.state === 'on' ? 'p-ok' : a.state === 'kit missing' ? 'p-bad' : undefined} /></span></div>
      <div className="card-b">
        <p className="sub">{a.note}</p>
        <dl className="kv">
          <dt>From</dt><dd data-f="source">{a.source}</dd>
          {a.intake && <><dt>Kits</dt><dd className="mono" data-f="kits">{a.agent} · intake {a.intake}</dd></>}
          {a.lane && <><dt>maxOpenPRs</dt><dd className="num" data-f="maxOpenPRs">{a.maxOpenPRs ?? '—'}</dd></>}
          {a.runner !== undefined && <>
            <dt>Harness</dt><dd className="mono" data-f="harness">{r ? `${r.harnessType} ${r.harnessVersion}` : NA}</dd>
            <dt>Model</dt><dd className="mono" data-f="model">{r ? `${r.modelTier}${r.modelId ? ` · ${r.modelId}` : ''}` : NA}</dd>
            <dt>maxTurns</dt><dd className="num" data-f="maxTurns">{show(r?.maxTurns)}</dd>
            <dt>timeoutMinutes</dt><dd className="num" data-f="timeoutMinutes">{show(r?.timeoutMinutes)}</dd>
          </>}
        </dl>
        {a.id === 'development' && <NowLine now={a.now} />}
      </div>
      {a.outcomes !== undefined && <div data-f="outcomes">
        <div className="card-b"><h3>Recent outcomes</h3>{a.outcomes === null && <p className="sub" data-unavailable>Recent outcomes {NA}.</p>}
          {a.outcomes?.length === 0 && <p className="sub">No finished runs yet.</p>}</div>
        {a.outcomes && a.outcomes.length > 0 && <div>{a.outcomes.map(o => <RunRow key={o.key} run={o} now={now} selected={o.key === openKey} onOpen={open} compact />)}</div>}
      </div>}
    </section>
  )
}

export function Agents({ d, initialOpen = null, now: fixedNow, fetcher, link = null, onLink, loaded = true }: {
  d: ConsoleData; initialOpen?: string | null; now?: number; fetcher?: Fetch
  /** The run a deep link (`#agents/GH-12`) opens; `onLink` reports the open row. */
  link?: string | null; onLink?: (key: string | null) => void
  /** The data has loaded (not the sample shown while connecting), so an unlisted deep-link key can be dropped. */
  loaded?: boolean
}) {
  const now = useNow(fixedNow)
  const cards = d.agentCards ?? null
  const [openKey, setOpen] = useLinkedOpen(initialOpen, link, onLink,
    loaded && cards !== null ? key => cards.some(c => c.outcomes?.some(r => r.key === key)) : null)
  const run = openKey ? cards?.flatMap(c => c.outcomes ?? []).find(r => r.key === openKey) : undefined
  const open = useItemDetail(run?.key ?? null, fetcher)
  return <>
    <Head title="Agents" lede="The core pack's implementer on the development lane, your own sessions on the attended lane, and the review agent." />
    {cards === null
      ? <section className="card"><Why what="Agents" d={d} /></section>
      : <Split item={run?.item} open={open} paused={d.paused === true} now={now} close={() => setOpen(null)}>
        <div className="agents">{cards.map(a => <AgentCardView key={a.id} a={a} now={now} openKey={openKey} open={setOpen} />)}</div>
      </Split>}
  </>
}

/* ---------- Runs ---------- */

/** The address a run's row links to: its deep link on this Runs screen. */
const runHref = (app: string | null) => (key: string) => (app === null ? itemHash('runs', key) : appHash(app, 'runs', key))

/** The line under the table: where the rows come from, Load older, and why finished runs may be missing. */
function HistoryFoot({ history }: { history: History | null }) {
  const read = history?.read ?? null
  return <>
    <span>Open runs from <span className="mono">status</span> · finished from <span className="mono">history</span> · spend is the run&apos;s priced calls, else the harness-reported cost (marked <span className="mono">list</span>), at list price, not a bill</span>
    {read?.state === 'loading' && <span data-history-loading>Finished runs loading from /v1/history…</span>}
    {read?.state === 'failed' && <span data-history-unavailable>Finished runs unavailable: /v1/history did not answer. The last merged requests are shown.</span>}
    {read?.state === 'not-found' && <span data-history-not-found>{read.message}</span>}
    {read?.state === 'old' && <span data-history-old>The last merged requests. Older history needs a newer factory.</span>}
    {read?.state === 'ok' && read.stale && <span data-history-stale>Finished runs may be out of date: /v1/history did not answer.</span>}
    {read?.state === 'ok' && read.olderFailed && <span data-history-older-failed>Older runs did not load.</span>}
    {read?.state === 'ok' && read.next && <span>·{' '}
      <button type="button" className="rt-more" onClick={history!.loadOlder} disabled={read.more} data-load-older>{read.more ? 'Loading older…' : 'Load older'}</button></span>}
  </>
}

/**
 * The Runs screen body, controlled and hook-free: rows, query, open run and its detail come from props, so tests can
 * drive it. `history` null: finished runs come from status's last merged requests only.
 */
export function RunsBody({ runs, history = null, merged = null, items = [], query, onQuery, openKey, onOpen, now, paused = false,
  open = { detail: { state: 'loading' }, explain: { state: 'loading' } }, app = null, styleOf = NO_STYLE, labelOf, foot = null, notice = null }: {
  runs: RunView[]; history?: readonly HistoryRow[] | null; merged?: readonly Item[] | null
  /** Status's open items: a history row whose key is one of them with no run is left out. */
  items?: readonly Item[]
  query: RunQuery; onQuery: (q: RunQuery) => void; openKey: string | null; onOpen: (key: string | null) => void
  now: number; paused?: boolean; open?: OpenDetail
  /** One app's Runs (its runs only, no App column or filter); null: every app's. */
  app?: string | null
  styleOf?: (app: string) => CSSProperties
  /** What to show for an app (`display.name`, else its id). */
  labelOf?: (app: string) => string
  /** The history read, for the line under the table. */
  foot?: History | null
  /** The missing-run notice, under the heading. */
  notice?: ReactNode
}) {
  const rows = toRunTable(runs, history, merged, items)
  const shown = queryRuns(rows, query)
  const row = openKey ? rows.find(r => r.key === openKey) : undefined
  return (
    <Split item={row?.item} open={open} paused={paused} now={now} close={() => onOpen(null)}>
      <RunsTable rows={rows} shown={shown} query={query} onQuery={onQuery} openKey={openKey} onOpen={onOpen} now={now} app={app}
        hrefOf={runHref(app)} styleOf={styleOf} labelOf={labelOf} footer={<HistoryFoot history={foot} />} notice={notice}
        more={foot?.read.state === 'ok' && !!foot.read.next} />
    </Split>
  )
}

const NO_STYLE = (): CSSProperties => ({})
/** The run page's read: the whole event log, no design diagram (the page does not show one). */
const RUN_PAGE_READ = { allEvents: true, explain: false } as const

export function Runs({ d, initial, now: fixedNow, fetcher, link = null, onLink, loaded = true, app = null }: {
  d: ConsoleData; initial?: { open?: string; app?: string; state?: RunStatus }; now?: number; fetcher?: Fetch
  /** One app's Runs: `d` is already scoped to it, and the App column and filter are hidden. Null: every app's. */
  app?: string | null
  /** The run a deep link (`#runs/GH-12`) opens; `onLink` reports the open row. */
  link?: string | null; onLink?: (key: string | null) => void
  /** The data has loaded (not the sample shown while connecting), so an unlisted deep-link key can be dropped. */
  loaded?: boolean
}) {
  const now = useNow(fixedNow)
  const [query, setQuery] = useState<RunQuery>(() => ({
    ...EMPTY_QUERY,
    status: new Set(initial?.state ? [initial.state] : []),
    app: new Set(app === null && initial?.app ? [initial.app] : []),
  }))
  const runs = d.runList ?? null
  // Finished runs: every history state, for this app only when scoped. Read once the live data is in.
  const history = useHistory(app, loaded && runs !== null, fetcher, RUN_HISTORY_STATES)
  const read = history.read
  const historyRows = read.state === 'ok' ? read.rows : null
  // An open run is its own page (`#runs/<KEY>`, `#app/<app>/runs/<KEY>`), read from /v1/status {"key"}, every page of
  // its log, without the design diagram. The linked key is read before it opens: a permalink is kept whether or not the
  // loaded list has it, and dropped only when the factory does not answer for it.
  const wanted = link ?? initial?.open ?? null
  const open = useItemDetail(wanted, fetcher, RUN_PAGE_READ)
  const [openKey, setOpen, missing, dismiss] = useLinkedOpen(initial?.open ?? null, link, onLink,
    loaded && runs !== null && open.detail.state !== 'loading' ? key => key !== wanted || open.detail.state === 'ok' : null)
  // A row opens its page as a new history entry, so Back returns to the table as it was.
  const go = useCallback((key: string | null) => { if (key) location.hash = runHref(app)(key); else setOpen(null) }, [app, setOpen])
  const colors = useMemo(() => new Map(toApps(d, 0).map(a => [a.id, colorVars(a)])), [d])
  const styleOf = useCallback((a: string): CSSProperties => colors.get(a) ?? colorVars({ color: 'slate' }), [colors])
  const labelOf = useAppLabel()
  if (openKey && runs !== null) return <RunDetail runKey={openKey} detail={open.detail} app={app} now={now} styleOf={styleOf} labelOf={labelOf} />
  return <>
    {runs === null && <Head size="list" title="Runs" lede="Every run: live, waiting and finished." />}
    {runs === null
      ? <>
        {missing && <MissingRun runKey={missing} onClose={dismiss} />}
        <section className="card"><div className="card-b sub" data-unavailable>Run list {NA}: /v1/status gave no items.</div></section>
      </>
      : <RunsBody runs={runs} history={historyRows} merged={d.merged} items={d.items} query={query} onQuery={setQuery} openKey={openKey} onOpen={go}
        notice={missing ? <MissingRun runKey={missing} onClose={dismiss} /> : null}
        now={now} paused={d.paused === true} open={open} app={app} styleOf={styleOf} labelOf={labelOf} foot={history} />}
  </>
}

/** Machines and Context: placeholders until their screens land (console nav v2, part B). */
export function Placeholder({ title }: { title: string }) {
  return <>
    <Head title={title} lede={`The ${title} screen is coming in a later update.`} />
    <section className="card" data-placeholder={title.toLowerCase()}><div className="card-b sub">Nothing to show here yet.</div></section>
  </>
}
