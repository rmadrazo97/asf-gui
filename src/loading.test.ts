import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConfigResponse, DigestResponse, NeedsYouResponse, StatusResponse } from './api.ts'
import { Console, type View } from './App.tsx'
import { SAMPLE } from './data.ts'
import { dayGroup } from './inbox.ts'
import {
  ACTIONS, ageText, DIGEST_REFRESH_MS, emptyLiveState, INTERVAL_MS, liveAge, REFRESH_MS, startLive, toLiveView, type LiveState,
} from './live.ts'

const NOW = Date.parse('2026-12-04T14:00:00Z')

const status: StatusResponse = {
  kind: 'status',
  health: {
    postgres: { status: 'ok', detail: 'unix socket' }, vm: { status: 'ok' }, harnessPin: { status: 'ok' },
    config: { status: 'ok' }, ciCheck: [{ status: 'ok', app: 'asf-gui', failures: [] }], export: { on: false, backlog: 0, oldestAgeSeconds: null }, localMode: { mode: 'local', route: 'seat', protectionsOff: ['microvm', 'egress-proxy', 'login-separation'] },
    extraUsageOffConfirmedAt: null,
  },
  paused: false, pauseReason: null, dailyRuns: { used: 3, cap: 12 }, liveStep: null,
  items: [{
    key: 'GH-17', app: 'asf-gui', state: 'in_review', reason: null, title: 'Map the API layer', runState: 'waiting',
    waitKind: 'review', tier: 'full-review', prNumber: 42, prUrl: null, updatedAt: '2026-12-04T13:58:00Z', origin: null,
    isolation: null, egress: null, containment: null, deniedEgress: null, modelRoute: null, spendUsd: null, reportedUsd: null,
    wouldAutoMerge: null, autoMergeBlockers: null,
  }],
  autoMerge: { mode: 'agent-reviewed', apps: [{ app: 'asf-gui', reviews: 'required' }] },
}
const needs: NeedsYouResponse = {
  rows: [{ kind: 'failed-run', key: 'GH-8', app: 'asf-gui', reason: 'checks', step: 'verify', runId: 'r-9' }],
  briefsTotal: 1, openSessionPrs: 0, sessionLane: { maxOpenPRs: 2 }, raisedTotal: 0,
}
const digest: DigestResponse = {
  window: { from: '2026-11-27T14:00:00Z', to: '2026-12-04T14:00:00Z' },
  heartbeat: [{ metric: 'merge rate', value: 75, unit: 'percent', trend: [70, 75] }],
  localMode: true, spendUsd: 4.2,
}
const config: ConfigResponse = {
  controlRepo: { owner: 'example', name: 'factory-control' }, owner: { login: 'example-owner' },
  appliedCommit: '4c1e9a07b2d3e5f6a7b8', lastFailedCommit: null, problems: [], apps: [{ name: 'asf-gui' }],
  runner: { harnessType: 'claude-code', harnessVersion: '2.1.336', modelTier: 'tier/coding-mid', modelId: 'claude-opus-5-5', maxTurns: 200, timeoutMinutes: 180 }, lanes: { development: { maxOpenPRs: 10 }, attended: { maxOpenPRs: 2 } }, dailyRunCap: 12, pack: { ref: 'v0.8.0' },
  sandbox: null,
}
const BODIES: Record<string, unknown> = { '/v1/status': status, '/v1/needs-you': needs, '/v1/digest': digest, '/v1/config': config }

/** A stub /v1 where the named actions reject; records every request. */
function stub(failing: string[] = []) {
  const calls: string[] = []
  const f = async (url: string, init?: RequestInit) => {
    calls.push(url)
    expect(init?.method).toBe('POST')
    if (failing.includes(url)) throw new TypeError('fetch failed')
    return new Response(JSON.stringify(BODIES[url]), { status: 200 })
  }
  return { f, calls, count: (url: string) => calls.filter(c => c === url).length }
}

/** Runs one round of loading against the stub and returns the final state. */
async function settle(failing: string[] = []): Promise<LiveState> {
  const { f } = stub(failing)
  let state = emptyLiveState()
  let changes = 0
  const stop = startLive(s => { state = s; changes++ }, f, () => NOW)
  await vi.waitFor(() => expect(changes).toBe(ACTIONS.length))
  stop()
  return state
}

const render = (s: LiveState, view: View = 'home') => renderToStaticMarkup(createElement(Console, { view, ...toLiveView(s, NOW) }))

