// Response shapes of the four read-only /v1 actions the console calls, as served by the live
// factory (@asf/api, core/packages/api). Top-level fields follow what the live service returns;
// nested fields the console does not depend on are optional, so a missing field degrades to "—"
// instead of breaking a view. The live API carries no route, agent, steps, run list, agents,
// event feed, config file text or modules: the console shows those as unavailable in Live mode.

/* ---------- /v1/status ---------- */

/** One component check. `status` is the factory's own word for it (ok, warn, fail, off, …). */
export interface HealthCheck {
  status: string
  detail?: string | null
  message?: string | null
  reason?: string | null
}

export const HEALTH_COMPONENTS = ['postgres', 'vm', 'harnessPin', 'config', 'ciCheck', 'export', 'localMode'] as const
export type HealthComponent = (typeof HEALTH_COMPONENTS)[number]

export type StatusHealth = { [K in HealthComponent]: HealthCheck } & {
  extraUsageOffConfirmedAt: string | null
}

export interface StatusItem {
  key: string
  app: string
  state: string
  reason: string | null
  title: string | null
  runState: string | null
  waitKind: string | null
  tier: string | null
  prNumber: number | null
  prUrl: string | null
  updatedAt: string
  origin: string | null
  isolation: string | null
  egress: string | null
  containment: string | null
  deniedEgress: number | string[] | null
  modelRoute: string | null
  spendUsd: number | null
  reportedUsd: number | null
  wouldAutoMerge: boolean | null
  autoMergeBlockers: string[] | null
}

export interface StatusResponse {
  kind: string
  health: StatusHealth
  paused: boolean
  pauseReason: string | null
  dailyRuns: { used: number; cap: number }
  liveStep: unknown
  items: StatusItem[]
  autoMerge: unknown
}

/* ---------- /v1/needs-you ---------- */

export interface RunPrRow {
  kind: 'run-pr'
  key: string
  app?: string | null
  title?: string | null
  prNumber?: number | null
  prUrl?: string | null
  tier?: string | null
  wouldAutoMerge?: boolean | null
  autoMergeBlockers?: string[] | null
}

export interface FailedRunRow {
  kind: 'failed-run'
  key: string
  app?: string | null
  title?: string | null
  reason?: string | null
  step?: string | null
  runId?: string | null
  failedAt?: string | null
}

export interface SessionBranchRow {
  kind: 'session-branch'
  key?: string | null
  app?: string | null
  branch?: string | null
  prNumber?: number | null
  prUrl?: string | null
  updatedAt?: string | null
}

/** Any other kind the factory may add later; shown generically. */
export interface OtherNeedRow {
  kind: string
  key?: string | null
  [field: string]: unknown
}

export type NeedsYouRow = RunPrRow | FailedRunRow | SessionBranchRow | OtherNeedRow

export interface NeedsYouResponse {
  rows: NeedsYouRow[]
  briefsTotal: number
  openSessionPrs: number
  sessionLane: unknown
  raisedTotal: number
}

/* ---------- /v1/digest ---------- */

export interface HeartbeatRow {
  metric: string
  value: number | null
  unit: 'count' | 'hours' | 'percent' | 'usd'
  events?: number | null
  note?: string | null
  /** Oldest first, one point per day; null when the metric is not measured. */
  trend?: number[] | null
}

export interface DigestResponse {
  window: unknown
  heartbeat: HeartbeatRow[]
  localMode: unknown
  [field: string]: unknown
}

/* ---------- /v1/config ---------- */

export interface ConfigApp {
  name: string
  [field: string]: unknown
}

export interface ConfigResponse {
  controlRepo: unknown
  owner: { login: string; [field: string]: unknown }
  appliedCommit: string | null
  lastFailedCommit: string | null
  problems: unknown[]
  apps: ConfigApp[]
  runner: { harnessVersion: string; [field: string]: unknown }
  lanes: unknown
  dailyRunCap: number | null
  pack: { ref: string; [field: string]: unknown }
  sandbox: unknown
}

/* ---------- /v1/status with {"key": "<KEY>"}: one item ---------- */

/** A question parked on a run while it waits for an answer; `recommended` is the suggested answer. */
export interface RunQuestion {
  n?: number | null
  text?: string | null
  recommended?: string | null
}

/** A question in the brief; its `default` is the recommended answer. */
export interface BriefQuestion {
  n?: number | null
  text?: string | null
  default?: string | null
}

export interface ItemRun {
  state?: string | null
  waitKind?: string | null
  reason?: string | null
  prNumber?: number | null
  prUrl?: string | null
  elapsedMs?: number | null
  createdAt?: string | null
  /** Present while the wait kind is `answer`. */
  questions?: RunQuestion[] | null
}

/** The item's current step only. */
export interface ItemStep {
  kind?: string | null
  seq?: number | null
  state?: string | null
  startedAt?: string | null
  endedAt?: string | null
}

export interface ItemBrief {
  title?: string | null
  intent?: string | null
  acceptance?: string[] | null
  questions?: BriefQuestion[] | null
}

/** One row of the item's event log. Step rows are `step.started` / `step.ended` with the step `kind` and `wallMs`. */
export interface ItemEvent {
  event?: string | null
  type?: string | null
  name?: string | null
  kind?: string | null
  wallMs?: number | null
  at?: string | null
  [field: string]: unknown
}

export interface ItemStatusResponse {
  kind: 'item'
  item?: Partial<StatusItem> | null
  brief?: ItemBrief | null
  run?: ItemRun | null
  step?: ItemStep | null
  events?: ItemEvent[] | null
}

/* ---------- GET /v1/items/<KEY>/explain.json ---------- */

export interface ExplainFlow {
  from: string
  to: string
  label?: string | null
}

export interface ExplainNode {
  id: string
  label: string
  kind?: string | null
  explain?: string | null
  detail?: string | null
  refs?: unknown[] | null
  children?: ExplainNode[] | null
  flow?: ExplainFlow[] | null
}

export interface ExplainDoc {
  version: 1
  title?: string | null
  summary?: string | null
  root: ExplainNode
}

export interface ExplainView {
  key?: string
  stepKind?: string | null
  head?: string | null
  createdAt?: string | null
  doc: ExplainDoc
  code?: unknown
}
