// The All apps screen: one card per app of this factory, derived from the /v1/status, /v1/needs-you and
// /v1/config answers the console already reads. Pure, so tests can build it from real shapes.
import type { ConfigApp, ConfigResponse } from '../api.ts'
import type { ConsoleData, Item, Need } from '../data.ts'
import { appSplit, toInboxGroups } from '../inbox.ts'
import { APP_NAME } from '../nav.ts'

/** The colours an app may have (apps.<app>.display.color); each is a light and a deep end of one gradient. */
export const COLORS = {
  violet: ['#c9a6ff', '#7c3aed'], blue: ['#7cb6ff', '#2f6fe4'], orange: ['#ffb37a', '#ea580c'], green: ['#8be39b', '#16a34a'],
  rose: ['#ffa6c0', '#e11d48'], teal: ['#7de3d6', '#0d9488'], amber: ['#ffd27a', '#d97706'], slate: ['#a8b3c4', '#475569'],
} as const satisfies Record<string, readonly [string, string]>
export type ColorName = keyof typeof COLORS
/** The colour of an app that names none, by its place in the config. */
export const PALETTE = Object.keys(COLORS) as ColorName[]
const isColor = (x: unknown): x is ColorName => typeof x === 'string' && Object.hasOwn(COLORS, x)

/** `running` a run is going; `failed` a run failed and waits on you; `needs-you` something else waits on you; `idle` nothing. */
export type AppState = 'running' | 'failed' | 'needs-you' | 'idle'
export const STATE_LABEL: Record<AppState, string> = { running: 'Running', failed: 'Failed run', 'needs-you': 'Needs you', idle: 'Idle' }

/**
 * The card's one line on what happens now. `step`: a request is being worked on, with the step it is in (`k` of `n`,
 * from its progress) and the factory's percentage, when it sends them. `failed`: why the last run failed.
 * `quiet`: nothing runs.
 */
export type LiveLine =
  | { kind: 'step'; text: string; step: { k: number; n: number } | null; percent: number | null; live: boolean }
  | { kind: 'failed'; text: string }
  | { kind: 'quiet'; text: string }

export interface AppCard {
  /** The app's name in the config: its id. */
  id: string
  /** "owner/name" of its repo; null when the config does not say. */
  repo: string | null
  color: ColorName
  /** Apps it shares context with (apps.<app>.related, either way round); empty: independent. */
  related: string[]
  state: AppState
  /** Null: not known (the read it comes from did not answer, or the factory does not list it). */
  counts: { forYou: number | null; running: number; done7d: number | null; failed: number | null }
  /** done7d is a floor: the factory lists only its last 20 merges, and all of them fall in the week. */
  doneFloor: boolean
  live: LiveLine
  /** When one of its requests last changed (ISO); null when none is listed. */
  changedAt: string | null
}

/** The factory's six steps of a request (progress.step), in order. */
export const STEPS = ['understand', 'plan', 'build', 'check', 'ready', 'live'] as const
const STEP_WORD: Record<string, string> = { understand: 'Understanding', plan: 'Planning', build: 'Building', check: 'Checking', ready: 'Ready', live: 'Live' }
/** What the step running now does (status.liveStep.kind), as a word. */
const KIND_WORD: Record<string, string> = {
  triage: 'Triage', build: 'Building', fix: 'Fixing', verify: 'Testing', spec: 'Writing the spec', onboard: 'Onboarding',
  ask: 'Answering', scan: 'Scanning', 'context-review': 'Reviewing context', undo: 'Taking back',
}
const WEEK_MS = 7 * 24 * 60 * 60 * 1000
/** status.merged holds at most this many rows, for the whole factory. */
const MERGED_CAP = 20

const str = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x : null)
const time = (iso: string | null | undefined): number => (iso ? Date.parse(iso) : Number.NaN)

/** "owner/name" of an app's repo in /v1/config. */
function repoOf(a: ConfigApp): string | null {
  const r = a.repo && typeof a.repo === 'object' ? (a.repo as { owner?: unknown; name?: unknown }) : null
  return r && str(r.owner) && str(r.name) ? `${r.owner}/${r.name}` : null
}

/** apps.<app>.display.color and apps.<app>.related, when the factory sends them; both are optional. */
function displayOf(a: ConfigApp): { color: ColorName | null; related: string[] } {
  const display = a.display && typeof a.display === 'object' ? (a.display as { color?: unknown }) : null
  const related = Array.isArray(a.related) ? a.related.filter((r): r is string => typeof r === 'string') : []
  return { color: isColor(display?.color) ? display.color : null, related }
}

/**
 * What people see for an app: its `apps.<app>.display.name` in /v1/config when set (optional; absent from an older factory),
 * else its id. Only for showing: URLs, filter values and keys keep the id.
 */
/** "owner/name" of the app's repo in /v1/config, or null when the config does not say (or is not read yet). */
export function appRepo(appId: string, config: ConfigResponse | null | undefined): string | null {
  const apps = Array.isArray(config?.apps) ? config.apps : []
  const a = apps.find(x => x && x.name === appId)
  return a ? repoOf(a) : null
}

