// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Console } from './App.tsx'
import { CONFIG, NEEDS, NOW, STATUS } from './apps/fixtures.ts'
import { SAMPLE } from './data.ts'
import { DecideContext } from './decide.ts'
import { toConsoleData } from './live.ts'
import type { Section } from './nav.ts'
import { RAIL_KEY } from './rail.ts'
import { THEME_KEY } from './theme.ts'

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear() })

const mount = () => render(<Console view="home" d={SAMPLE} link="offline" ageMs={null} />)
const shell = (c: HTMLElement) => c.querySelector('.shell')!
const toggle = (c: HTMLElement) => c.querySelector<HTMLButtonElement>('button.sb-toggle')!

describe('collapsible sidebar', () => {
  it('defaults to expanded', () => {
    const { container } = mount()
    expect(shell(container).getAttribute('data-rail')).toBe('expanded')
    expect(toggle(container).getAttribute('aria-label')).toBe('Collapse sidebar')
    expect(toggle(container).getAttribute('aria-expanded')).toBe('true')
    expect(localStorage.getItem(RAIL_KEY)).toBeNull()
  })

  it('the logo is decoration beside the word Factory and is named Factory on the collapsed rail', () => {
    const { container } = mount()
    const logo = () => container.querySelector('.sb-brand svg[data-asf-logo]')!
    expect(logo().getAttribute('aria-hidden')).toBe('true')
    expect(logo().getAttribute('aria-label')).toBeNull()
    fireEvent.click(toggle(container))
    expect(logo().getAttribute('role')).toBe('img')
    expect(logo().getAttribute('aria-label')).toBe('Factory')
    expect(logo().getAttribute('aria-hidden')).toBeNull()
  })

  it('the toggle flips data-rail and aria-label, and writes asf-console.rail', () => {
    const { container } = mount()
    fireEvent.click(toggle(container))
    expect(shell(container).getAttribute('data-rail')).toBe('collapsed')
    expect(toggle(container).getAttribute('aria-label')).toBe('Expand sidebar')
    expect(toggle(container).getAttribute('aria-expanded')).toBe('false')
    expect(localStorage.getItem(RAIL_KEY)).toBe('collapsed')
    fireEvent.click(toggle(container))
    expect(shell(container).getAttribute('data-rail')).toBe('expanded')
    expect(toggle(container).getAttribute('aria-label')).toBe('Collapse sidebar')
    expect(localStorage.getItem(RAIL_KEY)).toBe('expanded')
  })

  it('a remount reads the saved state back', () => {
    const first = mount()
    fireEvent.click(toggle(first.container))
    first.unmount()
    const { container } = mount()
    expect(shell(container).getAttribute('data-rail')).toBe('collapsed')
    expect(toggle(container).getAttribute('aria-label')).toBe('Expand sidebar')
  })

  it('Ctrl+B and Meta+B toggle the sidebar', () => {
    const { container } = mount()
    let ev = new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true, cancelable: true })
    act(() => { window.dispatchEvent(ev) })
    expect(ev.defaultPrevented).toBe(true)
    expect(shell(container).getAttribute('data-rail')).toBe('collapsed')
    expect(localStorage.getItem(RAIL_KEY)).toBe('collapsed')
    ev = new KeyboardEvent('keydown', { key: 'b', metaKey: true, bubbles: true, cancelable: true })
    act(() => { window.dispatchEvent(ev) })
    expect(ev.defaultPrevented).toBe(true)
    expect(shell(container).getAttribute('data-rail')).toBe('expanded')
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true })) })
    expect(shell(container).getAttribute('data-rail')).toBe('expanded')
  })

  it('holding the shortcut toggles once: repeated keydowns are ignored', () => {
    const { container } = mount()
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true, cancelable: true })) })
    expect(shell(container).getAttribute('data-rail')).toBe('collapsed')
    for (let i = 0; i < 5; i++) {
      const ev = new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, repeat: true, bubbles: true, cancelable: true })
      act(() => { window.dispatchEvent(ev) })
      expect(ev.defaultPrevented).toBe(true)
    }
    expect(shell(container).getAttribute('data-rail')).toBe('collapsed')
    expect(localStorage.getItem(RAIL_KEY)).toBe('collapsed')
  })

  it('B pressed while an input has focus does not toggle it', () => {
    const { container } = mount()
    const input = container.querySelector('input')!
    expect(input).toBeTruthy()
    input.focus()
    const ev = new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true, cancelable: true })
    act(() => { input.dispatchEvent(ev) })
    expect(ev.defaultPrevented).toBe(false)
    expect(shell(container).getAttribute('data-rail')).toBe('expanded')
    expect(localStorage.getItem(RAIL_KEY)).toBeNull()
  })
})

