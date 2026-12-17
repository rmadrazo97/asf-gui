// Response shapes of the four read-only /v1 actions the console calls, as served by the live
// factory (@asf/api, core/packages/api). Top-level fields follow what the live service returns;
// nested fields the console does not depend on are optional, so a missing field degrades to "—"
// instead of breaking a view. The live API carries no route, agent, steps, run list, agents,
// event feed, config file text or modules: the console shows those as unavailable in Live mode.

/* ---------- /v1/status ---------- */

/** One component check. `status` is the factory's own word for it (ok, fail, unknown). */
export interface HealthCheck {
  status: string
  /** The rule that failed, when one did. */
  rule?: string
  detail?: string | null
  message?: string | null
  reason?: string | null
}

/** status.health.harnessPin: the pinned harness version and the one found on the machine. */
export interface HarnessPinHealth extends HealthCheck { pinned?: string | null; found?: string | null }
/** status.health.config: the applied commit and the last one that failed to apply. */
export interface ConfigHealth extends HealthCheck { appliedCommit?: string | null; lastFailedCommit?: string | null }

/** One app's CI check in status.health.ciCheck (a list, one entry per app). */
export interface CiCheckHealth {
  status: string
  rule?: string
  app: string
  failures: { file: string; line: number | null; rule: string; fix: string }[]
}

