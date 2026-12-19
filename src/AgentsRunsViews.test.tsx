// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { GH102 } from './fixtures.ts'
import { LIVE_CONFIG, LIVE_NEEDS, LIVE_STATUS } from './fixtures/v1-live.ts'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); location.hash = '' })

describe('Runs opens a run on its own page', () => {
  it('clicking a run goes to #runs/<KEY> and reads only POST /v1/status with its key and GET its explain.json', async () => {
    const seen: string[] = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? init.body : ''
      seen.push(`${method} ${url} ${body}`.trim())
      if (url === '/v1/status' && body.includes('"key"')) return new Response(JSON.stringify(GH102), { status: 200 })
      if (url === '/v1/status') return new Response(JSON.stringify(LIVE_STATUS), { status: 200 })
      if (url === '/v1/config') return new Response(JSON.stringify(LIVE_CONFIG), { status: 200 })
      if (url === '/v1/needs-you') return new Response(JSON.stringify(LIVE_NEEDS), { status: 200 })
      if (url.endsWith('/explain.json')) return new Response('{"error":"not found"}', { status: 404 })
      if (url === '/_console.json') return new Response('{"apiPort":7461}', { status: 200 })
      return new Response('{}', { status: 200 })
    })
    location.hash = '#runs'
    const { container } = render(<App />)
    await vi.waitFor(() => expect(container.querySelector('[data-row="GH-102"]')).toBeTruthy())
    expect(container.querySelector('[data-panel]')).toBeNull()
    await act(async () => { fireEvent.click(container.querySelector('[data-row="GH-102"]')!) })
    expect(location.hash).toBe('#runs/GH-102')
    await act(async () => { window.dispatchEvent(new HashChangeEvent('hashchange')) })
    await vi.waitFor(() => expect(container.querySelector('[data-run-detail="GH-102"] [data-timeline]')).toBeTruthy())
    expect(container.querySelector('[data-panel]')).toBeNull()
    expect(container.querySelector('[data-runs-table]')).toBeNull()

    const v1 = [...new Set(seen.filter(s => s.includes(' /v1')))].sort()
    expect(v1).toEqual([
      'GET /v1/items/GH-102/explain.json',
      'POST /v1/config {}',
      // Finished runs: every history state.
      'POST /v1/history {"states":["merged","taken-back","cancelled","expired","failed"],"limit":50}',
      'POST /v1/needs-you {}',
      // The sidebar's slot count (This factory panel), read on every screen.
      'POST /v1/slots {}', 'POST /v1/status {"key":"GH-102"}', 'POST /v1/status {}',
    ])
  })
})

