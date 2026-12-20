// The Factory settings and App settings screens' types for the parts of the factory's answers that src/api.ts types
// loosely: POST /v1/operations (`operations`, an optional read served only while the applied tree is OFS) and
// /v1/config's `budget`. Mirrored from docs/api/v1-schemas.json; src/api.test.ts checks the fixtures against it.
// Every field is read defensively (src/settings.ts): a missing or malformed one shows as "not reported".

/** A stop or resume pull request of an emergency pause. */
export interface OperationsPr { number: number; url: string; state: 'open' | 'merged' | 'closed' }

/** One scope of `scopes`: the factory, then each app with a flag, a code pause or a stop/resume record. */
export interface OperationsScope {
  scope: { kind: 'factory' } | { kind: 'app'; app: string }
  paused: boolean
  emergency: boolean
  codePaused: boolean
  stopPr: OperationsPr | null
  resumePr: OperationsPr | 'pending' | null
  stopPrPending: boolean
  notInCode: boolean
}

/** One drift check: `blocks` refused the last apply (the last valid config stays); `notice` is an app repo's check. */
export interface DriftItem { check: string; level: 'blocks' | 'notice'; app?: string; reason: string }

/** POST /v1/operations: what is in force now, the applied `x-asf.operations` as written, restart-needed and drift. */
export interface OperationsResponse {
  appliedCommit: string | null
  /** In force now: the emergency flags OR the applied code. */
  operations: { paused: boolean; pauseReason: string; pausedApps: string[]; dailyRunCap: number; liveSteps: number; sessionPollSeconds: number }
  /** The applied `x-asf.operations` as written; an absent key means the default applies. */
  code: { paused?: boolean; pauseReason?: string; pausedApps?: string[]; dailyRunCap?: number; liveSteps?: number; sessionPollSeconds?: number }
  scopes: OperationsScope[]
  /** The applied keys that take effect only at the next start. */
  restartNeeded: string[]
  drift: { checkedAt: string | null; items: DriftItem[] }
}

/** /v1/config's `budget` (null or absent: not reported). */
export interface ConfigBudget {
  route: 'seat' | 'anthropic-api' | 'openrouter'
  meterMode: 'count' | 'usage'
  monthlyBudgetUsd: number | null
  monthSpentUsd: number
  monthCounted: boolean
  providerLimitUsd: number | null
  tierUsd: number | null
  checkedOn: string | null
  prices: { model: string; input: number; output: number; cacheRead: number; cacheWrite: number; maxCallUsd: number }[]
  notices?: { period: string; kind: 'day' | 'p80' | 'p100' }[]
}

/** One problem of /v1/config `problems`: why the factory refused a commit to `.factory/`. */
export interface ConfigProblem { file: string; line: number | null; rule: string; layer: string; message: string; fix: string }
