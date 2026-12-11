// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { SAMPLE } from './data.ts'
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
