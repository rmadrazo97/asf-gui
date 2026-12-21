// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App, { Console } from './App.tsx'
import { SAMPLE } from './data.ts'
import { Context } from './components/Context.tsx'
import type { Item } from './data.ts'
import { useScreenReads } from './useScreenReads.ts'
import { GH101 } from './fixtures.ts'
import { WHOAMI_OWNER } from './fixtures/v1-inbox.ts'
import { FAILED_KINDS } from './inbox.ts'
import { resolveView } from './nav.ts'
import { toLiveView, type LiveState } from './live.ts'
import { currentWeekOf } from './metrics.ts'
import type { StatusResponse } from './api.ts'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); location.hash = '' })

// A live triaged item: no run, no wait kind; it waits on your accept.
const item = { ...GH101.item, updatedAt: new Date().toISOString() }

describe('the console is read-only', () => {
  it('home and an opened panel only read: the POST reads, POST /v1/status with a key, GET explain.json and visuals, GET /_console/session', async () => {
    const seen: string[] = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? init.body : ''
      seen.push(`${method} ${url} ${body}`.trim())
      if (url === '/v1/status' && body.includes('"key"')) return new Response(JSON.stringify({ ...GH101, item }), { status: 200 })
      if (url === '/v1/status') return new Response(JSON.stringify({ kind: 'status', paused: false, items: [item] }), { status: 200 })
      if (url.endsWith('/explain.json')) return new Response('{"error":"not found"}', { status: 404 })
      if (url === '/_console.json') return new Response('{"apiPort":7461}', { status: 200 })
      return new Response('{}', { status: 200 })
    })
    location.hash = '#overview'
    const { container } = render(<App />)
    await vi.waitFor(() => expect(container.querySelector('[data-row="GH-101"]')).toBeTruthy())
    await act(async () => { fireEvent.click(container.querySelector('[data-row="GH-101"]')!) })
    await vi.waitFor(() => expect(container.querySelector('[data-diagram-empty]')?.textContent).toBe('No design diagram yet'))
    expect([...container.querySelectorAll('[data-panel] code')].map(c => c.textContent)).toContain('factory accept GH-101')

    const v1 = [...new Set(seen.filter(s => s.includes(' /v1')))].sort()
    expect(v1).toEqual([
      'GET /v1/items/GH-101/explain.json',
      // The item's mocks (the list only; a mock is framed by URL, and this answer lists none).
      'GET /v1/items/GH-101/visuals',
      'POST /v1/config {}',
      // The Inbox's own reads: Done's finished requests and the suggestions.
      'POST /v1/history {"states":["merged","taken-back","cancelled","expired"],"limit":50}', 'POST /v1/learn/suggestions {}',
      // The sidebar's slot count (This factory panel), read on every screen.
      'POST /v1/needs-you {}', 'POST /v1/slots {}', 'POST /v1/status {"key":"GH-101"}', 'POST /v1/status {}',
    ])
    // The console asks its server once, at start, whether deciding here is possible; this one says nothing, so it stays read-only.
    expect(seen.filter(s => !s.includes(' /v1'))).toEqual(['GET /_console.json', 'GET /_console/session'])
    expect(container.querySelector('[data-sign-in], [data-decision-panel]')).toBeNull()
    expect(container.querySelector('.strip .ro')?.textContent).toBe('read-only')
    // Read-only on the Inbox: the pane says why for each action and gives its command; no row can be picked.
    expect(container.querySelector('[data-panel] [data-why] [data-why-text]')?.textContent).toBeTruthy()
    expect([...container.querySelectorAll('[data-panel] [data-why-command] code')].map(c => c.textContent)).toContain('factory accept GH-101')
    expect(container.querySelector('[data-banner="signed-out"], [data-select-all], [data-select]')).toBeNull()
  })

  it('signed in on this computer, no part of the page says the console is read-only', async () => {
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? init.body : ''
      if (url === '/_console/session') return new Response(JSON.stringify({ decide: 'signed-in', expiresAt: new Date(Date.now() + 3_600_000).toISOString() }), { status: 200 })
      // The Inbox asks who is signed in before it offers a decision.
      if (url === '/_console/whoami') return new Response(JSON.stringify({ viewer: 'signed-in', whoami: { ...WHOAMI_OWNER, signInFreshUntil: new Date(Date.now() + 3_600_000).toISOString() } }), { status: 200 })
      if (url === '/v1/status' && body.includes('"key"')) return new Response(JSON.stringify({ ...GH101, item }), { status: 200 })
      if (url === '/v1/status') return new Response(JSON.stringify({ kind: 'status', paused: false, items: [item] }), { status: 200 })
      if (url.endsWith('/explain.json')) return new Response('{"error":"not found"}', { status: 404 })
      if (url === '/_console.json') return new Response('{"apiPort":7461}', { status: 200 })
      return new Response('{}', { status: 200 })
    })
    location.hash = '#home'
    const { container } = render(<App />)
    await vi.waitFor(() => expect(container.querySelector('[data-row="GH-101"]')).toBeTruthy())
    await act(async () => { fireEvent.click(container.querySelector('[data-row="GH-101"]')!) })
    await vi.waitFor(() => expect(container.querySelector('[data-decision-panel]')).toBeTruthy())
    expect(container.textContent).not.toMatch(/read-only/i)
    expect(container.querySelector('[data-strip-signed-in]')?.textContent).toBe('signed in')
  })

  it('a reload while signed in says so before any item is opened', async () => {
    vi.stubGlobal('fetch', async (url: string) => url === '/_console/session'
      ? new Response(JSON.stringify({ decide: 'signed-in', expiresAt: new Date(Date.now() + 3_600_000).toISOString() }), { status: 200 })
      : new Response('{}', { status: 200 }))
    location.hash = '#home'
    const { container } = render(<App />)
    await vi.waitFor(() => expect(container.querySelector('[data-strip-signed-in]')?.textContent).toBe('signed in'))
    expect(container.querySelector('[data-panel]')).toBeNull()
    expect(container.querySelector('.strip')?.textContent).not.toContain('read-only')
  })
})

