import { useCallback, useContext, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { Context, type ContextReads } from './components/Context.tsx'
import { Agents, Runs } from './AgentsRunsViews.tsx'
import { AppsHome } from './components/AppsHome.tsx'
import { Cmd } from './components/CopyCommand.tsx'
import { Home } from './components/Inbox.tsx'
import { Machines, type MachinesReads } from './components/Machines.tsx'
import { Card, Status, StatusRow } from './components/Panel.tsx'
import { ThemeMenu } from './components/ThemeMenu.tsx'
import type { ConsoleData, Unavailable as Why } from './data.ts'
import { ageText, createDigestCache, fetchConsoleInfo, DIGEST_REFRESH_MS, emptyLiveState, OFFLINE_FAILS, OFFLINE_MS, REFRESH_MS, startLive, toLiveView, type ConsoleInfo, type Link, type LiveState, type LiveView } from './live.ts'
import { Metrics } from './MetricsView.tsx'
import { toRequests } from './inbox.ts'
import { useRail } from './rail.ts'
import { appsRoute, itemHash, parseHash, RAIL, railEntry, resolveView, SETTINGS, type View, type ViewAlias } from './nav.ts'
export type { View } from './nav.ts'
import { offlineRange, rangeReadsOn, rangeWeeks, type RangeDays, type RangeView } from './metrics.ts'

const ICONS: Record<View, ReactNode> = {
  apps: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
  home: <path d="M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5" />,
  dashboard: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  agents: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></>,
  runs: <path d="M5 4l14 8-14 8z" />,
  machines: <><path d="M3 4h18v12H3zM8 20h8M12 16v4" /></>,
  context: <path d="M5 3h10l4 4v14H5zM15 3v4h4M8 12h8M8 16h6" />,
  config: <><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></>,
  health: <path d="M3 12h4l2-6 4 12 2-6h6" />,
  settings: <><circle cx="12" cy="12" r="3" /><circle cx="12" cy="12" r="7" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" /></>,
}

/** Icons of the rail's own controls; stroke and fill come from CSS (.rail svg), like the nav icons. */
const GLYPHS = {
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  collapse: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16M16 9l-3 3 3 3" /></>,
  expand: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16M13 9l3 3-3 3" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></>,
  tag: <><path d="M3 3h8l10 10-8 8L3 11z" /><circle cx="7.5" cy="7.5" r="1.5" /></>,
}
function Glyph({ name }: { name: keyof typeof GLYPHS }) {
  return <svg className="glyph" viewBox="0 0 24 24" aria-hidden="true">{GLYPHS[name]}</svg>
}

/* ---------- small parts ---------- */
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


/** The views that show factory data; before any good read they show NotLoaded under their own title. */
const DATA_TITLES: Partial<Record<View, string>> = {
  home: 'Requests', dashboard: 'Results', agents: 'Agents', runs: 'Runs', config: 'Configuration', health: 'Health',
}

/** Shown in place of a data view while no read has ever answered: never sample data. */
function NotLoaded({ title, link }: { title: string; link: Link }) {
  return <>
    <Head title={title} lede="Live data from the factory." />
    <Card><div className="card-b sub" data-not-loaded={link}>
      {link === 'offline' ? "Nothing to show: the factory can't be reached." : 'Connecting to the factory…'}
    </div></Card>
  </>
}

/* ---------- views ---------- */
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
  // The applied commit comes from /v1/config: when that can't be read, say so, never "applied —".
  const appliedText = d.unavailable?.config === 'failed' ? "Applied commit can't be read: /v1/config did not answer"
    : d.unavailable?.config === 'loading' ? 'Reading the applied commit…'
      : d.applied === '—' ? 'Applied commit not reported by /v1/config' : `applied ${d.applied}`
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
        <div className="file-h"><span className="mono">{file ?? '—'}</span><Status tone={d.unavailable?.config || d.applied === '—' ? 'mute' : 'ok'} label={appliedText} /></div>
        <FileText text={file ? files[file] : ''} />
      </div>
    </Card> : <Card title="Configuration files" hint={appliedText}><Unavailable what="Config file text" /></Card>}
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

