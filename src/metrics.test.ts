// The helpers kept from the old Results page (specs/dashboard/prd.md §10 step 6): ISO weeks, the digest cache's reads,
// when the period reads run, and the Observability card, which the Dashboard shows at the bottom of Overview (§4.5).
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { DigestResponse, HeartbeatRow, NeedsYouResponse, StatusItem, StatusResponse } from './api.ts'
import { Console } from './App.tsx'
import { ObsCard } from './components/dashboard/Observability.tsx'
import { Dashboard } from './components/dashboard/Dashboard.tsx'
import { SAMPLE } from './data.ts'
import { type DailyRuns, periodWeeks, TABS, type PeriodView } from './dashboard.ts'
import {
  ACTIONS, callDigestWeek, createDigestCache, DIGEST_PARALLEL, DIGEST_REFRESH_MS, DIGEST_TIMEOUT_MS, emptyLiveState, fetchApiPort, startLive,
  toConsoleData, type LiveView,
} from './live.ts'
import { exportSummary, isoWeek, rangeReadsOn, safeLink, safeOrigin, toObservability, weekLabel, weeksEnding, type WeekResult } from './metrics.ts'

const NOW = Date.parse('2026-12-04T14:00:00Z') // Friday of 2026-W49

/* ---------- fixtures ---------- */

const CANARIES = [
  'CANARY-pk-lf-0001', 'CANARY-sk-lf-0002', 'CANARY-otlp-hdr-0003', 'CANARY-auth-0004',
  'CANARY-host-user-0005', 'CANARY-host-query-0006', 'CANARY-trace-query-0007', 'CANARY-trace-pass-0008',
  'CANARY-digest-0009', 'CANARY-trace-frag-0010',
]

const item = (over: Partial<StatusItem> & { key: string; state: string; updatedAt: string }): StatusItem => ({
  app: 'asf-gui', reason: null, title: `Item ${over.key}`, runState: null, waitKind: null, tier: null, prNumber: null,
  prUrl: null, origin: null, isolation: null, egress: null, containment: null, deniedEgress: null, modelRoute: null,
  spendUsd: null, reportedUsd: null, wouldAutoMerge: null, autoMergeBlockers: null, ...over,
})

const status = (over: Partial<StatusResponse> = {}): StatusResponse => ({
  kind: 'status',
  health: {
    postgres: { status: 'ok' }, vm: { status: 'ok' }, harnessPin: { status: 'ok' }, config: { status: 'ok' }, ciCheck: [{ status: 'ok', app: 'asf-gui', failures: [] }],
    // The live shape of status.health.export, plus fields the view must never render.
    export: Object.assign(
      { on: true, backlog: 3, oldestAgeSeconds: 42 },
      { headers: { authorization: 'Basic CANARY-auth-0004' }, otlpHeaders: 'x-langfuse=CANARY-otlp-hdr-0003', publicKey: 'CANARY-pk-lf-0001', secretKey: 'CANARY-sk-lf-0002' },
    ),
    localMode: { mode: 'local', route: 'seat', protectionsOff: ['microvm', 'egress-proxy', 'login-separation'] }, extraUsageOffConfirmedAt: null,
  },
  paused: false, pauseReason: null, dailyRuns: { used: 3, cap: 12 }, liveStep: null,
  items: [
    item({ key: 'GH-20', state: 'running', updatedAt: '2026-12-04T13:59:00Z' }),
    item({ key: 'GH-19', state: 'in_review', updatedAt: '2026-12-04T13:00:00Z' }),
    item({ key: 'GH-18', state: 'queued', updatedAt: '2026-12-04T12:00:00Z' }),
    item({ key: 'GH-17', state: 'failed', updatedAt: '2026-12-04T11:00:00Z' }),
    item({ key: 'GH-16', state: 'merged', updatedAt: '2026-12-03T11:00:00Z' }),
    item({ key: 'GH-15', state: 'cancelled', updatedAt: '2026-12-02T11:00:00Z' }),
    item({ key: 'GH-14', state: 'created', updatedAt: '2026-12-01T11:00:00Z' }),
    item({ key: 'GH-13', state: 'blocked', updatedAt: '2026-12-01T10:00:00Z' }),
    item({ key: 'GH-12', state: 'running', updatedAt: '2026-12-01T09:00:00Z' }),
  ],
  autoMerge: null,
  ...over,
})

