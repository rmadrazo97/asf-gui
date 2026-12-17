import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { DigestResponse, DigestResults, HeartbeatRow, NeedsYouResponse, StatusItem, StatusResponse } from './api.ts'
import { Console } from './App.tsx'
import { Metrics } from './MetricsView.tsx'
import { SAMPLE } from './data.ts'
import {
  ACTIONS, callDigestWeek, createDigestCache, DIGEST_PARALLEL, DIGEST_REFRESH_MS, DIGEST_TIMEOUT_MS, emptyLiveState, fetchApiPort, startLive,
  toConsoleData, type LiveView,
} from './live.ts'
import {
  axisShown, DIGEST_SERIES, digestTiles, exportSummary, rangeReadsOn, isoWeek, liveStepCount, liveStepTile, openItemsTile, RANGE_DAYS, rangeWeeks, resultsView, runsTodayTile,
  safeLink, safeOrigin, SAMPLE_NOW, sampleRange, seriesValue, sessionsTile, toCharts, toObservability, weeksEnding, type RangeDays, type RangeView, type WeekResult,
} from './metrics.ts'

const NOW = Date.parse('2026-12-04T14:00:00Z') // Friday of 2026-W49

/* ---------- fixtures ---------- */

const CANARIES = [
  'CANARY-pk-lf-0001', 'CANARY-sk-lf-0002', 'CANARY-otlp-hdr-0003', 'CANARY-auth-0004',
  'CANARY-host-user-0005', 'CANARY-host-query-0006', 'CANARY-trace-query-0007', 'CANARY-trace-pass-0008',
  'CANARY-digest-0009', 'CANARY-trace-frag-0010',
]

const item = (over: Partial<StatusItem> & { key: string; state: string; updatedAt: string }): StatusItem => ({
  app: 'asf-gui', reason: null, title: `Item ${over.key}`, runState: null, waitKind: null, tier: null, prNumber: null,
  prUrl: null, origin: null, isolation: null, egress: null, containment: null, deniedEgress: null, modelRoute: null,
  spendUsd: null, reportedUsd: null, wouldAutoMerge: null, autoMergeBlockers: null, ...over,
})

const status = (over: Partial<StatusResponse> = {}): StatusResponse => ({
  kind: 'status',
  health: {
    postgres: { status: 'ok' }, vm: { status: 'ok' }, harnessPin: { status: 'ok' }, config: { status: 'ok' }, ciCheck: [{ status: 'ok', app: 'asf-gui', failures: [] }],
    // The live shape of status.health.export, plus fields the view must never render.
    export: Object.assign(
      { on: true, backlog: 3, oldestAgeSeconds: 42 },
      { headers: { authorization: 'Basic CANARY-auth-0004' }, otlpHeaders: 'x-langfuse=CANARY-otlp-hdr-0003', publicKey: 'CANARY-pk-lf-0001', secretKey: 'CANARY-sk-lf-0002' },
    ),
    localMode: { mode: 'local', route: 'seat', protectionsOff: ['microvm', 'egress-proxy', 'login-separation'] }, extraUsageOffConfirmedAt: null,
  },
  paused: false, pauseReason: null, dailyRuns: { used: 3, cap: 12 }, liveStep: null,
  items: [
    item({ key: 'GH-20', state: 'running', updatedAt: '2026-12-04T13:59:00Z' }),
    item({ key: 'GH-19', state: 'in_review', updatedAt: '2026-12-04T13:00:00Z' }),
    item({ key: 'GH-18', state: 'queued', updatedAt: '2026-12-04T12:00:00Z' }),
    item({ key: 'GH-17', state: 'failed', updatedAt: '2026-12-04T11:00:00Z' }),
    item({ key: 'GH-16', state: 'merged', updatedAt: '2026-12-03T11:00:00Z' }),
    item({ key: 'GH-15', state: 'cancelled', updatedAt: '2026-12-02T11:00:00Z' }),
    item({ key: 'GH-14', state: 'created', updatedAt: '2026-12-01T11:00:00Z' }),
    item({ key: 'GH-13', state: 'blocked', updatedAt: '2026-12-01T10:00:00Z' }),
    item({ key: 'GH-12', state: 'running', updatedAt: '2026-12-01T09:00:00Z' }),
  ],
  autoMerge: null,
  ...over,
})

/** The live factory serves no OTLP host and no trace fields; this adds them, as if they ever appeared. */
function withTraces(s: StatusResponse = status()): StatusResponse {
  const traces: Record<string, Partial<StatusItem>> = {
    'GH-20': { traceUrl: 'https://user:CANARY-trace-pass-0008@langfuse.example.test/project/p1/traces/t-20?k=CANARY-trace-query-0007#CANARY-trace-frag-0010' },
    'GH-19': { traceId: 't-19' },
    'GH-17': { traceUrl: 'javascript:alert(1)' },
  }
  return {
    ...s,
    health: { ...s.health, export: { on: true, backlog: 0, oldestAgeSeconds: null, ...s.health.export, host: 'https://CANARY-host-user-0005:pw@langfuse.example.test:4318/api/public/otel?token=CANARY-host-query-0006' } },
    items: s.items.map(i => ({ ...i, ...traces[i.key] })),
  }
}

const needs: NeedsYouResponse = { rows: [], briefsTotal: 0, openSessionPrs: 2, sessionLane: 'attended', raisedTotal: 0, forgeUnavailable: false }

