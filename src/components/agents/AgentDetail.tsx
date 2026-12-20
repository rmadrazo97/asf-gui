// One agent's detail (the Agents mock's detail): the hero, the handoff flow, the "Made of" stack ending in the Runs as
// bar, the charter (or the definition of a composed worker) with Read | Source, and the side column. Text from the
// factory is rendered as text nodes only; links go through githubHref.
import { ChevronLeftIcon, ExternalLinkIcon, UserIcon } from 'lucide-react'
import { useState, type CSSProperties } from 'react'
import {
  autonomyParts, charterSections, engineFixedLine, firstLayer, gateLabel, isTerminal, joinsText, KIND_CHIP, kindOf, LAYER_LABEL,
  laneParts, layerText, liveTexts, mcpText, nodeLabel, problemText, runnerParts, sandboxText, stackOf, statText, toolWord, toolsText,
  turnsText, writeText, type Agent, type Agents,
} from '../../agents.ts'
import { EXTERNAL_REL, githubHref } from '../../links.ts'
import { AGENT_ID, agentHash } from '../../nav.ts'
import { SegmentedControl } from '../bui/segmented-control.tsx'
import { MdBlocks, MdInline } from '../context/FileView.tsx'
import { Glyph, Pulse, StatusMark } from './parts.tsx'

type DocView = 'read' | 'source'

export function AgentDetail({ a, all, app, now }: { a: Agent; all: Agents; app: string; now: number }) {
  const live = liveTexts(a, now)
  const kind = kindOf(a)
  const tools = a.tools.map(t => t.name)
  return <article className="ag-detail" data-agent={a.id}>
    <a className="ag-back" href={agentHash(app)} data-agents-back><ChevronLeftIcon aria-hidden="true" />Agents</a>
    <header className="ag-hero">
      <div className="ag-tile"><Glyph kind={kind} size={22} /></div>
      <div className="ag-hero-t">
        <h1 className="ag-hn" tabIndex={-1} data-agent-heading id="ag-title">{a.id}{a.agentRef && <span className="ag-ref mono">{a.agentRef}</span>}</h1>
        <p className="ag-hr">{a.description}</p>
        <div className="ag-chips" data-chips>
          <span>{KIND_CHIP[kind]}</span>
          {a.pack && <span>{a.pack} pack</span>}
          {a.workerRole && <span data-worker-role>role: {a.workerRole}</span>}
          {a.stages.length > 0 && <span>{a.stages.map(s => s.name).join(' · ')}</span>}
          {tools.length > 0 && <span>tool: {tools.join(', ')}</span>}
        </div>
      </div>
      <div className="ag-hero-s">
        <StatusMark a={a} />
        <div className="ag-why2" data-reason>{a.statusReason}</div>
        {live.length ? live.map((l, i) => <div key={`${a.live[i]?.key}:${i}`} className="ag-live" data-live-line><Pulse />Working on {l}</div>)
          : a.startsWith && a.kind !== 'engine' && <div className="ag-starts" data-starts>{a.startsWith}</div>}
      </div>
    </header>
    <Flow a={a} all={all} app={app} />
    <div className="ag-body">
      <div className="ag-main">
        <div className="ag-hd"><span className="ag-lbl">Made of</span></div>
        {a.kind === 'engine' ? <div className="ag-nomodel" data-no-model>
          <Glyph kind="engine" size={16} />
          <div><b>Nothing is sent to a model.</b><br /><span className="ag-muted">{a.description}</span>
            {engineFixedLine(a) && <><br /><span className="ag-muted" data-engine-line>{engineFixedLine(a)}</span></>}</div>
        </div> : <Stack a={a} all={all} />}
        {a.kind !== 'engine' && <Doc a={a} />}
      </div>
      <Side a={a} />
    </div>
  </article>
}

/** from column → me (+ gates) → next column. Agent nodes are links; start, done and gate nodes are not focusable. */
function Flow({ a, all, app }: { a: Agent; all: Agents; app: string }) {
  const node = (id: string) => {
    if (isTerminal(id)) return <span key={id} className="ag-fn ag-fn-term" data-node={id}>{nodeLabel(id, a)}</span>
    const other = all.agents.find(x => x.id === id)
    return other && AGENT_ID.test(id) ? <a key={id} className="ag-fn" href={agentHash(app, id)} data-node={id}><Glyph kind={kindOf(other)} size={10} />{id}</a>
      : <span key={id} className="ag-fn" data-node={id}>{id}</span>
  }
  return <div className="ag-flowbig" data-flow>
    <div className="ag-col" data-from>{(a.from.length ? a.from : ['start']).map(node)}</div>
    <span className="ag-farr" aria-hidden="true">→</span>
    <div className="ag-col">
      <span className="ag-fn ag-fn-me" data-node-me><Glyph kind={kindOf(a)} size={11} />{a.id}</span>
      {a.gates.map((g, i) => <span key={`${g.stage}:${g.id}:${i}`} className="ag-fn ag-fn-you" data-gate={g.id}><UserIcon aria-hidden="true" />{gateLabel(g)}</span>)}
    </div>
    <span className="ag-farr" aria-hidden="true">→</span>
    <div className="ag-col" data-next>{(a.next.length ? a.next : ['end']).map(node)}</div>
  </div>
}

