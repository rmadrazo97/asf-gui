// The floating detail panel of the selected stage (a sheet on narrow screens): its description, this app's 30-day
// figures (or "not counted separately"), the gates, the next transitions in order ("the first that holds"), where it
// comes from, its worker and kit, and its lines in the source. Its heading takes focus when it opens, so a keyboard
// user lands in it; Escape (handled by the screen) closes it and returns to the stage's node.
import { UserIcon, XIcon } from 'lucide-react'
import { useEffect, useRef } from 'react'
import {
  comesFrom, countedWith, END, gateWords, includedNames, isWait, OUTCOME_WORD, shortRef, squares, stageKey, stageRange, statFigures, statsOf,
  whenText, words, yamlLines, type Pipeline,
} from '../../pipeline.ts'

export function StagePanel({ p, sel, app, onPick, onClose }: {
  p: Pipeline; sel: string; app: string; onPick: (id: string) => void; onClose: () => void
}) {
  const head = useRef<HTMLHeadingElement>(null)
  useEffect(() => { head.current?.focus({ preventScroll: true }) }, [sel])
  const s = p.stages.find(x => x.id === sel)
  if (!s) return null
  const byId = new Map(p.stages.map(x => [x.id, x]))
  const st = statsOf(p, s.id)
  const fig = statFigures(st)
  const other = countedWith(p, s.id)
  const incl = includedNames(p, s.id)
  const sq = squares(st)
  const w = Object.hasOwn(p.workers, s.worker) ? p.workers[s.worker] : null
  const into = comesFrom(p, s.id)
  const range = stageRange(s.lines, yamlLines(p.yaml).length, p.firstLine)
  const target = (id: string) => id === END ? <span className="pl-to-end">End</span>
    : byId.has(id) ? <button type="button" className="pl-to" onClick={() => onPick(id)} data-go={id}>{byId.get(id)!.displayName}</button>
      : <span className="pl-to-unknown" data-unknown={id}>unknown: {id}</span>
  return <aside className="pl-side" aria-labelledby="pl-side-title" data-panel={s.id}>
    <div className="pl-hd">
      <div className="pl-hd-t"><h2 id="pl-side-title" ref={head} tabIndex={-1}>{s.displayName}</h2>{s.description && <p>{s.description}</p>}</div>
      <button type="button" className="pl-x" onClick={onClose} aria-label="Close" data-close><XIcon aria-hidden="true" /></button>
    </div>
    <section className="pl-sec" data-sec="stats">
      <h3>Last 30 days · {app}</h3>
      {st && isWait(st) ? <>
        <div className="pl-stat"><div><b className="num">{st.live}</b><span>waiting now</span></div></div>
        <p className="pl-note" data-wait>A wait, not a step: the factory counts the runs waiting here now, not steps.</p>
      </> : fig ? <>
        <div className="pl-stat">
          <div><b className="num">{fig.steps}</b><span>steps</span></div>
          <div><b className="num">{fig.live}</b><span>here now</span></div>
          <div><b className="num">{fig.median}</b><span>median</span></div>
        </div>
        {sq.length > 0 && <div className="pl-sq pl-sq-big" role="img" aria-label={`Last ${sq.length} steps: ${sq.map(o => OUTCOME_WORD[o]).join(', ')}`}>
          {sq.map((o, i) => <i key={i} data-o={o} title={OUTCOME_WORD[o]} />)}</div>}
        {incl.length > 0 && <p className="pl-note" data-includes>Includes {incl.join(' and ')} steps: the factory counts them here.</p>}
      </> : <p className="pl-note" data-not-counted>{other
        ? `Not counted separately: its steps are counted with ${other.displayName}.`
        : "Not counted separately: the factory does not tell this stage's steps apart from another stage's."}</p>}
    </section>
    {s.gates.length > 0 && <section className="pl-sec" data-sec="gates">
      <h3>A person decides</h3>
      {s.gates.map(g => <div key={g.id} className="pl-gt">
        <span className="pl-gate"><UserIcon aria-hidden="true" />{gateWords(g.id)}</span>
        {g.prompt && <div className="pl-gp">{g.prompt}</div>}
        <div className="pl-note">Asked when: {(words(g.when) || 'always').toLowerCase()}{g.outputs ? ` · answers: ${g.outputs}` : ''}</div>
      </div>)}
    </section>}
    <section className="pl-sec" data-sec="next">
      <h3>Next, the first that holds</h3>
      {s.to.length ? <ol className="pl-tr">{s.to.map((e, i) => <li key={i}><span className="pl-no num">{i + 1}</span>
        <span>{target(e.stage)}<span className="pl-wh"> · {whenText(e.when)}</span></span></li>)}</ol>
        : <p className="pl-wh">No transition: this stage waits or ends the run.</p>}
      <p className="pl-note">Exits to End other than a merge are listed here, not drawn. A run that fails, is killed or expires ends from any stage.</p>
    </section>
    <section className="pl-sec" data-sec="from">
      <h3>Comes from</h3>
      {into.length ? <ul className="pl-tr">{into.map((e, i) => <li key={i}>
        {e.from === null ? <span className="pl-to-end">A new request</span> : target(e.from)}
        {e.when && <span className="pl-wh"> · {whenText(e.when)}</span>}</li>)}</ul>
        : <p className="pl-wh">Started directly by the service or an automation.</p>}
    </section>
    <section className="pl-sec" data-sec="worker">
      <h3>Worker</h3>
      <dl className="pl-kv">
        <dt>Name</dt><dd className="mono">{s.worker || '—'}</dd>
        <dt>Does</dt><dd>{w?.description ?? '—'}</dd>
        {w?.agentRef && <><dt>Agent</dt><dd className="mono">{w.agentRef}</dd></>}
        <dt>Prompt</dt><dd className="mono">{s.prompt ?? '—'}</dd>
      </dl>
      {s.compose.length > 0 && <div className="pl-tags">{s.compose.map((c, i) => <span key={i} className="pl-tag">{c}</span>)}</div>}
    </section>
    <section className="pl-sec" data-sec="source">
      <h3>Source</h3>
      {p.source ? <>
        <div className="mono pl-src">{p.source.path} · {stageKey(p.source.path, s.id)}</div>
        <p className="pl-note">{range ? `Lines ${range[0]}–${range[1]}` : 'Its lines are not known'}{p.source.ref ? `, at ${shortRef(p.source.ref)}` : ''}.</p>
      </> : <p className="pl-note">The factory did not say where the blueprint was read from.</p>}
    </section>
  </aside>
}