describe('item deep links (#<screen>/<KEY>)', () => {
  const stub = () => vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? init.body : ''
    if (url === '/v1/status' && body.includes('"key"')) return new Response(JSON.stringify(GH102), { status: 200 })
    if (url === '/v1/status') return new Response(JSON.stringify(LIVE_STATUS), { status: 200 })
    if (url === '/v1/config') return new Response(JSON.stringify(LIVE_CONFIG), { status: 200 })
    if (url === '/v1/needs-you') return new Response(JSON.stringify(LIVE_NEEDS), { status: 200 })
    if (url.endsWith('/explain.json')) return new Response('{"error":"not found"}', { status: 404 })
    if (url === '/_console.json') return new Response('{"apiPort":7461}', { status: 200 })
    return new Response('{}', { status: 200 })
  })
  const go = async (hash: string) => { await act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent('hashchange')) }) }
  const expandBtn = (c: HTMLElement) => c.querySelector('[data-panel-expand]')!
  const kept = (screen: string) => screen === 'home' ? 'inbox' : screen

  it('#runs/<KEY> and #app/<app>/runs/<KEY> open the run-detail page; another link shows that run; Back shows the table', async () => {
    stub()
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    location.hash = '#runs/GH-102'
    const { container } = render(<App />)
    await vi.waitFor(() => expect(container.querySelector('[data-run-detail="GH-102"] [data-f="title"]')).toBeTruthy())
    expect(container.querySelector('[data-panel]')).toBeNull()
    expect(container.querySelector('[data-crumb] a[href="#runs"]')).toBeTruthy()
    await go('#runs/GH-100')
    await vi.waitFor(() => expect(container.querySelector('[data-run-detail="GH-100"]')).toBeTruthy())
    expect(container.querySelector('[data-run-detail="GH-102"]')).toBeNull()
    await go('#runs')
    await vi.waitFor(() => expect(container.querySelector('[data-row="GH-102"]')).toBeTruthy())
    expect(container.querySelector('[data-run-detail]')).toBeNull()
    await go('#app/asf-gui/runs/GH-102')
    await vi.waitFor(() => expect(container.querySelector('[data-run-detail="GH-102"]')).toBeTruthy())
    expect(container.querySelector('[data-crumb] a[href="#app/asf-gui/runs"]')).toBeTruthy()
  })

  for (const screen of ['home'] as const) {
    it(`#${screen}/<KEY> opens that item's panel, before and after the panel is expanded`, async () => {
      stub()
      vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
      location.hash = `#${screen}/GH-102`
      const { container } = render(<App />)
      await vi.waitFor(() => expect(container.querySelector('[data-panel="GH-102"]')).toBeTruthy())
      expect(container.querySelector('[data-split]')!.getAttribute('data-panel-size')).toBe('normal')

      await act(async () => { fireEvent.click(expandBtn(container)) })
      expect(expandBtn(container).getAttribute('aria-expanded')).toBe('true')
      // `#home` is an old address: it is kept as `#inbox`.
      expect(location.hash).toBe(`#${kept(screen)}/GH-102`)

      // Following another item's link while expanded shows that item, still expanded.
      await go(`#${screen}/GH-100`)
      await vi.waitFor(() => expect(container.querySelector('[data-panel="GH-100"]')).toBeTruthy())
      expect(container.querySelector('[data-panel="GH-102"]')).toBeNull()
      expect(container.querySelector('[data-split]')!.getAttribute('data-panel-size')).toBe('full')
      expect(expandBtn(container).getAttribute('aria-expanded')).toBe('true')

      // And back to the first link: the panel follows again.
      await go(`#${screen}/GH-102`)
      await vi.waitFor(() => expect(container.querySelector('[data-panel="GH-102"]')).toBeTruthy())
      expect(expandBtn(container).getAttribute('aria-expanded')).toBe('true')
    })
  }

  it('clicking a row, or Enter on its title link, adds a history entry for the run page, so Back returns to the table', async () => {
    stub()
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    location.hash = '#runs'
    const before = history.length
    const { container } = render(<App />)
    await vi.waitFor(() => expect(container.querySelector('[data-row="GH-102"]')).toBeTruthy())
    // The row's title is a real link (its keyboard stop), to the run's address.
    const title = container.querySelector<HTMLAnchorElement>('[data-row="GH-102"]')!
    expect(title.tagName).toBe('A')
    expect(title.getAttribute('href')).toBe('#runs/GH-102')
    await act(async () => { fireEvent.click(container.querySelector('tr[data-run="GH-102"] td.c-st')!) })
    expect(location.hash).toBe('#runs/GH-102')
    expect(history.length).toBe(before + 1)
    await act(async () => { window.dispatchEvent(new HashChangeEvent('hashchange')) })
    await vi.waitFor(() => expect(container.querySelector('[data-run-detail="GH-102"]')).toBeTruthy())
  })

  it('a link to a key not in the list leaves the panel closed and shows the list', async () => {
    stub()
    location.hash = '#runs/GH-9999'
    const { container } = render(<App />)
    await vi.waitFor(() => expect(container.querySelector('[data-row="GH-102"]')).toBeTruthy())
    expect(container.querySelector('[data-panel]')).toBeNull()
    expect(container.querySelector('[data-split="closed"]')).toBeTruthy()
  })

  it('a link to a key not in the list says so above the list, after the key leaves the URL, until a row opens', async () => {
    stub()
    location.hash = '#runs/GH-9999'
    const { container } = render(<App />)
    await vi.waitFor(() => expect(location.hash).toBe('#runs'))
    const notice = container.querySelector('[data-run-missing="GH-9999"]')!
    expect(notice).toBeTruthy()
    expect(notice.getAttribute('role')).toBe('status')
    expect(notice.textContent).toContain('Run GH-9999 is not in this list')
    // Finished runs are in this list now: the notice points nowhere else.
    expect(notice.querySelector('a')).toBeNull()
    await act(async () => { fireEvent.click(container.querySelector('[data-row="GH-102"]')!) })
    expect(container.querySelector('[data-run-missing]')).toBeNull()
    expect(location.hash).toBe('#runs/GH-102')
  })

  it('the notice closes with Dismiss, in one app too', async () => {
    stub()
    location.hash = '#app/asf-gui/runs/GH-9999'
    const { container } = render(<App />)
    await vi.waitFor(() => expect(location.hash).toBe('#app/asf-gui/runs'))
    const notice = container.querySelector('[data-run-missing="GH-9999"]')!
    expect(notice.textContent).toContain('Run GH-9999 is not in this list')
    await act(async () => { fireEvent.click(notice.querySelector('[data-run-missing-close]')!) })
    expect(container.querySelector('[data-run-missing]')).toBeNull()
    expect(container.querySelector('[data-row="GH-102"]')).toBeTruthy()
  })

  it('the notice of one app\'s Runs does not follow to another app\'s Runs', async () => {
    stub()
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    location.hash = '#app/asf-gui/runs/GH-9999'
    const { container } = render(<App />)
    await vi.waitFor(() => expect(container.querySelector('[data-run-missing="GH-9999"]')).toBeTruthy())
    await go('#app/factory/runs')
    expect(container.querySelector('[data-run-missing]')).toBeNull()
  })

  for (const screen of ['runs', 'home', 'agents'] as const) {
    it(`#${screen}/<KEY> with a key not in the loaded list drops the key from the URL once data has loaded`, async () => {
      stub()
      location.hash = `#${screen}/GH-9999`
      const { container } = render(<App />)
      await vi.waitFor(() => expect(location.hash).toBe(`#${kept(screen)}`))
      expect(container.querySelector('[data-panel]')).toBeNull()
    })
  }
})

