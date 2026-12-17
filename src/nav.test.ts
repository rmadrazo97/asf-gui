import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ConfigResponse, StatusItem, StatusResponse } from './api.ts'
import { Agents, Runs, RunsBody } from './AgentsRunsViews.tsx'
import { Console } from './App.tsx'
import { LIVE_CONFIG, LIVE_NEEDS, LIVE_STATUS } from './fixtures/v1-live.ts'
import { ALL_MENU, APP_MENU, appHash, appsRoute, canonicalHash, itemHash, menuEntry, parseAppHash, parseHash, resolveView, SETTINGS, type Section, type View, type ViewAlias } from './nav.ts'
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
const page = (view: View | ViewAlias, d: ConsoleData = live()) => renderToStaticMarkup(createElement(Console, { view, d, link: 'live', ageMs: 0, now: NOW }))
const html = (el: ReactElement) => renderToStaticMarkup(el)
const rowKeys = (out: string) => [...out.matchAll(/data-run="([^"]+)"/g)].map(m => m[1])
/** The HTML of one run row (main's ItemRow, wrapped in a data-run div), up to the next row. */
const rowHtml = (out: string, key: string) => {
  const at = out.indexOf(`data-run="${key}"`)
  expect(at).toBeGreaterThan(-1)
  const next = out.indexOf('data-run="', at + 1)
  return out.slice(at, next === -1 ? undefined : next)
}
/** The text of a tagged field (key, origin, state) in a run row; null when the row has none. */
const field = (out: string, key: string, f: string) => new RegExp(`data-f="${f}">(?:<[^>]+>)*([^<]*)<`).exec(rowHtml(out, key))?.[1] ?? null
/** The row's one-line run sentence. */
const sentence = (out: string, key: string) => /data-sentence="[^"]*">([^<]*)</.exec(rowHtml(out, key))![1]
const card = (out: string, id: string) => {
  const at = out.indexOf(`data-agent="${id}"`)
  const next = out.indexOf('data-agent="', at + 1)
  return out.slice(at, next === -1 ? undefined : next)
}

/** Items in the capture with no run: created or triaged; they belong on Home, not Runs. */
const NO_RUN = STATUS.items.filter(i => i.runState === null).map(i => i.key)

/* ---------- sidebar and routing ---------- */

/** The sidebar menu's entries: [href, label] of each `.sb-item` in the nav. */
const menu = (html: string) => {
  const nav = /<nav class="sb-nav"[^>]*>([\s\S]*?)<\/nav>/.exec(html)![1]
  return [...nav.matchAll(/<a href="([^"]+)" class="sb-item"[\s\S]*?<span class="sb-lbl">([^<]+)<\/span>/g)].map(m => [m[1], m[2]])
}
const scopedPage = (app: string, section: Section, d: ConsoleData = live()) =>
  renderToStaticMarkup(createElement(Console, { view: 'apps', scope: { app, section }, d, link: 'live', ageMs: 0, now: NOW }))

