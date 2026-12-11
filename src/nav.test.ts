import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ConfigResponse, StatusItem, StatusResponse } from './api.ts'
import { Agents, Runs, RunsBody } from './AgentsRunsViews.tsx'
import { Console } from './App.tsx'
import { LIVE_CONFIG, LIVE_NEEDS, LIVE_STATUS } from './fixtures/v1-live.ts'
import { RAIL, resolveView, type View, type ViewAlias } from './nav.ts'
import { SAMPLE, type ConsoleData } from './data.ts'
import { toConsoleData } from './live.ts'
import { chipValues, filterRuns, toAgentCards, toRunViews } from './runs.ts'

/* ---------- fixtures: the live /v1 captures (src/fixtures/v1-live.ts) ---------- */

// 12 minutes after the captured live step (GH-100 verify) started.
const NOW = Date.parse('2026-12-11T18:50:13.264Z')
const STATUS: StatusResponse = LIVE_STATUS
const CONFIG: ConfigResponse = LIVE_CONFIG
const itemOf = (key: string): StatusItem => STATUS.items.find(i => i.key === key)!

/** Variants of captured items, changed only to other values @asf/api allows, for states the capture lacks. */
const MERGED: StatusItem = { ...itemOf('GH-102'), key: 'GH-90', state: 'merged', runState: 'done', waitKind: null, tier: 'approve-merge', reportedUsd: 0.42, updatedAt: '2026-12-11T12:00:00.000Z' }
const FAILED: StatusItem = { ...itemOf('GH-98'), key: 'GH-95', state: 'failed', reason: 'harness', runState: 'failed', origin: 'agent', updatedAt: '2026-12-11T15:00:00.000Z' }
const status = (over: Partial<StatusResponse> = {}): StatusResponse => ({ ...STATUS, ...over })
const withFinished = (s: StatusResponse = STATUS): StatusResponse => ({ ...s, items: [...s.items, MERGED, FAILED] })

const live = (s: StatusResponse = STATUS, c: ConfigResponse | null = CONFIG): ConsoleData =>
  toConsoleData({ status: s, needs: LIVE_NEEDS, digest: null, config: c }, NOW)
const page = (view: View | ViewAlias, d: ConsoleData = live()) => renderToStaticMarkup(createElement(Console, { view, d, link: 'live', ageMs: 0 }))
const html = (el: ReactElement) => renderToStaticMarkup(el)
const rowKeys = (out: string) => [...out.matchAll(/data-run="([^"]+)"/g)].map(m => m[1])
const field = (out: string, key: string, f: string) => {
  const row = new RegExp(`data-run="${key}"[\\s\\S]*?data-f="${f}">([\\s\\S]*?)</span>(?=<span|</div>)`).exec(out)
  return row ? row[1].replace(/<[^>]+>/g, '') : null
}
const rowHtml = (out: string, key: string) => new RegExp(`data-run="${key}"[\\s\\S]*?</div>`).exec(out)![0]
const card = (out: string, id: string) => {
  const at = out.indexOf(`data-agent="${id}"`)
  const next = out.indexOf('data-agent="', at + 1)
  return out.slice(at, next === -1 ? undefined : next)
}

/** Items in the capture with no run: created or triaged; they belong on Home, not Runs. */
const NO_RUN = STATUS.items.filter(i => i.runState === null).map(i => i.key)

/* ---------- rail and routing ---------- */

