// The YAML the diagram is drawn from, with line numbers. The selected stage's lines are highlighted and scrolled into
// view; the first line of each stage selects it (click, or Enter on the focused line). Text only, no HTML.
import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react'
import { stageRange, stageStarts, yamlLines, yamlTokens, type Pipeline } from '../../pipeline.ts'

export function YamlPane({ p, sel, onPick }: { p: Pipeline; sel: string | null; onPick: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const lines = useMemo(() => yamlLines(p.yaml), [p.yaml])
  const starts = useMemo(() => stageStarts(p.stages, lines.length), [p.stages, lines.length])
  const range = sel ? stageRange(p.stages.find(s => s.id === sel)?.lines ?? null, lines.length) : null
  useEffect(() => {
    if (!range) return
    const el = ref.current?.querySelector<HTMLElement>(`[data-l="${range[0]}"]`)
    const smooth = typeof matchMedia === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches
    el?.scrollIntoView?.({ block: 'center', behavior: smooth ? 'smooth' : 'auto' })
  }, [range?.[0]]) // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="pl-code" ref={ref} data-yaml aria-label="The pipeline's YAML">
    {lines.length === 0 && <div className="pl-empty">The factory sent no YAML.</div>}
    {lines.map((l, i) => {
      const n = i + 1
      const on = !!range && n >= range[0] && n <= range[1]
      const st = starts.get(n)
      const pick = st ? () => onPick(st) : undefined
      return <div key={n} data-l={n} className="pl-ln" data-hl={on || undefined} data-stage-line={st}
        {...(st ? { role: 'button', tabIndex: 0, title: `Show ${st}`, onClick: pick, onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick!() } } } : {})}>
        <b aria-hidden="true">{n}</b><span>{l ? yamlTokens(l).map((t, j) => t.t === 'p' ? t.v : <span key={j} className={`pl-${t.t}`}>{t.v}</span>) : ' '}</span>
      </div>
    })}
    {p.truncated && <div className="pl-trunc" data-yaml-truncated>The YAML is cut here: the factory sends at most 64 KiB of it.</div>}
  </div>
}
