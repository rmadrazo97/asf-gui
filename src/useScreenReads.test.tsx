// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LearnSuggestionsResponse, SlotsResponse, VmToolchainsResponse } from './api.ts'
import { Console } from './App.tsx'
import { SAMPLE, type Item } from './data.ts'
import { READ_TIMEOUT_MS, REFRESH_MS, type Link } from './live.ts'
import { SLOTS_MS, useScreenReads } from './useScreenReads.ts'
import { MACHINES } from './fixtures/v1-machines.ts'

const NOW = Date.parse('2026-12-04T14:00:00Z')

// Answers in the shapes of docs/api/v1-schemas.json.
const slots: SlotsResponse = { slots: [{ slot: 1, vm: 'ok', toolchains: ['node 24.11.0'], login: 'ok', liveStep: null }] }
// asf-gui declares node 22, so slot 1's VM (node 24) shows a toolchain mismatch on its card.
const toolchains: VmToolchainsResponse = {
  appliedCommit: null, apps: [{ name: 'asf-gui', toolchains: { node: 22 } }],
  check: { status: 'ok', wanted: { node: 24 }, found: { node: 'v24.11.0' } },
}
const suggestions: LearnSuggestionsResponse = { suggestions: [{
  app: 'asf-gui', route: 'direct', accepted: 3, days: 30,
  rule: { app: 'asf-gui', routes: ['direct'], requesters: ['owner'], expires: '2027-01-01' }, snippet: 'x',
}] }
const BODIES: Record<string, unknown> = { '/v1/machines': MACHINES, '/v1/slots': slots, '/v1/vm/toolchains': toolchains, '/v1/learn/suggestions': suggestions }
const items: Item[] = [{
  key: 'GH-101', title: 'Item', state: 'triaged', run: null, route: null, agent: null, pr: null, tier: null, wait: null,
  updated: '', steps: null, app: 'asf-gui', updatedAt: '2026-12-01T00:00:00Z',
}]
const d = { ...SAMPLE, items }

type Screen = 'machines' | 'context'
function App({ view, link, loaded = true }: { view: Screen; link: Link; loaded?: boolean }) {
  return <Console view={view} d={d} link={link} ageMs={null} loaded={loaded} screens={useScreenReads(view, link, items)} />
}

/** A /v1 stub that answers, fails or never answers, as `mode` says; records the calls and the aborted ones. */
function stub() {
  const ctl = { mode: 'ok' as 'ok' | 'fail' | 'hang', calls: [] as string[], aborted: [] as string[] }
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    ctl.calls.push(url)
    if (ctl.mode === 'fail') return Promise.reject(new TypeError('fetch failed'))
    if (ctl.mode === 'hang') {
      init?.signal?.addEventListener('abort', () => ctl.aborted.push(url))
      return new Promise(() => {})
    }
    if (url.endsWith('/explain.json')) return Promise.resolve(new Response('{}', { status: 404 }))
    return Promise.resolve(new Response(JSON.stringify(BODIES[url]), { status: 200 }))
  })
  return ctl
}
const tick = (t: number) => act(async () => { await vi.advanceTimersByTimeAsync(t) })

/** What each screen shows of its own reads: the action, and a piece of its data. */
const SCREENS: [Screen, [string, string][]][] = [
  ['machines', [['machines', '[data-machine="asf"]'], ['slots', '[data-slot="1"] [data-state="running"], [data-slot="1"] [data-step="idle"]'], ['vm/toolchains', '[data-slot="1"] [data-mismatch]']]],
  ['context', [['learn/suggestions', '[data-suggestion="asf-gui"]']]],
]

describe('useScreenReads: failed reads of the Machines and Context screens', () => {
  beforeEach(() => { vi.useFakeTimers({ now: NOW }) })
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

  it.each(SCREENS)('%s first opened while offline says the factory can\'t be reached, never "loading", reads nothing, and loads once it is back', async (view, parts) => {
    const ctl = stub()
    for (const loaded of [false, true]) {
      const { container, rerender } = render(<App view={view} link="offline" loaded={loaded} />)
      await tick(REFRESH_MS)
      const page = container.querySelector('main')!
      for (const [action] of parts) expect(page.querySelector(`[data-read-unavailable="${action}"]`)?.textContent).toContain("the factory can't be reached")
      expect(page.querySelector('[data-loading]')).toBeNull()
      expect(page.textContent).not.toMatch(/loading|checking/i)
      expect(ctl.calls).toEqual([])
      rerender(<App view={view} link="live" />)
      await tick(0)
      for (const [, data] of parts) expect(page.querySelector(data)).toBeTruthy()
      expect(page.querySelector('[data-read-unavailable]')).toBeNull()
      cleanup()
      ctl.calls.length = 0
    }
  })

  it.each(SCREENS)('%s keeps what it shows through a failed read, marked out of date with its age, until the next good read', async (view, parts) => {
    const ctl = stub()
    const { container, rerender } = render(<App view={view} link="live" />)
    await tick(0)
    const page = container.querySelector('main')!
    expect(page.querySelector('[data-read-stale]')).toBeNull()
    const marks = () => [...page.querySelectorAll('[data-read-stale]')].map(m => [m.getAttribute('data-read-stale'), m.textContent])
    const outOfDate = (age: string) => parts.map(([action]) => [action, `Out of date · Last updated ${age} ago`])

    ctl.mode = 'fail'
    await tick(REFRESH_MS)
    for (const [, data] of parts) expect(page.querySelector(data)).toBeTruthy()
    expect(page.querySelector('[data-read-unavailable]')).toBeNull()
    expect(marks()).toEqual(outOfDate('15 s'))
    await tick(REFRESH_MS + 5_000)
    expect(marks()).toEqual(outOfDate('35 s'))

    // Offline keeps them too.
    rerender(<App view={view} link="offline" />)
    for (const [, data] of parts) expect(page.querySelector(data)).toBeTruthy()
    expect(marks()).toEqual(outOfDate('35 s'))

    ctl.mode = 'ok'
    rerender(<App view={view} link="live" />)
    await tick(0)
    expect(marks()).toEqual([])
  })

  it.each(SCREENS)('%s: a read with no answer within READ_TIMEOUT_MS is aborted and counts as failed', async (view, parts) => {
    const ctl = stub()
    ctl.mode = 'hang'
    const { container } = render(<App view={view} link="live" />)
    const page = container.querySelector('main')!
    await tick(READ_TIMEOUT_MS - 1)
    for (const [action] of parts) expect(page.querySelector(`[data-loading="${action}"]`)).toBeTruthy()
    expect(ctl.aborted).toEqual([])
    await tick(1)
    for (const [action] of parts) expect(page.querySelector(`[data-read-unavailable="${action}"]`)?.textContent).toContain('did not answer')
    expect(page.querySelector('[data-loading]')).toBeNull()
    expect([...ctl.aborted].sort()).toEqual([...ctl.calls].sort())
    ctl.mode = 'ok'
    await tick(REFRESH_MS)
    for (const [, data] of parts) expect(page.querySelector(data)).toBeTruthy()
  })
})