describe('sidebar', () => {
  it('in the all-apps scope shows Home, Inbox, Dashboard and Runs in that order, and Factory settings in the panel below', () => {
    expect(ALL_MENU.map(([, label]) => label)).toEqual(['Home', 'Inbox', 'Dashboard', 'Runs'])
    for (const d of [SAMPLE, live()]) {
      const out = page('home', d)
      expect(menu(out)).toEqual([['#apps', 'Home'], ['#inbox', 'Inbox'], ['#dashboard', 'Dashboard'], ['#runs', 'Runs']])
      expect(out).toMatch(/<section class="sb-factory"[\s\S]*<a href="#settings" class="sb-item"[^>]*>[\s\S]*?Factory settings/)
      // No Search and no New request entry in the sidebar.
      expect(out).not.toMatch(/<aside[\s\S]*(Search|New request)[\s\S]*<\/aside>/)
    }
  })

  it('in an app scope shows the way back, then Inbox, Runs, Dashboard | Context (CMS), Pipeline, Machines, Agents | App settings, Security & access', () => {
    expect(APP_MENU.map(g => g.map(([, l]) => l))).toEqual([
      ['Inbox', 'Runs', 'Dashboard'], ['Context', 'Pipeline', 'Machines', 'Agents'], ['App settings', 'Security & access'],
    ])
    const out = scopedPage('asf-gui', 'pipeline')
    expect(out).toContain('<a class="sb-back" href="#apps" data-back="true">')
    const groups = [...out.matchAll(/<div class="sb-group">([\s\S]*?)<\/div>(?=<div class="sb-group">|<\/nav>)/g)].map(m => menu(`<nav class="sb-nav">${m[1]}</nav>`).map(([h]) => h))
    expect(groups).toEqual([
      ['#app/asf-gui/inbox', '#app/asf-gui/runs', '#app/asf-gui/dashboard'],
      ['#app/asf-gui/context', '#app/asf-gui/pipeline', '#app/asf-gui/machines', '#app/asf-gui/agents'],
      ['#app/asf-gui/settings', '#app/asf-gui/security'],
    ])
    expect(out).toMatch(/data-nav="context"[^>]*>[\s\S]*?<span class="sb-tag"[^>]*>CMS<\/span>/)
    expect([...out.matchAll(/<a href="([^"]+)" class="sb-item" aria-current="page"/g)].map(m => m[1])).toEqual(['#app/asf-gui/pipeline'])
    expect(out).toContain('<div class="crumbs" data-crumbs="true"><a href="#apps" class="proj">All apps</a>')
  })

  it('lists every factory-wide screen on Factory settings, and Factory settings is current while one of them is open', () => {
    const behind: View[] = ['agents', 'machines', 'context', 'health', 'config']
    expect(SETTINGS.map(([id]) => id)).toEqual(behind)
    const out = page('settings')
    expect(out).toContain('<h1 class="title-hello">Factory settings</h1>')
    expect([...out.matchAll(/<a href="#([^"]+)" data-setting=/g)].map(m => m[1])).toEqual(behind)
    for (const v of ['settings', ...behind] as const) {
      expect(menuEntry(v)).toBe('settings')
      expect([...page(v).matchAll(/<a href="([^"]+)" class="sb-item" aria-current="page"/g)].map(m => m[1])).toEqual(['#settings'])
    }
  })

  it('opens Requests and Results under their own names too, with a request when the link has one', () => {
    expect(parseHash('requests')).toEqual({ view: 'home', item: null })
    expect(parseHash('requests/GH-12')).toEqual({ view: 'home', item: 'GH-12' })
    expect(parseHash('results')).toEqual({ view: 'dashboard', item: null })
    expect(parseHash('settings/GH-12')).toEqual({ view: 'settings', item: null })
  })

  it('opens All apps at #apps, #apps/add (the add-an-app dialog) and #apps/<name> (one app)', () => {
    expect(parseHash('apps')).toEqual({ view: 'apps', item: null })
    expect(parseHash('apps/add')).toEqual({ view: 'apps', item: null })
    expect(parseHash('apps/GH-12')).toEqual({ view: 'apps', item: null })
    expect(appsRoute('apps')).toEqual({ add: false, app: null })
    expect(appsRoute('apps/add')).toEqual({ add: true, app: null })
    expect(appsRoute('apps/billing-api')).toEqual({ add: false, app: 'billing-api' })
    for (const h of ['apps/', 'apps/-x', 'apps/a b', 'home/billing-api', 'runs/GH-12', '']) expect(appsRoute(h).app).toBeNull()
    expect(appsRoute('home/add').add).toBe(false)
  })

  it('opens the Dashboard at #dashboard and at its #metrics alias', () => {
    expect(resolveView('dashboard')).toBe('dashboard')
    expect(resolveView('metrics')).toBe('dashboard')
    for (const v of ['dashboard', 'metrics'] as const) {
      const out = page(v, SAMPLE)
      expect(out).toMatch(/<h1[^>]*>Dashboard<\/h1>/)
      expect(out).toContain('<a href="#dashboard" class="sb-item" aria-current="page" data-nav="dashboard">')
    }
  })

  it('keeps #inbox, #overview, #work and #needs as aliases for Home, sends unknown hashes Home and no hash to All apps', () => {
    expect(resolveView('inbox')).toBe('home')
    expect(resolveView('overview')).toBe('home')
    expect(resolveView('work')).toBe('home')
    expect(resolveView('needs')).toBe('home')
    expect(resolveView('')).toBe('apps')
    expect(resolveView('nope')).toBe('home')
  })

  it('opens the Requests page at #home, #inbox, #overview, #work and #needs', () => {
    for (const v of ['home', 'inbox', 'overview', 'work', 'needs'] as const) {
      const out = page(v)
      expect(out).toContain('<h1>Inbox</h1>')
      expect([...out.matchAll(/data-group="([^"]+)"/g)].map(m => m[1])).toEqual(['Needs you', 'Failed', 'Blocked', 'Working', 'Done'])
      expect(out).toContain('<a href="#inbox" class="sb-item" aria-current="page" data-nav="home"')
    }
  })

  it('shows the Machines and Context screens, and the existing Health and Configuration screens', () => {
    const machines = page('machines')
    expect(machines).toContain('<h1>Machines</h1>')
    expect(machines).not.toContain('data-placeholder')
    const context = page('context')
    expect(context).toContain('<h1>Context</h1>')
    expect(context).not.toContain('data-placeholder')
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
    const out = html(createElement(Agents, { d: live(withFinished()), initialOpen: 'GH-90', now: NOW }))
    expect(out).toContain('data-panel="GH-90"')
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

  it('shows step and elapsed only for the live step, and no fix steps (status does not report them)', () => {
    const runs = toRunViews(STATUS, NOW)
    const by = (k: string) => runs.find(r => r.key === k)!
    expect(by('GH-100')).toMatchObject({ state: 'waiting', wait: 'ci', step: 'verify', elapsed: '12 min', pr: 25, fixSteps: null, cost: null })
    expect(by('GH-98')).toMatchObject({ state: 'running', wait: null, step: null, elapsed: null, pr: null, fixSteps: null })
    expect(by('GH-102')).toMatchObject({ wait: 'review', pr: 27, prUrl: 'https://github.com/rmadrazo97/asf-gui/pull/27' })

    const out = page('runs')
    expect(field(out, 'GH-100', 'state')).toBe('waiting')
    expect(sentence(out, 'GH-100')).toBe('run waiting · waiting for ci · step verify, 12 min · PR #25')
    expect(field(out, 'GH-98', 'state')).toBe('running')
    expect(sentence(out, 'GH-98')).toBe('run running')
    expect(sentence(out, 'GH-102')).toBe('run waiting · waiting for review · PR #27')
    expect(field(out, 'GH-102', 'key')).toBe('GH-102')
    expect(out).not.toContain('unavailable')
  })

  it('hides cost unless the run reports it', () => {
    const runs = toRunViews(withFinished(), NOW)
    expect(runs.filter(r => r.cost !== null).map(r => [r.key, r.cost])).toEqual([['GH-90', '$0.42']])
    const out = page('runs', live(withFinished()))
    for (const key of ['GH-100', 'GH-98', 'GH-102', 'ASF-6', 'ASF-8', 'GH-95']) expect(sentence(out, key)).not.toContain('cost')
    expect(sentence(out, 'GH-90')).toBe('run done · PR #27 · cost $0.42')
  })

  it('tags each run "by you" or "by agent" from origin', () => {
    expect(toRunViews(withFinished(), NOW).filter(r => r.key === 'GH-102' || r.key === 'GH-95').map(r => r.origin)).toEqual(['person', 'agent'])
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
    const out = html(createElement(Runs, { d: live(), initial: { app: 'getrusty' }, now: NOW }))
    expect(rowKeys(out)).toEqual(['ASF-6', 'ASF-8'])
    // The chips are main's StatusChip, with the count each would show.
    expect(out).toContain('aria-pressed="true" data-chip="getrusty"')
    expect(out).toMatch(/data-chip="factory"[\s\S]*?>factory<\/span><span[^>]*>1<\/span>/)

    // Clicking a chip asks for the narrowed filter.
    const onFilter = vi.fn()
    const tree = RunsBody({ runs, filter: { state: null, app: null }, openKey: null, onFilter, onOpen: () => {}, now: NOW })
    const chipsEl = find(tree, e => (e.props as { label?: string }).label === 'Run state')!
    ;(chipsEl.props as { set: (v: string | null) => void }).set('failed')
    expect(onFilter).toHaveBeenCalledWith({ state: 'failed', app: null })
  })

  it("opens main's ItemDetailPanel for the clicked run", () => {
    const runs = toRunViews(STATUS, NOW)
    const onOpen = vi.fn()
    const tree = RunsBody({ runs, filter: { state: null, app: null }, openKey: null, onFilter: () => {}, onOpen, now: NOW })
    const row = find(tree, e => (e.props as { run?: { key: string } }).run?.key === 'GH-102')!
    ;(row.props as { onOpen: (k: string) => void }).onOpen('GH-102')
    expect(onOpen).toHaveBeenCalledWith('GH-102')
    expect(html(row)).toContain('<button type="button" data-row="GH-102"')
    const opened = html(createElement(Runs, { d: live(), initial: { open: 'GH-102' }, now: NOW }))
    expect(opened).toContain('data-panel="GH-102"')
    expect(opened).toContain('data-split="open"')
    expect(opened).toContain('Console nav v2 part A: new rail order, Agents and Runs screens')
  })

  it('says the run list is unavailable when /v1/status gave no items, never sample runs', () => {
    expect(page('runs', live(status({ items: undefined as never })))).toContain('Run list unavailable')
    const out = page('runs')
    for (const r of SAMPLE.runList ?? []) expect(out).not.toContain(`data-run="${r.key}"`)
  })
})

describe('read-only', () => {
  it('the Agents and Runs files call no fetch themselves: an open run is read through useItemDetail', async () => {
    // server/proxy.test.ts pins the proxy routes; AgentsRunsViews.test.tsx pins the reads an open run makes.
    const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(p: URL, enc: 'utf8'): string }
    for (const f of ['./runs.ts', './AgentsRunsViews.tsx', './components/StatePill.tsx', './components/OriginTag.tsx']) {
      const src = fs.readFileSync(new URL(f, import.meta.url), 'utf8')
      expect(src).not.toMatch(/\bfetch\(|XMLHttpRequest|method: 'POST'/)
    }
  })

  it('the Agents and Runs screens have no forms and no write buttons (commands are only shown to copy)', () => {
    const out = page('agents') + page('runs') + html(createElement(Runs, { d: live(), initial: { open: 'GH-102' }, now: NOW }))
    for (const verb of ['<form', 'method="post"', 'factory kill', 'gh pr merge']) expect(out).not.toContain(verb)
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

describe('item deep links: #<screen>/<KEY>', () => {
  it('parseHash gives the screen and the item key', () => {
    expect(parseHash('runs/GH-12')).toEqual({ view: 'runs', item: 'GH-12' })
    expect(parseHash('agents/GETRUSTY-54')).toEqual({ view: 'agents', item: 'GETRUSTY-54' })
    expect(parseHash('home/ASF-6')).toEqual({ view: 'home', item: 'ASF-6' })
    expect(parseHash('work/GH-100')).toEqual({ view: 'home', item: 'GH-100' })
  })

  it('resolves aliases and unknown hashes as before, with no item', () => {
    for (const h of ['', 'home', 'dashboard', 'agents', 'runs', 'machines', 'context', 'health', 'config', 'inbox', 'overview', 'work', 'needs', 'metrics', 'nope']) {
      expect(parseHash(h)).toEqual({ view: resolveView(h), item: null })
    }
    expect(parseHash('nope/GH-12')).toEqual({ view: 'home', item: null })
  })

  it('a name every object inherits is an unknown hash too', () => {
    for (const h of ['constructor', 'toString', '__proto__', 'constructor/GH-12']) expect(parseHash(h)).toEqual({ view: 'home', item: null })
  })

  it('a malformed key, or a screen with no panel, gives item: null', () => {
    for (const h of ['runs/gh-12', 'runs/GH12', 'runs/GH-', 'runs/GH-012', 'runs/-12', 'runs/GH-12/x', 'runs/', 'runs/GH-1a']) {
      expect(parseHash(h)).toEqual({ view: 'runs', item: null })
    }
    expect(parseHash('config/GH-12')).toEqual({ view: 'config', item: null })
  })

  it('itemHash writes the link parseHash reads; Home is written as #inbox', () => {
    expect(itemHash('home', 'GH-12')).toBe('#inbox/GH-12')
    expect(itemHash('home', null)).toBe('#inbox')
    expect(itemHash('runs', 'GH-12')).toBe('#runs/GH-12')
    expect(itemHash('runs', null)).toBe('#runs')
    expect(itemHash('health', 'GH-12')).toBe('#health')
    expect(parseHash(itemHash('agents', 'GH-102').slice(1))).toEqual({ view: 'agents', item: 'GH-102' })
  })
})

describe('app scope: #app/<name>/<section>', () => {
  it('parseAppHash gives the app, the section and, on Inbox and Runs, the item', () => {
    expect(parseAppHash('app/asf-gui/runs')).toEqual({ app: 'asf-gui', section: 'runs', item: null })
    expect(parseAppHash('app/asf-gui/runs/GH-12')).toEqual({ app: 'asf-gui', section: 'runs', item: 'GH-12' })
    expect(parseAppHash('app/asf-gui/inbox/GH-12')).toEqual({ app: 'asf-gui', section: 'inbox', item: 'GH-12' })
    expect(parseAppHash('app/asf-gui/security')).toEqual({ app: 'asf-gui', section: 'security', item: null })
    // A section with no rows takes no item; no section, or an unknown one, is the Inbox.
    expect(parseAppHash('app/asf-gui/pipeline/GH-12')).toEqual({ app: 'asf-gui', section: 'pipeline', item: null })
    expect(parseAppHash('app/asf-gui')).toEqual({ app: 'asf-gui', section: 'inbox', item: null })
    expect(parseAppHash('app/asf-gui/nope')).toEqual({ app: 'asf-gui', section: 'inbox', item: null })
    expect(parseAppHash('app/asf-gui/runs/GH-12/x')).toEqual({ app: 'asf-gui', section: 'runs', item: null })
    for (const h of ['app/', 'app/-x/inbox', 'app/a b', 'apps/asf-gui', 'runs/GH-12', '']) expect(parseAppHash(h)).toBeNull()
  })

  it('appHash writes the link parseAppHash reads', () => {
    expect(appHash('asf-gui')).toBe('#app/asf-gui/inbox')
    expect(appHash('asf-gui', 'runs', 'GH-12')).toBe('#app/asf-gui/runs/GH-12')
    expect(appHash('asf-gui', 'machines', 'GH-12')).toBe('#app/asf-gui/machines')
    expect(parseAppHash(appHash('asf-gui', 'inbox', 'GH-7').slice(1))).toEqual({ app: 'asf-gui', section: 'inbox', item: 'GH-7' })
  })

  it('canonicalHash moves old addresses to the new ones and leaves the rest', () => {
    expect(canonicalHash('apps/billing-api')).toBe('app/billing-api/inbox')
    expect(canonicalHash('app/billing-api')).toBe('app/billing-api/inbox')
    for (const h of ['home', 'requests', 'overview', 'work', 'needs']) expect(canonicalHash(h)).toBe('inbox')
    expect(canonicalHash('home/GH-12')).toBe('inbox/GH-12')
    expect(canonicalHash('requests/GH-12')).toBe('inbox/GH-12')
    expect(canonicalHash('results')).toBe('dashboard')
    expect(canonicalHash('metrics')).toBe('dashboard')
    for (const h of ['', 'apps', 'apps/add', 'inbox', 'inbox/GH-12', 'runs/GH-12', 'settings', 'agents', 'config', 'nope', 'app/asf-gui/runs/GH-1']) {
      expect(canonicalHash(h)).toBe(h)
    }
  })

  it('each section shows its screen for that app only, or its own page; no sample data in live mode', () => {
    const d = live()
    const inbox = scopedPage('asf-gui', 'inbox', d)
    expect(inbox).toContain('asf-gui · Inbox</h1>')
    // One app's Inbox shows no app chips: every row is that app's.
    expect(inbox).not.toContain('data-app=')
    const apps = [...inbox.matchAll(/data-row-app="([^"]+)"/g)].map(m => m[1])
    expect(apps.length).toBeGreaterThan(0)
    expect(new Set(apps)).toEqual(new Set(['asf-gui']))
    expect(scopedPage('asf-gui', 'runs', d)).toContain('<h1 class="title-list">Runs</h1>')
    expect(scopedPage('asf-gui', 'dashboard', d)).toMatch(/data-view="dashboard"[\s\S]*data-app-picker[^>]*>.*asf-gui/)
    expect(scopedPage('asf-gui', 'context', d)).toContain('<h1>Context</h1>')
    expect(scopedPage('asf-gui', 'machines', d)).toContain('<h1>Machines</h1>')
    const pipeline = scopedPage('asf-gui', 'pipeline', d)
    expect([...pipeline.matchAll(/data-stage="([^"]+)"/g)].map(m => m[1])).toEqual(['triage', 'spec', 'build', 'verify', 'fix', 'review', 'merge'])
    expect([...scopedPage('asf-gui', 'agents', d).matchAll(/data-worker="([^"]+)"/g)]).toHaveLength(11)
    const settings = scopedPage('asf-gui', 'settings', d)
    expect(settings).toContain('<h1>App settings</h1>')
    expect(settings).toContain('<dt class="mono">name</dt><dd class="mono">asf-gui</dd>')
    const security = scopedPage('asf-gui', 'security', d)
    expect(security).toContain('<h1>Security &amp; access</h1>')
    // The capture has no decisionDoors and no levels: both say "not reported".
    expect(security.match(/data-not-reported/g)).toHaveLength(2)
    const doors = scopedPage('asf-gui', 'security', live(STATUS, { ...CONFIG, decisionDoors: { doors: ['cli', 'console'], origin: 'policy' } }))
    expect([...doors.matchAll(/data-door="([^"]+)"/g)].map(m => m[1])).toEqual(['cli', 'console'])
    expect(doors).toContain('set by policy')
    for (const out of [inbox, pipeline, settings, security]) expect(out).not.toContain('Sample data')
  })

  it('an app the factory does not list says so once the data is in', () => {
    expect(scopedPage('nope', 'inbox')).toContain('data-no-app="nope"')
  })
})