describe('rail', () => {
  const ORDER = ['Home', 'Dashboard', 'Agents', 'Runs', 'Machines', 'Context', 'Health', 'Configuration']

  it('shows exactly Home, Dashboard, Agents, Runs, Machines, Context, Health, Configuration in that order', () => {
    expect(RAIL.map(([, label]) => label)).toEqual(ORDER)
    for (const d of [SAMPLE, live()]) {
      const nav = /<nav class="nav">([\s\S]*?)<\/nav>/.exec(page('home', d))![1]
      expect([...nav.matchAll(/<span class="lbl">([^<]+)<\/span>/g)].map(m => m[1])).toEqual(ORDER)
      expect([...nav.matchAll(/href="#([^"]+)"/g)].map(m => m[1])).toEqual(['home', 'dashboard', 'agents', 'runs', 'machines', 'context', 'health', 'config'])
    }
  })

  it('opens the former Metrics view at #dashboard and at its #metrics alias', () => {
    expect(resolveView('dashboard')).toBe('dashboard')
    expect(resolveView('metrics')).toBe('dashboard')
    for (const v of ['dashboard', 'metrics'] as const) {
      const out = page(v, SAMPLE)
      expect(out).toContain('<h1>Dashboard</h1>')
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

  it('reads health in its real shapes: ciCheck per app, localMode with its route and protections off', () => {
    const h = live().health
    expect(h.find(l => l.name === 'ciCheck')).toMatchObject({ value: 'ok', tone: 'ok', detail: '3 apps' })
    expect(h.find(l => l.name === 'localMode')).toMatchObject({
      value: 'local', tone: 'warn', detail: 'route seat · off: microvm, egress-proxy, login-separation',
    })
    const failing = status({ health: { ...STATUS.health, ciCheck: [
      ...STATUS.health.ciCheck.slice(1),
      { status: 'fail', app: 'asf-gui', failures: [{ file: '.github/workflows/ci.yml', line: 12, rule: 'ci-check', fix: 'pin the action' }] },
    ] } })
    expect(live(failing).health.find(l => l.name === 'ciCheck')).toMatchObject({ value: 'fail', tone: 'bad', detail: 'asf-gui: 1 failures' })
  })
})

/* ---------- Agents ---------- */

describe('Agents (#agents)', () => {
  it('shows the development lane implementer with the real runner, lane limit and live step', () => {
    const out = page('agents')
    expect([...out.matchAll(/data-agent="([^"]+)"/g)].map(m => m[1])).toEqual(['development', 'attended', 'review'])
    const dev = card(out, 'development')
    expect(dev).toContain('<h2 class="mono">implementer</h2>')
    expect(dev).toContain('data-f="source">core pack<')
    expect(dev).toContain('data-f="kits">implementer · intake triage<')
    expect(dev).toContain('data-f="maxOpenPRs">10<')
    expect(dev).toContain('data-f="harness">claude-code 2.1.336<')
    expect(dev).toContain('data-f="model">tier/coding-mid · claude-opus-5-5<')
    expect(dev).toContain('data-f="maxTurns">200<')
    expect(dev).toContain('data-f="timeoutMinutes">180<')
    expect(dev.replace(/<[^>]+>/g, '')).toContain('now: GH-100 verify, 12 min')
    expect(dev).not.toContain('unavailable')
  })

  it('shows the attended lane as the session lane and the review agent from status.reviewAgent', () => {
    const out = page('agents')
    const att = card(out, 'attended')
    expect(att).toContain('data-lane="attended"')
    expect(att).toContain('data-f="maxOpenPRs">2<')
    expect(att).toContain('>on<')
    expect(card(out, 'review')).toContain('>on<')

    const missing = card(page('agents', live(status({ reviewAgent: { kit: 'missing' } }))), 'review')
    expect(missing).toContain('>kit missing<')
    const { reviewAgent: _, ...noReview } = STATUS
    expect(card(page('agents', live(noReview)), 'review')).toContain('>off<')
    expect(card(page('agents', live(STATUS, { ...CONFIG, lanes: { ...CONFIG.lanes!, attended: null } })), 'attended')).toContain('>off<')
  })

  it('maps cards from the captured /v1 shapes', () => {
    const cards = toAgentCards(STATUS, CONFIG, toRunViews(STATUS, NOW), NOW)!
    expect(cards[0]).toMatchObject({
      id: 'development', agent: 'implementer', intake: 'triage', lane: 'development', maxOpenPRs: 10, state: 'running',
      runner: CONFIG.runner, now: { key: 'GH-100', kind: 'verify', elapsed: '12 min' }, outcomes: [],
    })
    expect(cards[1]).toMatchObject({ id: 'attended', lane: 'attended', maxOpenPRs: 2, state: 'on' })
    expect(cards[2]).toMatchObject({ id: 'review', lane: null, state: 'on' })
  })

  it('says idle with no live step, and shows a triage step on an item that has no run yet', () => {
    expect(card(page('agents', live(status({ liveStep: null }))), 'development').replace(/<[^>]+>/g, '')).toContain('now: idle')
    const triage = status({ liveStep: { key: 'GH-107', kind: 'triage', startedAt: '2026-12-11T18:49:13.264Z' } })
    expect(card(page('agents', live(triage)), 'development').replace(/<[^>]+>/g, '')).toContain('now: GH-107 triage, 1 min')
    expect(rowKeys(page('runs', live(triage)))).not.toContain('GH-107')
  })

  it('lists finished runs as recent outcomes, newest first', () => {
    const dev = card(page('agents', live(withFinished())), 'development')
    expect(rowKeys(dev)).toEqual(['GH-95', 'GH-90'])
    const out = html(createElement(Agents, { d: live(withFinished()), initialOpen: 'GH-90' }))
    expect(out).toContain('data-detail="GH-90"')
  })

  it('shows unavailable for a missing runner, never sample values', () => {
    const out = page('agents', live(STATUS, { ...CONFIG, runner: null }))
    const dev = card(out, 'development')
    for (const f of ['harness', 'model', 'maxTurns', 'timeoutMinutes']) expect(dev).toContain(`data-f="${f}">unavailable<`)
    for (const sample of ['claude-code', 'tier/coding-mid', '200', '180']) expect(dev).not.toContain(`>${sample}<`)
  })

  it('says the agents are unavailable, not "no agents", when /v1/config did not answer or has no lanes', () => {
    const out = page('agents', live(STATUS, null))
    expect(out).toContain('Agents unavailable: /v1/config did not answer')
    expect(out).not.toContain('data-agent=')
    expect(page('agents', live(STATUS, { ...CONFIG, lanes: null }))).toContain('Agents unavailable: /v1/config gave no lanes')
  })
})

/* ---------- Runs ---------- */

describe('Runs (#runs)', () => {
  it('lists only real runs from the capture, grouped live, waiting, finished; items with no run stay on Home', () => {
    const out = page('runs')
    expect(rowKeys(out)).toEqual(['GH-100', 'GH-98', 'GH-102', 'ASF-6', 'ASF-8'])
    expect([...out.matchAll(/data-run="[^"]+" data-group="([^"]+)"/g)].map(m => m[1])).toEqual(['live', 'live', 'waiting', 'waiting', 'waiting'])
    expect(NO_RUN).toHaveLength(10)
    for (const key of NO_RUN) expect(out).not.toContain(`data-run="${key}"`)

    const all = page('runs', live(withFinished()))
    expect(rowKeys(all).slice(-2)).toEqual(['GH-95', 'GH-90'])
    expect(all).toContain('data-run="GH-90" data-group="finished"')
  })

  it('shows step and elapsed only for the live step, and "—" for fix steps', () => {
    const out = page('runs')
    expect(field(out, 'GH-100', 'state')).toBe('waiting')
    expect(field(out, 'GH-100', 'step')).toBe('step verify')
    expect(field(out, 'GH-100', 'elapsed')).toBe('elapsed 12 min')
    expect(field(out, 'GH-100', 'fix')).toBe('fix steps —')
    expect(field(out, 'GH-98', 'state')).toBe('running')
    expect(field(out, 'GH-98', 'step')).toBe('step —')
    expect(field(out, 'GH-98', 'elapsed')).toBe('elapsed —')
    expect(field(out, 'GH-98', 'pr')).toBe('PR —')
    expect(field(out, 'GH-102', 'wait')).toBe('wait review')
    expect(field(out, 'GH-102', 'pr')).toBe('PR #27')
    expect(out).toContain('href="https://github.com/rmadrazo97/asf-gui/pull/27"')
    expect(out).not.toContain('unavailable')
  })

  it('hides cost unless the run reports it', () => {
    const out = page('runs', live(withFinished()))
    for (const key of ['GH-100', 'GH-98', 'GH-102', 'ASF-6', 'ASF-8', 'GH-95']) expect(rowHtml(out, key)).not.toContain('data-f="cost"')
    expect(field(out, 'GH-90', 'cost')).toBe('cost $0.42')
  })

  it('tags each run "by you" or "by agent" from origin', () => {
    const out = page('runs', live(withFinished()))
    expect(field(out, 'GH-102', 'origin')).toBe('by you')
    expect(field(out, 'GH-95', 'origin')).toBe('by agent')
  })

  it('narrows the list with the run state and app filter chips', () => {
    const runs = toRunViews(withFinished(), NOW)
    expect(chipValues(runs, 'state')).toEqual(['waiting', 'running', 'failed', 'done'])
    expect(chipValues(runs, 'app')).toEqual(['asf-gui', 'factory', 'getrusty'])
    expect(filterRuns(runs, { state: 'waiting', app: null }).map(r => r.key)).toEqual(['GH-100', 'GH-102', 'ASF-6', 'ASF-8'])
    expect(filterRuns(runs, { state: null, app: 'getrusty' }).map(r => r.key)).toEqual(['ASF-6', 'ASF-8'])
    expect(filterRuns(runs, { state: 'failed', app: 'getrusty' })).toEqual([])
    const out = html(createElement(Runs, { d: live(), initial: { app: 'getrusty' } }))
    expect(rowKeys(out)).toEqual(['ASF-6', 'ASF-8'])
    expect(out).toContain('data-chip="getrusty" aria-pressed="true"')

    // Clicking a chip asks for the narrowed filter.
    const onFilter = vi.fn()
    const tree = RunsBody({ runs, filter: { state: null, app: null }, openKey: null, onFilter, onOpen: () => {} })
    const chipsEl = find(tree, e => (e.props as { label?: string }).label === 'Run state')!
    ;(chipsEl.props as { set: (v: string | null) => void }).set('failed')
    expect(onFilter).toHaveBeenCalledWith({ state: 'failed', app: null })
  })

  it('opens ItemDetailPanel for the clicked run', () => {
    const runs = toRunViews(STATUS, NOW)
    const onOpen = vi.fn()
    const tree = RunsBody({ runs, filter: { state: null, app: null }, openKey: null, onFilter: () => {}, onOpen })
    const row = find(tree, e => (e.props as { run?: { key: string } }).run?.key === 'GH-102')!
    ;(row.props as { onOpen: (k: string) => void }).onOpen('GH-102')
    expect(onOpen).toHaveBeenCalledWith('GH-102')
    expect(html(row)).toContain('role="button"')
    const opened = html(createElement(Runs, { d: live(), initial: { open: 'GH-102' } }))
    expect(opened).toContain('data-detail="GH-102"')
    expect(opened).toContain('role="dialog"')
    expect(opened).toContain('Console nav v2 part A: new rail order, Agents and Runs screens')
  })

  it('says the run list is unavailable when /v1/status gave no items, never sample runs', () => {
    expect(page('runs', live(status({ items: undefined as never })))).toContain('Run list unavailable')
    const out = page('runs')
    for (const r of SAMPLE.runList ?? []) expect(out).not.toContain(`data-run="${r.key}"`)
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
    const out = page('agents') + page('runs') + html(createElement(Runs, { d: live(), initial: { open: 'GH-102' } }))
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
