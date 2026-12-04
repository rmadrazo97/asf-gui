import { useEffect, useState, type ReactNode } from 'react'
import {
  AGENTS, APP, EVENTS, FILES, HEALTH, HEART, ITEMS, MODULES, NEEDS, OWNER, RUNS,
  type Item, type Need, type StepMark, type Tone, type WaitKind,
} from './data.ts'

type View = 'overview' | 'work' | 'runs' | 'needs' | 'config' | 'health'
const VIEWS: [View, string][] = [
  ['overview', 'Overview'], ['work', 'Work'], ['runs', 'Runs & agents'],
  ['needs', 'Needs you'], ['config', 'Configuration'], ['health', 'Health'],
]
const ICONS: Record<View, ReactNode> = {
  overview: <path d="M3 3h7v7H3zM14 3h7v4h-7zM14 11h7v10h-7zM3 14h7v7H3z" />,
  work: <path d="M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z" />,
  runs: <path d="M5 4l14 8-14 8z" />,
  needs: <path d="M12 3a6 6 0 0 0-6 6v4l-2 3h16l-2-3V9a6 6 0 0 0-6-6zM10 19a2 2 0 0 0 4 0" />,
  config: <><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></>,
  health: <path d="M3 12h4l2-6 4 12 2-6h6" />,
}

/* ---------- small parts ---------- */
const PILL: Record<string, string> = {
  created: 'p-mute', triaged: 'p-info', queued: 'p-mute', running: 'p-acc running', in_review: 'p-warn',
  merged: 'p-ok', failed: 'p-bad', cancelled: 'p-mute', waiting: 'p-warn', done: 'p-ok', idle: 'p-mute', scheduled: 'p-info',
}
const TONE: Record<Tone, string> = { ok: 'p-ok', warn: 'p-warn', acc: 'p-acc running', mute: 'p-mute' }

function Pill({ state, label, cls }: { state?: string; label?: string; cls?: string }) {
  return <span className={`pill ${cls ?? PILL[state ?? ''] ?? 'p-mute'}`}>{label ?? state?.replace('_', ' ')}</span>
}

function Spark({ values }: { values: number[] | null }) {
  if (!values) return <svg viewBox="0 0 100 26" aria-hidden="true"><line x1="0" y1="20" x2="100" y2="20" stroke="var(--line)" strokeDasharray="3 3" /></svg>
  const max = Math.max(...values), min = Math.min(...values), span = max - min || 1
  const pts = values.map((v, i) => [i * (100 / (values.length - 1)), 22 - ((v - min) / span) * 18])
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')
  const last = pts[pts.length - 1]
  return (
    <svg viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true">
      <path d={`${d} L100 26 L0 26 Z`} fill="var(--accent-soft)" />
      <path d={d} fill="none" stroke="var(--accent)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      <circle cx={last[0]} cy={last[1]} r="2.2" fill="var(--accent)" />
    </svg>
  )
}

function Copy({ text }: { text: string }) {
  const [label, setLabel] = useState('Copy')
  const copy = () => {
    navigator.clipboard?.writeText(text).then(
      () => { setLabel('Copied'); setTimeout(() => setLabel('Copy'), 1400) },
      () => setLabel('Select the text'),
    )
  }
  return <button className="btn" type="button" onClick={copy}>{label}</button>
}

function Cmd({ text, max }: { text: string; max?: number }) {
  return <div className="cmd" style={max ? { maxWidth: max } : undefined}><code>{text}</code><Copy text={text} /></div>
}

