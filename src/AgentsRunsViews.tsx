// The Agents (#agents) and Runs (#runs) screens. Read-only; missing fields read "unavailable".
// Built from the Inbox's parts in src/components/: ItemRow, StatusChip, ItemDetailPanel (with its StepTimeline).
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { NA } from './chips.ts'
import { ItemDetailPanel } from './components/ItemDetailPanel.tsx'
import { ItemRow } from './components/ItemRow.tsx'
import { OriginTag } from './components/OriginTag.tsx'
import { StatePill } from './components/StatePill.tsx'
import { StatusChip } from './components/StatusChip.tsx'
import type { ConsoleData } from './data.ts'
import type { ExplainState, ItemDetail } from './live.ts'
import { appHash } from './nav.ts'
import { chipValues, filterRuns, RUN_GROUPS, runSentence, type AgentCard, type RunFilter, type RunView } from './runs.ts'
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

/** Said in place of a run a link names that is not in the loaded list, never a silent drop; the list stays below. */
function MissingRun({ runKey, app, onClose }: { runKey: string; app: string | null; onClose: () => void }) {
  return (
    <section className="card" role="status" data-run-missing={runKey}>
      <div className="card-b flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="min-w-0 flex-1">Run <span className="mono">{runKey}</span> is not in this list, so it can't open here.
          {' '}Merged and closed requests are in the <a href={app === null ? '#inbox' : appHash(app)}>Inbox's Done group</a>.</span>
        <button type="button" className="btn" onClick={onClose} data-run-missing-close>Dismiss</button>
      </div>
    </section>
  )
}

