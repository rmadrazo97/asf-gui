// Weekly /v1/digest answers for the Dashboard, built from docs/api/v1-schemas.json (factory commit in its `$comment`).
// The values are made up (an `example` org with the apps `shop` and `blog`); the shapes are the schema's, and
// `src/api.test.ts` checks every answer here against it. Only fields the schema has. `digestWeek` has none of the
// dashboard fields (PRD 8.1), like a factory before them; `withFields` adds them.
import type {
  AppHeartbeat, AppHeartbeatRow, DigestResponse, DigestResults, EndedRow, FailedRuns, HeartbeatRow, SpendRow, StepsRow, TakenBackRow,
} from '../api.ts'

const DAY = 86_400_000

/** The Monday 00:00 UTC that starts ISO week `YYYY-Www`. */
function weekStart(week: string): number {
  const [y, w] = week.split('-W').map(Number)
  const jan4 = Date.UTC(y, 0, 4)
  const monday1 = jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * DAY
  return monday1 + (w - 1) * 7 * DAY
}

/** The schema's `window`: a strict week (`weeks: 1`) unless told otherwise. */
export function digestWindow(week: string, over: { weeks?: 1 | 4; countsOnly?: boolean; early?: boolean } = {}) {
  const weeks = over.weeks ?? 1
  const end = weekStart(week) + 7 * DAY
  return {
    week, start: new Date(end - weeks * 7 * DAY).toISOString(), end: new Date(end).toISOString(),
    weeks, countsOnly: over.countsOnly ?? false, early: over.early ?? false,
  }
}

/** The factory-wide heartbeat of a week with enough merges (rates 0..1; rows 4 and 7 dropped for a single owner). */
export const HEARTBEAT_WEEK: HeartbeatRow[] = [
  { n: 1, label: 'changes released', value: 12, count: 12, note: 'merged, not released' },
  { n: 2, label: 'lead time, median', value: 5.5, count: 12, note: 'merged, not released' },
  { n: 3, label: 'change fail rate', value: 0.1, count: 12, note: 'reverts only' },
  { n: 5, label: 'merge rate', value: 0.6, count: 20 },
  { n: 6, label: 'model cost per accepted change', value: 3.25, count: 12, note: 'harness-reported, at list price, not a bill' },
  { n: 8, label: 'health-gate trips', value: 1, count: 1 },
]

export const RESULTS_WEEK: DigestResults = { merged: 12, timesNeeded: 1.5, hoursToLive: 6.25, waitingShare: 0.4 }

const appRow = (n: AppHeartbeatRow['n'], over: Partial<AppHeartbeatRow>): AppHeartbeatRow => ({
  n, label: `row ${n}`, state: 'value', unit: 'changes', value: 0, count: 0, totals: null, window: 'week', before: null, notes: [], ...over,
})

/** `shop` has a health job (row 8 measured); `blog` has none (row 8 `not-measured`). Rates here are percent. */
export const HEARTBEATS_WEEK: AppHeartbeat[] = [
  {
    app: 'shop', week: '2026-W49', miss: [],
    rows: [
      appRow(1, { label: 'changes released', value: 9, count: 9 }),
      appRow(5, { label: 'merge rate', unit: 'percent', value: 60, count: 15, totals: { numerator: 9, denominator: 15 }, notes: ['still inside 30 days'] }),
      appRow(8, { label: 'health-gate trips', unit: 'trips', value: 1, count: 1 }),
    ],
  },
  {
    app: 'blog', week: '2026-W49', miss: [{ n: 3, lever: 'maxOpenPRs' }],
    rows: [
      appRow(1, { label: 'changes released', state: 'counts-only', value: null, count: 3 }),
      appRow(8, { label: 'health-gate trips', state: 'not-measured', unit: 'trips', value: null }),
    ],
  },
]

/** One week's whole answer: the schema's required fields, `localMode`, `results` and `heartbeats`. */
export function digestWeek(week: string, over: Partial<DigestResponse> = {}): DigestResponse {
  return {
    window: digestWindow(week),
    heartbeat: HEARTBEAT_WEEK,
    needsYou: [],
    needsYouMore: 0,
    limitFailures: [],
    refusals: [{ check: 'ci-check', count: 2 }, { check: 'lockfile-check', count: 1 }],
    unverified: 0,
    export: { on: false, backlog: 0, oldestAgeSeconds: null },
    localMode: { mode: 'local', route: 'seat', protectionsOff: ['microvm'] },
    results: RESULTS_WEEK,
    heartbeats: HEARTBEATS_WEEK.map(h => ({ ...h, week })),
    ...over,
  }
}

/** A quiet week: under 10 merges, so every number covers the last 4 weeks; refusals stay the week's own. */
export const quietWeek = (week: string, over: Partial<DigestResponse> = {}): DigestResponse =>
  digestWeek(week, { window: digestWindow(week, { weeks: 4 }), ...over })