const WAIT: Record<WaitKind, string> = {
  ci: 'waiting for CI', review: 'waiting for your review', answer: 'waiting for your answer',
  accept: 'waiting for your accept', level: 'needs a higher level',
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

function NeedRow({ n }: { n: Need }) {
  return (
    <div className="row">
      <span className="sev" style={{ background: `var(--${n.sev})` }} />
      <div className="grow"><div className="t">{n.text}</div><div className="sub"><span className="tag">{n.key}</span> {n.kind}</div></div>
      <Copy text={n.cmd} />
    </div>
  )
}

/* ---------- views ---------- */
function Overview() {
  const order = ['triaged', 'queued', 'running', 'in_review', 'merged', 'failed'] as const
  return <>
    <Head title="Overview" lede={`What the factory is doing on ${APP} right now, and what is waiting for you.`} />
    <section className="kpis" aria-label="Heartbeat, last 7 days">
      {HEART.map(h => <div className="kpi" key={h.label}><span className="l">{h.label}</span><span className="v">{h.value}</span><span className="n">{h.note}</span><Spark values={h.trend} /></div>)}
    </section>
    <Card title="Pipeline" hint="open items by state">
      <div className="card-b"><div className="flow">
        {order.map(st => {
          const n = ITEMS.filter(i => i.state === st).length
          return <div key={st} className={`stage ${st === 'running' ? 'hot' : ''} ${st === 'failed' && n ? 'bad' : ''}`}><span className="l">{st.replace('_', ' ')}</span><span className="v">{n}</span></div>
        })}
      </div></div>
    </Card>
    <div className="grid2">
      <Card title="Needs you" hint={<a href="#needs">all {NEEDS.length}</a>}><div className="list">{NEEDS.slice(0, 3).map(n => <NeedRow key={n.key} n={n} />)}</div></Card>
      <Card title="Activity" hint="today, from events">
        <div className="feed">{EVENTS.map(([t, ev, text]) => <div className="ev" key={t + ev}><span className="time">{t}</span><span><code>{ev}</code> {text}</span></div>)}</div>
      </Card>
    </div>
  </>
}

function Work({ open }: { open: (k: string) => void }) {
  const cols: [string, string][] = [['triaged', 'Triaged'], ['queued', 'Queued'], ['running', 'Running'], ['in_review', 'In review'], ['done', 'Done & failed']]
  const inCol = (c: string) => ITEMS.filter(i => c === 'done' ? ['merged', 'failed', 'cancelled'].includes(i.state) : i.state === c)
  return <>
    <Head title="Work" lede="Every item in your tracker repo, by state. Select one to see its steps."
      aside={<Cmd text={`factory request --app ${APP} ""`} max={420} />} />
    <div className="board">
      {cols.map(([c, label]) => (
        <div className="col" key={c}>
          <div className="col-h"><span>{label}</span><span className="num">{inCol(c).length}</span></div>
          {inCol(c).map(i => (
            <button className="tile" type="button" key={i.key} onClick={() => open(i.key)}>
              <span className="k"><span className="tag">{i.key}</span><Pill state={i.state} /></span>
              <span className="t">{i.title}</span>
              <span className="m"><span className="tag">{i.route}</span>{i.pr && <span className="tag">PR #{i.pr}</span>}{i.wait && <span className="tag">{WAIT[i.wait]}</span>}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
    <Card title="All items" hint={`${ITEMS.length} items`}>
      <div className="tbl-wrap"><table>
        <thead><tr><th>Key</th><th>Title</th><th>State</th><th>Route</th><th>Tier</th><th>PR</th><th>Updated</th></tr></thead>
        <tbody>{ITEMS.map(i => (
          <tr className="click" key={i.key} tabIndex={0} onClick={() => open(i.key)} onKeyDown={e => e.key === 'Enter' && open(i.key)}>
            <td><span className="tag">{i.key}</span></td>
            <td><div className="t">{i.title}</div>{i.wait && <div className="sub">{WAIT[i.wait]}</div>}{i.reason && <div className="sub">reason {i.reason}</div>}</td>
            <td><Pill state={i.state} /></td><td className="mono">{i.route}</td><td className="mono">{i.tier ?? '—'}</td>
            <td className="num">{i.pr ? `#${i.pr}` : '—'}</td><td className="sub">{i.updated}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </Card>
  </>
}

function Runs() {
  return <>
    <Head title="Runs & agents" lede="Each agent step runs inside the shared Lima VM on your Claude seat. Cost is what the harness reports at list price, not a bill." />
    <Card title="Agents" hint="from the locked core pack v0.8.0">
      <div className="list">{AGENTS.map(a => (
        <div className="row" key={a.name}><div className="grow"><div className="t mono">{a.name}</div><div className="sub">{a.does}</div></div><span className="sub">{a.note}</span><Pill state={a.state} /></div>
      ))}</div>
    </Card>
    <Card title="Recent runs" hint="daily runs 4/10">
      <div className="tbl-wrap"><table>
        <thead><tr><th>Run</th><th>Item</th><th>Agent</th><th>Step</th><th>State</th><th>Duration</th><th>Cost</th><th>Isolation</th><th>Egress</th></tr></thead>
        <tbody>{RUNS.map(r => (
          <tr key={r.id}><td className="mono">{r.id}</td><td><span className="tag">{r.key}</span></td><td className="mono">{r.agent}</td><td>{r.step}</td>
            <td><Pill state={r.state} /></td><td className="num">{r.took}</td><td className="num">{r.cost}</td><td className="mono">{r.isolation}</td><td><Pill cls="p-warn" label={r.egress} /></td></tr>
        ))}</tbody>
      </table></div>
    </Card>
  </>
}

function Needs() {
  return <>
    <Head title="Needs you" lede="Decisions only you can make. The console never accepts, answers or merges for you: copy the command and run it in your own terminal." />
    <Card><div className="list">{NEEDS.map(n => <NeedRow key={n.key} n={n} />)}</div></Card>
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

function Config() {
  const [file, setFile] = useState('.factory/factory.yaml')
  const groups: [string, string[]][] = [
    [`Control repo · ${APP}`, Object.keys(FILES).filter(f => f.startsWith('.factory'))],
    ['This machine', Object.keys(FILES).filter(f => f.startsWith('~'))],
  ]
  return <>
    <Head title="Configuration" lede="What the service applied from main, plus the local deploy block. Change it by pull request; the console only shows it."
      aside={<Cmd text="factory explain --diff origin/main" max={360} />} />
    <section className="card cfg">
      <div className="tree">{groups.map(([g, fs]) => <div key={g} style={{ display: 'contents' }}>
        <div className="dir">{g}</div>
        {fs.map(f => <button key={f} type="button" aria-pressed={f === file} onClick={() => setFile(f)}>{f.replace('.factory/', '').replace('~/.config/asf/', '')}</button>)}
      </div>)}</div>
      <div style={{ minWidth: 0 }}>
        <div className="file-h"><span className="mono">{file}</span><Pill cls="p-ok" label="applied 4c1e9a07b2d3" /></div>
        <FileText text={FILES[file]} />
      </div>
    </section>
    <Card title="Optional modules" hint="guide 07 · absent is off">
      <div className="tbl-wrap"><table>
        <thead><tr><th>Module</th><th>What</th><th>State</th><th>Switch</th></tr></thead>
        <tbody>{MODULES.map(m => <tr key={m.id}><td className="mono">{m.id}</td><td>{m.what}</td><td>{m.on ? <Pill cls="p-ok" label="on" /> : <Pill cls="p-mute" label="off" />}</td><td className="mono">{m.switch}</td></tr>)}</tbody>
      </table></div>
    </Card>
  </>
}

function Health() {
  return <>
    <Head title="Health" lede={<>The same lines as <span className="mono">factory status</span>.</>} aside={<Cmd text="factory status" max={260} />} />
    <section className="card health">{HEALTH.map(h => (
      <div className="hl" key={h.name}><span className="name">{h.name}</span><Pill cls={TONE[h.tone]} label={h.value} /><span className="detail">{h.detail}</span></div>
    ))}</section>
    <p className="note">Local mode sets aside three protections a cloud install has: no microVM per run, open egress, and your login in the same VM as the agent's commands. The console shows this on every screen.</p>
  </>
}

/* ---------- item drawer ---------- */
const DOT: Record<StepMark, string> = { ok: 'ok', run: 'run', bad: 'bad', todo: '' }

function Drawer({ item, close }: { item: Item; close: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])
  const next = item.wait === 'accept' ? `factory accept ${item.key}` : item.wait === 'answer' ? `factory answer ${item.key}` : `factory status ${item.key}`
  return <>
    <div className="drawer-bg" onClick={close} />
    <aside className="drawer" role="dialog" aria-modal="true" aria-label={item.key}>
      <div className="drawer-h">
        <div className="top"><span className="tag">{item.key} · {APP}</span><button className="close" type="button" onClick={close} aria-label="Close" autoFocus>✕</button></div>
        <h2>{item.title}</h2>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}><Pill state={item.state} />{item.wait && <Pill cls="p-warn" label={WAIT[item.wait]} />}</div>
      </div>
      <div className="drawer-b">
        <dl className="kv">
          <dt>Route</dt><dd className="mono">{item.route}</dd>
          <dt>Agent</dt><dd className="mono">{item.agent}</dd>
          <dt>Review tier</dt><dd className="mono">{item.tier ?? '—'}{item.tierReason && ` · ${item.tierReason}`}</dd>
          <dt>Pull request</dt><dd>{item.pr ? `#${item.pr} on factory/${item.key.toLowerCase()}` : '—'}</dd>
          <dt>Run</dt><dd><Pill state={item.run} />{item.reason && <> reason <span className="mono">{item.reason}</span></>}</dd>
          <dt>Updated</dt><dd>{item.updated}</dd>
        </dl>
        <div><h2 style={{ marginBottom: 12 }}>Steps</h2><ol className="steps">
          {item.steps.map(st => <li key={st.name}><span className={`dot ${DOT[st.mark]}`} /><div><div>{st.name}</div>{st.note && <div className="sub">{st.note}</div>}</div><span className="sub num">{st.took}</span></li>)}
        </ol></div>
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
    return (VIEWS.some(([id]) => id === v) ? v : 'overview') as View
  }
  const [view, setView] = useState<View>(read)
  useEffect(() => {
    const on = () => { setView(read()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return view
}

export default function App() {
  const view = useHashView()
  const [openKey, setOpenKey] = useState<string | null>(null)
  // Items open only from the Work view; leaving it hides the drawer.
  const item = view === 'work' ? ITEMS.find(i => i.key === openKey) : undefined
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
          <div><b>Factory Console</b><small>127.0.0.1:7461</small></div>
        </div>
        <nav className="nav">
          {VIEWS.map(([id, label]) => (
            <a key={id} href={`#${id}`} aria-current={id === view ? 'page' : undefined} onClick={close}>
              <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[id]}</svg><span className="lbl">{label}</span>
              {id === 'needs' && <span className="count">{NEEDS.length}</span>}
            </a>
          ))}
        </nav>
        <div className="rail-foot">
          <span>core pack <span className="mono">v0.8.0</span></span>
          <span>harness <span className="mono">claude 2.1.336</span></span>
          <span>read-only door · accept stays in your terminal</span>
        </div>
      </aside>
      <div className="main">
        <header className="strip">
          <div className="crumbs"><span className="proj">{OWNER}</span><span className="sep">/</span><span>{APP}</span></div>
          <span className="mode" title="Seat route, your own repos only. Off locally: no microVM (every run shares one Lima VM, poc-vm), open egress (no run proxy), the claude login sits in the same VM as agent commands.">LOCAL MODE</span>
          <span className="spacer" />
          <span className="sample">Sample data</span>
          <button className="theme-btn" type="button" onClick={toggleTheme}>Theme</button>
        </header>
        <main className="page">
          {view === 'overview' && <Overview />}
          {view === 'work' && <Work open={setOpenKey} />}
          {view === 'runs' && <Runs />}
          {view === 'needs' && <Needs />}
          {view === 'config' && <Config />}
          {view === 'health' && <Health />}
        </main>
      </div>
    </div>
    {item && <Drawer item={item} close={close} />}
  </>
}
