// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App, { Console } from './App.tsx'
import { SAMPLE } from './data.ts'
import { Context } from './components/Context.tsx'
import type { Item } from './data.ts'
import { useScreenReads } from './useScreenReads.ts'
import { GH101 } from './fixtures.ts'
import { resolveView } from './nav.ts'
import { toLiveView, type LiveState } from './live.ts'
import type { StatusResponse } from './api.ts'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); location.hash = '' })

// A live triaged item: no run, no wait kind; it waits on your accept.
const item = { ...GH101.item, updatedAt: new Date().toISOString() }

describe('the console is read-only', () => {
  it('home and an opened panel only read: four POST reads, POST /v1/status with a key, GET explain.json, GET /_console/session', async () => {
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
      'POST /v1/config {}', 'POST /v1/digest {}', 'POST /v1/needs-you {}',
      'POST /v1/status {"key":"GH-101"}', 'POST /v1/status {}',
    ])
    // The console asks its server once, at start, whether deciding here is possible; this one says nothing, so it stays read-only.
    expect(seen.filter(s => !s.includes(' /v1'))).toEqual(['GET /_console.json', 'GET /_console/session'])
    expect(container.querySelector('[data-sign-in], [data-decision-panel]')).toBeNull()
    expect(container.querySelector('.strip .ro')?.textContent).toBe('read-only')
    expect(container.querySelector('.lede')?.textContent).toContain('The console is read-only')
  })

  it('signed in on this computer, no part of the page says the console is read-only', async () => {
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? init.body : ''
      if (url === '/_console/session') return new Response(JSON.stringify({ decide: 'signed-in', expiresAt: new Date(Date.now() + 3_600_000).toISOString() }), { status: 200 })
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
    const live: LiveState = { status: { ...ok, data: status }, 'needs-you': ok as never, config: ok as never, digest: ok as never }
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
    const live: LiveState = { status: { ...ok, data: status }, 'needs-you': ok as never, config: ok as never, digest: ok as never }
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

describe('the rail and the Home addresses', () => {
  const offline = () => vi.stubGlobal('fetch', async () => { throw new Error('offline') })
  const rail = (c: HTMLElement) => [...c.querySelectorAll('nav.nav a')].map(a => [a.getAttribute('href'), a.querySelector('.lbl')?.textContent])

  it('shows the rail with All apps first and no entry for the old screens', () => {
    offline()
    const { container } = render(<App />)
    expect(rail(container)).toEqual([['#apps', 'All apps'], ['#home', 'Requests'], ['#dashboard', 'Results'], ['#settings', 'Settings']])
  })

  it('every old screen opens from Settings and at its old address', async () => {
    offline()
    location.hash = '#settings'
    const { container } = render(<App />)
    const links = [...container.querySelectorAll<HTMLAnchorElement>('a[data-setting]')].map(a => [a.getAttribute('href')!, a.querySelector('span span')!.textContent])
    expect(links).toEqual([
      ['#agents', 'Agents'], ['#runs', 'Runs'], ['#machines', 'Machines'], ['#context', 'Context'], ['#health', 'Health'], ['#config', 'Configuration'],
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
    expect(container.querySelector('nav.nav a[aria-current="page"]')?.getAttribute('href')).toBe('#apps')
  })

  it.each(['#home', '#overview', '#inbox', '#work', '#needs'])('opening %s shows the Requests page', hash => {
    offline()
    location.hash = hash
    const { container } = render(<App />)
    expect(container.querySelector('h1')?.textContent).toBe('Requests')
    expect(container.querySelector('nav.nav a[aria-current="page"]')?.getAttribute('href')).toBe('#home')
    expect(resolveView(hash.slice(1))).toBe('home')
  })

  it('moving between hashes switches views, and the old ones come back to Home', async () => {
    offline()
    location.hash = '#health'
    const { container } = render(<App />)
    expect(container.querySelector('h1')?.textContent).toBe('Health')
    for (const hash of ['#work', '#needs']) {
      await act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent('hashchange')) })
      expect(container.querySelector('h1')?.textContent).toBe('Requests')
    }
  })

  it('the count on the Requests rail entry equals the rows under Needs you', () => {
    // A request that waits on you counts too when needs-you has no row for it (here: it was refused a start).
    const extra = { ...SAMPLE.items[0], key: 'GH-99', plain: { text: 'Waiting: the factory is paused', who: 'owner' } }
    const badge = (d = SAMPLE) => {
      const { container } = render(<Console view="home" d={d} link="offline" ageMs={null} />)
      const badges = [...container.querySelectorAll('[data-needs-count]')]
      expect(badges.map(b => [b.closest('a')?.getAttribute('href'), b.getAttribute('title')])).toEqual([['#home', 'Needs you']])
      expect(container.querySelectorAll('[data-group="Needs you"] [data-row]')).toHaveLength(Number(badges[0].textContent))
      cleanup()
      return badges[0].textContent
    }
    expect(badge()).toBe(String(SAMPLE.needs.length))
    expect(badge({ ...SAMPLE, items: [...SAMPLE.items, extra] })).toBe(String(SAMPLE.needs.length + 1))
  })

  it('the Requests rail entry has no badge and a plain name when nothing needs you, also when collapsed', () => {
    const entry = (needs: typeof SAMPLE.needs) => {
      const { container } = render(<Console view="home" d={{ ...SAMPLE, items: [], needs }} link="offline" ageMs={null} />)
      const a = container.querySelector('nav.nav a[href="#home"]')!
      const open = a.getAttribute('aria-label') ?? a.textContent
      fireEvent.click(container.querySelector('button.rail-toggle')!)
      const seen = [open, a.getAttribute('aria-label'), !!a.querySelector('[data-needs-count]')]
      cleanup()
      localStorage.clear()
      return seen
    }
    expect(entry([])).toEqual(['Requests', 'Requests', false])
    expect(entry(SAMPLE.needs.slice(0, 1))).toEqual(['Requests, needs you: 1', 'Requests, needs you: 1', true])
  })
})

describe('the Settings, Machines and Context screens only read', () => {
  it.each([
    ['#settings', [], '[data-setting="runs"]'],
    ['#machines', ['POST /v1/slots {}', 'POST /v1/vm/toolchains {}'], '[data-slot="1"]'],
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

    const v1 = [...new Set(seen.filter(s => s.includes(' /v1')))].sort()
    expect(v1).toEqual([...own, 'POST /v1/config {}', 'POST /v1/digest {}', 'POST /v1/needs-you {}', 'POST /v1/status {}'].sort())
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
      return <Context config={null} items={items} reads={context} live />
    }
    const { container, rerender } = render(<Screen items={[a, b]} />)
    await vi.waitFor(() => expect(container.querySelector('[data-loading="explain"]')?.textContent).toContain('Checking 1 items'))

    // A status refresh reorders the items while GH-101's read is still pending.
    await act(async () => { rerender(<Screen items={[a, { ...b, updatedAt: '2026-11-01T00:00:00Z' }]} />) })
    await vi.waitFor(() => expect(container.querySelector('[data-explain="GH-101"]')?.textContent).toContain('Token flow'))
    expect(container.querySelector('[data-loading="explain"]')).toBeNull()
    expect(calls.filter(c => c.includes('GH-101'))).toHaveLength(2)
    expect(calls.filter(c => c.includes('GH-102'))).toHaveLength(1)
  })
})

