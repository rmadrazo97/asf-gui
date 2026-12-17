// The Dashboard's card models (specs/dashboard/prd.md §4.2, §4.3, §4.4, §5): the period and its reads, D and S cards,
// quiet weeks, nulls with reasons, the delta rule, the "all apps" flag and the N slots.
import { describe, expect, it } from 'vitest'
import type { DigestResponse, StatusResponse } from './api.ts'
import {
  type Card, DEFAULT_PERIOD, delta, gateMeasuredOn, type KpiCard, LIST_PRICE, type LineCard, loadPeriod, MERGE_RATE_NOTE, NOT_REPORTED, type Period,
  PERIODS, periodView, type PeriodView, periodWeeks, QUIET_TIP, TABS, toDashboard, valueText, type BarListCard, type SplitCard,
} from './dashboard.ts'
import { countsOnlyWeek, digestWeek, HEARTBEAT_WEEK, olderFactoryWeek, peopleHiddenWeek, quietWeek } from './fixtures/v1-digest.ts'
import { LIVE_STATUS } from './fixtures/v1-live.ts'
import { createDigestCache, DIGEST_PARALLEL, DIGEST_REFRESH_MS } from './live.ts'
import { offlineRange, weeksEnding, type WeekResult } from './metrics.ts'

const NOW = Date.parse('2026-12-04T14:00:00Z') // Friday of 2026-W49
const STATUS = LIVE_STATUS as StatusResponse

const ok = (data: DigestResponse): WeekResult => ({ state: 'ok', data })
/** A period whose week `i` (0 = newest) answers `make(week, i)`. */
function periodOf(period: Period, make: (w: string, i: number) => WeekResult | undefined): PeriodView {
  const weeks = periodWeeks(period, NOW)
  return { period, weeks, results: Object.fromEntries(weeks.map((w, i) => [w, make(w, i)])) }
}
const all = (period: Period = 12) => periodOf(period, w => ok(digestWeek(w)))
const card = <C extends Card>(m: ReturnType<typeof toDashboard>, tab: (typeof TABS)[number], id: string) => m.tabs[tab].find(c => c.id === id) as C
/** A week whose heartbeat row `n` has `value`, every other row as in a strict week. */
const withRow = (w: string, n: number, value: number | null) =>
  digestWeek(w, { heartbeat: HEARTBEAT_WEEK.map(r => (r.n === n ? { ...r, value } : r)) })

describe('the period', () => {
  it('is 4, 12 or 26 whole ISO weeks, 12 by default, newest first', () => {
    expect(PERIODS).toEqual([4, 12, 26])
    expect(DEFAULT_PERIOD).toBe(12)
    expect(periodWeeks(4, NOW)).toEqual(['2026-W49', '2026-W48', '2026-W47', '2026-W46'])
    expect(periodWeeks(12, NOW)).toEqual([...weeksEnding(NOW, 12)].reverse())
    expect(periodWeeks(26, NOW)).toHaveLength(26)
    expect(periodWeeks(26, NOW).at(-1)).toBe('2026-W24')
  })

  it('reads one digest per week through the digest cache, newest first, at most 4 at a time', async () => {
    const started: string[] = []
    let inFlight = 0, peak = 0
    const f = async (_url: string, init?: RequestInit) => {
      const { week } = JSON.parse(String(init?.body)) as { week: string }
      started.push(week)
      inFlight++; peak = Math.max(peak, inFlight)
      await new Promise(r => setTimeout(r, 2))
      inFlight--
      return new Response(JSON.stringify(digestWeek(week)), { status: 200 })
    }
    let clock = NOW
    const cache = createDigestCache(f, () => clock)
    await loadPeriod(cache, 26, NOW)
    expect(started).toHaveLength(26)
    expect(started.slice(0, DIGEST_PARALLEL)).toEqual(periodWeeks(26, NOW).slice(0, DIGEST_PARALLEL))
    expect(new Set(started)).toEqual(new Set(periodWeeks(26, NOW)))
    expect(peak).toBe(DIGEST_PARALLEL)
    for (const w of periodWeeks(26, NOW)) expect(periodView(cache, 26, NOW).results[w]).toMatchObject({ state: 'ok' })
    // Ended weeks are read once; going down to 12 weeks reads nothing new, and the current week again after 60 s.
    await loadPeriod(cache, 12, NOW)
    expect(started).toHaveLength(26)
    clock = NOW + DIGEST_REFRESH_MS
    await loadPeriod(cache, 12, clock)
    expect(started.slice(26)).toEqual(['2026-W49'])
  })

  it('offline, a week not yet read says the factory can\'t be reached, and the caption counts it', () => {
    const v = offlineRange(periodOf(12, (w, i) => (i < 2 ? ok(digestWeek(w)) : i === 2 ? { state: 'loading' } : undefined)))
    expect(v.period).toBe(12)
    expect(v.results['2026-W47']).toEqual({ state: 'unreachable' })
    expect(toDashboard(v, STATUS, null).caption).toBe("10 weeks not read: the factory can't be reached")
  })
})

