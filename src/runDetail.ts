// The run-detail page (the approved Runs mock, one run), from POST /v1/status {"key"} only (`kind: "item"`: item,
// brief, run, step, events). Pure, so it can be tested. Every value is a field the factory serves; one it does not
// send is null here and the page shows nothing for it, never a guess. What the mock showed that the factory does not
// serve (a trace link, a requester's name) is not on the page at all.
import type { ItemEvent, ItemStatusResponse } from './api.ts'
import { answerAllCommand, retryCommand, statusCommand } from './commands.ts'
import { eventActor, formatMs, runQuestions, waitOf } from './inbox.ts'
import { githubHref } from './links.ts'
import type { RunStatus } from './runsTable.ts'

/** The run's state in the breadcrumb, with what a waiting run waits for. Null when the answer says neither. */
export interface DetailState { status: RunStatus; wait: string | null }

const str = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x : null)
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)
const bool = (x: unknown): boolean | null => (typeof x === 'boolean' ? x : null)
const strs = (x: unknown): string[] | null => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string' && !!s.trim()) : null)

/**
 * The state the page shows, as the Runs table names it: the request's end state first (merged, taken back, expired,
 * cancelled, failed), else the run's (`run.state`, else the item's `runState`), else a draft brief waits on accept.
 */
export function detailState(d: ItemStatusResponse): DetailState | null {
  const item = d.item ?? {}
  const run = d.run ?? null
  const itemState = str(item.state)
  const runState = str(run?.state) ?? str(item.runState)
  const wait = str(run?.waitKind) ?? str(item.waitKind)
  if (itemState === 'merged') return { status: str(item.takenBackBy) ? 'taken-back' : 'merged', wait: null }
  // A draft brief that expired cancels its request with reason `expired` (the factory's intake expiry).
  if (itemState === 'cancelled' && str(item.reason) === 'expired') return { status: 'expired', wait: null }
  if (itemState === 'cancelled' || runState === 'cancelled') return { status: 'cancelled', wait: null }
  if (itemState === 'failed' || runState === 'failed') return { status: 'failed', wait: null }
  if (runState === 'waiting') return wait === 'blocked' ? { status: 'blocked', wait: null } : { status: 'waiting', wait }
  if (runState === 'running') return { status: 'running', wait: null }
  if (runState === 'queued') return { status: 'queued', wait: null }
  if (runState === 'done') return { status: 'done', wait: null }
  // A request still `created` (no run, its triage not done): running while its step runs, else queued.
  if (itemState === 'created') return { status: d.step?.state === 'running' ? 'running' : 'queued', wait: null }
  // No run yet: a triaged request whose brief is a draft waits on the owner's accept.
  if (itemState) {
    const w = waitOf({ state: itemState, wait: wait, pr: null, run: run ? 'run' : null }, d.brief ?? null)
    if (w) return { status: 'waiting', wait: w }
    if (itemState === 'queued') return { status: 'queued', wait: null }
    if (itemState === 'running') return { status: 'running', wait: null }
  }
  return null
}

/** States in which nothing more happens to the run. */
const FINISHED: ReadonlySet<RunStatus> = new Set(['done', 'merged', 'taken-back', 'cancelled', 'expired'])
export const finished = (s: DetailState | null): boolean => !!s && FINISHED.has(s.status)

/** The CLI footer: what it says, the one command to copy, and whether the request needs the owner in the Inbox. */
export interface Footer { lead: string; command: string; inbox: boolean }

/**
 * The command the footer offers, by state: `factory answer KEY 1 --recommended …` while the run waits on answers it
 * lists, `factory retry KEY` for a failed run, else `factory status KEY`. "Open in Inbox" shows while the request
 * needs the owner (waiting, failed or blocked).
 */
export function footerFor(key: string, d: ItemStatusResponse, s: DetailState | null): Footer {
  if (finished(s)) return { lead: 'This run has finished.', command: statusCommand(key), inbox: false }
  const ns = runQuestions(d.run).map(q => q.n)
  if (s?.status === 'waiting' && s.wait === 'answer' && ns.length) return { lead: 'Answer in the Inbox, or:', command: answerAllCommand(key, ns), inbox: true }
  if (s?.status === 'failed') return { lead: 'Retry from the Inbox, or:', command: retryCommand(key), inbox: true }
  return { lead: 'Follow it from the CLI:', command: statusCommand(key), inbox: s?.status === 'waiting' || s?.status === 'blocked' }
}

/* ---------- the timeline ---------- */

/** One step, from its `step.started` and `step.ended` rows (paired by `stepId`): kind, state, time and wallMs. */
export interface StepEvent { type: 'step'; at: string | null; kind: string; state: string; wallMs: number | null; stepId: string | null }
/** Any other event the page shows: the request, the accept, questions, the pull request, the handover and the end. */
export interface PlainEvent {
  type: 'request' | 'accepted' | 'asked' | 'answered' | 'pr' | 'handover' | 'merged' | 'failed' | 'cancelled' | 'expired' | 'blocked'
  at: string | null
  /** Who acted, in words ("owner · cli", "a person · mcp", "factory", "a rule"); null when the actor is not one the console reads. */
  by: string | null
  /** The event's one value: the pull request number, the questions' count, the tier, the reason. */
  value: string | number | null
}
export type TimelineEvent = StepEvent | PlainEvent

