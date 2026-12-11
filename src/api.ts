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
  /** OTLP endpoint of the export check, when the factory reports it (assumed name; see DIGEST_SERIES). Shown as origin only. */
  host?: string | null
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
  /** Langfuse trace of the item's latest run, when the factory reports it (assumed names). */
  traceUrl?: string | null
  traceId?: string | null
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
 * One heartbeat row. The Overview reads `metric`/`unit`/`trend`; the Metrics view reads rows by `metric` and
 * `unit` (DIGEST_SERIES). The `n`-numbered fields are not confirmed in this repo. When present, `n` fixes the meaning (1 changes released, 2 lead time median
 * in hours, 3 change fail rate 0..1, 4 review wait median in hours, 5 merge rate 0..1, 6 model cost per
 * accepted change in USD, 7 review minutes per accepted change, 8 health-gate trips); rows may be missing.
 */
export interface HeartbeatRow {
  n?: number
  label?: string
  value: number | null
  count?: number | null
  note?: string | null
  /** Read by the Overview heartbeat and by DIGEST_SERIES (agent hours, spend). */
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
  /** Run counts of the week (`runs`, `merged`, `failed`); names assumed, see DIGEST_SERIES in src/metrics.ts. */
  counts?: Record<string, number | null>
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