export function appLabel(appId: string, config: ConfigResponse | null | undefined): string {
  const apps = Array.isArray(config?.apps) ? config.apps : []
  const a = apps.find(x => x && x.name === appId)
  const display = a?.display && typeof a.display === 'object' ? (a.display as { name?: unknown }) : null
  return typeof display?.name === 'string' && display.name.trim() ? display.name.trim() : appId
}

/**
 * The colour each app of /v1/config sets (apps.<app>.display.color). An app that sets none is not in it: the app
 * cards pick it one from PALETTE, but a place that shows only a set colour (the Dashboard's spend by app) draws none.
 */
export function setColors(config: ConfigResponse | null | undefined): Map<string, ColorName> {
  const apps = Array.isArray(config?.apps) ? config.apps : []
  return new Map(apps.flatMap(a => {
    const color = a && typeof a.name === 'string' ? displayOf(a).color : null
    return color ? [[a.name, color] as const] : []
  }))
}

const title = (i: Item) => (i.title && i.title !== '(no title)' ? i.title : i.key)

/** The step a request is in, as "k of n", from its progress; null when it has none. */
function stepOf(i: Item): { k: number; n: number } | null {
  const at = STEPS.indexOf(i.progress?.step as (typeof STEPS)[number])
  return at < 0 ? null : { k: at + 1, n: STEPS.length }
}


/**
 * A failed row as a sentence: its reason when that is one ("CI still red after 2 fix rounds"), else the row's own
 * text ("Run failed: checks · <title>"), never a bare reason code such as "checks".
 */
const failedLine = (n: Need): string =>
  (n.reason && /\s/.test(n.reason.trim()) ? n.reason : null) ?? (n.text || null) ?? n.title ?? 'A run failed'

/**
 * One card per app: the apps of /v1/config in its order, then any app only a request or a needs-you row names
 * (so a config read that failed still shows the work). Counts the read did not give are null, never 0.
 */
export function toApps(d: ConsoleData, now: number): AppCard[] {
  const config = d.raw?.config ?? null
  const configApps = Array.isArray(config?.apps) ? config.apps.filter(a => a && APP_NAME.test(String(a.name))) : []
  const ids = [...new Set([
    ...configApps.map(a => a.name),
    ...[...d.items, ...d.merged ?? [], ...d.needs.map(n => ({ app: n.app ?? null }))].map(x => x.app).filter((a): a is string => !!a && APP_NAME.test(a)),
  ])]
  const known = new Set(ids)
  const byId = new Map(configApps.map(a => [a.name, a]))

  // Links go both ways: an app that names another shares context with it, and the other with it.
  const links = new Map(ids.map(id => [id, new Set<string>()]))
  for (const id of ids) {
    const a = byId.get(id)
    for (const r of a ? displayOf(a).related : []) {
      if (r === id || !known.has(r)) continue
      links.get(id)!.add(r)
      links.get(r)!.add(id)
    }
  }

  const needsWhy = d.unavailable?.['needs-you']
  // The Inbox's groups, built once; each app's "for you" is its share of them (as `needSplit` counts it).
  const groups = needsWhy ? null : toInboxGroups(d, null)
  const liveStep = d.raw?.liveStep ?? null
  // A full merged list whose oldest row is still in the week may have left out older merges of the week.
  const doneFloor = !!d.merged && d.merged.length >= MERGED_CAP && d.merged.every(i => now - time(i.updatedAt) <= WEEK_MS)

  return ids.map((id, at): AppCard => {
    const a = byId.get(id)
    const { color } = a ? displayOf(a) : { color: null }
    const items = d.items.filter(i => i.app === id)
    const merged = d.merged?.filter(i => i.app === id) ?? null
    const failedNeeds = needsWhy ? null : d.needs.filter(n => n.app === id && (n.kind === 'failed-run' || n.kind === 'failed-triage'))
    // Running: its run says so (runState), or it is the step running now; an item's own state stays `running`
    // while its run waits (on CI, say), so that alone is not enough.
    const running = items.filter(i => i.run === 'running' || i.key === liveStep?.key)
    // What needs the person in this app: the pill's and the badge's count (`needSplit`), never its failed rows.
    const mine = groups ? appSplit(groups, id).need : null
    const counts = {
      forYou: mine,
      running: running.length,
      done7d: merged ? merged.filter(i => !i.takenBackBy && now - time(i.updatedAt) <= WEEK_MS).length : null,
      failed: failedNeeds?.length ?? null,
    }

    const stepItem = liveStep ? items.find(i => i.key === liveStep.key) : undefined
    const busy = stepItem ?? [...running].sort((x, y) => (time(y.updatedAt) || 0) - (time(x.updatedAt) || 0))[0]
    const failure = failedNeeds?.[0]
    const live: LiveLine = busy
      ? {
        kind: 'step', live: !!stepItem,
        text: `${stepItem && liveStep ? KIND_WORD[liveStep.kind] ?? liveStep.kind : STEP_WORD[busy.progress?.step ?? ''] ?? 'Running'} · ${title(busy)}`,
        step: stepOf(busy), percent: busy.progress?.percent ?? null,
      }
      : failure
        ? { kind: 'failed', text: failedLine(failure) }
        : { kind: 'quiet', text: mine === null ? 'Nothing running' : `Nothing running · ${mine} waiting on you` }

    const state: AppState = busy ? 'running' : counts.failed ? 'failed' : counts.forYou ? 'needs-you' : 'idle'
    const changed = [...items, ...merged ?? []].map(i => i.updatedAt).filter((t): t is string => !Number.isNaN(time(t)))
      .sort((x, y) => time(y) - time(x))[0] ?? null

    return {
      id, repo: a ? repoOf(a) : null, color: color ?? PALETTE[at % PALETTE.length],
      related: ids.filter(o => links.get(id)!.has(o)), state, counts, doneFloor, live, changedAt: changed,
    }
  })
}

