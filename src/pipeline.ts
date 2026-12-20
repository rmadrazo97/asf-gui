// The Pipeline screen's pure rules (the approved Pipeline mock). The screen draws ANY blueprint an agent or a person
// can write in OFS, not only the core pack's: `toPipeline` reads the `pipeline` answer defensively (a missing name,
// description, worker or `to`; `to` as one string; an edge to a stage that does not exist; a missing or unknown start;
// stats left out; bad line ranges), and nothing below assumes the core stage ids for structure. The three groups are a
// presentation of the core ids only; every other stage is in "Other stages", in file order.
//
// Also here: which nodes and edges the diagram draws for the groups shown, the `when` keys in words, the stats as text
// (no stats is "not counted separately", never a made-up number), each node's height (ELK lays out the boxes it is
// given, so the drawn box must be that size), the group boxes, the rounded edge paths, and the YAML pane's lines.
import type { PipelineGate, PipelineOutcome, PipelineSource, PipelineStats, PipelineWorker } from './pipelineApi.ts'

/* ---------- the answer, read defensively ---------- */

export interface Edge { stage: string; when: string | null }
export interface Stage {
  id: string
  displayName: string
  description: string
  worker: string
  prompt: string | null
  compose: string[]
  gates: PipelineGate[]
  to: Edge[]
  lines: [number, number] | null
}
export interface Pipeline {
  source: PipelineSource | null
  yaml: string
  /** The file line `yaml` starts on (1 when not sent); stage `lines` are in file numbering. */
  firstLine: number
  truncated: boolean
  /** Only the first stages were sent. */
  stagesTruncated: boolean
  worker: string | null
  /** The start stage, when the blueprint names one that exists; null otherwise (see `notes`). */
  start: string | null
  /** In file order, ids unique (a repeated id keeps its first stage); never a stage named `end`. */
  stages: Stage[]
  workers: Record<string, PipelineWorker>
  /** Only valid stats, `includes` always set; a stage missing here is not counted on its own. No prototype. */
  stats: Record<string, PipelineStats & { includes: string[] }>
  /** What could not be drawn as written, in words, for the screen to say. */
  notes: string[]
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
const nat = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
/** The engine's terminal stage name in `to`. */
export const END = 'end'
/** The most stages the read sends. */
export const PIPELINE_STAGES_MAX = 200
const OUTCOMES: readonly PipelineOutcome[] = ['passed', 'failed', 'waiting', 'running']

function toEdges(v: unknown): Edge[] {
  if (typeof v === 'string') return v.trim() ? [{ stage: v.trim(), when: null }] : []
  if (!Array.isArray(v)) return []
  return v.flatMap((e): Edge[] => {
    if (typeof e === 'string') return e.trim() ? [{ stage: e.trim(), when: null }] : []
    if (!isObj(e) || !str(e.stage)) return []
    return [{ stage: (e.stage as string).trim(), when: str(e.when) }]
  })
}

function toLines(v: unknown): [number, number] | null {
  if (!Array.isArray(v) || v.length !== 2) return null
  const [a, b] = v
  return Number.isInteger(a) && Number.isInteger(b) && a >= 1 && b >= a ? [a, b] : null
}

function toStats(v: unknown): (PipelineStats & { includes: string[] }) | null {
  if (!isObj(v)) return null
  const steps30d = nat(v.steps30d), live = nat(v.live)
  if (steps30d === null || live === null) return null
  const medianMs = nat(v.medianMs)
  const recent = Array.isArray(v.recent) ? v.recent.filter((o): o is PipelineOutcome => OUTCOMES.includes(o as PipelineOutcome)) : []
  const includes = Array.isArray(v.includes) ? v.includes.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : []
  return { steps30d, live, medianMs, recent, includes, ...(typeof v.wait === 'boolean' ? { wait: v.wait } : {}) }
}

/** The `pipeline` answer as the screen draws it. Never throws; a stage needs only an id. */
export function toPipeline(raw: unknown): Pipeline {
  const r = isObj(raw) ? raw : {}
  const notes: string[] = []
  const stagesTruncated = r.stagesTruncated === true
  if (stagesTruncated) notes.push(`Only the first ${PIPELINE_STAGES_MAX} stages are drawn.`)
  // Stages: the contract's array, or a YAML-like map of id to stage.
  const list: unknown[] = Array.isArray(r.stages) ? r.stages
    : isObj(r.stages) ? Object.entries(r.stages).map(([id, s]) => (isObj(s) ? { id, ...s } : { id })) : []
  const seen = new Set<string>()
  const stages: Stage[] = []
  for (const s of list) {
    if (!isObj(s)) continue
    const id = str(s.id)?.trim()
    if (!id) continue
    if (id === END) { notes.push('A stage named "end" is the End of the diagram, so it is not drawn as a stage.'); continue }
    if (seen.has(id)) { notes.push(`Stage ${id} is defined twice; the first is drawn.`); continue }
    seen.add(id)
    const gates = Array.isArray(s.gates) ? s.gates.flatMap((g): PipelineGate[] => isObj(g) && str(g.id)
      ? [{ id: g.id as string, when: str(g.when) ?? '', prompt: str(g.prompt) ?? '', outputs: str(g.outputs) }] : []) : []
    stages.push({
      id, displayName: str(s.displayName) ?? id, description: str(s.description) ?? '', worker: str(s.worker) ?? '',
      prompt: str(s.prompt), compose: Array.isArray(s.compose) ? s.compose.filter((c): c is string => typeof c === 'string') : [],
      gates, to: toEdges(s.to), lines: toLines(s.lines),
    })
  }
  const ids = new Set(stages.map(s => s.id))
  for (const s of stages) for (const e of s.to) if (e.stage !== END && !ids.has(e.stage)) notes.push(`${s.displayName} goes to ${e.stage}, which is not a stage of this blueprint.`)
  const startRaw = str(r.start)?.trim() ?? null
  const start = startRaw && ids.has(startRaw) ? startRaw : null
  if (stages.length && !startRaw) notes.push('The blueprint names no start stage, so no request edge is drawn.')
  else if (startRaw && !start) notes.push(`The start stage ${startRaw} is not a stage of this blueprint.`)
  // Keyed by stage ids, which may be any name (`constructor`, `__proto__`): no prototype, so no inherited entry.
  const stats: Record<string, PipelineStats & { includes: string[] }> = Object.create(null)
  if (isObj(r.stats)) for (const [k, v] of Object.entries(r.stats)) { const st = toStats(v); if (st) stats[k] = st }
  const workers: Record<string, PipelineWorker> = Object.create(null)
  if (isObj(r.workers)) for (const [k, w] of Object.entries(r.workers)) {
    if (isObj(w)) workers[k] = { description: str(w.description), role: str(w.role), agentRef: str(w.agentRef) }
  }
  const src = isObj(r.source) && str(r.source.path)
    ? { path: r.source.path as string, repo: str(r.source.repo), ref: str(r.source.ref) ?? '', url: str(r.source.url) } : null
  return {
    source: src, yaml: typeof r.yaml === 'string' ? r.yaml : '',
    firstLine: Number.isInteger(r.firstLine) && (r.firstLine as number) >= 1 ? r.firstLine as number : 1,
    truncated: r.truncated === true, stagesTruncated, worker: str(r.worker),
    start, stages, workers, stats, notes: [...new Set(notes)],
  }
}

/* ---------- groups ---------- */

export interface StageGroup { id: string; label: string; stages: string[]; on: boolean }

/** The UI's groups of the core pack's ids, as in the mock: request runs shown, event runs and one-step runs hidden at first. */
export const GROUPS: readonly StageGroup[] = [
  { id: 'g-req', label: 'Request runs', stages: ['triage', 'spec', 'build', 'verify', 'fix', 'conflict-fix', 'merge', 'review'], on: true },
  { id: 'g-evt', label: 'Event runs', stages: ['event-build', 'event-fix', 'event-conflict-fix'], on: false },
  { id: 'g-oth', label: 'One-step runs', stages: ['ask', 'session', 'onboard', 'context-review'], on: false },
]
/** Every stage no group above names, in file order; shown at first, since nothing else would show it. */
export const OTHER_GROUP = { id: 'g-more', label: 'Other stages' } as const

/**
 * The groups for this blueprint: each core group keeps only the stages the blueprint has (in the table's order, which
 * is ELK's model order), empty groups are dropped, and every other stage is in "Other stages", in file order.
 */
export function groupsFor(stages: readonly Pick<Stage, 'id'>[]): StageGroup[] {
  const ids = new Set(stages.map(s => s.id))
  const out = GROUPS.map(g => ({ ...g, stages: g.stages.filter(s => ids.has(s)) })).filter(g => g.stages.length)
  const named = new Set(GROUPS.flatMap(g => g.stages))
  const rest = stages.map(s => s.id).filter(id => !named.has(id))
  if (rest.length) out.push({ ...OTHER_GROUP, stages: rest, on: true })
  return out
}

export type Shown = Readonly<Record<string, boolean>>
export const initialShown = (groups: readonly StageGroup[]): Record<string, boolean> =>
  Object.fromEntries(groups.map(g => [g.id, g.on]))

/** The group a stage is in, to turn it on when the panel picks a stage that is hidden. */
export const groupOf = (groups: readonly StageGroup[], id: string): StageGroup | undefined => groups.find(g => g.stages.includes(id))

/* ---------- when-keys in words ---------- */

/** The `asf:` predicate keys, in words (the mock's table). */
export const PLAIN: Readonly<Record<string, string>> = {
  declined: 'Declined', 'change-requested': 'Change requested', 'route-spec-or-program': 'Needs a spec', 'route-direct-or-brief': 'Brief is enough',
  'questions-asked': 'Questions asked', 'route-program': 'A program', 'spec-settled': 'Spec settled', 'pull-request-merged-or-closed': 'PR merged or closed',
  'event-run-conflict-steps-left': 'Conflict (event run)', 'conflict-steps-left': 'Conflict with base', 'event-run-checks-failed-fix-steps-left': 'Checks failed (event run)',
  'checks-failed-fix-steps-left': 'Checks failed', 'checks-failed-no-fix-steps-left': 'Checks failed, no fixes left', 'checks-passed': 'Checks passed',
  'event-run-review-asked-fixes-fix-steps-left': 'Review asked fixes (event run)', 'review-asked-fixes-fix-steps-left': 'Review asked fixes', 'review-done': 'Review done',
  'head-moved': 'New commits pushed', 'event-run-change-requested-fix-steps-left': 'Changes requested (event run)', 'change-requested-fix-steps-left': 'Changes requested',
  'change-requested-no-fix-steps-left': 'Changes requested, no fixes left', 'review-agent-on': 'Review agent is on', 'service-merged': 'Merged by the factory',
  'no-standing-accept-rule': 'No standing rule accepts it', 'criteria-changed': 'Acceptance criteria changed', 'merge-tier-needs-human': 'Merge tier needs a person',
}

/** A `when` key in words: the table's for `asf:` keys, else the key without `asf:` and hyphens ("asf:new-thing" → "New thing"). */
export function words(when: string | null | undefined): string {
  const raw = (when ?? '').trim()
  const k = raw.replace(/^asf:/, '')
  if (raw.startsWith('asf:') && Object.hasOwn(PLAIN, k)) return PLAIN[k]
  const plain = k.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()
  return plain ? plain[0].toUpperCase() + plain.slice(1) : ''
}
/** An edge's condition in words; an edge with no `when` is always taken. */
export const whenText = (when: string | null): string => (when === null ? 'always' : words(when) || 'always')

/** The service merges: the one exit to End drawn from a stage that has other edges. */
export const SERVICE_MERGED = 'asf:service-merged'

/* ---------- the graph drawn ---------- */

/** Node ids are prefixed, so a stage may be called anything (even `start`). */
export const START_NODE = 't:start'
export const END_NODE = 't:end'
export const stageNode = (id: string) => `s:${id}`
export const unknownNode = (id: string) => `u:${id}`
/** The stage id of a stage node's id; null for the terminals and unknown markers. */
export const stageOf = (nodeId: string): string | null => (nodeId.startsWith('s:') ? nodeId.slice(2) : null)

export type GraphNode =
  | { id: string; kind: 'stage'; stage: string }
  | { id: string; kind: 'start' | 'end' }
  /** A `to` naming a stage the blueprint does not have: drawn as "unknown: <id>". */
  | { id: string; kind: 'unknown'; target: string }

export interface GraphEdge {
  id: string
  from: string
  to: string
  /** Each `when` folded into this edge, in file order; null is "always", `start` the request's own edge. */
  when: (string | null)[]
}
export interface Graph { nodes: GraphNode[]; edges: GraphEdge[] }

/**
 * What the diagram draws for the groups shown. A stage's self-loop is a chip on its node, not an edge. An edge to a
 * hidden stage is left out; one to a stage that does not exist goes to an "unknown" marker. Of the exits to End, only
 * `service-merged` is drawn, unless every exit of the stage goes to End (a one-step run): those are drawn. Edges
 * between the same two nodes are folded into one. End is drawn when an edge reaches it.
 */
export function graphOf(p: Pick<Pipeline, 'stages' | 'start'>, groups: readonly StageGroup[], shown: Shown): Graph {
  const byId = new Map(p.stages.map(s => [s.id, s]))
  const stages = [...new Set(groups.filter(g => shown[g.id]).flatMap(g => g.stages))].filter(id => byId.has(id))
  const V = new Set(stages)
  const agg = new Map<string, GraphEdge>()
  const unknown: string[] = []
  const add = (from: string, to: string, when: string | null) => {
    // JSON of the pair: no stage name can make two pairs one id (`a>b` + `c` vs `a` + `b>c`).
    const id = edgeId(from, to)
    const e = agg.get(id)
    if (e) e.when.push(when)
    else agg.set(id, { id, from, to, when: [when] })
  }
  const hasStart = !!p.start && V.has(p.start)
  if (hasStart) add(START_NODE, stageNode(p.start!), 'start')
  let hasEnd = false
  for (const id of stages) {
    const out = byId.get(id)!.to.filter(e => e.stage !== id)
    const onlyEnd = out.every(e => e.stage === END)
    for (const e of out) {
      if (e.stage === END) {
        if (onlyEnd || e.when === SERVICE_MERGED) { add(stageNode(id), END_NODE, e.when); hasEnd = true }
      } else if (V.has(e.stage)) add(stageNode(id), stageNode(e.stage), e.when)
      else if (!byId.has(e.stage)) {
        if (!unknown.includes(e.stage)) unknown.push(e.stage)
        add(stageNode(id), unknownNode(e.stage), e.when)
      }
    }
  }
  const nodes: GraphNode[] = [
    ...(hasStart ? [{ id: START_NODE, kind: 'start' as const }] : []),
    ...stages.map(stage => ({ id: stageNode(stage), kind: 'stage' as const, stage })),
    ...unknown.map(target => ({ id: unknownNode(target), kind: 'unknown' as const, target })),
    ...(hasEnd ? [{ id: END_NODE, kind: 'end' as const }] : []),
  ]
  return { nodes, edges: [...agg.values()] }
}

/** An edge's label: its conditions in words, joined; the request's own edge and a `when`-less one read "always". */
export const edgeLabel = (e: Pick<GraphEdge, 'when'>): string =>
  e.when.filter(w => w !== 'start').map(whenText).join(' · ') || 'always'

/** One drawn edge's id. */
export const edgeId = (from: string, to: string): string => JSON.stringify([from, to])

/** The stage's edges to itself (shown as a chip on its node). */
export const selfLoops = (s: Pick<Stage, 'id' | 'to'>) => s.to.filter(e => e.stage === s.id)

export interface Incoming { from: string | null; when: string | null }
/** Where a stage is entered from, over the whole blueprint (hidden groups too): the request (`from: null`) first, then file order. */
export function comesFrom(p: Pick<Pipeline, 'stages' | 'start'>, id: string): Incoming[] {
  const into: Incoming[] = p.stages.flatMap(s => s.id === id ? [] : s.to.filter(e => e.stage === id).map(e => ({ from: s.id, when: e.when })))
  return p.start === id ? [{ from: null, when: null }, ...into] : into
}

/** The node ids near the selected node (itself and its drawn neighbours); the rest is dimmed. */
export function nearOf(g: Graph, sel: string | null): Set<string> | null {
  if (!sel) return null
  const s = new Set([sel])
  for (const e of g.edges) {
    if (e.from === sel) s.add(e.to)
    if (e.to === sel) s.add(e.from)
  }
  return s
}

/* ---------- stats ---------- */

/** A duration as the mock writes it: "40 s", "6 min", "2 h", "3 d"; null (nothing finished) is "–". */
export function duration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '–'
  const s = Math.round(ms / 1000)
  if (s < 60) return `${Math.max(s, ms > 0 ? 1 : 0)} s`
  const m = Math.round(ms / 60_000)
  if (m < 60) return `${m} min`
  const h = Math.round(ms / 3_600_000)
  if (h < 24) return `${h} h`
  return `${Math.round(ms / 86_400_000)} d`
}

