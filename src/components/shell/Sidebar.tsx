import {
  ActivityIcon, BotIcon, ChartColumnIncreasingIcon, ChevronLeftIcon, ContainerIcon, HouseIcon, InboxIcon, LayoutDashboardIcon, LightbulbIcon,
  ListIcon, LogInIcon, PanelLeftCloseIcon, PanelLeftOpenIcon, Settings2Icon, SettingsIcon, ShieldCheckIcon, SlidersHorizontalIcon, UserIcon,
  WaypointsIcon, WrenchIcon, XIcon, type LucideIcon,
} from 'lucide-react'
import { useContext, useState, type KeyboardEvent as ReactKeyboardEvent, type Ref } from 'react'
import type { AppCard } from '../../apps/model.ts'
import { initials } from '../../apps/pages.ts'
import { useAppLabel } from '../../apps/label.ts'
import { DecideContext } from '../../decide.ts'
import { roleText, untilText } from '../../shell.ts'
import { useWhoami } from '../../useWhoami.ts'
import type { Link } from '../../live.ts'
import { ALL_MENU, APP_MENU, appHash, HASH, menuEntry, type Section, type View } from '../../nav.ts'
import type { Rail } from '../../rail.ts'
import { AsfLogo } from '../AsfLogo.tsx'
import { roleOn } from '../../access.ts'
import { toViewer } from '../../viewer.ts'
import { AccountMenu } from './AccountMenu.tsx'
import { ScopeSwitcher } from './ScopeSwitcher.tsx'
import { ThemeButton } from './ThemeButton.tsx'

// The all-apps menu's icons; one app's sections keep their own (activity for Runs, the layout for Dashboard), as the mock does.
const VIEW_ICON: Partial<Record<View, LucideIcon>> = { apps: HouseIcon, home: InboxIcon, dashboard: ChartColumnIncreasingIcon, runs: ListIcon }
const SECTION_ICON: Record<Section, LucideIcon> = {
  inbox: InboxIcon, runs: ActivityIcon, dashboard: LayoutDashboardIcon, context: LightbulbIcon, skills: WrenchIcon, pipeline: WaypointsIcon,
  machines: ContainerIcon, agents: BotIcon, settings: SlidersHorizontalIcon, security: ShieldCheckIcon,
}
/** What the status dot says for each state of the link to the factory. */
const LINK_WORD: Record<Link, string> = { live: 'Factory live', stale: 'Factory out of date', offline: 'Factory offline', connecting: 'Connecting to the factory', 'signed-out': 'Sign in to see the factory' }

interface Entry { id: string; href: string; label: string; Icon: LucideIcon; current: boolean; badge?: { n: number; tone: 'needs' | 'count'; what: string }; tag?: string }

/**
 * The dark sidebar: the brand and the collapse button, the scope (All apps or one app), that scope's menu, and the
 * "This factory" panel (status, Factory settings, the theme button and who is signed in). Collapsed, it is a 72px
 * rail of icons with tooltips; below 1024 px it is a drawer.
 */
