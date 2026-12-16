// Hash routing of the console: the screens, the rail, the screens behind Settings, and the hashes kept as aliases.

/** Screens the console can show. */
export type View = 'apps' | 'home' | 'dashboard' | 'agents' | 'runs' | 'machines' | 'context' | 'health' | 'config' | 'settings'
/**
 * Other hashes that open a screen. `requests` and `results` are the names the rail shows; their screens keep `home` and
 * `dashboard`, so links made before still work. The rest are old hashes: Home replaced Overview, Inbox, Work and Needs you.
 */
export const ALIASES = { requests: 'home', results: 'dashboard', inbox: 'home', overview: 'home', work: 'home', needs: 'home', metrics: 'dashboard' } as const satisfies Record<string, View>
export type ViewAlias = keyof typeof ALIASES
/** The rail, in order. */
export const RAIL: [View, string][] = [['apps', 'All apps'], ['home', 'Requests'], ['dashboard', 'Results'], ['settings', 'Settings']]
/** The screens Settings lists, in order, each with a line on what it shows. They have no rail entry of their own. */
export const SETTINGS: [View, string, string][] = [
  ['agents', 'Agents', 'Who does the work: the lanes, the model and the review agent.'],
  ['runs', 'Runs', 'Every run: live, waiting and finished.'],
  ['machines', 'Machines', 'The virtual machines, their tools and the CI runner check.'],
  ['context', 'Context', 'What agents are given for each app.'],
  ['health', 'Health', 'Whether each part of the factory works.'],
  ['config', 'Configuration', 'What the factory applied from its control repo.'],
]
const ROUTES: View[] = [...RAIL, ...SETTINGS].map(([id]) => id)

/** The screen a hash (without "#") opens: All apps when there is none; unknown hashes open Home. */
export function resolveView(hash: string): View {
  if (hash === '') return 'apps'
  if (Object.hasOwn(ALIASES, hash)) return ALIASES[hash as ViewAlias]
  return (ROUTES as string[]).includes(hash) ? hash as View : 'home'
}

/** The rail entry that is current while `view` is shown: Settings for every screen behind it. */
export const railEntry = (view: View): View => SETTINGS.some(([id]) => id === view) ? 'settings' : view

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
  return `#${view}${item && ITEM_VIEWS.includes(view) ? `/${item}` : ''}`
}

/** An app name as the factory's config allows it (apps[].name). */
export const APP_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/

/**
 * What a hash (without "#") opens on the All apps screen: `apps/add` the add-an-app dialog, `apps/<name>` one app.
 * Any other hash, or a malformed name, gives neither.
 */
export function appsRoute(hash: string): { add: boolean; app: string | null } {
  if (!hash.startsWith('apps/')) return { add: false, app: null }
  const rest = hash.slice('apps/'.length)
  if (rest === 'add') return { add: true, app: null }
  return { add: false, app: APP_NAME.test(rest) ? rest : null }
}