describe('collapsed rail tooltips and the narrow-screen drawer', () => {
  const offline = () => vi.stubGlobal('fetch', async () => { throw new Error('offline') })
  afterEach(() => localStorage.clear())

  it('when collapsed, focusing a nav link shows a tooltip with its name, and Escape hides it', () => {
    offline()
    localStorage.setItem('asf-console.rail', 'collapsed')
    const { container } = render(<App />)
    expect(container.querySelector('.shell')?.getAttribute('data-rail')).toBe('collapsed')
    const results = container.querySelector<HTMLAnchorElement>('nav.nav a[href="#dashboard"]')!
    expect(results.getAttribute('aria-label')).toBe('Results')
    expect(container.querySelector('[role="tooltip"]')).toBeNull()
    act(() => { results.focus() })
    const tip = container.querySelector('[role="tooltip"]')!
    expect(tip.textContent).toBe('Results')
    expect(results.contains(tip)).toBe(true)
    fireEvent.keyDown(results, { key: 'Escape' })
    expect(container.querySelector('[role="tooltip"]')).toBeNull()
    fireEvent.mouseEnter(container.querySelector('nav.nav a[href="#settings"]')!)
    expect(container.querySelector('[role="tooltip"]')?.textContent).toBe('Settings')
  })

  it('when collapsed, focusing the theme menu trigger shows a Theme tooltip', () => {
    offline()
    localStorage.setItem('asf-console.rail', 'collapsed')
    const { container } = render(<App />)
    const trigger = container.querySelector<HTMLButtonElement>('.rail-theme button')!
    act(() => { trigger.focus() })
    expect(container.querySelector('.rail-theme [role="tooltip"]')?.textContent).toBe('Theme')
  })

  it('shows no tooltip while expanded', () => {
    offline()
    const { container } = render(<App />)
    const results = container.querySelector<HTMLAnchorElement>('nav.nav a[href="#dashboard"]')!
    act(() => { results.focus() })
    expect(container.querySelector('[role="tooltip"]')).toBeNull()
    expect(results.hasAttribute('aria-label')).toBe(false)
  })

  it('below 1024 px a labelled menu button opens the rail as a drawer; Escape closes it and returns focus', () => {
    offline()
    localStorage.setItem('asf-console.rail', 'collapsed')
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 1023px)', media: q, addEventListener() {}, removeEventListener() {} }))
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
    expect(container.querySelector('.rail-toggle')).toBeNull()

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

    // Ctrl+B opens it at this width; a click on the scrim or a nav link closes it.
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true })) })
    expect(rail.getAttribute('data-drawer')).toBe('open')
    act(() => { fireEvent.click(container.querySelector('.scrim')!) })
    expect(rail.getAttribute('data-drawer')).toBe('closed')
    act(() => { fireEvent.click(menu) })
    act(() => { fireEvent.click(container.querySelector('nav.nav a[href="#dashboard"]')!) })
    expect(rail.getAttribute('data-drawer')).toBe('closed')
    expect(document.activeElement).toBe(menu)
  })
})