describe('an open item through failed reads', () => {
  it('stays open, and its link is kept, while the console is out of date and then offline', () => {
    const t = Date.now()
    const ok = { state: 'ok' as const, data: {}, at: t, fails: 0 }
    const status = { kind: 'status', paused: false, items: [item] } as unknown as StatusResponse
    const live: LiveState = { status: { ...ok, data: status }, 'needs-you': ok as never, config: ok as never }
    const failed = (fails: number): LiveState => ({ ...live, status: { ...live.status, state: 'failed', fails } })
    vi.stubGlobal('fetch', async () => { throw new Error('offline') })
    const onItem = vi.fn()
    const at = (s: LiveState) => <Console view="home" item="GH-101" onItem={onItem} {...toLiveView(s, t + 1_000)} now={t} />
    const { container, rerender } = render(at(live))
    expect(container.querySelector('[data-panel]')).toBeTruthy()
    rerender(at(failed(1)))
    expect(container.querySelector('[data-link="stale"]')).toBeTruthy()
    expect(container.querySelector('[data-panel]')).toBeTruthy()
    rerender(at(failed(3)))
    expect(container.querySelector('[data-link="offline"]')).toBeTruthy()
    expect(container.querySelector('[data-panel]')).toBeTruthy()
    expect(container.querySelector('[data-row="GH-101"]')).toBeTruthy()
    expect(onItem).not.toHaveBeenCalledWith(null)
    rerender(at(live))
    expect(container.querySelector('[data-link="live"]')).toBeTruthy()
    expect(container.querySelector('[data-panel]')).toBeTruthy()
  })
})