describe('a deep link to a finished run waits for history', () => {
  // /v1/history is held back until the test answers it, with or without the linked key.
  const held = () => {
    let answer: (keys: string[]) => void = () => {}
    const history = new Promise<string[]>(r => { answer = r })
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? init.body : ''
      if (url === '/v1/history') {
        const keys = await history
        const items = keys.map(key => ({ key, app: 'asf-gui', title: `Title of ${key}`, state: 'cancelled', reason: null, actor: 'owner', at: '2026-12-09T10:00:00.000Z', prUrl: null }))
        return new Response(JSON.stringify({ items, next: null }), { status: 200 })
      }
      if (url === '/v1/status' && body.includes('"key"')) return new Response('{"error":{"code":"not-found"}}', { status: 404 })
      if (url === '/v1/status') return new Response(JSON.stringify(LIVE_STATUS), { status: 200 })
      if (url === '/v1/config') return new Response(JSON.stringify(LIVE_CONFIG), { status: 200 })
      if (url === '/v1/needs-you') return new Response(JSON.stringify(LIVE_NEEDS), { status: 200 })
      if (url.endsWith('/explain.json')) return new Response('{"error":"not found"}', { status: 404 })
      if (url === '/_console.json') return new Response('{"apiPort":7461}', { status: 200 })
      return new Response('{}', { status: 200 })
    })
    return (keys: string[]) => act(async () => { answer(keys) })
  }

  it('keeps the key and its page while history is pending, and keeps them when history lists it', async () => {
    const answer = held()
    location.hash = '#runs/GH-80'
    const { container } = render(<App />)
    // The item's own read fails here: the page says so, and never makes the run up.
    await vi.waitFor(() => expect(container.querySelector('[data-run-detail="GH-80"] [data-unavailable]')).toBeTruthy())
    expect(location.hash).toBe('#runs/GH-80')
    expect(container.querySelector('[data-run-missing]')).toBeNull()
    await answer(['GH-80'])
    await act(async () => {})
    expect(container.querySelector('[data-run-detail="GH-80"]')).toBeTruthy()
    expect(location.hash).toBe('#runs/GH-80')
    expect(container.querySelector('[data-run-missing]')).toBeNull()
  })

  it('keeps the key while history is pending, then drops it and says so when history does not list it', async () => {
    const answer = held()
    location.hash = '#runs/GH-80'
    const { container } = render(<App />)
    await vi.waitFor(() => expect(container.querySelector('[data-run-detail="GH-80"]')).toBeTruthy())
    expect(location.hash).toBe('#runs/GH-80')
    expect(container.querySelector('[data-run-missing]')).toBeNull()
    await answer([])
    await vi.waitFor(() => expect(location.hash).toBe('#runs'))
    expect(container.querySelector('[data-run-missing="GH-80"]')).toBeTruthy()
    expect(container.querySelector('[data-panel]')).toBeNull()
  })
})