/* ---------- scopes, the scope menu, the theme button, the footer and the New request dialog ---------- */

const apps = toConsoleData({ status: STATUS, needs: NEEDS, config: CONFIG }, NOW)
const at = (scope: { app: string; section: Section } | null = null, extra: object = {}) =>
  render(<Console view="apps" scope={scope} d={apps} link="live" ageMs={0} now={NOW} apiPort={7461} {...extra} />)
const items = (c: HTMLElement) => [...c.querySelectorAll('nav.sb-nav a.sb-item')].map(a => a.querySelector('.sb-lbl')?.textContent)
const openMenu = async () => {
  await act(async () => { fireEvent.click(document.querySelector('[data-scope-trigger]')!) })
  return document.querySelector<HTMLElement>('[data-scope-menu]')!
}

describe('sidebar scopes', () => {
  afterEach(() => { vi.unstubAllGlobals(); document.documentElement.removeAttribute('data-theme') })

  it('the all-apps scope has Home, Inbox, Dashboard and Runs, with the needs-you total and the running count', () => {
    const { container } = at()
    expect(items(container)).toEqual(['Home', 'Inbox', 'Dashboard', 'Runs'])
    // The failed run is not counted: the badge says what needs you, as the pill does.
    expect(container.querySelector('[data-nav="home"] [data-needs-count]')?.textContent).toBe('2')
    expect(container.querySelector('[data-nav="home"]')?.getAttribute('aria-label')).toBe('Inbox, needs you: 2')
    expect(container.querySelector('[data-nav="runs"] [data-running-count]')?.textContent).toBe('1')
    expect(container.querySelector('[data-back]')).toBeNull()
    expect(container.querySelector('.crumbs')?.textContent).toBe('All apps')
  })

  it("an app's scope has the way back and its ten sections, with that app's counts", () => {
    const { container } = at({ app: 'billing-api', section: 'runs' })
    expect(container.querySelector('[data-back]')?.getAttribute('href')).toBe('#apps')
    expect(items(container)).toEqual(['Inbox', 'Runs', 'Dashboard', 'Context', 'Skills & tools', 'Pipeline', 'Machines', 'Agents', 'App settings', 'Security & access'])
    expect(container.querySelector('[data-nav="inbox"] [data-needs-count]')?.textContent).toBe('1')
    expect(container.querySelector('[data-nav="runs"] [data-running-count]')?.textContent).toBe('1')
    expect(container.querySelector('[data-nav="runs"]')?.getAttribute('aria-current')).toBe('page')
    expect(container.querySelector('[data-nav="context"] .sb-tag')?.textContent).toBe('CMS')
    expect(container.querySelector('[data-nav="skills"] svg')?.classList.contains('lucide-wrench')).toBe(true)
    expect(container.querySelector('[data-nav="skills"]')?.getAttribute('href')).toBe('#app/billing-api/skills')
    expect(container.querySelector('.crumbs')?.textContent).toBe('All apps/billing-api')
    expect(container.querySelector('[data-scope-trigger] .sb-lbl')?.textContent).toBe('billing-api')
  })

  it('the scope menu overlays the page: search, This factory > All apps, the apps with what needs you, and Add app', async () => {
    const { container } = at()
    const menu = await openMenu()
    // Portalled out of the sidebar, so the sidebar never clips it.
    expect(container.querySelector('aside')?.contains(menu)).toBe(false)
    expect(document.activeElement).toBe(menu.querySelector('[data-scope-search]'))
    expect([...menu.querySelectorAll('.sb-menu-h')].map(h => h.textContent)).toEqual(['This factory', 'Apps'])
    const all = menu.querySelector('[data-scope="all"]')!
    expect(all.getAttribute('href')).toBe('#apps')
    expect(all.querySelector('[aria-label="current"]')).toBeTruthy()
    expect([...menu.querySelectorAll('[data-scope]:not([data-scope="all"])')].map(a => [a.getAttribute('href'), a.textContent]))
      .toEqual([['#app/billing-api/inbox', 'billing-api1 need you'], ['#app/web-shop/inbox', 'web-shop'], ['#app/docs-site/inbox', 'docs-site1 need you']])
    expect(menu.querySelector('[data-scope-add]')?.getAttribute('href')).toBe('#apps/add')

    // The search narrows the apps; arrow keys move between the box and the entries.
    fireEvent.change(menu.querySelector('[data-scope-search]')!, { target: { value: 'shop' } })
    expect([...menu.querySelectorAll('[data-scope]')].map(a => a.getAttribute('data-scope'))).toEqual(['web-shop'])
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(document.activeElement?.getAttribute('data-scope')).toBe('web-shop')
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(document.activeElement?.hasAttribute('data-scope-add')).toBe(true)
    fireEvent.change(menu.querySelector('[data-scope-search]')!, { target: { value: 'zzz' } })
    expect(menu.querySelector('.sb-none')?.textContent).toBe('No app matches.')

    // Escape closes it and gives focus back to the trigger.
    await act(async () => { fireEvent.keyDown(document.activeElement!, { key: 'Escape' }) })
    expect(document.querySelector('[data-scope-menu]')).toBeNull()
    await vi.waitFor(() => expect(document.activeElement).toBe(container.querySelector('[data-scope-trigger]')))
  })

  it('in an app scope the menu marks that app, not All apps', async () => {
    at({ app: 'web-shop', section: 'inbox' })
    const menu = await openMenu()
    expect(menu.querySelector('[data-scope="all"] [aria-label="current"]')).toBeNull()
    expect(menu.querySelector('[data-scope="web-shop"] [aria-label="current"]')).toBeTruthy()
    expect(menu.querySelector('[data-scope="web-shop"] [data-scope-needs]')).toBeNull()
  })

  it('collapsed, each entry is an icon with a tooltip on focus or hover, and Escape hides it', () => {
    localStorage.setItem(RAIL_KEY, 'collapsed')
    const { container } = at({ app: 'billing-api', section: 'inbox' })
    expect(container.querySelector('.shell')?.getAttribute('data-rail')).toBe('collapsed')
    const pipeline = container.querySelector<HTMLAnchorElement>('[data-nav="pipeline"]')!
    expect(pipeline.getAttribute('aria-label')).toBe('Pipeline')
    act(() => { pipeline.focus() })
    expect(pipeline.querySelector('[role="tooltip"]')?.textContent).toBe('Pipeline')
    fireEvent.keyDown(pipeline, { key: 'Escape' })
    expect(container.querySelector('[role="tooltip"]')).toBeNull()
    fireEvent.mouseEnter(container.querySelector('.sb-theme')!)
    expect(container.querySelector('.sb-theme [role="tooltip"]')?.textContent).toBe('Theme')
    fireEvent.mouseEnter(container.querySelector('[data-nav="factory-settings"]')!)
    expect(container.querySelector('[data-nav="factory-settings"] [role="tooltip"]')?.textContent).toBe('Factory settings')
  })

  it('collapsed, a tooltip sits beside its control, fixed to the viewport; a scroll of the sidebar hides it', () => {
    localStorage.setItem(RAIL_KEY, 'collapsed')
    const { container } = at({ app: 'billing-api', section: 'inbox' })
    const pipeline = container.querySelector<HTMLAnchorElement>('[data-nav="pipeline"]')!
    pipeline.getBoundingClientRect = () => ({ left: 10, right: 62, top: 300, bottom: 340, width: 52, height: 40, x: 10, y: 300, toJSON() {} })
    fireEvent.mouseEnter(pipeline)
    const tip = pipeline.querySelector<HTMLElement>('[role="tooltip"]')!
    expect([tip.style.left, tip.style.top]).toEqual(['74px', '320px'])
    fireEvent.scroll(container.querySelector('#rail')!)
    expect(container.querySelector('[role="tooltip"]')).toBeNull()
  })

  it('shows no tooltip while expanded', () => {
    const { container } = at()
    const dash = container.querySelector<HTMLAnchorElement>('[data-nav="dashboard"]')!
    act(() => { dash.focus() })
    expect(container.querySelector('[role="tooltip"]')).toBeNull()
    expect(dash.hasAttribute('aria-label')).toBe(false)
  })

  it('the theme button switches light and dark, stores the choice and says what it will do', () => {
    localStorage.setItem(THEME_KEY, 'light')
    const { container } = at()
    const button = container.querySelector<HTMLButtonElement>('[data-theme-button]')!
    expect(button.getAttribute('data-theme-button')).toBe('light')
    expect(button.getAttribute('aria-label')).toBe('Switch to dark theme')
    expect(document.documentElement.dataset.theme).toBe('light')
    fireEvent.click(button)
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
    expect(button.getAttribute('aria-label')).toBe('Switch to light theme')
    fireEvent.click(button)
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(localStorage.getItem(THEME_KEY)).toBe('light')
    // It is a button with an icon, not a switch.
    expect(container.querySelector('[role="switch"], [role="menu"]')).toBeNull()
  })

  it('the This factory panel: status dot, slots and port, Factory settings, and Sign in when signing in is possible', () => {
    const slots = { state: 'ok' as const, data: { slots: [{ slot: 1 }, { slot: 2 }] } }
    const decide = { session: { decide: 'signed-out' as const }, fetcher: async () => new Response('{}'), load() {}, reload: async () => {},
      flow: { code: null, error: null, busy: false, start: vi.fn(async () => {}), signOut: async () => {} } }
    const { container } = render(<DecideContext value={decide}>
      <Console view="settings" d={apps} link="live" ageMs={0} now={NOW} apiPort={7461}
        screens={{ machines: { machines: { state: 'loading' }, slots, toolchains: { state: 'loading' } }, context: { suggestions: { state: 'loading' }, explains: {} } }} />
    </DecideContext>)
    const panel = container.querySelector('[data-factory-panel]')!
    expect(panel.querySelector('.sb-fh b')?.textContent).toBe('This factory')
    expect(panel.querySelector('[data-status="live"]')?.textContent).toBe('2 slots · :7461')
    // Only the dot is an image with a label; the slots and port stay readable text.
    expect(panel.querySelector('[data-status="live"]')?.hasAttribute('role')).toBe(false)
    expect(panel.querySelector('[data-status="live"] i[role="img"]')?.getAttribute('aria-label')).toBe('Factory live')
    expect(panel.querySelector('[data-nav="factory-settings"]')?.getAttribute('aria-current')).toBe('page')
    fireEvent.click(panel.querySelector('[data-sign-in-button]')!)
    expect(decide.flow.start).toHaveBeenCalledOnce()
  })

  it('signed in on this computer, the panel says so; the session carries no name, so none is made up', () => {
    const decide = { session: { decide: 'signed-in' as const }, fetcher: async () => new Response('{}'), load() {}, reload: async () => {} }
    const { container } = render(<DecideContext value={decide}><Console view="apps" d={apps} link="live" ageMs={0} now={NOW} /></DecideContext>)
    const me = container.querySelector('[data-person="signed-in"]')!
    expect(me.querySelector('b')?.textContent).toBe('Signed in')
    expect(me.querySelector('small')?.textContent).toBe('On this computer')
    expect(container.querySelector('[data-sign-in-button]')).toBeNull()
  })
})