describe('an open item through failed reads', () => {
  it('stays open, and its link is kept, while the console is out of date and then offline', () => {
    const t = Date.now()
    const ok = { state: 'ok' as const, data: {}, at: t, fails: 0 }
    const status = { kind: 'status', paused: false, items: [item] } as unknown as StatusResponse
    const live: LiveState = { status: { ...ok, data: status }, 'needs-you': ok as never, config: ok as never }
    const failed = (fails: number): LiveState => ({ ...live, status: { ...live.status, state: 'failed', fails } })
    vi.stubGlobal('fetch', async () => { throw new Error('offline') })
    const onItem = vi.fn()
    const at = (s: LiveState) => <Console view="home" item="GH-101" onItem={onItem} {...toLiveView(s, t + 1_000)} now={t} />
    const { container, rerender } = render(at(live))
    expect(container.querySelector('[data-panel]')).toBeTruthy()
    rerender(at(failed(1)))
    expect(container.querySelector('[data-link="stale"]')).toBeTruthy()
    expect(container.querySelector('[data-panel]')).toBeTruthy()
    rerender(at(failed(3)))
    expect(container.querySelector('[data-link="offline"]')).toBeTruthy()
    expect(container.querySelector('[data-panel]')).toBeTruthy()
    expect(container.querySelector('[data-row="GH-101"]')).toBeTruthy()
    expect(onItem).not.toHaveBeenCalledWith(null)
    rerender(at(live))
    expect(container.querySelector('[data-link="live"]')).toBeTruthy()
    expect(container.querySelector('[data-panel]')).toBeTruthy()
  })
})

