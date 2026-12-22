// The stub factory's /v1 answers for the Playwright tests: one example install with one app (`shop`, in an `example`
// org). Every value is made up; the shapes are docs/api/v1-schemas.json's, and `satisfies` makes the type-check prove
// they match src/api.ts. The rows reuse src/fixtures/v1-inbox.ts and add a title-less row for each kind that may have
// none, plus long branch names, titles and reasons, so a layout that cannot wrap them shows up as overflow.
import type {
  BlockedRow, BriefRow, ConfigResponse, FailedRunRow, HistoryView, ItemStatusResponse, LevelWaitRow, NeedsYouResponse, NeedsYouRow,
  QuestionRow, RaisedRow, RunPrRow, SessionBranchRow, SessionPrRow, SessionReviewRow, StatusItem, StatusResponse,
} from '../src/api.ts'
import { SHOP40 } from '../src/fixtures/run-detail.ts'
import {
  BLOCKED, BRIEF, FAILED_RUN_NO_CHANGE, FAILED_RUN_PR_MERGED, FAILED_TRIAGE, HISTORY_ROWS, LEVEL_WAIT, QUESTION, RAISED,
  RUN_PR_CONFLICT, SESSION_BRANCH, SESSION_PR, SESSION_REVIEW,
} from '../src/fixtures/v1-inbox.ts'
import { CARD_SIGNED_OUT } from '../src/fixtures/v1-review.ts'

const EXPIRES = '2026-12-18T15:00:00.000Z'
const LONG_BRANCH = 'session/a-very-long-branch-name-that-has-no-spaces-at-all-so-it-cannot-wrap-on-a-phone-width-screen'
const LONG_TITLE = 'Move every price, tax line and discount rule of the checkout onto the new pricing service, keeping the old totals'
const runId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

/** One row of each kind with every field it may carry (from src/fixtures/v1-inbox.ts). */
export const TITLED_ROWS = [
  BRIEF, QUESTION, RAISED,
  { ...RUN_PR_CONFLICT, kind: 'run-pr', title: LONG_TITLE } satisfies RunPrRow,
  FAILED_RUN_NO_CHANGE, FAILED_RUN_PR_MERGED, FAILED_TRIAGE, BLOCKED, LEVEL_WAIT, SESSION_PR, SESSION_REVIEW, SESSION_BRANCH,
] as const

/** The same kinds with no title (the factory may leave it out, or send null): each row must lead with its key or branch. */
export const UNTITLED_ROWS = [
  { kind: 'brief', id: 'brief:SHOP-60:1', key: 'SHOP-60', app: 'shop', title: '', route: 'direct', acceptable: true, version: 1,
    acceptanceCount: 1, questionCount: 0, expiresAt: EXPIRES } satisfies BriefRow,
  { kind: 'question', id: `question:${runId(61)}`, key: 'SHOP-61', app: 'shop', runId: runId(61), count: 1, expiresAt: EXPIRES } satisfies QuestionRow,
  { kind: 'raised', id: 'raised:SHOP-62', key: 'SHOP-62', app: 'shop', raisedBy: 'security:scanner', evidence: 'checked', occurrences: 1 } satisfies RaisedRow,
  { kind: 'run-pr', id: `run-pr:${runId(63)}:full-review`, key: 'SHOP-63', app: 'shop', runId: runId(63), title: null, prNumber: 63,
    prUrl: 'https://github.com/example/shop/pull/63', tier: 'full-review', state: 'waiting', waitKind: 'review' } satisfies RunPrRow,
  { kind: 'failed-run', id: `failed-run:${runId(64)}`, key: 'SHOP-64', app: 'shop', runId: runId(64), title: null, reason: 'harness',
    branch: LONG_BRANCH.replace('session/', 'run/'), branchUrl: null, prNumber: null, prUrl: null } satisfies FailedRunRow,
  { kind: 'blocked', id: `blocked:${runId(65)}`, key: 'SHOP-65', app: 'shop', runId: runId(65),
    blocker: { kind: 'missing-access', reason: 'The step cannot read https://github.com/example/payments-service-with-a-long-name/blob/main/config/production.yaml' },
    expiresAt: EXPIRES } satisfies BlockedRow,
  { kind: 'level-wait', id: `level-wait:${runId(66)}`, key: 'SHOP-66', app: 'shop', runId: runId(66), levelNeeded: 'ship', expiresAt: EXPIRES } satisfies LevelWaitRow,
  { kind: 'session-pr', id: 'session-pr:shop:67', app: 'shop', key: null, prNumber: 67, prUrl: 'https://github.com/example/shop/pull/67',
    branch: LONG_BRANCH, title: '', states: ['in_review'], sharedFiles: [] } satisfies SessionPrRow,
  { kind: 'session-review', id: 'session-review:shop:68', app: 'shop', key: 'SHOP-68', prNumber: 68, prUrl: 'https://github.com/example/shop/pull/68',
    branch: 'session/review-without-title', title: '', headSha: '0'.repeat(40), reviewBrief: { verdict: 'pass', url: 'https://github.com/example/shop/pull/68#issuecomment-2' } } satisfies SessionReviewRow,
  { kind: 'session-branch', id: `session-branch:shop:${LONG_BRANCH}`, app: 'shop', key: null, branch: LONG_BRANCH,
    branchUrl: `https://github.com/example/shop/tree/${LONG_BRANCH}` } satisfies SessionBranchRow,
] as const