describe('the cards of every tab (PRD 4.2)', () => {
  const m = toDashboard(all(), STATUS, null)

  it('lists each tab\'s cards in the PRD\'s order', () => {
    expect(TABS.map(t => [t, m.tabs[t].map(c => c.id)])).toEqual([
      ['overview', ['merged', 'hoursToLive', 'costPerMerged', 'timesNeeded', 'mergedWeeks', 'waitingSplit', 'endings']],
      ['spend', ['spendPeriod', 'costPerMerged', 'spendWeek', 'runsToday', 'spendByModel', 'spendByApp', 'spendByStep', 'costLine']],
      ['speed', ['hoursToLive', 'mergeRate', 'buildMedian', 'stepsRun', 'hoursLine', 'stepTable']],
      ['autonomy', ['timesNeededLine', 'waitingLine']],
      ['quality', ['failRate', 'takenBack', 'gateTrips', 'failedRuns', 'failRateLine', 'refusals', 'failReasons']],
    ])
  })

  it('every card names its source', () => {
    for (const t of TABS) for (const c of m.tabs[t]) expect(c.source.chip).toMatch(/^(digest|status) · \S/)
    expect(card(m, 'overview', 'hoursToLive').source.chip).toBe('digest · results.hoursToLive')
    expect(card(m, 'spend', 'costLine').source.chip).toBe('digest · heartbeat 6')
    expect(card(m, 'spend', 'runsToday').source.chip).toBe('status · dailyRuns')
    expect(card(m, 'quality', 'refusals').source.chip).toBe('digest · refusals')
  })

  it('the N cards are slots that say "not reported by this factory", even when an answer carries more fields', () => {
    const extra = toDashboard(periodOf(12, w => ok(digestWeek(w, { ended: [{ app: 'shop', state: 'merged', count: 3 }] }))), STATUS, null)
    const slots = TABS.flatMap(t => extra.tabs[t].filter(c => c.kind === 'slot').map(c => c.id))
    expect(slots).toEqual(['merged', 'mergedWeeks', 'endings', 'spendPeriod', 'spendWeek', 'spendByModel', 'spendByApp', 'spendByStep',
      'buildMedian', 'stepsRun', 'stepTable', 'takenBack', 'failedRuns', 'failReasons'])
    for (const t of TABS) for (const c of extra.tabs[t]) if (c.kind === 'slot') {
      expect(c.reason).toBe(NOT_REPORTED)
      expect(c.source.scope).toBe('app')
    }
  })

  it('the D KPIs show this week\'s number from the newest week', () => {
    expect(card<KpiCard>(m, 'overview', 'hoursToLive')).toMatchObject({ kind: 'kpi', value: 6.25, text: '6.3 h', when: 'this week', reason: null })
    expect(card<KpiCard>(m, 'overview', 'costPerMerged')).toMatchObject({ value: 3.25, text: '$3.25' })
    expect(card<KpiCard>(m, 'overview', 'timesNeeded')).toMatchObject({ value: 1.5, text: '1.5' })
    expect(card<KpiCard>(m, 'speed', 'mergeRate')).toMatchObject({ value: 0.6, text: '60%' })
    expect(card<KpiCard>(m, 'quality', 'failRate')).toMatchObject({ value: 0.1, text: '10%' })
    expect(card<KpiCard>(m, 'quality', 'gateTrips')).toMatchObject({ value: 1, text: '1', measuredOn: 'measured on 1 of 2 apps' })
    expect(card<SplitCard>(m, 'overview', 'waitingSplit')).toMatchObject({ kind: 'split', waiting: 0.4, rest: 0.6, reason: null, when: 'this week' })
  })

  it('dollars say "list price, not a bill"; the merge rate says recent weeks read low', () => {
    for (const [t, id] of [['overview', 'costPerMerged'], ['spend', 'costPerMerged'], ['spend', 'costLine'], ['spend', 'spendPeriod'], ['spend', 'spendByApp']] as const)
      expect(card(m, t, id).notes).toContain(LIST_PRICE)
    expect(card(m, 'speed', 'mergeRate').notes).toEqual([MERGE_RATE_NOTE])
  })

  it('runs today against the cap, from status', () => {
    expect(card<KpiCard>(m, 'spend', 'runsToday')).toMatchObject({ value: 12, text: '12/1000', when: 'today', delta: null, cap: { cap: 1000, ratio: 0.012, tone: 'ok' } })
    const full = toDashboard(all(), { ...STATUS, dailyRuns: { used: 10, cap: 10 } }, null)
    expect(card<KpiCard>(full, 'spend', 'runsToday').cap).toEqual({ cap: 10, ratio: 1, tone: 'bad' })
    const at = (used: number, cap: number) => card<KpiCard>(toDashboard(all(), { ...STATUS, dailyRuns: { used, cap } }, null), 'spend', 'runsToday')
    expect(at(7, 10).cap).toEqual({ cap: 10, ratio: 0.7, tone: 'ok' })
    expect(at(8, 10).cap).toEqual({ cap: 10, ratio: 0.8, tone: 'warn' })
    expect(at(12, 10)).toMatchObject({ value: 12, text: '12/10', cap: { cap: 10, ratio: 1, tone: 'bad' } })
    expect(card<KpiCard>(toDashboard(all(), {} as StatusResponse, null), 'spend', 'runsToday')).toMatchObject({ value: null, text: '—', reason: 'dailyRuns not reported by /v1/status' })
    expect(card<KpiCard>(toDashboard(all(), null, null), 'spend', 'runsToday')).toMatchObject({ value: null, text: '—', reason: '/v1/status did not answer' })
  })

  it('refusals by check add up the period\'s weeks, most first', () => {
    expect(card<BarListCard>(m, 'quality', 'refusals')).toMatchObject({ kind: 'bars', rows: [{ label: 'ci-check', value: 24 }, { label: 'lockfile-check', value: 12 }], reason: null })
    const none = toDashboard(periodOf(12, w => ok(digestWeek(w, { refusals: [] }))), STATUS, null)
    expect(card<BarListCard>(none, 'quality', 'refusals')).toMatchObject({ rows: [], reason: 'no refusals in the period' })
  })
})

