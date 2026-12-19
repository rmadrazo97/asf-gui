// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WhoamiView } from './api.ts'
import { Console } from './App.tsx'
import { CONFIG, NEEDS, NOW, STATUS } from './apps/fixtures.ts'
import { healthWord, pillText, roleText } from './shell.ts'
import type { HealthLine } from './data.ts'
import { DecideContext } from './decide.ts'
import { FAILED_KINDS } from './inbox.ts'
import { toConsoleData } from './live.ts'

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear() })

const d = toConsoleData({ status: STATUS, needs: NEEDS, config: CONFIG }, NOW)
const ok: HealthLine = { name: 'postgres', tone: 'ok', value: 'ok', detail: '' }
const bad: HealthLine = { name: 'vm', tone: 'bad', value: 'down', detail: '' }

describe('the header: one row with the title, the health pill, Sync and New request', () => {
  it('the pill says how the factory is, then what needs you and what runs; off a live link it says only the link', () => {
    expect(healthWord('live', [ok], 0, true)).toBe('Healthy')
    expect(healthWord('live', [ok, bad], 0, true)).toBe('Needs attention')
    // Paused (status.paused) is never Healthy.
    expect(healthWord('live', [ok], 0, true, true)).toBe('Paused')
    expect(healthWord('offline', [ok], 40_000, true, true)).toBe('Offline · Last updated 40 s ago')
    expect(healthWord('stale', [ok], 40_000, true)).toBe('Out of date · Last updated 40 s ago')
    expect(healthWord('offline', [ok], 40_000, true)).toBe('Offline · Last updated 40 s ago')
    expect(healthWord('offline', [], null, false)).toBe('Offline')
    expect(healthWord('connecting', [], null, false)).toBe('Connecting…')
    // Healthy needs a health list: none from the factory is just Live. Warnings (local mode is one) stay Healthy.
    const warn: HealthLine = { name: 'localMode', tone: 'warn', value: 'local', detail: '' }
    expect(healthWord('live', [], 0, true)).toBe('Live')
    expect(healthWord('live', [ok, warn], 0, true)).toBe('Healthy')
    // What needs you and what failed are said apart; "· 0 failed" is left out.
    expect(pillText('Healthy', 'live', { need: 7, failed: 4 }, 2)).toBe('Healthy · 7 need you · 4 failed · 2 running')
    expect(pillText('Healthy', 'live', { need: 7, failed: 0 }, 2)).toBe('Healthy · 7 need you · 2 running')
    expect(pillText('Healthy', 'live', { need: 0, failed: 3 }, 2)).toBe('Healthy · 0 need you · 3 failed · 2 running')
    // Both are left out while they are not known, never shown as 0.
    expect(pillText('Healthy', 'live', null, 2)).toBe('Healthy · 2 running')
    expect(pillText('Offline', 'offline', { need: 7, failed: 4 }, 2)).toBe('Offline')
  })

  it('the title row is one line: the screen and its scope, or All apps / the app', () => {
    const all = render(<Console view="runs" d={d} link="live" ageMs={0} now={NOW} />)
    expect(all.container.querySelector('header.strip .crumbs')?.textContent).toBe('Runs · all apps')
    cleanup()
    const one = render(<Console view="home" scope={{ app: 'web-shop', section: 'inbox' }} d={d} link="live" ageMs={0} now={NOW} />)
    const crumbs = one.container.querySelector('header.strip .crumbs')!
    expect(crumbs.textContent).toBe('All apps/web-shop')
    expect(crumbs.querySelector('a.proj')?.getAttribute('href')).toBe('#apps')
  })

  it('Sync and New request keep their names in a label the narrow header hides from sight only', () => {
    const { container } = render(<Console view="runs" d={d} link="live" ageMs={0} now={NOW} />)
    expect(container.querySelector('[data-sync] .btn-lbl')?.textContent).toBe('Sync')
    expect(container.querySelector('[data-new-request] .btn-lbl')?.textContent).toBe('New request')
  })

  it('pressing the pill shows the detail the header used to show; Escape and a click away hide it', () => {
    const { container } = render(<Console view="apps" d={{ ...d, health: [ok] }} link="live" ageMs={3_000} now={NOW} apiPort={7461} host="127.0.0.1:5174" />)
    const pill = container.querySelector<HTMLButtonElement>('.hp-pill')!
    const detail = container.querySelector<HTMLElement>('[data-health-detail]')!
    expect(pill.getAttribute('data-link')).toBe('live')
    expect(pill.textContent).toMatch(/^Healthy · \d+ need you( · \d+ failed)? · \d+ running$/)
    expect(pill.title).toContain('Status, needs-you and config are read every 15 s.')
    expect(pill.title).not.toContain('digest')
    expect(pill.title).toContain('Failed: runs and triage that failed.')
    expect(pill.getAttribute('aria-expanded')).toBe('false')
    expect(detail.hidden).toBe(true)
    fireEvent.click(pill)
    expect(pill.getAttribute('aria-expanded')).toBe('true')
    expect(detail.hidden).toBe(false)
    expect(detail.textContent).toContain('Live · 3 s')
    expect(detail.textContent).toContain('read-only')
    expect(detail.textContent).toContain('LOCAL MODE')
    expect(detail.querySelector('[data-console-host]')?.textContent).toBe('127.0.0.1:5174')
    expect(detail.textContent).toContain('API :7461')
    expect(detail.querySelector('a[href="#health"]')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(detail.hidden).toBe(true)
    expect(document.activeElement).toBe(pill)
    fireEvent.click(pill)
    expect(detail.hidden).toBe(false)
    fireEvent.pointerDown(document.body)
    expect(detail.hidden).toBe(true)
    // Tabbing out of the pill and its detail closes it; moving inside it does not.
    fireEvent.click(pill)
    const more = detail.querySelector<HTMLAnchorElement>('a[href="#health"]')!
    fireEvent.focusOut(pill, { relatedTarget: more })
    expect(detail.hidden).toBe(false)
    const away = container.querySelector<HTMLElement>('[data-new-request]')!
    fireEvent.focusOut(more, { relatedTarget: away })
    expect(detail.hidden).toBe(true)
  })

  it('a live link with no health checks reported shows a neutral Live, not Healthy', () => {
    const { container } = render(<Console view="apps" d={{ ...d, health: [] }} link="live" ageMs={0} now={NOW} />)
    expect(container.querySelector('.hp-pill')?.textContent).toMatch(/^Live · /)
    expect(container.querySelector('.hp-pill')?.getAttribute('data-tone')).toBe('ok')
  })

  it('below 1024px, where the sidebar is a closed drawer, the header keeps a Local mode mark', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 1023px)', media: q, addEventListener() {}, removeEventListener() {} }))
    const narrow = render(<Console view="apps" d={d} link="live" ageMs={0} now={NOW} />)
    expect(narrow.container.querySelector('header.strip [data-local-mode-header]')?.textContent).toBe('Local')
    cleanup(); vi.unstubAllGlobals()
    const wide = render(<Console view="apps" d={d} link="live" ageMs={0} now={NOW} />)
    expect(wide.container.querySelector('[data-local-mode-header]')).toBeNull()
  })

  it('the sidebar badge says the pill\'s "need you" number, never the failed rows', () => {
    const failed = d.needs.filter(n => FAILED_KINDS.has(n.kind)).length
    expect(failed).toBeGreaterThan(0)
    const { container } = render(<Console view="apps" d={d} link="live" ageMs={0} now={NOW} />)
    const badge = Number(container.querySelector('[data-nav="home"] [data-needs-count]')?.textContent)
    const m = container.querySelector('.hp-pill')?.textContent?.match(/· (\d+) need you · (\d+) failed ·/)
    expect(m).toBeTruthy()
    expect(Number(m![2])).toBeGreaterThanOrEqual(failed)
    expect(Number(m![1])).toBe(badge)
  })

  it('badge and pill agree on one fixture with failed runs and failed triage; each app\'s badge leaves out its failed rows too; while needs-you loads, neither counts', () => {
    // Fabricated: one row that needs you (run-pr, docs-site), one failed run (web-shop) and one failed triage (docs-site).
    const triage = { kind: 'failed-triage' as const, id: 'failed-triage:1', key: 'DOCS-9', app: 'docs-site', reason: 'harness' as const }
    const both = toConsoleData({ status: STATUS, needs: { ...NEEDS, rows: [...NEEDS.rows, triage] }, config: CONFIG }, NOW)
    expect(both.needs.map(n => n.kind)).toEqual(expect.arrayContaining(['failed-run', 'failed-triage']))
    const { container } = render(<Console view="apps" d={both} link="live" ageMs={0} now={NOW} />)
    const m = container.querySelector('.hp-pill')?.textContent?.match(/· (\d+) need you · (\d+) failed ·/)
    expect(m).toBeTruthy()
    const badge = container.querySelector('[data-nav="home"] [data-needs-count]')?.textContent
    expect(badge).toBe(m![1])
    expect(Number(m![2])).toBeGreaterThanOrEqual(2)
    cleanup()
    // One app's Inbox badge: web-shop has only a failed run (no badge); docs-site its run-pr, not its failed triage.
    const scoped = (app: string) => {
      const r = render(<Console view="apps" scope={{ app, section: 'runs' }} d={both} link="live" ageMs={0} now={NOW} />)
      const n = r.container.querySelector('[data-nav="inbox"] [data-needs-count]')?.textContent ?? null
      cleanup()
      return n
    }
    expect(scoped('web-shop')).toBeNull()
    expect(scoped('docs-site')).toBe('1')
    // Needs-you still loading: the pill hides its counts and the sidebar shows no badge.
    const loading = toConsoleData({ status: STATUS, needs: null, config: CONFIG }, NOW, { 'needs-you': 'loading' })
    const l = render(<Console view="apps" d={loading} link="live" ageMs={0} now={NOW} />)
    expect(l.container.querySelector('.hp-pill')?.textContent).not.toMatch(/need you|failed/)
    expect(l.container.querySelector('[data-needs-count]')).toBeNull()
  })

  it('with nothing failed the pill says no failed count', () => {
    const none = { ...d, needs: d.needs.filter(n => !FAILED_KINDS.has(n.kind)), items: d.items.filter(i => i.state !== 'failed') }
    const { container } = render(<Console view="apps" d={none} link="live" ageMs={0} now={NOW} />)
    const badge = container.querySelector('[data-nav="home"] [data-needs-count]')?.textContent
    const pill = container.querySelector('.hp-pill')?.textContent
    expect(pill).toContain(`· ${badge} need you ·`)
    expect(pill).not.toContain('failed')
  })
})

