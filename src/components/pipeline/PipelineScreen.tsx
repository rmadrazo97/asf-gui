// An app's Pipeline (the approved Pipeline mock): the blueprint the factory runs as a diagram (React Flow, laid out by
// ELK), with this app's counts per stage, the YAML beside it, and the selected stage's panel. Read-only: the one read
// is POST /v1/pipeline through the console's proxy; changing the pipeline is a pull request to its source.
import { Background, Controls, ReactFlow, ReactFlowProvider, useReactFlow } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { ExternalLinkIcon, UserIcon } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useEffectEvent, useState, type KeyboardEvent, type RefObject } from 'react'
import { githubHref, EXTERNAL_REL } from '../../links.ts'
import {
  anyWaiting, edgeLabel, graphOf, unavailableText, uncountedText, groupOf, groupsFor, initialShown, layoutKey, nearOf, nodeSize, stageNode, stageOf, statsOf,
  type Pipeline,
} from '../../pipeline.ts'
import { layoutPipeline, type Layout } from '../../pipelineLayout.ts'
import type { Fetch } from '../../useItemDetail.ts'
import { SegmentedControl } from '../bui/segmented-control.tsx'
import { CondEdge, GroupNode, Markers, StageNode, TermNode, type CondEdgeT, type PlNode } from './nodes.tsx'
import { StagePanel } from './StagePanel.tsx'
import { usePipeline } from './usePipeline.ts'
import { YamlPane } from './YamlPane.tsx'
import './pipeline.css'

const nodeTypes = { stage: StageNode, term: TermNode, plgroup: GroupNode }
const edgeTypes = { cond: CondEdge }

const globalFetch: Fetch = (input, init) => fetch(input, init)

/** Above this width the screen opens with the YAML beside the diagram (the mock's 1350 px). */
export const SPLIT_FROM = 1350
/** At or below this width the YAML is hidden and the panel is a sheet (the mock's 900 px). */
export const NARROW_AT = 900

type Mode = 'diagram' | 'split'
/** The mock's fit (React Flow 12's padding 0.12, a fraction of the content): about 5% of the canvas on each side in React Flow 13. */
const FIT_PADDING = '5%'
/** What could not be drawn: the first few lines, the rest behind "N more". */
const NOTES_SHOWN = 3
/** Half the floating panel and its margin, in screen px. */
const PANEL_SHIFT = (360 + 12 + 12) / 2

/** #app/<name>/pipeline: live data only, never sample data. */
export function AppPipeline({ app, live, offline, f = globalFetch }: { app: string; live: boolean; offline?: boolean; f?: Fetch }) {
  const read = usePipeline(app, live && !offline, f)
  return <section className="pl" aria-labelledby="pl-title" data-pipeline={app}>
    <h1 className="sr-only" id="pl-title">{app} · Pipeline</h1>
    {!live ? <div className="pl-box pl-empty" data-not-live>The factory is not live: Pipeline shows live data only, never sample data.</div>
      : read.state === 'off' ? <div className="pl-box pl-empty" data-pipeline-off>This factory doesn't serve its pipeline yet.</div>
        : read.state === 'loading' ? <div className="pl-box pl-empty" data-loading="pipeline" aria-busy="true">Reading the pipeline…</div>
          : read.state === 'unavailable' ? <div className="pl-box pl-empty" data-pipeline-unavailable>{unavailableText(read.message)}</div>
            : read.state !== 'ok' ? <div className="pl-box pl-empty" data-read-unavailable="pipeline">{UNAVAILABLE[read.state]}</div>
            : <PipelineView key={app} p={read.data} app={app} stale={read.stale} />}
  </section>
}

const UNAVAILABLE: Record<'failed' | 'unreachable' | 'not-found', string> = {
  failed: 'Pipeline unavailable: the factory did not answer.',
  unreachable: "Pipeline unavailable: the factory can't be reached.",
  'not-found': 'The factory does not know this app.',
}

/** The screen for one answer (tests render it with a fixture). */
export function PipelineView({ p, app, stale }: { p: Pipeline; app: string; stale?: boolean }) {
  return <ReactFlowProvider><Screen p={p} app={app} stale={stale} /></ReactFlowProvider>
}

function useWidth(ref: RefObject<HTMLElement | null>): number | null {
  const [w, setW] = useState<number | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    setW(el.clientWidth)
    if (typeof ResizeObserver !== 'function') return
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return w
}