export const NOT_COUNTED = 'not counted separately'

/**
 * A wait, not a step (the core pack's `merge`, the review wait): the factory counts no steps there, only the runs
 * waiting now. The read's `wait` says so; a factory that does not send it is read from the stats: no steps, no
 * outcomes and no median, with runs here now.
 */
export const isWait = (st: PipelineStats | null | undefined): boolean =>
  !!st && (typeof st.wait === 'boolean' ? st.wait : st.steps30d === 0 && st.recent.length === 0 && st.medianMs === null && st.live > 0)

/** A stage's stats, or null: read as an own entry only, so a stage named `constructor` or `__proto__` is safe. */
export const statsOf = (p: Pick<Pipeline, 'stats'>, id: string): (PipelineStats & { includes: string[] }) | null =>
  Object.hasOwn(p.stats, id) ? p.stats[id] : null

/** The stage whose steps include this one's (its `includes` names it), if any. */
export function countedWith(p: Pick<Pipeline, 'stages' | 'stats'>, id: string): Stage | undefined {
  return p.stages.find(s => s.id !== id && !!statsOf(p, s.id)?.includes.includes(id))
}

/** Why a stage has no figures, in words for its node: "counted with Verify", else "not counted separately". */
export function uncountedText(p: Pick<Pipeline, 'stages' | 'stats'>, id: string): string {
  const other = countedWith(p, id)
  return other ? `counted with ${other.displayName}` : NOT_COUNTED
}

