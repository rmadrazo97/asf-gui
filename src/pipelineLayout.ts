// The Pipeline diagram's layout (the approved mock's): ELK layered, top to bottom, one flat graph with no compound
// nodes, nodes and edges in model order (the groups' order, then file order). Group boxes are drawn around their
// members after layout, and edges follow ELK's orthogonal sections. ELK (elkjs, EPL-2.0) is loaded on first use from
// its bundled build, which runs in the page without a worker file, so Vite bundles it as one lazy chunk. elkjs is
// pinned at 0.9.3, the version the approved mock was laid out with: 0.12 places the event-run stages differently.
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
/** One ELK for the page, loaded the first time a diagram is laid out. */
export function loadElk(): Promise<Elk> {
  elkOnce ??= import('elkjs/lib/elk.bundled.js').then(m => new m.default())
  return elkOnce
}

export interface PlacedNode { node: GraphNode; box: Box }
export interface PlacedEdge extends GraphEdge { points: Point[] | null }
export interface PlacedGroup { id: string; label: string; box: Box }
export interface Layout { graph: Graph; nodes: PlacedNode[]; edges: PlacedEdge[]; groups: PlacedGroup[] }

const finite = (b: Box) => [b.x, b.y, b.width, b.height].every(Number.isFinite)

/** Lays out what `graphOf` draws for the groups shown. */
export async function layoutPipeline(p: Pipeline, groups: readonly StageGroup[], shown: Shown, elk?: Elk): Promise<Layout> {
  const graph = graphOf(p, groups, shown)
  if (!graph.nodes.length) return { graph, nodes: [], edges: [], groups: [] }
  const engine = elk ?? await loadElk()
  const root: ElkNode = {
    id: 'root', layoutOptions: { ...ELK_OPTIONS },
    children: graph.nodes.map(n => ({ id: n.id, ...nodeSize(n, p) })),
    edges: graph.edges.map(e => ({ id: e.id, sources: [e.from], targets: [e.to] })),
  }
  const r = await engine.layout(root)
  const pos = new Map<string, Box>()
  for (const c of r.children ?? []) pos.set(c.id, { x: c.x ?? 0, y: c.y ?? 0, width: c.width ?? 0, height: c.height ?? 0 })
  const route = new Map<string, Point[]>()
  for (const e of r.edges ?? []) {
    const s = e.sections?.[0]
    if (s) route.set(e.id, [s.startPoint, ...(s.bendPoints ?? []), s.endPoint].map(q => ({ x: q.x, y: q.y })))
  }
  const nodes = graph.nodes.flatMap(node => {
    const box = pos.get(node.id)
    return box && finite(box) ? [{ node, box }] : []
  })
  const edges = graph.edges.map(e => {
    const pts = route.get(e.id)
    return { ...e, points: pts && pts.length >= 2 && pts.every(q => Number.isFinite(q.x) && Number.isFinite(q.y)) ? pts : null }
  })
  const placed: PlacedGroup[] = groups.filter(g => shown[g.id]).flatMap(g => {
    const box = groupBox(g.stages.map(id => pos.get(`s:${id}`)).filter((b): b is Box => !!b))
    return box ? [{ id: g.id, label: g.label, box }] : []
  })
  return { graph, nodes, edges, groups: placed }
}
