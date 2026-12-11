// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { GH102 } from './fixtures.ts'
import { LIVE_CONFIG, LIVE_NEEDS, LIVE_STATUS } from './fixtures/v1-live.ts'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); location.hash = '' })

describe('Runs opens a run in the Inbox detail panel', () => {
  it('clicking a run reads only POST /v1/status with its key and GET its explain.json', async () => {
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
    await vi.waitFor(() => expect(container.querySelector('[data-diagram-empty]')?.textContent).toBe('No design diagram yet'))
    expect(container.querySelector('[data-panel="GH-102"]')).toBeTruthy()
    expect(container.querySelector('[data-split="open"]')).toBeTruthy()

    const v1 = [...new Set(seen.filter(s => s.includes(' /v1')))].sort()
    expect(v1).toEqual([
      'GET /v1/items/GH-102/explain.json',
      'POST /v1/config {}', 'POST /v1/digest {}', 'POST /v1/needs-you {}',
      'POST /v1/status {"key":"GH-102"}', 'POST /v1/status {}',
    ])
  })
})
