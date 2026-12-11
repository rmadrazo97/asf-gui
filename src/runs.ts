// Maps /v1/status and /v1/config onto the Agents and Runs screens. Pure, so it can be tested.
// Only fields @asf/api serves are read; a field it does not send is never invented, and a whole
// response that is missing makes its screen say "unavailable", never sample data.
import type { ConfigResponse, LiveStep, Runner, StatusItem, StatusResponse } from './api.ts'
import type { Item } from './data.ts'
import { duration, toItem } from './live.ts'

export type RunGroup = 'live' | 'waiting' | 'finished'
export const RUN_GROUPS: RunGroup[] = ['live', 'waiting', 'finished']

/** One row of the Runs screen: the latest run of one item. */
export interface RunView {
  key: string
  /** null: unavailable. */
  app: string | null
  /** The run state (status item runState): queued, running, waiting, done, failed or cancelled. */
  state: string
  group: RunGroup
  /** The wait kind; null when not waiting. */
  wait: string | null
  /** Step kind, only when status.liveStep is this run; null otherwise ("—"). */
  step: string | null
  /** Elapsed time of the live step; null when this run is not the live step ("—"). */
  elapsed: string | null
  /** null: no pull request. */
  pr: number | null
  prUrl: string | null
  /** Fix steps: /v1/status does not report them per item, so always null ("—"). */
  fixSteps: number | null
  /** Cost the harness reported, "$0.90"; null (and not shown) when the run reports none. */
  cost: string | null
  /** Milliseconds of updatedAt, for ordering; null when missing. */
  updatedMs: number | null
  /** Who asked for the item: person ("by you") or agent ("by agent"); null when not said. */
  origin: 'person' | 'agent' | null
  /** The item, for ItemDetailPanel. */
  item: Item
}

/** status.liveStep as shown on the development card: "now: KEY kind, elapsed". */
export interface NowStep { key: string; kind: string; elapsed: string | null }

/** One card of the Agents screen. */
export interface AgentCard {
  id: 'development' | 'attended' | 'review'
  /** The agent the card shows: implementer, your session, or the review agent. */
  agent: string
  /** The lane in config.lanes; null for the review agent, which has none. */
  lane: string | null
  /** Where the agent comes from, e.g. "core pack". */
  source: string
  /** The intake kit that sizes work before the agent; null when the card has none. */
  intake: string | null
  /** running or idle (development), on or off (attended, review), or "kit missing" (review); null: unavailable. */
  state: string | null
  /** Open pull requests the lane allows; null when the card has no lane or the lane is off. */
  maxOpenPRs: number | null
  /** The runner from config.runner; null: unavailable. Only the development card has one. */
  runner?: Runner | null
  /** The live step; null: idle; undefined: unavailable. Only the development card has one. */
  now?: NowStep | null | undefined
  /** Latest finished runs, newest first; null: unavailable. Only the development card has them. */
  outcomes?: RunView[] | null
  /** What the card is for, one short line. */
  note: string
}

const str = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x : null)
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)
const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : null)
const time = (iso: unknown): number | null => { const s = str(iso); if (!s) return null; const t = Date.parse(s); return Number.isNaN(t) ? null : t }

const WAITING = new Set(['queued', 'waiting'])
const FINISHED_RUN = new Set(['done', 'failed', 'cancelled'])
const FINISHED_ITEM = new Set(['merged', 'failed', 'cancelled'])

/** status.liveStep as one step, or null when no step is live or the field is malformed. */
export function liveStepOf(x: unknown): LiveStep | null {
  const o = obj(x)
  const key = str(o?.key), kind = str(o?.kind)
  return key && kind ? { key, kind, startedAt: str(o?.startedAt) ?? '' } : null
}

/**
 * The Runs group of an item's run: live when it is the live step or its run is running; waiting when
 * queued or waiting; finished when done, failed or cancelled (merged, failed, cancelled items).
 * A run state outside the @asf/api enum falls back on the item state. Null: the item has no run.
 */
export function runGroup(r: StatusItem, isLive: boolean): RunGroup | null {
  const run = str(r.runState)
  if (!run) return null
  if (isLive || run === 'running') return 'live'
  if (WAITING.has(run)) return 'waiting'
  if (FINISHED_RUN.has(run) || FINISHED_ITEM.has(r.state)) return 'finished'
  return 'waiting'
}

const originOf = (x: unknown): RunView['origin'] => (x === 'person' || x === 'agent' ? x : null)

/** One RunView per status item that has a run; null for items with none (created, triaged). */
export function toRunView(r: StatusItem, now: number, live: LiveStep | null): RunView | null {
  const isLive = !!live && live.key === r.key
  const group = runGroup(r, isLive)
  if (!group) return null
  const reported = num(r.reportedUsd)
  return {
    key: r.key,
    app: str(r.app),
    state: str(r.runState)!,
    group,
    wait: str(r.waitKind),
    step: isLive ? live.kind : null,
    elapsed: isLive && time(live.startedAt) !== null ? duration(live.startedAt, null, now) : null,
    pr: num(r.prNumber),
    prUrl: str(r.prUrl),
    fixSteps: null,
    cost: reported === null ? null : `$${reported.toFixed(2)}`,
    updatedMs: time(r.updatedAt),
    origin: originOf(r.origin),
    item: toItem(r, now),
  }
}