/** The stages whose steps a stage's figures include, by name ("Review agent"). */
export function includedNames(p: Pick<Pipeline, 'stages' | 'stats'>, id: string): string[] {
  return (statsOf(p, id)?.includes ?? []).map(x => p.stages.find(s => s.id === x)?.displayName ?? x)
}

/** What a node's corner says: runs waiting at a wait, else runs here now, else the 30-day count; null when not counted. */
export function nodeCount(st: PipelineStats | null | undefined): { text: string; live: boolean } | null {
  if (!st) return null
  if (isWait(st)) return { text: `${st.live} waiting`, live: st.live > 0 }
  return st.live > 0 ? { text: `${st.live} now`, live: true } : { text: `${st.steps30d} in 30d`, live: false }
}

/** Whether any stage's recent outcomes hold `waiting` (the legend shows that colour only then). */
export const anyWaiting = (p: Pick<Pipeline, 'stats'>): boolean => Object.values(p.stats).some(st => st.recent.includes('waiting'))

/** The factory's 503: no blueprint it can read, or the counts it cannot read; its own message is not shown as is. */
export const unavailableText = (message: string | null): string => (message && /step stats/.test(message)
  ? "The factory could not read this app's step counts. Try again in a moment."
  : 'The factory could not read its blueprint, so there is no pipeline to show.')

