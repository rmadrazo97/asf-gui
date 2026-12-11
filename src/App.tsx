import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Cmd } from './components/CopyCommand.tsx'
import { Home } from './components/Inbox.tsx'
import type { ConsoleData, Tone, Unavailable as Why } from './data.ts'
import { ageText, createDigestCache, fetchApiPort, DIGEST_REFRESH_MS, emptyLiveState, REFRESH_MS, startLive, toLiveView, type LiveState, type LiveView } from './live.ts'
import { Metrics } from './MetricsView.tsx'
import { rangeReadsOn, rangeWeeks, SAMPLE_NOW, sampleRange, type RangeDays, type RangeView } from './metrics.ts'
import { viewOf, VIEWS, type View, type ViewId } from './views.ts'

export type { View, ViewId } from './views.ts'

const ICONS: Record<ViewId, ReactNode> = {
  home: <path d="M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5" />,
  runs: <path d="M5 4l14 8-14 8z" />,
  config: <><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></>,
  health: <path d="M3 12h4l2-6 4 12 2-6h6" />,
  metrics: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
}

/* ---------- small parts ---------- */
const PILL: Record<string, string> = {
  created: 'p-mute', triaged: 'p-info', queued: 'p-mute', running: 'p-acc running', in_review: 'p-warn',
  merged: 'p-ok', failed: 'p-bad', cancelled: 'p-mute', waiting: 'p-warn', done: 'p-ok', idle: 'p-mute', scheduled: 'p-info',
}
const TONE: Record<Tone, string> = { ok: 'p-ok', warn: 'p-warn', bad: 'p-bad', acc: 'p-acc running', mute: 'p-mute' }

function Pill({ state, label, cls }: { state?: string | null; label?: string; cls?: string }) {
  return <span className={`pill ${cls ?? PILL[state ?? ''] ?? 'p-mute'}`}>{label ?? state?.replace('_', ' ') ?? '—'}</span>
}

/** Shown wherever the live API gives no data, instead of sample data. */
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

function Card({ title, hint, children, className }: { title?: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className ?? ''}`}>
      {title && <div className="card-h"><h2>{title}</h2>{hint && <span className="hint">{hint}</span>}</div>}
      {children}
    </section>
  )
}

/* ---------- views ---------- */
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
    {d.files ? <section className="card cfg">
      <div className="tree">{groups.map(([g, fs]) => <div key={g} style={{ display: 'contents' }}>
        <div className="dir">{g}</div>
        {fs.map(f => <button key={f} type="button" aria-pressed={f === file} onClick={() => setFile(f)}>{f.replace('.factory/', '').replace('~/.config/asf/', '')}</button>)}
      </div>)}</div>
      <div style={{ minWidth: 0 }}>
        <div className="file-h"><span className="mono">{file ?? '—'}</span><Pill cls="p-ok" label={`applied ${d.applied}`} /></div>
        <FileText text={file ? files[file] : ''} />
      </div>
    </section> : <Card title="Configuration files" hint={`applied ${d.applied}`}><Unavailable what="Config file text" /></Card>}
    <Card title="Optional modules" hint="guide 07 · absent is off">
      {d.modules ? <div className="tbl-wrap"><table>
        <thead><tr><th>Module</th><th>What</th><th>State</th><th>Switch</th></tr></thead>
        <tbody>{d.modules.map(m => <tr key={m.id}><td className="mono">{m.id}</td><td>{m.what}</td><td>{m.on ? <Pill cls="p-ok" label="on" /> : <Pill cls="p-mute" label="off" />}</td><td className="mono">{m.switch}</td></tr>)}</tbody>
      </table></div> : <Unavailable what="Modules" />}
    </Card>
  </>
}

export function Health({ d }: { d: ConsoleData }) {
  return <>
    <Head title="Health" lede={<>The same lines as <span className="mono">factory status</span>.</>} aside={<Cmd text="factory status" max={260} />} />
    <section className="card health">{d.health.map(h => (
      <div className="hl" key={h.name}><span className="name">{h.name}</span><Pill cls={TONE[h.tone]} label={h.value} /><span className="detail">{h.detail}</span></div>
    ))}</section>
    <p className="note">Local mode sets aside three protections a cloud install has: no microVM per run, open egress, and your login in the same VM as the agent's commands. The console shows this on every screen.</p>
  </>
}

/* ---------- shell ---------- */
function useHashView(): View {
  const read = (): View => viewOf(location.hash)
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

export default function App() {
  const view = useHashView()
  const live = useConsoleData()
  const apiPort = useApiPort()
  const [range, setRange] = useRangeDigests(rangeReadsOn(view, live.link))
  return <Console view={view} {...live} apiPort={apiPort} range={range} onRange={setRange} />
}

/** The whole console for one view and one live reading; pure so tests can render it. */
export function Console({ view: asked, d, link, ageMs, apiPort = null, now, range, onRange }: {
  view: View; apiPort?: number | null; now?: number
  /** Weekly digests for the Metrics view; sample weeks are shown when the factory is not live. */
  range?: RangeView; onRange?: (days: RangeDays) => void
} & LiveView) {
  const view: ViewId = viewOf(asked)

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
            <a key={id} href={`#${id}`} aria-current={id === view ? 'page' : undefined}>
              <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[id]}</svg><span className="lbl">{label}</span>
              {id === 'home' && !d.unavailable?.['needs-you'] && <span className="count" data-needs-count title="needs-you rows">{d.needs.length}</span>}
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
          {view === 'home' && <Home d={d} now={now} />}
          {view === 'runs' && <Runs d={d} />}
          {view === 'config' && <Config d={d} />}
          {view === 'health' && <Health d={d} />}
          {view === 'metrics' && <Metrics d={d} sample={link !== 'live'} onRange={onRange}
            range={link === 'live' ? (range ?? { days: 7, weeks: [], results: {} }) : sampleRange(range ?? { days: 7, weeks: rangeWeeks(7, SAMPLE_NOW) })} />}
        </main>
      </div>
    </div>
  </>
}
