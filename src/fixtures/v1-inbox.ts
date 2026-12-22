// The Inbox's /v1 shapes, one of each, built from docs/api/v1-schemas.json (factory commit in its `$comment`).
// The values are made up (an `example` org, fixed ids); the shapes are the schema's. `FULL_ROWS` carries every field a
// row may have and `BARE_ROWS` only the ones the schema requires, so `src/api.test.ts` can prove the types match it.
import type {
  BlockedRow, BriefRow, CloseInput, ContextPrRow, CloseOutput, FailedRunRow, FailedTriageRow, HistoryRow, HistoryView, KillInput, KillOutput,
  LevelWaitRow, NoChange, SessionBranchRow, QuestionRow, RaisedRow, RetryInput, RetryOutput, ReviewBrief, SessionPrRow, SessionReviewRow, WhoamiView,
} from '../api.ts'

const RUN = '0b9f6a52-3c1d-4e8f-9a7b-2c4d6e8f0a1b'
const EXPIRES = '2026-12-18T15:00:00.000Z'
const REVIEW: Required<ReviewBrief> = { verdict: 'concerns', url: 'https://github.com/example/shop/pull/34#issuecomment-1' }

export const BRIEF = {
  kind: 'brief', id: 'brief:SHOP-25:1', key: 'SHOP-25', app: 'shop', title: 'Add a dark theme', route: 'brief', acceptable: false,
  version: 1, acceptanceCount: 4, questionCount: 2, assumptionCount: 1, expiresAt: EXPIRES,
} satisfies Required<BriefRow>
export const QUESTION = {
  kind: 'question', id: `question:${RUN}`, key: 'SHOP-20', app: 'shop', runId: RUN, title: 'Cache the price list', count: 2, expiresAt: EXPIRES,
} satisfies Required<QuestionRow>
export const RAISED = {
  kind: 'raised', id: 'raised:SHOP-30', key: 'SHOP-30', app: 'shop', raisedBy: 'security:scanner', evidence: 'checked', occurrences: 3,
  title: 'Pin the base image', expiresAt: EXPIRES,
} satisfies Required<RaisedRow>
export const BLOCKED = {
  kind: 'blocked', id: `blocked:${RUN}`, key: 'SHOP-40', app: 'shop', runId: RUN, title: 'Move the checkout to the new API',
  blocker: { kind: 'missing-access', reason: 'The step cannot read the payments repo.' }, expiresAt: EXPIRES,
} satisfies Required<BlockedRow>
export const LEVEL_WAIT = {
  kind: 'level-wait', id: `level-wait:${RUN}`, key: 'SHOP-41', app: 'shop', runId: RUN, title: 'Ship the search page', levelNeeded: 'build',
  expiresAt: EXPIRES,
} satisfies Required<LevelWaitRow>
export const FAILED_TRIAGE = {
  kind: 'failed-triage', id: 'failed-triage:SHOP-54', key: 'SHOP-54', app: 'shop', reason: 'harness',
} satisfies Required<FailedTriageRow>
export const SESSION_PR = {
  kind: 'session-pr', id: 'session-pr:shop:33', app: 'shop', key: 'SHOP-33', prNumber: 33, prUrl: 'https://github.com/example/shop/pull/33',
  branch: 'session/strip-port', title: 'Strip the port from links', states: ['in_review', 'checks_red'],
  sharedFiles: [{ path: 'README.md', prNumbers: [31] }], slot: { ahead: 0, max: 2 }, reviewBrief: REVIEW,
} satisfies Required<SessionPrRow>
export const SESSION_REVIEW = {
  kind: 'session-review', id: 'session-review:shop:34', app: 'shop', key: 'SHOP-34', prNumber: 34,
  prUrl: 'https://github.com/example/shop/pull/34', branch: 'session/review-me', title: 'Tidy the order emails',
  headSha: '3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4a', reviewBrief: REVIEW,
} satisfies Required<SessionReviewRow>
/** A run pull request that conflicts with its base and waits until a set time (fields only the Inbox reads). */
export const RUN_PR_CONFLICT = {
  kind: 'run-pr', id: `run-pr:${RUN}:full-review`, key: 'SHOP-17', app: 'shop', runId: RUN, title: 'Map the API layer', prNumber: 42,
  prUrl: 'https://github.com/example/shop/pull/42', tier: 'full-review', tierReasons: ['too-many-lines'], state: 'waiting', waitKind: 'review',
  needs: 'conflict', handOver: { state: 'decision', reason: 'The branch conflicts with main.' }, expiresAt: EXPIRES,
}
const NO_CHANGE: NoChange = { reason: 'The fix was already on main.', next: 'close' }
/** A failed run that made no change, with its branch. */
export const FAILED_RUN_NO_CHANGE = {
  kind: 'failed-run', id: `failed-run:${RUN}`, key: 'SHOP-8', app: 'shop', runId: RUN, title: 'Fix the cart total', reason: 'no-change',
  branch: 'run/SHOP-8', branchUrl: 'https://github.com/example/shop/tree/run/SHOP-8', prNumber: null, prUrl: null, noChange: NO_CHANGE,
}