/** The live factory serves no OTLP host and no trace fields; this adds them, as if they ever appeared. */
function withTraces(s: StatusResponse = status()): StatusResponse {
  const traces: Record<string, Partial<StatusItem>> = {
    'GH-20': { traceUrl: 'https://user:CANARY-trace-pass-0008@langfuse.example.test/project/p1/traces/t-20?k=CANARY-trace-query-0007#CANARY-trace-frag-0010' },
    'GH-19': { traceId: 't-19' },
    'GH-17': { traceUrl: 'javascript:alert(1)' },
  }
  return {
    ...s,
    health: { ...s.health, export: { on: true, backlog: 0, oldestAgeSeconds: null, ...s.health.export, host: 'https://CANARY-host-user-0005:pw@langfuse.example.test:4318/api/public/otel?token=CANARY-host-query-0006' } },
    items: s.items.map(i => ({ ...i, ...traces[i.key] })),
  }
}

const needs: NeedsYouResponse = { rows: [], briefsTotal: 0, openSessionPrs: 2, sessionLane: 'attended', raisedTotal: 0, forgeUnavailable: false }

// The live factory's shape (@asf/api DigestViewSchema): heartbeat rows by n, refusals per check.
const HEARTBEAT: HeartbeatRow[] = [
  { n: 1, label: 'changes released', value: 6, count: 6, note: 'merged, not released' },
  { n: 2, label: 'lead time, median', value: 0.5, count: 6 },
  { n: 3, label: 'change fail rate', value: 0.2, count: 6, note: 'reverts only' },
  { n: 5, label: 'merge rate', value: 0.48, count: 25 },
  { n: 8, label: 'health-gate trips', value: 0, count: 0 },
]
const weekDigest = (week: string, over: Partial<DigestResponse> = {}): DigestResponse => ({
  window: { week, start: `${week}-start`, end: `${week}-end`, weeks: 1, countsOnly: false, early: false },
  heartbeat: HEARTBEAT,
  localMode: true,
  refusals: [{ check: 'ci-check', count: 1 }, { check: 'lockfile-check', count: 1 }],
  export: { on: false, backlog: 0, oldestAgeSeconds: null },
  langfuseSecretKey: 'CANARY-digest-0009',
  ...over,
})
const ok = (data: DigestResponse): WeekResult => ({ state: 'ok', data })
const liveView = (s: StatusResponse = status(), n: NeedsYouResponse | null = needs): LiveView =>
  ({ d: toConsoleData({ status: s, needs: n, config: null }, NOW), link: 'live', ageMs: 0, loaded: true })

/** The Observability card as the Dashboard draws it, from the live mapping of status and needs-you. */
const render = (v: LiveView) => renderToStaticMarkup(createElement(ObsCard, { o: v.d.metrics?.obs, sample: false }))
/** The Dashboard on one tab, every week of a 12-week period answering `make(week)`. */
function dashboard(v: LiveView, tab: (typeof TABS)[number], make: (w: string) => DigestResponse = weekDigest): string {
  const weeks = periodWeeks(12, NOW)
  const view: PeriodView = { period: 12, weeks, results: Object.fromEntries(weeks.map(w => [w, ok(make(w))])) }
  return renderToStaticMarkup(createElement(Dashboard, { view, status: v.d.raw ? { dailyRuns: v.d.raw.dailyRuns as DailyRuns['dailyRuns'] } : null, app: null, apps: [], obs: v.d.metrics?.obs, link: 'live', tab }))
}

/* ---------- ISO weeks and ranges ---------- */

