// Maps /v1/status, /v1/needs-you and /v1/config onto the Agents and Runs screens. Pure, so it can be tested.
// A field the factory does not send stays null (or undefined where "none" and "missing" differ) and the
// screens show it as "unavailable", never as sample data.
import type { ConfigResponse, LiveStep, NeedsYouResponse, StatusItem, StatusResponse } from './api.ts'
import type { Item } from './data.ts'
import { duration, toItem } from './live.ts'

export type RunGroup = 'live' | 'waiting' | 'finished'
export const RUN_GROUPS: RunGroup[] = ['live', 'waiting', 'finished']

/** One row of the Runs screen: the latest run of one item. */
export interface RunView {
  key: string
  /** null: unavailable. */
  app: string | null
  /** The run state (status item runState), or the item state when there is no run state; null: unavailable. */
  state: string | null
  group: RunGroup
  /** null: not waiting; undefined: unavailable. */
  wait: string | null | undefined
  /** Step kind, from status.liveStep or the needs-you failed-run row; null: unavailable. */
  step: string | null
  /** Elapsed time of the live step; null: unavailable. */
  elapsed: string | null
  /** null: no pull request; undefined: unavailable. */
  pr: number | null | undefined
  prUrl: string | null
  /** null: unavailable. */
  fixSteps: number | null
  /** Cost the harness reported, "$0.90"; null when the run reports none. */
  cost: string | null
  /** Milliseconds of updatedAt, for ordering; null when missing. */
  updatedMs: number | null
  origin: string | null
  /** The item, for ItemDetailPanel. */
  item: Item
}

/** One card of the Agents screen: one lane's agent. */
export interface AgentCard {
  lane: string
  agent: string
  /** null: unavailable. */
  intake: string | null
  /** Review agent kit and state from status.reviewAgent; null: unavailable. */
  review: string | null
  harnessType: string | null
  harnessVersion: string | null
  modelTier: string | null
  maxTurns: number | null
  timeoutMinutes: number | null
  /** Live steps of this agent; empty: idle; null: unavailable. */
  now: { key: string | null; kind: string | null; elapsed: string | null }[] | null
  /** "used/cap" from status.slots; null: unavailable. */
  slots: string | null
  /** Latest finished runs for this agent, newest first; null: unavailable. */
  outcomes: RunView[] | null
}

const str = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x : null)
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)
const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : null)
const time = (iso: unknown): number | null => { const s = str(iso); if (!s) return null; const t = Date.parse(s); return Number.isNaN(t) ? null : t }

const FINISHED = new Set(['done', 'failed', 'cancelled', 'merged'])

/** status.liveStep as a list: null or missing is none, one object is one step. */
export function liveSteps(x: unknown): LiveStep[] {
  if (Array.isArray(x)) return x.filter((s): s is LiveStep => !!obj(s))
  const o = obj(x)
  return o ? [o as LiveStep] : []
}

const stepKind = (s: LiveStep): string | null => str(s.kind) ?? str(s.step)

export function runGroup(r: StatusItem, live: boolean): RunGroup {
  const st = str(r.runState) ?? str(r.state)
  if (live || st === 'running') return 'live'
  if (st && FINISHED.has(st)) return 'finished'
  return 'waiting'
}

/** One RunView per status item. */
export function toRunView(r: StatusItem, now: number, steps: LiveStep[], needs?: NeedsYouResponse | null): RunView {
  const live = steps.find(s => str(s.key) === r.key)
  const failed = Array.isArray(needs?.rows) ? needs.rows.find(n => n?.kind === 'failed-run' && n.key === r.key) : undefined
  const reported = num(r.reportedUsd)
  return {
    key: r.key,
    app: str(r.app),
    state: str(r.runState) ?? str(r.state),
    group: runGroup(r, !!live),
    wait: 'waitKind' in r ? str(r.waitKind) : undefined,
    step: (live && stepKind(live)) ?? (failed ? str((failed as { step?: unknown }).step) : null),
    elapsed: live && time(live.startedAt) !== null ? duration(live.startedAt, null, now) : null,
    pr: 'prNumber' in r ? num(r.prNumber) : undefined,
    prUrl: str(r.prUrl),
    fixSteps: num(r.fixSteps),
    cost: reported === null ? null : `$${reported.toFixed(2)}`,
    updatedMs: time(r.updatedAt),
    origin: str(r.origin),
    item: toItem(r, now),
  }
}

