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

afterEach(() => { cleanup(); vi.unstubAllGlobals(); location.hash = '' })

// A live triaged item: no run, no wait kind; it waits on your accept.
const item = { ...GH101.item, updatedAt: new Date().toISOString() }

describe('the console is read-only', () => {
  it('home and an opened panel only read: four POST reads, POST /v1/status with a key, GET explain.json', async () => {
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
    expect(seen.filter(s => !s.includes(' /v1'))).toEqual(['GET /_console.json'])
  })
})

describe('the rail and the Home addresses', () => {
  const offline = () => vi.stubGlobal('fetch', async () => { throw new Error('offline') })
  const rail = (c: HTMLElement) => [...c.querySelectorAll('nav.nav a')].map(a => [a.getAttribute('href'), a.querySelector('.lbl')?.textContent])

  it('shows the rail with Home first and no Work, Needs you, Overview or Inbox entries', () => {
    offline()
    const { container } = render(<App />)
    expect(rail(container)).toEqual([
      ['#home', 'Home'], ['#dashboard', 'Dashboard'], ['#agents', 'Agents'], ['#runs', 'Runs'],
      ['#machines', 'Machines'], ['#context', 'Context'], ['#health', 'Health'], ['#config', 'Configuration'],
    ])
    for (const gone of ['Work', 'Needs you', 'Overview', 'Inbox']) expect(rail(container).map(([, l]) => l)).not.toContain(gone)
  })

  it.each(['#home', '#overview', '#inbox', '#work', '#needs', ''])('opening %s shows the Home view', hash => {
    offline()
    location.hash = hash
    const { container } = render(<App />)
    expect(container.querySelector('h1')?.textContent).toBe('Home')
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
      expect(container.querySelector('h1')?.textContent).toBe('Home')
    }
  })

  it('the needs-you count badge is on the Home rail entry and on Waiting on you, and equals the needs-you rows', () => {
    offline()
    const { container } = render(<App />)
    const badges = [...container.querySelectorAll('[data-needs-count]')]
    expect(badges.map(b => b.closest('a')?.getAttribute('href') ?? b.closest('[data-chip]')?.getAttribute('data-chip'))).toEqual(['#home', 'Waiting on you'])
    for (const b of badges) expect(b.textContent).toBe(String(SAMPLE.needs.length))
    expect(container.querySelectorAll('[data-need-row]')).toHaveLength(SAMPLE.needs.length)
  })
})

describe('the Machines and Context screens only read', () => {
  it.each([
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
    expect(seen.filter(s => !s.includes(' /v1'))).toEqual(['GET /_console.json'])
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
    const runs = container.querySelector<HTMLAnchorElement>('nav.nav a[href="#runs"]')!
    expect(runs.getAttribute('aria-label')).toBe('Runs')
    expect(container.querySelector('[role="tooltip"]')).toBeNull()
    act(() => { runs.focus() })
    const tip = container.querySelector('[role="tooltip"]')!
    expect(tip.textContent).toBe('Runs')
    expect(runs.contains(tip)).toBe(true)
    fireEvent.keyDown(runs, { key: 'Escape' })
    expect(container.querySelector('[role="tooltip"]')).toBeNull()
    fireEvent.mouseEnter(container.querySelector('nav.nav a[href="#agents"]')!)
    expect(container.querySelector('[role="tooltip"]')?.textContent).toBe('Agents')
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
    const runs = container.querySelector<HTMLAnchorElement>('nav.nav a[href="#runs"]')!
    act(() => { runs.focus() })
    expect(container.querySelector('[role="tooltip"]')).toBeNull()
    expect(runs.hasAttribute('aria-label')).toBe(false)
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
    act(() => { fireEvent.click(container.querySelector('nav.nav a[href="#runs"]')!) })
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
