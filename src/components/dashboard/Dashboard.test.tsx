// @vitest-environment jsdom
// The Dashboard screen (specs/dashboard/prd.md §4, AC 1, 2, 5, 6, 7, 9, 11). The answers are the vendored schema's
// shapes from src/fixtures/v1-digest.ts, with made-up values (an `example` org with the apps `shop` and `blog`).
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../../App.tsx'
import type { DigestResponse } from '../../api.ts'
import { type Card, LIST_PRICE, MERGE_RATE_NOTE, NOT_REPORTED, type Period, type PeriodView, periodWeeks, TABS, toDashboard, type Tab } from '../../dashboard.ts'
import { countsOnlyWeek, digestWeek, fieldsWeek, olderFactoryWeek, peopleHiddenWeek, quietWeek } from '../../fixtures/v1-digest.ts'
import { LIVE_STATUS } from '../../fixtures/v1-live.ts'
import { DIGEST_REFRESH_MS, type Link, OFFLINE_FAILS, REFRESH_MS } from '../../live.ts'
import { offlineRange, rangeReadsOn, type WeekResult } from '../../metrics.ts'
import { isKpi, KPI_SLOTS, kpiDelta, kpiProps, PLANNED, TAB_LABELS } from './cards.ts'
import { Dashboard } from './Dashboard.tsx'

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); location.hash = '' })

const NOW = Date.parse('2026-12-04T14:00:00Z') // Friday of 2026-W49
const DAILY = { dailyRuns: { used: 4, cap: 20 } }
const OBS = { on: false, backlog: 0, oldestAgeSeconds: null, host: null, runs: [] }

const ok = (data: DigestResponse): WeekResult => ({ state: 'ok', data })
function periodOf(period: Period, make: (w: string, i: number) => WeekResult | undefined): PeriodView {
  const weeks = periodWeeks(period, NOW)
  return { period, weeks, results: Object.fromEntries(weeks.map((w, i) => [w, make(w, i)])) }
}
const all = (make: (w: string) => DigestResponse = digestWeek, period: Period = 12) => periodOf(period, w => ok(make(w)))

function screen(view: PeriodView, { app = null, tab, link = 'live', onPeriod }: { app?: string | null; tab?: Tab; link?: Link; onPeriod?: (p: Period) => void } = {}) {
  return render(<Dashboard view={view} status={DAILY} app={app} apps={['shop', 'blog']} obs={OBS} link={link} tab={tab} onPeriod={onPeriod} />).container
}
const cardEls = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>('[data-tab-body] [data-card]')]
const cardEl = (c: HTMLElement, id: string) => c.querySelector<HTMLElement>(`[data-tab-body] [data-card="${id}"]`)!

