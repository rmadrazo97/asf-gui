import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ConfigResponse, NeedsYouResponse, StatusItem, StatusResponse } from './api.ts'
import { Agents, Runs, RunsBody } from './AgentsRunsViews.tsx'
import { Console } from './App.tsx'
import { RAIL, resolveView, type View, type ViewAlias } from './nav.ts'
import { SAMPLE, type ConsoleData } from './data.ts'
import { toConsoleData } from './live.ts'
import { chipValues, filterRuns, toAgentCards, toRunViews } from './runs.ts'

const NOW = Date.parse('2026-12-04T14:00:00Z')
const minAgo = (m: number) => new Date(NOW - m * 60_000).toISOString()

/* ---------- fixtures in the /v1 shapes ---------- */

const item = (over: Partial<StatusItem> & Pick<StatusItem, 'key'>): StatusItem => ({
  app: 'asf-gui', state: 'running', reason: null, title: `Title ${over.key}`, runState: 'running', waitKind: null, tier: null,
  prNumber: null, prUrl: null, updatedAt: minAgo(5), origin: 'request', isolation: 'poc-vm', egress: 'open', containment: 'local',
  deniedEgress: null, modelRoute: 'tier/coding-mid', spendUsd: null, reportedUsd: null, wouldAutoMerge: null, autoMergeBlockers: null,
  ...over,
})

const ITEMS: StatusItem[] = [
  item({ key: 'GH-1', state: 'merged', runState: 'done', updatedAt: minAgo(300), prNumber: 11, prUrl: 'https://github.com/example/asf-gui/pull/11', reportedUsd: 0.42, fixSteps: 1 }),
  item({ key: 'GH-2', state: 'in_review', runState: 'waiting', waitKind: 'review', updatedAt: minAgo(30), prNumber: 12, prUrl: 'https://github.com/example/asf-gui/pull/12', reportedUsd: 1.5, fixSteps: 0 }),
  item({ key: 'GH-3', app: 'getrusty', state: 'running', runState: 'running', updatedAt: minAgo(1), reportedUsd: 0.25, fixSteps: 2 }),
  item({ key: 'GH-4', app: 'getrusty', state: 'failed', reason: 'checks', runState: 'failed', updatedAt: minAgo(60), fixSteps: 2 }),
  item({ key: 'GH-5', state: 'queued', runState: 'queued', updatedAt: minAgo(10) }),
  item({ key: 'GH-6', state: 'merged', runState: 'done', origin: 'schedule', updatedAt: minAgo(120) }),
]

const status = (over: Partial<StatusResponse> = {}): StatusResponse => ({
  kind: 'status',
  health: {
    postgres: { status: 'ok' }, vm: { status: 'ok' }, harnessPin: { status: 'ok' }, config: { status: 'ok' }, ciCheck: { status: 'ok' },
    export: { on: false, backlog: 0, oldestAgeSeconds: null }, localMode: { status: 'on' }, extraUsageOffConfirmedAt: null,
  },
  paused: false, pauseReason: null, dailyRuns: { used: 3, cap: 12 },
  liveStep: { key: 'GH-3', kind: 'build', agent: 'core:implementer', startedAt: minAgo(11) },
  slots: { used: 1, cap: 1 },
  reviewAgent: { kit: 'core:verify', state: 'on' },
  items: ITEMS,
  autoMerge: { enabled: false },
  ...over,
})

const needs: NeedsYouResponse = {
  rows: [{ kind: 'failed-run', key: 'GH-4', app: 'getrusty', reason: 'checks', step: 'verify', runId: 'r-4' }],
  briefsTotal: 0, openSessionPrs: 0, sessionLane: null, raisedTotal: 0,
}

const config = (over: Partial<ConfigResponse> = {}): ConfigResponse => ({
  controlRepo: { owner: 'example', name: 'factory-control' }, owner: { login: 'example-owner' },
  appliedCommit: '4c1e9a07b2d3e5f6a7b8', lastFailedCommit: null, problems: [], apps: [{ name: 'asf-gui' }, { name: 'getrusty' }],
  runner: { harnessVersion: '2.1.336', type: 'claude-code', model: 'tier/coding-mid', limits: { maxTurns: 200, timeoutMinutes: 180 } },
  lanes: {
    development: { triggers: ['request'], agent: 'core:implementer', intake: 'core:triage', maxOpenPRs: 10 },
    attended: { triggers: ['session'], maxOpenPRs: 2 },
    curation: { triggers: ['schedule'], agent: 'core:context-review' },
  },
  dailyRunCap: 12, pack: { ref: 'v0.8.0' }, sandbox: { isolation: 'poc-vm' },
  ...over,
})