/** Under 10 merges in 4 weeks: counts only, the ratios and the three results are null. The factory keeps its row notes. */
export const countsOnlyWeek = (week: string): DigestResponse => digestWeek(week, {
  window: digestWindow(week, { weeks: 4, countsOnly: true }),
  heartbeat: [
    { n: 1, label: 'changes released', value: 4, count: 4, note: 'merged, not released' },
    { n: 2, label: 'lead time, median', value: null, count: 4, note: 'merged, not released' },
    { n: 3, label: 'change fail rate', value: null, count: 4, note: 'reverts only' },
    { n: 5, label: 'merge rate', value: null, count: 7 },
    { n: 6, label: 'model cost per accepted change', value: null, count: 4, note: 'harness-reported, at list price, not a bill' },
    { n: 8, label: 'health-gate trips', value: null, count: 0, note: 'not measured' },
  ],
  results: { merged: 4, timesNeeded: null, hoursToLive: null, waitingShare: null },
})

/** A reader who is not the sole owner, with fewer than 3 reviewers: the two numbers about people are null. */
export const peopleHiddenWeek = (week: string): DigestResponse =>
  digestWeek(week, { results: { ...RESULTS_WEEK, timesNeeded: null, waitingShare: null } })

/** A factory older than `results` and `heartbeats`. */
export function olderFactoryWeek(week: string): DigestResponse {
  const { results: _r, heartbeats: _h, ...rest } = digestWeek(week)
  return rest
}

/* ---------- the dashboard fields (PRD 8.1): the strict week, by app ---------- */

/** How a week's requests ended: `shop` merges 9 and `blog` 3, the 12 of `window.mergedInWeek`. */
export const ENDED_WEEK: EndedRow[] = [
  { app: 'shop', state: 'merged', count: 9 }, { app: 'shop', state: 'cancelled', count: 1 }, { app: 'shop', state: 'expired', count: 1 },
  { app: 'blog', state: 'merged', count: 3 }, { app: 'blog', state: 'failed', count: 2 },
]
export const TAKEN_BACK_WEEK: TakenBackRow[] = [{ app: 'shop', count: 1 }]
/** $10.50 in the week: `shop` $7.25, `blog` $3.25; the run-less triage steps have no model. */
export const SPEND_WEEK: SpendRow[] = [
  { app: 'shop', model: 'model-large', stepKind: 'build', usd: 4.5 },
  { app: 'shop', model: 'model-large', stepKind: 'fix', usd: 1.25 },
  { app: 'shop', model: 'model-small', stepKind: 'verify', usd: 1 },
  { app: 'shop', model: null, stepKind: 'triage', usd: 0.5 },
  { app: 'blog', model: 'model-small', stepKind: 'build', usd: 3 },
  { app: 'blog', model: null, stepKind: 'triage', usd: 0.25 },
]
/** Per app and kind, plus the `app: null` rows of every app (their medians come from the raw values, not these rows). */
export const STEPS_WEEK: StepsRow[] = [
  { app: 'shop', kind: 'triage', count: 6, medianMinutes: 0.8 },
  { app: 'shop', kind: 'build', count: 5, medianMinutes: 12.5 },
  { app: 'shop', kind: 'verify', count: 4, medianMinutes: 3 },
  { app: 'blog', kind: 'triage', count: 4, medianMinutes: 1 },
  { app: 'blog', kind: 'build', count: 3, medianMinutes: 20 },
  { app: 'blog', kind: 'verify', count: 2, medianMinutes: null },
  { app: null, kind: 'triage', count: 10, medianMinutes: 0.9 },
  { app: null, kind: 'build', count: 8, medianMinutes: 15 },
  { app: null, kind: 'verify', count: 6, medianMinutes: 3 },
]
export const FAILED_RUNS_WEEK: FailedRuns = {
  total: 3, byReason: [{ app: 'shop', reason: 'checks', count: 2 }, { app: 'blog', reason: 'harness', count: 1 }],
}

/** `dg` with the dashboard fields of a week; its `window` keeps `weeks` and gains `mergedInWeek` (12 unless told). */
export function withFields(dg: DigestResponse, over: Partial<Pick<DigestResponse, 'ended' | 'takenBack' | 'spend' | 'steps' | 'failedRuns'>> & { mergedInWeek?: number } = {}): DigestResponse {
  const { mergedInWeek = 12, ...fields } = over
  return {
    ...dg, window: { ...(dg.window as object), mergedInWeek },
    ended: ENDED_WEEK, takenBack: TAKEN_BACK_WEEK, spend: SPEND_WEEK, steps: STEPS_WEEK, failedRuns: FAILED_RUNS_WEEK, ...fields,
  }
}

/** A strict week with every dashboard field. */
export const fieldsWeek = (week: string): DigestResponse => withFields(digestWeek(week))