describe('independent loading', () => {
  it('digest rejects: live needs-you and health still render, only digest panels are unavailable', async () => {
    const s = await settle(['/v1/digest'])
    const v = toLiveView(s, NOW)
    expect(v.link).toBe('live')
    expect(v.d.unavailable).toEqual({ digest: 'failed' })

    // The home (old #overview link) is the inbox: live items, no heartbeat, nothing unavailable on it.
    const home = render(s)
    expect(home).toContain('Map the API layer')
    expect(home).not.toContain('Heartbeat')
    expect(home).not.toContain('Factory offline')
    expect(home).not.toContain('Sample data')
    expect(home).toContain('example-owner')
    expect(home.match(/data-read-unavailable="[^"]+"/g)).toBeNull()
    expect(home).not.toContain(SAMPLE.owner)

    const health = render(s, 'health')
    expect(health).toContain('>postgres<')
    expect(health).toContain('unix socket')
    // Needs-you rows are Home rows now.
    expect(home).toContain('Run failed: checks')
    expect(home).not.toContain('unavailable: /v1/')
  })

  it('status rejects: shows "Factory offline" with sample data', async () => {
    const s = await settle(['/v1/status'])
    const v = toLiveView(s, NOW)
    expect(v.link).toBe('offline')
    expect(v.d).toBe(SAMPLE)
    const out = render(s)
    expect(out).toContain('Factory offline - sample data')
    expect(out).toContain('Sample data')
    expect(out).toContain(SAMPLE.owner)
  })

  it('needs-you rejects: only the needs-you panels are unavailable', async () => {
    const s = await settle(['/v1/needs-you'])
    expect(toLiveView(s, NOW).d.unavailable).toEqual({ 'needs-you': 'failed' })
    // Home holds the needs-you rows: only that part says unavailable; the items still show.
    const home = render(s)
    expect(home.match(/data-read-unavailable="[^"]+"/g)).toEqual(['data-read-unavailable="needs-you"'])
    expect(home).toContain('Needs you unavailable: /v1/needs-you did not answer')
    expect(home).not.toContain('data-needs-count')
    expect(home).toContain('Map the API layer')
    expect(home).toContain('example-owner')
    expect(home).not.toContain('Factory offline')
    expect(render(s, 'health')).toContain('unix socket')
  })

  it('config rejects: only the config panels are unavailable', async () => {
    const s = await settle(['/v1/config'])
    expect(toLiveView(s, NOW).d.unavailable).toEqual({ config: 'failed' })
    const cfg = render(s, 'config')
    expect(cfg).toContain('unavailable: /v1/config did not answer')
    expect(cfg).not.toContain('example-owner')
    const home = render(s)
    expect(home.match(/data-read-unavailable="[^"]+"/g)).toBeNull()
    expect(home).toContain('Map the API layer')
    expect(home).toContain('Run failed: checks')
    expect(home).not.toContain('Factory offline')
    expect(home).not.toContain('Sample data')
  })

  it('all four answer: nothing is unavailable', async () => {
    const s = await settle()
    expect(toLiveView(s, NOW).d.unavailable).toBeUndefined()
    expect(render(s)).not.toContain('did not answer')
  })

  it('calls only the four read-only actions', async () => {
    const { f, calls } = stub()
    const stop = startLive(() => {}, f, () => NOW)
    await vi.waitFor(() => expect(calls).toHaveLength(4))
    stop()
    expect([...calls].sort()).toEqual(['/v1/config', '/v1/digest', '/v1/needs-you', '/v1/status'])
  })
})

describe('refresh timers', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('reads status, needs-you and config every 15 s and digest every 60 s', async () => {
    expect([REFRESH_MS, DIGEST_REFRESH_MS]).toEqual([15_000, 60_000])
    expect(INTERVAL_MS).toEqual({ status: 15_000, 'needs-you': 15_000, config: 15_000, digest: 60_000 })
    const { f, count } = stub()
    const stop = startLive(() => {}, f)
    await vi.advanceTimersByTimeAsync(0)
    const counts = () => ['/v1/status', '/v1/needs-you', '/v1/config', '/v1/digest'].map(count)
    expect(counts()).toEqual([1, 1, 1, 1])
    await vi.advanceTimersByTimeAsync(15_000)
    expect(counts()).toEqual([2, 2, 2, 1])
    await vi.advanceTimersByTimeAsync(45_000)
    expect(counts()).toEqual([5, 5, 5, 2])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(counts()).toEqual([9, 9, 9, 3])
    stop()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(counts()).toEqual([9, 9, 9, 3])
  })

  it('never starts a second digest request while one is in flight', async () => {
    let release: (r: Response) => void = () => {}
    let digestCalls = 0
    const f = async (url: string) => {
      if (url !== '/v1/digest') return new Response(JSON.stringify(BODIES[url]), { status: 200 })
      digestCalls++
      return new Promise<Response>(ok => { release = ok })
    }
    let state = emptyLiveState()
    const stop = startLive(s => { state = s }, f)
    await vi.advanceTimersByTimeAsync(0)
    expect(digestCalls).toBe(1)
    await vi.advanceTimersByTimeAsync(180_000)
    expect(digestCalls).toBe(1)
    // The slow digest does not hold back the other panels.
    expect(state.status.state).toBe('ok')
    expect(state.digest.state).toBe('loading')
    expect(toLiveView(state, Date.now()).d.unavailable).toEqual({ digest: 'loading' })

    release(new Response(JSON.stringify(digest), { status: 200 }))
    await vi.advanceTimersByTimeAsync(0)
    expect(state.digest.state).toBe('ok')
    expect(digestCalls).toBe(1)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(digestCalls).toBe(2)
    stop()
  })
})

describe('Live badge age', () => {
  const at = (ago: number | null) => ({ state: ago === null ? 'failed' : 'ok', data: {}, at: ago === null ? null : NOW - ago }) as never

  it('shows the age of the oldest panel data', () => {
    const s: LiveState = { status: at(5_000), 'needs-you': at(5_000), config: at(5_000), digest: at(50_000) }
    expect(liveAge(s, NOW)).toBe(50_000)
    expect(ageText(50_000)).toBe('50 s')
    expect(ageText(125_000)).toBe('2 min')
  })

  it('ignores actions without data and renders the age in the badge', async () => {
    expect(liveAge({ ...emptyLiveState(), status: at(5_000), digest: at(null) }, NOW)).toBe(5_000)
    expect(liveAge(emptyLiveState(), NOW)).toBeNull()

    const s = await settle()
    const live: LiveState = { ...s, digest: { ...s.digest, at: NOW - 50_000 }, status: { ...s.status, at: NOW - 5_000 } }
    expect(render(live)).toMatch(/>Live · 50 s</)
  })
})

describe('Home', () => {
  const textOf = (html: string) => html.replace(/<[^>]*>/g, ' ')
  const check = (html: string) => {
    for (const label of ['Waiting on you', 'Active', 'Blocked', 'Failed', 'Complete']) expect(html).toContain(`data-chip="${label}"`)
    expect(html).toContain('type="search"')
    expect(html).toContain('<h1>Home</h1>')
    expect(html).not.toContain('class="kv"')
    expect(html).not.toContain('<dl')
    for (const gone of ['Heartbeat', 'Pipeline', 'Activity', 'class="kpis"', 'class="flow"', 'class="feed"']) expect(html).not.toContain(gone)
    expect(textOf(html)).not.toMatch(/\w=\S/)
  }

  it('replaces Overview, Work and Needs you, from live data, also when opened with their old names', async () => {
    const s = await settle()
    for (const view of ['home', 'overview', 'inbox', 'work', 'needs'] as const) {
      const html = renderToStaticMarkup(createElement(Console, { view, ...toLiveView(s, NOW), now: NOW }))
      check(html)
      expect(html).toContain('<h2>Today</h2>')
      expect(html).toContain('In review: PR #42')
      expect(html).toContain('aria-current="page"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5"></path></svg><span class="lbl">Requests')
    }
  })

  it('shows sample items labelled "Sample data" when status cannot be read', async () => {
    const s = await settle(['/v1/status'])
    const html = renderToStaticMarkup(createElement(Console, { view: 'home', ...toLiveView(s, NOW) }))
    check(html)
    expect(html).toContain('Sample data')
    expect(html).toContain(SAMPLE.items[0].title)
    // Sample times are relative to load time, so the three groups show (Today only misses in the first minutes after midnight).
    const groups = new Set(SAMPLE.items.map(i => dayGroup(i.updatedAt, Date.now())))
    expect(groups.size).toBeGreaterThanOrEqual(2)
    for (const g of groups) expect(html).toContain(`<h2>${g}</h2>`)
  })
})