describe('the sidebar, as the mock draws it', () => {
  it('all apps: bar chart for Dashboard, a list for Runs; one app keeps its own icons', () => {
    const all = render(<Console view="apps" d={d} link="live" ageMs={0} now={NOW} />)
    expect(all.container.querySelector('[data-nav="dashboard"] svg')?.classList.contains('lucide-chart-column-increasing')).toBe(true)
    expect(all.container.querySelector('[data-nav="runs"] svg')?.classList.contains('lucide-list')).toBe(true)
    cleanup()
    const one = render(<Console view="home" scope={{ app: 'web-shop', section: 'inbox' }} d={d} link="live" ageMs={0} now={NOW} />)
    expect(one.container.querySelector('[data-nav="dashboard"] svg')?.classList.contains('lucide-layout-dashboard')).toBe(true)
    expect(one.container.querySelector('[data-nav="runs"] svg')?.classList.contains('lucide-activity')).toBe(true)
  })

  it('the button beside the scope opens the settings of that scope', () => {
    const all = render(<Console view="apps" d={d} link="live" ageMs={0} now={NOW} />)
    expect(all.container.querySelector('[data-scope-options]')?.getAttribute('href')).toBe('#settings')
    cleanup()
    const one = render(<Console view="home" scope={{ app: 'web-shop', section: 'inbox' }} d={d} link="live" ageMs={0} now={NOW} />)
    const opts = one.container.querySelector('[data-scope-options]')!
    expect(opts.getAttribute('href')).toBe('#app/web-shop/settings')
    expect(opts.getAttribute('aria-label')).toBe('web-shop settings')
  })

  it('the This factory panel always shows local mode', () => {
    const { container } = render(<Console view="dashboard" d={d} link="offline" ageMs={null} now={NOW} />)
    const mode = container.querySelector('[data-factory-panel] [data-local-mode]')!
    expect(mode.textContent).toBe('Local mode')
    expect(mode.getAttribute('title')).toContain('no microVM')
  })

  it('signed in here, the person row is the login from whoami: initials, and "Owner · Ship level"', async () => {
    const whoami: WhoamiView = { login: 'octo-cat', level: 'ship', owner: true, canDecide: true, canAct: true, decisionDoors: ['console'] }
    const fetcher = vi.fn(async (url: string) => new Response(url === '/_console/whoami' ? JSON.stringify({ viewer: 'signed-in', whoami }) : '{}'))
    const decide = { session: { decide: 'signed-in' as const, expiresAt: '2026-12-04T22:00:00Z' }, fetcher, load() {}, reload: async () => {} }
    const { container } = render(<DecideContext value={decide}><Console view="apps" d={d} link="live" ageMs={0} now={NOW} /></DecideContext>)
    await act(async () => { await Promise.resolve() })
    await vi.waitFor(() => expect(container.querySelector('[data-person="signed-in"] b')?.textContent).toBe('octo-cat'))
    const me = container.querySelector('[data-person="signed-in"]')!
    expect(me.querySelector('.sb-av')?.textContent).toBe('OC')
    expect(me.querySelector('small')?.textContent).toBe('Owner · Ship level')
    expect(me.getAttribute('title')).toMatch(/^On this computer · until \d\d:\d\d$/)
    // The session's end is also readable without a pointer, in the health pill's Access row.
    expect(container.querySelector('[data-health-detail] [data-signed-in-until]')?.textContent).toMatch(/^On this computer · until \d\d:\d\d$/)
    expect(fetcher).toHaveBeenCalledWith('/_console/whoami', expect.anything())
  })

  it('roleText: the owner flag and the level, and nothing made up when the level is not known', () => {
    expect(roleText(true, 'ship')).toBe('Owner · Ship level')
    expect(roleText(false, 'build')).toBe('Signed in · Build level')
    expect(roleText(true, null)).toBe('Owner')
  })

  it('signed out, Sign in is a row like the person row', () => {
    const decide = { session: { decide: 'signed-out' as const }, fetcher: async () => new Response('{}'), load() {}, reload: async () => {},
      flow: { code: null, error: null, busy: false, start: vi.fn(async () => {}), signOut: async () => {} } }
    const { container } = render(<DecideContext value={decide}><Console view="apps" d={d} link="live" ageMs={0} now={NOW} /></DecideContext>)
    const button = container.querySelector('[data-sign-in-button]')!
    expect(button.querySelector('.sb-av')).toBeTruthy()
    expect(button.querySelector('b')?.textContent).toBe('Sign in')
  })
})