describe('tabs and filters (AC 1)', () => {
  it('has the five pill tabs and switches between them without a read', () => {
    const c = screen(all())
    const tabs = c.querySelector('[role="group"][aria-label="Dashboard tab"]')!
    expect([...tabs.querySelectorAll('button')].map(b => b.textContent)).toEqual(TABS.map(t => TAB_LABELS[t]))
    expect(c.querySelector('[data-view="dashboard"]')?.getAttribute('data-tab')).toBe('overview')
    for (const t of TABS) {
      act(() => { fireEvent.click(tabs.querySelector(`[data-filter="${t}"]`)!) })
      expect(c.querySelector('[data-view="dashboard"]')?.getAttribute('data-tab')).toBe(t)
      expect(tabs.querySelector(`[data-filter="${t}"]`)?.getAttribute('aria-pressed')).toBe('true')
    }
  })

  it('the pill buttons carry their own reset and the picked one\'s colour sits on the label, outside .inbox too', () => {
    // jsdom applies no stylesheet, so this checks the classes: preflight is off and the unlayered
    // `button { color: inherit }` in styles.css beats any colour utility on the button itself.
    const c = screen(all())
    for (const label of ['Dashboard tab', 'Period']) {
      for (const b of c.querySelectorAll<HTMLElement>(`[aria-label="${label}"] button`)) {
        expect(b.className.split(' '), label).toEqual(expect.arrayContaining(['border-0', 'bg-transparent']))
        expect(b.className, label).not.toMatch(/\btext-(foreground|muted-foreground)\b/)
        const picked = b.getAttribute('aria-pressed') === 'true'
        expect(b.querySelector('[data-segment-label]')!.className.split(' ')).toContain(picked ? 'text-foreground' : 'text-muted-foreground')
      }
    }
  })

  it('the period picker offers 4, 12 and 26 weeks and says which one is shown', () => {
    const picked: Period[] = []
    const c = screen(all(), { onPeriod: p => picked.push(p) })
    const group = c.querySelector('[role="group"][aria-label="Period"]')!
    expect([...group.querySelectorAll('button')].map(b => b.textContent)).toEqual(['4 weeks', '12 weeks', '26 weeks'])
    expect(group.querySelector('[aria-pressed="true"]')?.textContent).toBe('12 weeks')
    act(() => { fireEvent.click(group.querySelector('[data-filter="26"]')!) })
    act(() => { fireEvent.click(group.querySelector('[data-filter="4"]')!) })
    expect(picked).toEqual([26, 4])
  })

  it('the app picker only changes the hash: all apps, then each app at #app/<id>/dashboard', async () => {
    const c = screen(all(), { app: 'shop' })
    const trigger = c.querySelector<HTMLElement>('[data-app-picker]')!
    expect(trigger.textContent).toBe('shop')
    await act(async () => { fireEvent.click(trigger) })
    const entries = [...document.querySelectorAll<HTMLAnchorElement>('[data-app-menu] a')]
    expect(entries.map(a => [a.getAttribute('href'), a.textContent])).toEqual([['#dashboard', 'All apps'], ['#app/shop/dashboard', 'shop'], ['#app/blog/dashboard', 'blog']])
    expect(entries[1].getAttribute('aria-current')).toBe('page')
    expect(document.querySelectorAll('[data-app-menu] button')).toHaveLength(0)
  })

  it('#metrics and #results open the Dashboard at #dashboard', () => {
    vi.stubGlobal('fetch', async () => { throw new Error('offline') })
    for (const hash of ['#metrics', '#results']) {
      location.hash = hash
      const { container, unmount } = render(<App />)
      expect(location.hash).toBe('#dashboard')
      expect(container.querySelector('.crumbs')?.textContent).toBe('Dashboard · all apps')
      unmount()
    }
  })
})