describe('the sidebar and the Home addresses', () => {
  const offline = () => vi.stubGlobal('fetch', async () => { throw new Error('offline') })
  const menu = (c: HTMLElement) => [...c.querySelectorAll('nav.sb-nav a')].map(a => [a.getAttribute('href'), a.querySelector('.sb-lbl')?.textContent])

  it('shows the all-apps menu with Home first and Factory settings in the panel below', () => {
    offline()
    const { container } = render(<App />)
    expect(menu(container)).toEqual([['#apps', 'Home'], ['#inbox', 'Inbox'], ['#dashboard', 'Dashboard'], ['#runs', 'Runs']])
    expect(container.querySelector('[data-factory-panel] a[href="#settings"]')?.textContent).toBe('Factory settings')
  })

  it('every factory-wide screen opens from Factory settings and at its old address', async () => {
    offline()
    location.hash = '#settings'
    const { container } = render(<App />)
    const links = [...container.querySelectorAll<HTMLAnchorElement>('a[data-setting]')].map(a => [a.getAttribute('href')!, a.querySelector('span span')!.textContent])
    expect(links).toEqual([
      ['#agents', 'Agents'], ['#machines', 'Machines'], ['#context', 'Context'], ['#health', 'Health'], ['#config', 'Configuration'],
    ])
    for (const [hash, name] of links) {
      await act(async () => { location.hash = hash!; window.dispatchEvent(new HashChangeEvent('hashchange')) })
      expect(container.querySelector('h1')?.textContent).toBe(name)
    }
  })

  it('opening the console with no hash shows All apps', () => {
    offline()
    location.hash = ''
    const { container } = render(<App />)
    expect(container.querySelector('h1')?.textContent).toBe('All apps')
    expect(container.querySelector('nav.sb-nav a[aria-current="page"]')?.getAttribute('href')).toBe('#apps')
  })

  it.each(['#home', '#overview', '#inbox', '#work', '#needs', '#requests'])('opening %s shows the Requests page, at #inbox', hash => {
    offline()
    location.hash = hash
    const { container } = render(<App />)
    expect(container.querySelector('h1')?.textContent).toBe('Inbox')
    expect(container.querySelector('nav.sb-nav a[aria-current="page"]')?.getAttribute('href')).toBe('#inbox')
    expect(location.hash).toBe('#inbox')
    expect(resolveView(hash.slice(1))).toBe('home')
  })

  it('an old #apps/<name> link opens that app at #app/<name>/inbox; #results opens the Dashboard at #dashboard', () => {
    offline()
    location.hash = '#apps/billing-api'
    const first = render(<App />)
    expect(location.hash).toBe('#app/billing-api/inbox')
    expect(first.container.querySelector('[data-scope-trigger] .sb-lbl')?.textContent).toBe('billing-api')
    first.unmount()
    location.hash = '#results'
    render(<App />)
    expect(location.hash).toBe('#dashboard')
  })

  it('moving between hashes switches views, and the old ones come back to Home', async () => {
    offline()
    location.hash = '#health'
    const { container } = render(<App />)
    expect(container.querySelector('h1')?.textContent).toBe('Health')
    for (const hash of ['#work', '#needs']) {
      await act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent('hashchange')) })
      expect(container.querySelector('h1')?.textContent).toBe('Inbox')
    }
  })

  it('an item opened in an app scope keeps the scope in the address', async () => {
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? init.body : ''
      if (url === '/v1/status' && body.includes('"key"')) return new Response(JSON.stringify({ ...GH101, item }), { status: 200 })
      if (url === '/v1/status') return new Response(JSON.stringify({ kind: 'status', paused: false, items: [item] }), { status: 200 })
      if (url.endsWith('/explain.json')) return new Response('{"error":"not found"}', { status: 404 })
      return new Response('{}', { status: 200 })
    })
    location.hash = `#app/${item.app}/inbox`
    const { container } = render(<App />)
    await vi.waitFor(() => expect(container.querySelector('[data-row="GH-101"]')).toBeTruthy())
    await act(async () => { fireEvent.click(container.querySelector('[data-row="GH-101"]')!) })
    expect(location.hash).toBe(`#app/${item.app}/inbox/GH-101`)
  })

  it('the count on the Inbox entry equals the rows under Needs you and Blocked, budget lines and Failed left out', () => {
    // A request that waits on you counts too when needs-you has no row for it (here: it was refused a start).
    const extra = { ...SAMPLE.items[0], key: 'GH-99', plain: { text: 'Waiting: the factory is paused', who: 'owner' } }
    const badge = (d = SAMPLE) => {
      const { container } = render(<Console view="home" d={d} link="offline" ageMs={null} />)
      const badges = [...container.querySelectorAll('[data-needs-count]')]
      expect(badges.map(b => [b.closest('a')?.getAttribute('href'), b.getAttribute('title')])).toEqual([['#inbox', 'Needs you']])
      const counted = '[data-group="Needs you"] [data-row]:not([data-need="budget"]), [data-group="Blocked"] [data-row]'
      expect(container.querySelectorAll(counted)).toHaveLength(Number(badges[0].textContent))
      cleanup()
      return badges[0].textContent
    }
    const rows = SAMPLE.needs.filter(n => n.kind !== 'budget' && !FAILED_KINDS.has(n.kind)).length
    expect(badge()).toBe(String(rows))
    expect(badge({ ...SAMPLE, items: [...SAMPLE.items, extra] })).toBe(String(rows + 1))
  })

  it('the Inbox entry has no badge and a plain name when nothing needs you, also when collapsed', () => {
    const entry = (needs: typeof SAMPLE.needs) => {
      const { container } = render(<Console view="home" d={{ ...SAMPLE, items: [], needs }} link="offline" ageMs={null} />)
      const a = container.querySelector('nav.sb-nav a[href="#inbox"]')!
      const open = a.getAttribute('aria-label') ?? a.textContent
      fireEvent.click(container.querySelector('button.sb-toggle')!)
      const seen = [open, a.getAttribute('aria-label'), !!a.querySelector('[data-needs-count]')]
      cleanup()
      localStorage.clear()
      return seen
    }
    expect(entry([])).toEqual(['Inbox', 'Inbox', false])
    expect(entry(SAMPLE.needs.slice(0, 1))).toEqual(['Inbox, needs you: 1', 'Inbox, needs you: 1', true])
  })
})