const STEP_WORDS: Record<string, string> = { triage: 'Triage', build: 'Build', verify: 'Verify', fix: 'Fix', spec: 'Spec', undo: 'Undo', onboard: 'Onboard' }
export const stepName = (kind: string): string => STEP_WORDS[kind] ?? (kind.replace(/[-_\s]+/g, ' ').trim().replace(/^./, c => c.toUpperCase()) || kind)

const atOf = (e: ItemEvent): string | null => (typeof e.at === 'string' && !Number.isNaN(Date.parse(e.at)) ? e.at : null)

/**
 * The page's timeline, oldest first, from the `status {key}` events. Steps fold their start and end into one row (a
 * step with no end is still running, or stopped when the run is over); the other rows are the events the mock shows:
 * `item.created`, `brief.accepted`, `run.parked`, `run.answered`, `publish.done`, `tier.chosen`, `run.blocked`, the
 * request's move to merged or failed, `item.cancelled` and `brief.expired` (or, with neither, its move to cancelled). Everything else the log holds stays out.
 */
export function toDetailTimeline(events: readonly ItemEvent[] | null | undefined, over: boolean): TimelineEvent[] {
  if (!Array.isArray(events)) return []
  const out: TimelineEvent[] = []
  const open = new Map<string, StepEvent>()
  const moved: PlainEvent[] = []
  for (const e of events) {
    if (!e || typeof e !== 'object') continue
    const d: Record<string, unknown> = e.data && typeof e.data === 'object' ? e.data : {}
    const at = atOf(e)
    const by = eventActor(e.actor)
    switch (e.event) {
      case 'step.started': {
        const kind = str(d.kind)
        if (!kind) break
        const row: StepEvent = { type: 'step', at, kind, state: 'running', wallMs: null, stepId: str(e.stepId) }
        if (row.stepId) open.set(row.stepId, row)
        out.push(row)
        break
      }
      case 'step.ended': {
        const kind = str(d.kind)
        if (!kind) break
        const id = str(e.stepId)
        const started = id ? open.get(id) : undefined
        const row = started ?? { type: 'step', at, kind, state: 'running', wallMs: null, stepId: id } satisfies StepEvent
        row.state = str(d.state) ?? 'ended'
        row.wallMs = num(d.wallMs)
        if (id) open.delete(id)
        if (!started) out.push(row)
        break
      }
      case 'item.created': out.push({ type: 'request', at, by, value: null }); break
      case 'brief.accepted': out.push({ type: 'accepted', at, by: d.via === 'rule' ? 'a rule' : by, value: null }); break
      case 'run.parked': out.push({ type: 'asked', at, by: null, value: num(d.count) }); break
      case 'run.answered': out.push({ type: 'answered', at, by, value: num(d.count) }); break
      case 'publish.done': out.push({ type: 'pr', at, by: null, value: num(d.prNumber) }); break
      case 'tier.chosen': out.push({ type: 'handover', at, by: null, value: str(d.tier) }); break
      case 'run.blocked': out.push({ type: 'blocked', at, by: null, value: str(d.kind) }); break
      case 'item.cancelled': out.push({ type: 'cancelled', at, by, value: str(d.reason) }); break
      case 'brief.expired': out.push({ type: 'expired', at, by: null, value: null }); break
      case 'item.transition':
        if (d.to === 'merged') out.push({ type: 'merged', at, by: null, value: null })
        else if (d.to === 'failed') out.push({ type: 'failed', at, by: null, value: str(e.reason) })
        else if (d.to === 'cancelled') { const row: PlainEvent = { type: 'cancelled', at, by: null, value: str(e.reason) }; moved.push(row); out.push(row) }
        break
    }
  }
  // A step that never ended once the run is over did not finish: it stopped.
  if (over) for (const r of open.values()) r.state = 'stopped'
  // A move to cancelled says so only when no `item.cancelled` or `brief.expired` row already does.
  const said = out.some(r => r.type === 'expired' || (r.type === 'cancelled' && !moved.includes(r)))
  return said ? out.filter(r => r.type === 'step' || !moved.includes(r)) : out
}

/** A step row's words: "Running…", "Completed in 3 min", "Failed after 40 s", "Stopped". */
export function stepText(s: StepEvent): string {
  const t = s.wallMs !== null && s.wallMs > 0 ? formatMs(s.wallMs) : null
  if (s.state === 'running') return 'Running…'
  if (s.state === 'ok') return t ? `Completed in ${t}` : 'Completed'
  if (s.state === 'failed') return t ? `Failed after ${t}` : 'Failed'
  if (s.state === 'killed') return t ? `Killed after ${t}` : 'Killed'
  if (s.state === 'stopped') return 'Stopped'
  return t ? `Ended (${s.state}) after ${t}` : `Ended (${s.state})`
}