describe('the New request dialog', () => {
  const open = async (c: HTMLElement) => {
    await act(async () => { fireEvent.click(c.querySelector('header [data-new-request]')!) })
    return document.querySelector<HTMLElement>('[data-request-dialog]')!
  }
  const code = (dialog: HTMLElement) => dialog.querySelector('[role="tabpanel"]:not([hidden]) pre')?.textContent

  it('with no app in scope it asks for one first, then shows the text to copy for each way, updated as you type', async () => {
    const sent = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', sent)
    const { container } = at()
    const dialog = await open(container)
    expect(dialog.querySelector('h2')?.textContent).toBe('New request')
    expect(document.activeElement).toBe(dialog.querySelector('textarea'))
    expect([...dialog.querySelectorAll('[data-request-app]')].map(b => b.textContent)).toEqual(['billing-api', 'web-shop', 'docs-site'])
    expect(dialog.querySelector('[data-request-pick]')).toBeTruthy()
    fireEvent.click(dialog.querySelector('[data-request-app="web-shop"]')!)
    expect(dialog.querySelector('h2')?.textContent).toBe('New request · web-shop')
    expect(code(dialog)).toBe('Request this in my factory, app web-shop:\n…')
    fireEvent.change(dialog.querySelector('textarea')!, { target: { value: 'Show "free" when $0 `now`' } })
    expect(code(dialog)).toBe('Request this in my factory, app web-shop:\nShow "free" when $0 `now`')
    fireEvent.mouseDown(within(dialog).getByRole('tab', { name: 'CLI' }))
    expect(code(dialog)).toBe('factory request --app web-shop "Show \\"free\\" when \\$0 \\`now\\`"')
    // Copy copies exactly the text shown.
    const writes: string[] = []
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => { writes.push(t) } } })
    await act(async () => { fireEvent.click(dialog.querySelector('[role="tabpanel"]:not([hidden]) .cp')!) })
    expect(writes).toEqual([code(dialog)])
    Reflect.deleteProperty(navigator, 'clipboard')
    fireEvent.mouseDown(within(dialog).getByRole('tab', { name: 'MCP' }))
    expect(code(dialog)).toBe('request {"app":"web-shop","text":"Show \\"free\\" when $0 `now`"}')
    expect([...dialog.querySelectorAll('[data-request-steps] li')].map(l => l.textContent)).toEqual(['Triage', '→You accept', '→It runs', '→You merge'])
    // The console never sends it: no request went out while typing, switching tabs and copying.
    expect(sent).not.toHaveBeenCalled()
  })

  it('in an app scope it is for that app; an example fills the text box; Close closes it', async () => {
    const { container } = at({ app: 'billing-api', section: 'inbox' })
    const dialog = await open(container)
    expect(dialog.querySelector('h2')?.textContent).toBe('New request · billing-api')
    expect(dialog.querySelector('[data-request-apps]')).toBeNull()
    expect(dialog.querySelector('.app-square')).toBeTruthy()
    const examples = [...dialog.querySelectorAll<HTMLButtonElement>('[data-request-example]')]
    expect(examples.map(e => e.textContent!.split(' ')[0])).toEqual(['Add', 'Fix', 'Change'])
    fireEvent.click(examples[1])
    expect(dialog.querySelector('textarea')?.value).toBe(examples[1].textContent)
    expect(code(dialog)).toBe(`Request this in my factory, app billing-api:\n${examples[1].textContent}`)
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Close' })) })
    expect(document.querySelector('[data-request-dialog]')).toBeNull()
  })
})