describe('the theme control', () => {
  it('the strip has no Theme button; the rail footer has the theme menu above the versions', () => {
    const { container } = render(<Console view="home" d={SAMPLE} link="offline" ageMs={null} remoteEmail="owner@example.test" />)
    const strip = container.querySelector('header.strip')!
    expect([...strip.querySelectorAll('button')].map(b => b.textContent)).not.toContain('Theme')
    expect(strip.querySelector('[data-theme-menu]')).toBeNull()
    const rail = container.querySelector('aside.rail')!
    const menus = container.querySelectorAll('[data-theme-menu]')
    expect(menus.length).toBe(1)
    expect(rail.contains(menus[0])).toBe(true)
    const order = [...rail.children].map(el => el.className)
    // The collapse toggle stays at the very bottom of the rail, under the footer.
    expect(order.slice(-4)).toEqual(['rail-theme', 'rail-signed-in', 'rail-foot', 'rail-btn rail-toggle'])
    expect(menus[0].querySelector('button')?.getAttribute('aria-label')).toMatch(/^Theme: (Light|Dark|System)$/)
  })

  it('the menu stays when the API reports no versions', () => {
    const { container } = render(<Console view="home" d={{ ...SAMPLE, versions: [] }} link="offline" ageMs={null} />)
    expect(container.querySelector('.rail-foot')).toBeNull()
    expect(container.querySelector('aside.rail [data-theme-menu]')).toBeTruthy()
  })
})