export function Sidebar({ rail, collapsed, asideRef, closeRef, onKeyDown, apps, app, view, section, inbox, running, link, slots, apiPort, remoteEmail, viewOnly = false, controlRepo = null }: {
  rail: Rail; collapsed: boolean
  asideRef?: Ref<HTMLElement>; closeRef?: Ref<HTMLButtonElement>; onKeyDown?: (e: ReactKeyboardEvent) => void
  apps: readonly AppCard[]
  /** The app in scope; null: All apps. */
  app: AppCard | null
  /** The screen shown; null: none of the menu's (the page of an app the factory does not have). */
  view: View | null; section: Section | null
  /** The all-apps scope's badges: rows that need you (null: not known) and runs going now. */
  inbox: number | null; running: number
  link: Link; slots: number | null; apiPort: number | null
  remoteEmail?: string | null
  /** The remote address with deciding off: the visitor's row says read-only. */
  viewOnly?: boolean
  /** The factory's control repo ("owner/name"), for Your access. */
  controlRepo?: string | null
}) {
  const { narrow, drawerOpen, setDrawerOpen } = rail
  const decide = useContext(DecideContext)
  const labelOf = useAppLabel()
  const session = decide?.session ?? null
  const flow = decide?.flow

  // Tooltips of the collapsed sidebar: one at a time, on hover or keyboard focus, hidden by Escape.
  // They are fixed to the viewport beside their control, so the sidebar can scroll and still not clip them.
  // A scroll of the sidebar hides them.
  const [tip, setTip] = useState<{ id: string; x: number; y: number } | null>(null)
  const show = (id: string, el: Element) => {
    const r = el.getBoundingClientRect()
    setTip({ id, x: r.right + 12, y: r.top + r.height / 2 })
  }
  const tipOf = (id: string, text: string) => collapsed ? {
    props: {
      onMouseEnter: (e: { currentTarget: Element }) => show(id, e.currentTarget), onMouseLeave: () => setTip(t => t?.id === id ? null : t),
      onFocus: (e: { currentTarget: Element }) => show(id, e.currentTarget), onBlur: () => setTip(t => t?.id === id ? null : t),
      onKeyDown: (e: ReactKeyboardEvent) => { if (e.key === 'Escape') setTip(null) },
    },
    el: tip?.id === id ? <span className="sb-tip" role="tooltip" aria-hidden="true" style={{ left: tip.x, top: tip.y }}>{text}</span> : null,
  } : { props: {}, el: null }

  const closeDrawer = narrow ? () => setDrawerOpen(false) : undefined
  const entries: Entry[][] = app
    ? APP_MENU.map(group => group.map(([id, label]) => ({
      id, label, href: appHash(app.id, id), Icon: SECTION_ICON[id], current: id === section,
      badge: id === 'inbox' && app.counts.forYou ? { n: app.counts.forYou, tone: 'needs' as const, what: 'needs you' }
        : id === 'runs' && app.counts.running ? { n: app.counts.running, tone: 'count' as const, what: 'running' } : undefined,
      tag: id === 'context' ? 'CMS' : undefined,
    })))
    : [ALL_MENU.map(([id, label]) => ({
      id, label, href: `#${HASH[id]}`, Icon: VIEW_ICON[id]!, current: view !== null && id === menuEntry(view),
      badge: id === 'home' && inbox ? { n: inbox, tone: 'needs' as const, what: 'needs you' }
        : id === 'runs' && running ? { n: running, tone: 'count' as const, what: 'running' } : undefined,
    }))]

  const item = (e: Entry) => {
    const t = tipOf(`nav:${e.id}`, e.label)
    return <a key={e.id} href={e.href} className="sb-item" aria-current={e.current ? 'page' : undefined} data-nav={e.id}
      aria-label={e.badge ? `${e.label}, ${e.badge.what}: ${e.badge.n}` : collapsed ? e.label : undefined}
      onClick={closeDrawer} {...t.props}>
      <e.Icon aria-hidden="true" /><span className="sb-lbl">{e.label}</span>
      {e.tag && <span className="sb-tag" title="The context management system">{e.tag}</span>}
      {e.badge && <span className="sb-badge" data-tone={e.badge.tone} data-needs-count={e.badge.tone === 'needs' ? '' : undefined}
        data-running-count={e.badge.tone === 'count' ? '' : undefined} title={e.badge.what === 'needs you' ? 'Needs you' : 'Running'}>{e.badge.n}</span>}
      {t.el}
    </a>
  }

  const toggleLabel = rail.collapsed ? 'Expand sidebar' : 'Collapse sidebar'
  const toggleTip = tipOf('toggle', toggleLabel)
  const backTip = tipOf('back', 'All apps')
  const scopeTip = tipOf('scope', app ? labelOf(app.id) : 'All apps')
  const statusTip = tipOf('status', LINK_WORD[link])
  const settingsTip = tipOf('settings', 'Factory settings')
  const themeTip = tipOf('theme', 'Theme')
  const modeTip = tipOf('mode', 'Local mode')

  const signedIn = session?.decide === 'signed-in'
  const until = signedIn && session.expiresAt ? untilText(session.expiresAt) : null
  // Who is signed in here, from whoami: read only while signed in (the Inbox reads it on its own).
  const who = useWhoami(signedIn ? session : null, viewOnly, decide?.fetcher).whoami
  const me = who?.viewer === 'signed-in' && who.whoami.login ? who.whoami : null
  // The person's GitHub roles: never set until the factory's whoami sends them (src/access.ts).
  const signedInViewer = signedIn && who ? toViewer(session, who, viewOnly) : null
  const access = signedInViewer?.kind === 'signed-in' ? signedInViewer.access : undefined
  const web = session?.signIn === 'web'
  const ended = !!decide?.ended
  // A remote visitor who cannot decide now: deciding is off there, not possible at the moment, or they are not the owner.
  const reader = remoteEmail && (viewOnly || session?.decide === 'off' || session?.code === 'not-owner') ? remoteEmail : null
  const place = remoteEmail ? 'On the remote address' : 'On this computer'
  const person = reader
    ? { name: reader, what: 'Signed in remotely · read-only', avatar: initials(reader), title: undefined }
    : signedIn && me ? { name: me.login!, what: roleText(me.owner, me.level), avatar: initials(me.login!), title: `${place}${until ? ` · until ${until}` : ''}` }
      : signedIn ? { name: 'Signed in', what: `${place}${until ? ` · until ${until}` : ''}`, avatar: null, title: undefined } : null
  const personTip = tipOf('person', person ? `${person.name} · ${person.what}` : 'Sign in')

  return (
    <aside className="sidebar" id="rail" aria-label="Sidebar" ref={asideRef} onKeyDown={onKeyDown}
      data-drawer={narrow ? (drawerOpen ? 'open' : 'closed') : undefined} inert={narrow && !drawerOpen}
      onScroll={tip ? () => setTip(null) : undefined}>
      <div className="sb-brand">
        {/* Named only when the rail hides the word "Factory" beside it. */}
        <AsfLogo size={30} title={collapsed ? 'Factory' : undefined} />
        <b className="sb-lbl">Factory</b>
        {narrow
          ? <button ref={closeRef} className="sb-icon" type="button" aria-label="Close navigation" onClick={() => setDrawerOpen(false)}><XIcon aria-hidden="true" /></button>
          : <button className="sb-icon sb-toggle" type="button" aria-label={toggleLabel} aria-expanded={!rail.collapsed} aria-controls="rail"
            onClick={rail.toggle} {...toggleTip.props}>
            {rail.collapsed ? <PanelLeftOpenIcon aria-hidden="true" /> : <PanelLeftCloseIcon aria-hidden="true" />}
            {toggleTip.el}
          </button>}
      </div>
      <div className="sb-scoperow">
        <ScopeSwitcher apps={apps} app={app} collapsed={collapsed} tip={scopeTip} onPick={closeDrawer} />
        <a className="sb-icon sb-opts" href={app ? appHash(app.id, 'settings') : '#settings'} onClick={closeDrawer}
          aria-label={app ? `${labelOf(app.id)} settings` : 'Factory settings'} title={app ? 'App settings' : 'Factory settings'} data-scope-options>
          <Settings2Icon aria-hidden="true" />
        </a>
      </div>
      {app && <a className="sb-back" href="#apps" aria-label={collapsed ? 'All apps' : undefined} onClick={closeDrawer} data-back {...backTip.props}>
        <ChevronLeftIcon aria-hidden="true" /><span className="sb-lbl">All apps</span>{backTip.el}
      </a>}
      <nav className="sb-nav" aria-label={app ? `${labelOf(app.id)} sections` : 'All apps'} data-scope-menu-for={app?.id ?? 'all'}>
        {entries.map((group, i) => <div key={i} className="sb-group">{group.map(item)}</div>)}
      </nav>

      <section className="sb-factory" aria-label="This factory" data-factory-panel>
        <div className="sb-fh">
          <AsfLogo size={20} />
          <b className="sb-lbl">This factory</b>
          <span className="sb-status" data-status={link} {...statusTip.props}>
            <i role="img" aria-label={LINK_WORD[link]} />
            <span className="sb-lbl">{slots !== null && `${slots} ${slots === 1 ? 'slot' : 'slots'} · `}<span className="mono">:{apiPort ?? '—'}</span></span>
            {statusTip.el}
          </span>
        </div>
        <div className="sb-mode" data-local-mode title="Local mode: seat route, your own repos only. Off locally: no microVM (every run shares one Lima VM, poc-vm), open egress (no run proxy), the claude login sits in the same VM as agent commands."
          role={collapsed ? 'img' : undefined} aria-label={collapsed ? 'Local mode' : undefined} tabIndex={collapsed ? 0 : undefined} {...modeTip.props}>
          <i aria-hidden="true" /><span className="sb-lbl">Local mode</span>{modeTip.el}
        </div>
        <div className="sb-frow">
          <a href="#settings" className="sb-item" aria-current={!app && view !== null && menuEntry(view) === 'settings' ? 'page' : undefined} data-nav="factory-settings"
            aria-label={collapsed ? 'Factory settings' : undefined} onClick={closeDrawer} {...settingsTip.props}>
            <SettingsIcon aria-hidden="true" /><span className="sb-lbl">Factory settings</span>{settingsTip.el}
          </a>
          <ThemeButton tip={themeTip.el} {...themeTip.props} />
        </div>
        {person && me && flow && !reader
          ? <AccountMenu login={me.login!} what={access ? app ? `${roleOn(access, app.repo) ?? 'no access'} on ${labelOf(app.id)}` : 'Signed in with GitHub' : person.what} avatar={person.avatar} title={person.title} collapsed={collapsed} tip={personTip}
            access={access} app={app} apps={apps} controlRepo={controlRepo} today={roleText(me.owner, me.level)} onSignOut={flow.signOut} signOutError={flow.error} />
          : person
          ? <div className="sb-me" data-person={reader ? 'remote' : 'signed-in'} tabIndex={collapsed ? 0 : undefined} title={person.title}
            role={collapsed ? 'img' : undefined} aria-label={collapsed ? `${person.name} · ${person.what}` : undefined} {...personTip.props}>
            <span className="sb-av" aria-hidden="true">{person.avatar ?? <UserIcon />}</span>
            <span className="sb-lbl"><b>{person.name}</b><small>{person.what}</small></span>
            {personTip.el}
          </div>
          : session?.decide === 'signed-out' && !viewOnly && flow && <div className="sb-me" data-person="signed-out">
            {flow.code
              ? <span className="sb-code" data-device-code>Enter <code className="mono">{flow.code.userCode}</code> at{' '}
                <a href={flow.code.verificationUri} target="_blank" rel="noreferrer">{flow.code.verificationUri.replace(/^https:\/\//, '')}</a></span>
              : <button type="button" className="sb-signin" onClick={flow.start} disabled={flow.busy}
                aria-label={collapsed ? 'Sign in' : undefined} data-sign-in-button {...personTip.props}>
                <span className="sb-av" aria-hidden="true"><LogInIcon /></span>
                <span className="sb-lbl">{web
                  ? ended ? <><b>Sign-in ended</b><small>Sign in again</small></> : <><b>Sign in with GitHub</b><small>{remoteEmail ? 'To decide here' : 'To decide on this computer'}</small></>
                  : <><b>Sign in</b><small>{remoteEmail ? 'To decide here' : 'To decide on this computer'}</small></>}</span>{personTip.el}
              </button>}
            {flow.error && <span role="alert" className="sb-err">{flow.error}</span>}
          </div>}
      </section>
    </aside>
  )
}