/** The panel's three figures; null when the stage is not counted separately. */
export function statFigures(st: PipelineStats | null | undefined): { steps: string; live: string; median: string } | null {
  if (!st) return null
  return { steps: String(st.steps30d), live: String(st.live), median: duration(st.medianMs) }
}

/** The last outcomes as squares, at most 12, oldest first. */
export const squares = (st: PipelineStats | null | undefined): PipelineOutcome[] => (st ? st.recent.slice(-12) : [])

export const OUTCOME_WORD: Readonly<Record<PipelineOutcome, string>> = {
  passed: 'passed', failed: 'failed', waiting: 'waiting on a person', running: 'running',
}

/* ---------- node sizes: the drawn box is exactly the box ELK lays out ---------- */

export const NODE_W = 236
export const TERM_W = 150
export const TERM_H = 40
/** Padding top and bottom, the name row, the worker row; then the self-loop row and the squares (or "not counted") row. */
export const ROW = { pad: 10, head: 20, worker: 21, loop: 21, foot: 18 } as const

/** A stage node's height: the self-loop chip and the squares, or the "not counted" line, each add a row. */
export function nodeHeight(s: Pick<Stage, 'id' | 'to'>, st: PipelineStats | null | undefined): number {
  const foot = st ? st.recent.length > 0 : true
  return ROW.pad * 2 + ROW.head + ROW.worker + (selfLoops(s).length ? ROW.loop : 0) + (foot ? ROW.foot : 0)
}