describe('the Settings, Machines and Context screens only read', () => {
  it.each([
    ['#settings', ['POST /v1/operations {}'], '[data-st-row="restart"]'],
    ['#machines', ['POST /v1/machines {}', 'POST /v1/slots {}', 'POST /v1/vm/toolchains {}'], '[data-slot="1"]'],
    ['#context', ['GET /v1/items/GH-101/explain.json', 'POST /v1/learn/suggestions {}'], '[data-suggestion="asf-gui"]'],
  ])('%s calls only the allowed read-only routes', async (hash, own, shown) => {
    const seen: string[] = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? init.body : ''
      seen.push(`${method} ${url} ${body}`.trim())
      if (url === '/v1/status') return new Response(JSON.stringify({ kind: 'factory', paused: false, items: [item] }), { status: 200 })
      if (url === '/v1/slots') return new Response(JSON.stringify({ slots: [{ slot: 1, vm: 'ok', toolchains: [], login: 'ok', liveStep: null }] }), { status: 200 })
      if (url === '/v1/vm/toolchains') return new Response(JSON.stringify({ appliedCommit: null, apps: [], check: null }), { status: 200 })
      if (url === '/v1/learn/suggestions') return new Response(JSON.stringify({ suggestions: [{
        app: 'asf-gui', route: 'direct', accepted: 3, days: 30,
        rule: { app: 'asf-gui', routes: ['direct'], requesters: ['owner'], expires: '2027-01-01' }, snippet: 'x',
      }] }), { status: 200 })
      if (url.endsWith('/explain.json')) return new Response('{"error":"not found"}', { status: 404 })
      if (url === '/_console.json') return new Response('{"apiPort":7461}', { status: 200 })
      return new Response('{}', { status: 200 })
    })
    location.hash = hash
    const { container } = render(<App />)
    await vi.waitFor(() => expect(container.querySelector(shown)).toBeTruthy())
    if (hash === '#context') await vi.waitFor(() => expect(seen).toContain('GET /v1/items/GH-101/explain.json'))
    if (hash === '#settings') await vi.waitFor(() => expect(seen).toContain('POST /v1/operations {}'))

    // The sidebar's slot count is read on every screen once the factory answers (the Machines screen reads it too).
    await vi.waitFor(() => expect(seen).toContain('POST /v1/slots {}'))
    const v1 = [...new Set(seen.filter(s => s.includes(' /v1')))].sort()
    expect(v1).toEqual([...new Set([...own, 'POST /v1/config {}', 'POST /v1/needs-you {}', 'POST /v1/slots {}', 'POST /v1/status {}'])].sort())
    expect(seen.filter(s => !s.includes(' /v1'))).toEqual(['GET /_console.json', 'GET /_console/session'])
  })
})