function Stack({ a, all }: { a: Agent; all: Agents }) {
  const layers = stackOf(a)
  const sandbox = sandboxText(all.runner)
  const autonomy = autonomyParts(a.autonomy)
  return <ol className="ag-stack" data-stack>
    {layers.map((l, i) => {
      const href = githubHref(l.url)
      const where = l.path ?? l.ref
      return <li key={`${l.kind}:${l.ref}:${i}`} style={{ '--i': Math.min(i, 4) } as CSSProperties} data-layer={l.kind}>
        <span className="ag-l">{LAYER_LABEL[l.kind]}</span>
        <span className="ag-p mono">{href ? <a href={href} target="_blank" rel={EXTERNAL_REL}>{where}</a> : where}</span>
        <span className="ag-d">{layerText(l, a)}</span>
        {l.condition && <span className="ag-cond" data-condition>Added {l.condition}</span>}
        {joinsText(l, a) && <span className="ag-cond" data-joins>Joins {joinsText(l, a)}</span>}
        {l.problem && <span className="ag-cond" data-layer-problem>{problemText(l.problem)}</span>}
        {l.kind === 'app-skill' && l.apps.length > 0 && <span className="ag-cond" data-apps>Attached by {l.apps.join(', ')}</span>}
      </li>
    })}
    <li className="ag-run" data-runs-as>
      <span className="ag-l">Runs as</span>
      <span className="ag-run-main">{runnerParts(all.runner).join(' · ')}</span>
      <span className="ag-run-rows">
        {a.stages.map(s => <span key={s.id} className="ag-run-row" data-stage-run={s.id}>
          <b>{s.name}</b> tools {toolsText(s)} · MCP {mcpText(s)} · turns {turnsText(s.turns, all.runner)} · writes {writeText(s)}
        </span>)}
        {sandbox && <span className="ag-run-row" data-sandbox>{sandbox}</span>}
        {autonomy.length > 0 && <span className="ag-run-row" data-autonomy>Autonomy: {autonomy.join(' · ')}</span>}
      </span>
    </li>
  </ol>
}

function Doc({ a }: { a: Agent }) {
  const [view, setView] = useState<DocView>('read')
  const first = firstLayer(a)
  const c = a.charter
  const source = c ? { path: c.path, body: c.body, url: c.url, truncated: c.truncated, problem: c.problem }
    : first ? { path: first.path ?? first.ref, body: first.body ?? '', url: first.url, truncated: first.truncated, problem: first.problem } : null
  // A text the factory withheld (hidden, unreadable, too big), or left out once the answer reached its total size, is
  // named, never shown as an empty document. A worker without a charter still shows its skills.
  const withheld = source?.problem ? problemText(source.problem)
    : source && source.truncated && source.body === '' ? 'Text not shown: the answer reached its total size limit.' : null
  const href = githubHref(source?.url)
  const skills = a.layers.filter(l => l.kind === 'skill')
  return <>
    <div className="ag-hd ag-hd-doc">
      <span className="ag-lbl">{c ? 'Charter' : 'Definition'}</span><span className="ag-sp" />
      {source && !withheld && <SegmentedControl label="Charter view" value={view} onChange={setView} className="ag-seg"
        options={[{ value: 'read', label: 'Read' }, { value: 'source', label: 'Source' }]} />}
      {href && <a className="ag-open" href={href} target="_blank" rel={EXTERNAL_REL} data-open-github>Open in GitHub<ExternalLinkIcon aria-hidden="true" /></a>}
    </div>
    <div className="ag-doc" data-doc={view}>
      {c && c.sourcePath && c.sourcePath !== c.path && <p className="ag-note" data-edit-at>Shown from <span className="mono">{c.path}</span>; edit it at <span className="mono">{c.sourcePath}</span>.</p>}
      {source?.truncated && !withheld && <p className="ag-note" data-doc-truncated>The text is cut: the factory sends the first 64 KiB only.</p>}
      {withheld && <p className="ag-note" data-doc-problem>{withheld}</p>}
      {withheld && c ? null
        : view === 'source' && source && !withheld ? <Source path={source.path} body={source.body} />
        : c ? <Charter body={c.body} />
          : <>
            <p className="ag-comp" data-no-charter>No charter of its own. Its words come from the stage prompt and its skills:</p>
            {skills.map((s, i) => <section key={`${s.ref}:${i}`} className="ag-sec" data-skill={s.ref}><h4 className="mono ag-skn">{s.ref}</h4><p>{s.description}</p></section>)}
          </>}
    </div>
  </>
}