/** A node's laid-out size. */
export function nodeSize(n: GraphNode, p: Pick<Pipeline, 'stages' | 'stats'>): { width: number; height: number } {
  if (n.kind !== 'stage') return { width: TERM_W, height: TERM_H }
  const s = p.stages.find(x => x.id === n.stage)!
  return { width: NODE_W, height: nodeHeight(s, statsOf(p, n.stage)) }
}

/** Everything the layout depends on, as one string: a new read with the same shape keeps the view (no re-fit). */
export function layoutKey(p: Pick<Pipeline, 'stages' | 'stats'>, g: Graph): string {
  return JSON.stringify([g.nodes.map(n => [n.id, nodeSize(n, p).height]), g.edges.map(e => [e.id, e.when])])
}

export interface Box { x: number; y: number; width: number; height: number }
/** A group's box around its members once laid out: 20 px each side, 30 above for the label, 20 below. */
export function groupBox(members: readonly Box[]): Box | null {
  if (!members.length) return null
  const x0 = Math.min(...members.map(m => m.x)) - 20
  const y0 = Math.min(...members.map(m => m.y)) - 30
  const x1 = Math.max(...members.map(m => m.x + m.width)) + 20
  const y1 = Math.max(...members.map(m => m.y + m.height)) + 20
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

export interface Point { x: number; y: number }
/** An orthogonal route as an SVG path with rounded corners (radius r, less on short legs). */
export function roundedPath(pts: readonly Point[], r = 9): string {
  if (!pts.length) return ''
  let d = `M${pts[0].x},${pts[0].y}`
  const toward = (p: Point, q: Point, k: number): Point => {
    const L = Math.hypot(q.x - p.x, q.y - p.y) || 1
    return { x: p.x + (q.x - p.x) / L * k, y: p.y + (q.y - p.y) / L * k }
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1]
    const d1 = Math.min(r, Math.hypot(b.x - a.x, b.y - a.y) / 2)
    const d2 = Math.min(r, Math.hypot(c.x - b.x, c.y - b.y) / 2)
    const p1 = toward(b, a, d1), p2 = toward(b, c, d2)
    d += ` L${p1.x},${p1.y} Q${b.x},${b.y} ${p2.x},${p2.y}`
  }
  const z = pts[pts.length - 1]
  return pts.length > 1 ? `${d} L${z.x},${z.y}` : d
}
/** Where an edge's label goes: the middle of its longest leg. */
export function labelPoint(pts: readonly Point[]): Point {
  let best = -1, bi = 0
  for (let i = 0; i < pts.length - 1; i++) {
    const L = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y)
    if (L > best) { best = L; bi = i }
  }
  const a = pts[bi] ?? { x: 0, y: 0 }, b = pts[bi + 1] ?? a
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

