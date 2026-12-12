// Hash routing of the console: the screens, the rail order and old hashes kept as aliases.

/** Screens the console can show. */
export type View = 'home' | 'dashboard' | 'agents' | 'runs' | 'machines' | 'context' | 'health' | 'config'
/** Old hashes that still open their screen under its new name; Home replaced Overview, Inbox, Work and Needs you. */
export const ALIASES = { inbox: 'home', overview: 'home', work: 'home', needs: 'home', metrics: 'dashboard' } as const satisfies Record<string, View>
export type ViewAlias = keyof typeof ALIASES
/** The rail, in order. */
export const RAIL: [View, string][] = [
  ['home', 'Home'], ['dashboard', 'Dashboard'], ['agents', 'Agents'], ['runs', 'Runs'],
  ['machines', 'Machines'], ['context', 'Context'], ['health', 'Health'], ['config', 'Configuration'],
]
const ROUTES: View[] = RAIL.map(([id]) => id)

/** The screen a hash (without "#") opens; unknown hashes open Home. */
export function resolveView(hash: string): View {
  if (hash in ALIASES) return ALIASES[hash as ViewAlias]
  return (ROUTES as string[]).includes(hash) ? hash as View : 'home'
}

/** Screens whose rows open the item detail panel, so `#<screen>/<KEY>` can link to one item. */
export const ITEM_VIEWS: readonly View[] = ['home', 'runs', 'agents']
/** A factory item key: upper-case project letters, a hyphen and a number, as in `GH-12`. */
const ITEM_KEY = /^[A-Z][A-Z0-9]*-[1-9][0-9]*$/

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
  const known = screen in ALIASES || (ROUTES as string[]).includes(screen)
  return { view, item: known && ITEM_VIEWS.includes(view) && ITEM_KEY.test(key) ? key : null }
}

/** The hash (with "#") that opens `view`, with `item`'s panel when given. */
export function itemHash(view: View, item: string | null): string {
  return `#${view}${item && ITEM_VIEWS.includes(view) ? `/${item}` : ''}`
}