export const NEEDS_ROWS: readonly NeedsYouRow[] = [...TITLED_ROWS, ...UNTITLED_ROWS]

/** Every row kind the Inbox has a card for (PRD §8.3). The test checks each one is in the fixtures. */
export const ROW_KINDS = [
  'brief', 'raised', 'question', 'run-pr', 'failed-run', 'failed-triage', 'blocked', 'level-wait', 'session-pr', 'session-review', 'session-branch',
] as const

export const NEEDS = {
  rows: [...NEEDS_ROWS], briefsTotal: 2, openSessionPrs: 2, sessionLane: [{ app: 'shop', max: 2, held: 2, waiting: 0 }],
  forgeUnavailable: false, raisedTotal: 2, raisedUnverified: 1, raisedPending: 0, raisedPrivate: 0,
} satisfies NeedsYouResponse

const item = (key: string, over: Partial<StatusItem>): StatusItem => ({
  key, app: 'shop', state: 'running', reason: null, title: null, runState: 'running', waitKind: null, tier: null, prNumber: null, prUrl: null,
  updatedAt: '2026-12-18T10:40:00.000Z', origin: 'person', isolation: 'poc-vm', egress: 'allowlist', containment: 'in-sandbox',
  deniedEgress: 0, modelRoute: 'seat', spendUsd: null, reportedUsd: null, wouldAutoMerge: null, autoMergeBlockers: null, ...over,
})

/** SHOP-40 is the run detail's request (src/fixtures/run-detail.ts); the others give Runs open rows of each shape. */
export const STATUS_ITEMS: StatusItem[] = [
  SHOP40.item as StatusItem,
  item('SHOP-17', { state: 'in_review', title: LONG_TITLE, runState: 'waiting', waitKind: 'review', tier: 'full-review', prNumber: 42,
    prUrl: 'https://github.com/example/shop/pull/42' }),
  item('SHOP-63', { state: 'in_review', runState: 'waiting', waitKind: 'review', tier: 'full-review', prNumber: 63,
    prUrl: 'https://github.com/example/shop/pull/63' }),
  item('SHOP-70', { title: 'Add a search box to the product list' }),
  item('SHOP-71', { state: 'created', runState: null, isolation: null, egress: null, containment: null, deniedEgress: null, modelRoute: null }),
]