describe('ISO weeks', () => {
  it('numbers weeks across a year boundary', () => {
    expect(isoWeek(Date.parse('2026-12-04T14:00:00Z'))).toBe('2026-W49')
    expect(isoWeek(Date.parse('2026-12-28T00:00:00Z'))).toBe('2026-W53')
    expect(isoWeek(Date.parse('2026-12-31T23:59:59Z'))).toBe('2026-W53')
    expect(isoWeek(Date.parse('2027-01-03T12:00:00Z'))).toBe('2026-W53')
    expect(isoWeek(Date.parse('2027-01-04T00:00:00Z'))).toBe('2027-W01')
    expect(isoWeek(Date.parse('2025-12-29T00:00:00Z'))).toBe('2026-W01')
    expect(isoWeek(Date.parse('2026-01-01T00:00:00Z'))).toBe('2026-W01')
    expect(isoWeek(Date.parse('2024-12-30T00:00:00Z'))).toBe('2025-W01')
  })

  it('labels a week by its Monday, across the year end', () => {
    expect(weekLabel('2026-W49')).toBe('Nov 30')
    expect(weekLabel('2026-W51')).toBe('Dec 14')
    // 2026-W01 starts in the previous calendar year; 2026-W53 is the last week of a long year.
    expect(weekLabel('2026-W01')).toBe('Dec 29')
    expect(weekLabel('2026-W53')).toBe('Dec 28')
    expect(weekLabel('2027-W01')).toBe('Jan 4')
    expect(weekLabel('2021-W01')).toBe('Jan 4')
    expect(weekLabel('not a week')).toBe('not a week')
  })

  it('lists consecutive weeks ending with the current one, across the year end', () => {
    expect(weeksEnding(Date.parse('2027-01-06T00:00:00Z'), 3)).toEqual(['2026-W52', '2026-W53', '2027-W01'])
    expect(weeksEnding(NOW, 1)).toEqual(['2026-W49'])
    expect(weeksEnding(NOW, 5)).toEqual(['2026-W45', '2026-W46', '2026-W47', '2026-W48', '2026-W49'])
    expect(weeksEnding(NOW, 13)).toHaveLength(13)
    expect(weeksEnding(NOW, 13)[0]).toBe('2026-W37')
  })
})

/* ---------- Observability ---------- */