/** A failed run whose pull request was merged on GitHub all the same (`prMerged`, which the factory sends only as true). */
export const FAILED_RUN_PR_MERGED = {
  kind: 'failed-run', id: `failed-run:${RUN}:merged`, key: 'SHOP-9', app: 'shop', runId: RUN, title: 'Fix the tax line', reason: 'checks',
  branch: 'run/SHOP-9', branchUrl: 'https://github.com/example/shop/tree/run/SHOP-9', prNumber: 43,
  prUrl: 'https://github.com/example/shop/pull/43', prMerged: true,
} satisfies FailedRunRow

/** A session branch with no pull request and no request key (every field the schema lists). */
export const SESSION_BRANCH = {
  kind: 'session-branch', id: 'session-branch:shop:session/try-it', app: 'shop', key: null, branch: 'session/try-it',
  branchUrl: 'https://github.com/example/shop/tree/session/try-it',
} satisfies SessionBranchRow

/** The notes a run taught its app, in their own pull request beside the code's (every field the schema lists). */
export const CONTEXT_PR = {
  kind: 'context-pr', id: `context-pr:${RUN}`, key: 'SHOP-18', app: 'shop', runId: RUN, title: 'Note the price cache rule', state: 'open',
  prNumber: 44, prUrl: 'https://github.com/example/shop/pull/44', codePrNumber: 42, since: '2026-12-17T09:00:00.000Z',
} satisfies Required<ContextPrRow>
/** A context pull request whose branch is gone, with only the fields the schema requires. */
export const CONTEXT_PR_LOST = {
  kind: 'context-pr', id: `context-pr:${RUN}:lost`, key: 'SHOP-19', app: 'shop', runId: RUN, state: 'lost', prNumber: null, prUrl: null,
  codePrNumber: null, since: '2026-12-17T09:00:00.000Z',
} satisfies ContextPrRow

/** Every new or widened row kind with all its fields. */
export const FULL_ROWS = [BRIEF, QUESTION, RAISED, BLOCKED, LEVEL_WAIT, FAILED_TRIAGE, SESSION_PR, SESSION_REVIEW] as const

