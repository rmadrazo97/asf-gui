// The YAML the diagram is drawn from, with the file's line numbers (the blueprint block starts at the read's
// `firstLine`). The selected stage's lines are highlighted and scrolled into view; the first line of each stage selects
// it (click, or Enter on the focused line). Text only, no HTML. Rows are memoised: a new selection re-renders only the
// lines whose highlight changed.
import { memo, useEffect, useMemo, useRef, type KeyboardEvent } from 'react'
import { stageRange, stageStarts, yamlLines, yamlTokens, type Pipeline } from '../../pipeline.ts'

type Token = ReturnType<typeof yamlTokens>[number]

const Row = memo(function Row({ n, tokens, on, stage, onPick }: {
  n: number; tokens: Token[] | null; on: boolean; stage: string | undefined; onPick: (id: string) => void
}) {
  const pick = stage ? () => onPick(stage) : undefined
  return <div data-l={n} className="pl-ln" data-hl={on || undefined} aria-current={on || undefined} data-stage-line={stage}
    {...(stage ? { role: 'button', tabIndex: 0, title: `Show ${stage}`, onClick: pick, onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick!() } } } : {})}>
    <b aria-hidden="true">{n}</b><span>{tokens ? tokens.map((t, j) => t.t === 'p' ? t.v : <span key={j} className={`pl-${t.t}`}>{t.v}</span>) : ' '}</span>
  </div>
})

export function YamlPane({ p, sel, onPick }: { p: Pipeline; sel: string | null; onPick: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const lines = useMemo(() => yamlLines(p.yaml).map(l => (l ? yamlTokens(l) : null)), [p.yaml])
  const first = p.firstLine
  const starts = useMemo(() => stageStarts(p.stages, lines.length, first), [p.stages, lines.length, first])
  const range = sel ? stageRange(p.stages.find(s => s.id === sel)?.lines ?? null, lines.length, first) : null
  useEffect(() => {
    if (!range) return
    const el = ref.current?.querySelector<HTMLElement>(`[data-l="${range[0]}"]`)
    const smooth = typeof matchMedia === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches
    el?.scrollIntoView?.({ block: 'center', behavior: smooth ? 'smooth' : 'auto' })
  }, [range?.[0]]) // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="pl-code" ref={ref} data-yaml aria-label="The pipeline's YAML">
    {lines.length === 0 && <div className="pl-empty">The factory sent no YAML.</div>}
    {lines.map((tokens, i) => {
      const n = first + i
      return <Row key={n} n={n} tokens={tokens} on={!!range && n >= range[0] && n <= range[1]} stage={starts.get(n)} onPick={onPick} />
    })}
    {p.truncated && <div className="pl-trunc" data-yaml-truncated>The YAML is cut here: the factory sends at most 64 KiB of it.</div>}
  </div>
}