// The live factory's shape (@asf/api DigestViewSchema): heartbeat rows by n, refusals per check.
const HEARTBEAT: HeartbeatRow[] = [
  { n: 1, label: 'changes released', value: 6, count: 6, note: 'merged, not released' },
  { n: 2, label: 'lead time, median', value: 0.5, count: 6 },
  { n: 3, label: 'change fail rate', value: 0.2, count: 6, note: 'reverts only' },
  { n: 5, label: 'merge rate', value: 0.48, count: 25 },
  { n: 8, label: 'health-gate trips', value: 0, count: 0 },
]
const weekDigest = (week: string, over: Partial<DigestResponse> = {}): DigestResponse => ({
  window: { week, start: `${week}-start`, end: `${week}-end`, weeks: 1, countsOnly: false, early: false },
  heartbeat: HEARTBEAT,
  localMode: true,
  refusals: [{ check: 'ci-check', count: 1 }, { check: 'lockfile-check', count: 1 }],
  export: { on: false, backlog: 0, oldestAgeSeconds: null },
  langfuseSecretKey: 'CANARY-digest-0009',
  ...over,
})
const cost = (value: number | null): HeartbeatRow => ({ n: 6, label: 'model cost per accepted change', value, count: 6 })

const ok = (data: DigestResponse): WeekResult => ({ state: 'ok', data })
const liveView = (s: StatusResponse = status(), n: NeedsYouResponse | null = needs): LiveView =>
  ({ d: toConsoleData({ status: s, needs: n, digest: null, config: null }, NOW), link: 'live', ageMs: 0, loaded: true })

const render = (v: LiveView, range?: RangeView) => renderToStaticMarkup(createElement(Console, { view: 'metrics', ...v, range }))
/** The Metrics view in its sample mode (the console itself never shows it in place of live data). */
const renderSample = (range?: RangeView) => renderToStaticMarkup(createElement(Metrics, {
  d: SAMPLE, sample: true, range: sampleRange(range ?? { days: 7, weeks: rangeWeeks(7, SAMPLE_NOW) }),
}))

function rangeOf(days: RangeDays, make: (w: string, i: number) => WeekResult | undefined): RangeView {
  const weeks = rangeWeeks(days, NOW)
  return { days, weeks, results: Object.fromEntries(weeks.map((w, i) => [w, make(w, i)])) }
}

/* ---------- ISO weeks and ranges ---------- */

describe('ISO weeks', () => {
  it('numbers weeks across a year boundary', () => {
    expect(isoWeek(Date.parse('2026-12-04T14:00:00Z'))).toBe('2026-W49')
    expect(isoWeek(Date.parse('2026-12-28T00:00:00Z'))).toBe('2026-W53')
    expect(isoWeek(Date.parse('2026-12-31T23:59:59Z'))).toBe('2026-W53')
    expect(isoWeek(Date.parse('2027-01-03T12:00:00Z'))).toBe('2026-W53')
    expect(isoWeek(Date.parse('2027-01-04T00:00:00Z'))).toBe('2027-W01')
    expect(isoWeek(Date.parse('2025-12-29T00:00:00Z'))).toBe('2026-W01')
    expect(isoWeek(Date.parse('2026-01-01T00:00:00Z'))).toBe('2026-W01')
    expect(isoWeek(Date.parse('2024-12-30T00:00:00Z'))).toBe('2025-W01')
  })

  it('lists consecutive weeks ending with the current one, across the year end', () => {
    expect(weeksEnding(Date.parse('2027-01-06T00:00:00Z'), 3)).toEqual(['2026-W52', '2026-W53', '2027-W01'])
    expect(rangeWeeks(7, NOW)).toEqual(['2026-W49'])
    expect(rangeWeeks(30, NOW)).toEqual(['2026-W45', '2026-W46', '2026-W47', '2026-W48', '2026-W49'])
    expect(rangeWeeks(90, NOW)).toHaveLength(13)
    expect(rangeWeeks(90, NOW)[0]).toBe('2026-W37')
  })
})

/* ---------- tiles ---------- */