/** Every run: live first, then waiting, then finished; newest first within each group. Items with no run are left out. */
export function toRunViews(status: StatusResponse, now: number): RunView[] {
  const live = liveStepOf(status.liveStep)
  const items = Array.isArray(status.items) ? status.items.filter(i => obj(i) && typeof i.key === 'string') : []
  return items
    .map(r => toRunView(r, now, live))
    .filter((r): r is RunView => r !== null)
    .sort((a, b) => RUN_GROUPS.indexOf(a.group) - RUN_GROUPS.indexOf(b.group) || (b.updatedMs ?? 0) - (a.updatedMs ?? 0))
}

/**
 * The one-line sentence of a run row: run state, wait kind, the live step with its elapsed time,
 * the pull request and the reported cost. Parts the run does not have are left out.
 */
export function runSentence(r: RunView): string {
  return [
    `run ${r.state.replace('_', ' ')}`,
    r.wait && `waiting for ${r.wait}`,
    r.step && `step ${r.step}${r.elapsed ? `, ${r.elapsed}` : ''}`,
    r.pr !== null && `PR #${r.pr}`,
    r.fixSteps !== null && `${r.fixSteps} fix steps`,
    r.cost && `cost ${r.cost}`,
  ].filter(Boolean).join(' · ')
}

export interface RunFilter { state: string | null; app: string | null }

/** Narrows the run list by run state and by app; null means any. */
export function filterRuns(runs: RunView[], f: RunFilter): RunView[] {
  return runs.filter(r => (f.state === null || r.state === f.state) && (f.app === null || r.app === f.app))
}

/** The distinct values a filter chip row offers, in first-seen order. */
export function chipValues(runs: RunView[], field: 'state' | 'app'): string[] {
  return [...new Set(runs.map(r => r[field]).filter((v): v is string => v !== null))]
}

/** The core pack's fixed kits on the development lane. */
export const DEV_AGENT = 'implementer'
export const DEV_INTAKE = 'triage'

/**
 * The Agents screen: the development lane's implementer (with the runner, the live step and recent outcomes),
 * the attended lane (your own sessions) and the review agent. Null when /v1/config or its lanes are missing.
 */
export function toAgentCards(status: StatusResponse, config: ConfigResponse | null | undefined, runs: RunView[], now: number, limit = 5): AgentCard[] | null {
  const lanes = obj(config?.lanes)
  if (!config || !lanes) return null
  const cards: AgentCard[] = []
  const dev = obj(lanes.development)
  if (dev) {
    const step = 'liveStep' in status ? liveStepOf(status.liveStep) : undefined
    const runner = obj(config.runner) ? config.runner : null
    cards.push({
      id: 'development', agent: DEV_AGENT, lane: 'development', source: 'core pack', intake: DEV_INTAKE,
      state: step === undefined ? null : step ? 'running' : 'idle',
      maxOpenPRs: num(dev.maxOpenPRs),
      runner,
      now: step === undefined ? undefined
        : step && { key: step.key, kind: step.kind, elapsed: time(step.startedAt) !== null ? duration(step.startedAt, null, now) : null },
      outcomes: Array.isArray(status.items)
        ? runs.filter(r => r.group === 'finished').sort((a, b) => (b.updatedMs ?? 0) - (a.updatedMs ?? 0)).slice(0, limit)
        : null,
      note: 'Builds each factory run on a factory/ branch; triage sizes the request first.',
    })
  }
  if ('attended' in lanes) {
    const att = obj(lanes.attended)
    cards.push({
      id: 'attended', agent: 'your session', lane: 'attended', source: 'your own Claude Code session', intake: null,
      state: att ? 'on' : 'off', maxOpenPRs: att ? num(att.maxOpenPRs) : null,
      note: att ? 'Session lane: you drive one item in your own session, on a session/ branch.' : 'Session lane is off.',
    })
  }
  // status.reviewAgent is present only while the policy turns the review agent on; kit says whether
  // the locked core pack has its core:review kit. Absent: off.
  const kit = str(obj(status.reviewAgent)?.kit)
  cards.push({
    id: 'review', agent: 'review agent', lane: null, source: 'core pack', intake: null,
    state: kit === 'ok' ? 'on' : kit === 'missing' ? 'kit missing' : 'off', maxOpenPRs: null,
    note: kit === 'ok' ? 'Reviews run pull requests.'
      : kit === 'missing' ? 'Turned on, but the locked core pack has no core:review kit, so agent reviews are refused.' : 'Off.',
  })
  return cards
}