describe('useScreenReads: the sidebar slot count on the other screens', () => {
  beforeEach(() => { vi.useFakeTimers({ now: NOW }) })
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

  function Shell({ view, link }: { view: 'settings'; link: Link }) {
    return <Console view={view} d={d} link={link} ageMs={null} apiPort={7461} screens={useScreenReads(view, link, items)} />
  }

  it('reads only /v1/slots, at once and then every SLOTS_MS, never offline, and the This factory panel counts them', async () => {
    const ctl = stub()
    const { container, rerender } = render(<Shell view="settings" link="offline" />)
    await tick(SLOTS_MS)
    expect(ctl.calls).toEqual([])
    rerender(<Shell view="settings" link="live" />)
    await tick(0)
    expect(ctl.calls).toEqual(['/v1/slots'])
    expect(container.querySelector('[data-factory-panel] [data-status]')?.textContent).toBe('1 slot · :7461')
    await tick(REFRESH_MS)
    expect(ctl.calls).toEqual(['/v1/slots'])
    await tick(SLOTS_MS - REFRESH_MS)
    expect(ctl.calls).toEqual(['/v1/slots', '/v1/slots'])
  })

  it('a failed slots read is tried again on the next REFRESH_MS tick, not a minute later', async () => {
    const ctl = stub()
    ctl.mode = 'fail'
    render(<Shell view="settings" link="live" />)
    await tick(0)
    expect(ctl.calls).toEqual(['/v1/slots'])
    ctl.mode = 'ok'
    await tick(REFRESH_MS)
    expect(ctl.calls).toEqual(['/v1/slots', '/v1/slots'])
    await tick(REFRESH_MS)
    expect(ctl.calls).toEqual(['/v1/slots', '/v1/slots'])
  })
})

describe('useScreenReads: a factory without suggestions', () => {
  beforeEach(() => { vi.useFakeTimers({ now: NOW }) })
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

  it.each([
    ['a bare 404', () => new Response('{"error":{"code":"not-found","message":"no such action"}}', { status: 404 })],
    ['the door refusing it', () => new Response('{"error":{"code":"forbidden","rule":"door"}}', { status: 403 })],
  ])('%s: Context says they are not turned on, and they are not asked for again while Context stays shown', async (_, answer) => {
    const calls: string[] = []
    vi.stubGlobal('fetch', (url: string) => {
      calls.push(url)
      if (url === '/v1/learn/suggestions') return Promise.resolve(answer())
      if (url.endsWith('/explain.json')) return Promise.resolve(new Response('{}', { status: 404 }))
      return Promise.resolve(new Response(JSON.stringify(BODIES[url] ?? {}), { status: 200 }))
    })
    const { container } = render(<App view="context" link="live" />)
    await tick(0)
    const page = container.querySelector('main')!
    expect(page.querySelector('[data-suggestions-off]')?.textContent).toBe('Suggestions are not turned on on this factory.')
    expect(page.textContent).not.toContain('did not answer')
    await tick(3 * REFRESH_MS)
    expect(calls.filter(c => c === '/v1/learn/suggestions')).toHaveLength(1)
  })

  it('a 500 still says the factory did not answer, and is read again', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', (url: string) => {
      calls.push(url)
      if (url === '/v1/learn/suggestions') return Promise.resolve(new Response('{"error":"boom"}', { status: 500 }))
      if (url.endsWith('/explain.json')) return Promise.resolve(new Response('{}', { status: 404 }))
      return Promise.resolve(new Response(JSON.stringify(BODIES[url] ?? {}), { status: 200 }))
    })
    const { container } = render(<App view="context" link="live" />)
    await tick(0)
    const page = container.querySelector('main')!
    expect(page.querySelector('[data-read-unavailable="learn/suggestions"]')?.textContent).toContain('the factory did not answer')
    expect(page.querySelector('[data-suggestions-off]')).toBeNull()
    await tick(REFRESH_MS)
    expect(calls.filter(c => c === '/v1/learn/suggestions')).toHaveLength(2)
  })
})