/** The same kinds with only the fields the schema requires. */
export const BARE_ROWS = [
  { kind: 'brief', id: 'brief:SHOP-26:1', key: 'SHOP-26', app: 'shop', title: 'Add a light theme', route: 'direct', acceptable: true,
    version: 2, acceptanceCount: 1, questionCount: 0, expiresAt: EXPIRES } satisfies BriefRow,
  { kind: 'question', id: `question:${RUN}`, key: 'SHOP-20', app: 'shop', runId: RUN, count: 1, expiresAt: EXPIRES } satisfies QuestionRow,
  { kind: 'raised', id: 'raised:SHOP-31', key: 'SHOP-31', app: 'shop', raisedBy: 'scanner', evidence: 'checked', occurrences: 1 } satisfies RaisedRow,
  { kind: 'blocked', id: `blocked:${RUN}`, key: 'SHOP-40', app: 'shop', runId: RUN, blocker: { kind: 'other' }, expiresAt: EXPIRES } satisfies BlockedRow,
  { kind: 'level-wait', id: `level-wait:${RUN}`, key: 'SHOP-41', app: 'shop', runId: RUN, levelNeeded: 'ship', expiresAt: EXPIRES } satisfies LevelWaitRow,
  FAILED_TRIAGE,
  { kind: 'session-pr', id: 'session-pr:shop:35', app: 'shop', key: null, prNumber: 35, prUrl: 'https://github.com/example/shop/pull/35',
    branch: 'session/no-key', title: 'Rename the env file', states: [], sharedFiles: [] } satisfies SessionPrRow,
  SESSION_REVIEW,
] as const

/* ---------- whoami, history and the run control ---------- */

export const WHOAMI_OWNER = {
  login: 'example-owner', level: 'ship', owner: true, canDecide: true, canAct: true, signInFreshUntil: '2026-12-17T20:00:00.000Z',
  decisionDoors: ['cli', 'console'], roles: { factory: 'admin', apps: [{ app: 'shop', role: 'admin' }], unreadable: true },
} satisfies Required<WhoamiView>
/** The console's key with nobody signed in. */
export const WHOAMI_SIGNED_OUT = {
  login: null, level: null, owner: false, canDecide: false, canAct: false, decisionDoors: ['cli'],
} satisfies WhoamiView

export const HISTORY_ROWS = {
  merged: { key: 'SHOP-12', app: 'shop', title: 'Add a sitemap', state: 'merged', reason: null, actor: 'service', at: '2026-12-16T10:00:00.000Z',
    prUrl: 'https://github.com/example/shop/pull/12' },
  takenBack: { key: 'SHOP-11', app: 'shop', title: 'Inline the fonts', state: 'taken-back', reason: null, actor: 'service',
    at: '2026-12-15T10:00:00.000Z', prUrl: 'https://github.com/example/shop/pull/11', takenBackBy: 'SHOP-13',
    runId: '00000000-0000-4000-8000-000000000011', origin: 'person', reportedCostUsd: 0.42 },
  cancelled: { key: 'SHOP-10', app: 'shop', title: null, state: 'cancelled', reason: 'killed', actor: 'owner:1@console',
    at: '2026-12-14T10:00:00.000Z', prUrl: null },
  expired: { key: 'SHOP-9', app: 'shop', title: 'Old idea', state: 'expired', reason: null, actor: null, at: '2026-12-13T10:00:00.000Z', prUrl: null },
} satisfies Record<string, HistoryRow>
export const HISTORY_PAGE = {
  items: Object.values(HISTORY_ROWS), next: '1765620000000_6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b',
} satisfies HistoryView

export const RETRY_IN = { key: 'SHOP-8' } satisfies RetryInput
export const RETRY_OUT = { key: 'SHOP-8', runId: RUN, state: 'queued' } satisfies RetryOutput
export const RETRY_TRIAGE_OUT = { key: 'SHOP-54', state: 'created' } satisfies RetryOutput
export const CLOSE_IN = { key: 'SHOP-30', reason: 'duplicate' } satisfies CloseInput
export const CLOSE_OUT = { key: 'SHOP-30', state: 'cancelled', reason: 'duplicate' } satisfies CloseOutput
export const KILL_IN = { key: 'SHOP-40' } satisfies KillInput
export const KILL_OUT = { cancelled: [{ key: 'SHOP-40', runId: RUN }], paused: false, killedLiveStep: true } satisfies KillOutput
