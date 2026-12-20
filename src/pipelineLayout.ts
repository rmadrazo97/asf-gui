// The Pipeline diagram's layout (the approved mock's): ELK layered, top to bottom, one flat graph with no compound
// nodes, nodes and edges in model order (the groups' order, then file order). Group boxes are drawn around their
// members after layout (a box that would take in another shown group's stage is left out, and its stages are tagged
// with the group's name instead), and edges follow ELK's orthogonal sections. ELK (elkjs, EPL-2.0) is loaded on first
// use and runs in a web worker (elkjs's own elk-worker script, emitted by Vite as a file), so a big blueprint does not
// block the page; where there is no Worker (tests) or the worker fails, the bundled build runs in the page instead.
// elkjs is pinned at 0.9.3, the version the approved mock was laid out with: 0.12 places the event-run stages
// differently.
import type { ELK as Elk, ElkNode } from 'elkjs/lib/elk-api'
import {
  graphOf, groupBox, nodeSize, type Box, type Graph, type GraphEdge, type GraphNode, type Pipeline, type Point, type Shown, type StageGroup,
} from './pipeline.ts'

export const ELK_OPTIONS: Readonly<Record<string, string>> = {
  'elk.algorithm': 'layered', 'elk.direction': 'DOWN',
  'elk.layered.spacing.nodeNodeBetweenLayers': '56', 'elk.spacing.nodeNode': '40',
  'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
  'elk.layered.cycleBreaking.strategy': 'MODEL_ORDER', 'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
  'elk.layered.crossingMinimization.forceNodeModelOrder': 'true',
  'elk.edgeRouting': 'ORTHOGONAL', 'elk.layered.spacing.edgeNodeBetweenLayers': '24',
  'elk.spacing.edgeNode': '20', 'elk.spacing.edgeEdge': '12', 'elk.separateConnectedComponents': 'false',
}

let elkOnce: Promise<Elk> | null = null
let inPage: Promise<Elk> | null = null
let worker: { elk: Elk; w: Worker } | null = null
/** The in-flight worker layouts: each settles through the page's ELK at once when the worker fails. */
const inFlight = new Set<(e: Error) => void>()
/** ELK in the page: the bundled build, a lazy chunk. */
const loadInPage = (): Promise<Elk> => (inPage ??= import('elkjs/lib/elk.bundled.js').then(m => new m.default()))

/** The worker is gone (it failed to load, errored or timed out): later layouts run in the page, pending ones at once. */
function dropWorker(why: Error) {
  if (!worker) return
  const { w } = worker
  worker = null
  elkOnce = loadInPage()
  w.terminate()
  for (const fail of [...inFlight]) fail(why)
}

/** One ELK for the page, loaded the first time a diagram is laid out: in a worker where the browser has one. */
export function loadElk(): Promise<Elk> {
  elkOnce ??= typeof Worker === 'undefined' ? loadInPage()
    : Promise.all([import('elkjs/lib/elk-api.js'), import('elkjs/lib/elk-worker.min.js?url')])
      .then(([api, url]) => {
        // The worker is made here, not by elk-api, so a script that fails to load or a message that cannot be read
        // rejects the pending layouts now rather than after the timeout.
        const w = new Worker(url.default)
        const gone = (e: Event) => dropWorker(new Error(`ELK worker ${e.type}`))
        w.addEventListener('error', gone)
        w.addEventListener('messageerror', gone)
        const elk = new api.default({ workerUrl: url.default, workerFactory: () => w })
        worker = { elk, w }
        return elk
      })
      .catch(() => loadInPage())
  return elkOnce
}

/** How long a layout may take in the worker before the page lays it out itself. */
export const WORKER_TIMEOUT_MS = 20_000

/** Lays out on the shared ELK; a worker that fails or does not answer in time is dropped for the page's ELK. */
async function runShared(root: ElkNode): Promise<ElkNode> {
  const engine = await loadElk()
  if (!worker || worker.elk !== engine) return engine.layout(root)
  let timer: ReturnType<typeof setTimeout> | undefined
  let fail: ((e: Error) => void) | undefined
  try {
    return await Promise.race([
      engine.layout(root),
      new Promise<never>((_, no) => {
        fail = no
        inFlight.add(no)
        timer = setTimeout(() => no(new Error('ELK worker timed out')), WORKER_TIMEOUT_MS)
      }),
    ])
  } catch (e) {
    dropWorker(e instanceof Error ? e : new Error(String(e)))
    return (await loadInPage()).layout(root)
  } finally {
    clearTimeout(timer)
    if (fail) inFlight.delete(fail)
  }
}

/** A laid-out node; `tag` names its group when the group's box is left out. */
export interface PlacedNode { node: GraphNode; box: Box; tag?: string }
export interface PlacedEdge extends GraphEdge { points: Point[] | null }
export interface PlacedGroup { id: string; label: string; box: Box }
export interface Layout { graph: Graph; nodes: PlacedNode[]; edges: PlacedEdge[]; groups: PlacedGroup[] }

/** Whether two boxes share any area. */
export const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

const finite = (b: Box) => [b.x, b.y, b.width, b.height].every(Number.isFinite)

/** Lays out what `graphOf` draws for the groups shown. */
export async function layoutPipeline(p: Pipeline, groups: readonly StageGroup[], shown: Shown, elk?: Elk): Promise<Layout> {
  const graph = graphOf(p, groups, shown)
  if (!graph.nodes.length) return { graph, nodes: [], edges: [], groups: [] }
  const root: ElkNode = {
    id: 'root', layoutOptions: { ...ELK_OPTIONS },
    children: graph.nodes.map(n => ({ id: n.id, ...nodeSize(n, p) })),
    edges: graph.edges.map(e => ({ id: e.id, sources: [e.from], targets: [e.to] })),
  }
  const r = elk ? await elk.layout(root) : await runShared(root)
  const pos = new Map<string, Box>()
  for (const c of r.children ?? []) pos.set(c.id, { x: c.x ?? 0, y: c.y ?? 0, width: c.width ?? 0, height: c.height ?? 0 })
  const route = new Map<string, Point[]>()
  for (const e of r.edges ?? []) {
    const s = e.sections?.[0]
    if (s) route.set(e.id, [s.startPoint, ...(s.bendPoints ?? []), s.endPoint].map(q => ({ x: q.x, y: q.y })))
  }
  const placed: PlacedGroup[] = []
  const tags = new Map<string, string>()
  const visible = groups.filter(g => shown[g.id])
  for (const g of visible) {
    const mine = new Set(g.stages.map(id => `s:${id}`))
    const box = groupBox([...mine].flatMap(id => pos.get(id) ?? []))
    if (!box) continue
    // Another shown group's stage inside this box would read as this group's: leave the box out, tag the stages.
    const others = visible.filter(o => o !== g).flatMap(o => o.stages.map(id => `s:${id}`)).filter(id => !mine.has(id))
    if (others.some(id => { const b = pos.get(id); return !!b && overlaps(box, b) })) for (const id of mine) { if (pos.has(id)) tags.set(id, g.label) }
    else placed.push({ id: g.id, label: g.label, box })
  }
  const nodes = graph.nodes.flatMap(node => {
    const box = pos.get(node.id)
    const tag = tags.get(node.id)
    return box && finite(box) ? [tag ? { node, box, tag } : { node, box }] : []
  })
  const edges = graph.edges.map(e => {
    const pts = route.get(e.id)
    return { ...e, points: pts && pts.length >= 2 && pts.every(q => Number.isFinite(q.x) && Number.isFinite(q.y)) ? pts : null }
  })
  return { graph, nodes, edges, groups: placed }
}