describe('Context explain reads', () => {
  it('reads an item again when the item order changes while its explain read is pending', async () => {
    const calls: string[] = []
    let first = true
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      calls.push(url)
      if (url === '/v1/items/GH-101/explain.json' && first) {
        first = false
        // Never answers; only the abort ends it.
        return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
      }
      if (url === '/v1/items/GH-101/explain.json') return Promise.resolve(new Response(JSON.stringify({ doc: { title: 'Token flow' } }), { status: 200 }))
      return Promise.resolve(new Response('{"error":"not found"}', { status: 404 }))
    })
    const base: Item = {
      key: 'GH-101', title: 'Item', state: 'triaged', run: null, route: null, agent: null, pr: null, tier: null, wait: null,
      updated: '', steps: null, app: 'asf-gui', updatedAt: '2026-12-01T00:00:00Z',
    }
    const a: Item = base
    const b: Item = { ...base, key: 'GH-102', updatedAt: '2026-12-02T00:00:00Z' }
    function Screen({ items }: { items: Item[] }) {
      const { context } = useScreenReads('context', 'live', items)
      return <Context items={items} reads={context} live />
    }
    const { container, rerender } = render(<Screen items={[a, b]} />)
    await vi.waitFor(() => expect(container.querySelector('[data-loading="explain"]')?.textContent).toContain('Checking 1 item for a diagram'))

    // A status refresh reorders the items while GH-101's read is still pending.
    await act(async () => { rerender(<Screen items={[a, { ...b, updatedAt: '2026-11-01T00:00:00Z' }]} />) })
    await vi.waitFor(() => expect(container.querySelector('[data-explain="GH-101"]')?.textContent).toContain('Token flow'))
    expect(container.querySelector('[data-loading="explain"]')).toBeNull()
    expect(calls.filter(c => c.includes('GH-101'))).toHaveLength(2)
    expect(calls.filter(c => c.includes('GH-102'))).toHaveLength(1)
  })
})