/** The way to every screen that has no rail entry of its own. */
function Settings() {
  return <>
    <Head title="Settings" lede="How the factory is set up and how it runs. The console only shows it." />
    <Card>{SETTINGS.map(([id, label, what]) => (
      <a key={id} href={`#${id}`} data-setting={id}
        className="flex items-center gap-3 px-4 py-3 border-0 border-solid border-b border-border last:border-b-0 text-inherit no-underline transition-colors hover:bg-muted">
        <svg viewBox="0 0 24 24" className="size-4 shrink-0 fill-none stroke-current text-muted-foreground" strokeWidth={1.7} aria-hidden="true">{ICONS[id]}</svg>
        <span className="min-w-0">
          <span className="block font-medium text-foreground">{label}</span>
          <span className="block text-[13px] text-muted-foreground">{what}</span>
        </span>
      </a>
    ))}</Card>
  </>
}

/* ---------- shell ---------- */
/**
 * The screen and the open item from the hash. `link` writes the open item back with `history.replaceState`,
 * so the URL is always a working deep link without a history entry or the hashchange scroll.
 */
function useHashRoute(): { view: View; item: string | null; link: (item: string | null) => void } {
  const read = () => parseHash(location.hash.slice(1))
  const [route, setRoute] = useState(read)
  useEffect(() => {
    const on = () => { setRoute(read()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const link = useCallback((item: string | null) => {
    const { view } = read()
    history.replaceState(history.state, '', itemHash(view, item))
    setRoute({ view, item })
  }, [])
  return { ...route, link }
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

/** The factory API port this console's proxy talks to, and the signed-in remote email, read once from the proxy. */
function useConsoleInfo(): ConsoleInfo {
  const [info, setInfo] = useState<ConsoleInfo>({ apiPort: null, email: null })
  useEffect(() => {
    const ctl = new AbortController()
    fetchConsoleInfo(fetch, ctl.signal).then(i => { if (!ctl.signal.aborted) setInfo(i) })
    return () => ctl.abort()
  }, [])
  return info
}

/**
 * Weekly digests for the Metrics range, read only while the view is shown and the factory is live or
 * only out of date (aborted when either stops; offline reads nothing and keeps the weeks already read).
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

import { LOADING, useScreenReads } from './useScreenReads.ts'
import { DecideContext, useDecideApi } from './decide.ts'

export default function App() {
  const { view, item, link } = useHashRoute()
  const live = useConsoleData()
  const { apiPort, email } = useConsoleInfo()
  const [range, setRange] = useRangeDigests(rangeReadsOn(view, live.link))
  const screens = useScreenReads(view, live.link, live.d.items)
  const decide = useDecideApi(globalFetch)
  // `#apps/add` and `#apps/<name>`: read from the hash on each render, as `link` rewrites it without a hashchange.
  const apps = appsRoute(location.hash.slice(1))
  const onAdd = useCallback((open: boolean) => {
    if (open) location.hash = '#apps/add'
    else if (appsRoute(location.hash.slice(1)).add) link(null)
  }, [link])
  return <DecideContext value={decide}><Console view={view} item={item} onItem={link} {...live} apiPort={apiPort} remoteEmail={email} range={range} onRange={setRange} screens={screens}
    apps={apps} onAdd={onAdd} /></DecideContext>
}

/** The page's fetch, stable across renders (tests stub the global one). */
const globalFetch = (input: string, init?: RequestInit) => fetch(input, init)

/** The address and port the page is served on ("127.0.0.1:5174"); empty outside a browser. */
const consoleHost = (): string => (typeof location !== 'undefined' ? location.host : '')

const NO_SCREEN_READS = { machines: { slots: LOADING, toolchains: LOADING }, context: { suggestions: LOADING, explains: {} } }

/** The whole console for one view and one live reading; pure so tests can render it. */
export function Console({ view: asked, item = null, onItem, d, link, ageMs, loaded = true, apiPort = null, host = consoleHost(), remoteEmail = null, now, range, onRange, screens = NO_SCREEN_READS, apps, onAdd }: {
  view: View | ViewAlias; apiPort?: number | null
  /** What the All apps hash opens: the add-an-app dialog (`#apps/add`) or one app (`#apps/<name>`). */
  apps?: { add: boolean; app: string | null }
  /** Opens or closes the add-an-app dialog by its hash. */
  onAdd?: (open: boolean) => void
  /** The address and port this console is served on; the page's own by default. */
  host?: string
  /** The item a deep link (`#runs/GH-12`) opens; `onItem` reports the open row so the hash can follow it. */
  item?: string | null; onItem?: (item: string | null) => void
  /** Verified email of a remote (Cloudflare Access) visitor; null on loopback, where none is shown. */
  remoteEmail?: string | null
  /** Fixed time for the Home inbox (tests); live otherwise. */
  now?: number
  /** Reads of the Machines and Context screens. */
  screens?: { machines: MachinesReads; context: ContextReads }
  /** Weekly digests for the Metrics view. */
  range?: RangeView; onRange?: (days: RangeDays) => void
} & Omit<LiveView, 'loaded'> & { loaded?: boolean }) {
  const view = resolveView(asked)

  const rail = useRail()
  const { narrow, drawerOpen, setDrawerOpen } = rail
  // Signed in on this computer, the console is no longer read-only.
  const signedIn = useContext(DecideContext)?.session?.decide === 'signed-in'
  const collapsed = rail.collapsed && !narrow
  const asideRef = useRef<HTMLElement>(null)
  const menuRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)
  // The drawer takes focus when it opens and gives it back to the menu button when it closes.
  useEffect(() => {
    if (drawerOpen) closeRef.current?.focus()
    else if (wasOpen.current) menuRef.current?.focus()
    wasOpen.current = drawerOpen
  }, [drawerOpen])
  useEffect(() => {
    if (!drawerOpen) return
    // An Escape already handled inside the drawer (the theme menu closing) does not close the drawer too.
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); setDrawerOpen(false) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawerOpen, setDrawerOpen])
  // The page behind the open drawer does not scroll; the previous overflow comes back on close or unmount.
  useEffect(() => {
    if (!drawerOpen) return
    const body = document.body
    const before = body.style.overflow
    body.style.overflow = 'hidden'
    return () => { body.style.overflow = before }
  }, [drawerOpen])
  /** Keeps Tab inside the open drawer, over its tabbable elements only (tabindex=-1 is skipped). */
  const trapFocus = (e: ReactKeyboardEvent) => {
    if (!drawerOpen || e.key !== 'Tab' || !asideRef.current) return
    const all = [...asideRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]')]
      .filter(el => el.tabIndex >= 0 && el.getAttribute('tabindex') !== '-1')
    if (!all.length) return
    const first = all[0], last = all[all.length - 1]
    const at = all.indexOf(document.activeElement as HTMLElement)
    if (e.shiftKey && at <= 0) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && (at === -1 || at === all.length - 1)) { e.preventDefault(); first.focus() }
  }

  // Tooltips of the collapsed rail: one at a time, on hover or keyboard focus, hidden by Escape.
  const [tip, setTip] = useState<string | null>(null)
  // The Theme tooltip stays hidden while its menu is open.
  const [themeOpen, setThemeOpen] = useState(false)
  const tipOf = (id: string, text: string) => collapsed ? {
    tipProps: {
      onMouseEnter: () => setTip(id), onMouseLeave: () => setTip(t => t === id ? null : t),
      onFocus: () => setTip(id), onBlur: () => setTip(t => t === id ? null : t),
      onKeyDown: (e: ReactKeyboardEvent) => { if (e.key === 'Escape') setTip(null) },
    },
    tipEl: tip === id ? <span className="rail-tip" role="tooltip" aria-hidden="true">{text}</span> : null,
  } : { tipProps: {}, tipEl: null }

  // What the strip says in place of the owner, app and control repo when /v1/config has not answered;
  // from the config read itself, also while status has never answered.
  const settingsWhy = d.unavailable?.config
  const settings = settingsWhy === 'failed' ? "Settings can't be read: /v1/config did not answer"
    : settingsWhy === 'loading' ? 'Reading settings…' : null

  const notLoaded = loaded ? undefined : DATA_TITLES[view]

  /** How many rows need the person; 0, with no badge, also while that is not known. */
  const needs = !d.unavailable?.['needs-you'] ? toRequests(d).needs.length : 0
  const toggleLabel = rail.collapsed ? 'Expand sidebar' : 'Collapse sidebar'
  const toggleTip = tipOf('toggle', toggleLabel)

  return <>
    <div className="shell" data-rail={collapsed ? 'collapsed' : 'expanded'}>
      {narrow && <div className="scrim" data-open={drawerOpen} aria-hidden="true" onClick={() => setDrawerOpen(false)} />}
      <aside className="rail" id="rail" aria-label="Views" ref={asideRef} onKeyDown={trapFocus}
        data-drawer={narrow ? (drawerOpen ? 'open' : 'closed') : undefined} inert={narrow && !drawerOpen}>
        <div className="brand">
          <div className="mark" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M2 13V6l4 3V6l4 3V3h4v10z" fill="var(--panel)" /></svg></div>
          <div className="brand-text"><b>Factory Console</b><small data-console-host>{host || '—'}</small></div>
          {narrow && <button ref={closeRef} className="rail-btn rail-close" type="button" aria-label="Close navigation" onClick={() => setDrawerOpen(false)}>
            <Glyph name="close" />
          </button>}
        </div>
        <nav className="nav">
          {RAIL.map(([id, label]) => {
            const { tipProps, tipEl } = tipOf(id, label)
            return <a key={id} href={`#${id}`} aria-current={id === railEntry(view) ? 'page' : undefined}
              aria-label={id === 'home' && needs > 0 ? `${label}, needs you: ${needs}` : collapsed ? label : undefined}
              onClick={narrow ? () => setDrawerOpen(false) : undefined} {...tipProps}>
              <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[id]}</svg><span className="lbl">{label}</span>
              {id === 'home' && needs > 0 && <span className="count" data-needs-count title="Needs you">{needs}</span>}
              {tipEl}
            </a>
          })}
        </nav>
        {(() => {
          const { tipProps, tipEl } = tipOf('theme', 'Theme')
          return <div className="rail-theme" {...tipProps}><ThemeMenu onOpenChange={setThemeOpen} />{themeOpen ? null : tipEl}</div>
        })()}
        {remoteEmail && (collapsed
          ? (() => {
            const { tipProps, tipEl } = tipOf('signed-in', remoteEmail)
            return <div className="rail-signed-in" aria-label="Signed in as">
              <span className="rail-icon" role="img" aria-label={`Signed in as ${remoteEmail}`} {...tipProps}><Glyph name="user" />{tipEl}</span>
            </div>
          })()
          : <div className="rail-signed-in" aria-label="Signed in as">
            <span className="ver" title={`Signed in through Cloudflare Access as ${remoteEmail}`}>{remoteEmail}</span>
          </div>)}
        {!!d.versions?.length && <div className="rail-foot" aria-label="Versions">
          {d.versions.map(v => {
            if (!collapsed) return v.href
              ? <a key={v.label} className="ver" href={v.href} target="_blank" rel="noopener noreferrer" title={v.title}>{v.text}</a>
              : <span key={v.label} className="ver" title={v.title}>{v.text}</span>
            const { tipProps, tipEl } = tipOf(`ver:${v.label}`, v.title)
            return v.href
              ? <a key={v.label} className="rail-icon" href={v.href} target="_blank" rel="noopener noreferrer" aria-label={v.title} {...tipProps}><Glyph name="tag" />{tipEl}</a>
              : <span key={v.label} className="rail-icon" role="img" aria-label={v.title} {...tipProps}><Glyph name="tag" />{tipEl}</span>
          })}
        </div>}
        {!narrow && <button className="rail-btn rail-toggle" type="button" aria-label={toggleLabel} aria-expanded={!rail.collapsed} aria-controls="rail"
          onClick={rail.toggle} {...toggleTip.tipProps}>
          {rail.collapsed ? <Glyph name="expand" /> : <Glyph name="collapse" />}
          {toggleTip.tipEl}
        </button>}
      </aside>
      <div className="main" inert={drawerOpen}>
        <header className="strip">
          {narrow && <button ref={menuRef} className="rail-btn menu-btn" type="button" aria-label="Open navigation"
            aria-expanded={drawerOpen} aria-controls="rail" onClick={() => setDrawerOpen(true)}>
            <Glyph name="menu" />
          </button>}
          <div className="crumbs">{settings
            ? <span className="proj" data-settings-unavailable={settingsWhy}>{settings}</span>
            : <><span className="proj">{d.owner}</span><span className="sep">/</span><span>{d.app}</span></>}</div>
          {signedIn
            ? <span className="ro" title="Signed in on this computer: the item panel can answer, accept, adjust and cancel. Kill, merge and everything else stay in your terminal." data-strip-signed-in>signed in</span>
            : <span className="ro" title="Read-only: this console changes nothing. Accept, answer, kill and merge stay in your terminal.">read-only</span>}
          <span className="mode" title="Seat route, your own repos only. Off locally: no microVM (every run shares one Lima VM, poc-vm), open egress (no run proxy), the claude login sits in the same VM as agent commands.">LOCAL MODE</span>
          <span className="factory" title="The factory this console is connected to: its control repo (from /v1/config), the address this console is served on and the factory API port. Run one console per factory.">
            {!settings && <>factory <span className="mono">{d.controlRepo}</span> · </>}console <span className="mono" data-console-host>{host || '—'}</span> · API <span className="mono">:{apiPort ?? '—'}</span>
          </span>
          <span className="spacer" />
          {link === 'live'
            ? <span className="live" data-link="live" title={`Age of the oldest data on screen. Status, needs-you and config are read every ${REFRESH_MS / 1000} s, digest every ${DIGEST_REFRESH_MS / 1000} s.`}>{ageMs === null ? 'Live' : `Live · ${ageText(ageMs)}`}</span>
            : link === 'stale'
              ? <span className="stale" data-link="stale" title={`A read from the factory failed; this is the last data it sent. Offline after ${OFFLINE_FAILS} failed status reads in a row or ${OFFLINE_MS / 1000} s without an answer.`}>{`Out of date${ageMs === null ? '' : ` · Last updated ${ageText(ageMs)} ago`}`}</span>
              : link === 'offline'
                ? <span className="down" data-link="offline">{`Offline${loaded && ageMs !== null ? ` · Last updated ${ageText(ageMs)} ago` : ''}`}</span>
                : <span className="sample" data-link="connecting">Connecting…</span>}
        </header>
        {link === 'offline' && <div className="offline" role="status" data-offline={loaded ? 'last-data' : 'never-loaded'}>
          {loaded
            ? `Factory offline: showing the last data it sent${ageMs === null ? '' : `, updated ${ageText(ageMs)} ago`}. `
            : "The factory can't be reached: no read has answered yet. "}
          Check that it is running with <code>factory status</code>, and that this console points at it (<code>--api-url</code> or <code>ASF_API_URL</code>, port {apiPort ?? 'unknown'}).
        </div>}
        <main className="page">
          {notLoaded && <NotLoaded title={notLoaded} link={link} />}
          {view === 'apps' && <AppsHome d={d} loaded={loaded} link={link} now={now} add={apps?.add} app={apps?.app} onAdd={onAdd} />}
          {loaded && view === 'home' && <Home d={d} now={now} link={item} onLink={onItem} loaded />}
          {loaded && view === 'agents' && <Agents d={d} now={now} link={item} onLink={onItem} loaded />}
          {loaded && view === 'runs' && <Runs d={d} now={now} link={item} onLink={onItem} loaded />}
          {view === 'machines' && <Machines health={d.raw?.health} reads={screens.machines} now={now} live={loaded && link !== 'connecting'} />}
          {view === 'context' && <Context config={d.raw?.config ?? null} items={d.items} reads={screens.context} now={now} live={loaded && link !== 'connecting'} />}
          {loaded && view === 'config' && <Config d={d} />}
          {loaded && view === 'health' && <Health d={d} />}
          {view === 'settings' && <Settings />}
          {loaded && view === 'dashboard' && <Metrics d={d} sample={false} onRange={onRange} range={link === 'offline' ? offlineRange(range ?? { days: 7, weeks: [], results: {} }) : range ?? { days: 7, weeks: [], results: {} }} />}
        </main>
      </div>
    </div>
  </>
}
