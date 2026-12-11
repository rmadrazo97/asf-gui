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

/** status.health.export as @asf/api serves it: telemetry export on or off, its queue and the oldest queued age. */
export interface ExportHealth {
  on: boolean
  backlog: number
  oldestAgeSeconds: number | null
  /** OTLP endpoint, only if the factory ever reports it (it does not today). Shown as origin only. */
  host?: string | null
}

export const HEALTH_COMPONENTS = ['postgres', 'vm', 'harnessPin', 'config', 'ciCheck', 'export', 'localMode'] as const
export type HealthComponent = (typeof HEALTH_COMPONENTS)[number]

export type StatusHealth = { [K in Exclude<HealthComponent, 'export'>]: HealthCheck } & {
  export: ExportHealth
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
  /** Langfuse trace of the item's latest run; not served today, linked only if it ever appears. */
  traceUrl?: string | null
  traceId?: string | null
  /** Fix steps the item's latest run took, when the factory reports it. */
  fixSteps?: number | null
}

/**
 * One live step in status.liveStep (null, one object, or a list): the item key and the step kind.
 * Other fields are read only when present.
 */
export interface LiveStep {
  key?: string | null
  kind?: string | null
  step?: string | null
  app?: string | null
  agent?: string | null
  lane?: string | null
  startedAt?: string | null
  [field: string]: unknown
}

export interface StatusResponse {
  kind: string
  health: StatusHealth
  paused: boolean
  pauseReason: string | null
  dailyRuns: { used: number; cap: number }
  liveStep: unknown
  /** Step slots in use and their cap ({used, cap}), when the factory reports them. */
  slots?: unknown
  /** The review agent's kit and its state, when the factory reports it. */
  reviewAgent?: unknown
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
  traceUrl?: string | null
  traceId?: string | null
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

/**
 * One heartbeat row as @asf/api serves it. `n` fixes the meaning (1 changes released, 2 lead time median
 * in hours, 3 change fail rate 0..1, 4 review wait median in hours, 5 merge rate 0..1, 6 model cost per
 * accepted change in USD, 7 review minutes per accepted change, 8 health-gate trips); rows may be missing.
 */
export interface HeartbeatRow {
  n?: number
  label?: string
  value: number | null
  count?: number | null
  note?: string | null
  /** Legacy fields the Overview heartbeat still reads when present; the live factory does not send them. */
  metric?: string
  unit?: 'count' | 'hours' | 'percent' | 'usd'
  events?: number | null
  /** Oldest first, one point per day; null when the metric is not measured. */
  trend?: number[] | null
}

export interface DigestResponse {
  /** {week, start, end, weeks, countsOnly, early} from the live factory. */
  window: unknown
  heartbeat: HeartbeatRow[]
  localMode: unknown
  /** Gate refusals in the week, per check. */
  refusals?: { check: string; count: number }[]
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
  /** The runner every lane uses: harness type and version, model tier and limits (factory.yaml spec.runners.default). */
  runner: {
    harnessVersion: string
    type?: string | null
    model?: string | null
    limits?: { maxTurns?: number | null; timeoutMinutes?: number | null } | null
    [field: string]: unknown
  }
  /** Lanes by name, e.g. development: {triggers, agent, intake, maxOpenPRs}. */
  lanes: unknown
  dailyRunCap: number | null
  pack: { ref: string; [field: string]: unknown }
  sandbox: unknown
}