describe('the narrow-screen drawer', () => {
  const offline = () => vi.stubGlobal('fetch', async () => { throw new Error('offline') })
  const narrowScreen = () => vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 1023px)', media: q, addEventListener() {}, removeEventListener() {} }))
  const openDrawer = (c: HTMLElement) => act(() => { fireEvent.click(c.querySelector<HTMLButtonElement>('button[aria-label="Open navigation"]')!) })
  afterEach(() => { localStorage.clear(); document.body.style.overflow = '' })

  it('below 1024 px a labelled menu button opens the sidebar as a drawer; Escape closes it and returns focus', () => {
    offline()
    localStorage.setItem('asf-console.rail', 'collapsed')
    narrowScreen()
    const { container } = render(<App />)
    const menu = container.querySelector<HTMLButtonElement>('button[aria-label="Open navigation"]')!
    expect(menu).toBeTruthy()
    expect(menu.getAttribute('aria-controls')).toBe('rail')
    expect(menu.getAttribute('aria-expanded')).toBe('false')
    const rail = container.querySelector('#rail')!
    expect(rail.getAttribute('data-drawer')).toBe('closed')
    expect(rail.hasAttribute('inert')).toBe(true)
    // The saved collapse state does not apply to the drawer, and there is no collapse toggle in it.
    expect(container.querySelector('.shell')?.getAttribute('data-rail')).toBe('expanded')
    expect(container.querySelector('.sb-toggle')).toBeNull()

    act(() => { menu.focus(); fireEvent.click(menu) })
    expect(menu.getAttribute('aria-expanded')).toBe('true')
    expect(rail.getAttribute('data-drawer')).toBe('open')
    expect(rail.hasAttribute('inert')).toBe(false)
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Close navigation')

    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(menu.getAttribute('aria-expanded')).toBe('false')
    expect(rail.getAttribute('data-drawer')).toBe('closed')
    expect(document.activeElement).toBe(menu)
    expect(localStorage.getItem('asf-console.rail')).toBe('collapsed')

    // Ctrl+B opens it at this width; a click on the scrim or a menu entry closes it.
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true })) })
    expect(rail.getAttribute('data-drawer')).toBe('open')
    act(() => { fireEvent.click(container.querySelector('.scrim')!) })
    expect(rail.getAttribute('data-drawer')).toBe('closed')
    act(() => { fireEvent.click(menu) })
    act(() => { fireEvent.click(container.querySelector('nav.sb-nav a[href="#dashboard"]')!) })
    expect(rail.getAttribute('data-drawer')).toBe('closed')
    expect(document.activeElement).toBe(menu)
  })

  it('Escape in the open scope menu closes only the menu; a second Escape closes the drawer', async () => {
    narrowScreen()
    const { container } = render(<Console view="home" d={SAMPLE} link="offline" ageMs={null} />)
    openDrawer(container)
    const rail = container.querySelector('#rail')!
    const trigger = container.querySelector<HTMLButtonElement>('[data-scope-trigger]')!
    await act(async () => { fireEvent.click(trigger) })
    const menu = document.querySelector<HTMLElement>('[data-scope-menu]')!
    expect(menu).toBeTruthy()
    // Tab inside the portalled menu is the menu's own: the drawer's trap does not pull focus back into the sidebar.
    const search = menu.querySelector<HTMLElement>('[data-scope-search]')!
    act(() => { search.focus() })
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    act(() => { search.dispatchEvent(tab) })
    expect(tab.defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(search)
    await act(async () => { fireEvent.keyDown(document.activeElement!, { key: 'Escape' }) })
    expect(document.querySelector('[data-scope-menu]')).toBeNull()
    expect(rail.getAttribute('data-drawer')).toBe('open')
    await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
    expect(rail.getAttribute('data-drawer')).toBe('closed')
  })

  it('picking an entry in the scope menu closes the drawer too', async () => {
    narrowScreen()
    const { container } = render(<Console view="home" d={SAMPLE} link="offline" ageMs={null} />)
    const rail = container.querySelector('#rail')!
    for (const pick of ['[data-scope-add]', '[data-scope="all"]']) {
      openDrawer(container)
      expect(rail.getAttribute('data-drawer')).toBe('open')
      await act(async () => { fireEvent.click(container.querySelector<HTMLButtonElement>('[data-scope-trigger]')!) })
      await act(async () => { fireEvent.click(document.querySelector(`[data-scope-menu] ${pick}`)!) })
      expect(document.querySelector('[data-scope-menu]')).toBeNull()
      expect(rail.getAttribute('data-drawer')).toBe('closed')
      expect(container.querySelector('.main')?.hasAttribute('inert')).toBe(false)
    }
  })

  it('while the drawer is open the main content is inert and Tab cycles only over drawer elements', () => {
    narrowScreen()
    const { container } = render(<Console view="home" d={{ ...SAMPLE, versions: [] }} link="offline" ageMs={null} />)
    const main = container.querySelector('.main')!
    expect(main.hasAttribute('inert')).toBe(false)
    openDrawer(container)
    expect(main.hasAttribute('inert')).toBe(true)
    const close = container.querySelector<HTMLButtonElement>('button[aria-label="Close navigation"]')!
    const theme = container.querySelector<HTMLButtonElement>('[data-theme-button]')!
    act(() => { close.focus() })
    act(() => { fireEvent.keyDown(close, { key: 'Tab', shiftKey: true }) })
    // The theme button is the drawer's last tabbable element (nobody is signed in, so no person row).
    expect(document.activeElement).toBe(theme)
    act(() => { fireEvent.keyDown(theme, { key: 'Tab' }) })
    expect(document.activeElement).toBe(close)
    act(() => { fireEvent.click(close) })
    expect(main.hasAttribute('inert')).toBe(false)
  })

  it('the open drawer locks the page scroll; closing or unmounting restores it', () => {
    narrowScreen()
    document.body.style.overflow = 'scroll'
    const { container, unmount } = render(<Console view="home" d={SAMPLE} link="offline" ageMs={null} />)
    expect(document.body.style.overflow).toBe('scroll')
    openDrawer(container)
    expect(document.body.style.overflow).toBe('hidden')
    act(() => { fireEvent.click(container.querySelector('.scrim')!) })
    expect(document.body.style.overflow).toBe('scroll')
    openDrawer(container)
    expect(document.body.style.overflow).toBe('hidden')
    unmount()
    expect(document.body.style.overflow).toBe('scroll')
  })
})