export const STATUS = {
  kind: 'factory',
  health: {
    postgres: { status: 'ok' }, vm: { status: 'ok' }, harnessPin: { status: 'ok', pinned: '1.0.0', found: '1.0.0' },
    config: { status: 'ok', appliedCommit: 'a'.repeat(40), lastFailedCommit: null }, ciCheck: [{ status: 'ok', app: 'shop', failures: [] }],
    extraUsageOffConfirmedAt: null, export: { on: false, backlog: 0, oldestAgeSeconds: null },
    localMode: { mode: 'local', route: 'seat', protectionsOff: ['microvm'] },
  },
  paused: false, pauseReason: null, dailyRuns: { used: 3, cap: 100 },
  liveStep: { key: 'SHOP-70', kind: 'build', startedAt: '2026-12-18T10:30:00.000Z' },
  items: STATUS_ITEMS,
  merged: [item('SHOP-12', { state: 'merged', title: HISTORY_ROWS.merged.title, runState: 'merged', prNumber: 12, prUrl: HISTORY_ROWS.merged.prUrl })],
} satisfies StatusResponse

export const CONFIG = {
  controlRepo: { owner: 'example', name: 'factory-control' },
  owner: { login: 'example-owner', id: 1 },
  appliedCommit: 'a'.repeat(40), lastFailedCommit: null, problems: [],
  apps: [{ name: 'shop', repo: { owner: 'example', name: 'shop' }, url: 'https://github.com/example/shop', triggers: ['request'] }],
  runner: { harnessType: 'claude-code', harnessVersion: '1.0.0', modelTier: 'tier/coding-mid', modelId: 'example-model-1', maxTurns: 200, timeoutMinutes: 180 },
  lanes: { development: { maxOpenPRs: 10 }, attended: { maxOpenPRs: 2 } },
  dailyRunCap: 100, paused: false, decisionDoors: { doors: ['cli'], origin: 'default' }, context: { autoMerge: true },
} satisfies ConfigResponse

/** The history page; the expired row is renamed, since SHOP-9 is also a failed run here and a key shows in one group only. */
export const HISTORY = {
  items: [HISTORY_ROWS.merged, HISTORY_ROWS.takenBack, HISTORY_ROWS.cancelled, { ...HISTORY_ROWS.expired, key: 'SHOP-5' }], next: null,
} satisfies HistoryView


/**
 * `status {key}`: SHOP-40's own answer, and for any other key in the fixtures the same request renamed to it, so a
 * pane opened on any row has an item to read. Null for a key the fixtures do not know (the stub answers 404).
 */
export function itemStatus(key: string): ItemStatusResponse | null {
  if (key === SHOP40.item?.key) return SHOP40
  const fromStatus = STATUS_ITEMS.find(i => i.key === key)
  const row = NEEDS_ROWS.find(r => r.key === key)
  if (!fromStatus && !row) return null
  const rowTitle = row && 'title' in row && typeof row.title === 'string' && row.title ? row.title : null
  const title = fromStatus?.title ?? rowTitle
  return { ...SHOP40, item: { ...SHOP40.item, ...fromStatus, key, title } as ItemStatusResponse['item'], brief: SHOP40.brief ? { ...SHOP40.brief, title: title ?? '' } : SHOP40.brief }
}

/**
 * `reviewCard {key}` for a run pull request in the fixtures, as the read key alone gets it (no person): a review App set
 * up, neither act offered (`sign-in-again`), no review yet. Null for any other key (the stub answers 404). The review
 * e2e stands in for the signed-in answers with page.route.
 */
export function reviewCardFor(key: string): typeof CARD_SIGNED_OUT | null {
  const row = NEEDS_ROWS.find((r): r is RunPrRow => r.kind === 'run-pr' && r.key === key)
  if (!row || !row.prUrl || !row.prNumber) return null
  return { ...CARD_SIGNED_OUT, key, app: row.app ?? 'shop', pr: { number: row.prNumber, url: row.prUrl } }
}
