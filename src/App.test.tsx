// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); location.hash = '' })

const item = {
  key: 'GH-92', app: 'asf-gui', state: 'running', reason: null, title: 'Inbox home', runState: 'waiting', waitKind: 'accept',
  tier: null, prNumber: null, prUrl: null, updatedAt: new Date().toISOString(),
}

describe('the console is read-only', () => {
  it('home and an opened panel only read: four POST reads, POST /v1/status with a key, GET explain.json', async () => {
    const seen: string[] = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? init.body : ''
      seen.push(`${method} ${url} ${body}`.trim())
      if (url === '/v1/status' && body.includes('"key"')) return new Response(JSON.stringify({ kind: 'item', item, run: { state: 'waiting', waitKind: 'accept' } }), { status: 200 })
      if (url === '/v1/status') return new Response(JSON.stringify({ kind: 'status', paused: false, items: [item] }), { status: 200 })
      if (url.endsWith('/explain.json')) return new Response('{"error":"not found"}', { status: 404 })
      if (url === '/_console.json') return new Response('{"apiPort":7461}', { status: 200 })
      return new Response('{}', { status: 200 })
    })
    location.hash = '#overview'
    const { container } = render(<App />)
    await vi.waitFor(() => expect(container.querySelector('[data-row="GH-92"]')).toBeTruthy())
    await act(async () => { fireEvent.click(container.querySelector('[data-row="GH-92"]')!) })
    await vi.waitFor(() => expect(container.querySelector('[data-diagram-empty]')?.textContent).toBe('No design diagram yet'))
    expect([...container.querySelectorAll('[data-panel] code')].map(c => c.textContent)).toContain('factory accept GH-92')

    const v1 = [...new Set(seen.filter(s => s.includes(' /v1')))].sort()
    expect(v1).toEqual([
      'GET /v1/items/GH-92/explain.json',
      'POST /v1/config {}', 'POST /v1/digest {}', 'POST /v1/needs-you {}',
      'POST /v1/status {"key":"GH-92"}', 'POST /v1/status {}',
    ])
    expect(seen.filter(s => !s.includes(' /v1'))).toEqual(['GET /_console.json'])
  })
})