describe('Observability card', () => {
  it('host shows the origin only; not reported without it', () => {
    expect(safeOrigin('https://u:p@langfuse.example.test:4318/v1/traces?x=1#f')).toBe('https://langfuse.example.test:4318')
    expect(safeOrigin('ftp://langfuse.example.test')).toBeNull()
    expect(safeOrigin('not a url')).toBeNull()
    expect(safeLink('javascript:alert(1)')).toBeNull()
    const out = render(liveView(withTraces()))
    expect(out).toContain('https://langfuse.example.test:4318<')
    expect(out).not.toContain('/api/public/otel')
    expect(render(liveView())).toMatch(/OTLP host<\/span><span class="mono[^"]*">not reported</)
  })

  it('export: on/off pill, backlog, oldest age warn above 10 minutes', () => {
    const out = render(liveView())
    expect(out).toContain('<span class="pill p-ok" data-export="on">on</span>')
    expect(out).toContain('backlog 3')
    expect(out).toContain('oldest 42s')
    expect(out).not.toContain('data-oldest-warn')
    const s = status()
    s.health.export = { on: false, backlog: 120, oldestAgeSeconds: 900 }
    const off = render(liveView(s))
    expect(off).toContain('<span class="pill p-mute" data-export="off">off</span>')
    expect(off).toContain('backlog 120')
    expect(off).toMatch(/<span class="pill p-warn" data-oldest-warn="true">oldest 15m<\/span>/)
    expect(exportSummary({ on: true, backlog: 0, oldestAgeSeconds: 600 })).toMatchObject({ value: 'on', tone: 'ok', oldest: 'oldest 10m', oldestWarn: false })
    expect(exportSummary({ on: true, backlog: 2, oldestAgeSeconds: 7300 })).toMatchObject({ tone: 'warn', oldest: 'oldest 2h', oldestWarn: true })
    expect(exportSummary(undefined)).toMatchObject({ value: 'unknown', backlog: null, oldest: null })
  })

  it('Health view export line uses the same real shape', () => {
    const s = status()
    s.health.export = { on: true, backlog: 5, oldestAgeSeconds: 900 }
    expect(liveView(s).d.health.find(h => h.name === 'export')).toEqual({ name: 'export', tone: 'warn', value: 'on', detail: 'backlog 5 · oldest 15m' })
    expect(liveView().d.health.find(h => h.name === 'export')).toEqual({ name: 'export', tone: 'ok', value: 'on', detail: 'backlog 3 · oldest 42s' })
  })

  it('links runs with a trace URL only, newest first, at most 10', () => {
    expect(toObservability(status()).runs.every(r => r.traceUrl === null && r.traceId === null)).toBe(true)
    const o = toObservability(withTraces())
    expect(o.runs.map(r => r.key)).toEqual(['GH-20', 'GH-19', 'GH-18', 'GH-17', 'GH-16', 'GH-15', 'GH-14', 'GH-13', 'GH-12'])
    expect(o.runs[0].traceUrl).toBe('https://langfuse.example.test/project/p1/traces/t-20')
    expect(o.runs[3].traceUrl).toBeNull()
    const many = status({ items: Array.from({ length: 14 }, (_, i) => item({ key: `GH-${i}`, state: 'queued', updatedAt: `2026-12-0${(i % 9) + 1}T00:00:00Z` })) })
    expect(toObservability(many).runs).toHaveLength(10)

    const out = render(liveView(withTraces()))
    const anchors = out.match(/<a [^>]*>Langfuse trace<\/a>/g) ?? []
    expect(anchors.map(x => x.replace(/ class="[^"]*"/, ''))).toEqual(['<a href="https://langfuse.example.test/project/p1/traces/t-20" target="_blank" rel="noreferrer">Langfuse trace</a>'])
    // Runs without a trace are left out: the card lists only runs that have one.
    expect(out).not.toContain('no trace')
    expect(out).not.toContain('data-run="GH-17"')
    expect(render(liveView())).not.toContain('Recent traces')
    expect(out).toContain('t-19</span> · no Langfuse link reported')
    expect(out).not.toContain('javascript:')
  })

  it('takes a trace URL from a failed-run row when the item has none', () => {
    const n: NeedsYouResponse = { ...needs, rows: [{ kind: 'failed-run', key: 'GH-18', traceUrl: 'https://langfuse.example.test/t/18' }] }
    expect(toObservability(status(), n).runs.find(r => r.key === 'GH-18')?.traceUrl).toBe('https://langfuse.example.test/t/18')
  })

  it('sample mode: export off, no host, no links', () => {
    const out = renderToStaticMarkup(createElement(ObsCard, { o: SAMPLE.metrics?.obs, sample: true }))
    expect(out).toContain('export off · Langfuse not configured')
    expect(out).toContain('Sample data')
    expect(out).not.toContain('OTLP host')
    expect(out).not.toContain('Langfuse trace')
  })
})

/* ---------- secrets ---------- */

/** Every source file under src/ (tests excluded below), as text. */
const SOURCES = import.meta.glob<string>(['./**/*.ts', './**/*.tsx'], { query: '?raw', import: 'default', eager: true })

describe('secrets', () => {
  it('no canary from status, needs-you or digest reaches the rendered page', () => {
    const pages = [
      render(liveView()),
      render(liveView(withTraces())),
      ...TABS.map(t => dashboard(liveView(withTraces()), t)),
    ]
    for (const page of pages) for (const c of CANARIES) expect(page).not.toContain(c)
    expect(JSON.stringify(liveView().d.metrics)).not.toMatch(/CANARY/)
    expect(JSON.stringify(liveView(withTraces()).d.metrics)).not.toMatch(/CANARY/)
    expect(JSON.stringify(liveView().d.health)).not.toMatch(/CANARY/)
  })

  it('no file under src/ names the Langfuse key or OTLP header env vars, or reads files', () => {
    const names = ['LANGFUSE_' + 'PUBLIC_KEY', 'LANGFUSE_' + 'SECRET_KEY', 'OTEL_EXPORTER_' + 'OTLP_HEADERS', 'OTEL_EXPORTER_' + 'OTLP_TRACES_HEADERS']
    const reads = [/from ['"](node:)?fs(\/promises)?['"]/, /\breadFile(Sync)?\(/, /process\.env/]
    const files = Object.keys(SOURCES).filter(f => !/\.test\.tsx?$/.test(f))
    expect(files).toContain('./metrics.ts')
    expect(files).toContain('./components/dashboard/Observability.tsx')
    for (const f of files) {
      const text = SOURCES[f]
      for (const n of names) expect(text, `${f} names ${n}`).not.toContain(n)
      for (const re of reads) expect(text, `${f} reads files`).not.toMatch(re)
    }
  })
})

/* ---------- requests ---------- */

interface Rec { method: string; url: string; body: string }
function recorder(fail: (url: string, body: string) => boolean = () => false) {
  const calls: Rec[] = []
  const f = async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET', body = String(init?.body ?? '')
    calls.push({ method, url, body })
    if (fail(url, body)) return new Response('{}', { status: 502 })
    if (url === '/_console.json') return new Response(JSON.stringify({ apiPort: 7461 }), { status: 200 })
    const week = body ? (JSON.parse(body) as { week?: string }).week : undefined
    return new Response(JSON.stringify(url === '/v1/digest' && week ? weekDigest(week) : url === '/v1/status' ? status() : url === '/v1/needs-you' ? needs : { heartbeat: [] }), { status: 200 })
  }
  return { f, calls, weeks: () => calls.filter(c => c.url === '/v1/digest' && c.body !== '{}').map(c => (JSON.parse(c.body) as { week: string }).week) }
}

describe('range loading', () => {
  it('callDigestWeek posts only the week', async () => {
    const { f, calls } = recorder()
    const d = await callDigestWeek(f, '2026-W49')
    expect(d.heartbeat.find(r => r.n === 1)?.value).toBe(6)
    expect(calls).toEqual([{ method: 'POST', url: '/v1/digest', body: '{"week":"2026-W49"}' }])
  })

  it('reads each asked week once; going from 5 to 13 weeks reads only the 8 new weeks', async () => {
    for (const n of [1, 5, 13]) {
      const { f, weeks } = recorder()
      await createDigestCache(f, () => NOW).load(weeksEnding(NOW, n))
      expect(weeks()).toEqual(weeksEnding(NOW, n))
    }
    const { f, weeks } = recorder()
    const cache = createDigestCache(f, () => NOW)
    await cache.load(weeksEnding(NOW, 5))
    expect(weeks()).toHaveLength(5)
    await cache.load(weeksEnding(NOW, 13))
    expect(weeks()).toHaveLength(13)
    expect(weeks().slice(5).sort()).toEqual(weeksEnding(NOW, 13).slice(0, 8).sort())
    await cache.load(weeksEnding(NOW, 1))
    expect(weeks()).toHaveLength(13)
    expect(cache.get('2026-W49')).toMatchObject({ state: 'ok' })
  })

  it('re-reads only the current week, at most every 60 s', async () => {
    let now = NOW
    const { f, weeks } = recorder()
    const cache = createDigestCache(f, () => now)
    await cache.load(weeksEnding(NOW, 5))
    now += DIGEST_REFRESH_MS - 1
    await cache.load(weeksEnding(NOW, 5))
    expect(weeks()).toHaveLength(5)
    now += 1
    await cache.load(weeksEnding(NOW, 5))
    expect(weeks().slice(5)).toEqual(['2026-W49'])
  })

  it('stamps a read when it is asked for, so the 60 s tick re-reads even after a slow answer', async () => {
    let now = NOW
    const { f: rec, weeks } = recorder()
    // Each answer takes 5 s on the page clock.
    const slow = async (url: string, init?: RequestInit) => { now += 5_000; return rec(url, init) }
    const cache = createDigestCache(slow, () => now)
    const tick = NOW
    await cache.load(weeksEnding(tick, 1))
    expect(now).toBe(NOW + 5_000)
    now = tick + DIGEST_REFRESH_MS
    await cache.load(weeksEnding(now, 1))
    expect(weeks()).toEqual(['2026-W49', '2026-W49'])
    now = tick + 2 * DIGEST_REFRESH_MS
    await cache.load(weeksEnding(now, 1))
    expect(weeks()).toHaveLength(3)
  })

  it('re-reads once a week read while current and since ended', async () => {
    let now = NOW
    const calls: string[] = []
    const f = async (_url: string, init?: RequestInit) => {
      const week = (JSON.parse(String(init?.body)) as { week: string }).week
      calls.push(week)
      return new Response(JSON.stringify(weekDigest(week)), { status: 200 })
    }
    const cache = createDigestCache(f, () => now)
    await cache.load(weeksEnding(NOW, 5))
    expect(calls).toEqual(['2026-W45', '2026-W46', '2026-W47', '2026-W48', '2026-W49'])
    // Ended weeks are kept; window.early (first weeks after install) does not cause re-reads.
    await cache.load(weeksEnding(NOW, 5))
    expect(calls).toHaveLength(5)
    // W49 was current when read; once it has ended it is read once more, then kept.
    now = Date.parse('2026-12-07T00:00:10Z') // Monday of 2026-W50
    await cache.load(weeksEnding(NOW, 5))
    expect(calls.slice(5)).toEqual(['2026-W49'])
    now += DIGEST_REFRESH_MS * 3
    await cache.load(weeksEnding(NOW, 5))
    expect(calls).toHaveLength(6)
  })

  it('range reads run only on the Metrics view while live', () => {
    expect(rangeReadsOn('metrics', 'live')).toBe(true)
    expect(rangeReadsOn('metrics', 'offline')).toBe(false)
    expect(rangeReadsOn('metrics', 'connecting')).toBe(false)
    expect(rangeReadsOn('overview', 'live')).toBe(false)
  })

  it('keeps at most 4 reads in flight', async () => {
    let inFlight = 0, peak = 0
    const f = async (_url: string, init?: RequestInit) => {
      inFlight++; peak = Math.max(peak, inFlight)
      await new Promise(r => setTimeout(r, 5))
      inFlight--
      return new Response(JSON.stringify(weekDigest(JSON.parse(String(init?.body)).week)), { status: 200 })
    }
    await createDigestCache(f, () => NOW).load(weeksEnding(NOW, 13))
    expect(peak).toBe(DIGEST_PARALLEL)
  })

  it('keeps at most 4 reads in flight across overlapping loads', async () => {
    let inFlight = 0, peak = 0
    const f = async (_url: string, init?: RequestInit) => {
      inFlight++; peak = Math.max(peak, inFlight)
      await new Promise(r => setTimeout(r, 5))
      inFlight--
      return new Response(JSON.stringify(weekDigest(JSON.parse(String(init?.body)).week)), { status: 200 })
    }
    const cache = createDigestCache(f, () => NOW)
    const first = new AbortController()
    const a = cache.load(weeksEnding(NOW, 5), first.signal)
    const b = cache.load(weeksEnding(NOW, 13))
    const c = cache.load(weeksEnding(NOW, 13))
    await Promise.all([a, b, c])
    expect(peak).toBe(DIGEST_PARALLEL)
    for (const w of weeksEnding(NOW, 13)) expect(cache.get(w)).toMatchObject({ state: 'ok' })
  })

  it('an aborted load waiting for a slot gives it up without reading', async () => {
    const { f, weeks } = recorder()
    let release = () => {}
    const gate = new Promise<void>(r => { release = r })
    const gated = async (url: string, init?: RequestInit) => { await gate; return f(url, init) }
    const cache = createDigestCache(gated, () => NOW)
    const a = cache.load(weeksEnding(NOW, 5))
    const ctl = new AbortController()
    const b = cache.load(weeksEnding(NOW, 13), ctl.signal)
    ctl.abort()
    await b
    release()
    await a
    expect(weeks()).toHaveLength(5)
  })

  it('a failed week is unavailable; an aborted load stores nothing', async () => {
    const { f } = recorder((_u, b) => b.includes('2026-W47'))
    const cache = createDigestCache(f, () => NOW)
    await cache.load(weeksEnding(NOW, 5))
    expect(cache.get('2026-W47')).toEqual({ state: 'failed' })
    const ctl = new AbortController()
    const slow = async (_url: string, init?: RequestInit) => new Promise<Response>((_ok, no) => init?.signal?.addEventListener('abort', () => no(new Error('aborted'))))
    const c2 = createDigestCache(slow, () => NOW)
    const p = c2.load(weeksEnding(NOW, 5), ctl.signal)
    expect(c2.get('2026-W45')).toEqual({ state: 'loading' })
    ctl.abort()
    await p
    expect(c2.get('2026-W45')).toBeUndefined()
  })

  it('a week with no answer within DIGEST_TIMEOUT_MS of its start fails alone, gives its place to the next week and is read again', async () => {
    vi.useFakeTimers({ now: NOW })
    try {
      const { f: rec, weeks } = recorder()
      let hang = true
      const aborted: string[] = []
      const f = (url: string, init?: RequestInit): Promise<Response> => {
        const answer = rec(url, init)
        const { week } = JSON.parse(String(init?.body)) as { week: string }
        if (!hang || week > '2026-W48') return answer
        init?.signal?.addEventListener('abort', () => aborted.push(week))
        return new Promise<Response>(() => {})
      }
      const cache = createDigestCache(f)
      const ctl = new AbortController()
      const p = cache.load(weeksEnding(NOW, 5), ctl.signal)
      await vi.advanceTimersByTimeAsync(DIGEST_TIMEOUT_MS - 1)
      expect(weeks()).toHaveLength(DIGEST_PARALLEL)
      expect(cache.get('2026-W45')).toEqual({ state: 'loading' })
      await vi.advanceTimersByTimeAsync(1)
      await p
      const hung = ['2026-W45', '2026-W46', '2026-W47', '2026-W48']
      expect(aborted).toEqual(hung)
      expect(ctl.signal.aborted).toBe(false)
      for (const w of hung) expect(cache.get(w)).toEqual({ state: 'failed' })
      // The week that waited for a place is read then, and its limit starts then.
      expect(cache.get('2026-W49')).toMatchObject({ state: 'ok' })
      hang = false
      await cache.load(weeksEnding(NOW, 5), ctl.signal)
      for (const w of hung) expect(cache.get(w)).toMatchObject({ state: 'ok' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('sends only the three live read-only actions and the digest weeks as POST, and GET /_console.json', async () => {
    const { f, calls } = recorder()
    const stop = startLive(() => {}, f, () => NOW)
    await vi.waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(ACTIONS.length))
    stop()
    await fetchApiPort(f)
    const cache = createDigestCache(f, () => NOW)
    for (const n of [1, 5, 13]) await cache.load(weeksEnding(NOW, n))
    expect(calls.length).toBe(3 + 1 + 13)
    const allowed = new Set([...ACTIONS, 'digest'].map(a => `/v1/${a}`))
    for (const c of calls) {
      if (c.method === 'GET') expect(c.url).toBe('/_console.json')
      else {
        expect(c.method).toBe('POST')
        expect(allowed.has(c.url)).toBe(true)
        // The digest is read one week at a time; the live loop never reads it with {}.
        expect(c.url === '/v1/digest' ? /^\{"week":"\d{4}-W\d{2}"\}$/.test(c.body) : c.body === '{}').toBe(true)
      }
    }
    expect(Object.keys(emptyLiveState())).not.toContain('digest')
  })
})

/* ---------- theme ---------- */

describe('theme', () => {
  it('the CSS from the segmented buttons on uses tokens only, no color literals', async () => {
    // Vitest serves CSS ?raw imports empty, so read the file; src/ has no Node types, hence the narrow local type.
    const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(p: URL, enc: 'utf8'): string }
    const css = fs.readFileSync(new URL('./styles.css', import.meta.url), 'utf8')
    const at = css.indexOf('/* ---------- segmented buttons')
    expect(at).toBeGreaterThan(0)
    const section = css.slice(at).replace(/\/\*[\s\S]*?\*\//g, '')
    expect(section).toContain('var(--accent)')
    expect(section).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(|\b(white|black)\b(?!-)/)
  })

  it('every fill and stroke the Dashboard draws is a token or none, on every tab', () => {
    const quiet = (w: string) => weekDigest(w, { window: { week: w, start: `${w}-start`, end: `${w}-end`, weeks: 4, countsOnly: false, early: false } })
    for (const t of TABS) {
      for (const out of [dashboard(liveView(), t), dashboard(liveView(), t, w => (w === '2026-W47' ? quiet(w) : weekDigest(w)))]) {
        for (const a of out.match(/\b(fill|stroke)="[^"]*"/g) ?? []) expect(a, t).toMatch(/^(fill|stroke)="(var\(--[a-z-]+\)|none|currentColor)"$/)
      }
    }
    expect((dashboard(liveView(), 'speed').match(/\b(fill|stroke)="[^"]*"/g) ?? []).length).toBeGreaterThan(4)
  })
})

/* ---------- routing ---------- */

describe('Dashboard tab (the former Metrics view)', () => {
  it('is in the sidebar as Dashboard, with hash #dashboard', () => {
    const out = renderToStaticMarkup(createElement(Console, { view: 'home', d: SAMPLE, link: 'offline', ageMs: null }))
    expect(out).toMatch(/<a href="#dashboard" class="sb-item"[^>]*data-nav="dashboard"/)
    expect(out).toContain('>Dashboard<')
  })

  it('reads the digest range on #dashboard and on its #metrics alias', () => {
    expect(rangeReadsOn('dashboard', 'live')).toBe(true)
    expect(rangeReadsOn('dashboard', 'stale')).toBe(true)
    expect(rangeReadsOn('dashboard', 'offline')).toBe(false)
  })
})