describe('where the old Results and Metrics tiles went (PRD 4.5, AC 12)', () => {
  const m = toDashboard(all(), STATUS, null)
  /** Each old tile or weekly chart: the cards that show it now, as `tab/id`, and the field they read. */
  const MOVED: [old: string, cards: string[], chip: string][] = [
    ['Results: times a person was needed', ['overview/timesNeeded', 'autonomy/timesNeededLine'], 'digest · results.timesNeeded'],
    ['Results: from request to live', ['overview/hoursToLive', 'speed/hoursToLive', 'speed/hoursLine'], 'digest · results.hoursToLive'],
    ['Results: waiting for a person', ['overview/waitingSplit', 'autonomy/waitingLine'], 'digest · results.waitingShare'],
    // Heartbeat row 1 was the old count; the Dashboard counts merges in the week (a slot until the field is served).
    ['Merged this week, weekly merged chart', ['overview/merged', 'overview/mergedWeeks'], 'digest · window.mergedInWeek'],
    ['Change fail rate', ['quality/failRate', 'quality/failRateLine'], 'digest · heartbeat 3'],
    ['Weekly lead time chart', ['speed/hoursLine'], 'digest · results.hoursToLive'],
    ['Weekly merge rate chart', ['speed/mergeRate'], 'digest · heartbeat 5'],
    ['Weekly cost chart', ['spend/costLine', 'spend/costPerMerged', 'overview/costPerMerged'], 'digest · heartbeat 6'],
    ['Weekly gate refusals chart', ['quality/refusals'], 'digest · refusals'],
    ['Runs today vs cap', ['spend/runsToday'], 'status · dailyRuns'],
  ]

  it('every old tile and weekly chart has a card where 4.5 says, and the card names its field', () => {
    for (const [old, cards, chip] of MOVED) {
      for (const at of cards) {
        const [tab, id] = at.split('/') as [(typeof TABS)[number], string]
        expect(card(m, tab, id), `${old} → ${at}`).toBeTruthy()
        expect(card(m, tab, id).source.chip, `${old} → ${at}`).toBe(chip)
      }
    }
  })

  it('live steps, sessions, open items and active agents are dropped here (they live on Home and Runs)', () => {
    const titles = TABS.flatMap(t => m.tabs[t].map(c => c.title))
    for (const gone of [/live step/i, /session/i, /open item/i, /active agent/i]) expect(titles.filter(x => gone.test(x))).toEqual([])
  })
})