describe('tiles', () => {
  it('live steps: null, object and array, shown as n/1', () => {
    expect(liveStepCount(null)).toBe(0)
    expect(liveStepCount(undefined)).toBe(0)
    expect(liveStepCount({ key: 'GH-14', step: 'build' })).toBe(1)
    expect(liveStepCount([{}, {}])).toBe(2)
    expect(liveStepTile(status())).toEqual({ label: 'Live steps · slot use', value: '0/1', note: 'one live step at a time (local mode)' })
    expect(liveStepTile(status({ liveStep: { key: 'GH-14', kind: 'build', startedAt: '2026-12-04T13:50:00Z' } })).value).toBe('1/1')
  })

  it('live steps: paused adds the pause reason', () => {
    expect(liveStepTile(status({ paused: true, pauseReason: 'owner pause' })).note).toBe('one live step at a time (local mode) · paused: owner pause')
    expect(liveStepTile(status({ paused: true, pauseReason: null })).note).toBe('one live step at a time (local mode) · paused')
  })

  it('runs today: bar ok below 80 %, warn at 80 %, bad at 100 %', () => {
    const t = (used: number, cap: number) => runsTodayTile(status({ dailyRuns: { used, cap } }))
    expect(t(0, 10)).toMatchObject({ value: '0/10', bar: { ratio: 0, tone: 'ok' } })
    expect(t(7, 10).bar?.tone).toBe('ok')
    expect(t(8, 10)).toMatchObject({ value: '8/10', bar: { ratio: 0.8, tone: 'warn' } })
    expect(t(10, 10)).toMatchObject({ value: '10/10', bar: { ratio: 1, tone: 'bad' } })
    expect(t(12, 10).bar).toEqual({ ratio: 1, tone: 'bad' })
    expect(runsTodayTile(status({ dailyRuns: undefined as never })).value).toBe('unavailable')
  })

  it('open items: excludes merged and cancelled, pipeline order then A to Z', () => {
    const t = openItemsTile(status())
    expect(t.value).toBe('7')
    expect(t.lines).toEqual([['queued', 1], ['running', 2], ['in_review', 1], ['failed', 1], ['blocked', 1], ['created', 1]])
  })

  it('sessions: value from openSessionPrs, lane only when string or number, unavailable without needs-you', () => {
    expect(sessionsTile(needs)).toEqual({ label: 'Sessions', value: '2', note: 'open session PRs · lane attended' })
    expect(sessionsTile({ ...needs, sessionLane: 3 }).note).toBe('open session PRs · lane 3')
    expect(sessionsTile({ ...needs, sessionLane: { maxOpenPRs: 2 } }).note).toBe('open session PRs')
    expect(sessionsTile(null, 'failed')).toMatchObject({ value: 'unavailable', note: '/v1/needs-you did not answer' })
    expect(sessionsTile(undefined, 'loading')).toMatchObject({ value: 'unavailable', note: 'loading from /v1/needs-you' })
  })

  it('merged this week (n1) and change fail rate (n3) from the current week', () => {
    const [m, f] = digestTiles(ok(weekDigest('2026-W49')))
    expect(m).toMatchObject({ label: 'Merged this week', value: '6' })
    expect(f).toEqual({ label: 'Change fail rate', value: '20%', note: 'reverts only' })
    const [, zero] = digestTiles(ok(weekDigest('2026-W49', { heartbeat: [{ n: 3, label: 'change fail rate', value: 0, count: 12 }] })))
    expect(zero).toEqual({ label: 'Change fail rate', value: '0%', note: 'current ISO week' })
    const [mm, ff] = digestTiles(ok(weekDigest('2026-W49', { heartbeat: [] })))
    expect(mm).toMatchObject({ value: 'unavailable', note: 'not reported by /v1/digest' })
    expect(ff).toMatchObject({ value: 'unavailable', note: 'not reported by /v1/digest' })
    const nulls = digestTiles(ok(weekDigest('2026-W49', { heartbeat: [{ n: 1, value: null, count: 0 }, { n: 3, value: null, count: 0 }] })))
    expect(nulls.map(t => t.value)).toEqual(['unavailable', '—'])
    expect(nulls[1].note).toBe('not measured this week')
    const noted = digestTiles(ok(weekDigest('2026-W49', { heartbeat: [{ n: 3, label: 'change fail rate', value: null, count: 0, note: 'no merges yet' }] })))
    expect(noted[1]).toEqual({ label: 'Change fail rate', value: '—', note: 'no merges yet' })
    expect(digestTiles({ state: 'failed' })[0]).toMatchObject({ value: 'unavailable', note: '/v1/digest did not answer' })
    expect(digestTiles(undefined)[0]).toMatchObject({ value: 'unavailable', note: 'loading from /v1/digest' })
  })

  it('renders all seven tile labels, Active agents unavailable', () => {
    const out = render(liveView(), rangeOf(7, w => ok(weekDigest(w))))
    for (const l of ['Active agents', 'Live steps · slot use', 'Sessions', 'Open items by state', 'Runs today vs cap', 'Merged this week', 'Change fail rate']) {
      expect(out).toContain(`data-tile="${l}"`)
    }
    expect(out).toMatch(/data-tile="Active agents"><span class="l">Active agents<\/span><span class="v">unavailable<\/span>/)
    expect(out).toContain('in_review 1')
    expect(out).not.toContain('Sample data')
  })

  it('needs-you missing: only the Sessions tile is unavailable', () => {
    const out = render(liveView(status(), null), rangeOf(7, w => ok(weekDigest(w))))
    expect(out).toMatch(/data-tile="Sessions"><span class="l">Sessions<\/span><span class="v">unavailable<\/span><span class="n">\/v1\/needs-you did not answer/)
  })
})

/* ---------- the three result numbers ---------- */

