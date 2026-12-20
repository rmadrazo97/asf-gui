// Hash routing of the console: the screens, the two sidebar scopes (all apps, one app), the screens behind
// Factory settings, and the hashes kept as aliases.

/** Screens the console can show. */
export type View = 'apps' | 'home' | 'dashboard' | 'agents' | 'runs' | 'machines' | 'context' | 'health' | 'config' | 'settings'
/**
 * Other hashes that open a screen. `inbox` is the name the sidebar shows for Home; `results` and `metrics` open the
 * Dashboard. The rest are old hashes: Home replaced Overview, Requests, Work and Needs you.
 */
export const ALIASES = { requests: 'home', results: 'dashboard', inbox: 'home', overview: 'home', work: 'home', needs: 'home', metrics: 'dashboard' } as const satisfies Record<string, View>
export type ViewAlias = keyof typeof ALIASES
/** The hash each screen is written as. Home is the cross-app Inbox, so its address is `#inbox`. */
export const HASH: Record<View, string> = {
  apps: 'apps', home: 'inbox', dashboard: 'dashboard', agents: 'agents', runs: 'runs', machines: 'machines',
  context: 'context', health: 'health', config: 'config', settings: 'settings',
}
/** The sidebar's menu in the all-apps scope, in order. */
export const ALL_MENU: [View, string][] = [['apps', 'Home'], ['home', 'Inbox'], ['dashboard', 'Dashboard'], ['runs', 'Runs']]
/** The screens Factory settings lists, in order, each with a line on what it shows. They have no menu entry of their own. */
export const SETTINGS: [View, string, string][] = [
  ['agents', 'Agents', 'Who does the work: the lanes, the model and the review agent.'],
  ['machines', 'Machines', 'The virtual machines, their tools and the CI runner check.'],
  ['context', 'Context', 'Accept-rule suggestions and design diagrams across apps; open an app to browse its context files.'],
  ['health', 'Health', 'Whether each part of the factory works.'],
  ['config', 'Configuration', 'What the factory applied from its control repo.'],
]
const ROUTES: View[] = [...ALL_MENU.map(([id]) => id), 'settings', ...SETTINGS.map(([id]) => id)]

/** The screen a hash (without "#") opens: All apps when there is none; unknown hashes open Home. */
export function resolveView(hash: string): View {
  if (hash === '') return 'apps'
  if (Object.hasOwn(ALIASES, hash)) return ALIASES[hash as ViewAlias]
  return (ROUTES as string[]).includes(hash) ? hash as View : 'home'
}

/** The menu entry that is current while `view` is shown: Factory settings for every screen behind it. */
export const menuEntry = (view: View): View => view === 'settings' || SETTINGS.some(([id]) => id === view) ? 'settings' : view

/** Screens whose rows open the item detail panel, so `#<screen>/<KEY>` can link to one item. */
export const ITEM_VIEWS: readonly View[] = ['home', 'runs', 'agents']
/** A factory item key: upper-case project letters, a hyphen and a number, as in `GH-12`. */
export const ITEM_KEY = /^[A-Z][A-Z0-9]*-[1-9][0-9]*$/

/**
 * The screen and the item a hash (without "#") opens. `runs/GH-12` opens Runs with GH-12's panel.
 * The screen part resolves as `resolveView` does; a malformed key, or a screen with no panel, gives `item: null`.
 */
export function parseHash(hash: string): { view: View; item: string | null } {
  const at = hash.indexOf('/')
  const screen = at < 0 ? hash : hash.slice(0, at)
  const key = at < 0 ? '' : hash.slice(at + 1)
  const view = resolveView(screen)
  // "nope/GH-1" is an unknown hash: Home, with nothing open, as before.
  const known = Object.hasOwn(ALIASES, screen) || (ROUTES as string[]).includes(screen)
  return { view, item: known && ITEM_VIEWS.includes(view) && ITEM_KEY.test(key) ? key : null }
}

/** The hash (with "#") that opens `view`, with `item`'s panel when given. */
export function itemHash(view: View, item: string | null): string {
  return `#${HASH[view]}${item && ITEM_VIEWS.includes(view) ? `/${item}` : ''}`
}

/** An app name as the factory's config allows it (apps[].name). */
export const APP_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/

/**
 * What a hash (without "#") opens on the All apps screen: `apps/add` the add-an-app dialog, `apps/<name>` one app.
 * Any other hash, or a malformed name, gives neither. `apps/<name>` is an old address: it moves to `app/<name>/inbox`.
 */
export function appsRoute(hash: string): { add: boolean; app: string | null } {
  if (!hash.startsWith('apps/')) return { add: false, app: null }
  const rest = hash.slice('apps/'.length)
  if (rest === 'add') return { add: true, app: null }
  return { add: false, app: APP_NAME.test(rest) ? rest : null }
}

/* ---------- one app: #app/<name>/<section> ---------- */

