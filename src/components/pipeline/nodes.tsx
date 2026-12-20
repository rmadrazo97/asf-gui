// The diagram's nodes and edge: a stage (name, worker, gate chips, self-loop chip, live or 30-day count, outcome
// squares or "not counted separately"), the Request and End terminals, an "unknown" marker for a `to` that names no
// stage, the group box, and the edge drawn from ELK's orthogonal route with rounded corners.
import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, Handle, Position, type EdgeProps, type Node, type NodeProps, type Edge } from '@xyflow/react'
import { BotIcon, CircleCheckIcon, PlayIcon, TriangleAlertIcon, UserIcon } from 'lucide-react'
import {
  gateWords, NODE_W, nodeCount, OUTCOME_WORD, roundedPath, labelPoint, selfLoops, squares, TERM_H, TERM_W, whenText,
  workerColor, type Point, type Stage,
} from '../../pipeline.ts'
import type { PipelineStats } from '../../pipelineApi.ts'

const hidden = { opacity: 0 } as const

/** `tag`: the stage's group, shown on the node when the group's box is left out (it would take in another group's stage). */
export type StageData = { stage: Stage; stats: PipelineStats | null; uncounted: string; height: number; sel: boolean; dim: boolean; tag?: string }
export type TermData = { kind: 'start' | 'end' | 'unknown'; label: string; dim: boolean }
export type GroupData = { label: string }
export type StageNodeT = Node<StageData, 'stage'>
export type TermNodeT = Node<TermData, 'term'>
export type GroupNodeT = Node<GroupData, 'plgroup'>
export type PlNode = StageNodeT | TermNodeT | GroupNodeT

export function StageNode({ data }: NodeProps<StageNodeT>) {
  const { stage: s, stats } = data
  const col = workerColor(s.worker)
  const count = nodeCount(stats)
  const loops = selfLoops(s)
  const sq = squares(stats)
  return <>{data.tag && <span className="pl-ntag" data-tag aria-hidden="true">{data.tag}</span>}<div className="pl-n" data-sel={data.sel || undefined} data-dim={data.dim || undefined} data-stage={s.id}
    style={{ width: NODE_W, height: data.height }}>
    <Handle type="target" position={Position.Top} style={hidden} isConnectable={false} />
    <div className="pl-h">
      <span className="pl-ic" style={{ background: `${col}1f`, color: col }} aria-hidden="true"><BotIcon /></span>
      <span className="pl-name" title={s.displayName}>{s.displayName}</span>
      {count && <span className="pl-r num" data-live={count.live || undefined} data-count>{count.text}</span>}
    </div>
    <div className="pl-wr">
      <span className="pl-wk" title={s.worker || undefined}>{s.worker || '—'}</span>
      {s.gates.map(g => <span key={g.id} className="pl-gate" title={g.prompt}><UserIcon aria-hidden="true" />{gateWords(g.id)}</span>)}
    </div>
    {loops.length > 0 && <div className="pl-wr">
      <span className="pl-loop" title={loops.map(e => whenText(e.when)).join(', ')}>↻ {whenText(loops[0].when).toLowerCase()}{loops.length > 1 ? ` +${loops.length - 1}` : ''}</span>
    </div>}
    {!stats ? <div className="pl-nc" data-not-counted>{data.uncounted}</div>
      : sq.length > 0 && <div className="pl-sq" role="img" aria-label={`Last ${sq.length} steps: ${sq.map(o => OUTCOME_WORD[o]).join(', ')}`}>
        {sq.map((o, i) => <i key={i} data-o={o} />)}</div>}
    <Handle type="source" position={Position.Bottom} style={hidden} isConnectable={false} />
  </div></>
}

export function TermNode({ data }: NodeProps<TermNodeT>) {
  const Icon = data.kind === 'start' ? PlayIcon : data.kind === 'end' ? CircleCheckIcon : TriangleAlertIcon
  return <div className="pl-n pl-term" data-kind={data.kind} data-dim={data.dim || undefined} style={{ width: TERM_W, height: TERM_H }}>
    {data.kind !== 'start' && <Handle type="target" position={Position.Top} style={hidden} isConnectable={false} />}
    <div className="pl-h"><span className="pl-ic pl-ic-t" aria-hidden="true"><Icon /></span><span className="pl-name" title={data.label}>{data.label}</span></div>
    {data.kind === 'start' && <Handle type="source" position={Position.Bottom} style={hidden} isConnectable={false} />}
  </div>
}

export function GroupNode({ data }: NodeProps<GroupNodeT>) {
  return <div className="pl-grp"><span className="pl-gl">{data.label}</span></div>
}

export type CondData = { points: Point[] | null; label: string; show: boolean; hot: boolean }
export type CondEdgeT = Edge<CondData, 'cond'>

export function CondEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data }: EdgeProps<CondEdgeT>) {
  let path: string, at: Point
  const pts = data?.points
  if (pts) { path = roundedPath(pts); at = labelPoint(pts) }
  else {
    const [p, lx, ly] = getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: 10, offset: 18 })
    path = p; at = { x: lx, y: ly }
  }
  return <>
    <BaseEdge id={id} path={path} markerEnd={data?.hot ? 'url(#pl-arrow-hot)' : 'url(#pl-arrow)'} />
    {data?.show && <EdgeLabelRenderer>
      <div className="pl-elab" style={{ transform: `translate(-50%,-50%) translate(${at.x}px,${at.y}px)` }} data-edge-label>{data.label}</div>
    </EdgeLabelRenderer>}
  </>
}


/** The two arrowheads, filled from the theme's tokens (a marker's colour prop cannot read a CSS variable). */
export function Markers() {
  return <svg className="pl-defs" aria-hidden="true" width="0" height="0">
    <defs>
      {(['pl-arrow', 'pl-arrow-hot'] as const).map(id => (
        <marker key={id} id={id} viewBox="-10 -10 20 20" markerWidth="14" markerHeight="14" markerUnits="userSpaceOnUse" orient="auto-start-reverse" refX="0" refY="0">
          <polyline className={id} points="-5,-4 0,0 -5,4 -5,-4" strokeLinecap="round" strokeLinejoin="round" />
        </marker>
      ))}
    </defs>
  </svg>
}