describe('quiet weeks (window.weeks 4)', () => {
  const v = periodOf(12, (w, i) => ok(i === 0 || i === 3 ? quietWeek(w) : digestWeek(w)))
  const m = toDashboard(v, STATUS, null)

  it('are hollow dashed points with the tooltip "4-week window", never a gap or a weekly value', () => {
    const line = card<LineCard>(m, 'speed', 'hoursLine')
    expect(line.points.map(p => p.week)).toEqual(weeksEnding(NOW, 12))
    expect(m.labels).toEqual(weeksEnding(NOW, 12).map(w => w.slice(5)))
    const quiet = line.points.filter(p => p.quiet)
    expect(quiet.map(p => p.week)).toEqual(['2026-W46', '2026-W49'])
    for (const p of quiet) expect(p).toMatchObject({ value: 6.25, tip: QUIET_TIP })
    expect(line.points.filter(p => !p.quiet).every(p => p.tip === p.week)).toBe(true)
  })

  it('a KPI from a quiet answer says "last 4 weeks"', () => {
    expect(card<KpiCard>(m, 'overview', 'hoursToLive')).toMatchObject({ value: 6.25, when: 'last 4 weeks' })
    expect(card<SplitCard>(m, 'overview', 'waitingSplit').when).toBe('last 4 weeks')
  })

  it('refusals are counted on 4-week answers (AC 4): every week adds its own', () => {
    expect(card<BarListCard>(m, 'quality', 'refusals').rows).toEqual([{ label: 'ci-check', value: 24 }, { label: 'lockfile-check', value: 12 }])
  })
})

