// Shared parts of the Agents and Runs screens: StatusChip, ItemRow, ItemDetailPanel and StepTimeline.
import { useEffect } from 'react'
import type { Step, StepMark } from './data.ts'
import type { RunView } from './runs.ts'
import { NA, PILL, waitLabel } from './chips.ts'

/** A state word as a coloured chip; a missing state reads "unavailable". */
export function StatusChip({ state, label, cls }: { state?: string | null; label?: string; cls?: string }) {
  const text = label ?? state?.replace('_', ' ') ?? NA
  return <span className={`pill ${cls ?? PILL[state ?? ''] ?? 'p-mute'}`} {...(!label && !state ? { 'data-unavailable': '' } : {})}>{text}</span>
}

const show = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? NA : String(v))
/** A field the run does not have: a dash, not "unavailable". */
const dash = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? '—' : String(v))

export function PrLink({ run }: { run: Pick<RunView, 'pr' | 'prUrl'> }) {
  if (run.pr === null) return <>—</>
  return run.prUrl
    ? <a href={run.prUrl} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}>#{run.pr}</a>
    : <>#{run.pr}</>
}

/** item origin as a small tag: "by you" (person) or "by agent"; nothing when not said. */
export function OriginTag({ origin }: { origin: RunView['origin'] }) {
  if (!origin) return null
  return <span className="tag origin" data-f="origin">{origin === 'person' ? 'by you' : 'by agent'}</span>
}

/** One run as a clickable row: key, origin, app, state, wait kind, step, elapsed, PR, fix steps and (when reported) cost. */
export function ItemRow({ run, onOpen }: { run: RunView; onOpen?: (key: string) => void }) {
  return (
    <div className={`irow ${onOpen ? 'click' : ''}`} data-run={run.key} data-group={run.group}
      {...(onOpen ? { role: 'button', tabIndex: 0, onClick: () => onOpen(run.key), onKeyDown: (e: { key: string }) => { if (e.key === 'Enter') onOpen(run.key) } } : {})}>
      <span className="ikey"><span className="tag" data-f="key">{run.key}</span><OriginTag origin={run.origin} /></span>
      <span className="mono" data-f="app">{show(run.app)}</span>
      <span data-f="state"><StatusChip state={run.state} /></span>
      <span className="sub" data-f="wait"><span className="l">wait </span>{waitLabel(run.wait)}</span>
      <span className="sub" data-f="step"><span className="l">step </span>{dash(run.step)}</span>
      <span className="sub num" data-f="elapsed"><span className="l">elapsed </span>{dash(run.elapsed)}</span>
      <span className="sub" data-f="pr"><span className="l">PR </span><PrLink run={run} /></span>
      <span className="sub num" data-f="fix"><span className="l">fix steps </span>{dash(run.fixSteps)}</span>
      {run.cost !== null && <span className="sub num" data-f="cost"><span className="l">cost </span>{run.cost}</span>}
    </div>
  )
}

const DOT: Record<StepMark, string> = { ok: 'ok', run: 'run', bad: 'bad', todo: '' }

/** A run's steps in order; null steps read "unavailable". */
export function StepTimeline({ steps }: { steps: Step[] | null }) {
  if (!steps) return <p className="sub" data-unavailable>Steps {NA}: the factory API does not provide them.</p>
  if (!steps.length) return <p className="sub">No steps.</p>
  return <ol className="steps">
    {steps.map((st, i) => <li key={`${i}${st.name}`}><span className={`dot ${DOT[st.mark]}`} /><div><div>{st.name}</div>{st.note && <div className="sub">{st.note}</div>}</div><span className="sub num">{st.took}</span></li>)}
  </ol>
}

/** Side panel with one run's details and steps. Read-only: it offers only the CLI command to copy. */
export function ItemDetailPanel({ run, close }: { run: RunView; close: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])
  const i = run.item
  return <>
    <div className="drawer-bg" onClick={close} />
    <aside className="drawer" role="dialog" aria-modal="true" aria-label={run.key} data-detail={run.key}>
      <div className="drawer-h">
        <div className="top"><span className="tag">{run.key} · {show(run.app)}</span><button className="close" type="button" onClick={close} aria-label="Close" autoFocus>✕</button></div>
        <h2>{i.title}</h2>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}><StatusChip state={run.state} /><OriginTag origin={run.origin} />{run.wait && <StatusChip cls="p-warn" label={`waiting: ${run.wait}`} />}</div>
      </div>
      <div className="drawer-b">
        <dl className="kv">
          <dt>Item state</dt><dd><StatusChip state={i.state} /></dd>
          <dt>Wait kind</dt><dd className="mono">{waitLabel(run.wait)}</dd>
          <dt>Step</dt><dd className="mono">{dash(run.step)}</dd>
          <dt>Elapsed</dt><dd>{dash(run.elapsed)}</dd>
          <dt>Pull request</dt><dd><PrLink run={run} /></dd>
          <dt>Fix steps</dt><dd>{dash(run.fixSteps)}</dd>
          {run.cost !== null && <><dt>Cost</dt><dd>{run.cost}</dd></>}
          <dt>Updated</dt><dd>{i.updated}</dd>
          {i.facts?.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd className="mono">{v}</dd></div>)}
        </dl>
        <div><h2 style={{ marginBottom: 12 }}>Steps</h2><StepTimeline steps={i.steps} /></div>
        <div style={{ display: 'grid', gap: 8 }}>
          <h2>Next, in your terminal</h2>
          <div className="cmd"><code>{`factory status ${run.key}`}</code></div>
          <p className="note">The console is a read-only door. Accept, answer, kill and merge stay with you.</p>
        </div>
      </div>
    </aside>
  </>
}
