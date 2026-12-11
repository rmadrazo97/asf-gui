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
  runner: { harnessVersion: string; [field: string]: unknown }
  lanes: unknown
  dailyRunCap: number | null
  pack: { ref: string; [field: string]: unknown }
  sandbox: unknown
}

/* ---------- /v1/status with {"key": "<KEY>"}: one item ---------- */

/** A question parked on a run while it waits on `answer` (QuestionViewSchema): masked text and the step's recommended answer. */
export interface RunQuestion {
  n: number
  text: string
  recommended: string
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
  [field: string]: unknown
}

/** The item's current step only. `state` is running, ok, failed or killed. */
export interface ItemStep {
  kind?: string | null
  seq?: number | null
  state?: string | null
  startedAt?: string | null
  endedAt?: string | null
}

/** BriefViewSchema: `questions` are plain strings, the suggested answer in a trailing `[…]`. */
export interface ItemBrief {
  route?: string | null
  title?: string | null
  intent?: string | null
  acceptance?: string[] | null
  questions?: string[] | null
  status?: 'draft' | 'accepted' | 'superseded' | (string & {}) | null
  [field: string]: unknown
}

/**
 * One log row (RunLogEntryWireSchema). Step rows are `step.started` / `step.ended`; their `kind`,
 * `wallMs` and end `state` live under `data`.
 */
export interface ItemEvent {
  id?: number
  at?: string | null
  event?: string | null
  decision?: string | null
  reason?: string | null
  actor?: string | null
  runId?: string | null
  stepId?: string | null
  data?: Record<string, unknown> | null
}

export interface ItemStatusResponse {
  kind: 'item'
  item?: (Partial<StatusItem> & { [field: string]: unknown }) | null
  brief?: ItemBrief | null
  run?: ItemRun | null
  step?: ItemStep | null
  events?: ItemEvent[] | null
  lastLogId?: number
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

/*
 * The three actions below are read-only actions of @asf/api (they are in docs/api/v1-schemas.json, which lists
 * only non-mutating actions). They feed the Machines and Context screens. Every field is optional here so a
 * field the factory leaves out shows as "not reported" instead of breaking the screen.
 */

/* ---------- POST /v1/slots ---------- */

export type CheckStatus = 'ok' | 'fail' | 'unknown'

export interface SlotRow {
  slot?: number
  vm?: CheckStatus | (string & {})
  rule?: string
  /** Toolchains the slot's VM holds; null when the factory could not tell. */
  toolchains?: string[] | null
  login?: 'ok' | 'broken' | 'unknown' | (string & {})
  /** The step running in this slot now; null when the slot is idle. */
  liveStep?: { key?: string; kind?: string } | null
}

export interface SlotsResponse {
  slots?: SlotRow[]
}

/* ---------- POST /v1/vm/toolchains ---------- */

/** What one app declares in its config (apps.<app>.toolchains). */
export interface DeclaredToolchains {
  node?: number
  rust?: string
  rustComponents?: string[]
  packages?: string[]
  postgres?: number
}

export interface VmToolchainsResponse {
  appliedCommit?: string | null
  apps?: { name?: string; toolchains?: DeclaredToolchains }[]
  /** The VM toolchain check: what was wanted and what the VM was found to hold; null when not run. */
  check?: {
    status?: CheckStatus | (string & {})
    rule?: string
    wanted?: { node?: number; rust?: string | null }
    found?: { node?: string | null; rust?: string | null } | null
  } | null
}

/* ---------- POST /v1/learn/suggestions ---------- */

export interface LearnSuggestion {
  app?: string
  route?: string
  /** Briefs accepted unchanged on this route in the last `days` days. */
  accepted?: number
  days?: number
  rule?: { app?: string; routes?: string[]; requesters?: string[]; expires?: string }
  snippet?: string
}

export interface LearnSuggestionsResponse {
  suggestions?: LearnSuggestion[]
}

/* ---------- status.health parts as @asf/api serves them ---------- */

/** One status.health.ciCheck row: the app's CI runner check. */
export interface CiCheckRow {
  status?: CheckStatus | (string & {})
  rule?: string
  app?: string
  failures?: { file?: string; line?: number | null; rule?: string; fix?: string }[]
}

/** status.health.localMode: present only when the factory runs in local mode. */
export interface LocalModeHealth {
  mode?: string
  route?: string
  protectionsOff?: string[]
}