describe('cards (AC 2, 5, 6, 7, 9)', () => {
  it('every tab shows each card of its model once, each with a source chip; the KPIs are the first four', () => {
    const view = all()
    const m = toDashboard(view, DAILY, null)
    for (const t of TABS) {
      const c = screen(view, { tab: t })
      const els = cardEls(c)
      expect(els.map(e => e.getAttribute('data-card'))).toEqual(m.tabs[t].map(x => x.id))
      for (const e of els) expect(e.querySelector('[data-source]'), `${t}/${e.getAttribute('data-card')}`).toBeTruthy()
      expect(c.querySelectorAll('[data-kpis] > [data-card]')).toHaveLength(t === 'autonomy' ? 0 : 4)
      cleanup()
    }
    // A KPI slot is one of the four KPIs of its tab (PRD 4.2); every other slot is a chart.
    for (const t of TABS) expect(m.tabs[t].filter(isKpi).map(x => m.tabs[t].indexOf(x))).toEqual(t === 'autonomy' ? [] : [0, 1, 2, 3])
    expect([...KPI_SLOTS].every(id => TABS.some(t => m.tabs[t].some(x => x.id === id && x.kind === 'slot')))).toBe(true)
  })

  it('the cards come in the fixed order of PRD 4.2, and the Observability card is at the bottom of Overview only', () => {
    const c = screen(all())
    const body = c.querySelector('[data-tab-body]')!
    const obs = [...c.querySelectorAll('h2')].find(h => h.textContent === 'Observability')!
    expect(obs).toBeTruthy()
    expect(body.compareDocumentPosition(obs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(obs.compareDocumentPosition(c.querySelector('[data-planned]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    cleanup()
    for (const t of TABS.filter(x => x !== 'overview')) {
      const o = screen(all(), { tab: t })
      expect([...o.querySelectorAll('h2')].some(h => h.textContent === 'Observability'), t).toBe(false)
      cleanup()
    }
  })

  it('with an app picked, factory-wide cards say "all apps" and N cards do not; with all apps none does', () => {
    const view = all()
    const m = toDashboard(view, DAILY, 'shop')
    for (const t of TABS) {
      const c = screen(view, { tab: t, app: 'shop' })
      for (const card of m.tabs[t]) {
        expect(!!cardEl(c, card.id).querySelector('[data-all-apps]'), `${t}/${card.id}`).toBe(card.source.scope === 'factory')
      }
      cleanup()
      const every = screen(view, { tab: t })
      expect(every.querySelectorAll('[data-all-apps]')).toHaveLength(0)
      cleanup()
    }
    expect(m.tabs.overview.filter(x => x.kind === 'slot').every(x => !x.allApps)).toBe(true)
    // The Observability card's runs and export have no app: with one picked it says "all apps" too.
    const obsOf = (c: HTMLElement) => [...c.querySelectorAll('h2')].find(h => h.textContent === 'Observability')!.closest('section')!
    expect(obsOf(screen(view, { app: 'shop' })).querySelector('[data-all-apps]')).not.toBeNull()
    cleanup()
    expect(obsOf(screen(view)).querySelector('[data-all-apps]')).toBeNull()
  })

  it('without the new digest fields the N cards say "not reported by this factory" and the rest still draws', () => {
    for (const make of [digestWeek, olderFactoryWeek]) {
      const view = all(make)
      const m = toDashboard(view, DAILY, null)
      for (const t of TABS) {
        const c = screen(view, { tab: t })
        for (const s of m.tabs[t].filter((x): x is Extract<Card, { kind: 'slot' }> => x.kind === 'slot')) {
          const el = cardEl(c, s.id)
          expect(el.textContent, s.id).toContain(NOT_REPORTED)
          expect(el.querySelector('[data-new-field]'), s.id).toBeTruthy()
          expect(el.querySelector('[data-kpi-value]:not([data-kpi-value="null"]), [data-chart]'), s.id).toBeNull()
        }
        cleanup()
      }
    }
    // An older factory still draws the heartbeat numbers.
    const c = screen(all(olderFactoryWeek))
    expect(cardEl(c, 'costPerMerged').querySelector('[data-kpi-value]')?.textContent).toBe('$3.25')
  })

  it('a null value is "—" with its reason, never 0', () => {
    const c = screen(all(peopleHiddenWeek))
    const times = cardEl(c, 'timesNeeded')
    expect(times.querySelector('[data-kpi-value="null"]')?.textContent).toBe('—')
    expect(times.querySelector('[data-kpi-reason]')?.textContent).toBe('shown only to the sole owner, or with three or more reviewers')
    expect(times.querySelector('[data-kpi-value]')?.textContent).not.toContain('0')
    const split = cardEl(c, 'waitingSplit')
    expect([...split.querySelectorAll('[data-null]')]).toHaveLength(2)
    expect(split.querySelectorAll('[data-bar]')).toHaveLength(0)
    cleanup()
    const counts = screen(all(countsOnlyWeek), { tab: 'speed' })
    expect(cardEl(counts, 'hoursToLive').querySelector('[data-kpi-reason]')?.textContent).toBe('too few merged changes')
    expect(cardEl(counts, 'hoursLine').querySelector('[data-chart-null]')?.textContent).toBe('— too few merged changes')
  })

  it('a time under an hour is written in minutes, never "0 h": the KPI and the line\'s tooltips', () => {
    const fast = (w: string) => { const d = digestWeek(w); return { ...d, results: { ...d.results!, hoursToLive: 0.3 } } }
    const c = screen(all(fast), { tab: 'speed' })
    expect(cardEl(c, 'hoursToLive').querySelector('[data-kpi-value]')?.textContent).toBe('18 min')
    const titles = [...cardEl(c, 'hoursLine').querySelectorAll('title')].map(t => t.textContent ?? '')
    expect(titles.some(t => t.endsWith(': 18 min'))).toBe(true)
    expect(titles.some(t => /: 0(\.0)? h$/.test(t))).toBe(false)
  })

  it('Autonomy says why instead of drawing two empty charts, and still names its sources', () => {
    const c = screen(all(peopleHiddenWeek), { tab: 'autonomy' })
    const why = c.querySelector('[data-autonomy-why]')!
    expect(why.textContent).toContain('— shown only to the sole owner, or with three or more reviewers')
    expect(why.querySelectorAll('[data-source]')).toHaveLength(2)
    expect(c.querySelector('[data-chart="line"]')).toBeNull()
    expect(why.querySelector('[data-all-apps]')).toBeNull()
    cleanup()
    // With an app picked, the two factory-wide numbers still say "all apps".
    const one = screen(all(peopleHiddenWeek), { tab: 'autonomy', app: 'shop' })
    expect(one.querySelector('[data-autonomy-why] [data-all-apps]')).toBeTruthy()
    cleanup()
    const drawn = screen(all(), { tab: 'autonomy' })
    expect(drawn.querySelector('[data-autonomy-why]')).toBeNull()
    expect(drawn.querySelectorAll('[data-chart="line"]')).toHaveLength(2)
  })

  it('dollars say "list price, not a bill": the cost KPI, the cost line and the spend cards', () => {
    const c = screen(all())
    const kpi = cardEl(c, 'costPerMerged')
    expect(kpi.querySelector('[data-kpi-note]')?.textContent).toContain(LIST_PRICE)
    expect(kpi.querySelector('[data-help]')?.getAttribute('title')).toContain(LIST_PRICE)
    cleanup()
    const spend = screen(all(), { tab: 'spend' })
    for (const id of ['costLine', 'spendByModel', 'spendByApp', 'spendByStep']) {
      expect(cardEl(spend, id).querySelector('[data-card-note]')?.textContent, id).toContain(LIST_PRICE)
    }
    for (const id of ['spendPeriod', 'spendWeek']) expect(cardEl(spend, id).querySelector('[data-help]')?.getAttribute('title'), id).toContain(LIST_PRICE)
    expect(cardEl(spend, 'runsToday').querySelector('[data-kpi-value]')?.textContent).toBe('4 / 20 cap')
  })

  it('a quiet week is a hollow dashed point titled "4-week window", and the KPI says "last 4 weeks"', () => {
    const view = periodOf(12, (w, i) => ok(i === 0 ? quietWeek(w) : digestWeek(w)))
    const c = screen(view, { tab: 'speed' })
    const quiet = cardEl(c, 'hoursLine').querySelectorAll('circle[data-quiet]')
    expect(quiet).toHaveLength(1)
    expect(quiet[0].querySelector('title')?.textContent).toContain('4-week window')
    expect(cardEl(c, 'hoursToLive').querySelector('[data-kpi-note]')?.textContent).toMatch(/^(· )?last 4 weeks$/)
    expect(cardEl(c, 'mergeRate').querySelector('[data-help]')?.getAttribute('title')).toContain(MERGE_RATE_NOTE)
  })

  it('the delta badge is a percent of the older half, hidden from a zero half, flat as 0', () => {
    expect(kpiDelta({ label: 'vs previous 6 weeks', from: 4, to: 3, direction: 'down', good: true })).toEqual({ percent: -25, good: true, versus: 'vs previous 6 weeks' })
    expect(kpiDelta({ label: 'vs previous 6 weeks', from: 2, to: 2, direction: 'flat', good: null })).toMatchObject({ percent: 0 })
    expect(Number.isFinite(kpiDelta({ label: 'x', from: 0, to: 2, direction: 'up', good: true })!.percent)).toBe(false)
    const m = toDashboard(periodOf(12, (w, i) => ok(digestWeek(w, { results: { merged: 12, timesNeeded: i < 6 ? 1 : 2, hoursToLive: 5, waitingShare: 0.4 } }))), DAILY, null)
    const p = kpiProps(m.tabs.overview.find(x => x.id === 'timesNeeded') as Parameters<typeof kpiProps>[0])
    expect(p.delta).toEqual({ percent: -50, good: true, versus: 'vs previous 6 weeks' })
  })
})

describe('the N cards with the new digest fields (PRD 8.1)', () => {
  it('every N card draws: no "new field" chip and no "not reported by this factory" left', () => {
    for (const t of TABS) {
      const c = screen(all(fieldsWeek), { tab: t })
      expect(c.querySelectorAll('[data-new-field]'), t).toHaveLength(0)
      expect(c.querySelector('[data-tab-body]')!.textContent, t).not.toContain(NOT_REPORTED)
      expect(c.querySelectorAll('[data-tab-body] p[data-slot]'), t).toHaveLength(0)
      cleanup()
    }
  })

  it('Overview: changes merged, merged per week as bars with the current week dark, and how requests ended', () => {
    const c = screen(all(fieldsWeek))
    expect(cardEl(c, 'merged').querySelector('[data-kpi-value]')?.textContent).toBe('144')
    expect(cardEl(c, 'merged').querySelector('[data-kpi-note]')?.textContent).toContain('last 12 weeks')
    const bars = cardEl(c, 'mergedWeeks').querySelector('[data-chart="bars"]')!
    expect(bars.querySelectorAll('[data-week]')).toHaveLength(12)
    expect(bars.querySelectorAll('[data-quiet]')).toHaveLength(0)
    expect(bars.querySelector('[data-current]')).not.toBeNull()
    const endings = cardEl(c, 'endings')
    expect([...endings.querySelectorAll('[data-row]')].map(r => r.getAttribute('data-row'))).toEqual(['merged', 'cancelled', 'expired', 'failed'])
    expect(endings.querySelector('[data-card-note]')?.textContent).toContain('endings, not distinct requests')
  })

  it('Spend: the stacked spend by model, spend by app with $/merged change, spend by step', () => {
    const c = screen(all(fieldsWeek), { tab: 'spend' })
    expect(cardEl(c, 'spendPeriod').querySelector('[data-kpi-value]')?.textContent).toBe('$126')
    expect(cardEl(c, 'spendWeek').querySelector('[data-kpi-value]')?.textContent).toBe('$10.50')
    const stack = cardEl(c, 'spendByModel')
    expect(stack.querySelector('[data-chart]')).not.toBeNull()
    expect(stack.querySelector('[data-legend]')?.textContent).toBe('model-largemodel-smalltriage and session reviews')
    expect(cardEl(c, 'spendByApp').querySelector('[data-row="shop"]')?.textContent).toContain('$0.81/change')
    expect(cardEl(c, 'spendByStep').querySelectorAll('[data-row]')).toHaveLength(4)
    cleanup()
    // An app with no spend: the stacked card says so instead of an empty chart.
    const none = screen(all(fieldsWeek), { tab: 'spend', app: 'docs' })
    expect(cardEl(none, 'spendByModel').querySelector('[data-chart-empty]')?.textContent).toBe('— no model spend in the period')

    cleanup()
    // Spend by app compares the apps: with one picked it still lists them all and says "all apps".
    const shop = cardEl(screen(all(fieldsWeek), { tab: 'spend', app: 'shop' }), 'spendByApp')
    expect(shop.querySelector('[data-all-apps]')).not.toBeNull()
    expect(shop.querySelectorAll('[data-row]')).toHaveLength(2)
  })

  it('Speed: the build median in minutes and the steps table with a sparkline per kind', () => {
    const c = screen(all(fieldsWeek), { tab: 'speed' })
    expect(cardEl(c, 'buildMedian').querySelector('[data-kpi-value]')?.textContent).toBe('15 min')
    expect(cardEl(c, 'stepsRun').querySelector('[data-kpi-value]')?.textContent).toBe('288')
    const table = cardEl(c, 'stepTable').querySelector('[data-chart="step-table"]')!
    expect([...table.querySelectorAll('tbody [data-row]')].map(r => r.getAttribute('data-row'))).toEqual(['triage', 'build', 'verify'])
    expect(table.querySelectorAll('[data-chart="spark"]')).toHaveLength(3)
    cleanup()
    const blog = screen(all(fieldsWeek), { tab: 'speed', app: 'blog' })
    const verify = cardEl(blog, 'stepTable').querySelector('[data-row="verify"] [data-median]')!
    expect(verify.textContent).toBe('—')
    expect(verify.querySelector('[title]')?.getAttribute('title')).toBe('no verify step ended ok this week')
  })

  it('Quality: taken back, failed runs and why runs failed follow the app picked', () => {
    const c = screen(all(fieldsWeek), { tab: 'quality', app: 'shop' })
    expect(cardEl(c, 'takenBack').querySelector('[data-kpi-value]')?.textContent).toBe('12')
    expect(cardEl(c, 'failedRuns').querySelector('[data-kpi-value]')?.textContent).toBe('24')
    expect([...cardEl(c, 'failReasons').querySelectorAll('[data-row]')].map(r => r.getAttribute('data-row'))).toEqual(['checks'])
    for (const id of ['takenBack', 'failedRuns', 'failReasons']) expect(cardEl(c, id).querySelector('[data-all-apps]'), id).toBeNull()
  })
})

describe('states (PRD 4.4)', () => {
  it('nothing read yet: a loading line and skeleton cards, no numbers', () => {
    const c = screen(periodOf(12, () => undefined))
    expect(c.querySelector('[data-loading-state]')?.textContent).toBe('Reading 12 weeks from the factory…')
    expect(c.querySelector('[data-skeleton]')).toBeTruthy()
    expect(c.querySelector('[data-tab-body]')).toBeNull()
  })

  it('offline: the last good answers, out of date; weeks never read say the factory can\'t be reached', () => {
    const view = offlineRange(periodOf(12, (w, i) => (i < 3 ? undefined : ok(digestWeek(w)))))
    const c = screen(view, { link: 'offline' })
    expect(c.querySelector('[data-out-of-date]')?.textContent).toBe('Out of date')
    expect(c.querySelector('[data-caption]')?.textContent).toBe('3 weeks not read: the factory can\'t be reached')
    expect(c.querySelector('[data-skeleton]')).toBeNull()
    expect(cardEl(c, 'hoursToLive').querySelector('[data-kpi-reason]')?.textContent).toBe('the factory can\'t be reached')
    cleanup()
    const none = screen(offlineRange(periodOf(12, () => undefined)), { link: 'offline' })
    expect(none.querySelector('[data-dash-unreachable]')?.textContent).toContain('The factory can\'t be reached')
    expect(none.querySelector('[data-out-of-date], [data-skeleton], [data-loading-state]')).toBeNull()
  })

  it('a failed week is missing from the charts and the caption counts it', () => {
    const view = periodOf(12, (w, i) => (i === 2 || i === 5 ? { state: 'failed' } : ok(digestWeek(w))))
    const c = screen(view, { tab: 'speed' })
    expect(c.querySelector('[data-caption]')?.textContent).toBe('2 weeks failed')
    const nulls = cardEl(c, 'hoursLine').querySelectorAll('[data-null]')
    expect(nulls).toHaveLength(2)
    expect(nulls[0].querySelector('title')?.textContent).toContain('the factory did not answer for this week')
  })

  it('the Planned strip lists what is not drawn and why', () => {
    const c = screen(all(), { tab: 'quality' })
    const items = [...c.querySelectorAll('[data-planned] [data-planned-item]')].map(li => li.textContent)
    expect(items).toEqual(PLANNED.map(p => `${p.what}: ${p.why}`))
    expect(items.join(' ')).toContain('inv-74')
  })
})

describe('reads (AC 11)', () => {
  it('read only on the Dashboard while the factory is live or only out of date', () => {
    expect(rangeReadsOn('dashboard', 'live')).toBe(true)
    expect(rangeReadsOn('dashboard', 'stale')).toBe(true)
    expect(rangeReadsOn('dashboard', 'offline')).toBe(false)
    expect(rangeReadsOn('dashboard', 'connecting')).toBe(false)
    expect(rangeReadsOn('runs', 'live')).toBe(false)
  })

  it('reads the period\'s weeks, the current one again every 60 s, keeps the tab across apps, and stops on another screen', async () => {
    vi.useFakeTimers({ now: NOW })
    const weeks: string[] = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? init.body : ''
      if (url === '/v1/status') return new Response(JSON.stringify(LIVE_STATUS), { status: 200 })
      if (url === '/v1/digest' && body.includes('"week"')) {
        const { week } = JSON.parse(body) as { week: string }
        weeks.push(week)
        return new Response(JSON.stringify(digestWeek(week)), { status: 200 })
      }
      return new Response('{}', { status: 200 })
    })
    location.hash = '#dashboard'
    const { container } = render(<App />)
    await act(async () => { await vi.advanceTimersByTimeAsync(50) })
    expect(new Set(weeks)).toEqual(new Set(periodWeeks(12, NOW)))
    expect(weeks).toHaveLength(12)
    expect(container.querySelector('[data-card="hoursToLive"] [data-kpi-value]')?.textContent).toBe('6.3 h')

    // Spend stays picked when an app is picked (a new hash).
    act(() => { fireEvent.click(container.querySelector('[aria-label="Dashboard tab"] [data-filter="spend"]')!) })
    act(() => { location.hash = '#app/shop/dashboard'; window.dispatchEvent(new HashChangeEvent('hashchange')) })
    expect(container.querySelector('[data-view="dashboard"]')?.getAttribute('data-tab')).toBe('spend')
    expect(container.querySelector('[data-app-picker]')?.textContent).toBe('shop')

    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    expect(weeks.slice(12)).toContain(periodWeeks(12, NOW)[0])
    expect(weeks.slice(12).every(w => w === periodWeeks(12, NOW)[0])).toBe(true)

    act(() => { location.hash = '#runs'; window.dispatchEvent(new HashChangeEvent('hashchange')) })
    const read = weeks.length
    await act(async () => { await vi.advanceTimersByTimeAsync(180_000) })
    expect(weeks).toHaveLength(read)
  })

  it('stops reading while the factory is offline and keeps the weeks already read, out of date', async () => {
    vi.useFakeTimers({ now: NOW })
    const weeks: string[] = []
    let down = false
    // Only /v1/status fails: the digest still answers, so the reads stop because the console is offline.
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? init.body : ''
      if (url === '/v1/status') return down ? new Response('{}', { status: 503 }) : new Response(JSON.stringify(LIVE_STATUS), { status: 200 })
      if (url === '/v1/digest' && body.includes('"week"')) {
        const { week } = JSON.parse(body) as { week: string }
        weeks.push(week)
        return new Response(JSON.stringify(digestWeek(week)), { status: 200 })
      }
      return new Response('{}', { status: 200 })
    })
    location.hash = '#dashboard'
    const { container } = render(<App />)
    await act(async () => { await vi.advanceTimersByTimeAsync(50) })
    expect(weeks).toHaveLength(12)

    down = true
    await act(async () => { await vi.advanceTimersByTimeAsync(OFFLINE_FAILS * REFRESH_MS + 1_000) })
    expect(container.querySelector('[data-out-of-date]')).not.toBeNull()
    const read = weeks.length
    await act(async () => { await vi.advanceTimersByTimeAsync(3 * DIGEST_REFRESH_MS) })
    expect(weeks).toHaveLength(read)
    expect(container.querySelector('[data-out-of-date]')).not.toBeNull()
    expect(container.querySelector('[data-card="hoursToLive"] [data-kpi-value]')?.textContent).toBe('6.3 h')
    expect(container.querySelector('[data-dash-unreachable]')).toBeNull()
  })
})