/* ---------- the YAML pane ---------- */

/** The YAML as lines (a final newline makes no empty last line). */
export const yamlLines = (yaml: string): string[] => {
  if (!yaml) return []
  const lines = yaml.replace(/\r\n?/g, '\n').split('\n')
  return lines.length > 1 && lines.at(-1) === '' ? lines.slice(0, -1) : lines
}

/**
 * A stage's inclusive range in file lines, clamped to the text shown (file lines `first` to `first + total - 1`); null
 * when the read gave none or it starts outside the text.
 */
export function stageRange(lines: [number, number] | null, total: number, first = 1): [number, number] | null {
  if (!lines) return null
  const [a, b] = lines
  const last = first + total - 1
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < first || a > last || b < a) return null
  return [a, Math.min(b, last)]
}

/** The stage that starts on each file line, for the YAML pane's clickable lines. */
export function stageStarts(stages: readonly Pick<Stage, 'id' | 'lines'>[], total: number, first = 1): Map<number, string> {
  const m = new Map<number, string>()
  for (const s of stages) {
    const r = stageRange(s.lines, total, first)
    if (r && !m.has(r[0])) m.set(r[0], s.id)
  }
  return m
}

export type Tok = { t: 'k' | 'c' | 's' | 'p'; v: string }
/** One YAML line as coloured parts: a comment line, else the leading key and the double-quoted strings. Text only. */
export function yamlTokens(line: string): Tok[] {
  if (/^\s*#/.test(line)) return [{ t: 'c', v: line }]
  const out: Tok[] = []
  const push = (t: Tok['t'], v: string) => { if (v) out.push({ t, v }) }
  let rest = line
  const key = /^(\s*-?\s*)([A-Za-z0-9_-]+)(:)/.exec(rest)
  if (key) { push('p', key[1]); push('k', key[2]); push('p', key[3]); rest = rest.slice(key[0].length) }
  for (const part of rest.split(/("[^"]*")/)) push(part.length > 1 && part.startsWith('"') && part.endsWith('"') ? 's' : 'p', part)
  return out
}

/* ---------- the source ---------- */

/** The key the stage sits under in the source file: `blueprint.stages.<id>` in factory.yaml, `stages.<id>` in a pack file. */
export const stageKey = (path: string, id: string): string => (/(^|\/)factory\.ya?ml$/.test(path) ? `blueprint.stages.${id}` : `stages.${id}`)
export const shortRef = (ref: string): string => (/^[0-9a-f]{7,64}$/.test(ref) ? ref.slice(0, 7) : ref)

/* ---------- look ---------- */

/** A hue per core worker for the node's icon (the mock's); any other worker is neutral slate. */
export const WORKER_COLOR: Readonly<Record<string, string>> = {
  triage: '#0ea5e9', spec: '#8b5cf6', implement: '#ec4899', verify: '#16a34a', review: '#f59e0b', foreman: '#64748b',
  sre: '#ef4444', answer: '#06b6d4', session: '#6366f1', onboard: '#14b8a6', curator: '#a855f7',
}
export const workerColor = (w: string): string => (Object.hasOwn(WORKER_COLOR, w) ? WORKER_COLOR[w] : '#64748b')
/** A gate's id in words ("approve-merge" → "approve merge"). */
export const gateWords = (id: string): string => id.replace(/-+/g, ' ')
