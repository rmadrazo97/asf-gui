// Response shapes of the four read-only /v1 actions the console calls, mirroring the row types
// of the factory's @asf/api package (core/packages/api). Only the fields the console reads are
// listed; keep them in sync with that package. Every field the console can live without is
// optional, so a missing field degrades to "—" instead of breaking a view.
import type { ItemState, RunState, Route, Tier, WaitKind } from './data.ts'

export type StepState = 'done' | 'running' | 'failed' | 'pending' | 'skipped'

export interface StepRow {
  step: string
  state: StepState
  startedAt?: string | null
  endedAt?: string | null
  note?: string | null
}

export interface OpenItemRow {
  key: string
  app: string
  title: string | null
  state: ItemState
  route: Route | null
  runState: RunState | null
  waitKind: WaitKind | null
  agent: string | null
  prNumber: number | null
  reviewTier: Tier | null
  tierReason?: string | null
  failReason?: string | null
  updatedAt: string
  steps?: StepRow[]
}

export interface RunListRow {
  runId: string
  itemKey: string | null
  agent: string
  step: string
  state: RunState
  startedAt: string | null
  endedAt: string | null
  costUsd: number | null
  isolation: string
  egress: string
}

export interface AgentRow {
  name: string
  description: string
  state: 'idle' | 'running' | 'waiting' | 'scheduled'
  note?: string | null
}

export type StatusLevel = 'ok' | 'warn' | 'fail' | 'off' | 'info'

export interface StatusLine {
  name: string
  level: StatusLevel
  value: string
  detail?: string | null
}

export interface StatusResponse {
  owner: string
  app: string
  mode: string
  harness?: string | null
  pack?: string | null
  dailyRuns?: { used: number; limit: number } | null
  lines: StatusLine[]
  items: OpenItemRow[]
  runs: RunListRow[]
  agents: AgentRow[]
}

export type NeedsYouKind = 'accept' | 'answer' | 'review' | 'raised'

export interface NeedsYouRow {
  kind: NeedsYouKind
  itemKey: string
  /** Absent for agent-raised items by design: the console shows no title for them. */
  title?: string | null
  detail?: string | null
  command: string
  prNumber?: number | null
  reviewTier?: Tier | null
}

export interface NeedsYouResponse {
  rows: NeedsYouRow[]
}

export interface HeartbeatRow {
  metric: string
  value: number | null
  unit: 'count' | 'hours' | 'percent' | 'usd'
  events?: number | null
  note?: string | null
  /** Oldest first, one point per day; null when the metric is not measured. */
  trend?: number[] | null
}

export interface EventRow {
  at: string
  kind: string
  text: string
}

export interface DigestResponse {
  heartbeat: HeartbeatRow[]
  events: EventRow[]
}

export interface ConfigFileRow {
  path: string
  text: string
}

export interface ModuleRow {
  id: string
  what: string
  on: boolean
  switch: string
}

export interface RepoRef {
  owner: string
  name: string
}

export interface ConfigResponse {
  appliedSha: string | null
  /** The factory's control repo (the one holding .factory/); identifies which factory this is. */
  controlRepo?: RepoRef | null
  files: ConfigFileRow[]
  modules: ModuleRow[]
}