describe('Results page', () => {
  const [TIMES, LIVE, WAITING] = ['Times a person was needed, per change', 'From request to live, typical', 'Waiting for a person']
  const full: DigestResults = { merged: 6, timesNeeded: 2.1, hoursToLive: 0.8, waitingShare: 0.614 }
  const none = { timesNeeded: null, hoursToLive: null, waitingShare: null }
  const window = (over: object) => ({ week: '2026-W49', start: '2026-11-30T00:00:00Z', end: '2026-12-07T00:00:00Z', weeks: 1, countsOnly: false, early: false, ...over })
  const view = (results: DigestResults | undefined, over: object = {}) => resultsView(ok(weekDigest('2026-W49', { results, window: window(over) })))
  const cells = (v: ReturnType<typeof resultsView>) => v.tiles.map(t => [t.value, t.note])

  it('shows the three numbers as the factory sends them, with what they cover', () => {
    const v = view(full)
    expect(v.lede).toBe('Over 6 merged changes this week')
    expect(v.tiles).toEqual([
      { label: TIMES, value: '2.1', note: 'On average' },
      { label: LIVE, value: '48 min', note: 'Live means merged' },
      { label: WAITING, value: '61%', note: 'Of the time from request to live' },
    ])
    expect(view({ ...full, merged: 1, hoursToLive: 2.2 })).toMatchObject({ lede: 'Over 1 merged change this week', tiles: [{}, { value: '2.2 h' }, {}] })
  })

  it('a real zero is shown as zero', () => {
    expect(view({ merged: 5, timesNeeded: 0, hoursToLive: 1, waitingShare: 0 }).tiles.map(t => t.value)).toEqual(['0', '1 h', '0%'])
  })

  it('a four-week window keeps its numbers and is named', () => {
    const v = view(full, { weeks: 4 })
    expect(v.lede).toBe('Over 6 merged changes in the last 4 weeks')
    expect(v.tiles.map(t => t.value)).toEqual(['2.1', '48 min', '61%'])
  })

  it('under three reviewers the two numbers about people say so, and the hours still show', () => {
    const hidden = ['Not shown', 'The factory shows it only with three or more reviewers']
    expect(cells(view({ merged: 6, timesNeeded: null, hoursToLive: 3, waitingShare: null }))).toEqual([hidden, ['3 h', 'Live means merged'], hidden])
  })

  it('every other missing number says why, never zero', () => {
    const all = (value: string, note: string) => [[value, note], [value, note], [value, note]]
    const cases: [ReturnType<typeof resultsView>, string, string][] = [
      [resultsView(undefined), 'Loading', 'Reading the factory'],
      [resultsView({ state: 'loading' }), 'Loading', 'Reading the factory'],
      [resultsView({ state: 'failed' }), 'Not known', 'The factory did not answer'],
      [view(undefined), 'Not known', 'This factory does not report these numbers yet'],
      [view({ merged: 0, ...none }, { weeks: 4, countsOnly: true }), 'Not known', 'No change was merged in the last 4 weeks'],
      [view({ merged: 2, ...none }, { weeks: 4, countsOnly: true }), 'Not shown', 'Too few merged changes'],
      [view({ merged: 6, ...none }), 'Not known', 'The factory could not work it out'],
    ]
    for (const [v, value, note] of cases) {
      expect(cells(v)).toEqual(all(value, note))
      expect(JSON.stringify(v)).not.toMatch(/"value":"0/)
    }
    // Under the heading the same words stand alone as a sentence, so they name what is missing.
    expect(view(undefined).lede).toBe('This factory does not report these numbers yet')
    expect(view({ ...full, waitingShare: null }).tiles[2]).toMatchObject({ value: 'Not known', note: 'The factory could not work it out' })
  })

  it('renders the current week first, whatever the range; tiles and charts are folded below', () => {
    const r = rangeOf(30, (w, i) => ok(weekDigest(w, { results: { ...full, timesNeeded: i === 4 ? 2.1 : 9.9 } })))
    const out = render(liveView(), r)
    expect(out).toContain('<h1>Results</h1>')
    expect(out).toContain(`data-result="${TIMES}"><span class="l">${TIMES}</span><span class="v">2.1</span>`)
    expect(out.match(/data-result="/g)).toHaveLength(3)
    expect(out).not.toContain('9.9')
    const fold = out.indexOf('<details class="more"><summary>More numbers</summary>')
    expect(fold).toBeGreaterThan(out.lastIndexOf('data-result="'))
    expect(out.slice(fold)).toContain('<p class="lede">The factory right now, and week by week.</p>')
    for (const part of ['aria-label="Range"', 'data-tile="', 'data-chart="', 'Observability']) expect(out.indexOf(part)).toBeGreaterThan(fold)
  })

  it('sample mode shows sample numbers, labelled', () => {
    const out = renderSample()
    expect(out).toContain('Over 6 merged changes. Sample data.')
    for (const [label, value] of [[TIMES, '2.1'], [LIVE, '8.2 h'], [WAITING, '61%']]) {
      expect(out).toContain(`data-result="${label}"><span class="l">${label}</span><span class="v">${value}</span>`)
    }
  })
})

/* ---------- charts ---------- */

describe('charts', () => {
  it('merged, lead time, merge rate and gate refusals; no cost without a numeric n6 value', () => {
    const c = toCharts(rangeOf(30, w => ok(weekDigest(w))))
    expect(c.charts.map(x => x.id)).toEqual(['merged', 'leadTime', 'mergeRate', 'refusals'])
    expect(c.charts[0].points).toEqual([6, 6, 6, 6, 6])
    expect(c.charts.find(x => x.id === 'leadTime')?.points).toEqual([0.5, 0.5, 0.5, 0.5, 0.5])
    expect(c.charts.find(x => x.id === 'mergeRate')).toMatchObject({ unit: 'ratio', points: [0.48, 0.48, 0.48, 0.48, 0.48] })
    expect(c.charts.find(x => x.id === 'refusals')?.points).toEqual([2, 2, 2, 2, 2])
    const out = render(liveView(), rangeOf(30, w => ok(weekDigest(w))))
    for (const id of ['merged', 'leadTime', 'mergeRate', 'refusals']) expect(out).toContain(`data-chart="${id}"`)
    expect(out).toContain('<span>Merge rate</span><span class="num">48%</span>')
    expect(out).toContain('<span>Lead time (median)</span><span class="num">0.5 h</span>')
    expect(out).not.toContain('data-chart="cost"')
    expect(out).not.toContain('Cost per accepted change')
  })

  it('cost appears when one week reports a numeric n6 value', () => {
    const r = rangeOf(30, (w, i) => ok(weekDigest(w, { heartbeat: [...HEARTBEAT, cost(i === 2 ? 6.88 : null)] })))
    const c = toCharts(r)
    expect(c.charts.map(x => x.id)).toContain('cost')
    expect(c.charts.find(x => x.id === 'cost')?.points).toEqual([null, null, 6.88, null, null])
    const out = render(liveView(), r)
    expect(out).toContain('data-chart="cost"')
    expect(out).toContain('$6.88')
  })

  it('missing values are gaps; a series missing everywhere says not reported', () => {
    const r = rangeOf(30, (w, i) => ok(weekDigest(w, {
      heartbeat: i === 1 ? [] : [{ n: 1, label: 'changes released', value: 1, count: 1 }],
      refusals: i === 3 ? undefined : i === 4 ? [] : [{ check: 'ci-check', count: 3 }],
    })))
    const c = toCharts(r)
    expect(c.charts.find(x => x.id === 'merged')?.points).toEqual([1, null, 1, 1, 1])
    expect(c.charts.find(x => x.id === 'refusals')?.points).toEqual([3, 3, 3, null, 0])
    expect(c.charts.find(x => x.id === 'leadTime')?.reported).toBe(false)
    expect(render(liveView(), r)).toContain('data-not-reported="leadTime"')
  })

  it('the header number names its week when it is not the last week of the range', () => {
    const r = rangeOf(30, (w, i) => ok(weekDigest(w, { heartbeat: i === 4 ? [] : [{ n: 1, label: 'changes released', value: 10 + i, count: 1 }] })))
    const out = render(liveView(), r)
    expect(out).toContain('<span>Merged changes</span><span class="num">13 · W48</span>')
    const cur = render(liveView(), rangeOf(30, w => ok(weekDigest(w))))
    expect(cur).toContain('<span>Merged changes</span><span class="num">6</span>')
  })

  it('x axis: 13 weeks show every other label, always the first and the last', () => {
    expect(Array.from({ length: 13 }, (_, i) => axisShown(i, 13))).toEqual([true, false, true, false, true, false, true, false, true, false, true, false, true])
    expect(Array.from({ length: 5 }, (_, i) => axisShown(i, 5)).every(Boolean)).toBe(true)
    expect(Array.from({ length: 8 }, (_, i) => axisShown(i, 8))).toEqual([true, false, true, false, true, false, false, true])
    const out = render(liveView(), rangeOf(90, w => ok(weekDigest(w))))
    const axis = out.match(/<div class="maxis">(.*?)<\/div>/)![1]
    const labels = [...axis.matchAll(/<span>([^<]*)<\/span>/g)].map(m => m[1])
    expect(labels).toHaveLength(13)
    expect(labels[0]).toBe('W37')
    expect(labels[12]).toBe('W49')
    expect(labels.filter(Boolean)).toEqual(['W37', 'W39', 'W41', 'W43', 'W45', 'W47', 'W49'])
  })

  it('caption: real window from the answers, failed weeks unavailable', () => {
    const r = rangeOf(30, (w, i) => (i === 3 ? { state: 'failed' } : ok(weekDigest(w, { window: { week: w, start: `2026-11-0${i + 1}T00:00:00Z`, end: `2026-12-0${i + 1}T00:00:00Z`, weeks: 1, countsOnly: false, early: false } }))))
    const c = toCharts(r)
    expect(c.caption).toBe('Window 2026-11-01 to 2026-12-04 · 2026-W48 unavailable')
    expect(c.charts[0].points[3]).toBeNull()
    expect(render(liveView(), r)).toContain('2026-W48 unavailable')
    const noWindow = toCharts(rangeOf(30, w => ok(weekDigest(w, { window: null }))))
    expect(noWindow.caption).toBe('Window 2026-W45 to 2026-W49')
  })

  it('DIGEST_SERIES names every series in one table', () => {
    expect(DIGEST_SERIES.map(s => s.id)).toEqual(['merged', 'leadTime', 'mergeRate', 'cost', 'refusals'])
    expect(DIGEST_SERIES.map(s => 'heartbeat' in s.from ? s.from.heartbeat : 'refusals')).toEqual([1, 2, 5, 6, 'refusals'])
  })
})

/* ---------- Observability ---------- */

describe('Observability card', () => {
  it('host shows the origin only; not reported without it', () => {
    expect(safeOrigin('https://u:p@langfuse.example.test:4318/v1/traces?x=1#f')).toBe('https://langfuse.example.test:4318')
    expect(safeOrigin('ftp://langfuse.example.test')).toBeNull()
    expect(safeOrigin('not a url')).toBeNull()
    expect(safeLink('javascript:alert(1)')).toBeNull()
    const out = render(liveView(withTraces()), rangeOf(7, w => ok(weekDigest(w))))
    expect(out).toContain('https://langfuse.example.test:4318<')
    expect(out).not.toContain('/api/public/otel')
    expect(render(liveView(), rangeOf(7, () => undefined))).toMatch(/OTLP host<\/span><span class="mono">not reported</)
  })

  it('export: on/off pill, backlog, oldest age warn above 10 minutes', () => {
    const out = render(liveView(), rangeOf(7, w => ok(weekDigest(w))))
    expect(out).toContain('<span class="pill p-ok" data-export="on">on</span>')
    expect(out).toContain('backlog 3')
    expect(out).toContain('oldest 42s')
    expect(out).not.toContain('data-oldest-warn')
    const s = status()
    s.health.export = { on: false, backlog: 120, oldestAgeSeconds: 900 }
    const off = render(liveView(s), rangeOf(7, () => undefined))
    expect(off).toContain('<span class="pill p-mute" data-export="off">off</span>')
    expect(off).toContain('backlog 120')
    expect(off).toMatch(/<span class="pill p-warn" data-oldest-warn="true">oldest 15m<\/span>/)
    expect(exportSummary({ on: true, backlog: 0, oldestAgeSeconds: 600 })).toMatchObject({ value: 'on', tone: 'ok', oldest: 'oldest 10m', oldestWarn: false })
    expect(exportSummary({ on: true, backlog: 2, oldestAgeSeconds: 7300 })).toMatchObject({ tone: 'warn', oldest: 'oldest 2h', oldestWarn: true })
    expect(exportSummary(undefined)).toMatchObject({ value: 'unknown', backlog: null, oldest: null })
  })

  it('Health view export line uses the same real shape', () => {
    const s = status()
    s.health.export = { on: true, backlog: 5, oldestAgeSeconds: 900 }
    expect(liveView(s).d.health.find(h => h.name === 'export')).toEqual({ name: 'export', tone: 'warn', value: 'on', detail: 'backlog 5 · oldest 15m' })
    expect(liveView().d.health.find(h => h.name === 'export')).toEqual({ name: 'export', tone: 'ok', value: 'on', detail: 'backlog 3 · oldest 42s' })
  })

  it('links runs with a trace URL only, newest first, at most 10', () => {
    expect(toObservability(status()).runs.every(r => r.traceUrl === null && r.traceId === null)).toBe(true)
    const o = toObservability(withTraces())
    expect(o.runs.map(r => r.key)).toEqual(['GH-20', 'GH-19', 'GH-18', 'GH-17', 'GH-16', 'GH-15', 'GH-14', 'GH-13', 'GH-12'])
    expect(o.runs[0].traceUrl).toBe('https://langfuse.example.test/project/p1/traces/t-20')
    expect(o.runs[3].traceUrl).toBeNull()
    const many = status({ items: Array.from({ length: 14 }, (_, i) => item({ key: `GH-${i}`, state: 'queued', updatedAt: `2026-12-0${(i % 9) + 1}T00:00:00Z` })) })
    expect(toObservability(many).runs).toHaveLength(10)

    const out = render(liveView(withTraces()), rangeOf(7, w => ok(weekDigest(w))))
    const anchors = out.match(/<a [^>]*>Langfuse trace<\/a>/g) ?? []
    expect(anchors).toEqual(['<a href="https://langfuse.example.test/project/p1/traces/t-20" target="_blank" rel="noreferrer">Langfuse trace</a>'])
    expect(out).toContain('t-19</span> · no Langfuse link reported')
    expect(out).not.toContain('javascript:')
  })

  it('takes a trace URL from a failed-run row when the item has none', () => {
    const n: NeedsYouResponse = { ...needs, rows: [{ kind: 'failed-run', key: 'GH-18', traceUrl: 'https://langfuse.example.test/t/18' }] }
    expect(toObservability(status(), n).runs.find(r => r.key === 'GH-18')?.traceUrl).toBe('https://langfuse.example.test/t/18')
  })

  it('sample mode: export off, no host, no links', () => {
    const out = renderSample()
    expect(out).toContain('export off · Langfuse not configured')
    expect(out).toContain('Sample data')
    expect(out).not.toContain('OTLP host')
    expect(out).not.toContain('Langfuse trace')
    for (const l of ['Active agents', 'Merged this week', 'Change fail rate']) expect(out).toContain(`data-tile="${l}"`)
    for (const id of ['merged', 'leadTime', 'mergeRate', 'refusals']) expect(out).toContain(`data-chart="${id}"`)
    expect(out).not.toContain('data-not-reported')
    expect(out).toMatch(/data-tile="Active agents"><span class="l">Active agents<\/span><span class="v">unavailable<\/span>/)
    const r90 = sampleRange({ days: 90, weeks: rangeWeeks(90, NOW) })
    expect(Object.keys(r90.results)).toHaveLength(13)
  })
})

/* ---------- secrets ---------- */

/** Every source file under src/ (tests excluded below), as text. */
const SOURCES = import.meta.glob<string>(['./**/*.ts', './**/*.tsx'], { query: '?raw', import: 'default', eager: true })

describe('secrets', () => {
  it('no canary from status, needs-you or digest reaches the rendered page', () => {
    const r = rangeOf(90, w => ok(weekDigest(w)))
    const pages = [
      render(liveView(), r),
      render(liveView(withTraces()), r),
      renderSample(r),
      render({ d: SAMPLE, link: 'connecting', ageMs: null, loaded: false }),
    ]
    for (const page of pages) for (const c of CANARIES) expect(page).not.toContain(c)
    expect(JSON.stringify(liveView().d.metrics)).not.toMatch(/CANARY/)
    expect(JSON.stringify(liveView(withTraces()).d.metrics)).not.toMatch(/CANARY/)
    expect(JSON.stringify(liveView().d.health)).not.toMatch(/CANARY/)
  })

  it('no file under src/ names the Langfuse key or OTLP header env vars, or reads files', () => {
    const names = ['LANGFUSE_' + 'PUBLIC_KEY', 'LANGFUSE_' + 'SECRET_KEY', 'OTEL_EXPORTER_' + 'OTLP_HEADERS', 'OTEL_EXPORTER_' + 'OTLP_TRACES_HEADERS']
    const reads = [/from ['"](node:)?fs(\/promises)?['"]/, /\breadFile(Sync)?\(/, /process\.env/]
    const files = Object.keys(SOURCES).filter(f => !/\.test\.tsx?$/.test(f))
    expect(files).toContain('./metrics.ts')
    expect(files).toContain('./MetricsView.tsx')
    for (const f of files) {
      const text = SOURCES[f]
      for (const n of names) expect(text, `${f} names ${n}`).not.toContain(n)
      for (const re of reads) expect(text, `${f} reads files`).not.toMatch(re)
    }
  })
})

/* ---------- requests ---------- */

interface Rec { method: string; url: string; body: string }
function recorder(fail: (url: string, body: string) => boolean = () => false) {
  const calls: Rec[] = []
  const f = async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET', body = String(init?.body ?? '')
    calls.push({ method, url, body })
    if (fail(url, body)) return new Response('{}', { status: 502 })
    if (url === '/_console.json') return new Response(JSON.stringify({ apiPort: 7461 }), { status: 200 })
    const week = body ? (JSON.parse(body) as { week?: string }).week : undefined
    return new Response(JSON.stringify(url === '/v1/digest' && week ? weekDigest(week) : url === '/v1/status' ? status() : url === '/v1/needs-you' ? needs : { heartbeat: [] }), { status: 200 })
  }
  return { f, calls, weeks: () => calls.filter(c => c.url === '/v1/digest' && c.body !== '{}').map(c => (JSON.parse(c.body) as { week: string }).week) }
}

describe('range loading', () => {
  it('callDigestWeek posts only the week', async () => {
    const { f, calls } = recorder()
    const d = await callDigestWeek(f, '2026-W49')
    expect(d.heartbeat.find(r => r.n === 1)?.value).toBe(6)
    expect(calls).toEqual([{ method: 'POST', url: '/v1/digest', body: '{"week":"2026-W49"}' }])
  })

  it('7, 30 and 90 days read 1, 5 and 13 consecutive weeks; 30 to 90 reads only the 8 new weeks', async () => {
    for (const days of RANGE_DAYS) {
      const { f, weeks } = recorder()
      await createDigestCache(f, () => NOW).load(rangeWeeks(days, NOW))
      expect(weeks()).toEqual(weeksEnding(NOW, { 7: 1, 30: 5, 90: 13 }[days]))
    }
    const { f, weeks } = recorder()
    const cache = createDigestCache(f, () => NOW)
    await cache.load(rangeWeeks(30, NOW))
    expect(weeks()).toHaveLength(5)
    await cache.load(rangeWeeks(90, NOW))
    expect(weeks()).toHaveLength(13)
    expect(weeks().slice(5).sort()).toEqual(rangeWeeks(90, NOW).slice(0, 8).sort())
    await cache.load(rangeWeeks(7, NOW))
    expect(weeks()).toHaveLength(13)
    expect(cache.get('2026-W49')).toMatchObject({ state: 'ok' })
  })

  it('re-reads only the current week, at most every 60 s', async () => {
    let now = NOW
    const { f, weeks } = recorder()
    const cache = createDigestCache(f, () => now)
    await cache.load(rangeWeeks(30, NOW))
    now += DIGEST_REFRESH_MS - 1
    await cache.load(rangeWeeks(30, NOW))
    expect(weeks()).toHaveLength(5)
    now += 1
    await cache.load(rangeWeeks(30, NOW))
    expect(weeks().slice(5)).toEqual(['2026-W49'])
  })

  it('stamps a read when it is asked for, so the 60 s tick re-reads even after a slow answer', async () => {
    let now = NOW
    const { f: rec, weeks } = recorder()
    // Each answer takes 5 s on the page clock.
    const slow = async (url: string, init?: RequestInit) => { now += 5_000; return rec(url, init) }
    const cache = createDigestCache(slow, () => now)
    const tick = NOW
    await cache.load(rangeWeeks(7, tick))
    expect(now).toBe(NOW + 5_000)
    now = tick + DIGEST_REFRESH_MS
    await cache.load(rangeWeeks(7, now))
    expect(weeks()).toEqual(['2026-W49', '2026-W49'])
    now = tick + 2 * DIGEST_REFRESH_MS
    await cache.load(rangeWeeks(7, now))
    expect(weeks()).toHaveLength(3)
  })

  it('re-reads once a week read while current and since ended', async () => {
    let now = NOW
    const calls: string[] = []
    const f = async (_url: string, init?: RequestInit) => {
      const week = (JSON.parse(String(init?.body)) as { week: string }).week
      calls.push(week)
      return new Response(JSON.stringify(weekDigest(week)), { status: 200 })
    }
    const cache = createDigestCache(f, () => now)
    await cache.load(rangeWeeks(30, NOW))
    expect(calls).toEqual(['2026-W45', '2026-W46', '2026-W47', '2026-W48', '2026-W49'])
    // Ended weeks are kept; window.early (first weeks after install) does not cause re-reads.
    await cache.load(rangeWeeks(30, NOW))
    expect(calls).toHaveLength(5)
    // W49 was current when read; once it has ended it is read once more, then kept.
    now = Date.parse('2026-12-07T00:00:10Z') // Monday of 2026-W50
    await cache.load(weeksEnding(NOW, 5))
    expect(calls.slice(5)).toEqual(['2026-W49'])
    now += DIGEST_REFRESH_MS * 3
    await cache.load(weeksEnding(NOW, 5))
    expect(calls).toHaveLength(6)
  })

  it('a 4-week window is a gap in charts and a dash in the weekly tiles; its refusals still count', () => {
    const quiet = (w: string) => weekDigest(w, { window: { week: w, start: `${w}-start`, end: `${w}-end`, weeks: 4, countsOnly: false, early: false } })
    const c = toCharts(rangeOf(30, (w, i) => ok(i === 4 ? quiet(w) : weekDigest(w))))
    expect(c.charts.find(x => x.id === 'merged')?.points[4]).toBeNull()
    // Refusals are the week's own even in a 4-week answer (PRD 4.3, AC 4): counted, not a gap.
    expect(c.charts.find(x => x.id === 'refusals')?.points[4]).toBe(2)
    expect(seriesValue(quiet('2026-W49'), DIGEST_SERIES.find(s => s.id === 'refusals')!)).toBe(2)
    expect(seriesValue(quiet('2026-W49'), DIGEST_SERIES.find(s => s.id === 'merged')!)).toBeNull()
    const [m, f] = digestTiles(ok(quiet('2026-W49')))
    expect(m).toMatchObject({ value: '—', note: 'quiet week: the factory reports a 4-week window' })
    expect(f.value).toBe('—')
  })

  it('range reads run only on the Metrics view while live', () => {
    expect(rangeReadsOn('metrics', 'live')).toBe(true)
    expect(rangeReadsOn('metrics', 'offline')).toBe(false)
    expect(rangeReadsOn('metrics', 'connecting')).toBe(false)
    expect(rangeReadsOn('overview', 'live')).toBe(false)
  })

  it('keeps at most 4 reads in flight', async () => {
    let inFlight = 0, peak = 0
    const f = async (_url: string, init?: RequestInit) => {
      inFlight++; peak = Math.max(peak, inFlight)
      await new Promise(r => setTimeout(r, 5))
      inFlight--
      return new Response(JSON.stringify(weekDigest(JSON.parse(String(init?.body)).week)), { status: 200 })
    }
    await createDigestCache(f, () => NOW).load(rangeWeeks(90, NOW))
    expect(peak).toBe(DIGEST_PARALLEL)
  })

  it('keeps at most 4 reads in flight across overlapping loads', async () => {
    let inFlight = 0, peak = 0
    const f = async (_url: string, init?: RequestInit) => {
      inFlight++; peak = Math.max(peak, inFlight)
      await new Promise(r => setTimeout(r, 5))
      inFlight--
      return new Response(JSON.stringify(weekDigest(JSON.parse(String(init?.body)).week)), { status: 200 })
    }
    const cache = createDigestCache(f, () => NOW)
    const first = new AbortController()
    const a = cache.load(rangeWeeks(30, NOW), first.signal)
    const b = cache.load(rangeWeeks(90, NOW))
    const c = cache.load(rangeWeeks(90, NOW))
    await Promise.all([a, b, c])
    expect(peak).toBe(DIGEST_PARALLEL)
    for (const w of rangeWeeks(90, NOW)) expect(cache.get(w)).toMatchObject({ state: 'ok' })
  })

  it('an aborted load waiting for a slot gives it up without reading', async () => {
    const { f, weeks } = recorder()
    let release = () => {}
    const gate = new Promise<void>(r => { release = r })
    const gated = async (url: string, init?: RequestInit) => { await gate; return f(url, init) }
    const cache = createDigestCache(gated, () => NOW)
    const a = cache.load(rangeWeeks(30, NOW))
    const ctl = new AbortController()
    const b = cache.load(rangeWeeks(90, NOW), ctl.signal)
    ctl.abort()
    await b
    release()
    await a
    expect(weeks()).toHaveLength(5)
  })

  it('a failed week is unavailable; an aborted load stores nothing', async () => {
    const { f } = recorder((_u, b) => b.includes('2026-W47'))
    const cache = createDigestCache(f, () => NOW)
    await cache.load(rangeWeeks(30, NOW))
    expect(cache.get('2026-W47')).toEqual({ state: 'failed' })
    const ctl = new AbortController()
    const slow = async (_url: string, init?: RequestInit) => new Promise<Response>((_ok, no) => init?.signal?.addEventListener('abort', () => no(new Error('aborted'))))
    const c2 = createDigestCache(slow, () => NOW)
    const p = c2.load(rangeWeeks(30, NOW), ctl.signal)
    expect(c2.get('2026-W45')).toEqual({ state: 'loading' })
    ctl.abort()
    await p
    expect(c2.get('2026-W45')).toBeUndefined()
  })

  it('a week with no answer within DIGEST_TIMEOUT_MS of its start fails alone, gives its place to the next week and is read again', async () => {
    vi.useFakeTimers({ now: NOW })
    try {
      const { f: rec, weeks } = recorder()
      let hang = true
      const aborted: string[] = []
      const f = (url: string, init?: RequestInit): Promise<Response> => {
        const answer = rec(url, init)
        const { week } = JSON.parse(String(init?.body)) as { week: string }
        if (!hang || week > '2026-W48') return answer
        init?.signal?.addEventListener('abort', () => aborted.push(week))
        return new Promise<Response>(() => {})
      }
      const cache = createDigestCache(f)
      const ctl = new AbortController()
      const p = cache.load(rangeWeeks(30, NOW), ctl.signal)
      await vi.advanceTimersByTimeAsync(DIGEST_TIMEOUT_MS - 1)
      expect(weeks()).toHaveLength(DIGEST_PARALLEL)
      expect(cache.get('2026-W45')).toEqual({ state: 'loading' })
      await vi.advanceTimersByTimeAsync(1)
      await p
      const hung = ['2026-W45', '2026-W46', '2026-W47', '2026-W48']
      expect(aborted).toEqual(hung)
      expect(ctl.signal.aborted).toBe(false)
      for (const w of hung) expect(cache.get(w)).toEqual({ state: 'failed' })
      // The week that waited for a place is read then, and its limit starts then.
      expect(cache.get('2026-W49')).toMatchObject({ state: 'ok' })
      hang = false
      await cache.load(rangeWeeks(30, NOW), ctl.signal)
      for (const w of hung) expect(cache.get(w)).toMatchObject({ state: 'ok' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('sends only the four read-only actions as POST and GET /_console.json', async () => {
    const { f, calls } = recorder()
    const stop = startLive(() => {}, f, () => NOW)
    await vi.waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(ACTIONS.length))
    stop()
    await fetchApiPort(f)
    const cache = createDigestCache(f, () => NOW)
    for (const days of RANGE_DAYS) await cache.load(rangeWeeks(days, NOW))
    expect(calls.length).toBe(4 + 1 + 13)
    const allowed = new Set(ACTIONS.map(a => `/v1/${a}`))
    for (const c of calls) {
      if (c.method === 'GET') expect(c.url).toBe('/_console.json')
      else {
        expect(c.method).toBe('POST')
        expect(allowed.has(c.url)).toBe(true)
        expect(c.body === '{}' || (c.url === '/v1/digest' && /^\{"week":"\d{4}-W\d{2}"\}$/.test(c.body))).toBe(true)
      }
    }
    expect(emptyLiveState().digest.state).toBe('loading')
  })
})

/* ---------- theme ---------- */

describe('theme', () => {
  it('Metrics CSS uses tokens only, no color literals', async () => {
    // Vitest serves CSS ?raw imports empty, so read the file; src/ has no Node types, hence the narrow local type.
    const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(p: URL, enc: 'utf8'): string }
    const css = fs.readFileSync(new URL('./styles.css', import.meta.url), 'utf8')
    const at = css.indexOf('/* ---------- metrics')
    expect(at).toBeGreaterThan(0)
    const section = css.slice(at).replace(/\/\*[\s\S]*?\*\//g, '')
    expect(section).toContain('var(--accent)')
    expect(section).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(|\b(white|black)\b(?!-)/)
  })

  it('every fill and stroke in the Metrics markup is a token or none', () => {
    const r = rangeOf(30, (w, i) => ok(weekDigest(w, i === 0 ? { heartbeat: [...HEARTBEAT, cost(2)] } : {})))
    // The page's own markup: the sidebar's icons and logo are not part of the Metrics view.
    const page = (html: string) => /<main class="page">([\s\S]*)<\/main>/.exec(html)?.[1] ?? ''
    for (const out of [page(render(liveView(), r)), renderSample()]) {
      const attrs = out.match(/\b(fill|stroke)="[^"]*"/g) ?? []
      expect(attrs.length).toBeGreaterThan(4)
      for (const a of attrs) expect(a).toMatch(/^(fill|stroke)="(var\(--[a-z-]+\)|none)"$/)
    }
  })
})

/* ---------- routing ---------- */

describe('Dashboard tab (the former Metrics view)', () => {
  it('is in the sidebar as Dashboard, with hash #dashboard', () => {
    const out = renderToStaticMarkup(createElement(Console, { view: 'home', d: SAMPLE, link: 'offline', ageMs: null }))
    expect(out).toMatch(/<a href="#dashboard" class="sb-item"[^>]*data-nav="dashboard"/)
    expect(out).toContain('>Dashboard<')
  })

  it('reads the digest range on #dashboard and on its #metrics alias', () => {
    expect(rangeReadsOn('dashboard', 'live')).toBe(true)
    expect(rangeReadsOn('dashboard', 'stale')).toBe(true)
    expect(rangeReadsOn('dashboard', 'offline')).toBe(false)
  })
})
