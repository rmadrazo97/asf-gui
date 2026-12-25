import { MenuIcon, PlusIcon, RefreshCwIcon } from 'lucide-react'
import { lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { AppContext, Context, type ContextReads } from './components/Context.tsx'
import { Agents, Runs } from './AgentsRunsViews.tsx'
import { AppsHome } from './components/AppsHome.tsx'
import { Cmd } from './components/CopyCommand.tsx'
import { Home } from './components/Inbox.tsx'
import { Machines, type MachinesReads } from './components/Machines.tsx'
import { Card, Status, StatusRow } from './components/Panel.tsx'
import { AppSettings } from './components/settings/AppSettings.tsx'
import { SecurityAccess } from './components/settings/SecurityAccess.tsx'
import { FactorySettings } from './components/settings/FactorySettings.tsx'
import { HealthPill } from './components/shell/HealthPill.tsx'
import { NewRequestDialog } from './components/shell/NewRequestDialog.tsx'
import { PauseControl } from './components/shell/PauseControl.tsx'
import { AccountMenu, NoAccess } from './components/shell/AccountMenu.tsx'
import { roleOn } from './access.ts'
import { initials } from './apps/pages.ts'
import { roleText } from './shell.ts'
import { FactoryRunNotice } from './factoryRun.ts'
import { useViewer } from './useViewer.ts'
import { Sidebar } from './components/shell/Sidebar.tsx'
import type { ConsoleData, Unavailable as Why } from './data.ts'
import { ageText, createDigestCache, fetchConsoleInfo, DIGEST_REFRESH_MS, emptyLiveState, REFRESH_MS, startLive, toLiveView, type ConsoleInfo, type Link, type LiveHandle, type LiveState, type LiveView } from './live.ts'
import { Dashboard } from './components/dashboard/Dashboard.tsx'
import { needSplit } from './inbox.ts'
import { useRail } from './rail.ts'
import { setColors, toApps, type AppCard } from './apps/model.ts'
import { AppLabelContext, AppRepoContext, labelsOf, reposOf } from './apps/label.ts'
import { configFor, contextFor, scopeTo } from './apps/scope.ts'
import { useSync, type SyncState } from './apps/useSync.ts'
import { Banners } from './components/inbox/Banners.tsx'
import { inboxBanners, SIGN_IN_FIRST } from './components/inbox/banners.ts'
import { RemoteLimits, remotePlace } from './remote.ts'
import { FactoryRead, LostAnswers, type LostMap } from './useLostAnswer.ts'
import './remote.css'
import { agentOfHash, appHash, appsRoute, canonicalHash, itemHash, machineOfHash, parseAppHash, parseHash, resolveView, SECTION_VIEW, SETTINGS, type Section, type View, type ViewAlias } from './nav.ts'
import { useNow } from './useNow.ts'
import { untilText } from './shell.ts'
export type { View } from './nav.ts'
import { offlineRange, rangeReadsOn } from './metrics.ts'
import { type DailyRuns, DEFAULT_PERIOD, loadPeriod, periodView, periodWeeks, type Period, type PeriodView, type Tab as DashboardTab } from './dashboard.ts'
import { ScreenBoundary } from './components/ScreenBoundary.tsx'
import { AppSkills } from './components/skills/SkillsScreen.tsx'

/* ---------- small parts ---------- */
/** The Pipeline screen and its diagram libraries (React Flow, ELK) load only when the screen is opened. */
const AppPipeline = lazy(() => import('./components/pipeline/PipelineScreen.tsx').then(m => ({ default: m.AppPipeline })))
const PipelineLoading = () => <section data-pipeline-loading><div className="card card-b sub" data-loading="pipeline">Reading the pipeline…</div></section>
/** The Agents screen loads on its own, like Pipeline. */
const AppAgentsScreen = lazy(() => import('./components/agents/AgentsScreen.tsx').then(m => ({ default: m.AppAgents })))
const AgentsLoading = () => <section data-agents-loading><div className="card card-b sub" data-loading="agents">Reading the agents…</div></section>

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

function Head({ title, lede, aside, size }: { title: string; lede: ReactNode; aside?: ReactNode; size?: 'hello' }) {
  return <div className="head"><div><h1 className={size ? `title-${size}` : undefined}>{title}</h1><p className="lede">{lede}</p></div>{aside}</div>
}


/**
 * The views that show factory data; before any good read they show NotLoaded under their own title. The Dashboard
 * is not one: it shows its own frame and skeleton cards while it reads, so the page does not change shape on load.
 */
const DATA_TITLES: Partial<Record<View, string>> = {
  agents: 'Agents', runs: 'Runs', config: 'Configuration', health: 'Health',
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

/* ---------- shell ---------- */
/** Where the hash points: a screen of the all-apps scope, or one app's section; and the open item. */
interface Route { view: View; item: string | null; scope: { app: string; section: Section } | null; machine?: string | null; agent?: string | null }

/** The route of the page's hash. An old address is first rewritten to its new one, with no history entry. */
function readRoute(): Route {
  const hash = location.hash.slice(1)
  const kept = canonicalHash(hash)
  if (kept !== hash) history.replaceState(history.state, '', `#${kept}`)
  const one = parseAppHash(kept)
  if (one) return { view: SECTION_VIEW[one.section] ?? 'apps', item: one.item, scope: { app: one.app, section: one.section }, machine: machineOfHash(kept), agent: agentOfHash(kept) }
  return { ...parseHash(kept), scope: null, machine: machineOfHash(kept) }
}

/**
 * The screen and the open item from the hash. `link` writes the open item back with `history.replaceState`,
 * so the URL is always a working deep link without a history entry or the hashchange scroll.
 */
function useHashRoute(): Route & { link: (item: string | null) => void } {
  const [route, setRoute] = useState(readRoute)
  useEffect(() => {
    const on = () => { setRoute(readRoute()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const link = useCallback((item: string | null) => {
    const r = readRoute()
    history.replaceState(history.state, '', r.scope ? appHash(r.scope.app, r.scope.section, item) : itemHash(r.view, item))
    setRoute({ ...r, item })
  }, [])
  return { ...route, link }
}

/** Reads each live action on its own timer; the badge age ticks every second. `reread` reads status and needs-you now. */
function useConsoleData(): LiveView & { reread: () => Promise<void>; statusAt: number | null } {
  const [live, setLive] = useState<LiveState>(emptyLiveState)
  const [now, setNow] = useState(() => Date.now())
  const handle = useRef<LiveHandle | null>(null)
  useEffect(() => {
    const h = startLive(setLive)
    handle.current = h
    return () => { handle.current = null; h() }
  }, [])
  const reread = useCallback(() => handle.current?.read() ?? Promise.resolve(), [])
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  return { ...toLiveView(live, now), reread, statusAt: live.status.state === 'ok' ? live.status.at : null }
}

/**
 * The factory API port this console's proxy talks to, and for a remote visitor their email and whether the owner may
 * decide there. Read once; asked again every 15 s only while nothing answered (a phone on a bad line).
 */
function useConsoleInfo(): ConsoleInfo {
  const [info, setInfo] = useState<ConsoleInfo>({ apiPort: null, email: null })
  useEffect(() => {
    const ctl = new AbortController()
    let again: ReturnType<typeof setTimeout> | undefined
    const read = () => void fetchConsoleInfo(fetch, ctl.signal).then(i => {
      if (ctl.signal.aborted) return
      if (i.apiPort === null && i.email === null) again = setTimeout(read, REFRESH_MS)
      else setInfo(i)
    })
    read()
    return () => { ctl.abort(); clearTimeout(again) }
  }, [])
  return info
}

/**
 * Weekly digests for the Dashboard period, read only while the view is shown and the factory is live or
 * only out of date (aborted when either stops; offline reads nothing and keeps the weeks already read).
 * Changing the period reads only the weeks not yet cached, newest first; the current week is re-read every 60 s.
 */
function usePeriodDigests(active: boolean): [PeriodView, (period: Period) => void] {
  const [period, setPeriod] = useState<Period>(DEFAULT_PERIOD)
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
      void loadPeriod(cache, period, t, ctl.signal, () => setNow(Date.now()))
    }
    run()
    const id = setInterval(run, DIGEST_REFRESH_MS)
    return () => clearInterval(id)
  }, [active, period, cache])
  return [periodView(cache, period, now), setPeriod]
}

import { LOADING, useScreenReads } from './useScreenReads.ts'
import { DecideContext, useDecideApi } from './decide.ts'

export default function App() {
  const { view, item, scope, link, machine, agent } = useHashRoute()
  const { statusAt, ...live } = useConsoleData()
  const [lostMap, setLost] = useState<LostMap>({})
  const lost = useMemo(() => [lostMap, setLost] as const, [lostMap])
  const { apiPort, email, remoteDecisions } = useConsoleInfo()
  const [range, setRange] = usePeriodDigests(rangeReadsOn(view, live.link))
  // The Dashboard tab outlives the hash change of the app picker (the all-apps and one-app screens are two mounts).
  const [dashTab, setDashTab] = useState<DashboardTab>('overview')
  // Only the factory-wide Context screen checks items for a diagram; an app's Context screen shows its files instead.
  const items = useMemo(() => scope ? [] : live.d.items, [live.d.items, scope])
  const screens = useScreenReads(view, live.link, items)
  const decide = useDecideApi(globalFetch)
  const sync = useSync(decide.fetcher)
  // `#apps/add`: read from the hash on each render, as `link` rewrites it without a hashchange.
  const apps = appsRoute(location.hash.slice(1))
  const onAdd = useCallback((open: boolean) => {
    if (open) location.hash = '#apps/add'
    else if (appsRoute(location.hash.slice(1)).add) link(null)
  }, [link])
  return <DecideContext value={decide}><FactoryRead value={statusAt}><LostAnswers value={lost}><Console view={view} item={item} onItem={link} scope={scope} machine={machine ?? null} agent={agent ?? null} {...live} apiPort={apiPort} remoteEmail={email} remoteDecisions={remoteDecisions} range={range} onRange={setRange} dashTab={dashTab} onDashTab={setDashTab} screens={screens}
    apps={apps} onAdd={onAdd} sync={sync} /></LostAnswers></FactoryRead></DecideContext>
}

/** The page's fetch, stable across renders (tests stub the global one). */
const globalFetch = (input: string, init?: RequestInit) => fetch(input, init)

/** The address and port the page is served on ("127.0.0.1:5174"); empty outside a browser. */
const consoleHost = (): string => (typeof location !== 'undefined' ? location.host : '')

const NO_SCREEN_READS = { machines: { machines: LOADING, slots: LOADING, toolchains: LOADING }, context: { suggestions: LOADING, explains: {} } }

/** What the header says for each screen of the all-apps scope. */
const TITLES: Record<View, string> = {
  apps: 'All apps', home: 'Inbox · all apps', dashboard: 'Dashboard · all apps', runs: 'Runs · all apps', settings: 'Factory settings',
  agents: 'Agents', machines: 'Machines', context: 'Context', health: 'Health', config: 'Configuration',
}

/** An app the sidebar can scope to before (or without) its card: its colour by name, nothing counted. */
const bareApp = (id: string): AppCard => ({
  id, repo: null, color: 'slate', related: [], state: 'idle',
  counts: { forYou: null, running: 0, done7d: null, failed: null }, doneFloor: false, live: { kind: 'quiet', text: '' }, changedAt: null,
})

/** The whole console for one view and one live reading; pure so tests can render it. */
export function Console({ view: asked, item = null, onItem, scope = null, machine = null, agent = null, d, link, ageMs, loaded = true, apiPort = null, host = consoleHost(), remoteEmail = null, remoteDecisions, now, range, onRange, dashTab, onDashTab, screens = NO_SCREEN_READS, apps: appsHash, onAdd, sync: shared, reread }: {
  view: View | ViewAlias; apiPort?: number | null
  /** One app's section (`#app/<name>/<section>`); null: the all-apps scope. */
  scope?: { app: string; section: Section } | null
  /** The agent whose detail an app's Agents screen shows (`#app/<name>/agents/<id>`). */
  agent?: string | null
  /** What the All apps hash opens: the add-an-app dialog (`#apps/add`). */
  apps?: { add: boolean; app: string | null }
  /** Opens or closes the add-an-app dialog by its hash. */
  onAdd?: (open: boolean) => void
  /** The address and port this console is served on; the page's own by default. */
  host?: string
  /** The item a deep link (`#runs/GH-12`) opens; `onItem` reports the open row so the hash can follow it. */
  item?: string | null; onItem?: (item: string | null) => void
  /** The machine whose detail the Machines screen shows (`#machines/<id>`, `#app/<name>/machines/<id>`). */
  machine?: string | null
  /** Verified email of a remote (Cloudflare Access) visitor; null on loopback, where none is shown. */
  remoteEmail?: string | null
  /** `on`: the owner may sign in with GitHub and decide at the remote address. Absent: it is view only. */
  remoteDecisions?: 'on'
  /** Fixed time for the Home inbox (tests); live otherwise. */
  now?: number
  /** Reads of the Machines and Context screens. */
  screens?: { machines: MachinesReads; context: ContextReads }
  /** Weekly digests of the Dashboard period, and its picker. */
  range?: PeriodView; onRange?: (period: Period) => void
  /** The Dashboard tab; the Dashboard's own when not given. */
  dashTab?: DashboardTab; onDashTab?: (tab: DashboardTab) => void
  /** The console's sync (the header's Sync button and the add-an-app dialog's); its own when not given. */
  sync?: SyncState
  /** Reads status and needs-you again at once (after an action in the Inbox); resolves when they land. */
  reread?: () => Promise<void>
} & Omit<LiveView, 'loaded'> & { loaded?: boolean }) {
  const view = resolveView(asked)

  const rail = useRail()
  const { narrow, drawerOpen, setDrawerOpen } = rail
  const place = remotePlace({ apiPort, email: remoteEmail, remoteDecisions }, host)
  // Tap targets on a phone, dialogs included (src/remote.css): only where the page has buttons at the remote address.
  useEffect(() => {
    if (!place.decides) return
    const root = document.documentElement
    root.dataset.remote = 'decides'
    return () => { delete root.dataset.remote }
  }, [place.decides])
  // Signed in, the console is no longer read-only.
  const decideApi = useContext(DecideContext)
  const session = decideApi?.session
  const signedIn = session?.decide === 'signed-in'
  const until = signedIn && session.expiresAt ? untilText(session.expiresAt) : null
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
    // An Escape already handled inside the drawer (the scope menu closing) does not close the drawer too.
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
    // Keys from the scope menu bubble here through its portal; the menu handles its own Tab.
    if (!asideRef.current.contains(e.target as Node)) return
    const all = [...asideRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]')]
      .filter(el => el.tabIndex >= 0 && el.getAttribute('tabindex') !== '-1')
    if (!all.length) return
    const first = all[0], last = all[all.length - 1]
    const at = all.indexOf(document.activeElement as HTMLElement)
    if (e.shiftKey && at <= 0) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && (at === -1 || at === all.length - 1)) { e.preventDefault(); first.focus() }
  }

  const own = useSync()
  const sync = shared ?? own
  const [asking, setAsking] = useState(false)
  // Who may pause, resume and request here: the same reads the Inbox makes.
  const { viewer, refresh: refreshViewer } = useViewer(place.viewOnly)
  // The signed-in person, for the header's account menu on small screens.
  const me = viewer.kind === 'signed-in' && viewer.login && !place.viewOnly
    ? { login: viewer.login, what: roleText(viewer.owner, viewer.level), access: viewer.access } : null
  const afterAct = useCallback(async () => { await Promise.all([reread?.(), refreshViewer()]) }, [reread, refreshViewer])
  // The line after a pause or resume, shown here so it outlives the paused banner's button.
  const [runNotice, setRunNotice] = useState<string | null>(null)
  useEffect(() => {
    if (!runNotice) return
    const t = setTimeout(() => setRunNotice(null), 4000)
    return () => clearTimeout(t)
  }, [runNotice])

  // What the strip says in place of the owner and control repo when /v1/config has not answered;
  // from the config read itself, also while status has never answered.
  const settingsWhy = d.unavailable?.config
  const settings = settingsWhy === 'failed' ? "Settings can't be read: /v1/config did not answer"
    : settingsWhy === 'loading' ? 'Reading settings…' : null

  const appNow = useNow(now)
  const cards = useMemo(() => toApps(d, appNow), [d, appNow])
  const colors = useMemo(() => setColors(d.raw?.config), [d.raw?.config])
  /** What people see for an app (`display.name`, else its id); every screen below reads it from AppLabelContext. */
  const labelOf = useMemo(() => labelsOf(d.raw?.config), [d.raw?.config])
  /** An app's repo, for the links an item's panel builds (the deploy line). */
  const repoOf = useMemo(() => reposOf(d.raw?.config), [d.raw?.config])
  const app = scope ? cards.find(a => a.id === scope.app) ?? bareApp(scope.app) : null
  const known = !!scope && cards.some(a => a.id === scope.app)
  const scoped = useMemo(() => scope ? scopeTo(d, scope.app) : d, [d, scope])
  // No such app: /v1/config has answered with its list of apps and neither it nor any item names it. Until then an
  // app with no items yet may still be real, so its page stays.
  // The sidebar then shows the all-apps menu with nothing current, not a menu of an app that is not there.
  const noSuchApp = !!scope && loaded && !known && !d.unavailable?.config && Array.isArray(d.raw?.config?.apps)

  // A signed-in person with no role on this app's repo gets one page, "ask for access on GitHub" (github-signin §5.7).
  // Only once the factory sends roles (never today): a person the factory refuses still reads the app as before.
  const noAccess = !scope || !app || place.viewOnly ? null
    : viewer.kind === 'signed-in' && viewer.access && roleOn(viewer.access, app.repo) === null ? { login: viewer.login, message: undefined }
      : null

  // The Inbox shows its own skeleton rows before any read; the other data views say they are connecting.
  const notLoaded = loaded ? undefined : scope ? (scope.section === 'runs' ? 'Runs' : undefined) : DATA_TITLES[view]

  /**
   * What needs the person and what failed (`needSplit`): the pill says both, the sidebar's Inbox badge the same "need
   * you" number (never the failed rows). Null, with no counts and no badge, while needs-you is not known.
   */
  const split = needSplit(d)
  const needs = split?.need ?? null
  const offline = link === 'offline'
  // Roles from GitHub are on and nobody is signed in: the Inbox says so itself; any other screen gets its banner here.
  const unread = link === 'signed-out'
  const onInbox = scope ? scope.section === 'inbox' : view === 'home'
  const shut = unread && !loaded && !onInbox && view !== 'settings' && scope?.section !== 'settings'
  /** Runs going now: their run says so, or it is the step running now. */
  const running = d.items.filter(i => i.run === 'running' || i.key === d.raw?.liveStep?.key).length
  const slots = screens.machines.slots.state === 'ok' && Array.isArray(screens.machines.slots.data?.slots) ? screens.machines.slots.data.slots.length : null
  const machinesStatus = { health: d.raw?.health, config: d.raw?.config ?? null, liveStep: d.raw?.liveStep, dailyRuns: d.raw?.dailyRuns, items: d.items }
  const configWhy = d.unavailable?.config === 'loading' || d.unavailable?.config === 'failed' ? d.unavailable.config : undefined
  const screenLive = loaded && link !== 'connecting'
  const period = range ?? { period: DEFAULT_PERIOD, weeks: periodWeeks(DEFAULT_PERIOD, appNow), results: {} }
  /** The Dashboard of all apps (null) or of one app; offline, the weeks not read say the factory can't be reached. */
  const dashboard = (one: string | null) => <Dashboard view={offline ? offlineRange(period) : period} status={d.raw ? { dailyRuns: d.raw.dailyRuns as DailyRuns['dailyRuns'] } : null}
    app={one} apps={cards.map(a => a.id)} colors={colors} obs={d.metrics?.obs} link={link} onPeriod={onRange} tab={dashTab} onTab={onDashTab} />

  return <RemoteLimits value={place.limited}><AppLabelContext value={labelOf}><AppRepoContext value={repoOf}><FactoryRunNotice value={setRunNotice}>
    <div className="shell" data-rail={collapsed ? 'collapsed' : 'expanded'}>
      {narrow && <div className="scrim" data-open={drawerOpen} aria-hidden="true" onClick={() => setDrawerOpen(false)} />}
      <Sidebar rail={rail} collapsed={collapsed} asideRef={asideRef} closeRef={closeRef} onKeyDown={trapFocus}
        apps={cards} app={noSuchApp ? null : app} view={noSuchApp ? null : view} section={noSuchApp ? null : scope?.section ?? null} inbox={needs} running={running}
        link={link} slots={slots} apiPort={apiPort} remoteEmail={remoteEmail} viewOnly={place.viewOnly} controlRepo={d.controlRepo || null} />
      <div className="main" inert={drawerOpen}>
        <header className="strip">
          {narrow && <button ref={menuRef} className="sb-icon menu-btn" type="button" aria-label="Open navigation"
            aria-expanded={drawerOpen} aria-controls="rail" onClick={() => setDrawerOpen(true)}>
            <MenuIcon aria-hidden="true" />
          </button>}
          <div className="crumbs" data-crumbs>{app
            ? <><a href="#apps" className="proj">All apps</a><span className="sep" aria-hidden="true">/</span><b>{labelOf(app.id)}</b></>
            : SETTINGS.some(([id]) => id === view)
              ? <><a href="#settings" className="proj">Factory settings</a><span className="sep" aria-hidden="true">/</span><b>{TITLES[view]}</b></>
              : <b>{TITLES[view]}</b>}</div>
          <HealthPill link={link} ageMs={ageMs} loaded={loaded} health={d.health} paused={d.paused} counts={split} running={running} signedIn={signedIn} until={until} away={place.decides}
            owner={d.owner} controlRepo={d.controlRepo} settings={settings} settingsWhy={settingsWhy === 'loading' || settingsWhy === 'failed' ? settingsWhy : undefined}
            host={host} apiPort={apiPort} versions={d.versions} />
          {/* Below 1024px the sidebar (and its Local mode line) is a closed drawer, so the header keeps the mark. */}
          {narrow && <span className="mode hd-local" data-local-mode-header title="Local mode: seat route, your own repos only. No microVM, open egress, and the claude login sits in the same VM as agent commands. Details in the health pill.">Local</span>}
          <span className="spacer" />
          <PauseControl paused={loaded && d.raw ? d.paused : undefined} viewer={viewer} onSent={afterAct} now={now} />
          {/* The console server refuses Sync at the remote address: the health pill's detail and the add-an-app dialog say so. */}
          {!place.limited && <button type="button" className="btn btn-sync" onClick={() => { void sync.sync() }} disabled={sync.syncing} data-sync="page"
            title="Ask the factory to read its control repo now (factory config --refresh)">
            <RefreshCwIcon className="size-3.5" aria-hidden="true" /><span className="btn-lbl">{sync.syncing ? 'Syncing…' : 'Sync'}</span>
          </button>}
          <button type="button" className="btn-dark" onClick={() => setAsking(true)} data-new-request title="New request">
            <PlusIcon className="size-3.5" aria-hidden="true" /><span className="btn-lbl">New request</span>
          </button>
          {/* Below 1024px the sidebar's account row is in the closed drawer: the header keeps the account's avatar. */}
          {narrow && me && decideApi?.flow && <AccountMenu variant="top" login={me.login} what={me.what} avatar={initials(me.login)}
            access={me.access} app={app} apps={cards} controlRepo={d.controlRepo || null} today={me.what} onSignOut={decideApi.flow.signOut} signOutError={decideApi.flow.error} />}
        </header>
        {link === 'offline' && <div className="offline" role="status" data-offline={loaded ? 'last-data' : 'never-loaded'}>
          {loaded
            ? `Factory offline: showing the last data it sent${ageMs === null ? '' : `, updated ${ageText(ageMs)} ago`}. `
            : "The factory can't be reached: no read has answered yet. "}
          Check that it is running with <code>factory status</code>, and that this console points at it (<code>--api-url</code> or <code>ASF_API_URL</code>, port {apiPort ?? 'unknown'}).
        </div>}
        <main className="page">
          {unread && !onInbox && <Banners unread banners={inboxBanners({ viewOnly: place.viewOnly, session: decideApi?.session, paused: false, needsPartial: false }).filter(b => b === 'signed-out')} />}
          {notLoaded && !shut && <NotLoaded title={notLoaded} link={link} />}
          {shut ? <div className="card card-b sub" data-not-loaded={link}>{SIGN_IN_FIRST}</div> : scope && app ? <>
            {noSuchApp && <div className="card card-b sub" data-no-app={scope.app}>No app named <span className="mono">{scope.app}</span> on this factory. <a href="#apps">See all apps</a>.</div>}
            {loaded && !known && settingsWhy === 'failed' && <div className="card card-b sub" data-app-unchecked={scope.app}>Can't check that <span className="mono">{scope.app}</span> is an app on this factory: /v1/config did not answer. <a href="#apps">See all apps</a>.</div>}
            {!noSuchApp && noAccess && <NoAccess app={scope.app} login={noAccess.login} repo={app.repo} message={noAccess.message}
              onSignOut={() => decideApi?.flow?.signOut()} signOutError={decideApi?.flow?.error ?? null} />}
            {!noSuchApp && !noAccess && <>
              {scope.section === 'inbox' && <Home d={scoped} now={now} link={item} onLink={onItem} loaded={loaded} app={scope.app} viewOnly={place.viewOnly} offline={offline} unread={unread} reread={reread} />}
              {loaded && scope.section === 'runs' && <Runs key={scope.app} d={scoped} now={now} link={item} onLink={onItem} loaded app={scope.app} />}
              {scope.section === 'dashboard' && dashboard(scope.app)}
              {scope.section === 'context' && <AppContext key={scope.app} app={scope.app} config={configFor(d.raw?.config ?? null, scope.app)} reads={contextFor(screens.context, scope.app)} now={now} live={screenLive} offline={offline} />}
              {scope.section === 'skills' && <ScreenBoundary key={scope.app} what="Skills & tools"><AppSkills app={scope.app} live={screenLive} offline={offline} /></ScreenBoundary>}
              {scope.section === 'machines' && <ScreenBoundary what="Machines"><Machines status={machinesStatus} reads={screens.machines} now={now} live={screenLive} answered={link === 'live'} app={scope.app} selected={machine} /></ScreenBoundary>}
              {scope.section === 'pipeline' && <ScreenBoundary key={scope.app} what="The pipeline"><Suspense fallback={<PipelineLoading />}><AppPipeline app={scope.app} live={screenLive} offline={offline} /></Suspense></ScreenBoundary>}
              {scope.section === 'agents' && <ScreenBoundary key={scope.app} what="Agents"><Suspense fallback={<AgentsLoading />}><AppAgentsScreen app={scope.app} agent={agent} live={screenLive} offline={offline} liveKey={d.raw?.liveStep ? `${d.raw.liveStep.key}:${d.raw.liveStep.kind}` : null} now={appNow} /></Suspense></ScreenBoundary>}
              {scope.section === 'settings' && <ScreenBoundary key={scope.app} what="App settings"><AppSettings app={scope.app} config={d.raw?.config ?? null} why={configWhy} /></ScreenBoundary>}
              {scope.section === 'security' && <ScreenBoundary key={scope.app} what="Security & access"><SecurityAccess app={scope.app} config={d.raw?.config ?? null} why={configWhy} cards={cards}
                viewer={viewer} remote={viewer.kind === 'remote'} live={screenLive && !offline} /></ScreenBoundary>}
            </>}
          </> : <>
            {view === 'apps' && <AppsHome d={d} loaded={loaded} link={link} now={now} add={appsHash?.add} onAdd={onAdd} sync={sync} />}
            {view === 'home' && <Home d={d} now={now} link={item} onLink={onItem} loaded={loaded} viewOnly={place.viewOnly} offline={offline} unread={unread} reread={reread} />}
            {loaded && view === 'agents' && <Agents d={d} now={now} link={item} onLink={onItem} loaded />}
            {loaded && view === 'runs' && <Runs d={d} now={now} link={item} onLink={onItem} loaded />}
            {view === 'machines' && <ScreenBoundary what="Machines"><Machines status={machinesStatus} reads={screens.machines} now={now} live={screenLive} answered={link === 'live'} selected={machine} /></ScreenBoundary>}
            {view === 'context' && <Context items={d.items} reads={screens.context} now={now} live={screenLive} />}
            {loaded && view === 'config' && <Config d={d} />}
            {loaded && view === 'health' && <Health d={d} />}
            {view === 'settings' && <ScreenBoundary what="Factory settings"><FactorySettings config={d.raw?.config ?? null} why={configWhy} cards={cards} live={screenLive && !offline}
              status={loaded ? { paused: d.raw ? d.paused : undefined, pauseReason: d.pauseReason, dailyRuns: d.raw?.dailyRuns } : null} /></ScreenBoundary>}
            {view === 'dashboard' && dashboard(null)}
          </>}
        </main>
      </div>
    </div>
    <NewRequestDialog open={asking} onOpenChange={setAsking} apps={cards} app={scope && known ? app : null} viewer={viewer}
      paused={!!d.raw && d.paused} onSent={afterAct} now={now} />
    {sync.toast && <div className="toast" role="status" data-toast>{sync.toast}</div>}
    {runNotice && !sync.toast && <div className="toast" role="status" data-factory-run-done>{runNotice}</div>}
  </FactoryRunNotice></AppRepoContext></AppLabelContext></RemoteLimits>
}