const live = (s = status(), c: ConfigResponse | null = config()): ConsoleData => toConsoleData({ status: s, needs, digest: null, config: c }, NOW)
const page = (view: View | ViewAlias, d: ConsoleData = live()) => renderToStaticMarkup(createElement(Console, { view, d, link: 'live', ageMs: 0 }))
const html = (el: ReactElement) => renderToStaticMarkup(el)
const rowKeys = (out: string) => [...out.matchAll(/data-run="([^"]+)"/g)].map(m => m[1])
const field = (out: string, key: string, f: string) => {
  const row = new RegExp(`data-run="${key}"[\\s\\S]*?data-f="${f}">([\\s\\S]*?)</span>(?=<span|</div>)`).exec(out)
  return row ? row[1].replace(/<[^>]+>/g, '') : null
}

/* ---------- rail and routing ---------- */

describe('rail', () => {
  const ORDER = ['Home', 'Dashboard', 'Agents', 'Runs', 'Machines', 'Context', 'Health', 'Configuration']

  it('shows exactly Home, Dashboard, Agents, Runs, Machines, Context, Health, Configuration in that order', () => {
    expect(RAIL.map(([, label]) => label)).toEqual(ORDER)
    const out = page('home', SAMPLE)
    const nav = /<nav class="nav">([\s\S]*?)<\/nav>/.exec(out)![1]
    expect([...nav.matchAll(/<span class="lbl">([^<]+)<\/span>/g)].map(m => m[1])).toEqual(ORDER)
    expect([...nav.matchAll(/href="#([^"]+)"/g)].map(m => m[1])).toEqual(['home', 'dashboard', 'agents', 'runs', 'machines', 'context', 'health', 'config'])
  })

  it('opens the former Metrics view at #dashboard and at its #metrics alias', () => {
    expect(resolveView('dashboard')).toBe('dashboard')
    expect(resolveView('metrics')).toBe('dashboard')
    for (const v of ['dashboard', 'metrics'] as const) {
      const out = page(v, SAMPLE)
      expect(out).toContain('<h1>Dashboard</h1>')
      expect(out).toContain('Live steps · slot use')
      expect(out).toContain('<a href="#dashboard" aria-current="page">')
    }
  })

  it('keeps #overview as an alias for Home and sends unknown hashes Home', () => {
    expect(resolveView('overview')).toBe('home')
    expect(resolveView('')).toBe('home')
    expect(resolveView('nope')).toBe('home')
  })

  it('shows placeholders for Machines and Context, and the existing Health and Configuration screens', () => {
    expect(page('machines')).toContain('data-placeholder="machines"')
    expect(page('context')).toContain('data-placeholder="context"')
    const health = page('health')
    expect(health).toContain('<h1>Health</h1>')
    expect(health).toContain('>postgres<')
    const cfg = page('config')
    expect(cfg).toContain('<h1>Configuration</h1>')
    expect(cfg).toContain('Optional modules')
  })
})

/* ---------- Agents ---------- */

describe('Agents (#agents)', () => {
  it('renders one card per lane agent with kit, runner, live step and recent outcomes', () => {
    const out = page('agents')
    expect([...out.matchAll(/data-agent="([^"]+)"/g)].map(m => m[1])).toEqual(['core:implementer', 'core:context-review'])
    const dev = out.slice(out.indexOf('data-agent="core:implementer"'), out.indexOf('data-agent="core:context-review"'))
    expect(dev).toContain('data-f="intake">core:triage<')
    expect(dev).toContain('data-f="review">core:verify · on<')
    expect(dev).toContain('data-f="harness">claude-code 2.1.336<')
    expect(dev).toContain('data-f="model">tier/coding-mid<')
    expect(dev).toContain('data-f="maxTurns">200<')
    expect(dev).toContain('data-f="timeoutMinutes">180<')
    expect(dev).toContain('data-f="slots">1/1<')
    expect(dev).toContain('GH-3 · build')
    expect(dev).toContain('11 min')
    // Recent outcomes: finished runs from request-triggered items, newest first.
    expect(rowKeys(dev)).toEqual(['GH-4', 'GH-1'])
    expect(dev.slice(0, dev.indexOf('data-f="outcomes"'))).not.toContain('unavailable')

    const cur = out.slice(out.indexOf('data-agent="core:context-review"'))
    expect(cur).toContain('Idle: no live step.')
    expect(rowKeys(cur)).toEqual(['GH-6'])
  })

  it('maps cards from the /v1 shapes', () => {
    const runs = toRunViews(status(), NOW, needs)
    const [dev] = toAgentCards(status(), config(), runs, NOW)!
    expect(dev).toMatchObject({
      lane: 'development', agent: 'core:implementer', intake: 'core:triage', review: 'core:verify · on',
      harnessType: 'claude-code', harnessVersion: '2.1.336', modelTier: 'tier/coding-mid', maxTurns: 200, timeoutMinutes: 180,
      now: [{ key: 'GH-3', kind: 'build', elapsed: '11 min' }], slots: '1/1',
    })
  })

  it('shows unavailable for every missing field, never sample values', () => {
    const s = status({ liveStep: undefined, slots: undefined, reviewAgent: undefined })
    delete (s as Partial<StatusResponse>).liveStep
    const c = config({ runner: { harnessVersion: '' }, lanes: { development: { agent: 'core:implementer' } } })
    const out = page('agents', live(s, c))
    for (const f of ['intake', 'review', 'model', 'maxTurns', 'timeoutMinutes', 'slots']) expect(out).toContain(`data-f="${f}">unavailable<`)
    expect(out).toContain('data-f="harness">unavailable unavailable<')
    expect(out).toContain('Live step unavailable.')
    for (const sample of ['claude-code', 'tier/coding-mid', 'core:triage', 'core:verify', '200', '180']) expect(out).not.toContain(`>${sample}<`)
    for (const r of SAMPLE.runList ?? []) expect(out).not.toContain(r.item.title)
  })

  it('says the agents are unavailable when /v1/config did not answer', () => {
    const out = page('agents', live(status(), null))
    expect(out).toContain('Agents unavailable: /v1/config did not answer')
    expect(out).not.toContain('data-agent=')
  })

  it('opens ItemDetailPanel for a recent outcome', () => {
    const out = html(createElement(Agents, { d: live(), initialOpen: 'GH-1' }))
    expect(out).toContain('data-detail="GH-1"')
  })
})

/* ---------- Runs ---------- */

describe('Runs (#runs)', () => {
  it('lists every run: live first, then waiting, then finished', () => {
    const out = page('runs')
    expect(rowKeys(out)).toEqual(['GH-3', 'GH-5', 'GH-2', 'GH-4', 'GH-6', 'GH-1'])
    expect([...out.matchAll(/data-run="[^"]+" data-group="([^"]+)"/g)].map(m => m[1]))
      .toEqual(['live', 'waiting', 'waiting', 'finished', 'finished', 'finished'])
  })

  it('shows key, app, state, wait kind, step, elapsed, PR link, fix steps and cost on each row', () => {
    const out = page('runs')
    expect(field(out, 'GH-3', 'key')).toBe('GH-3')
    expect(field(out, 'GH-3', 'app')).toBe('getrusty')
    expect(field(out, 'GH-3', 'state')).toBe('running')
    expect(field(out, 'GH-3', 'step')).toBe('step build')
    expect(field(out, 'GH-3', 'elapsed')).toBe('elapsed 11 min')
    expect(field(out, 'GH-3', 'fix')).toBe('fix steps 2')
    expect(field(out, 'GH-3', 'cost')).toBe('cost $0.25')
    expect(field(out, 'GH-2', 'wait')).toBe('wait review')
    expect(field(out, 'GH-2', 'pr')).toBe('PR #12')
    expect(out).toContain('href="https://github.com/example/asf-gui/pull/12"')
    expect(field(out, 'GH-4', 'step')).toBe('step verify')
    expect(field(out, 'GH-1', 'cost')).toBe('cost $0.42')
  })

  it('shows unavailable for missing fields, never sample values', () => {
    const bare = { key: 'GH-77', state: 'running', updatedAt: minAgo(1) } as StatusItem
    const out = page('runs', live(status({ items: [bare], liveStep: null }), config()))
    expect(out).toContain('data-run="GH-77" data-group="live"')
    for (const f of ['app', 'wait', 'step', 'elapsed', 'pr', 'fix', 'cost']) expect(field(out, 'GH-77', f)).toMatch(/unavailable$/)
    for (const r of SAMPLE.runList ?? []) expect(out).not.toContain(`data-run="${r.key}"`)
    expect(page('runs', live(status({ items: undefined as never }), config()))).toContain('Run list unavailable')
  })

  it('narrows the list with the state and app filter chips', () => {
    const runs = toRunViews(status(), NOW, needs)
    expect(chipValues(runs, 'state')).toEqual(['running', 'queued', 'waiting', 'failed', 'done'])
    expect(chipValues(runs, 'app')).toEqual(['getrusty', 'asf-gui'])
    expect(filterRuns(runs, { state: 'done', app: null }).map(r => r.key)).toEqual(['GH-6', 'GH-1'])
    expect(filterRuns(runs, { state: null, app: 'getrusty' }).map(r => r.key)).toEqual(['GH-3', 'GH-4'])
    expect(filterRuns(runs, { state: 'failed', app: 'asf-gui' })).toEqual([])
    const out = html(createElement(Runs, { d: live(), initial: { app: 'getrusty' } }))
    expect(rowKeys(out)).toEqual(['GH-3', 'GH-4'])
    expect(out).toContain('data-chip="getrusty" aria-pressed="true"')

    // Clicking a chip asks for the narrowed filter.
    const onFilter = vi.fn()
    const tree = RunsBody({ runs, filter: { state: null, app: null }, openKey: null, onFilter, onOpen: () => {} })
    const chipsEl = find(tree, e => (e.props as { label?: string }).label === 'State')!
    ;(chipsEl.props as { set: (v: string | null) => void }).set('failed')
    expect(onFilter).toHaveBeenCalledWith({ state: 'failed', app: null })
  })

  it('opens ItemDetailPanel for the clicked run', () => {
    const runs = toRunViews(status(), NOW, needs)
    const onOpen = vi.fn()
    const tree = RunsBody({ runs, filter: { state: null, app: null }, openKey: null, onFilter: () => {}, onOpen })
    const row = find(tree, e => (e.props as { run?: { key: string } }).run?.key === 'GH-2')!
    ;(row.props as { onOpen: (k: string) => void }).onOpen('GH-2')
    expect(onOpen).toHaveBeenCalledWith('GH-2')
    // The row's own click handler passes its key.
    const rowOut = html(row)
    expect(rowOut).toContain('role="button"')
    const opened = html(createElement(Runs, { d: live(), initial: { open: 'GH-2' } }))
    expect(opened).toContain('data-detail="GH-2"')
    expect(opened).toContain('role="dialog"')
    expect(opened).toContain('Title GH-2')
  })
})

describe('read-only', () => {
  it('the new screens read only what the console already loads: no fetch of their own', async () => {
    // server/proxy.test.ts pins the four proxy routes; here the new files must not call anything.
    const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(p: URL, enc: 'utf8'): string }
    for (const f of ['./runs.ts', './components.tsx', './AgentsRunsViews.tsx']) {
      const src = fs.readFileSync(new URL(f, import.meta.url), 'utf8')
      expect(src).not.toMatch(/\bfetch\(|XMLHttpRequest|method: 'POST'/)
    }
  })

  it('the Agents and Runs screens offer no write actions', () => {
    const out = page('agents') + page('runs') + html(createElement(Runs, { d: live(), initial: { open: 'GH-2' } }))
    for (const verb of ['factory accept', 'factory answer', 'factory kill', 'gh pr merge', 'method="post"']) expect(out).not.toContain(verb)
  })
})

/** Depth-first search of an unrendered element tree (does not call components). */
function find(node: ReactNode, test: (e: ReactElement) => boolean): ReactElement | null {
  if (Array.isArray(node)) {
    for (const n of node) { const f = find(n, test); if (f) return f }
    return null
  }
  if (!isValidElement(node)) return null
  if (test(node)) return node
  return find((node.props as { children?: ReactNode }).children, test)
}