describe('null is "not reported", with the reason, never 0 (PRD 4.4, AC 7)', () => {
  it('too few merges in 4 weeks: counts only', () => {
    const m = toDashboard(periodOf(12, w => ok(countsOnlyWeek(w))), STATUS, null)
    for (const [t, id] of [['overview', 'hoursToLive'], ['overview', 'costPerMerged'], ['speed', 'mergeRate'], ['quality', 'failRate']] as const)
      expect(card<KpiCard>(m, t, id)).toMatchObject({ value: null, text: '—', reason: 'too few merged changes', when: 'last 4 weeks' })
    expect(card<KpiCard>(m, 'quality', 'gateTrips')).toMatchObject({ value: null, text: '—', reason: 'not measured' })
    expect(card<LineCard>(m, 'speed', 'hoursLine')).toMatchObject({ reported: false })
    // A null point says why, even from a 4-week answer: the tip is the reason, not "4-week window".
    expect(card<LineCard>(m, 'speed', 'hoursLine').points.every(p => p.value === null && p.quiet && p.tip === 'too few merged changes')).toBe(true)
  })

  it('the numbers about people are hidden: the Autonomy tab says why instead of drawing', () => {
    const m = toDashboard(periodOf(12, w => ok(peopleHiddenWeek(w))), STATUS, null)
    const why = 'shown only to the sole owner, or with three or more reviewers'
    expect(card<KpiCard>(m, 'overview', 'timesNeeded')).toMatchObject({ value: null, text: '—', reason: why })
    expect(card<KpiCard>(m, 'overview', 'hoursToLive').value).toBe(6.25)
    expect(m.autonomyWhy).toBe(why)
    expect(toDashboard(all(), STATUS, null).autonomyWhy).toBeNull()
    const mixed = toDashboard(periodOf(12, (w, i) => ok(i === 5 ? digestWeek(w) : peopleHiddenWeek(w))), STATUS, null)
    expect(mixed.autonomyWhy).toBeNull()
  })

  it('a factory older than results and heartbeats', () => {
    const m = toDashboard(periodOf(12, w => ok(olderFactoryWeek(w))), STATUS, null)
    expect(card<KpiCard>(m, 'overview', 'hoursToLive')).toMatchObject({ value: null, text: '—', reason: NOT_REPORTED })
    expect(card<KpiCard>(m, 'overview', 'costPerMerged').value).toBe(3.25)
    expect(card<KpiCard>(m, 'quality', 'gateTrips').measuredOn).toBe(`apps measured: ${NOT_REPORTED}`)
  })

  it('no merge, a missing row, a failed or loading week', () => {
    const none = toDashboard(periodOf(4, w => ok(digestWeek(w, { results: { merged: 0, timesNeeded: null, hoursToLive: null, waitingShare: null } }))), STATUS, null)
    expect(card<KpiCard>(none, 'overview', 'hoursToLive')).toMatchObject({ value: null, reason: 'no change was merged this week' })
    const noRow = toDashboard(periodOf(4, w => ok(digestWeek(w, { heartbeat: HEARTBEAT_WEEK.filter(r => r.n !== 6) }))), STATUS, null)
    expect(card<KpiCard>(noRow, 'overview', 'costPerMerged')).toMatchObject({ value: null, reason: 'not reported by /v1/digest' })
    const failed = toDashboard(periodOf(12, (w, i) => (i === 0 || i === 4 ? { state: 'failed' } : i === 1 ? undefined : ok(digestWeek(w)))), STATUS, null)
    expect(card<KpiCard>(failed, 'overview', 'hoursToLive')).toMatchObject({ value: null, text: '—', reason: 'the factory did not answer for this week' })
    expect(card<LineCard>(failed, 'speed', 'hoursLine').points.filter(p => p.value === null).map(p => p.reason))
      .toEqual(['the factory did not answer for this week', 'loading', 'the factory did not answer for this week'])
    expect(failed).toMatchObject({ failed: 2, loading: 1, caption: '2 weeks failed · 1 week loading' })
    expect(toDashboard(all(), STATUS, null).caption).toBe('')
  })

  it('a row note is a label, not a reason: only "not measured" says why', () => {
    // The factory sends "reverts only" and the list-price note on rows 3 and 6 whatever their value.
    const m = toDashboard(periodOf(4, w => ok(countsOnlyWeek(w))), STATUS, null)
    expect(card<LineCard>(m, 'spend', 'costLine').points.every(p => p.tip === 'too few merged changes')).toBe(true)
    // A strict week with no merge: rows 3 and 6 are null with count 0; row 5 with no pull request opened.
    const noMerge = HEARTBEAT_WEEK.map(r => (r.n === 3 || r.n === 6 || r.n === 5 ? { ...r, value: null, count: 0 } : r))
    const z = toDashboard(periodOf(4, w => ok(digestWeek(w, { heartbeat: noMerge }))), STATUS, null)
    expect(card<KpiCard>(z, 'overview', 'costPerMerged')).toMatchObject({ value: null, text: '—', reason: 'no change was merged this week' })
    expect(card<KpiCard>(z, 'quality', 'failRate')).toMatchObject({ value: null, reason: 'no change was merged this week' })
    expect(card<KpiCard>(z, 'speed', 'mergeRate')).toMatchObject({ value: null, reason: 'no pull request was opened this week' })
    // Merges, but the mirror could not be read: row 3 null with its label note.
    const unread = HEARTBEAT_WEEK.map(r => (r.n === 3 ? { ...r, value: null } : r))
    const u = toDashboard(periodOf(4, w => ok(digestWeek(w, { heartbeat: unread }))), STATUS, null)
    expect(card<KpiCard>(u, 'quality', 'failRate')).toMatchObject({ value: null, reason: 'not measured this week' })
  })

  it('a value of 0 is a number, not a gap', () => {
    const m = toDashboard(periodOf(4, w => ok(withRow(w, 3, 0))), STATUS, null)
    expect(card<KpiCard>(m, 'quality', 'failRate')).toMatchObject({ value: 0, text: '0%', reason: null })
  })

  it('valueText draws null as a dash for every unit', () => {
    for (const u of ['count', 'hours', 'ratio', 'usd', 'times'] as const) expect(valueText(u, null)).toBe('—')
    expect(valueText('hours', 0.5)).toBe('30 min')
  })
})