function Screen({ p, app, stale }: { p: Pipeline; app: string; stale?: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  const width = useWidth(root)
  const narrow = !!width && width <= NARROW_AT
  const groups = useMemo(() => groupsFor(p.stages), [p.stages])
  const groupSig = groups.map(g => `${g.id}:${g.stages.join(',')}`).join('|')
  const [shown, setShown] = useState<Record<string, boolean>>(() => initialShown(groups))
  // A blueprint whose groups change (another pack pinned) starts again from the groups' defaults.
  const [sigSeen, setSigSeen] = useState(groupSig)
  if (sigSeen !== groupSig) { setSigSeen(groupSig); setShown(initialShown(groups)) }
  // Until a view is picked, the screen's width picks it.
  const [picked, setMode] = useState<Mode | null>(null)
  const mode: Mode = picked ?? (width !== null && width > SPLIT_FROM ? 'split' : 'diagram')
  const [sel, setSel] = useState<string | null>(null)
  const selStage = sel && p.stages.some(s => s.id === sel) ? sel : null

  const [lay, setLay] = useState<Layout | null>(null)
  const [layErr, setLayErr] = useState(false)
  const key = useMemo(() => layoutKey(p, graphOf(p, groups, shown)), [p, groups, shown])
  const relayout = useEffectEvent(() => layoutPipeline(p, groups, shown))
  useEffect(() => {
    let gone = false
    relayout().then(l => { if (!gone) { setLay(l); setLayErr(false) } }, () => { if (!gone) setLayErr(true) })
    return () => { gone = true }
  }, [key])

  // Escape closes the panel and gives focus back to the stage's node.
  const close = useCallback(() => {
    const id = selStage
    setSel(null)
    if (!id) return
    requestAnimationFrame(() => [...(root.current?.querySelectorAll<HTMLElement>('.react-flow__node') ?? [])]
      .find(el => el.getAttribute('data-id') === stageNode(id))?.focus({ preventScroll: true }))
  }, [selStage])
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && selStage) { e.preventDefault(); close() } }

  const pick = useCallback((id: string) => {
    const g = groupOf(groups, id)
    if (g && !shown[g.id]) setShown(s => ({ ...s, [g.id]: true }))
    setSel(id)
  }, [groups, shown])

  const showYaml = mode === 'split' && !narrow
  const href = githubHref(p.source?.url)
  return <div className="pl-w" ref={root} data-narrow={narrow || undefined} onKeyDown={onKey}>
    <div className="pl-bar">
      <SegmentedControl label="View" value={mode} onChange={setMode} className="pl-seg"
        options={[{ value: 'diagram', label: 'Diagram' }, { value: 'split', label: 'Diagram + YAML' }]} />
      {groups.map(g => <button key={g.id} type="button" className="pl-chk" aria-pressed={!!shown[g.id]} data-group={g.id}
        onClick={() => setShown(s => ({ ...s, [g.id]: !s[g.id] }))}><i aria-hidden="true" />{g.label}</button>)}
      <span className="pl-grow" />
      {p.source && <span className="pl-src" title="Read-only. Change the pipeline with a pull request to its source.">Source <code>{p.source.path}</code></span>}
      {href && <a className="pl-btn" href={href} target="_blank" rel={EXTERNAL_REL} data-edit-github>Edit in GitHub<ExternalLinkIcon aria-hidden="true" /></a>}
    </div>
    {(stale || p.notes.length > 0) && <div className="pl-notes">
      {stale && <p className="pl-stale" data-out-of-date="pipeline">Out of date: the last read failed.</p>}
      {p.notes.slice(0, NOTES_SHOWN).map((n, i) => <p key={i} data-pipeline-note>{n}</p>)}
      {p.notes.length > NOTES_SHOWN && <details><summary>{p.notes.length - NOTES_SHOWN} more</summary>
        {p.notes.slice(NOTES_SHOWN).map((n, i) => <p key={i} data-pipeline-note>{n}</p>)}</details>}
    </div>}
    <div className="pl-main">
      {showYaml && <YamlPane p={p} sel={selStage} onPick={pick} />}
      <div className="pl-canvas">
        {!p.stages.length ? <div className="pl-empty" data-pipeline-empty>This blueprint has no stages.</div>
          : layErr ? <div className="pl-empty" data-layout-failed>The diagram could not be laid out. The YAML is still shown.</div>
            : <Flow p={p} lay={lay} sel={selStage} onSel={setSel} narrow={narrow} yaml={showYaml} />}
        <div className="pl-legend" role="list" aria-label="Legend">
          <span role="listitem"><i data-o="passed" />passed</span><span role="listitem"><i data-o="failed" />failed</span>
          {anyWaiting(p) && <span role="listitem"><i data-o="waiting" />waiting on a person</span>}<span role="listitem"><i data-o="running" />running</span>
          <span role="listitem" className="pl-you"><UserIcon aria-hidden="true" />a person decides</span>
        </div>
        {selStage && <StagePanel p={p} sel={selStage} app={app} onPick={pick} onClose={close} />}
      </div>
    </div>
  </div>
}

