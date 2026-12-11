import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Context, type ContextReads } from './components/Context.tsx'
import { Cmd, Copy } from './components/CopyCommand.tsx'
import { Inbox } from './components/Inbox.tsx'
import { Machines, type MachinesReads } from './components/Machines.tsx'
import { Card, Status, StatusRow } from './components/Panel.tsx'
import { waitOf } from './inbox.ts'
import type { ConsoleData, Item, Need, StepMark, Unavailable as Why, WaitKind } from './data.ts'
import type { LearnSuggestionsResponse, SlotsResponse, VmToolchainsResponse } from './api.ts'
import {
  ageText, createDigestCache, fetchApiPort, fetchExplain, DIGEST_REFRESH_MS, emptyLiveState, readScreen, REFRESH_MS, requestCommand, startLive, toLiveView,
  type ExplainState, type Link, type LiveState, type LiveView,
} from './live.ts'
import { explainCandidates, type Read } from './machines.ts'
import { Metrics } from './MetricsView.tsx'
import { rangeReadsOn, rangeWeeks, SAMPLE_NOW, sampleRange, type RangeDays, type RangeView } from './metrics.ts'

export type ViewId = 'inbox' | 'work' | 'runs' | 'needs' | 'machines' | 'context' | 'config' | 'health' | 'metrics'
/** `overview` is the old name of the home; it still opens the inbox. */
export type View = ViewId | 'overview'
const VIEWS: [ViewId, string][] = [
  ['inbox', 'Inbox'], ['work', 'Work'], ['runs', 'Runs & agents'],
  ['needs', 'Needs you'], ['machines', 'Machines'], ['context', 'Context'], ['config', 'Configuration'], ['health', 'Health'], ['metrics', 'Metrics'],
]
const ICONS: Record<ViewId, ReactNode> = {
  inbox: <path d="M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5" />,
  work: <path d="M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z" />,
  runs: <path d="M5 4l14 8-14 8z" />,
  needs: <path d="M12 3a6 6 0 0 0-6 6v4l-2 3h16l-2-3V9a6 6 0 0 0-6-6zM10 19a2 2 0 0 0 4 0" />,
  machines: <><rect x="3" y="4" width="18" height="7" rx="1" /><rect x="3" y="13" width="18" height="7" rx="1" /><path d="M7 7.5h.01M7 16.5h.01" /></>,
  context: <path d="M5 4h10l4 4v12H5zM14 4v5h5M8 13h8M8 17h5" />,
  config: <><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></>,
  health: <path d="M3 12h4l2-6 4 12 2-6h6" />,
  metrics: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
}

/* ---------- small parts ---------- */
const PILL: Record<string, string> = {
  created: 'p-mute', triaged: 'p-info', queued: 'p-mute', running: 'p-acc running', in_review: 'p-warn',
  merged: 'p-ok', failed: 'p-bad', cancelled: 'p-mute', waiting: 'p-warn', done: 'p-ok', idle: 'p-mute', scheduled: 'p-info',
}
function Pill({ state, label, cls }: { state?: string | null; label?: string; cls?: string }) {
  return <span className={`pill ${cls ?? PILL[state ?? ''] ?? 'p-mute'}`}>{label ?? state?.replace('_', ' ') ?? '—'}</span>
}

const WAIT: Record<WaitKind, string> = {
  ci: 'waiting for CI', review: 'waiting for your review', answer: 'waiting for your answer',
  accept: 'waiting for your accept', level: 'needs a higher level',
}
const waitText = (w: string) => WAIT[w as WaitKind] ?? `waiting: ${w}`

/** Shown wherever the live API gives no data, instead of sample data. */
const NA = 'unavailable'
function Unavailable({ what }: { what: string }) {
  return <div className="card-b sub" data-unavailable>{what} unavailable: the factory API does not provide it.</div>
}

/** Shown on the panels of one live action that is still loading or whose last read failed. */
function ReadUnavailable({ what, action, why }: { what: string; action: keyof Why; why: Why[keyof Why] }) {
  return why === 'loading'
    ? <div className="card-b sub" data-loading={action}>{what} loading from /v1/{action}…</div>
    : <div className="card-b sub" data-read-unavailable={action}>{what} unavailable: /v1/{action} did not answer.</div>
}

