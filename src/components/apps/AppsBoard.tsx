import { LayoutGridIcon, NetworkIcon, PlusIcon } from 'lucide-react'
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { contextPairs, edgePath, graphLayout, litWith, type AppCard as App } from '../../apps/model.ts'
import { AsfLogo } from '../AsfLogo.tsx'
import { prefersReducedMotion } from '../../apps/view.ts'
import { useAppLabel } from '../../apps/label.ts'
import { AppCard } from './AppCard.tsx'
import { AppMenu } from './AppMenu.tsx'
import { DeploySetup } from './DeploySetup.tsx'

export type BoardView = 'grid' | 'graph'
/** Half the size of a node in the graph view, to centre it on its point. */
const NODE = { w: 84, h: 44 }
/** The height of the board in the graph view (.board[data-view="graph"] in styles.css). */
const GRAPH_HEIGHT = 560

/** Grid or Graph, as a segmented control. */
export function ViewToggle({ view, onView }: { view: BoardView; onView: (v: BoardView) => void }) {
  const item = (v: BoardView, label: string, icon: ReactNode) => (
    <button type="button" aria-pressed={view === v} data-view={v} onClick={() => onView(v)}>{icon}{label}</button>
  )
  return (
    <div className="seg" role="group" aria-label="Show apps as">
      {item('grid', 'Grid', <LayoutGridIcon className="size-3.5" aria-hidden="true" />)}
      {item('graph', 'Graph', <NetworkIcon className="size-3.5" aria-hidden="true" />)}
    </div>
  )
}

/**
 * The apps as a grid of cards, or as a graph: compact nodes round "This factory", with the context they share drawn
 * between them. Switching moves each card from where it was to where it lands (FLIP, Web Animations API); with
 * reduced motion, or where the browser can't animate, it switches at once.
 */
export function AppsBoard({ apps, now, slots, onAdd }: {
  apps: readonly App[]; now: number
  /** The runs used today out of the daily cap, for the hub ("4/10 runs"); null leaves it out. */
  slots?: string | null
  onAdd: () => void
}) {
  const board = useRef<HTMLDivElement>(null)
  const cards = useRef(new Map<string, HTMLAnchorElement>())
  const [hovered, setHovered] = useState<string | null>(null)
  const [width, setWidth] = useState(0)
  // Where each card was before the switch; read once by the layout effect below.
  const first = useRef<Map<string, DOMRect> | null>(null)
  const [shown, setShown] = useState<BoardView>('grid')
  // The app whose "Set up deploy" dialog is open, from its card's menu.
  const [deploying, setDeploying] = useState<string | null>(null)
  const labelOf = useAppLabel()

  // A new view: note where every card is now (the FLIP's "first"), then show the new layout.
  const onView = (v: BoardView) => {
    if (v === shown) return
    first.current = prefersReducedMotion() ? null : new Map([...cards.current].map(([id, el]) => [id, el.getBoundingClientRect()]))
    setHovered(null)
    setShown(v)
  }

  // The board's width places the graph's nodes; it follows the window.
  useLayoutEffect(() => {
    const el = board.current
    if (!el) return
    const measure = () => setWidth(el.clientWidth)
    measure()
    if (typeof ResizeObserver !== 'function') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Play each card from where it was to where it is (the FLIP's "invert" and "play").
  useLayoutEffect(() => {
    const before = first.current
    first.current = null
    if (!before) return
    let i = 0
    for (const [id, el] of cards.current) {
      const f = before.get(id)
      if (!f || typeof el.animate !== 'function') continue
      const l = el.getBoundingClientRect()
      if (!l.width || !l.height) continue
      el.animate([
        { transform: `translate(${f.left - l.left}px, ${f.top - l.top}px) scale(${f.width / l.width}, ${f.height / l.height})` },
        { transform: 'none' },
      ], { duration: 650, delay: i++ * 40, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' })
    }
  }, [shown])

  const setRef = useCallback((id: string) => (el: HTMLAnchorElement | null) => {
    if (el) cards.current.set(id, el)
    else cards.current.delete(id)
  }, [])

  const lit = litWith(apps, hovered)
  const graph = shown === 'graph'
  const { hub, nodes } = graphLayout(apps.map(a => a.id), width, GRAPH_HEIGHT)
  const pairs = contextPairs(apps)
  const deployApp = deploying ? apps.find(a => a.id === deploying) ?? null : null

  return (<>
    <div className="apps-h">
      <h2>Apps <small className="num" data-apps-count>{apps.length}</small></h2>
      <ViewToggle view={shown} onView={onView} />
    </div>
    <div ref={board} className="board" data-view={shown} data-motion={prefersReducedMotion() ? 'reduce' : undefined}>
      {graph && <>
        <svg className="rel" width={width} height={GRAPH_HEIGHT} aria-hidden="true">
          <defs>
            <linearGradient id="apps-edge" x1="0" x2="1"><stop offset="0" stopColor="#7c3aed" /><stop offset="1" stopColor="#2f6fe4" /></linearGradient>
          </defs>
          {apps.map(a => <path key={a.id} className="spoke" d={`M${hub.x},${hub.y} L${nodes[a.id].x},${nodes[a.id].y}`} />)}
          {pairs.map(([a, b]) => {
            const e = edgePath(nodes[a], nodes[b], hub)
            return <g key={`${a} ${b}`} data-edge={`${a} ${b}`}>
              <path className="ctx draw" style={{ ['--len' as string]: e.length }} d={e.d} />
              <path className="flow" d={e.d} />
              <g className="elbl" transform={`translate(${e.mid.x},${e.mid.y})`}>
                <rect x="-52" y="-11" width="104" height="22" rx="11" /><text textAnchor="middle" y="4">shares context</text>
              </g>
            </g>
          })}
        </svg>
        <div className="hub" style={{ left: hub.x, top: hub.y }} data-hub>
          <div><AsfLogo size={38} className="mx-auto mb-1.5 block" />This factory{slots && <div className="hub-sub">{slots}</div>}</div>
        </div>
        <div className="legend">
          <span><i className="lg-ctx" />shares context</span>
          <span><i className="lg-run" />runs on this factory</span>
        </div>
      </>}
      <div className="apps-grid">
        {apps.map(a => (
          // The cell holds the card's link and, beside it (never inside), its "…" menu; in the graph it is not a box.
          <div key={a.id} className="acard-cell" data-dim={(!!lit && !lit.has(a.id)) || undefined}>
            <AppCard ref={setRef(a.id)} app={a} now={now} onHover={setHovered} dim={!!lit && !lit.has(a.id)}
              style={graph ? { left: nodes[a.id].x - NODE.w, top: nodes[a.id].y - NODE.h } : undefined} />
            {!graph && <AppMenu app={a.id} name={labelOf(a.id)} repo={a.repo} onDeploy={setDeploying} />}
          </div>
        ))}
        {!graph && <button type="button" className="add-tile" onClick={onAdd} data-add-app>
          <span className="plus" aria-hidden="true"><PlusIcon className="size-5" /></span>
          <b>Add an app</b>
          <span className="sub">Paste one prompt into your coding agent</span>
        </button>}
      </div>
    </div>
    {deployApp && <DeploySetup key={deployApp.id} app={deployApp.id} name={labelOf(deployApp.id)} repo={deployApp.repo} open
      onOpenChange={o => { if (!o) setDeploying(null) }}
      returnFocus={() => board.current?.querySelector<HTMLElement>(`[data-app-menu="${CSS.escape(deployApp.id)}"]`)?.focus()} />}
  </>)
}
