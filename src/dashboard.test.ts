// The Dashboard's card models (specs/dashboard/prd.md §4.2, §4.3, §4.4, §5): the period and its reads, D and S cards,
// quiet weeks, nulls with reasons, the delta rule, the "all apps" flag, the N cards (PRD 8.1) and their slots.
import { describe, expect, it } from 'vitest'
import type { DigestResponse, StatusResponse } from './api.ts'
import {
  type Card, DEFAULT_PERIOD, delta, gateMeasuredOn, type KpiCard, LIST_PRICE, type LineCard, loadPeriod, MERGE_RATE_NOTE, NOT_REPORTED, type Period,
  PERIODS, periodView, type PeriodView, periodWeeks, QUIET_TIP, TABS, toDashboard, valueText, type BarListCard, type SplitCard,
  ENDINGS_NOTE, MIN_MERGES_FOR_RATIO, MODEL_BANDS, NO_MODEL, OTHER_MODELS, type StackCard, type StepTableCard, TAKEN_BACK_NOTE, type WeekBarsCard,
} from './dashboard.ts'
import {
  countsOnlyWeek, digestWeek, fieldsWeek, HEARTBEAT_WEEK, olderFactoryWeek, peopleHiddenWeek, quietWeek, withFields,
} from './fixtures/v1-digest.ts'
import { LIVE_STATUS } from './fixtures/v1-live.ts'
import { stackProps } from './components/dashboard/cards.ts'
import { createDigestCache, DIGEST_PARALLEL, DIGEST_REFRESH_MS } from './live.ts'
import { offlineRange, weekLabel, weekMonday, weeksEnding, type WeekResult } from './metrics.ts'
import { BEFORE_INSTALL, preInstallWeeks } from './dashboard.ts'
import { digestWindow } from './fixtures/v1-digest.ts'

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

  it('without the new digest fields the N cards are slots that say "not reported by this factory"', () => {
    for (const make of [digestWeek, olderFactoryWeek]) {
      const none = toDashboard(periodOf(12, w => ok(make(w))), STATUS, null)
      const slots = TABS.flatMap(t => none.tabs[t].filter(c => c.kind === 'slot').map(c => c.id))
      expect(slots).toEqual(['merged', 'mergedWeeks', 'endings', 'spendPeriod', 'spendWeek', 'spendByModel', 'spendByApp', 'spendByStep',
        'buildMedian', 'stepsRun', 'stepTable', 'takenBack', 'failedRuns', 'failReasons'])
      for (const t of TABS) for (const c of none.tabs[t]) if (c.kind === 'slot') {
        expect(c.reason).toBe(NOT_REPORTED)
        expect(c.source.scope).toBe('app')
      }
    }
  })

  it('a factory that sends only some of the fields switches on only their cards', () => {
    const some = toDashboard(periodOf(12, w => ok(digestWeek(w, { ended: [{ app: 'shop', state: 'merged', count: 3 }] }))), STATUS, null)
    expect(TABS.flatMap(t => some.tabs[t].filter(c => c.kind !== 'slot').map(c => c.id))).toContain('endings')
    // All apps count merges from window.mergedInWeek, which this factory does not send; one app counts its `ended` rows.
    expect(card(some, 'overview', 'merged').kind).toBe('slot')
    expect(card<KpiCard>(toDashboard(periodOf(12, w => ok(digestWeek(w, { ended: [{ app: 'shop', state: 'merged', count: 3 }] }))), STATUS, 'shop'), 'overview', 'merged'))
      .toMatchObject({ kind: 'kpi', value: 36 })
    // The reverse: mergedInWeek without `ended` counts all apps, and one app's merges are not reported.
    const windowOnly = (w: string) => { const { ended: _e, ...rest } = fieldsWeek(w); return rest }
    expect(card<KpiCard>(toDashboard(periodOf(12, w => ok(windowOnly(w))), STATUS, null), 'overview', 'merged')).toMatchObject({ value: 144 })
    expect(card(toDashboard(periodOf(12, w => ok(windowOnly(w))), STATUS, 'shop'), 'overview', 'merged')).toMatchObject({ kind: 'slot', reason: NOT_REPORTED })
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
    // Each week is labelled by its Monday, as the mock's axis: 2026-W49 starts on Monday 30 November.
    expect(m.labels).toEqual(weeksEnding(NOW, 12).map(weekLabel))
    expect(m.labels.slice(-2)).toEqual(['Nov 23', 'Nov 30'])
    expect(line.points.map(p => p.label)).toEqual(m.labels)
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

describe('the N cards (PRD 4.2, 8.1)', () => {
  const fields = (period: Period = 12) => periodOf(period, w => ok(fieldsWeek(w)))
  const m = toDashboard(fields(), STATUS, null)
  const shop = toDashboard(fields(), STATUS, 'shop')
  const blog = toDashboard(fields(), STATUS, 'blog')

  it('no card is a slot, and every N card follows the app picker', () => {
    for (const t of TABS) expect(m.tabs[t].filter(c => c.kind === 'slot').map(c => c.id), t).toEqual([])
    for (const t of TABS) for (const c of shop.tabs[t]) if (c.source.scope === 'app') expect(c.allApps, c.id).toBe(false)
  })

  it('spend by app compares the apps, so with one picked it lists them all and says "every app", not "all apps" (PRD 4.2 n/a, AC 5)', () => {
    const picked = card<BarListCard>(shop, 'spend', 'spendByApp')
    // It is the per-app split, so the chip whose tooltip says "no per-app split" would be untrue on it.
    expect(picked).toMatchObject({ allApps: false, everyApp: true, source: { chip: 'digest · spend' } })
    expect(picked.rows).toEqual(card<BarListCard>(m, 'spend', 'spendByApp').rows)
    expect(card<BarListCard>(m, 'spend', 'spendByApp')).toMatchObject({ allApps: false, everyApp: false })
  })

  describe('deltas colour by the metric\'s good direction (PRD 4.3, AC 8)', () => {
    // Weeks 0..5 are the newer half of 12; each half answers `over` with the fields.
    const halves = (newer: Parameters<typeof withFields>[1], older: Parameters<typeof withFields>[1]) =>
      toDashboard(periodOf(12, (w, i) => ok(withFields(digestWeek(w), i < 6 ? newer : older))), STATUS, null)
    const more = halves(
      { mergedInWeek: 15, spend: [{ app: 'shop', model: 'model-large', stepKind: 'build', usd: 20 }], takenBack: [{ app: 'shop', count: 2 }],
        failedRuns: { total: 5, byReason: [] }, steps: [{ app: null, kind: 'build', count: 4, medianMinutes: 30 }] },
      { mergedInWeek: 10, spend: [{ app: 'shop', model: 'model-large', stepKind: 'build', usd: 10 }], takenBack: [{ app: 'shop', count: 1 }],
        failedRuns: { total: 2, byReason: [] }, steps: [{ app: null, kind: 'build', count: 4, medianMinutes: 10 }] },
    )
    const ids: [string, string][] = [['overview', 'merged'], ['spend', 'spendPeriod'], ['spend', 'spendWeek'], ['speed', 'buildMedian'], ['quality', 'takenBack'], ['quality', 'failedRuns']]
    const goodWhenUp = new Set(['merged'])

    it('every N value going up: green for merges, red for spend, build time, taken back and failed runs', () => {
      for (const [t, id] of ids) {
        expect(card<KpiCard>(more, t as (typeof TABS)[number], id).delta, id).toMatchObject({ direction: 'up', good: goodWhenUp.has(id) })
      }
      expect(card<KpiCard>(more, 'overview', 'merged').delta).toMatchObject({ from: 60, to: 90 })
      expect(card<KpiCard>(more, 'speed', 'buildMedian').delta).toMatchObject({ from: 10, to: 30 })
    })

    it('every N value going down: the reverse', () => {
      const fewer = halves(
        { mergedInWeek: 10, spend: [{ app: 'shop', model: 'model-large', stepKind: 'build', usd: 10 }], takenBack: [{ app: 'shop', count: 1 }],
          failedRuns: { total: 2, byReason: [] }, steps: [{ app: null, kind: 'build', count: 4, medianMinutes: 10 }] },
        { mergedInWeek: 15, spend: [{ app: 'shop', model: 'model-large', stepKind: 'build', usd: 20 }], takenBack: [{ app: 'shop', count: 2 }],
          failedRuns: { total: 5, byReason: [] }, steps: [{ app: null, kind: 'build', count: 4, medianMinutes: 30 }] },
      )
      for (const [t, id] of ids) {
        expect(card<KpiCard>(fewer, t as (typeof TABS)[number], id).delta, id).toMatchObject({ direction: 'down', good: !goodWhenUp.has(id) })
      }
    })

    it('a sum over halves that reported different numbers of weeks hides its badge: a missing week is not a change', () => {
      // The same 12 merges and $10.50 every week, the newest week failed: the newer half has 5 weeks, the older 6.
      const oneFailed = toDashboard(periodOf(12, (w, i) => (i === 0 ? { state: 'failed' } : ok(fieldsWeek(w)))), STATUS, null)
      for (const [t, id] of [['overview', 'merged'], ['spend', 'spendPeriod'], ['spend', 'spendWeek'], ['quality', 'takenBack'], ['quality', 'failedRuns']] as const) {
        expect(card<KpiCard>(oneFailed, t, id).delta, id).toBeNull()
      }
      // Weeks 3 to 5 without the fields: 3 against 6 reported weeks, no badge either.
      const older = toDashboard(periodOf(12, (w, i) => ok(i >= 3 && i <= 5 ? digestWeek(w) : fieldsWeek(w))), STATUS, null)
      expect(card<KpiCard>(older, 'overview', 'merged')).toMatchObject({ when: '9 of 12 weeks reported', delta: null })
      // A median compares means of the weekly values, so it keeps its badge.
      expect(card<KpiCard>(oneFailed, 'speed', 'buildMedian').delta).toMatchObject({ direction: 'flat' })
    })
  })

  it('changes merged: the period\'s weeks of window.mergedInWeek; one app\'s from its `ended` merged rows', () => {
    expect(card<KpiCard>(m, 'overview', 'merged')).toMatchObject({
      kind: 'kpi', value: 144, text: '144', when: 'last 12 weeks', reason: null, source: { chip: 'digest · window.mergedInWeek', scope: 'app' },
      delta: { from: 72, to: 72, direction: 'flat' },
    })
    expect(card<KpiCard>(shop, 'overview', 'merged')).toMatchObject({ value: 108, source: { chip: 'digest · ended' } })
    expect(card<KpiCard>(blog, 'overview', 'merged')).toMatchObject({ value: 36 })
  })

  it('merged per week: one bar a week, oldest first, never quiet, also from a 4-week answer', () => {
    const quiet = toDashboard(periodOf(12, (w, i) => ok(i % 2 ? withFields(quietWeek(w), { mergedInWeek: 4 }) : fieldsWeek(w))), STATUS, null)
    const bars = card<WeekBarsCard>(quiet, 'overview', 'mergedWeeks')
    expect(bars.kind).toBe('weekBars')
    expect(bars.points.map(p => p.label)).toEqual(quiet.labels)
    expect(bars.points.map(p => p.value)).toEqual(Array.from({ length: 12 }, (_, i) => (i % 2 ? 12 : 4)))
    expect(bars.points.every(p => !p.quiet)).toBe(true)
    // The N values are the strict week, so the quiet answers' weeks count in the delta: 6 weeks of 12 and 4 each half.
    expect(card<KpiCard>(quiet, 'overview', 'merged').delta).toMatchObject({ from: 48, to: 48 })
  })

  it('how requests ended: the four endings in a fixed order, summed over the weeks, with the note that they are endings, then taken back', () => {
    const endings = card<BarListCard>(m, 'overview', 'endings')
    expect(endings).toMatchObject({ kind: 'bars', reason: null, notes: [ENDINGS_NOTE] })
    expect(endings.rows).toEqual([
      { label: 'merged', value: 144 }, { label: 'cancelled', value: 12 }, { label: 'expired', value: 12 }, { label: 'failed', value: 24 },
      { label: 'taken back', value: 12 },
    ])
    expect(card<BarListCard>(blog, 'overview', 'endings').rows).toEqual([
      { label: 'merged', value: 36 }, { label: 'cancelled', value: 0 }, { label: 'expired', value: 0 }, { label: 'failed', value: 24 },
      { label: 'taken back', value: 0 },
    ])
    // A factory that does not send takenBack has no such row, never a 0.
    const noBack = toDashboard(periodOf(12, w => ok({ ...withFields(digestWeek(w)), takenBack: undefined })), STATUS, null)
    expect(card<BarListCard>(noBack, 'overview', 'endings').rows.map(r => r.label)).toEqual(['merged', 'cancelled', 'expired', 'failed'])
    const quietPeriod = toDashboard(periodOf(12, w => ok(withFields(digestWeek(w), { ended: [] }))), STATUS, null)
    expect(card<BarListCard>(quietPeriod, 'overview', 'endings')).toMatchObject({ rows: [], reason: 'nothing ended in the period' })
  })

  it('spend: the period and this week, list price, by app or for all apps', () => {
    expect(card<KpiCard>(m, 'spend', 'spendPeriod')).toMatchObject({ value: 126, text: '$126.00', when: 'last 12 weeks', notes: [LIST_PRICE] })
    expect(card<KpiCard>(m, 'spend', 'spendWeek')).toMatchObject({ value: 10.5, text: '$10.50', when: 'this week', notes: [LIST_PRICE] })
    expect(card<KpiCard>(shop, 'spend', 'spendPeriod')).toMatchObject({ value: 87 })
    expect(card<KpiCard>(blog, 'spend', 'spendWeek')).toMatchObject({ value: 3.25 })
  })

  it('spend per week by model: the biggest model first, the run-less steps last as "triage and session reviews"', () => {
    const stack = card<StackCard>(m, 'spend', 'spendByModel')
    expect(stack).toMatchObject({ kind: 'stack', unit: 'usd', series: ['model-large', 'model-small', NO_MODEL], notes: [LIST_PRICE] })
    expect(stack.weeks.map(w => w.label)).toEqual(m.labels)
    expect(stack.weeks[11]).toMatchObject({ values: [5.75, 4, 0.75], reason: null })
    expect(card<StackCard>(blog, 'spend', 'spendByModel')).toMatchObject({ series: ['model-small', NO_MODEL] })
    // A week without `spend` is a gap with its reason, not a week of zeros.
    const gap = toDashboard(periodOf(12, (w, i) => ok(i === 0 ? digestWeek(w) : fieldsWeek(w))), STATUS, null)
    expect(card<StackCard>(gap, 'spend', 'spendByModel').weeks[11]).toMatchObject({ values: null, reason: NOT_REPORTED })
    // No spend at all, or none for the app picked: no bands, and it says so.
    const empty = toDashboard(periodOf(12, w => ok(withFields(digestWeek(w), { spend: [] }))), STATUS, null)
    expect(card<StackCard>(empty, 'spend', 'spendByModel')).toMatchObject({ series: [], reason: 'no model spend in the period' })
    expect(card<StackCard>(toDashboard(fields(), STATUS, 'docs'), 'spend', 'spendByModel')).toMatchObject({ series: [], reason: 'no model spend in the period' })
    expect(card<StackCard>(m, 'spend', 'spendByModel').reason).toBeNull()
  })

  it('spend by app: every app, with $/merged change only from 10 merges in the period', () => {
    expect(card<BarListCard>(m, 'spend', 'spendByApp').rows).toEqual([
      { label: 'shop', value: 87, sub: '$0.81/change' }, { label: 'blog', value: 39, sub: '$1.08/change' },
    ])
    // Over 4 weeks blog merges 2 a week: 8, too few for a ratio; shop's 36 still has one.
    const few = periodOf(4, w => ok(withFields(digestWeek(w), {
      ended: [{ app: 'shop', state: 'merged', count: 9 }, { app: 'blog', state: 'merged', count: 2 }],
    })))
    expect(card<BarListCard>(toDashboard(few, STATUS, null), 'spend', 'spendByApp').rows).toEqual([
      { label: 'shop', value: 29, sub: '$0.81/change' }, { label: 'blog', value: 13 },
    ])
    // Merges of weeks with no spend do not count toward the 10, nor does spend of weeks with no endings.
    const split = periodOf(4, (w, i) => ok(i < 2 ? withFields(digestWeek(w), { spend: undefined }) : withFields(digestWeek(w), { ended: undefined })))
    const rows = card<BarListCard>(toDashboard(split, STATUS, null), 'spend', 'spendByApp').rows
    expect(rows.every(r => r.sub === undefined)).toBe(true)
  })

  it('the $/merged change of spend by app starts at exactly 10 merges in the period', () => {
    expect(MIN_MERGES_FOR_RATIO).toBe(10)
    // One week carries shop's 10 and blog's 9 merges; the other weeks end nothing.
    const edge = periodOf(4, (w, i) => ok(withFields(digestWeek(w), {
      ended: i === 0 ? [{ app: 'shop', state: 'merged', count: 10 }, { app: 'blog', state: 'merged', count: 9 }] : [],
    })))
    expect(card<BarListCard>(toDashboard(edge, STATUS, null), 'spend', 'spendByApp').rows).toEqual([
      { label: 'shop', value: 29, sub: '$2.90/change' }, { label: 'blog', value: 13 },
    ])
  })

  it('spend per week by model: past five models the smallest share one band, so no two bands share a tone', () => {
    expect(MODEL_BANDS).toBe(5)
    // Seven made-up models, m0 the biggest, plus the run-less band.
    const spend = [...Array.from({ length: 7 }, (_, k) => ({ app: 'shop', model: `m${k}`, stepKind: 'build' as const, usd: 7 - k })),
      { app: 'shop', model: null, stepKind: 'triage' as const, usd: 0.5 }]
    const many = toDashboard(periodOf(12, w => ok(withFields(digestWeek(w), { spend }))), STATUS, null)
    const stack = card<StackCard>(many, 'spend', 'spendByModel')
    expect(stack.series).toEqual(['m0', 'm1', 'm2', 'm3', OTHER_MODELS, NO_MODEL])
    expect(stack.weeks[11].values).toEqual([7, 6, 5, 4, 3 + 2 + 1, 0.5])
    const tones = stackProps(stack).series.filter(s => s.name !== NO_MODEL).map(s => s.tone)
    expect(new Set(tones).size).toBe(tones.length)
    // Five models fit: no "other models" band.
    const five = toDashboard(periodOf(12, w => ok(withFields(digestWeek(w), { spend: spend.slice(2) }))), STATUS, null)
    expect(card<StackCard>(five, 'spend', 'spendByModel').series).toEqual(['m2', 'm3', 'm4', 'm5', 'm6', NO_MODEL])
  })

  it('spend by step kind, most first', () => {
    expect(card<BarListCard>(m, 'spend', 'spendByStep').rows).toEqual([
      { label: 'build', value: 90 }, { label: 'fix', value: 15 }, { label: 'verify', value: 12 }, { label: 'triage', value: 9 },
    ])
  })

  it('build median this week: the app-wide row for all apps, the app\'s own row for one app, in minutes', () => {
    expect(card<KpiCard>(m, 'speed', 'buildMedian')).toMatchObject({ unit: 'minutes', value: 15, text: '15 min', when: 'this week', delta: { direction: 'flat' } })
    expect(card<KpiCard>(shop, 'speed', 'buildMedian')).toMatchObject({ value: 12.5 })
    expect(card<KpiCard>(blog, 'speed', 'buildMedian')).toMatchObject({ value: 20 })
    const noOk = toDashboard(periodOf(12, w => ok(withFields(digestWeek(w), { steps: [{ app: null, kind: 'build', count: 2, medianMinutes: null }] }))), STATUS, null)
    expect(card<KpiCard>(noOk, 'speed', 'buildMedian')).toMatchObject({ value: null, text: '—', reason: 'no build step ended ok this week' })
    const noBuild = toDashboard(periodOf(12, w => ok(withFields(digestWeek(w), { steps: [] }))), STATUS, null)
    expect(card<KpiCard>(noBuild, 'speed', 'buildMedian')).toMatchObject({ value: null, reason: 'no build step ended this week' })
  })

  it('steps run: the app-wide rows only for all apps (no double count), the app\'s rows for one app; no coloured delta', () => {
    expect(card<KpiCard>(m, 'speed', 'stepsRun')).toMatchObject({ value: 288, delta: null })
    expect(card<KpiCard>(shop, 'speed', 'stepsRun')).toMatchObject({ value: 180 })
  })

  it('the steps table: a row per kind that ran, in step order, with this week\'s median and the weekly medians', () => {
    const t = card<StepTableCard>(m, 'speed', 'stepTable')
    expect(t).toMatchObject({ kind: 'steps', reason: null, when: 'this week' })
    expect(t.rows.map(r => [r.kind, r.count, r.median])).toEqual([['triage', 120, 0.9], ['build', 96, 15], ['verify', 72, 3]])
    expect(t.rows[1].medians).toEqual(Array(12).fill(15))
    const b = card<StepTableCard>(blog, 'speed', 'stepTable').rows.find(r => r.kind === 'verify')!
    expect(b).toMatchObject({ count: 24, median: null, reason: 'no verify step ended ok this week' })
    expect(b.medians.every(x => x === null)).toBe(true)
  })

  it('taken back, past weeks as of page load; zero for an app with none, never "not reported"', () => {
    expect(card<KpiCard>(m, 'quality', 'takenBack')).toMatchObject({ value: 12, notes: [TAKEN_BACK_NOTE], reason: null })
    expect(card<KpiCard>(blog, 'quality', 'takenBack')).toMatchObject({ value: 0, text: '0', reason: null })
  })

  it('failed runs: the total for all apps, an app\'s reasons for one app; why runs failed, most first', () => {
    expect(card<KpiCard>(m, 'quality', 'failedRuns')).toMatchObject({ value: 36, delta: { direction: 'flat' } })
    expect(card<KpiCard>(shop, 'quality', 'failedRuns')).toMatchObject({ value: 24 })
    expect(card<BarListCard>(m, 'quality', 'failReasons').rows).toEqual([{ label: 'checks', value: 24 }, { label: 'harness', value: 12 }])
    expect(card<BarListCard>(blog, 'quality', 'failReasons').rows).toEqual([{ label: 'harness', value: 12 }])
  })

  it('a week without the fields (an older answer, or a part that failed) is null and not counted; the KPI says how many weeks', () => {
    const mixed = toDashboard(periodOf(12, (w, i) => ok(i < 8 ? fieldsWeek(w) : digestWeek(w))), STATUS, null)
    expect(card<KpiCard>(mixed, 'overview', 'merged')).toMatchObject({ value: 96, when: '8 of 12 weeks reported' })
    const bars = card<WeekBarsCard>(mixed, 'overview', 'mergedWeeks')
    expect(bars.points.slice(0, 4).every(p => p.value === null && p.reason === NOT_REPORTED)).toBe(true)
    // A newest week without them: this week's KPIs say so instead of 0.
    const newestMissing = toDashboard(periodOf(12, (w, i) => ok(i === 0 ? digestWeek(w) : fieldsWeek(w))), STATUS, null)
    expect(card<KpiCard>(newestMissing, 'spend', 'spendWeek')).toMatchObject({ value: null, text: '—', reason: NOT_REPORTED })
  })

  it('a failed week: this week\'s KPIs say why, the period KPIs count the weeks reported, the charts leave a gap', () => {
    const failedNewest = toDashboard(periodOf(12, (w, i) => (i === 0 ? { state: 'failed' } : ok(fieldsWeek(w)))), STATUS, null)
    expect(card<KpiCard>(failedNewest, 'spend', 'spendWeek')).toMatchObject({ value: null, text: '—', reason: 'the factory did not answer for this week' })
    expect(card<KpiCard>(failedNewest, 'spend', 'spendPeriod')).toMatchObject({ value: 115.5, when: '11 of 12 weeks reported' })
    expect(card<KpiCard>(failedNewest, 'overview', 'merged')).toMatchObject({ value: 132, when: '11 of 12 weeks reported' })
    expect(card<WeekBarsCard>(failedNewest, 'overview', 'mergedWeeks').points[11]).toMatchObject({ value: null, reason: 'the factory did not answer for this week' })
    expect(card<StackCard>(failedNewest, 'spend', 'spendByModel').weeks[11]).toMatchObject({ values: null, reason: 'the factory did not answer for this week' })
    expect(card<KpiCard>(failedNewest, 'speed', 'buildMedian')).toMatchObject({ value: null, reason: 'the factory did not answer for this week' })
    const unreachable = toDashboard(periodOf(12, (w, i) => (i === 0 ? { state: 'unreachable' } : ok(fieldsWeek(w)))), STATUS, null)
    expect(card<KpiCard>(unreachable, 'quality', 'takenBack')).toMatchObject({ value: 11, when: '11 of 12 weeks reported' })
  })

  it('nothing answered yet: the N cards are not slots, they wait like the rest', () => {
    const loading = toDashboard(periodOf(12, () => ({ state: 'loading' })), STATUS, null)
    expect(card<KpiCard>(loading, 'overview', 'merged')).toMatchObject({ kind: 'kpi', value: null, reason: 'loading' })
    expect(card<BarListCard>(loading, 'quality', 'failReasons')).toMatchObject({ kind: 'bars', reason: 'loading' })
  })
})

describe('weeks before the factory was installed (window.early)', () => {
  // The newest 4 weeks (W46..W49) have work; the 8 before them are empty answers. Every answer is early, as on a
  // factory installed in W46: no run-log row before Monday of W49 minus 3 weeks (Nov 9), so W38..W45 predate it.
  const early = (w: string) => ({ window: { ...digestWindow(w, { early: true }) } })
  const installed = (i: number, w: string) => (i < 4 ? withFields(digestWeek(w, early(w))) : digestWeek(w, early(w)))
  const v = periodOf(12, (w, i) => ok(installed(i, w)))
  const m = toDashboard(v, STATUS, null)

  it('marks the empty weeks that ended by the newest early week\'s Monday minus 3 weeks', () => {
    expect([...preInstallWeeks(v)].sort()).toEqual(v.weeks.slice(4).sort())
    expect(weekMonday('2026-W49')! - 3 * 7 * 86_400_000).toBe(Date.parse('2026-11-09T00:00:00Z'))
  })

  it('draws them as "—" with that reason, not as 0, and the period KPIs still cover the whole period', () => {
    const bars = card<WeekBarsCard>(m, 'overview', 'mergedWeeks').points
    expect(bars.slice(0, 8).every(p => p.value === null && p.reason === BEFORE_INSTALL)).toBe(true)
    expect(bars.slice(8).map(p => p.value)).toEqual([12, 12, 12, 12])
    expect(card<KpiCard>(m, 'overview', 'merged')).toMatchObject({ value: 48, when: 'last 12 weeks' })
    expect(card<StackCard>(m, 'spend', 'spendByModel').weeks[0]).toMatchObject({ values: null, reason: BEFORE_INSTALL })
    expect(card<LineCard>(m, 'speed', 'hoursLine').points[0]).toMatchObject({ value: null, reason: BEFORE_INSTALL })
  })

  it('never marks a week with work in it, a week that did not answer, or anything when no answer is early', () => {
    const busy = periodOf(12, (w, i) => (i === 10 ? ok(withFields(digestWeek(w, early(w)))) : i === 11 ? { state: 'failed' } : ok(installed(i, w))))
    const pre = preInstallWeeks(busy)
    expect(pre.has(busy.weeks[10])).toBe(false)
    expect(pre.has(busy.weeks[11])).toBe(false)
    expect(pre.size).toBe(6)
    expect(preInstallWeeks(periodOf(12, (w, i) => ok(i < 4 ? fieldsWeek(w) : digestWeek(w)))).size).toBe(0)
  })

  it('a 4-week answer bounds from its own week, not from the window\'s first Monday', () => {
    const quiet = periodOf(12, (w, i) => ok(i === 0
      ? withFields(digestWeek(w, { window: digestWindow(w, { weeks: 4, early: true }) }))
      : i < 4 ? withFields(digestWeek(w)) : digestWeek(w)))
    expect(preInstallWeeks(quiet).size).toBe(8)
  })
})