describe('deltas (PRD 4.3)', () => {
  // Weeks 0..5 are the newer half of 12, 6..11 the older.
  const split = (n: number, newer: number | null, older: number | null) =>
    periodOf(12, (w, i) => ok(withRow(w, n, i < 6 ? newer : older)))

  it('"vs previous 6 weeks"; down is good for cost, up for the merge rate', () => {
    const cheaper = toDashboard(split(6, 2, 4), STATUS, null)
    expect(card<KpiCard>(cheaper, 'overview', 'costPerMerged').delta).toEqual({ label: 'vs previous 6 weeks', from: 4, to: 2, direction: 'down', good: true })
    const lower = toDashboard(split(5, 0.4, 0.6), STATUS, null)
    expect(card<KpiCard>(lower, 'speed', 'mergeRate').delta).toMatchObject({ direction: 'down', good: false })
    const flat = toDashboard(all(), STATUS, null)
    expect(card<KpiCard>(flat, 'overview', 'hoursToLive').delta).toMatchObject({ direction: 'flat', good: null })
  })

  it('counts compare sums of the halves; medians and rates the mean of weekly values', () => {
    const trips = toDashboard(split(8, 2, 1), STATUS, null)
    expect(card<KpiCard>(trips, 'quality', 'gateTrips').delta).toMatchObject({ from: 6, to: 12, direction: 'up', good: false })
    const rate = toDashboard(split(3, 0.2, 0.1), STATUS, null)
    expect(card<KpiCard>(rate, 'quality', 'failRate').delta).toMatchObject({ from: expect.closeTo(0.1), to: expect.closeTo(0.2), good: false })
  })

  it('only strict-week values count: the badge hides when a half has fewer than 3', () => {
    // Four of the newer six weeks are quiet: two strict values left.
    const quiet = periodOf(12, (w, i) => ok(i < 4 ? quietWeek(w) : digestWeek(w)))
    expect(card<KpiCard>(toDashboard(quiet, STATUS, null), 'overview', 'hoursToLive').delta).toBeNull()
    // Three quiet: three strict values, enough.
    const three = periodOf(12, (w, i) => ok(i < 3 ? quietWeek(w) : digestWeek(w)))
    expect(card<KpiCard>(toDashboard(three, STATUS, null), 'overview', 'hoursToLive').delta).not.toBeNull()
    const nulls = periodOf(12, (w, i) => ok(i >= 8 ? countsOnlyWeek(w) : digestWeek(w)))
    expect(card<KpiCard>(toDashboard(nulls, STATUS, null), 'overview', 'hoursToLive').delta).toBeNull()
  })

  it('a 4-week period never shows one (halves of 2); 26 weeks compare 13 and 13', () => {
    expect(card<KpiCard>(toDashboard(all(4), STATUS, null), 'overview', 'hoursToLive').delta).toBeNull()
    expect(card<KpiCard>(toDashboard(all(26), STATUS, null), 'overview', 'hoursToLive').delta?.label).toBe('vs previous 13 weeks')
  })

  it('the rule on its own', () => {
    const c = (value: number | null, quiet = false) => (value === null ? { value, quiet, reason: 'x' } : { value, quiet, reason: null })
    expect(delta([c(3), c(3), c(3), c(1), c(1), c(1)].concat([c(1), c(1)]), 12, 'sum', 'up')).toBeNull()
    expect(delta([c(3), c(3), c(3), c(3), c(3), c(3), c(1), c(1), c(1), c(null), c(5, true), c(1)], 12, 'sum', 'up'))
      .toEqual({ label: 'vs previous 6 weeks', from: 4, to: 18, direction: 'up', good: true })
    // Equal weekly values over halves of different sizes are flat, not a float-noise change.
    for (const x of [0.1, 0.7]) {
      const cells = Array.from({ length: 12 }, (_, i) => c(x, i < 3))
      expect(delta(cells, 12, 'mean', 'down')).toMatchObject({ direction: 'flat', good: null })
    }
  })
})

