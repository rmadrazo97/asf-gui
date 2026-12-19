// One run's page (the approved Runs mock): a breadcrumb with the run's state, then the request (its intent and
// "Done when"), the timeline of what happened and a CLI footer on the left, and Artifacts and Metadata tabs on the right.
// Read-only: every value comes from POST /v1/status {"key"} (src/runDetail.ts), read by the Runs screen through
// useItemDetail; a field the factory does not send shows nothing. The page never acts: the footer's command is to copy.
import { CopyIcon, ExternalLinkIcon } from 'lucide-react'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { ago } from '../../live.ts'
import { EXTERNAL_REL } from '../../links.ts'
import { appHash, itemHash } from '../../nav.ts'
import { runTime, stepName, stepText, toRunDetail, usd, type PlainEvent, type RunDetailView, type StepEvent, type TimelineEvent } from '../../runDetail.ts'
import { STATUS_LABEL } from '../../runsTable.ts'
import type { ItemDetail } from '../../live.ts'
import { hhmm } from '../../shell.ts'
import { Copy } from '../CopyCommand.tsx'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs.tsx'
import { StatusMark } from './RunsTable.tsx'
import './run-detail.css'

/** A local "Dec 18, 16:40" (or "16:40" today) for a timestamp; null when it does not parse. */
function when(iso: string | null, now: number): string | null {
  if (!iso) return null
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) return null
  const today = new Date(now)
  const time = hhmm(iso)
  return t.toDateString() === today.toDateString() ? time : `${t.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${time}`
}

/** A copy-only button for one value (an id or a key). */
function CopyValue({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  const copy = () => {
    void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1400) }, () => {})
  }
  return (
    <button type="button" className="rd-cp" onClick={copy} aria-label={`Copy ${text}`} title={done ? 'Copied' : 'Copy'}>
      <CopyIcon size={13} aria-hidden="true" />
    </button>
  )
}

/** A label and its value; nothing at all when the value is missing. */
function Kv({ k, f, children }: { k: string; f: string; children: ReactNode }) {
  if (children === null || children === undefined || children === '' || children === false) return null
  return <div className="rd-kv" data-kv={f}><span>{k}</span><span>{children}</span></div>
}

const ACTOR = (by: string | null) => (by ? <span className="rd-soft"> by {by}</span> : null)