function Head({ title, lede, aside }: { title: string; lede: ReactNode; aside?: ReactNode }) {
  return <div className="head"><div><h1>{title}</h1><p className="lede">{lede}</p></div>{aside}</div>
}

function NeedRow({ n }: { n: Need }) {
  return (
    <div className="row">
      <span className="sev" style={{ background: `var(--${n.sev})` }} />
      <div className="grow"><div className="t">{n.text}</div><div className="sub"><span className="tag">{n.key}</span> {n.kind}{n.facts?.map(f => <span key={f}> · {f}</span>)}</div></div>
      <Copy text={n.cmd} />
    </div>
  )
}

/* ---------- views ---------- */
export function Work({ d, open }: { d: ConsoleData; open: (k: string) => void }) {
  const cols: [string, string][] = [['triaged', 'Triaged'], ['queued', 'Queued'], ['running', 'Running'], ['in_review', 'In review'], ['done', 'Done & failed']]
  const inCol = (c: string) => d.items.filter(i => c === 'done' ? ['merged', 'failed', 'cancelled'].includes(i.state) : i.state === c)
  return <>
    <Head title="Work" lede="Every item in your tracker repo, by state. Select one to see its steps."
      aside={<Cmd text={requestCommand(d.app)} max={420} />} />
    <div className="board">
      {cols.map(([c, label]) => (
        <div className="col" key={c}>
          <div className="col-h"><span>{label}</span><span className="num">{inCol(c).length}</span></div>
          {inCol(c).map(i => (
            <button className="tile" type="button" key={i.key} onClick={() => open(i.key)}>
              <span className="k"><span className="tag">{i.key}</span><Pill state={i.state} /></span>
              <span className="t">{i.title}</span>
              <span className="m">{i.route && <span className="tag">{i.route}</span>}{i.pr && <span className="tag">PR #{i.pr}</span>}{waitOf(i) && <span className="tag">{waitText(waitOf(i)!)}</span>}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
    <Card title="All items" hint={`${d.items.length} items`}>
      <div className="tbl-wrap"><table>
        <thead><tr><th>Key</th><th>Title</th><th>State</th><th>Route</th><th>Tier</th><th>PR</th><th>Updated</th></tr></thead>
        <tbody>{d.items.map(i => (
          <tr className="click" key={i.key} tabIndex={0} onClick={() => open(i.key)} onKeyDown={e => e.key === 'Enter' && open(i.key)}>
            <td><span className="tag">{i.key}</span></td>
            <td><div className="t">{i.title}</div>{waitOf(i) && <div className="sub">{waitText(waitOf(i)!)}</div>}{i.reason && <div className="sub">reason {i.reason}</div>}</td>
            <td><Pill state={i.state} /></td><td className="mono">{i.route ?? NA}</td><td className="mono">{i.tier ?? '—'}</td>
            <td className="num">{i.pr ? (i.prUrl ? <a href={i.prUrl} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}>#{i.pr}</a> : `#${i.pr}`) : '—'}</td><td className="sub">{i.updated}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </Card>
  </>
}

export function Runs({ d }: { d: ConsoleData }) {
  return <>
    <Head title="Runs & agents" lede="Each agent step runs inside the shared Lima VM on your Claude seat. Cost is what the harness reports at list price, not a bill." />
    <Card title="Agents" hint={`from the locked core pack ${d.pack}`}>
      {d.agents
        ? <div className="list">{d.agents.map(a => (
          <div className="row" key={a.name}><div className="grow"><div className="t mono">{a.name}</div><div className="sub">{a.does}</div></div><span className="sub">{a.note}</span><Pill state={a.state} /></div>
        ))}</div>
        : <Unavailable what="Agents" />}
    </Card>
    <Card title="Recent runs" hint={`daily runs ${d.dailyRuns}`}>
      {d.runs ? <div className="tbl-wrap"><table>
        <thead><tr><th>Run</th><th>Item</th><th>Agent</th><th>Step</th><th>State</th><th>Duration</th><th>Cost</th><th>Isolation</th><th>Egress</th></tr></thead>
        <tbody>{d.runs.map(r => (
          <tr key={r.id}><td className="mono">{r.id}</td><td><span className="tag">{r.key}</span></td><td className="mono">{r.agent}</td><td>{r.step}</td>
            <td><Pill state={r.state} /></td><td className="num">{r.took}</td><td className="num">{r.cost}</td><td className="mono">{r.isolation}</td><td><Pill cls="p-warn" label={r.egress} /></td></tr>
        ))}</tbody>
      </table></div> : <Unavailable what="Run list" />}
    </Card>
  </>
}

export function Needs({ d }: { d: ConsoleData }) {
  return <>
    <Head title="Needs you" lede="Decisions only you can make. The console never accepts, answers or merges for you: copy the command and run it in your own terminal." />
    {d.unavailable?.['needs-you']
      ? <Card title="Waiting on you"><ReadUnavailable what="Needs you" action="needs-you" why={d.unavailable['needs-you']} /></Card>
      : <Card title={d.needsNote ? 'Waiting on you' : undefined} hint={d.needsNote}><div className="list">{d.needs.map((n, i) => <NeedRow key={`${i}${n.key}`} n={n} />)}</div></Card>}
    <p className="note">Agent-raised items show no title here by design. Read the brief in your terminal (or on the accept page, if you switch it on) before accepting.</p>
  </>
}

function FileText({ text }: { text: string }) {
  return <pre className="file">{text.split('\n').map((line, i) => {
    const hash = line.indexOf('#')
    const code = hash >= 0 ? line.slice(0, hash) : line
    const m = /^(\s*)([\w./<>-]+)(:)(.*)$/.exec(code)
    return <span key={i}>
      {m ? <>{m[1]}<span className="k">{m[2]}</span>{m[3]}{m[4]}</> : code}
      {hash >= 0 && <span className="c">{line.slice(hash)}</span>}
      {'\n'}
    </span>
  })}</pre>
}

export function Config({ d }: { d: ConsoleData }) {
  const [picked, setFile] = useState('.factory/factory.yaml')
  const files = d.files ?? {}
  const paths = Object.keys(files)
  const file = picked in files ? picked : paths[0]
  const groups: [string, string[]][] = [
    [`Control repo · ${d.app}`, paths.filter(f => !f.startsWith('~'))],
    ['This machine', paths.filter(f => f.startsWith('~'))],
  ]
  return <>
    <Head title="Configuration" lede="What the service applied from main, plus the local deploy block. Change it by pull request; the console only shows it."
      aside={<Cmd text="factory explain --diff origin/main" max={360} />} />
    {d.unavailable?.config && <Card title="Applied configuration"><ReadUnavailable what="Configuration (owner, apps, core pack, harness, applied commit)" action="config" why={d.unavailable.config} /></Card>}
    {d.files ? <Card className="cfg">
      <div className="tree">{groups.map(([g, fs]) => <div key={g} style={{ display: 'contents' }}>
        <div className="dir">{g}</div>
        {fs.map(f => <button key={f} type="button" aria-pressed={f === file} onClick={() => setFile(f)}>{f.replace('.factory/', '').replace('~/.config/asf/', '')}</button>)}
      </div>)}</div>
      <div style={{ minWidth: 0 }}>
        <div className="file-h"><span className="mono">{file ?? '—'}</span><Status tone="ok" label={`applied ${d.applied}`} /></div>
        <FileText text={file ? files[file] : ''} />
      </div>
    </Card> : <Card title="Configuration files" hint={`applied ${d.applied}`}><Unavailable what="Config file text" /></Card>}
    <Card title="Optional modules" hint="guide 07 · absent is off">
      {d.modules ? <div className="tbl-wrap"><table>
        <thead><tr><th>Module</th><th>What</th><th>State</th><th>Switch</th></tr></thead>
        <tbody>{d.modules.map(m => <tr key={m.id}><td className="mono">{m.id}</td><td>{m.what}</td><td>{m.on ? <Status tone="ok" label="on" /> : <Status tone="mute" label="off" />}</td><td className="mono">{m.switch}</td></tr>)}</tbody>
      </table></div> : <Unavailable what="Modules" />}
    </Card>
  </>
}

export function Health({ d }: { d: ConsoleData }) {
  return <>
    <Head title="Health" lede={<>The same lines as <span className="mono">factory status</span>.</>} aside={<Cmd text="factory status" max={260} />} />
    <Card className="health">{d.health.map(h => (
      <StatusRow key={h.name} name={h.name} detail={h.detail}><Status tone={h.tone} label={h.value} /></StatusRow>
    ))}</Card>
    <p className="note">Local mode sets aside three protections a cloud install has: no microVM per run, open egress, and your login in the same VM as the agent's commands. The console shows this on every screen.</p>
  </>
}

/* ---------- item drawer ---------- */
const DOT: Record<StepMark, string> = { ok: 'ok', run: 'run', bad: 'bad', todo: '' }

export function Drawer({ item, app, close }: { item: Item; app: string; close: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])
  const wait = waitOf(item)
  const next = wait === 'accept' ? `factory accept ${item.key}` : wait === 'answer' ? `factory answer ${item.key}` : `factory status ${item.key}`
  return <>
    <div className="drawer-bg" onClick={close} />
    <aside className="drawer" role="dialog" aria-modal="true" aria-label={item.key}>
      <div className="drawer-h">
        <div className="top"><span className="tag">{item.key} · {app}</span><button className="close" type="button" onClick={close} aria-label="Close" autoFocus>✕</button></div>
        <h2>{item.title}</h2>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}><Pill state={item.state} />{wait && <Pill cls="p-warn" label={waitText(wait)} />}</div>
      </div>
      <div className="drawer-b">
        <dl className="kv">
          <dt>Route</dt><dd className="mono">{item.route ?? NA}</dd>
          <dt>Agent</dt><dd className="mono">{item.agent ?? NA}</dd>
          <dt>Review tier</dt><dd className="mono">{item.tier ?? '—'}{item.tierReason && ` · ${item.tierReason}`}</dd>
          <dt>Pull request</dt><dd>{item.pr ? (item.prUrl ? <a href={item.prUrl} target="_blank" rel="noreferrer">#{item.pr}</a> : `#${item.pr} on factory/${item.key.toLowerCase()}`) : '—'}</dd>
          <dt>Run</dt><dd><Pill state={item.run} />{item.reason && <> reason <span className="mono">{item.reason}</span></>}</dd>
          <dt>Updated</dt><dd>{item.updated}</dd>
          {item.facts?.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd className="mono">{v}</dd></div>)}
        </dl>
        <div><h2 style={{ marginBottom: 12 }}>Steps</h2>{item.steps ? <ol className="steps">
          {item.steps.map((st, i) => <li key={`${i}${st.name}`}><span className={`dot ${DOT[st.mark]}`} /><div><div>{st.name}</div>{st.note && <div className="sub">{st.note}</div>}</div><span className="sub num">{st.took}</span></li>)}
        </ol> : <p className="sub">Steps {NA}: the factory API does not provide them.</p>}</div>
        <div style={{ display: 'grid', gap: 8 }}>
          <h2>Next, in your terminal</h2><Cmd text={next} />
          <p className="note">The console is a read-only door. Accept, answer, kill and merge stay with you.</p>
        </div>
      </div>
    </aside>
  </>
}

/* ---------- shell ---------- */
function useHashView(): View {
  const read = (): View => {
    const v = location.hash.slice(1)
    return (VIEWS.some(([id]) => id === v) ? v : 'inbox') as View
  }
  const [view, setView] = useState<View>(read)
  useEffect(() => {
    const on = () => { setView(read()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return view
}

/** Reads each live action on its own timer; the badge age ticks every second. */
function useConsoleData(): LiveView {
  const [live, setLive] = useState<LiveState>(emptyLiveState)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => startLive(setLive), [])
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  return toLiveView(live, now)
}

/** The factory API port this console's proxy talks to, read once from the proxy. */
function useApiPort(): number | null {
  const [port, setPort] = useState<number | null>(null)
  useEffect(() => {
    const ctl = new AbortController()
    fetchApiPort(fetch, ctl.signal).then(p => { if (!ctl.signal.aborted) setPort(p) })
    return () => ctl.abort()
  }, [])
  return port
}

/**
 * Weekly digests for the Metrics range, read only while the view is shown and the factory is live
 * (aborted when either stops; offline and sample mode read nothing).
 * Changing the range reads only the weeks not yet cached; the current week is re-read every 60 s.
 */
function useRangeDigests(active: boolean): [RangeView, (days: RangeDays) => void] {
  const [days, setDays] = useState<RangeDays>(7)
  const [now, setNow] = useState(() => Date.now())
  const [cache] = useState(() => createDigestCache())
  const ctlRef = useRef<AbortController | null>(null)
  useEffect(() => {
    if (!active) return
    const ctl = new AbortController()
    ctlRef.current = ctl
    return () => { ctl.abort(); ctlRef.current = null }
  }, [active])
  useEffect(() => {
    const ctl = ctlRef.current
    if (!active || !ctl) return
    const run = () => {
      const t = Date.now()
      setNow(t)
      void cache.load(rangeWeeks(days, t), ctl.signal, () => setNow(Date.now()))
    }
    run()
    const id = setInterval(run, DIGEST_REFRESH_MS)
    return () => clearInterval(id)
  }, [active, days, cache])
  const weeks = rangeWeeks(days, now)
  return [{ days, weeks, results: Object.fromEntries(weeks.map(w => [w, cache.get(w)])) }, setDays]
}

const LOADING = { state: 'loading' } as const

/**
 * Reads of the Machines and Context screens, only while that screen is shown and the factory is live:
 * POST /v1/slots and /v1/vm/toolchains (Machines), POST /v1/learn/suggestions (Context) every REFRESH_MS,
 * and GET explain.json once per checked item (Context). Nothing else; all of them are read-only.
 */
function useScreenReads(view: View, link: Link, items: Item[]): { machines: MachinesReads; context: ContextReads } {
  const [slots, setSlots] = useState<Read<SlotsResponse>>(LOADING)
  const [toolchains, setToolchains] = useState<Read<VmToolchainsResponse>>(LOADING)
  const [suggestions, setSuggestions] = useState<Read<LearnSuggestionsResponse>>(LOADING)
  const [explains, setExplains] = useState<Record<string, ExplainState>>({})
  const on = link === 'live' ? view : null
  useEffect(() => {
    if (on !== 'machines' && on !== 'context') return
    const ctl = new AbortController()
    const run = () => {
      if (on === 'machines') {
        void readScreen<SlotsResponse>('slots', fetch, ctl.signal).then(r => { if (!ctl.signal.aborted) setSlots(r) })
        void readScreen<VmToolchainsResponse>('vm/toolchains', fetch, ctl.signal).then(r => { if (!ctl.signal.aborted) setToolchains(r) })
      } else {
        void readScreen<LearnSuggestionsResponse>('learn/suggestions', fetch, ctl.signal).then(r => { if (!ctl.signal.aborted) setSuggestions(r) })
      }
    }
    run()
    const id = setInterval(run, REFRESH_MS)
    return () => { clearInterval(id); ctl.abort() }
  }, [on])
  const keys = on === 'context' ? explainCandidates(items).map(i => i.key).join(' ') : ''
  // Keys read (or being read); a key whose read failed or was aborted is read again on the next visit.
  const asked = useRef(new Set<string>())
  useEffect(() => {
    if (!keys) return
    const ctl = new AbortController()
    for (const key of keys.split(' ')) {
      if (asked.current.has(key)) continue
      asked.current.add(key)
      void fetchExplain(key, fetch, ctl.signal).then(r => {
        if (ctl.signal.aborted || r.state === 'unavailable') asked.current.delete(key)
        if (!ctl.signal.aborted) setExplains(x => ({ ...x, [key]: r }))
      })
    }
    return () => ctl.abort()
  }, [keys])
  return { machines: { slots, toolchains }, context: { suggestions, explains } }
}

export default function App() {
  const view = useHashView()
  const live = useConsoleData()
  const apiPort = useApiPort()
  const [range, setRange] = useRangeDigests(rangeReadsOn(view, live.link))
  const screens = useScreenReads(view, live.link, live.d.items)
  return <Console view={view} {...live} apiPort={apiPort} range={range} onRange={setRange} screens={screens} />
}

const NO_SCREEN_READS = { machines: { slots: LOADING, toolchains: LOADING }, context: { suggestions: LOADING, explains: {} } }

/** The whole console for one view and one live reading; pure so tests can render it. */
export function Console({ view: asked, d, link, ageMs, apiPort = null, now, range, onRange, screens = NO_SCREEN_READS }: {
  view: View; apiPort?: number | null; now?: number
  /** Reads of the Machines and Context screens. */
  screens?: { machines: MachinesReads; context: ContextReads }
  /** Weekly digests for the Metrics view; sample weeks are shown when the factory is not live. */
  range?: RangeView; onRange?: (days: RangeDays) => void
} & LiveView) {
  const view: ViewId = asked === 'overview' ? 'inbox' : asked
  const [openKey, setOpenKey] = useState<string | null>(null)
  // Items open only from the Work view; leaving it hides the drawer.
  const item = view === 'work' ? d.items.find(i => i.key === openKey) : undefined
  const close = () => setOpenKey(null)

  const toggleTheme = () => {
    const r = document.documentElement
    const dark = r.dataset.theme ? r.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
    r.dataset.theme = dark ? 'light' : 'dark'
  }

  return <>
    <div className="shell">
      <aside className="rail" aria-label="Views">
        <div className="brand">
          <div className="mark" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M2 13V6l4 3V6l4 3V3h4v10z" fill="var(--panel)" /></svg></div>
          <div><b>Factory Console</b><small>{`127.0.0.1:${apiPort ?? '—'}`}</small></div>
        </div>
        <nav className="nav">
          {VIEWS.map(([id, label]) => (
            <a key={id} href={`#${id}`} aria-current={id === view ? 'page' : undefined} onClick={close}>
              <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[id]}</svg><span className="lbl">{label}</span>
              {id === 'needs' && !d.unavailable?.['needs-you'] && <span className="count">{d.needs.length}</span>}
            </a>
          ))}
        </nav>
        <div className="rail-foot">
          <span>core pack <span className="mono">{d.pack}</span></span>
          <span>harness <span className="mono">{d.harness}</span></span>
          <span>read-only door · accept stays in your terminal</span>
        </div>
      </aside>
      <div className="main">
        <header className="strip">
          <div className="crumbs"><span className="proj">{d.owner}</span><span className="sep">/</span><span>{d.app}</span></div>
          <span className="mode" title="Seat route, your own repos only. Off locally: no microVM (every run shares one Lima VM, poc-vm), open egress (no run proxy), the claude login sits in the same VM as agent commands.">LOCAL MODE</span>
          <span className="factory" title="The factory this console is connected to: its control repo (from /v1/config) and API port. Run one console per factory.">
            factory <span className="mono">{d.controlRepo}</span> · API <span className="mono">:{apiPort ?? '—'}</span>
          </span>
          <span className="spacer" />
          {link === 'live'
            ? <span className="live" title={`Age of the oldest data on screen. Status, needs-you and config are read every ${REFRESH_MS / 1000} s, digest every ${DIGEST_REFRESH_MS / 1000} s.`}>{ageMs === null ? 'Live' : `Live · ${ageText(ageMs)}`}</span>
            : <span className="sample">Sample data</span>}
          <button className="theme-btn" type="button" onClick={toggleTheme}>Theme</button>
        </header>
        {link === 'offline' && <div className="offline" role="status">Factory offline - sample data</div>}
        <main className="page">
          {view === 'inbox' && <Inbox d={d} now={now} />}
          {view === 'work' && <Work d={d} open={setOpenKey} />}
          {view === 'runs' && <Runs d={d} />}
          {view === 'needs' && <Needs d={d} />}
          {view === 'machines' && <Machines health={d.raw?.health} reads={screens.machines} live={link === 'live'} />}
          {view === 'context' && <Context config={d.raw?.config ?? null} items={d.items} reads={screens.context} live={link === 'live'} />}
          {view === 'config' && <Config d={d} />}
          {view === 'health' && <Health d={d} />}
          {view === 'metrics' && <Metrics d={d} sample={link !== 'live'} onRange={onRange}
            range={link === 'live' ? (range ?? { days: 7, weeks: [], results: {} }) : sampleRange(range ?? { days: 7, weeks: rangeWeeks(7, SAMPLE_NOW) })} />}
        </main>
      </div>
    </div>
    {item && <Drawer item={item} app={d.app} close={close} />}
  </>
}