/** The panel beside a list: main's ItemDetailPanel for the open run's item. It can expand to the full content area. */
function Split({ run, open, paused, now, close, children }: {
  run: RunView | undefined; open: OpenDetail; paused: boolean; now: number; close: () => void; children: ReactNode
}) {
  const [expanded, setExpanded] = useState(false)
  // Expanded stays set while runs change and resets when the panel closes.
  if (!run && expanded) setExpanded(false)
  const list = useRef<HTMLDivElement>(null)
  // Stable across renders, and hands focus back to the row that opened the panel.
  const onClose = usePanelClose(list, !!run, close)
  const onExpand = useCallback(() => setExpanded(x => !x), [])
  return (
    <div className={run ? 'inbox-split grid items-start gap-4' : 'grid gap-4'} data-split={run ? 'open' : 'closed'}
      data-panel-size={run ? (expanded ? 'full' : 'normal') : undefined}>
      <div ref={list} className="grid min-w-0 gap-4" data-list>{children}</div>
      {run && <ItemDetailPanel item={run.item} detail={open.detail} explain={open.explain} paused={paused} now={now} onClose={onClose}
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
      : <Split run={run} open={open} paused={d.paused === true} now={now} close={() => setOpen(null)}>
        <div className="agents">{cards.map(a => <AgentCardView key={a.id} a={a} now={now} openKey={openKey} open={setOpen} />)}</div>
      </Split>}
  </>
}

/* ---------- Runs ---------- */

/** One row of filter chips (main's StatusChip, with counts); selecting the selected chip clears it. */
function FilterChips({ label, values, count, value, set }: {
  label: string; values: string[]; count: (v: string) => number; value: string | null; set: (v: string | null) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={label} data-chips={label}>
      <span className="sub">{label}</span>
      {values.map(v => <StatusChip key={v} label={v.replace('_', ' ')} count={count(v)} selected={value === v} onSelect={() => set(value === v ? null : v)} />)}
    </div>
  )
}

const GROUP_TITLE: Record<RunView['group'], string> = { live: 'Live', waiting: 'Waiting', finished: 'Finished' }

/** The Runs screen body, controlled and hook-free: filter, open run and its detail come from props, so tests can drive it. */
export function RunsBody({ runs, filter, openKey, onFilter, onOpen, now, paused = false, open = { detail: { state: 'loading' }, explain: { state: 'loading' } }, app = null }: {
  runs: RunView[]; filter: RunFilter; openKey: string | null
  onFilter: (f: RunFilter) => void; onOpen: (key: string | null) => void
  now: number; paused?: boolean; open?: OpenDetail
  /** One app's Runs (its runs only, no App filter); null: every app's. */
  app?: string | null
}) {
  const shown = filterRuns(runs, filter)
  const run = openKey ? runs.find(r => r.key === openKey) : undefined
  return <>
    <section className="card">
      <div className="card-b filters">
        <FilterChips label="Run state" values={chipValues(runs, 'state')} value={filter.state} set={state => onFilter({ ...filter, state })}
          count={v => filterRuns(runs, { ...filter, state: v }).length} />
        {app === null && <FilterChips label="App" values={chipValues(runs, 'app')} value={filter.app} set={a => onFilter({ ...filter, app: a })}
          count={v => filterRuns(runs, { ...filter, app: v }).length} />}
      </div>
    </section>
    <Split run={run} open={open} paused={paused} now={now} close={() => onOpen(null)}>
      {RUN_GROUPS.map(g => {
        const rows = shown.filter(r => r.group === g)
        return <section className="card overflow-hidden" key={g} data-runs-group={g}>
          <div className="card-h"><h2>{GROUP_TITLE[g]}</h2><span className="hint">{rows.length}</span></div>
          {rows.length ? <div>{rows.map(r => <RunRow key={r.key} run={r} now={now} selected={r.key === openKey} onOpen={onOpen} />)}</div>
            : g === 'finished'
              ? <div className="card-b sub" data-runs-finished-empty>None in the factory's open list. Merged and closed requests are in the{' '}
                <a href={app === null ? '#inbox' : appHash(app)}>Inbox's Done group</a>.</div>
              : <div className="card-b sub">None.</div>}
        </section>
      })}
    </Split>
  </>
}

export function Runs({ d, initial, now: fixedNow, fetcher, link = null, onLink, loaded = true, app = null }: {
  d: ConsoleData; initial?: Partial<RunFilter> & { open?: string }; now?: number; fetcher?: Fetch
  /** One app's Runs: `d` is already scoped to it, and the App filter is hidden. Null: every app's. */
  app?: string | null
  /** The run a deep link (`#runs/GH-12`) opens; `onLink` reports the open row. */
  link?: string | null; onLink?: (key: string | null) => void
  /** The data has loaded (not the sample shown while connecting), so an unlisted deep-link key can be dropped. */
  loaded?: boolean
}) {
  const now = useNow(fixedNow)
  const [filter, setFilter] = useState<RunFilter>({ state: initial?.state ?? null, app: app === null ? initial?.app ?? null : null })
  const runs = d.runList ?? null
  const [openKey, setOpen, missing, dismiss] = useLinkedOpen(initial?.open ?? null, link, onLink,
    loaded && runs !== null ? key => runs.some(r => r.key === key) : null)
  const open = useItemDetail(openKey && runs?.some(r => r.key === openKey) ? openKey : null, fetcher)
  return <>
    <Head size="list" title="Runs" lede="Every run: live first, then waiting, then finished. Items with no run yet are in the Inbox. Cost, when a run reports it, is the harness's figure at list price, not a bill." />
    {missing && !runs?.some(r => r.key === missing) && <MissingRun runKey={missing} app={app} onClose={dismiss} />}
    {runs === null
      ? <section className="card"><div className="card-b sub" data-unavailable>Run list {NA}: /v1/status gave no items.</div></section>
      : <RunsBody runs={runs} filter={filter} openKey={openKey} onFilter={setFilter} onOpen={setOpen} now={now} paused={d.paused === true} open={open} app={app} />}
  </>
}

/** Machines and Context: placeholders until their screens land (console nav v2, part B). */
export function Placeholder({ title }: { title: string }) {
  return <>
    <Head title={title} lede={`The ${title} screen is coming in a later update.`} />
    <section className="card" data-placeholder={title.toLowerCase()}><div className="card-b sub">Nothing to show here yet.</div></section>
  </>
}