/** One event that is not a step: what happened, and who did it when the factory says. */
function EventLine({ e, prHref }: { e: PlainEvent; prHref: string | null }) {
  switch (e.type) {
    case 'request': return <>Request sent{ACTOR(e.by)}</>
    case 'accepted': return <>Plan accepted{ACTOR(e.by)}</>
    case 'asked': return <>Asked {e.value ?? ''} question{e.value === 1 ? '' : 's'}</>
    case 'answered': return <>Answered {e.value ?? ''} question{e.value === 1 ? '' : 's'}{ACTOR(e.by)}</>
    case 'pr': return <>Pull request {prHref
      ? <a className="rd-link mono" href={prHref} target="_blank" rel={EXTERNAL_REL}>#{e.value}</a>
      : <span className="mono">#{e.value}</span>} opened</>
    case 'handover': return <>Handed over{e.value ? <span className="rd-soft"> · {e.value}</span> : null}</>
    case 'blocked': return <>Blocked{e.value ? <span className="rd-soft"> · {e.value}</span> : null}</>
    case 'merged': return <>Merged</>
    case 'failed': return <>Run failed{e.value ? <span className="rd-note bad">{e.value}</span> : null}</>
    case 'cancelled': return <>Cancelled{ACTOR(e.by)}{e.value ? <span className="rd-soft"> · {e.value}</span> : null}</>
    case 'expired': return <>Expired</>
  }
}

const STEP_MARK: Record<string, ReactNode> = {
  ok: <StatusMark status="done" size={14} />, failed: <StatusMark status="failed" size={14} />, killed: <StatusMark status="failed" size={14} />,
  running: <StatusMark status="running" size={14} />, stopped: <StatusMark status="cancelled" size={14} />,
}

/** A step, collapsible: its name, how it went and how long; opened, the factory's own fields for it. */
function StepLine({ s, now }: { s: StepEvent; now: number }) {
  return (
    <details className="rd-ev rd-step" data-step={s.kind} data-step-state={s.state}>
      <summary>
        <span className="rd-ek">{stepName(s.kind)}</span>
        <span className="rd-soft">{stepText(s)}</span>
        {STEP_MARK[s.state] ?? null}
        <time className="rd-evt mono" dateTime={s.at ?? undefined} title={s.at ?? undefined}>{when(s.at, now)}</time>
      </summary>
      <div className="rd-evd">
        step.started → step.ended · state <span className="mono">{s.state}</span>
        {s.wallMs !== null && <> · wallMs <span className="mono">{s.wallMs}</span></>}
      </div>
    </details>
  )
}

function Timeline({ rows, v, now }: { rows: TimelineEvent[]; v: RunDetailView; now: number }) {
  if (!rows.length) return <p className="rd-soft rd-empty" data-events-empty>No events from the factory yet.</p>
  return (
    <div className="rd-evs" data-timeline>
      {rows.map((e, i) => e.type === 'step'
        ? <StepLine key={i} s={e} now={now} />
        : (
          <div key={i} className="rd-ev" data-event={e.type}>
            <span className="rd-evdot" aria-hidden="true" />
            <span className="min-w-0"><EventLine e={e} prHref={v.pr && e.value === v.pr.number ? v.pr.href : null} /></span>
            <time className="rd-evt mono" dateTime={e.at ?? undefined} title={e.at ?? undefined}>{when(e.at, now)}</time>
          </div>
        ))}
    </div>
  )
}

function Artifacts({ v, runHref }: { v: RunDetailView; runHref: (key: string) => string }) {
  const over = v.state && ['done', 'merged', 'taken-back', 'cancelled', 'expired'].includes(v.state.status)
  const autoMerge = v.wouldAutoMerge === null ? null : v.wouldAutoMerge ? 'yes' : 'no'
  return <>
    {v.pr
      ? <section className="rd-art" data-art="pr">
        <h3>Pull request</h3>
        <Kv k="Number" f="pr">{v.pr.href
          ? <a className="rd-link mono" href={v.pr.href} target="_blank" rel={EXTERNAL_REL}>#{v.pr.number}<ExternalLinkIcon size={12} aria-hidden="true" /></a>
          : <span className="mono">#{v.pr.number}</span>}</Kv>
        <Kv k="Merge tier" f="tier">{v.tier}</Kv>
        <Kv k="Would auto-merge" f="auto-merge">{autoMerge}</Kv>
        <Kv k="Blockers" f="blockers">{v.blockers.length ? <span className="rd-list">{v.blockers.map(b => <span key={b} className="mono">{b}</span>)}</span> : null}</Kv>
        <Kv k="Taken back by" f="taken-back">{v.takenBackBy ? <a className="rd-link mono" href={runHref(v.takenBackBy)}>{v.takenBackBy}</a> : null}</Kv>
      </section>
      : <section className="rd-art rd-soft" data-art="no-pr">No pull request{over ? '' : ' yet'}.</section>}
    {(v.route || v.acceptance.length > 0 || v.questions) && <section className="rd-art" data-art="plan">
      <h3>Plan</h3>
      <Kv k="Route" f="route">{v.route}</Kv>
      <Kv k="Acceptance" f="acceptance">{v.acceptance.length ? `${v.acceptance.length} check${v.acceptance.length === 1 ? '' : 's'}` : null}</Kv>
      <Kv k="Questions" f="questions">{v.questions ? `${v.questions} open` : null}</Kv>
    </section>}
    {v.stop && <section className="rd-art" data-art="stop">
      <h3>Stop reason</h3>
      <Kv k="Code" f="reason">{v.stop.reason ? <span className="mono">{v.stop.reason}</span> : null}</Kv>
      <Kv k="Blocker" f="blocker">{v.stop.blocker}</Kv>
      <Kv k="Step error" f="step-error">{v.stop.stepError ? <span className="mono">{v.stop.stepError}</span> : null}</Kv>
    </section>}
  </>
}

function Metadata({ v, now, styleOf, labelOf }: { v: RunDetailView; now: number; styleOf: (app: string) => CSSProperties; labelOf: (app: string) => string }) {
  const n = (x: number | null) => (x === null ? null : String(x))
  return (
    <section className="rd-art" data-art="meta">
      <Kv k="Key" f="key"><span className="mono">{v.key}</span><CopyValue text={v.key} /></Kv>
      <Kv k="App" f="app">{v.app ? <><i className="rt-dot" style={styleOf(v.app)} />{labelOf(v.app)}</> : null}</Kv>
      <Kv k="Run ID" f="run-id">{v.runId ? <><span className="mono rd-id" title={v.runId}>{v.runId}</span><CopyValue text={v.runId} /></> : null}</Kv>
      <Kv k="Requested by" f="origin">{v.origin === 'person' ? 'a person' : v.origin === 'agent' ? 'an agent' : null}</Kv>
      <Kv k="Door" f="door">{v.door}</Kv>
      <Kv k="Model route" f="model-route">{v.modelRoute ? <span className="mono">{v.modelRoute}</span> : null}</Kv>
      <Kv k="Model" f="model">{v.modelId ? <span className="mono">{v.modelId}</span> : null}</Kv>
      <Kv k="Isolation" f="isolation">{v.isolation}</Kv>
      <Kv k="Egress" f="egress">{v.egress}</Kv>
      <Kv k="Containment" f="containment">{v.containment}</Kv>
      <Kv k="Denied egress" f="denied-egress">{n(v.deniedEgress)}</Kv>
      <Kv k="Run time" f="run-time">{runTime(v.elapsedMs)}</Kv>
      <Kv k="Created" f="created">{when(v.createdAt, now)}</Kv>
      <Kv k="Updated" f="updated">{v.updatedAt ? ago(v.updatedAt, now) : null}</Kv>
      <Kv k="Spend" f="spend">{v.spend ? <>{usd(v.spend.usd)}
        {v.spend.listPrice && <span className="rd-faint"> list price</span>}
        {v.spend.budgetUsd !== null && <span className="rd-faint"> of {usd(v.spend.budgetUsd)}</span>}</> : null}</Kv>
      <Kv k="Model calls" f="calls">{v.calls !== null ? <>{v.calls}{v.callCap !== null && <span className="rd-faint"> of {v.callCap}</span>}</> : null}</Kv>
    </section>
  )
}

export interface RunDetailProps {
  runKey: string
  /** The run's `status {key}` read (useItemDetail). */
  detail: ItemDetail
  /** One app's Runs (`#app/<app>/runs/<KEY>`); null: all apps (`#runs/<KEY>`). */
  app: string | null
  now: number
  styleOf?: (app: string) => CSSProperties
  /** The app's display name (`apps.<app>.display.name`); the id when unset. */
  labelOf?: (app: string) => string
}

const NO_STYLE = (): CSSProperties => ({})

/** The run-detail page. */
export function RunDetail({ runKey, detail, app, now, styleOf = NO_STYLE, labelOf = (a: string) => a }: RunDetailProps) {
  const runs = app === null ? '#runs' : appHash(app, 'runs')
  const runHref = (key: string) => (app === null ? itemHash('runs', key) : appHash(app, 'runs', key))
  const v = detail.state === 'ok' ? toRunDetail(runKey, detail.data) : null
  const crumbs = (
    <nav className="rd-crumb" aria-label="Breadcrumb" data-crumb>
      <a href={app === null ? '#apps' : appHash(app, 'inbox')}>{app === null ? 'All apps' : labelOf(app)}</a><span aria-hidden="true">›</span>
      <a href={runs}>Runs</a><span aria-hidden="true">›</span>
      {v?.title && <h1 data-f="title">{v.title}</h1>}
      <span className="rd-key mono" data-f="key">{runKey}</span>
      {v?.state && <span className="rd-state" data-status={v.state.status} data-f="state">
        {/* The mark's own name would repeat the label for screen readers. */}
        <span aria-hidden="true" className="inline-flex"><StatusMark status={v.state.status} size={14} /></span>{STATUS_LABEL[v.state.status]}{v.state.wait ? ` · ${v.state.wait}` : ''}
      </span>}
    </nav>
  )
  if (!v) {
    return (
      <div className="rt rd" data-run-detail={runKey}>
        {crumbs}
        {detail.state === 'loading'
          ? <p className="rd-soft" data-loading>Reading {runKey} from /v1/status…</p>
          : <p className="rd-soft" data-unavailable>Run {runKey} unavailable: /v1/status did not answer for this key. <a className="rd-link" href={runs}>Back to Runs</a></p>}
      </div>
    )
  }
  const inbox = app === null ? itemHash('home', runKey) : appHash(app, 'inbox', runKey)
  const meta = [v.route, when(v.createdAt, now), v.door ? `via ${v.door}` : null].filter(Boolean).join(' · ')
  return (
    <div className="rt rd" data-run-detail={runKey} data-stale={detail.state === 'ok' && detail.stale ? 'true' : undefined}>
      {crumbs}
      {detail.state === 'ok' && detail.stale && <p className="rd-soft" role="status" data-stale-note>This page may be out of date: the last read of /v1/status did not answer.</p>}
      <div className="rd-split">
        <div className="rd-left">
          {(v.intent || meta) && <div className="rd-bub" data-f="intent">
            {v.intent && <p>{v.intent}</p>}
            {meta && <div className="rd-faint rd-meta" data-f="intent-meta">{meta}</div>}
          </div>}
          {v.acceptance.length > 0 && <div className="rd-acc" data-f="acceptance">
            <div className="rd-soft rd-acch">Done when</div>
            <ul>{v.acceptance.map((a, i) => <li key={i}>{a}</li>)}</ul>
          </div>}
          {detail.state === 'ok' && detail.moreEvents && <p className="rd-soft rd-more" role="status" data-events-more>
            Showing the first {detail.data.events?.length ?? 0} events.</p>}
          <Timeline rows={v.timeline} v={v} now={now} />
          <div className="rd-comp" data-footer>
            <span className="rd-soft">{v.footer.lead}</span>
            <code className="mono" data-command>{v.footer.command}</code>
            <Copy text={v.footer.command} />
            {v.footer.inbox && <a className="btn" href={inbox} data-open-inbox>Open in Inbox</a>}
          </div>
        </div>
        <aside className="rd-right" aria-label="Run artifacts and metadata">
          <Tabs defaultValue="artifacts">
            <TabsList className="rd-tabs">
              <TabsTrigger value="artifacts" data-tab="artifacts">Artifacts</TabsTrigger>
              <TabsTrigger value="metadata" data-tab="metadata">Metadata</TabsTrigger>
            </TabsList>
            <TabsContent value="artifacts" data-panel-tab="artifacts"><Artifacts v={v} runHref={runHref} /></TabsContent>
            <TabsContent value="metadata" data-panel-tab="metadata"><Metadata v={v} now={now} styleOf={styleOf} labelOf={labelOf} /></TabsContent>
          </Tabs>
        </aside>
      </div>
    </div>
  )
}