describe('the header', () => {
  it('has the page title, the health pill with the link state, Sync and New request, and no theme control', () => {
    const { container } = render(<Console view="dashboard" d={SAMPLE} link="offline" ageMs={null} remoteEmail="owner@example.test" />)
    const strip = container.querySelector('header.strip')!
    expect(strip.querySelector('.crumbs')?.textContent).toBe('Dashboard · all apps')
    expect(strip.querySelector('[data-link="offline"]')?.textContent).toBe('Offline')
    expect([...strip.querySelectorAll(':scope > button')].map(b => b.textContent)).toEqual(['Sync', 'New request'])
    expect(strip.querySelector('[data-theme-button]')).toBeNull()
    expect(container.querySelectorAll('[data-theme-button]')).toHaveLength(1)
    expect(container.querySelector('aside [data-theme-button]')).toBeTruthy()
  })

  it('in the collapsed sidebar the remote person is a labelled row with a tooltip', () => {
    localStorage.setItem('asf-console.rail', 'collapsed')
    const { container } = render(<Console view="home" d={SAMPLE} link="offline" ageMs={null} remoteEmail="owner@example.test" />)
    const me = container.querySelector<HTMLElement>('[data-person="remote"]')!
    expect(me.getAttribute('aria-label')).toBe('owner@example.test · Signed in remotely · read-only')
    expect(me.getAttribute('role')).toBe('img')
    expect(me.querySelector('.sb-av')?.textContent).toBe('OW')
    fireEvent.mouseEnter(me)
    expect(me.querySelector('[role="tooltip"]')?.textContent).toBe('owner@example.test · Signed in remotely · read-only')
    // Versions are in the health pill's detail, never in the rail.
    expect(container.querySelector('aside [data-versions]')).toBeNull()
    // The Local mode dot takes focus and has the same tooltip as the other rail entries.
    const mode = container.querySelector<HTMLElement>('aside [data-local-mode]')!
    expect(mode.tabIndex).toBe(0)
    fireEvent.focus(mode)
    expect(mode.querySelector('[role="tooltip"]')?.textContent).toBe('Local mode')
    localStorage.clear()
  })
})

describe('/v1/digest is read only where it is shown', () => {
  const record = (seen: string[]) => vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? init.body : ''
    seen.push(`${init?.method ?? 'GET'} ${url} ${body}`.trim())
    if (url === '/v1/status' && !body.includes('"key"')) return new Response(JSON.stringify({ kind: 'status', paused: false, items: [item] }), { status: 200 })
    if (url === '/v1/digest') return new Response(JSON.stringify({ heartbeat: [] }), { status: 200 })
    if (url.endsWith('/explain.json')) return new Response('{"error":"not found"}', { status: 404 })
    return new Response('{}', { status: 200 })
  })

  it.each(['#inbox', '#runs'])('%s never reads the digest', async hash => {
    const seen: string[] = []
    record(seen)
    location.hash = hash
    render(<App />)
    await vi.waitFor(() => expect(seen).toContain('POST /v1/needs-you {}'))
    await vi.waitFor(() => expect(seen).toContain('POST /v1/slots {}'))
    expect(seen.filter(s => s.includes('/v1/digest'))).toEqual([])
  })

  it('the Dashboard reads the current week once, by its week, and never with an empty body', async () => {
    const seen: string[] = []
    record(seen)
    location.hash = '#dashboard'
    render(<App />)
    const digests = () => seen.filter(s => s.startsWith('POST /v1/digest'))
    // The default period is 12 weeks: each is read once.
    await vi.waitFor(() => expect(digests()).toHaveLength(12))
    // Let any late read land before counting.
    await act(async () => { await new Promise(r => setTimeout(r, 100)) })
    expect(digests()).toHaveLength(12)
    const current = `POST /v1/digest {"week":"${currentWeekOf(Date.now())}"}`
    expect(digests().filter(s => s === current)).toHaveLength(1)
    expect(digests()).not.toContain('POST /v1/digest {}')
    expect(new Set(digests()).size).toBe(12)
  })
})