/** The sidebar's sections in an app's scope. */
export type Section = 'inbox' | 'runs' | 'dashboard' | 'context' | 'skills' | 'pipeline' | 'machines' | 'agents' | 'settings' | 'security'
/** The app scope's menu, in order, in three groups. */
export const APP_MENU: [Section, string][][] = [
  [['inbox', 'Inbox'], ['runs', 'Runs'], ['dashboard', 'Dashboard']],
  [['context', 'Context'], ['skills', 'Skills & tools'], ['pipeline', 'Pipeline'], ['machines', 'Machines'], ['agents', 'Agents']],
  [['settings', 'App settings'], ['security', 'Security & access']],
]
const SECTIONS = APP_MENU.flat().map(([id]) => id)
export const SECTION_LABEL = Object.fromEntries(APP_MENU.flat()) as Record<Section, string>
/** The screen whose reads a section needs (Machines and Context read on their own, Dashboard reads the digests). */
export const SECTION_VIEW: Record<Section, View | null> = {
  inbox: 'home', runs: 'runs', dashboard: 'dashboard', context: 'context', machines: 'machines',
  skills: null, pipeline: null, agents: null, settings: 'config', security: null,
}
/** Sections whose rows open the item detail panel. */
const ITEM_SECTIONS: readonly Section[] = ['inbox', 'runs']

export interface AppRoute { app: string; section: Section; item: string | null }

/**
 * What `app/<name>/<section>[/<KEY>]` opens: one app's section, with an item's panel where the section has rows.
 * No section, or an unknown one, opens the app's Inbox. Any other hash, or a malformed name, gives null.
 */
export function parseAppHash(hash: string): AppRoute | null {
  if (!hash.startsWith('app/')) return null
  const [app = '', section = '', key = '', ...rest] = hash.slice('app/'.length).split('/')
  if (!APP_NAME.test(app)) return null
  const s = (SECTIONS as string[]).includes(section) ? section as Section : 'inbox'
  return { app, section: s, item: !rest.length && ITEM_SECTIONS.includes(s) && ITEM_KEY.test(key) ? key : null }
}

/** The hash (with "#") of an app's section, with `item`'s panel when the section has rows. */
export function appHash(app: string, section: Section = 'inbox', item: string | null = null): string {
  return `#app/${app}/${section}${item && ITEM_SECTIONS.includes(section) ? `/${item}` : ''}`
}

/* ---------- the Machines screen's detail: #machines/<id> and #app/<name>/machines/<id> ---------- */

/** A machine id in a Machines hash: a Lima instance name, or `slot-<k>` for a slot the machines read did not list. */
export const MACHINE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/

/** The machine a hash (without "#") opens on the Machines screen; null for the grid, another screen or a malformed id. */
export function machineOfHash(hash: string): string | null {
  const one = parseAppHash(hash)
  const parts = one ? hash.slice('app/'.length).split('/').slice(1) : hash.split('/')
  if ((one && one.section !== 'machines') || parts[0] !== 'machines' || parts.length !== 2) return null
  return MACHINE_ID.test(parts[1]) ? parts[1] : null
}

/** The hash (with "#") of the Machines screen, in an app's scope or not, with `id`'s detail when given. */
export function machineHash(app: string | null, id: string | null): string {
  const base = app ? appHash(app, 'machines') : `#${HASH.machines}`
  return id && MACHINE_ID.test(id) ? `${base}/${id}` : base
}

/* ---------- the Agents screen's detail: #app/<name>/agents/<id> ---------- */

/**
 * A worker id as the factory reads one (`VALID_WORKER` of its pipeline read: the only names whose `worker.md` it opens).
 * An agent whose id is outside it cannot be addressed: its card shows without a link.
 */
export const AGENT_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/

/** The agent a hash (without "#") opens on an app's Agents screen; null for the list, another screen or a malformed id. */
export function agentOfHash(hash: string): string | null {
  const one = parseAppHash(hash)
  const parts = hash.split('/')
  if (one?.section !== 'agents' || parts[2] !== 'agents' || parts.length !== 4) return null
  return AGENT_ID.test(parts[3] ?? '') ? parts[3] ?? null : null
}

/** The hash (with "#") of an app's Agents screen, with `id`'s detail when given and well formed. */
export const agentHash = (app: string, id: string | null = null): string =>
  `${appHash(app, 'agents')}${id && AGENT_ID.test(id) ? `/${id}` : ''}`

/**
 * The address a hash (without "#") is kept at, so old links keep working: `apps/<name>` moves to the app's Inbox,
 * `home`, `requests` and the other Home aliases to `inbox`, `results` and `metrics` to `dashboard`, and an app with
 * no section to its Inbox. Every other hash stays as it is (unknown ones still open Home).
 */
export function canonicalHash(hash: string): string {
  const apps = appsRoute(hash)
  if (apps.app) return appHash(apps.app).slice(1)
  const one = parseAppHash(hash)
  if (one?.section === 'agents') return agentHash(one.app, agentOfHash(hash)).slice(1)
  if (one) return one.section === 'machines' ? machineHash(one.app, machineOfHash(hash)).slice(1) : appHash(one.app, one.section, one.item).slice(1)
  const at = hash.indexOf('/')
  const screen = at < 0 ? hash : hash.slice(0, at)
  if (screen === 'home' || Object.hasOwn(ALIASES, screen)) {
    const { view, item } = parseHash(hash)
    return itemHash(view, item).slice(1)
  }
  return hash
}