/** status.health.localMode, when the factory runs in local mode: the mode, model route and protections that are off. */
export interface LocalModeHealth {
  mode: string
  route: string
  protectionsOff: string[]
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

export interface StatusHealth {
  postgres: HealthCheck
  vm: HealthCheck
  harnessPin: HarnessPinHealth
  config: ConfigHealth
  ciCheck: CiCheckHealth[]
  extraUsageOffConfirmedAt: string | null
  export?: ExportHealth
  localMode?: LocalModeHealth
}

/** The factory's one sentence about a request and who acts next (nobody: it ended). Shown as it is. */
export interface Plain { text: string; who: 'factory' | 'requester' | 'owner' | 'nobody' | (string & {}) }

/** How far a request is: the steps finished out of six, as a whole percentage. */
export interface Progress {
  percent: number
  step: 'understand' | 'plan' | 'build' | 'check' | 'ready' | 'live' | (string & {})
  /** Why the percentage went down; absent unless work went back to an earlier step. */
  back?: string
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
  /** Who asked for the item: a person, or an agent that raised it. */
  origin?: 'person' | 'agent' | (string & {}) | null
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
  evidence?: string | null
  occurrences?: number
  meterMode?: string | null
  budgetUsd?: number | null
  calls?: number | null
  callCap?: number | null
  /** Both absent from a factory older than them. */
  plain?: Plain
  progress?: Progress
  /** The request whose merged undo took this merged one out again; `state` stays `merged`. Absent: live, or an older factory. */
  takenBackBy?: string
}

/** status.liveStep: the one step running now (local mode runs one at a time), or null. */
export interface LiveStep {
  key: string
  kind: string
  startedAt: string
}

/** status.reviewAgent: the review agent's kit is installed (ok) or missing. Absent: no review agent. */
export interface ReviewAgent { kit: 'ok' | 'missing' | (string & {}) }

/** status.autoMerge: the auto-merge mode and whether each app requires reviews. */
export interface AutoMerge {
  mode: string
  apps: { app: string; reviews: string }[]
}

export interface StatusResponse {
  kind: string
  health: StatusHealth
  paused: boolean
  pauseReason: string | null
  dailyRuns: { used: number; cap: number }
  liveStep: LiveStep | null
  /** Open requests only. */
  items: StatusItem[]
  /** The last merged requests (at most 20), newest first; absent from a factory older than the field. */
  merged?: StatusItem[]
  autoMerge?: AutoMerge | null
  reviewAgent?: ReviewAgent
  appTrackers?: { app: string; repo: { owner: string; name: string }; label: string; state: string }[]
  /** Factory version, only if the factory ever reports it. */
  factoryVersion?: string | null
}

/* ---------- /v1/needs-you ---------- */

/** A change the factory has finished with: only the approval is left (ready), or a person decides something first. */
export interface HandOver { state: 'ready' | 'decision' | (string & {}); reason: string }

export interface RunPrRow {
  kind: 'run-pr'
  id?: string
  key: string
  runId?: string
  tierReasons?: string[]
  /** Run state of the pull request's run, and what it waits for. */
  state?: string
  waitKind?: string | null
  controlPr?: { number: number; url: string }
  needs?: string
  app?: string | null
  title?: string | null
  prNumber?: number | null
  prUrl?: string | null
  tier?: string | null
  wouldAutoMerge?: boolean | null
  autoMergeBlockers?: string[] | null
  /** Absent while the factory still works on the change, or from an older factory. */
  handOver?: HandOver
}

export interface FailedRunRow {
  kind: 'failed-run'
  id?: string
  key: string
  branch?: string | null
  branchUrl?: string | null
  prNumber?: number | null
  prUrl?: string | null
  controlPr?: { number: number; url: string }
  app?: string | null
  title?: string | null
  reason?: string | null
  step?: string | null
  runId?: string | null
  failedAt?: string | null
  traceUrl?: string | null
  traceId?: string | null
  /** Always `decision` here: a failed run is never ready. */
  handOver?: HandOver
}

export interface SessionBranchRow {
  kind: 'session-branch'
  id?: string
  key?: string | null
  branchUrl?: string | null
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
  forgeUnavailable?: boolean
  raisedUnverified?: number
  raisedPending?: number
  raisedPrivate?: number
  /** Budget lines the owner should see (at most 8 strings). */
  budget?: unknown[]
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

/**
 * The three numbers of the Results page, over the `merged` requests of the digest's window. Null: not known, or
 * hidden by the factory's rules; never to be shown as zero.
 */
export interface DigestResults {
  merged: number
  /** How often somebody had to act per merged request (mean). */
  timesNeeded: number | null
  /** Hours from the request to its merge (median). */
  hoursToLive: number | null
  /** The part of that time spent waiting for somebody, 0 to 1. */
  waitingShare: number | null
}

export interface DigestResponse {
  /** {week, start, end, weeks, countsOnly, early} from the live factory. */
  window: unknown
  heartbeat: HeartbeatRow[]
  localMode: unknown
  /** Gate refusals in the week, per check. */
  refusals?: { check: string; count: number }[]
  /** Absent from a factory older than the field. */
  results?: DigestResults
  [field: string]: unknown
}

/* ---------- /v1/config ---------- */

export interface ConfigApp {
  name: string
  [field: string]: unknown
}

/** config.runner: the one runner every factory step uses (factory.yaml spec.runners.default). */
export interface Runner {
  harnessType: string
  harnessVersion: string
  modelTier: string
  modelId: string | null
  maxTurns: number
  timeoutMinutes: number
}

/** config.lanes: the development lane (factory runs) and the attended lane (your own sessions; null when off). */
export interface Lanes {
  development: { maxOpenPRs: number }
  attended: { maxOpenPRs: number } | null
}

/** config.sandbox: the sandbox adapter and what it delivers. */
export interface SandboxConfig {
  adapter: string
  delivers: { isolation: string; egress: string }
  containment: string
  lane: { isolation: string; egress: string; allowHosts: string[] } | null
  mirrors: { host: string; readOnly: boolean }[]
  injection: string
}

export interface ConfigResponse {
  controlRepo: unknown
  owner: { login: string; id?: number }
  appliedCommit: string | null
  lastFailedCommit: string | null
  problems: unknown[]
  apps: ConfigApp[]
  runner: Runner | null
  lanes: Lanes | null
  dailyRunCap: number | null
  paused?: boolean
  /** The doors the owner's decisions may come through; `origin` says whether a policy set them or the default did. */
  decisionDoors?: { doors: ('cli' | 'console' | 'mcp' | 'chat')[]; origin: 'default' | 'policy' }
  session?: { kitText: string; mcpUrl: string }
  /** `git`: the core pack's git URL once the factory serves it (GH-107); `ref`: its pinned tag or commit sha. */
  pack?: { ref: string; commit?: string; contentHash?: string; git?: string | null } | null
  /** Factory version, only if the factory ever reports it. */
  factoryVersion?: string | null
  oauth?: { issuer: string } | null
  budget?: unknown
  sandbox?: SandboxConfig | null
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

/** BriefViewSchema: `questions` are plain strings, the suggested answer in a trailing `[…]`. `assumptions` is absent when there are none. */
export interface ItemBrief {
  route?: string | null
  title?: string | null
  intent?: string | null
  acceptance?: string[] | null
  questions?: string[] | null
  assumptions?: string[] | null
  status?: 'draft' | 'accepted' | 'superseded' | (string & {}) | null
  /** The plan's version and sha256: a decision names the exact plan it was made on. */
  version?: number
  sha256?: string
  /** False while the factory cannot accept this plan yet. */
  acceptable?: boolean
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