function Flow({ p, lay, sel, onSel, narrow, yaml }: {
  p: Pipeline; lay: Layout | null; sel: string | null; onSel: (id: string | null) => void; narrow: boolean
  /** The YAML pane is open: the canvas changed width, so the view is fitted again. */
  yaml: boolean
}) {
  const rf = useReactFlow()
  const selNode = sel ? stageNode(sel) : null
  const near = useMemo(() => (lay ? nearOf(lay.graph, selNode) : null), [lay, selNode])
  const byId = useMemo(() => new Map(p.stages.map(s => [s.id, s])), [p.stages])

  const nodes: PlNode[] = useMemo(() => {
    if (!lay) return []
    const out: PlNode[] = lay.groups.map(g => ({
      id: `g:${g.id}`, type: 'plgroup' as const, position: { x: g.box.x, y: g.box.y }, data: { label: g.label },
      width: g.box.width, height: g.box.height,
      style: { width: g.box.width, height: g.box.height, pointerEvents: 'none' as const }, selectable: false, draggable: false, focusable: false, zIndex: -1,
    }))
    for (const { node: n, box, tag } of lay.nodes) {
      const dim = !!near && !near.has(n.id)
      if (n.kind === 'stage') {
        const stage = byId.get(n.stage)
        if (!stage) continue
        out.push({ id: n.id, type: 'stage', position: { x: box.x, y: box.y }, draggable: false, zIndex: 10, width: box.width, height: box.height,
          ariaLabel: stage.displayName, ariaRole: 'button', domAttributes: { 'aria-expanded': n.id === selNode },
          data: { stage, stats: statsOf(p, n.stage), uncounted: uncountedText(p, n.stage), height: nodeSize(n, p).height, sel: n.id === selNode, dim, ...(tag ? { tag } : {}) } })
      } else {
        const label = n.kind === 'unknown' ? `unknown: ${n.target}` : n.kind === 'start' ? 'Request' : 'End'
        out.push({ id: n.id, type: 'term', position: { x: box.x, y: box.y }, draggable: false, selectable: false, focusable: false, zIndex: 10, width: box.width, height: box.height,
          data: { kind: n.kind, label, dim } })
      }
    }
    return out
  }, [lay, near, byId, p, selNode])

  const edges: CondEdgeT[] = useMemo(() => (lay ? lay.edges.map(e => {
    const hot = !!selNode && (e.from === selNode || e.to === selNode)
    return {
      id: e.id, source: e.from, target: e.to, type: 'cond' as const, selectable: false, focusable: false, zIndex: hot ? 5 : 0,
      className: hot ? 'pl-hot' : selNode ? 'pl-dim' : '',
      data: { points: e.points, label: edgeLabel(e), show: !!selNode && e.from === selNode, hot },
    }
  }) : []), [lay, selNode])

  // A new layout fits the view, or centres the selected stage; a re-read with the same shape keeps the view.
  const center = useCallback((id: string) => {
    const n = lay?.nodes.find(x => x.node.id === id)
    if (!n) return
    const z = Math.max(rf.getZoom(), 0.8)
    // The floating panel (360 px and its 12 px margin) covers the right: the stage is centred in what is left of it.
    // As a sheet (narrow) the panel covers the canvas, so the stage is centred in the canvas.
    const shift = narrow ? 0 : PANEL_SHIFT / z
    void rf.setCenter(n.box.x + n.box.width / 2 + shift, n.box.y + 40, { zoom: z, duration: 350 })
  }, [lay, rf, narrow])
  const fitted = useRef<Layout | null>(null)
  useEffect(() => {
    if (!lay || fitted.current === lay) return
    fitted.current = lay
    const t = setTimeout(() => { if (selNode && lay.nodes.some(n => n.node.id === selNode)) center(selNode); else void rf.fitView({ padding: FIT_PADDING, duration: 300 }) }, 30)
    return () => clearTimeout(t)
  }, [lay, selNode, center, rf])
  useEffect(() => { if (selNode && fitted.current === lay) center(selNode) }, [selNode]) // eslint-disable-line react-hooks/exhaustive-deps
  const fitNow = useEffectEvent(() => { if (selNode) center(selNode); else void rf.fitView({ padding: FIT_PADDING, duration: 300 }) })
  const firstYaml = useRef(yaml)
  useEffect(() => {
    if (firstYaml.current === yaml) return
    firstYaml.current = yaml
    // After the canvas has its new width.
    const t = setTimeout(() => fitNow(), 60)
    return () => clearTimeout(t)
  }, [yaml])

  // A focused stage node opens with Enter or Space, as a click does.
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    const id = stageOf((e.target as HTMLElement).closest?.('.react-flow__node')?.getAttribute('data-id') ?? '')
    if (id) { e.preventDefault(); onSel(id) }
  }
  return <div className="pl-rf" onKeyDown={onKey}>
    <Markers />
    <ReactFlow<PlNode, CondEdgeT> nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
      onNodeClick={(_, n) => { const id = stageOf(n.id); if (id) onSel(id) }} onPaneClick={() => onSel(null)}
      nodesDraggable={false} nodesConnectable={false} elementsSelectable={false} minZoom={0.05} maxZoom={1.6}
      proOptions={{ hideAttribution: true }} fitView fitViewOptions={{ padding: FIT_PADDING }}>
      <Background gap={18} size={1} />
      <Controls showInteractive={false} position="bottom-right" />
    </ReactFlow>
  </div>
}