/** The charter by level-2 heading; "What you never do" is the one emphasised band. */
function Charter({ body }: { body: string }) {
  return <div className="ag-md" data-charter>{charterSections(body).map((s, i) => <section key={i} className="ag-sec" data-never={s.never || undefined}>
    {s.never ? <><h4 className="ag-nvh" data-never-band>Never</h4><div className="ag-sub">{s.title}</div></>
      : s.heading && <h4><MdInline parts={s.heading} /></h4>}
    <MdBlocks blocks={s.blocks} />
  </section>)}</div>
}

function Source({ path, body }: { path: string; body: string }) {
  const lines = body.replace(/\r\n?/g, '\n').split('\n')
  return <div className="ag-src" data-source>
    <div className="ag-srch mono">{path}</div>
    <pre tabIndex={0} aria-label={`Source of ${path}`}>{lines.map((l, i) => <span key={i} className="ag-srcl"><span className="ag-ln" aria-hidden="true">{i + 1}</span>{l}{'\n'}</span>)}</pre>
  </div>
}

function Side({ a }: { a: Agent }) {
  const mcp = a.stages.some(s => s.mcp === true)
  const caps = a.autonomy && (a.autonomy.raisedPerDay !== null || a.autonomy.openRaised !== null)
  const pin = a.definedIn.ref ? a.definedIn.ref.slice(0, 7) : null
  const href = githubHref(a.definedIn.url)
  return <aside className="ag-side" aria-label="Facts">
    <div className="ag-lbl">Last 30 days</div>
    {a.stages.length ? a.stages.map(s => <div key={s.id} className="ag-st" data-stat={s.id}><span>{s.name}</span>
      <span className={s.steps30d === null ? 'ag-muted' : 'mono'}>{statText(a, s)}</span></div>)
      : <div className="ag-st"><span className="ag-muted">No stage of its own</span></div>}
    <div className="ag-lbl ag-gap">Tools</div>
    {a.tools.length ? a.tools.map(t => <div key={t.name} className="ag-st ag-st-col" data-tool-row={t.name}>
      <span className="ag-st-r"><span className="mono">{t.name}</span><span className={t.allowed === false ? 'ag-no' : t.allowed === null ? 'ag-muted' : undefined}>{toolWord(t)}</span></span>
      {t.reason && <span className="ag-muted" data-tool-reason>{t.reason}</span>}
    </div>) : <div className="ag-st"><span>None of its own</span></div>}
    {caps && <div className="ag-st" data-raise-caps><span className="ag-muted">Raise caps</span><span>{[
      a.autonomy?.raisedPerDay != null ? `${a.autonomy.raisedPerDay} a day` : null,
      a.autonomy?.openRaised != null ? `${a.autonomy.openRaised} open` : null,
    ].filter(Boolean).join(' · ')}</span></div>}
    {mcp && <div className="ag-st"><span className="ag-muted" data-step-input>Every step also reads its input with <span className="mono">get_step_input</span></span></div>}
    {a.lanes.length > 0 && <>
      <div className="ag-lbl ag-gap">Lanes</div>
      {a.lanes.map(l => { const [x, y] = laneParts(l); return <div key={`${l.name}:${l.role}`} className="ag-st ag-st-col" data-lane={l.role}><b>{x}</b><span className="ag-muted">{y}</span></div> })}
    </>}
    <div className="ag-lbl ag-gap">Defined in</div>
    <div className="ag-st ag-st-col" data-defined-in>
      <span className="mono ag-path">{href ? <a href={href} target="_blank" rel={EXTERNAL_REL}>{a.definedIn.path || 'not reported'}</a> : a.definedIn.path || 'not reported'}</span>
      {a.definedIn.repo && <span className="ag-muted mono ag-path">{a.definedIn.repo}</span>}
      {pin && <span className="ag-muted" data-pin>pinned @{pin}</span>}
    </div>
  </aside>
}
