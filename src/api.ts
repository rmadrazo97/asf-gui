// Response shapes of the four read-only /v1 actions the console calls, as served by the live
// factory (@asf/api, core/packages/api). Top-level fields follow what the live service returns;
// nested fields the console does not depend on are optional, so a missing field degrades to "—"
// instead of breaking a view. The live API carries no route, agent, steps, run list, agents,
// event feed, config file text or modules: the console shows those as unavailable in Live mode.
// The Inbox's shapes (the needs-you rows by kind, whoami, history and the run control's retry, close and kill) are
// typed exactly as docs/api/v1-schemas.json lists them: optional only where the schema does not require a field.
import type { GitHubRole } from './access.ts'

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
  /**
   * Optional (factory #237+). The cost the harness reported for this item, summed over all its steps (triage
   * included), not only its run; list price, not a bill. Null: none.
   */
  reportedCostUsd?: number | null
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
  /** When the run's wait ends by itself; absent when it does not. */
  expiresAt?: string
}

export interface FailedRunRow {
  kind: 'failed-run'
  id?: string
  key: string
  branch?: string | null
  branchUrl?: string | null
  prNumber?: number | null
  prUrl?: string | null
  /** The run's pull request was merged on GitHub all the same. Only ever true; absent from an older factory. */
  prMerged?: boolean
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
  /** A run that ended with no change: why (as the step said it, or null) and what to do next. */
  noChange?: NoChange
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

/** The ways a run or a triage ends, as the factory names them (needs-you `failed-run` / `failed-triage`, history). */
export type RunEndReason =
  | 'limit' | 'preflight' | 'checks' | 'harness' | 'forbidden-path' | 'hidden-text' | 'interrupted' | 'ci-check' | 'sandbox'
  | 'expired' | 'killed' | 'closed' | 'isolation-unavailable' | 'proxy-lost' | 'budget' | 'route-changed' | 'review'
  | 'no-change' | 'blocked-prerequisite'

/** failed-run `noChange`: the step's reason (null when it gave none) and the way on. */
export interface NoChange { reason: string | null; next: 'retry-later' | 'answer' | 'close' }

/** A person's level in the factory (people list), highest first. */
export type Level = 'ship' | 'build' | 'propose'

/*
 * The rows below are exactly as docs/api/v1-schemas.json lists them (needs-you `rows`): a field is optional here only
 * where the schema does not require it. `title` is optional on question, raised, blocked and level-wait (a private or
 * unaccepted agent item's title is shown only on the CLI and the console door), and there is none on failed-triage.
 */

/** A draft brief that waits for the owner to accept it. */
export interface BriefRow {
  kind: 'brief'
  id: string
  key: string
  app: string
  title: string
  route: 'direct' | 'brief' | 'spec' | 'program' | 'onboard'
  /** False while the factory cannot accept this plan yet. */
  acceptable: boolean
  version: number
  acceptanceCount: number
  questionCount: number
  /** Absent when there are none, never 0. */
  assumptionCount?: number
  expiresAt: string
}

/** Questions parked on a run; the text is read with `status {key}`, never here. */
export interface QuestionRow {
  kind: 'question'
  id: string
  key: string
  app: string
  runId: string
  title?: string
  count: number
  expiresAt: string
}

/** An item an agent raised, waiting for a person to accept or close it. */
export interface RaisedRow {
  kind: 'raised'
  id: string
  key: string
  app: string
  raisedBy: string
  evidence: 'checked'
  occurrences: number
  title?: string
  expiresAt?: string
}

/** A run whose step reported a blocker: it ends by `factory kill` or its expiry. */
export interface BlockedRow {
  kind: 'blocked'
  id: string
  key: string
  app: string
  runId: string
  title?: string
  /** `reason` is masked by the factory; absent when the step gave none. */
  blocker: { kind: 'rule-conflict' | 'missing-access' | 'other'; reason?: string }
  expiresAt: string
}

/** A run that waits because its person no longer holds the level it needs. */
export interface LevelWaitRow {
  kind: 'level-wait'
  id: string
  key: string
  app: string
  runId: string
  title?: string
  levelNeeded: Level
  expiresAt: string
}

/** A triage that failed: no run and no brief; `retry` runs triage again. */
export interface FailedTriageRow {
  kind: 'failed-triage'
  id: string
  key: string
  app: string
  reason: RunEndReason
}

/** A review brief on a session's pull request. */
export interface ReviewBrief { verdict: 'pass' | 'concerns' | 'fail'; url: string }

/** An open pull request from one of your own sessions. `key` is null when the branch names no request. */
export interface SessionPrRow {
  kind: 'session-pr'
  id: string
  app: string
  key: string | null
  prNumber: number
  prUrl: string
  branch: string
  title: string
  states: ('draft' | 'in_review' | 'changes_requested' | 'checks_red' | 'base_conflict' | 'approved' | 'waiting_slot')[]
  sharedFiles: { path: string; prNumbers: number[] }[]
  slot?: { ahead: number; max: number }
  reviewBrief?: ReviewBrief
}

/** A session's pull request whose review brief is ready for you. */
export interface SessionReviewRow {
  kind: 'session-review'
  id: string
  app: string
  key: string
  prNumber: number
  prUrl: string
  branch: string
  title: string
  headSha: string
  reviewBrief: ReviewBrief
}

/**
 * A split run's context waiting for a person. `open`: its code merged and its context pull request (`prNumber`, `prUrl`)
 * has stayed open too long; `lost`: the context could not be held, so there may be no pull request. `codePrNumber`: the
 * run's code pull request; `since`: when the context pull request opened, or when the context was lost.
 */
export interface ContextPrRow {
  kind: 'context-pr'
  id: string
  key: string
  app: string
  runId: string
  title?: string
  state: 'open' | 'lost'
  prNumber: number | null
  prUrl: string | null
  codePrNumber: number | null
  since: string
}

/** Any other kind the factory may add later; shown generically. */
export interface OtherNeedRow {
  kind: string
  key?: string | null
  [field: string]: unknown
}

export type NeedsYouRow =
  | RunPrRow | FailedRunRow | SessionBranchRow | BriefRow | QuestionRow | RaisedRow | BlockedRow | LevelWaitRow | FailedTriageRow
  | SessionPrRow | SessionReviewRow | ContextPrRow | OtherNeedRow

export interface NeedsYouResponse {
  rows: NeedsYouRow[]
  briefsTotal: number
  openSessionPrs: number
  sessionLane: unknown
  raisedTotal: number
  /** True when GitHub could not be read: rows that need it may be missing. */
  forgeUnavailable: boolean
  raisedUnverified?: number
  raisedPending?: number
  raisedPrivate?: number
  /** Budget lines the owner should see (at most 8 strings). */
  budget?: unknown[]
}

/* ---------- POST /v1/whoami ---------- */

/** whoami on the console door: the console server sends `signedInAt` once its GitHub sign-in finished. */
export interface WhoamiInput { signedInAt?: string }

/**
 * Who the caller is on this door. `login` null: nobody is signed in (reads run at the owner's level, every change is
 * refused). `level` null: no level was read. `canDecide`: accept, adjust, cancel and answer on this door now.
 * `canAct`: the run control (retry, close, kill and the rest). `signInFreshUntil`: the end of the 8-hour window a
 * console decision needs, when `signedInAt` was sent.
 */
export interface WhoamiView {
  login: string | null
  level: Level | null
  owner: boolean
  canDecide: boolean
  canAct: boolean
  signInFreshUntil?: string
  decisionDoors: ('cli' | 'console' | 'mcp' | 'chat')[]
  /** GitHub's roles; present exactly while `access.fromGitHub` is on (absent when off, or on an older factory). */
  roles?: WhoamiRoles
}

/**
 * whoami `roles`: the role on the control repo (null: none) and on each app the person holds one on (others are left
 * out). `unreadable`: GitHub did not answer for at least one repo; a role it could not read shows as none.
 */
export interface WhoamiRoles {
  factory: GitHubRole | null
  apps: { app: string; role: GitHubRole }[]
  unreadable?: true
}

/* ---------- POST /v1/history ---------- */

/** How a request finished. */
export type HistoryState = 'merged' | 'taken-back' | 'cancelled' | 'expired' | 'failed'

/** `states`: all five when absent; `before`: the `next` of the page before; `limit` at most 100. */
export interface HistoryInput {
  app?: string
  states?: HistoryState[]
  before?: string
  limit?: number
}

/** One finished request. `title` is null when the door may not show it (an agent item's, off the CLI and console). */
export interface HistoryRow {
  key: string
  app: string
  title: string | null
  state: HistoryState
  reason: RunEndReason | null
  actor: string | null
  at: string
  prUrl: string | null
  /** The request whose merged undo took this one back (state `taken-back`). */
  takenBackBy?: string
  /** Optional (factory #237+). The request's run; null: it never ran. Absent from an older factory. */
  runId?: string | null
  /** Optional (factory #237+). Who asked: a person, or an agent that raised it. */
  origin?: 'person' | 'agent'
  /**
   * Optional (factory #237+). The cost the harness reported for this request, summed over all its steps (triage
   * included), not only its run; list price, not a bill. Null: none.
   */
  reportedCostUsd?: number | null
}

/** A page of finished requests, the most recently finished first; `next` is null on the last page. */
export interface HistoryView {
  items: HistoryRow[]
  next: string | null
}

/* ---------- run control on the console door: POST /v1/retry, /v1/close, /v1/kill ---------- */
/* These change things. Only the console server sends them (its `act` route), for a local signed-in request. */

export interface RetryInput { key: string }
/** A new run (`queued`, or `waiting` when a parked run verifies again), or triage again after a failed triage (`created`). */
export type RetryOutput = { key: string; runId: string; state: 'queued' | 'waiting' } | { key: string; state: 'created' }

/** Why a person closes an agent's raised item; `later` blocks its key for 14 days, the others for 90. */
export type CloseReason = 'wrong' | 'not-worth-it' | 'duplicate' | 'later'
export interface CloseInput { key: string; reason: CloseReason }
export interface CloseOutput { key: string; state: 'cancelled'; reason: CloseReason }

/** The schema's kill input is `{key} | {app} | {all: true}`; the console sends `{key}` only, never an app or everything. */
export interface KillInput { key: string }
export interface KillOutput {
  cancelled: { key: string; runId: string }[]
  paused: boolean
  killedLiveStep: boolean
}

/* ---------- a new request, pause and resume on the console door: POST /v1/request, /v1/pause, /v1/resume ---------- */
/*
 * These change things; only the console server sends them (its `act` route, server/decide.ts actInput), for a local
 * signed-in person. docs/api/v1-schemas.json carries them under `runControl`: `request` `{app, text, design?}` (text 1
 * to 8000 characters), `pause` `{}`, `resume` `{}` or `{app}`. The console sends `resume {}` only.
 */

/**
 * request.design (DesignSchema, factory NP-D1): the person's own static HTML mock, at most 32 KiB. Untrusted like the
 * text: the factory checks it (rules `design-*`) and refuses the whole request when it breaks one, or `design-unavailable`
 * when the app's visual pack is not pinned.
 */
export interface RequestDesign { kind: 'html'; body: string }
export interface RequestInput { app: string; text: string; design?: RequestDesign }
/** The new item: `key` is the tracker's key, `url` its link (absent while no tracker is wired). Never a title. */
export interface RequestOutput { key: string; state: 'created'; url?: string }
/** `pause` takes no fields: the factory keeps no reason from this door. */
export type PauseInput = Record<string, never>
export interface PauseOutput { paused: true }
/** `{}` lifts the pause and every app kill. */
export type ResumeInput = Record<string, never>
/** `paused` stays true when the pause is held in the control repo's code (operations as code). */
export interface ResumeOutput { paused: boolean }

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
 * The three result numbers (the Dashboard's Overview and Autonomy cards), over the `merged` requests of the digest's
 * window. Null: not known, or hidden by the factory's rules; never to be shown as zero.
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

/**
 * One row of one app's heartbeat (`heartbeats[].rows[]`), by the vendored schema. Unlike the factory-wide `heartbeat`,
 * rates here are percent (0..100), `window` is the row's own and `state` says why `value` is null: never mix the two.
 * `not-measured` (row 8) means the app has no health job; `counts-only` means too few events for a value.
 */
export interface AppHeartbeatRow {
  n: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8
  label: string
  state: 'value' | 'counts-only' | 'no-release-data' | 'not-measured' | 'no-data'
  unit: 'changes' | 'hours' | 'percent' | 'usd' | 'minutes' | 'trips'
  value: number | null
  count: number
  totals: { numerator: number; denominator: number } | null
  window: 'week' | '4 weeks'
  before: number | null
  notes: ('early weeks' | 'reverts and hotfixes, plus reopened items' | 'harness-reported' | 'at list price, not a bill'
    | 'forge-visible minutes, a floor' | 'still inside 30 days')[]
}

/** One app's heartbeat for the week (`heartbeats[]`, at most 50 apps). */
export interface AppHeartbeat {
  app: string
  week: string
  rows: AppHeartbeatRow[]
  miss: { n: 3 | 4; lever: 'maxOpenPRs' | 'mergeTiers.autoMerge' }[]
}

/** The kind of a step (`spend[].stepKind`, `steps[].kind`), as the vendored schema lists it. */
export type StepKind = 'triage' | 'build' | 'fix' | 'verify' | 'spec' | 'onboard' | 'ask' | 'scan' | 'context-review' | 'undo'

/**
 * The digest's `window`, by the vendored schema. `DigestResponse.window` stays `unknown` (read with checks); this type
 * names its fields. `mergedInWeek`: merges in the strict week whatever `weeks` says; absent from an older factory.
 */
export interface DigestWindow {
  week: string
  start: string
  end: string
  weeks: 1 | 4
  countsOnly: boolean
  early: boolean
  mergedInWeek?: number
}

/*
 * The Dashboard's digest fields (PRD 8.1). Each is optional: absent means "not reported by this factory" (an older
 * factory, or that part failed in the factory), never 0. They are raw counts and sums of the strict ISO week, also on a
 * 4-week answer and under `countsOnly`, and never per person.
 */

/** Items that ended in the week, one per item, by app and how it ended. Summed over weeks they are endings, not requests. */
export interface EndedRow { app: string; state: 'merged' | 'cancelled' | 'expired' | 'failed'; count: number }
/** Merged items of the week that are taken back as of now (it can change later). */
export interface TakenBackRow { app: string; count: number }
/** Harness-reported model cost in the week (list price, not a bill). `model` is null for run-less steps (triage, session reviews). */
export interface SpendRow { app: string; model: string | null; stepKind: StepKind; usd: number }
/** Steps that ended in the week: the count over every end state, the median over those that ended ok (null when none).
 *  `app: null` rows are every app's steps of that kind, computed from the raw values (medians do not combine). */
export interface StepsRow { app: string | null; kind: StepKind; count: number; medianMinutes: number | null }
/** Runs that failed in the week (each retry counts again; triage failures and cancelled runs are not runs that failed). */
export interface FailedRuns { total: number; byReason: { app: string; reason: RunEndReason; count: number }[] }

export interface DigestResponse {
  /** {week, start, end, weeks, countsOnly, early, mergedInWeek?}: see `DigestWindow`. */
  window: unknown
  heartbeat: HeartbeatRow[]
  localMode: unknown
  /** Gate refusals in the week, per check. */
  refusals?: { check: string; count: number }[]
  /** Absent from a factory older than the field. */
  results?: DigestResults
  /** Per app; optional in the schema. The Dashboard reads only row 8's `state` (which apps measure health-gate trips). */
  heartbeats?: AppHeartbeat[]
  ended?: EndedRow[]
  takenBack?: TakenBackRow[]
  spend?: SpendRow[]
  steps?: StepsRow[]
  failedRuns?: FailedRuns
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
  /** Whether the factory merges its own context-only pull requests with no person (`policy.spec.context.autoMerge`). Absent: no applied config, or an older factory. */
  context?: { autoMerge: boolean }
  /** `x-asf.policy.access`: `fromGitHub` on makes GitHub roles decide (Security & access). Absent: an older factory, or no config applied. */
  access?: { fromGitHub: boolean }
  /** The local policy's `remoteMcp`: run text in the remote door's answers, and changes from chat. Absent: an older factory. */
  remoteMcp?: { text: boolean; write: boolean }
}

/* ---------- /v1/status with {"key": "<KEY>"}: one item ---------- */

/** A question parked on a run while it waits on `answer` (QuestionViewSchema): masked text and the step's recommended answer. */
export interface RunQuestion {
  n: number
  text: string
  recommended: string
}

export interface ItemRun {
  /** The run's id: an answer names it with the questions it was made on. */
  id?: string | null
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
  /** Why a failed step failed: max-turns, plan-limit, bad-output or crash. */
  errorCode?: string | null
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

/** status {key}.deploy (DeployCheckSchema, factory ship v1 F2): the check named `deploy` on a merged item's merge commit. */
export type DeployState = 'passed' | 'failed' | 'pending' | 'skipped' | 'none' | 'unknown'
export interface DeployCheck { state: DeployState; sha: string }

export interface ItemStatusResponse {
  kind: 'item'
  item?: (Partial<StatusItem> & { [field: string]: unknown }) | null
  brief?: ItemBrief | null
  run?: ItemRun | null
  step?: ItemStep | null
  events?: ItemEvent[] | null
  lastLogId?: number
  /**
   * On a merged item only: the state of the check named `deploy` on its merge commit. Display only; absent when the
   * item is not merged, has no merge SHA, or the factory does not read it yet.
   */
  deploy?: DeployCheck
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
 * The three actions below are read-only actions of @asf/api (they are in `actions` of docs/api/v1-schemas.json, the
 * read-only part). They feed the Machines and Context screens. Every field is optional here so a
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

/* ---------- POST /v1/context/files and /v1/context/file (the Context screen) ---------- */

/** Short: a run's step report (not in git). Medium: `context/recent/`. Long: `AGENTS.md` and the rest of `context/`. */
export type ContextKind = 'short' | 'medium' | 'long'
/** `app`: the app's repo (and its short memory). `shared`: the control repo's root files, factory-wide. */
export type ContextScope = 'app' | 'shared'
/** Why a listed file is not readable (the notes reader's reasons, then the path guard's). */
export type ContextLeftOut =
  | 'hidden-text' | 'link' | 'too-large' | 'not-text' | 'no-room' | 'expired' | 'denied' | 'other'
  | 'unsafe-path' | 'hidden-code-point' | 'not-context' | 'not-markdown' | 'forbidden' | 'folded-denied'

/** contextFiles input: `q` is 1 to 200 code points, or left out. */
export interface ContextFilesInput { app: string; q?: string }

/** One listed file. `path` is repo-relative and already holds the app's root; a short row's is a display name. */
export interface ContextFileRow {
  kind: ContextKind
  scope: ContextScope
  path: string
  /** Short rows only (each has one): the step whose report this is. */
  step?: string
  /** Short rows, and medium rows whose name carries a key. */
  key?: string
  /** Newest commit naming the file (short: the report's time); null when not found within the log cap. */
  modifiedAt: string | null
  /** The commit that added the file; absent when not found. */
  addedAt?: string
  bytes: number
  /** Long rows only: the frontmatter's review date; null when it could not be read (then `overdue` is true). */
  staleAfter?: string | null
  overdue?: boolean
  /** Short: kept until. Medium: handed to agents until. */
  expiresAt?: string
  /** Listed but not readable, and why. `no-room` still opens. */
  leftOut?: ContextLeftOut
  /** Only with `q`: what matched. A name match has no snippet. */
  match?: 'name' | 'text'
  /** Only with `match: 'text'`: one masked line, at most 160. */
  snippet?: string
}

export interface ContextFilesResponse {
  app: string
  /** The commit each repo was read at; null: that repo could not be read (it has no rows then). */
  commits: { app: string | null; shared: string | null }
  /** At most 1500. */
  files: ContextFileRow[]
  /** A list cap was hit, or a date was left null by the log cap. */
  truncated: boolean
}

/** contextFile input: a git file by scope and path, or a short row by its step. */
export type ContextFileInput = { app: string; scope: ContextScope; path: string } | { app: string; step: string }

export interface ContextFileResponse {
  kind: ContextKind
  scope: ContextScope
  path: string
  /** A git file always has one; a step report never does. */
  commit?: string
  /** Masked, at most 24,000 code points. */
  body: string
  /** Commits on the branch since this file last changed. */
  behind?: number
  staleAfter?: string | null
  overdue?: boolean
  expiresAt?: string
  modifiedAt: string | null
}