describe('rail keyboard, focus and accessibility (drawer and collapsed rail)', () => {
  const narrowScreen = () => vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 1023px)', media: q, addEventListener() {}, removeEventListener() {} }))
  const openDrawer = (c: HTMLElement) => act(() => { fireEvent.click(c.querySelector<HTMLButtonElement>('button[aria-label="Open navigation"]')!) })
  afterEach(() => { localStorage.clear(); document.body.style.overflow = '' })

  it('Escape in the open theme menu closes only the menu; a second Escape closes the drawer', () => {
    narrowScreen()
    const { container } = render(<Console view="home" d={SAMPLE} link="offline" ageMs={null} />)
    openDrawer(container)
    const rail = container.querySelector('#rail')!
    const trigger = container.querySelector<HTMLButtonElement>('.rail-theme .theme-trigger')!
    act(() => { fireEvent.click(trigger) })
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    const item = container.querySelector<HTMLElement>('[role="menuitemradio"][tabindex="0"]')!
    expect(document.activeElement).toBe(item)
    act(() => { fireEvent.keyDown(item, { key: 'Escape' }) })
    expect(container.querySelector('[role="menu"]')).toBeNull()
    expect(rail.getAttribute('data-drawer')).toBe('open')
    expect(document.activeElement).toBe(trigger)
    act(() => { fireEvent.keyDown(trigger, { key: 'Escape' }) })
    expect(rail.getAttribute('data-drawer')).toBe('closed')
  })

  it('in the collapsed rail the signed-in and version icons are labelled images, out of the tab order', () => {
    localStorage.setItem('asf-console.rail', 'collapsed')
    const versions = [{ label: 'harness', text: 'claude-code 2.1.336', title: 'Harness claude-code 2.1.336' }]
    const { container } = render(<Console view="home" d={{ ...SAMPLE, versions }} link="offline" ageMs={null} remoteEmail="owner@example.test" />)
    const signedIn = container.querySelector<HTMLElement>('.rail-signed-in .rail-icon')!
    const version = container.querySelector<HTMLElement>('.rail-foot .rail-icon')!
    for (const [el, name] of [[signedIn, 'Signed in as owner@example.test'], [version, 'Harness claude-code 2.1.336']] as const) {
      expect(el.tagName).toBe('SPAN')
      expect(el.getAttribute('role')).toBe('img')
      expect(el.getAttribute('aria-label')).toBe(name)
      expect(el.hasAttribute('tabindex')).toBe(false)
      expect(el.tabIndex).toBe(-1)
    }
    // A mouse still shows their tooltip.
    fireEvent.mouseEnter(signedIn)
    expect(signedIn.querySelector('[role="tooltip"]')?.textContent).toBe('owner@example.test')
  })

  it('while the drawer is open the main content is inert and Tab cycles only over drawer elements, skipping tabindex=-1', () => {
    narrowScreen()
    localStorage.setItem('asf-console.theme', 'light')
    const { container } = render(<Console view="home" d={{ ...SAMPLE, versions: [] }} link="offline" ageMs={null} />)
    const main = container.querySelector('.main')!
    expect(main.hasAttribute('inert')).toBe(false)
    openDrawer(container)
    expect(main.hasAttribute('inert')).toBe(true)
    const close = container.querySelector<HTMLButtonElement>('button[aria-label="Close navigation"]')!
    // Open the theme menu: its other options carry tabindex=-1 and are the drawer's last buttons.
    act(() => { fireEvent.click(container.querySelector<HTMLButtonElement>('.rail-theme .theme-trigger')!) })
    const options = [...container.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
    expect(options.map(o => o.getAttribute('tabindex'))).toEqual(['0', '-1', '-1'])
    act(() => { close.focus() })
    act(() => { fireEvent.keyDown(close, { key: 'Tab', shiftKey: true }) })
    expect(document.activeElement).toBe(options[0])
    act(() => { fireEvent.keyDown(options[0], { key: 'Tab' }) })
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

  it('the Theme tooltip is hidden while its menu is open', () => {
    localStorage.setItem('asf-console.rail', 'collapsed')
    const { container } = render(<Console view="home" d={SAMPLE} link="offline" ageMs={null} />)
    const trigger = container.querySelector<HTMLButtonElement>('.rail-theme .theme-trigger')!
    act(() => { trigger.focus() })
    expect(container.querySelector('.rail-theme [role="tooltip"]')?.textContent).toBe('Theme')
    act(() => { fireEvent.click(trigger) })
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    fireEvent.mouseEnter(container.querySelector('.rail-theme')!)
    expect(container.querySelector('.rail-theme [role="tooltip"]')).toBeNull()
    act(() => { fireEvent.keyDown(document.activeElement!, { key: 'Escape' }) })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    // Escape also hides the tooltip; once the menu is closed, hovering shows it again.
    fireEvent.mouseEnter(container.querySelector('.rail-theme')!)
    expect(container.querySelector('.rail-theme [role="tooltip"]')?.textContent).toBe('Theme')
  })
})
