// An app's Agents (the approved Agents mock, the Agents spec v1): the factory's agents as distinct workers, every fact
// from code, nothing editable. The list groups them by kind (with a charter, composed, no model); a card opens the
// agent's detail at #app/<name>/agents/<id>. The one read is POST /v1/agents through the console's proxy.
import { UserIcon } from 'lucide-react'
import { Fragment, useEffect, useRef, type ReactNode } from 'react'
import {
  agentById, corePin, countLine, engineLine, groupByKind, handoffSide, KIND_META, kindOf, liveTexts, neverCount, neversText,
  runtimeText, STATUS_WORD, stepsTotal, unpinnedLines, waitsText, type Agent, type Agents,
} from '../../agents.ts'
import { AGENT_ID, agentHash, appHash } from '../../nav.ts'
import type { Fetch } from '../../useItemDetail.ts'
import { useNow } from '../../useNow.ts'
import { ReadOnlyNote } from '../ReadOnlyNote.tsx'
import { AgentDetail } from './AgentDetail.tsx'
import { Glyph, Pulse, ReadOnlyCopy, StatusMark } from './parts.tsx'
import { useAgents } from './useAgents.ts'
import './agents.css'

const globalFetch: Fetch = (input, init) => fetch(input, init)

/** #app/<name>/agents[/<id>]: live data only, never sample data. */
export function AppAgents({ app, agent = null, live, offline, liveKey = null, now, f = globalFetch }: {
  app: string; agent?: string | null; live: boolean; offline?: boolean; liveKey?: string | null; now?: number; f?: Fetch
}) {
  const read = useAgents(app, live && !offline, f, liveKey)
  const t = useNow(now)
  return <section className="ag" aria-labelledby={agent ? undefined : 'ag-title'} data-agents={app}>
    {!live ? <Empty title data-not-live>The factory is not live: Agents shows live data only, never sample data.</Empty>
      : read.state === 'off' ? <Empty title data-agents-off>This factory does not serve agents yet.</Empty>
        : read.state === 'loading' ? <Empty title data-loading="agents" aria-busy="true">Reading the agents…</Empty>
          : read.state === 'unavailable' ? <Empty title data-agents-unavailable>{read.message ? `Agents unavailable: ${read.message}` : 'Agents unavailable: the factory could not read its packs.'}</Empty>
            : read.state !== 'ok' ? <Empty title data-read-unavailable="agents">{UNAVAILABLE[read.state]}</Empty>
              : <AgentsView a={read.data} app={app} agent={agent} stale={read.stale} now={t} />}
  </section>
}

const UNAVAILABLE: Record<'failed' | 'unreachable' | 'not-found', string> = {
  failed: 'Agents unavailable: the factory did not answer.',
  unreachable: "Agents unavailable: the factory can't be reached.",
  'not-found': 'The factory does not know this app.',
}

function Empty({ title, children, ...rest }: { title?: boolean; children: ReactNode; [data: `data-${string}`]: string | boolean | undefined; 'aria-busy'?: 'true' }) {
  return <>{title && <h1 className="sr-only" id="ag-title">Agents</h1>}<div className="ag-box" {...rest}>{children}</div></>
}

/** The screen for one answer (tests render it with a fixture): the list, or one agent's detail. */
export function AgentsView({ a, app, agent = null, stale, now }: { a: Agents; app: string; agent?: string | null; stale?: boolean; now: number }) {
  const one = agentById(a.agents, agent)
  // Focus: the detail's heading on open; back on the list, the card of the agent that was open.
  const was = useRef<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = was.current
    was.current = agent
    const el = root.current
    if (!el) return
    if (agent) el.querySelector<HTMLElement>('[data-agent-heading]')?.focus()
    else if (prev) [...el.querySelectorAll<HTMLElement>('[data-agent-card]')].find(c => c.dataset.agentCard === prev)?.focus()
  }, [agent])
  return <div ref={root}>
    {stale && <p className="ag-stale" data-out-of-date="agents">Out of date: the last read failed.</p>}
    {agent && !one ? <><h1 className="sr-only" id="ag-title">Agents</h1><div className="ag-box" data-agent-missing>
      No agent named <span className="mono">{agent}</span>. <a href={agentHash(app)}>Back to the agents</a>
    </div></>
      : one ? <AgentDetail a={one} all={a} app={app} now={now} />
        : <AgentList a={a} app={app} />}
  </div>
}

