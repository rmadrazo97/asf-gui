import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConfigResponse, DigestResponse, NeedsYouResponse, StatusResponse } from './api.ts'
import { Console, type View } from './App.tsx'
import { SAMPLE } from './data.ts'
import {
  ACTIONS, ageText, DIGEST_REFRESH_MS, DIGEST_TIMEOUT_MS, emptyLiveState, INTERVAL_MS, isOffline, liveAge, NO_DATA, OFFLINE_FAILS, OFFLINE_MS,
  READ_TIMEOUT_MS, REFRESH_MS, startLive, TIMEOUT_MS, toLiveView, type LiveState,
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
  briefsTotal: 1, openSessionPrs: 0, sessionLane: { maxOpenPRs: 2 }, raisedTotal: 0, forgeUnavailable: false,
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

  it('status rejects before any good read: says the factory can\'t be reached and how to check it, never sample data', async () => {
    const s = await settle(['/v1/status'])
    const v = toLiveView(s, NOW)
    // No status data, so nothing from it; /v1/config did answer, so its settings are known.
    expect(v).toMatchObject({ link: 'offline', loaded: false, d: { ...NO_DATA, owner: 'example-owner', app: 'asf-gui', controlRepo: 'example/factory-control', applied: '4c1e9a07b2d3', unavailable: { 'needs-you': 'loading', digest: 'loading' } } })
    expect(v.d.unavailable?.config).toBeUndefined()
    const out = render(s)
    expect(out).not.toContain('data-settings-unavailable')
    expect(out).not.toContain('/v1/config did not answer')
    expect(out).toContain('example-owner')
    expect(out).toContain('data-offline="never-loaded"')
    expect(out).toContain("The factory can&#x27;t be reached")
    expect(out).toContain('<code>factory status</code>')
    expect(out).toContain('data-not-loaded="offline"')
    expect(out).not.toContain('Sample data')
    expect(out).not.toContain(SAMPLE.owner)
    expect(out).not.toContain(SAMPLE.controlRepo)
    for (const i of SAMPLE.items) expect(out).not.toContain(i.title)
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
    // The strip says the settings can't be read, not a dash.
    expect(cfg).toContain('data-settings-unavailable="failed">Settings can&#x27;t be read: /v1/config did not answer<')
    expect(cfg).not.toContain('<span class="proj">—</span>')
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

  it('a slow digest does not hold back the other panels, and is not asked for twice', async () => {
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
    await vi.advanceTimersByTimeAsync(DIGEST_TIMEOUT_MS - 1_000)
    expect(digestCalls).toBe(1)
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

  it('a read with no answer within its timeout counts as failed, like an error', async () => {
    expect([READ_TIMEOUT_MS, DIGEST_TIMEOUT_MS]).toEqual([12_000, 32_000])
    // needs-you waits as long as digest: the console server allows both 30 s, and a busy factory takes over 12 s.
    expect(TIMEOUT_MS).toEqual({ status: 12_000, 'needs-you': 32_000, config: 12_000, digest: 32_000 })
    let hang = false
    const aborted: string[] = []
    const f = (url: string, init?: RequestInit) => {
      if (hang && url === '/v1/status') {
        init?.signal?.addEventListener('abort', () => aborted.push(url))
        return new Promise<Response>(() => {})
      }
      return Promise.resolve(new Response(JSON.stringify(BODIES[url]), { status: 200 }))
    }
    let state = emptyLiveState()
    const stop = startLive(s => { state = s }, f)
    await vi.advanceTimersByTimeAsync(0)
    expect(state.status).toMatchObject({ state: 'ok', fails: 0 })
    hang = true
    await vi.advanceTimersByTimeAsync(REFRESH_MS + READ_TIMEOUT_MS - 1)
    expect(state.status.state).toBe('ok')
    await vi.advanceTimersByTimeAsync(1)
    expect(state.status).toMatchObject({ state: 'failed', fails: 1 })
    expect(state.status.data).toEqual(status)
    expect(aborted).toEqual(['/v1/status'])
    expect(toLiveView(state, Date.now()).link).toBe('stale')
    // The hung read is no longer in flight: the next tick reads again, and three hung reads in a row are offline.
    await vi.advanceTimersByTimeAsync(2 * REFRESH_MS)
    expect(state.status.fails).toBe(3)
    expect(toLiveView(state, Date.now()).link).toBe('offline')
    hang = false
    await vi.advanceTimersByTimeAsync(REFRESH_MS)
    expect(toLiveView(state, Date.now()).link).toBe('live')
    stop()
  })

  it('a needs-you read slower than 12 s but within the proxy\'s 30 s still lands, and the page stays live', async () => {
    let needsCalls = 0
    const aborted: string[] = []
    const f = (url: string, init?: RequestInit) => {
      if (url !== '/v1/needs-you') return Promise.resolve(new Response(JSON.stringify(BODIES[url]), { status: 200 }))
      needsCalls++
      init?.signal?.addEventListener('abort', () => aborted.push(url))
      return new Promise<Response>(ok => setTimeout(() => ok(new Response(JSON.stringify(needs), { status: 200 })), 20_000))
    }
    let state = emptyLiveState()
    const stop = startLive(s => { state = s }, f)
    await vi.advanceTimersByTimeAsync(19_999)
    expect(state['needs-you'].state).toBe('loading')
    expect(toLiveView(state, Date.now()).link).toBe('live')
    await vi.advanceTimersByTimeAsync(1)
    expect(state['needs-you']).toMatchObject({ state: 'ok', fails: 0 })
    expect(toLiveView(state, Date.now()).link).toBe('live')
    // The 15 s tick did not start a second read while the first was in flight, and nothing was aborted.
    expect(needsCalls).toBe(1)
    expect(aborted).toEqual([])
    stop()
  })
})

describe('failed reads keep the last real data', () => {
  beforeEach(() => { vi.useFakeTimers({ now: NOW }) })
  afterEach(() => { vi.useRealTimers() })

  /** A /v1 stub whose status read fails while `down` is set. */
  function flaky() {
    const ctl = { down: false }
    const f = async (url: string) => {
      if (ctl.down && url === '/v1/status') throw new TypeError('fetch failed')
      return new Response(JSON.stringify(BODIES[url]), { status: 200 })
    }
    return { ctl, f }
  }
  const view = (s: LiveState, v: View = 'home', item: string | null = null) =>
    renderToStaticMarkup(createElement(Console, { view: v, item, ...toLiveView(s, Date.now()), now: Date.now() }))

  it('one failed read: the last items stay, marked out of date with their age, and the page is not offline', async () => {
    const { ctl, f } = flaky()
    let state = emptyLiveState()
    const stop = startLive(s => { state = s }, f)
    await vi.advanceTimersByTimeAsync(0)
    ctl.down = true
    await vi.advanceTimersByTimeAsync(REFRESH_MS)
    stop()
    expect(state.status).toMatchObject({ state: 'failed', fails: 1, data: status, at: NOW })
    const v = toLiveView(state, NOW + 40_000)
    expect(v).toMatchObject({ link: 'stale', loaded: true, ageMs: 40_000 })
    expect(v.d.items.map(i => i.title)).toEqual(['Map the API layer'])
    const out = renderToStaticMarkup(createElement(Console, { view: 'home', ...v, now: NOW }))
    expect(out).toContain('Map the API layer')
    expect(out).toContain('Out of date · Last updated 40 s ago')
    expect(out).not.toContain('data-link="offline"')
    expect(out).not.toContain('data-offline')
    expect(out).not.toMatch(/>[^<]*offline/i)
    expect(out).not.toContain('Sample data')
  })

  it('three failed reads in a row: offline, still with the last items, and back to live on the next good read', async () => {
    const { ctl, f } = flaky()
    let state = emptyLiveState()
    const stop = startLive(s => { state = s }, f)
    await vi.advanceTimersByTimeAsync(0)
    ctl.down = true
    await vi.advanceTimersByTimeAsync(2 * REFRESH_MS)
    expect(state.status.fails).toBe(2)
    expect(toLiveView(state, NOW + 30_000).link).toBe('stale')
    await vi.advanceTimersByTimeAsync(REFRESH_MS)
    expect(state.status.fails).toBe(OFFLINE_FAILS)
    // 45 s since the last good read: under OFFLINE_MS, offline only by the count.
    const v = toLiveView(state, Date.now())
    expect(v).toMatchObject({ link: 'offline', loaded: true, ageMs: 45_000 })
    const out = view(state)
    expect(out).toContain('Map the API layer')
    expect(out).toContain('data-offline="last-data"')
    expect(out).toContain('Offline · Last updated 45 s ago')
    expect(out).not.toContain('Sample data')

    ctl.down = false
    await vi.advanceTimersByTimeAsync(REFRESH_MS)
    stop()
    expect(state.status).toMatchObject({ state: 'ok', fails: 0 })
    expect(toLiveView(state, Date.now()).link).toBe('live')
    expect(view(state)).not.toContain('data-offline')
  })

  it('60 s with no good read is offline, even with fewer than three failures', () => {
    const ok = { state: 'ok' as const, fails: 0 }
    const s: LiveState = {
      status: { ...ok, state: 'failed', fails: 1, data: status, at: NOW },
      'needs-you': { ...ok, data: needs, at: NOW }, config: { ...ok, data: config, at: NOW }, digest: { ...ok, data: digest, at: NOW },
    }
    expect(isOffline(s.status, NOW + OFFLINE_MS - 1)).toBe(false)
    expect(toLiveView(s, NOW + OFFLINE_MS - 1).link).toBe('stale')
    expect(toLiveView(s, NOW + OFFLINE_MS)).toMatchObject({ link: 'offline', loaded: true, ageMs: OFFLINE_MS })
    // A status read that has not answered for 60 s is offline too, failed or not.
    expect(toLiveView({ ...s, status: { ...s.status, state: 'ok', fails: 0 } }, NOW + OFFLINE_MS).link).toBe('offline')
    expect(OFFLINE_MS).toBe(60_000)
  })

  it('an open item stays open, with its link, through out-of-date and offline', async () => {
    const { ctl, f } = flaky()
    let state = emptyLiveState()
    const stop = startLive(s => { state = s }, f)
    await vi.advanceTimersByTimeAsync(0)
    const live = view(state, 'home', 'GH-17')
    expect(live).toContain('data-panel')
    ctl.down = true
    await vi.advanceTimersByTimeAsync(REFRESH_MS)
    expect(toLiveView(state, Date.now()).link).toBe('stale')
    expect(view(state, 'home', 'GH-17')).toContain('data-panel')
    await vi.advanceTimersByTimeAsync(2 * REFRESH_MS)
    expect(toLiveView(state, Date.now()).link).toBe('offline')
    const off = view(state, 'home', 'GH-17')
    expect(off).toContain('data-panel')
    expect(off).toContain('Map the API layer')
    stop()
  })

  it('the next good status read is live again at once, even while digest still fails; a failed digest read does not change the badge or its age', async () => {
    const ctl = { status: false, digest: false }
    const f = async (url: string) => {
      if ((ctl.status && url === '/v1/status') || (ctl.digest && url === '/v1/digest')) throw new TypeError('fetch failed')
      return new Response(JSON.stringify(BODIES[url]), { status: 200 })
    }
    let state = emptyLiveState()
    const stop = startLive(s => { state = s }, f)
    await vi.advanceTimersByTimeAsync(0)
    ctl.status = true
    ctl.digest = true
    await vi.advanceTimersByTimeAsync(REFRESH_MS)
    expect(toLiveView(state, Date.now())).toMatchObject({ link: 'stale', ageMs: REFRESH_MS })
    // The digest read at 60 s fails: the age stays that of the last good status read.
    await vi.advanceTimersByTimeAsync(DIGEST_REFRESH_MS - REFRESH_MS)
    expect(state.digest.state).toBe('failed')
    expect(toLiveView(state, Date.now()).link).toBe('offline')
    ctl.status = false
    await vi.advanceTimersByTimeAsync(REFRESH_MS)
    // Status answered: live, with digest still failed and not read again for another 45 s.
    expect(state.status).toMatchObject({ state: 'ok', fails: 0 })
    expect(state.digest.state).toBe('failed')
    expect(toLiveView(state, Date.now()).link).toBe('live')
    stop()

    // With status good, a failed digest read alone never makes the page out of date.
    const ok = { state: 'ok' as const, fails: 0 }
    const s: LiveState = {
      status: { ...ok, data: status, at: NOW + 50_000 }, 'needs-you': { ...ok, data: needs, at: NOW + 50_000 },
      config: { ...ok, data: config, at: NOW + 50_000 }, digest: { state: 'failed', fails: 1, data: digest, at: NOW },
    }
    expect(toLiveView(s, NOW + 55_000).link).toBe('live')
    // A failed status read is out of date with the age of the last good status read, not of the older digest.
    expect(toLiveView({ ...s, status: { ...s.status, state: 'failed', fails: 1 } }, NOW + 55_000)).toMatchObject({ link: 'stale', ageMs: 5_000 })
  })

  it.each(['needs-you', 'config'] as const)('status answers but %s keeps failing: out of date with the age of that part, live again on its next good read', async action => {
    const ctl = { down: false }
    const f = async (url: string) => {
      if (ctl.down && url === `/v1/${action}`) throw new TypeError('fetch failed')
      return new Response(JSON.stringify(BODIES[url]), { status: 200 })
    }
    let state = emptyLiveState()
    const stop = startLive(s => { state = s }, f)
    await vi.advanceTimersByTimeAsync(0)
    expect(toLiveView(state, Date.now()).link).toBe('live')
    ctl.down = true
    await vi.advanceTimersByTimeAsync(6 * REFRESH_MS)
    // 90 s of failures: the factory still answers status, so it is out of date and never offline.
    expect(state.status).toMatchObject({ state: 'ok', fails: 0 })
    expect(toLiveView(state, Date.now())).toMatchObject({ link: 'stale', ageMs: 6 * REFRESH_MS })
    const out = view(state)
    expect(out).toContain('Out of date · Last updated 1 min ago')
    expect(out).toContain('example-owner')
    expect(out).toContain('Run failed: checks')
    ctl.down = false
    await vi.advanceTimersByTimeAsync(REFRESH_MS)
    stop()
    expect(toLiveView(state, Date.now()).link).toBe('live')
  })

  it('a needs-you read that has never answered makes the page out of date, with no age', () => {
    const ok = { state: 'ok' as const, fails: 0 }
    const s: LiveState = {
      status: { ...ok, data: status, at: NOW }, 'needs-you': { state: 'failed', fails: 1, data: null, at: null },
      config: { ...ok, data: config, at: NOW }, digest: { ...ok, data: digest, at: NOW },
    }
    expect(toLiveView(s, NOW)).toMatchObject({ link: 'stale', ageMs: null })
    expect(view(s)).toContain('>Out of date</span>')
    // Several failed parts: the age of the oldest one.
    const two: LiveState = { ...s, status: { ...s.status, state: 'failed', fails: 1 }, config: { ...s.config, state: 'failed', fails: 2, at: NOW - 20_000 } }
    expect(toLiveView(two, NOW + 5_000)).toMatchObject({ link: 'stale', ageMs: 25_000 })
  })

  it('slow reads that do answer never make the page out of date', async () => {
    const f = async (url: string) => {
      if (url !== '/v1/digest') await new Promise(r => setTimeout(r, READ_TIMEOUT_MS - 1_000))
      return new Response(JSON.stringify(BODIES[url]), { status: 200 })
    }
    let state = emptyLiveState()
    const stop = startLive(s => { state = s }, f)
    const links = new Set<string>()
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS)
    for (let i = 0; i < 120; i++) {
      await vi.advanceTimersByTimeAsync(1_000)
      links.add(toLiveView(state, Date.now()).link)
    }
    stop()
    expect([...links]).toEqual(['live'])
  })

  it('settings that can\'t be read say so on the Configuration page, never "applied —"', () => {
    const ok = { state: 'ok' as const, fails: 0 }
    const s: LiveState = {
      status: { ...ok, data: status, at: NOW }, 'needs-you': { ...ok, data: needs, at: NOW },
      config: { state: 'failed', fails: 1, data: null, at: null }, digest: { ...ok, data: digest, at: NOW },
    }
    const out = renderToStaticMarkup(createElement(Console, { view: 'config', ...toLiveView(s, NOW) }))
    expect(out).toContain('Applied commit can&#x27;t be read: /v1/config did not answer')
    expect(out).not.toContain('applied —')
    const loading = renderToStaticMarkup(createElement(Console, { view: 'config', ...toLiveView({ ...s, config: { state: 'loading', fails: 0, data: null, at: null } }, NOW) }))
    expect(loading).not.toContain('applied —')
    const good = renderToStaticMarkup(createElement(Console, { view: 'config', ...toLiveView({ ...s, config: { ...ok, data: config, at: NOW } }, NOW) }))
    expect(good).toContain('applied 4c1e9a07b2d3')
  })

  it('the Dashboard opened while offline says the factory can\'t be reached, never "Loading"', () => {
    const ok = { state: 'ok' as const, fails: 0 }
    const s: LiveState = {
      status: { state: 'failed', fails: OFFLINE_FAILS, data: status, at: NOW }, 'needs-you': { ...ok, data: needs, at: NOW },
      config: { ...ok, data: config, at: NOW }, digest: { ...ok, data: digest, at: NOW },
    }
    const v = toLiveView(s, NOW + 45_000)
    expect(v.link).toBe('offline')
    const out = renderToStaticMarkup(createElement(Console, { view: 'dashboard', ...v, range: { period: 4 as const, weeks: ['2026-W49', '2026-W48', '2026-W47', '2026-W46'], results: {} } }))
    expect(out).toContain('The factory can&#x27;t be reached')
    expect(out).not.toContain('Loading')
    expect(out).not.toContain('loading')
  })

  it('the header shows the console address and API port, never the sample repository', async () => {
    const out = renderToStaticMarkup(createElement(Console, { view: 'home', ...toLiveView(emptyLiveState(), NOW), apiPort: 7471, host: '127.0.0.1:5176' }))
    expect(out).toContain('<span class="mono" data-console-host="true">127.0.0.1:5176</span> · API <span class="mono">:7471</span>')
    expect(out).not.toContain(SAMPLE.controlRepo)
    expect(out).toContain('data-link="connecting"')
    const { f } = flaky()
    let state = emptyLiveState()
    const stop = startLive(s => { state = s }, f)
    await vi.advanceTimersByTimeAsync(0)
    stop()
    const live = renderToStaticMarkup(createElement(Console, { view: 'home', ...toLiveView(state, NOW), apiPort: 7471, host: '127.0.0.1:5176' }))
    expect(live).toContain('factory <span class="mono">example/factory-control</span> · console <span class="mono" data-console-host="true">127.0.0.1:5176</span> · API <span class="mono">:7471</span>')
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

describe('Requests', () => {
  const textOf = (html: string) => html.replace(/<[^>]*>/g, ' ')
  const check = (html: string) => {
    for (const title of ['Needs you', 'Failed', 'Blocked', 'Working', 'Done']) expect(html).toContain(`<h2>${title}</h2>`)
    expect(html).not.toContain('data-chip')
    expect(html).toContain('type="search"')
    expect(html).toContain('<h1>Inbox</h1>')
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
      expect(html).toContain('Map the API layer')
      expect(html).toContain('<a href="#inbox" class="sb-item" aria-current="page" data-nav="home" aria-label="Inbox, needs you: 1">')
    }
  })

  it('never shows sample items when status cannot be read', async () => {
    const s = await settle(['/v1/status'])
    const html = renderToStaticMarkup(createElement(Console, { view: 'home', ...toLiveView(s, NOW) }))
    expect(html).toContain('<h1>Inbox</h1>')
    expect(html).not.toContain('Sample data')
    expect(html).not.toContain(SAMPLE.items[0].title)
    expect(html).not.toContain(SAMPLE.merged![0].title)
  })
})

describe('reading again at once (after an action in the Inbox)', () => {
  it('read() reads status and needs-you now and resolves once both landed; a read in flight is followed by a new one', async () => {
    const answers: Record<string, (() => void)[]> = {}
    const calls: string[] = []
    const f = async (url: string) => {
      calls.push(url)
      await new Promise<void>(r => { (answers[url] ??= []).push(r) })
      return new Response(url === '/v1/status' ? '{"kind":"status","paused":false,"items":[]}' : '{}', { status: 200 })
    }
    let state = emptyLiveState()
    const live = startLive(s => { state = s }, f, () => NOW)
    // The first reads of status and needs-you are still in flight: read() waits for them, then reads again.
    let done = false
    const p = live.read().then(() => { done = true })
    expect(calls.filter(c => c === '/v1/status')).toHaveLength(1)
    answers['/v1/status'].shift()!()
    answers['/v1/needs-you'].shift()!()
    await vi.waitFor(() => expect(calls.filter(c => c === '/v1/status')).toHaveLength(2))
    expect(calls.filter(c => c === '/v1/needs-you')).toHaveLength(2)
    expect(done).toBe(false)
    answers['/v1/status'].shift()!()
    answers['/v1/needs-you'].shift()!()
    await p
    expect(done).toBe(true)
    expect(state.status.state).toBe('ok')
    // Two more asked for at once: the first reads now, the second (and any third) waits for it and then reads once.
    void live.read(['status'])
    void live.read(['status'])
    void live.read(['status'])
    await vi.waitFor(() => expect(calls.filter(c => c === '/v1/status')).toHaveLength(3))
    answers['/v1/status'].shift()!()
    await vi.waitFor(() => expect(calls.filter(c => c === '/v1/status')).toHaveLength(4))
    answers['/v1/status'].shift()!()
    await new Promise(r => setTimeout(r, 10))
    expect(calls.filter(c => c === '/v1/status')).toHaveLength(4)
    live()
  })
})
