// The console's views and hash routing: the rail order, and the old addresses that open Home.

export type ViewId = 'home' | 'runs' | 'metrics' | 'config' | 'health'
/** Old addresses of the screens Home replaced (Overview, Inbox, Work, Needs you); each opens Home. */
export const HOME_ALIASES = ['overview', 'inbox', 'work', 'needs'] as const
export type View = ViewId | (typeof HOME_ALIASES)[number]
/** The rail, in order. */
export const VIEWS: readonly (readonly [ViewId, string])[] = [
  ['home', 'Home'], ['runs', 'Runs & agents'], ['metrics', 'Metrics'], ['config', 'Configuration'], ['health', 'Health'],
]
/** The view a hash names; old and unknown names open Home. */
export function viewOf(hash: string): ViewId {
  const v = hash.replace(/^#/, '')
  return VIEWS.some(([id]) => id === v) ? (v as ViewId) : 'home'
}