/** Every run: live first, then waiting, then finished; newest first within each group. */
export function toRunViews(status: StatusResponse, now: number, needs?: NeedsYouResponse | null): RunView[] {
  const steps = liveSteps(status.liveStep)
  const items = Array.isArray(status.items) ? status.items.filter(i => obj(i) && typeof i.key === 'string') : []
  return items
    .map(r => toRunView(r, now, steps, needs))
    .sort((a, b) => RUN_GROUPS.indexOf(a.group) - RUN_GROUPS.indexOf(b.group) || (b.updatedMs ?? 0) - (a.updatedMs ?? 0))
}

export interface RunFilter { state: string | null; app: string | null }

/** Narrows the run list by state and by app; null means any. */
export function filterRuns(runs: RunView[], f: RunFilter): RunView[] {
  return runs.filter(r => (f.state === null || r.state === f.state) && (f.app === null || r.app === f.app))
}

/** The distinct values a filter chip row offers, in first-seen order. */
export function chipValues(runs: RunView[], field: 'state' | 'app'): string[] {
  return [...new Set(runs.map(r => r[field]).filter((v): v is string => v !== null))]
}

/** status.reviewAgent as one line: "kit · state"; null when missing. */
export function reviewAgentText(x: unknown): string | null {
  if (typeof x === 'string') return str(x)
  const o = obj(x)
  if (!o) return null
  const kit = str(o.kit) ?? str(o.agent) ?? str(o.name)
  const state = str(o.state) ?? str(o.status) ?? (typeof o.enabled === 'boolean' ? (o.enabled ? 'on' : 'off') : null)
  const parts = [kit, state].filter((p): p is string => !!p)
  return parts.length ? parts.join(' · ') : null
}

/** status.slots as "used/cap"; null when missing. */
export function slotsText(x: unknown): string | null {
  const o = obj(x)
  const used = num(o?.used), cap = num(o?.cap)
  return used !== null && cap !== null ? `${used}/${cap}` : null
}

/**
 * One card per lane that names an agent, in config.lanes order. Null when config or its lanes are missing.
 * A live step or finished run belongs to a card by its lane or agent; when the data does not say and there
 * is only one card, it belongs to that card. Finished runs belong to a lane whose triggers include their origin.
 */
export function toAgentCards(status: StatusResponse, config: ConfigResponse | null | undefined, runs: RunView[], now: number, limit = 5): AgentCard[] | null {
  const lanes = obj(config?.lanes)
  if (!config || !lanes) return null
  const runner = obj(config.runner)
  const limits = obj(runner?.limits)
  const steps = 'liveStep' in status ? liveSteps(status.liveStep) : null
  const hasItems = Array.isArray(status.items)
  const named = Object.entries(lanes)
    .map(([lane, v]) => [lane, obj(v)] as const)
    .filter((e): e is readonly [string, Record<string, unknown>] => !!e[1] && !!str(e[1].agent))
  const single = named.length === 1
  return named.map(([lane, l]) => {
    const agent = str(l.agent)!
    const intake = str(l.intake)
    const triggers = Array.isArray(l.triggers) ? l.triggers.filter((t): t is string => typeof t === 'string') : null
    const mine = (s: LiveStep) => {
      const sl = str(s.lane), sa = str(s.agent)
      if (sl || sa) return sl === lane || sa === agent || (!!intake && sa === intake)
      return single
    }
    const ownsRun = (r: RunView) => (r.origin && triggers ? triggers.includes(r.origin) : single)
    return {
      lane, agent, intake,
      review: reviewAgentText(status.reviewAgent),
      harnessType: str(runner?.type),
      harnessVersion: str(runner?.harnessVersion),
      modelTier: str(runner?.model),
      maxTurns: num(limits?.maxTurns),
      timeoutMinutes: num(limits?.timeoutMinutes),
      now: steps === null ? null : steps.filter(mine).map(s => ({
        key: str(s.key), kind: stepKind(s), elapsed: time(s.startedAt) !== null ? duration(s.startedAt, null, now) : null,
      })),
      slots: slotsText(status.slots),
      outcomes: hasItems
        ? runs.filter(r => r.group === 'finished' && ownsRun(r)).sort((a, b) => (b.updatedMs ?? 0) - (a.updatedMs ?? 0)).slice(0, limit)
        : null,
    }
  })
}
