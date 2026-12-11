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