function AgentList({ a, app }: { a: Agents; app: string }) {
  const working = a.agents.filter(x => x.live.length > 0)
  const groups = groupByKind(a.agents)
  return <>
    <div className="ag-head">
      <div className="ag-head-t">
        <h1 className="ag-h1" id="ag-title">Agents <span className="ag-n">{a.agents.length}</span></h1>
        <div className="ag-meta" data-agents-meta>
          <span data-counts>{countLine(a.agents)}</span>
          {unpinnedLines(a).map(l => <span key={l} data-unpinned>· {l}</span>)}
          {working.length ? working.map(x => <span key={x.id} className="ag-working" data-working={x.id}><Pulse />{x.id} on {x.live.map(l => l.key).join(', ')}</span>)
            : <span data-none-working>· none working now</span>}
        </div>
      </div>
      <div className="ag-head-r">
        <a className="ag-rt" href={appHash(app, 'machines')} data-runtime title="The machines and runners">{runtimeText(a.runner)}</a>
        <ReadOnlyNote data-agents-readonly=""><ReadOnlyCopy mode={a.mode} pin={corePin(a)} /></ReadOnlyNote>
      </div>
    </div>
    {a.agentsTruncated && <p className="ag-note" data-agents-truncated>More agents than the read sends: only the first {a.agents.length} are listed.</p>}
    {!a.agents.length && <div className="ag-box" data-agents-empty>The factory reports no agents.</div>}
    {groups.map(g => g.kind === 'engine'
      ? <div key={g.kind} className="ag-rail" role="group" aria-label={KIND_META.engine.label} data-group="engine">
        <span className="ag-lbl">{KIND_META.engine.label}</span>
        <span className="ag-rail-cap">{KIND_META.engine.caption}</span>
        {g.agents.map(x => <a key={x.id} className="ag-engine" href={AGENT_ID.test(x.id) ? agentHash(app, x.id) : undefined} data-agent-card={x.id}
          aria-label={`${x.id}, ${STATUS_WORD[x.status]}: ${x.statusReason}`}>
          <Glyph kind="engine" size={12} /><b>{x.id}</b><span className="ag-engine-d">{engineLine(x.description)}</span>
          {x.status !== 'active' && <StatusMark a={x} />}
        </a>)}
      </div>
      : <Fragment key={g.kind}>
        <div className="ag-gh" data-group={g.kind}><span className="ag-gh-t"><Glyph kind={g.kind} size={12} />{KIND_META[g.kind].label}</span><span className="ag-gh-c">{KIND_META[g.kind].caption}</span></div>
        <div className={`ag-grid ag-grid-${g.kind}`}>{g.agents.map(x => <AgentCard key={x.id} a={x} app={app} />)}</div>
      </Fragment>)}
  </>
}

function AgentCard({ a, app }: { a: Agent; app: string }) {
  const live = liveTexts(a, null).join(', ')
  const from = handoffSide(a.from, a, 'from'), next = handoffSide(a.next, a, 'next')
  const nevers = neverCount(a.charter?.body)
  const steps = stepsTotal(a)
  const waits = waitsText(a)
  const dim = a.status === 'off'
  // An id the factory could not address has no detail: the card is shown, not linked.
  const Tag = AGENT_ID.test(a.id) ? 'a' : 'div'
  return <Tag className="ag-card" href={Tag === 'a' ? agentHash(app, a.id) : undefined} data-agent-card={a.id} data-off={dim || undefined} data-live={a.live.length > 0 || undefined}
    data-no-detail={Tag === 'div' || undefined} role={Tag === 'div' ? 'group' : undefined}
    aria-label={`${a.id}, ${STATUS_WORD[a.status]}: ${a.statusReason}`} aria-describedby={`ag-role-${a.id}`}>
    <span className="ag-c1"><Glyph kind={kindOf(a)} size={13} /><span className="ag-nm">{a.id}</span>{a.live.length > 0 && <Pulse />}<span className="ag-sp" /><StatusMark a={a} /></span>
    <span className="ag-role" id={`ag-role-${a.id}`}>{a.description}</span>
    {dim && <span className="ag-why" data-reason>{a.statusReason}</span>}
    <span className="ag-flow" data-handoff>
      <span className={from.names[0] === 'starts here' || from.names[0] === 'a request' ? 'ag-term' : undefined}>{from.names.join(', ')}{from.more && ' …'}</span>
      <span className="ag-arr" aria-hidden="true">→</span><b>{a.id}</b><span className="ag-arr" aria-hidden="true">→</span>
      <span className={next.names.length === 1 && next.names[0] === 'done' ? 'ag-term' : undefined}>{next.names.join(', ')}{next.more && ' …'}</span>
    </span>
    <span className="ag-c3">
      {live ? <span className="ag-live" data-live-line>{live}</span> : <span>{a.stages.length} {a.stages.length === 1 ? 'stage' : 'stages'}</span>}
      {nevers !== null && <span className="ag-nv" data-nevers>{neversText(nevers)}</span>}
      {a.tools.length ? a.tools.map(t => <span key={t.name} className="ag-tl" data-tool={t.name} data-allowed={String(t.allowed)}>
        {t.allowed === false ? <><s>{t.name}</s> not allowed</> : t.allowed === null ? `${t.name} · not reported` : t.name}
      </span>) : <span className="ag-tl" data-no-tools>None of its own</span>}
      {waits && <span className="ag-you" data-waits><UserIcon aria-hidden="true" />{waits}</span>}
      <span className="ag-sp" />
      {steps !== null && <span className="ag-steps num" data-steps>{steps} in 30d</span>}
    </span>
  </Tag>
}