/** The other apps to keep lit while `hovered` is: itself and the apps it shares context with. */
export function litWith(apps: readonly AppCard[], hovered: string | null): Set<string> | null {
  if (!hovered) return null
  const a = apps.find(x => x.id === hovered)
  return new Set([hovered, ...a?.related ?? []])
}

/** Each pair of apps that share context, once. */
export function contextPairs(apps: readonly AppCard[]): [string, string][] {
  const seen = new Set<string>()
  const out: [string, string][] = []
  for (const a of apps) {
    for (const r of a.related) {
      const k = [a.id, r].sort().join('\n')
      if (seen.has(k)) continue
      seen.add(k)
      out.push([a.id, r])
    }
  }
  return out
}

/* ---------- graph layout ---------- */

export interface Point { x: number; y: number }

/** Where each app's node sits in the graph view: on an ellipse round the board's centre, the first at the top. */
export function graphLayout(ids: readonly string[], width: number, height: number): { hub: Point; nodes: Record<string, Point> } {
  const cx = width / 2, cy = height / 2
  const rx = Math.min(width * 0.36, 420), ry = height * 0.32
  const n = Math.max(ids.length, 1)
  const nodes: Record<string, Point> = {}
  ids.forEach((id, i) => {
    const t = -Math.PI / 2 + (i + 0.5) * 2 * Math.PI / n
    nodes[id] = { x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) }
  })
  return { hub: { x: cx, y: cy }, nodes }
}

/** A curved edge from `p` to `q`, bowed away from the hub; `mid` is where its label sits and `length` a bound for the draw-in. */
export function edgePath(p: Point, q: Point, hub: Point): { d: string; mid: Point; length: number } {
  const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2
  const dx = q.x - p.x, dy = q.y - p.y
  const length = Math.hypot(dx, dy)
  if (length === 0) return { d: `M${p.x},${p.y}`, mid: p, length: 0 }
  // The control point sits 70 px off the chord's middle, on the side away from the hub.
  let ox = -dy / length * 70, oy = dx / length * 70
  if ((mx + ox - hub.x) ** 2 + (my + oy - hub.y) ** 2 < (mx - ox - hub.x) ** 2 + (my - oy - hub.y) ** 2) { ox = -ox; oy = -oy }
  const c = { x: mx + ox, y: my + oy }
  return { d: `M${p.x},${p.y} Q${c.x},${c.y} ${q.x},${q.y}`, mid: { x: (p.x + 2 * c.x + q.x) / 4, y: (p.y + 2 * c.y + q.y) / 4 }, length: length * 1.3 }
}

/* ---------- adding an app ---------- */

/** The commands and texts of the add-an-app dialog, with a placeholder repo; copy buttons copy exactly these. */
export function addAppTexts(sample: { repo: string; id: string; color: ColorName; related: string | null }) {
  const { repo, id, color, related } = sample
  return {
    prompt: [
      `Add the GitHub repo ${repo} to my software factory as a new app.`,
      `Use the factory MCP tool onboard (or factory onboard), with the name ${id}.`,
      'Give it a colour, and link it to any related app so they share context.',
      "This proposes the onboarding: tell me the request key and stop. I accept the estimate; don't accept it for me.",
    ].join('\n'),
    cli: `factory onboard https://github.com/${repo} --name ${id} --color ${color}${related ? ` --related ${related}` : ''}`,
    mcp: JSON.stringify({ repo: `https://github.com/${repo}`, name: id, display: { color }, ...related ? { related: [related] } : {} }, null, 2),
    yaml: [
      '# .factory/factory.yaml',
      'apps:',
      `  ${id}:`,
      `    repo: github.com/${repo}`,
      `    display: { color: ${color} }`,
      `    related: [${related ?? ''}]${related ? '   # shares context' : ''}`,
    ].join('\n'),
    refresh: 'factory config --refresh',
  }
}

/** What the page says when the factory refuses the console's sync (its door does not hold it yet). */
export const SYNC_REFUSED = 'Sync needs a newer factory; run factory config --refresh'