/* ---------- app display names (apps.<app>.display.name; optional, absent from an older factory) ---------- */

describe('app display names', () => {
  const named = toConsoleData({ status: STATUS, needs: NEEDS,
    config: { ...CONFIG, apps: CONFIG.apps.map(a => (a.name === 'web-shop' ? { ...a, display: { color: 'violet', name: 'Web Shop' } } : a)) } }, NOW)
  const mountNamed = (scope: { app: string; section: Section } | null, view: 'apps' | 'home' | 'runs' = 'apps') =>
    render(<Console view={view} scope={scope} d={named} link="live" ageMs={0} now={NOW} />)

  it('shows the name in the app card, the scope, the crumbs and the Inbox heading; links keep the id', () => {
    const board = mountNamed(null)
    const card = board.container.querySelector('[data-app="web-shop"]')!
    expect(card.querySelector('.ht b')?.textContent).toBe('Web Shop')
    expect(card.getAttribute('href')).toBe('#app/web-shop/inbox')
    // An app with no display.name shows its id.
    expect(board.container.querySelector('[data-app="docs-site"] .ht b')?.textContent).toBe('docs-site')
    cleanup()
    const { container } = mountNamed({ app: 'web-shop', section: 'inbox' })
    expect(container.querySelector('[data-scope-trigger] .sb-lbl')?.textContent).toBe('Web Shop')
    expect(container.querySelector('.crumbs')?.textContent).toBe('All apps/Web Shop')
    expect(container.querySelector('.ix-top h1')?.textContent).toBe('Web Shop · Inbox')
    expect(container.querySelector('nav.sb-nav')?.getAttribute('data-scope-menu-for')).toBe('web-shop')
    expect(container.querySelector('[data-nav="inbox"]')?.getAttribute('href')).toBe('#app/web-shop/inbox')
  })

  it('the all-apps Inbox tags and the Runs App column show the name; the app filter keeps the id as its value', () => {
    const inbox = mountNamed(null, 'home')
    const tags = [...inbox.container.querySelectorAll('.ix-tag[data-app]')].map(t => t.textContent)
    expect(tags).toContain('Web Shop')
    expect(tags).not.toContain('web-shop')
    const opt = inbox.container.querySelector<HTMLOptionElement>('[data-app-filter] option[value="web-shop"]')
    expect(opt?.textContent).toBe('Web Shop')
    cleanup()
    const runs = mountNamed(null, 'runs')
    const cells = [...runs.container.querySelectorAll('td[data-f="app"]')].map(c => c.textContent)
    expect(cells).toContain('Web Shop')
    expect(cells).not.toContain('web-shop')
  })
})