describe('the app picker', () => {
  it('factory-wide cards show "all apps" when an app is picked; N cards follow the app', () => {
    const picked = toDashboard(all(), STATUS, 'shop')
    for (const t of TABS) for (const c of picked.tabs[t]) expect(c.allApps).toBe(c.source.scope === 'factory')
    expect(card(picked, 'spend', 'runsToday').allApps).toBe(true)
    expect(card(picked, 'overview', 'merged').allApps).toBe(false)
    const every = toDashboard(all(), STATUS, null)
    for (const t of TABS) for (const c of every.tabs[t]) expect(c.allApps).toBe(false)
  })
})

describe('health-gate trips are measured on k of m apps (heartbeats[] row 8)', () => {
  it('an app without a health job (not-measured) is not counted; one with no row 8 is not either', () => {
    const dg = digestWeek('2026-W49')
    expect(gateMeasuredOn(ok(dg))).toBe('measured on 1 of 2 apps')
    const one = { ...dg, heartbeats: dg.heartbeats!.slice(0, 1) }
    expect(gateMeasuredOn(ok(one))).toBe('measured on 1 of 1 app')
    const noRow8 = { ...dg, heartbeats: dg.heartbeats!.map(h => ({ ...h, rows: h.rows.filter(r => r.n !== 8) })) }
    expect(gateMeasuredOn(ok(noRow8))).toBe('measured on 0 of 2 apps')
    // The week did not answer: say so, not that the factory lacks the field.
    expect(gateMeasuredOn({ state: 'failed' })).toBe('apps measured: the factory did not answer for this week')
    expect(gateMeasuredOn({ state: 'loading' })).toBe('apps measured: loading')
    expect(gateMeasuredOn(undefined)).toBe('apps measured: loading')
    expect(gateMeasuredOn({ state: 'unreachable' })).toBe("apps measured: the factory can't be reached")
    expect(gateMeasuredOn(ok(olderFactoryWeek('2026-W49')))).toBe(`apps measured: ${NOT_REPORTED}`)
  })
})
