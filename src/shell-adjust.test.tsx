// @vitest-environment jsdom
// The overnight shell adjustments: crumbs back to Factory settings, an unknown app's page, the Dashboard's own
// frame while connecting, the app card's failed line and floor, the pill's labelled versions.
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Console } from './App.tsx'
import { CONFIG, NEEDS, NOW, STATUS } from './apps/fixtures.ts'
import { toApps } from './apps/model.ts'
import { AppCard } from './components/apps/AppCard.tsx'
import { NO_DATA, toConsoleData } from './live.ts'

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear() })

const d = toConsoleData({ status: STATUS, needs: NEEDS, config: CONFIG }, NOW)

describe('shell adjustments', () => {
  it('each Factory settings screen has a way back in its header', () => {
    for (const [view, title] of [['agents', 'Agents'], ['machines', 'Machines'], ['context', 'Context'], ['health', 'Health'], ['config', 'Configuration']] as const) {
      const c = render(<Console view={view} d={d} link="live" ageMs={0} now={NOW} />).container
      expect(c.querySelector('.crumbs a')?.getAttribute('href'), view).toBe('#settings')
      expect(c.querySelector('.crumbs b')?.textContent).toBe(title)
      cleanup()
    }
    const top = render(<Console view="settings" d={d} link="live" ageMs={0} now={NOW} />).container
    expect(top.querySelector('.crumbs a')).toBeNull()
  })

  it('an app the factory does not have shows only the notice, once /v1/config has listed its apps', () => {
    const c = render(<Console view="apps" scope={{ app: 'nope', section: 'inbox' }} d={d} link="live" ageMs={0} now={NOW} />).container
    expect(c.querySelector('[data-no-app="nope"]')).toBeTruthy()
    expect(c.querySelector('input[type="search"]')).toBeNull()
    // The sidebar does not offer that app's menu: it shows all apps, with no entry marked as the page shown.
    expect(c.querySelector('[data-scope-menu-for]')?.getAttribute('data-scope-menu-for')).toBe('all')
    expect(c.querySelector('[data-nav="pipeline"]')).toBeNull()
    expect(c.querySelector('[data-back]')).toBeNull()
    expect(c.querySelector('.sidebar [aria-current="page"]')).toBeNull()
    cleanup()
    // Config not read yet: the app may be real, so its page stays.
    const early = render(<Console view="apps" scope={{ app: 'nope', section: 'inbox' }} d={{ ...d, unavailable: { ...d.unavailable, config: 'loading' } }} link="live" ageMs={0} now={NOW} />).container
    expect(early.querySelector('input[type="search"]')).toBeTruthy()
    expect(early.querySelector('[data-scope-menu-for]')?.getAttribute('data-scope-menu-for')).toBe('nope')
    // Nor does the page say there is no such app while the menu offers it.
    expect(early.querySelector('[data-no-app]')).toBeNull()
    expect(early.querySelector('[data-app-unchecked]')).toBeNull()
    cleanup()
    // Config failed: the page says it can't check the app, not that there is none, and the app's menu stays.
    const failed = render(<Console view="apps" scope={{ app: 'nope', section: 'inbox' }} d={{ ...d, unavailable: { ...d.unavailable, config: 'failed' } }} link="live" ageMs={0} now={NOW} />).container
    expect(failed.querySelector('[data-no-app]')).toBeNull()
    expect(failed.querySelector('[data-app-unchecked="nope"]')?.textContent).toContain('/v1/config did not answer')
    expect(failed.querySelector('[data-scope-menu-for]')?.getAttribute('data-scope-menu-for')).toBe('nope')
  })

  it('the Dashboard shows its own frame while connecting, not the generic placeholder', () => {
    vi.stubGlobal('fetch', () => new Promise<Response>(() => {}))
    const c = render(<Console view="dashboard" d={NO_DATA} link="connecting" ageMs={null} loaded={false} now={NOW} />).container
    expect(c.querySelector('[data-not-loaded]')).toBeNull()
    expect(c.querySelector('[data-view="dashboard"]')).toBeTruthy()
    cleanup()
    const app = render(<Console view="apps" scope={{ app: 'billing-api', section: 'dashboard' }} d={NO_DATA} link="connecting" ageMs={null} loaded={false} now={NOW} />).container
    expect(app.querySelector('[data-not-loaded]')).toBeNull()
    expect(app.querySelector('[data-view="dashboard"]')).toBeTruthy()
  })

  it('the New request dialog gives focus back to its button when it closes', async () => {
    const c = render(<Console view="apps" d={d} link="live" ageMs={0} now={NOW} />).container
    const button = c.querySelector<HTMLButtonElement>('[data-new-request]')!
    act(() => { button.focus(); fireEvent.click(button) })
    expect(document.querySelector('[data-request-dialog]')).toBeTruthy()
    await act(async () => { fireEvent.keyDown(document.activeElement!, { key: 'Escape' }) })
    expect(document.querySelector('[data-request-dialog]')).toBeNull()
    // Radix gives focus on close a tick after the dialog unmounts.
    await act(async () => { await new Promise(r => setTimeout(r, 0)) })
    expect(document.activeElement).toBe(button)
  })
})

describe('app card', () => {
  it('a failed line is a sentence, never a bare reason code', () => {
    const needs = { ...NEEDS, rows: NEEDS.rows.map(n => (n.kind === 'failed-run' ? { ...n, reason: 'checks' } : n)) }
    const cards = toApps(toConsoleData({ status: { ...STATUS, items: [], liveStep: null }, needs, config: CONFIG }, NOW), NOW)
    const failed = cards.filter(a => a.live.kind === 'failed')
    expect(failed.length).toBeGreaterThan(0)
    for (const a of failed) expect(a.live.text).not.toBe('checks')
  })

  it('a floor of 0 done reads as a dash, not 0+', () => {
    const one = toApps(d, NOW)[0]
    const c = render(<AppCard app={{ ...one, counts: { ...one.counts, done7d: 0 }, doneFloor: true }} now={NOW} />).container
    expect(c.querySelector('[data-count="done 7d"] b')?.textContent).toBe('—')
  })
})