/* ---------- the page's fields ---------- */

/** The door the request came through: the `@door` of the `item.created` actor, when the console can read it. */
function doorOf(events: readonly ItemEvent[] | null | undefined): string | null {
  const created = Array.isArray(events) ? events.find(e => e?.event === 'item.created') : undefined
  const m = created && typeof created.actor === 'string' ? /@([a-z][a-z0-9-]{0,19})$/.exec(created.actor) : null
  return m ? m[1] : null
}

/** Spend as the page shows it: the run's priced calls (`spendUsd`), else the harness-reported list price. */
export interface Spend { usd: number; listPrice: boolean; budgetUsd: number | null }

export interface RunDetailView {
  key: string
  title: string | null
  app: string | null
  state: DetailState | null
  /** The brief's intent, with the line under it: route, created, door. */
  intent: string | null
  route: string | null
  createdAt: string | null
  updatedAt: string | null
  door: string | null
  acceptance: string[]
  timeline: TimelineEvent[]
  footer: Footer
  pr: { number: number; href: string | null } | null
  tier: string | null
  wouldAutoMerge: boolean | null
  blockers: string[]
  takenBackBy: string | null
  /** The run's open questions, while it waits on answers. */
  questions: number | null
  stop: { reason: string | null; blocker: string | null; stepError: string | null } | null
  runId: string | null
  origin: 'person' | 'agent' | null
  modelRoute: string | null
  modelId: string | null
  isolation: string | null
  egress: string | null
  containment: string | null
  deniedEgress: number | null
  elapsedMs: number | null
  spend: Spend | null
  calls: number | null
  callCap: number | null
}

/**
 * Everything the page shows, from one `status {key}` answer. A field the answer lacks is null (or an empty list).
 * The run's own fields come first where the item repeats them (the item's are the same run's, as status rows).
 */
export function toRunDetail(key: string, d: ItemStatusResponse): RunDetailView {
  const item = d.item ?? {}
  const run = d.run ?? null
  const brief = d.brief ?? null
  const state = detailState(d)
  const prNumber = num(run?.prNumber) ?? num(item.prNumber)
  const reason = str(run?.reason) ?? str(item.reason)
  const blocker = run?.blocker && typeof run.blocker === 'object' ? run.blocker as { kind?: unknown; reason?: unknown } : null
  const blockerText = blocker ? [str(blocker.kind), str(blocker.reason)].filter(Boolean).join(': ') || null : null
  const stepError = str(d.step?.errorCode)
  const spendUsd = num(item.spendUsd)
  const reported = num(item.reportedCostUsd)
  const questions = state?.wait === 'answer' ? runQuestions(run).length || null : null
  const origin: 'person' | 'agent' | null = item.origin === 'person' ? 'person' : item.origin === 'agent' ? 'agent' : null
  return {
    key,
    title: str(item.title) ?? str(brief?.title),
    app: str(item.app),
    state,
    intent: str(brief?.intent),
    route: str(brief?.route) ?? str(item.route),
    createdAt: str(item.createdAt),
    updatedAt: str(item.updatedAt),
    door: doorOf(d.events),
    acceptance: strs(brief?.acceptance) ?? [],
    timeline: toDetailTimeline(d.events, finished(state) || state?.status === 'failed'),
    footer: footerFor(key, d, state),
    pr: prNumber !== null ? { number: prNumber, href: githubHref(run?.prUrl ?? item.prUrl) } : null,
    tier: str(run?.tier) ?? str(item.tier),
    wouldAutoMerge: bool(run?.wouldAutoMerge) ?? bool(item.wouldAutoMerge),
    blockers: strs(run?.autoMergeBlockers) ?? strs(item.autoMergeBlockers) ?? [],
    takenBackBy: str(item.takenBackBy),
    questions,
    stop: reason || blockerText || stepError ? { reason, blocker: blockerText, stepError } : null,
    runId: str(run?.id),
    origin,
    modelRoute: str(item.modelRoute),
    modelId: str(run?.modelId),
    isolation: str(run?.isolation) ?? str(item.isolation),
    egress: str(run?.egress) ?? str(item.egress),
    containment: str(run?.containment) ?? str(item.containment),
    deniedEgress: num(run?.deniedEgress) ?? num(item.deniedEgress),
    elapsedMs: num(run?.elapsedMs),
    spend: spendUsd !== null ? { usd: spendUsd, listPrice: false, budgetUsd: num(item.budgetUsd) }
      : reported !== null ? { usd: reported, listPrice: true, budgetUsd: num(item.budgetUsd) } : null,
    calls: num(item.calls),
    callCap: num(item.callCap),
  }
}

/** "$1.84". */
export const usd = (n: number): string => `$${n.toFixed(2)}`
/** "3 min" from a run's elapsedMs; null for none. */
export const runTime = (msValue: number | null): string | null => (msValue !== null && msValue > 0 ? formatMs(msValue) : null)
