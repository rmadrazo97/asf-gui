import { useId, useState } from 'react'
import type { ExplainNode } from '../api.ts'
import { validDoc } from '../inbox.ts'
import type { ExplainState } from '../live.ts'

const BOX_W = 168, BOX_H = 52, GAP_X = 44, GAP_Y = 44, PAD = 8, COLS = 3

const text = (x: unknown): string => (typeof x === 'string' ? x : '')
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

interface Box { node: ExplainNode; x: number; y: number }

/** Where the segment from a box's centre towards (dx, dy) leaves the box. */
function edge(cx: number, cy: number, dx: number, dy: number): [number, number] {
  const sx = dx ? (BOX_W / 2) / Math.abs(dx) : Infinity
  const sy = dy ? (BOX_H / 2) / Math.abs(dy) : Infinity
  const s = Math.min(sx, sy)
  return [cx + dx * s, cy + dy * s]
}

function Empty({ children }: { children: string }) {
  return <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-[13px] text-muted-foreground" data-diagram-empty>{children}</p>
}

/**
 * The item's design diagram from explain.json: root.children as boxes in child order, root.flow as arrows.
 * All text is React text nodes inside SVG; nothing from the document is injected as HTML.
 */
export function DiagramView({ explain }: { explain: ExplainState }) {
  const markerId = `arrow-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const [picked, setPicked] = useState<string | null>(null)
  if (explain.state === 'loading') return <p className="text-[13px] text-muted-foreground" data-diagram-loading>Loading design diagram…</p>
  if (explain.state === 'none') return <Empty>No design diagram yet</Empty>
  const doc = explain.state === 'ok' ? validDoc(explain.view?.doc) : null
  if (!doc) return <Empty>Design diagram unavailable</Empty>

  const kids = (Array.isArray(doc.root.children) ? doc.root.children : []).filter((c): c is ExplainNode => !!c && typeof c === 'object')
  const cols = Math.max(1, Math.min(COLS, kids.length))
  const rows = Math.ceil(kids.length / cols)
  const boxes: Box[] = kids.map((node, i) => ({ node, x: PAD + (i % cols) * (BOX_W + GAP_X), y: PAD + Math.floor(i / cols) * (BOX_H + GAP_Y) }))
  const byId = new Map(boxes.map(b => [text(b.node.id), b]))
  const flows = (Array.isArray(doc.root.flow) ? doc.root.flow : []).filter(f => f && byId.has(text(f.from)) && byId.has(text(f.to)) && f.from !== f.to)
  const width = PAD * 2 + cols * BOX_W + (cols - 1) * GAP_X
  const height = PAD * 2 + rows * BOX_H + Math.max(0, rows - 1) * GAP_Y
  const chosen = boxes.find(b => text(b.node.id) === picked)?.node

  return (
    <div className="grid gap-2" data-diagram>
      {text(doc.title) && <h3 className="text-[13.5px] font-medium">{text(doc.title)}</h3>}
      {text(doc.summary) && <p className="text-[13px] text-muted-foreground">{text(doc.summary)}</p>}
      {kids.length ? (
        <svg viewBox={`0 0 ${width} ${height}`} width="100%" style={{ maxWidth: width }} role="img" aria-label={text(doc.title) || 'Design diagram'} className="overflow-visible">
          <defs>
            <marker id={markerId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0L10 5L0 10z" fill="var(--muted)" />
            </marker>
          </defs>
          {flows.map((f, i) => {
            const a = byId.get(text(f.from))!, b = byId.get(text(f.to))!
            const [ax, ay] = [a.x + BOX_W / 2, a.y + BOX_H / 2], [bx, by] = [b.x + BOX_W / 2, b.y + BOX_H / 2]
            const [x1, y1] = edge(ax, ay, bx - ax, by - ay)
            const [x2, y2] = edge(bx, by, ax - bx, ay - by)
            return (
              <g key={`${i}${f.from}${f.to}`} data-arrow>
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--muted)" strokeWidth="1.4" markerEnd={`url(#${markerId})`} />
                {text(f.label) && <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 5} textAnchor="middle" fontSize="11" fill="var(--muted)">{clip(text(f.label), 24)}</text>}
              </g>
            )
          })}
          {boxes.map(b => {
            const id = text(b.node.id)
            const on = id === picked
            const label = text(b.node.label) || id
            return (
              <g key={id || `${b.x},${b.y}`} data-box={id} role="button" tabIndex={0} aria-pressed={on} aria-label={label}
                style={{ cursor: 'pointer' }}
                onClick={() => setPicked(on ? null : id)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPicked(on ? null : id) } }}>
                <title>{label}</title>
                <rect x={b.x} y={b.y} width={BOX_W} height={BOX_H} rx="7" fill={on ? 'var(--accent-soft)' : 'var(--panel)'} stroke={on ? 'var(--accent)' : 'var(--line)'} strokeWidth="1.2" />
                <text x={b.x + BOX_W / 2} y={b.y + (text(b.node.kind) ? 22 : 30)} textAnchor="middle" fontSize="12.5" fontWeight="500" fill="var(--fg)">{clip(label, 22)}</text>
                {text(b.node.kind) && <text x={b.x + BOX_W / 2} y={b.y + 39} textAnchor="middle" fontSize="10.5" fill="var(--faint)">{clip(text(b.node.kind), 26)}</text>}
              </g>
            )
          })}
        </svg>
      ) : <Empty>The design diagram has no parts yet</Empty>}
      {chosen && (
        <div className="rounded-md bg-muted px-3 py-2 text-[13px]" data-diagram-explain>
          <div className="font-medium">{text(chosen.label) || text(chosen.id)}</div>
          <p className="text-muted-foreground">{text(chosen.explain) || 'No explanation given.'}</p>
        </div>
      )}
    </div>
  )
}
