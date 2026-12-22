import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ConfigResponse, HistoryRow, StatusItem, StatusResponse } from './api.ts'
import { Agents, Runs, RunsBody } from './AgentsRunsViews.tsx'
import { Console } from './App.tsx'
import { LIVE_CONFIG, LIVE_NEEDS, LIVE_STATUS } from './fixtures/v1-live.ts'
import { agentHash, agentOfHash, ALL_MENU, APP_MENU, appHash, appsRoute, canonicalHash, itemHash, machineHash, machineOfHash, menuEntry, parseAppHash, parseHash, resolveView, SETTINGS, type Section, type View, type ViewAlias } from './nav.ts'
import { SAMPLE, type ConsoleData } from './data.ts'
import { toConsoleData, toItem } from './live.ts'
import { toAgentCards, toRunViews } from './runs.ts'
import { EMPTY_QUERY, queryRuns, statusOf, toRunTable, type RunQuery } from './runsTable.ts'
import { RunsTable } from './components/runs/RunsTable.tsx'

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
  toConsoleData({ status: s, needs: LIVE_NEEDS, config: c }, NOW)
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

  it('in an app scope shows the way back, then Inbox, Runs, Dashboard | Context (CMS), Skills & tools, Pipeline, Machines, Agents | App settings, Security & access', () => {
    expect(APP_MENU.map(g => g.map(([, l]) => l))).toEqual([
      ['Inbox', 'Runs', 'Dashboard'], ['Context', 'Skills & tools', 'Pipeline', 'Machines', 'Agents'], ['App settings', 'Security & access'],
    ])
    const out = scopedPage('asf-gui', 'pipeline')
    expect(out).toContain('<a class="sb-back" href="#apps" data-back="true">')
    const groups = [...out.matchAll(/<div class="sb-group">([\s\S]*?)<\/div>(?=<div class="sb-group">|<\/nav>)/g)].map(m => menu(`<nav class="sb-nav">${m[1]}</nav>`).map(([h]) => h))
    expect(groups).toEqual([
      ['#app/asf-gui/inbox', '#app/asf-gui/runs', '#app/asf-gui/dashboard'],
      ['#app/asf-gui/context', '#app/asf-gui/skills', '#app/asf-gui/pipeline', '#app/asf-gui/machines', '#app/asf-gui/agents'],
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
    expect(out).toContain('<h1>Factory settings</h1>')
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
      expect(out).toContain('<h1>Dashboard</h1>')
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

/** A history row as docs/api/v1-schemas.json gives it. */
const hist = (over: Partial<HistoryRow> & Pick<HistoryRow, 'key' | 'state'>): HistoryRow =>
  ({ app: 'factory', title: `Title of ${over.key}`, reason: null, actor: 'owner', at: '2026-12-09T10:00:00.000Z', prUrl: null, ...over })
const runsOf = (s: StatusResponse = STATUS) => toRunViews(s, NOW)
const body = (over: Partial<Parameters<typeof RunsBody>[0]> = {}) =>
  html(createElement(RunsBody, { runs: runsOf(), query: EMPTY_QUERY, onQuery: () => {}, openKey: null, onOpen: () => {}, now: NOW, ...over }))
/** The text of one column (data-f) of a table row, tags stripped. */
const cell = (out: string, key: string, f: string) => {
  const m = new RegExp(`data-f="${f}"[^>]*>([\\s\\S]*?)</td>`).exec(rowHtml(out, key))
  return m ? m[1].replace(/<[^>]+>/g, '').trim() : null
}

describe('Runs (#runs)', () => {
  it('lists the open items with a run, newest first; open items with no run stay in the Inbox', () => {
    const out = page('runs')
    expect(rowKeys(out)).toEqual(['GH-102', 'GH-100', 'GH-98', 'ASF-6', 'ASF-8'])
    expect(NO_RUN).toHaveLength(10)
    for (const key of NO_RUN) expect(out).not.toContain(`data-run="${key}"`)
    expect(out).toContain('All apps · 5 of 5')
  })

  it('shows each run state as its mark, the request with its key and what it waits for, and its pull request', () => {
    const rows = toRunTable(runsOf(withFinished()), null, null)
    const by = (k: string) => rows.find(r => r.key === k)!
    // GH-100 is the live step: running, and the step column names it.
    expect(by('GH-100')).toMatchObject({ status: 'running', step: 'verify', pr: 25 })
    expect(by('GH-98')).toMatchObject({ status: 'running', step: null, pr: null })
    expect(by('GH-102')).toMatchObject({ status: 'waiting', note: { text: 'waiting · review', bad: false }, prHref: 'https://github.com/rmadrazo97/asf-gui/pull/27' })
    expect(by('GH-90').status).toBe('merged')
    expect(by('GH-95')).toMatchObject({ status: 'failed', note: { text: 'harness', bad: true } })
    expect(statusOf({ ...runsOf().find(r => r.key === 'GH-102')!, wait: 'blocked' })).toBe('blocked')

    const out = page('runs', live(withFinished()))
    expect(rowHtml(out, 'GH-102')).toContain('data-status="waiting"')
    expect(field(out, 'GH-102', 'key')).toBe('GH-102')
    expect(field(out, 'GH-102', 'note')).toBe('waiting · review')
    expect(cell(out, 'GH-102', 'pr')).toBe('#27')
    expect(rowHtml(out, 'GH-102')).toContain('href="https://github.com/rmadrazo97/asf-gui/pull/27" target="_blank" rel="noopener noreferrer"')
    expect(cell(out, 'GH-100', 'step')).toBe('Verify')
    expect(cell(out, 'GH-90', 'step')).toBe('merged')
    expect(cell(out, 'GH-98', 'pr')).toBe('—')
    expect(cell(out, 'GH-102', 'app')).toBe('asf-gui')
    expect(out).not.toContain('unavailable')
  })

  it('shows the progress step and percent when the factory sends them', () => {
    const s = status({ items: STATUS.items.map(i => (i.key === 'GH-98' ? { ...i, progress: { percent: 50, step: 'build' } } : i)) })
    expect(cell(page('runs', live(s)), 'GH-98', 'step')).toBe('Build 50%')
  })

  it('shows spend from spendUsd, never the older reportedUsd figure (an older factory\'s rows, without reportedCostUsd)', () => {
    const s = withFinished(status({ items: STATUS.items.map(i => (i.key === 'GH-98' ? { ...i, spendUsd: 1.84 } : i)) }))
    const out = page('runs', live(s))
    expect(cell(out, 'GH-98', 'spend')).toBe('$1.84')
    // GH-90 reports $0.42 only in reportedUsd: no spend.
    expect(cell(out, 'GH-90', 'spend')).toBe('—')
  })

  it('says who asked, "you" or "agent", from origin', () => {
    const out = page('runs', live(withFinished()))
    expect(cell(out, 'GH-102', 'origin')).toBe('you')
    expect(cell(out, 'GH-95', 'origin')).toBe('agent')
  })

  it('adds finished runs from history once, the status row winning, and fills a merged one from status.merged', () => {
    const merged = toItem({ ...itemOf('GH-102'), key: 'GH-91', state: 'merged', runState: 'done', waitKind: null, origin: 'agent', spendUsd: 0.61, prNumber: 64 }, NOW)
    const history = [
      hist({ key: 'GH-102', state: 'merged' }),
      hist({ key: 'GH-91', state: 'merged', prUrl: 'https://github.com/rmadrazo97/asf-gui/pull/64', at: '2026-12-11T12:00:00.000Z' }),
      hist({ key: 'GH-80', state: 'failed', reason: 'checks', prUrl: 'https://github.com/rmadrazo97/factory/pull/12' }),
      hist({ key: 'GH-70', state: 'taken-back', takenBackBy: 'GH-75', title: null }),
    ]
    const rows = toRunTable(runsOf(), history, [merged])
    expect(rows.filter(r => r.key === 'GH-102')).toHaveLength(1)
    expect(rows.find(r => r.key === 'GH-102')!.source).toBe('status')
    expect(rows.find(r => r.key === 'GH-91')).toMatchObject({ source: 'history', status: 'merged', origin: 'agent', spend: '$0.61', pr: 64 })
    // History alone: who asked and the spend are not in it, so they stay empty; the PR number is read from its address.
    expect(rows.find(r => r.key === 'GH-80')).toMatchObject({ status: 'failed', note: { text: 'checks', bad: true }, origin: null, spend: null, pr: 12 })
    expect(rows.find(r => r.key === 'GH-70')).toMatchObject({ status: 'taken-back', title: 'GH-70', untitled: true, note: { text: 'by GH-75', bad: false } })

    const out = body({ history, merged: [merged] })
    expect(rowKeys(out)).toEqual(['GH-102', 'GH-100', 'GH-98', 'GH-91', 'ASF-6', 'ASF-8', 'GH-80', 'GH-70'])
    expect(cell(out, 'GH-80', 'origin')).toBe('—')
    expect(rowHtml(out, 'GH-80')).toContain('data-source="history"')
  })

  it("without history, status's last merged requests stand in for the finished ones", () => {
    const merged = toItem({ ...itemOf('GH-102'), key: 'GH-91', state: 'merged', runState: 'done', waitKind: null }, NOW)
    expect(toRunTable(runsOf(), null, [merged]).map(r => r.key)).toContain('GH-91')
    expect(toRunTable(runsOf(), [], [merged]).map(r => r.key)).not.toContain('GH-91')
  })

  it('leaves out a history row whose key status lists with no run, and one in a state it does not know', () => {
    const items = live().items
    const noRun = NO_RUN[0]
    expect(items.find(i => i.key === noRun)?.run).toBeNull()
    const history = [
      hist({ key: noRun, state: 'failed', reason: 'checks' }),
      hist({ key: 'GH-81', state: 'paused' as HistoryRow['state'] }),
      hist({ key: 'GH-82', state: 'expired' }),
    ]
    const keys = toRunTable(runsOf(), history, null, items).map(r => r.key)
    expect(keys).not.toContain(noRun)
    expect(keys).not.toContain('GH-81')
    // History carries no run field: a finished request status no longer lists shows, run or not.
    expect(keys).toContain('GH-82')
    expect(() => body({ history, items })).not.toThrow()
    expect(rowKeys(body({ history, items }))).not.toContain('GH-81')
  })

  it('narrows the rows by state, app, who asked and the search, and sorts by any column', () => {
    const rows = toRunTable(runsOf(withFinished()), null, null)
    const keys = (q: Partial<RunQuery>) => queryRuns(rows, { ...EMPTY_QUERY, ...q }).map(r => r.key)
    expect(keys({})).toEqual(['GH-102', 'GH-100', 'GH-98', 'GH-95', 'GH-90', 'ASF-6', 'ASF-8'])
    expect(keys({ status: new Set(['waiting']) })).toEqual(['GH-102', 'ASF-6', 'ASF-8'])
    expect(keys({ status: new Set(['failed', 'merged']) })).toEqual(['GH-95', 'GH-90'])
    expect(keys({ app: new Set(['getrusty']) })).toEqual(['ASF-6', 'ASF-8'])
    expect(keys({ origin: new Set(['agent']) })).toEqual(['GH-95'])
    expect(keys({ q: 'windows' })).toEqual(['ASF-8'])
    expect(keys({ q: 'gh-98' })).toEqual(['GH-98'])
    expect(keys({ sort: 'at', dir: -1 }).at(0)).toBe('ASF-8')
    expect(keys({ sort: 'pr' })).toEqual(['GH-98', 'GH-95', 'GH-100', 'GH-102', 'GH-90', 'ASF-8', 'ASF-6'])

    // The quick chips toggle a state; the column filter lists only the states, apps and askers present.
    const onQuery = vi.fn()
    const tree = RunsTable({ rows, shown: rows, query: EMPTY_QUERY, onQuery, openKey: null, onOpen: () => {}, now: NOW, app: null, hrefOf: k => k, styleOf: () => ({}) })
    const chip = find(tree, e => (e.props as Record<string, unknown>)['data-chip'] === 'failed')!
    ;(chip.props as { onClick: () => void }).onClick()
    expect([...onQuery.mock.calls[0][0].status]).toEqual(['failed'])
    const out = html(tree)
    expect(out).toContain('All apps · 7 of 7')
    for (const s of ['Running', 'Waiting', 'Failed', 'Blocked', 'Merged', 'Cancelled']) expect(out).toContain(`>${s}</button>`)
    expect(html(createElement(Runs, { d: live(), initial: { app: 'getrusty' }, now: NOW }))).toContain('All apps · 2 of 5')
  })

  it('opens the clicked run on its own page, and links each row to its address', () => {
    const onOpen = vi.fn()
    const tree = RunsBody({ runs: runsOf(), query: EMPTY_QUERY, onQuery: () => {}, openKey: null, onOpen, now: NOW })
    const table = find(tree, e => (e.props as { hrefOf?: unknown }).hrefOf !== undefined)!
    ;(table.props as { onOpen: (k: string) => void }).onOpen('GH-102')
    expect(onOpen).toHaveBeenCalledWith('GH-102')
    expect(body()).toContain('href="#runs/GH-102"')
    expect(body({ app: 'asf-gui' })).toContain('href="#app/asf-gui/runs/GH-102"')
    // An open run is its own page (the run-detail page), read from /v1/status {"key"}: no side panel, no table.
    const opened = html(createElement(Runs, { d: live(), initial: { open: 'GH-102' }, now: NOW }))
    expect(opened).toContain('data-run-detail="GH-102"')
    expect(opened).toContain('Reading GH-102 from /v1/status')
    expect(opened).not.toContain('data-panel=')
    expect(opened).not.toContain('data-runs-table')
  })

  it('opens a finished run that only history lists in the same panel, with no write command', () => {
    const history = [hist({ key: 'GH-80', state: 'cancelled', reason: 'closed' })]
    const out = body({ history, openKey: 'GH-80' })
    expect(out).toContain('data-panel="GH-80"')
    expect(out).toContain('data-split="open"')
    expect(out).toContain('Title of GH-80')
    for (const verb of ['<form', 'factory kill', 'gh pr merge']) expect(out).not.toContain(verb)
  })

  it('says the list is not all while history has older pages', () => {
    const rows = toRunTable(runsOf(), null, null)
    const none = { ...EMPTY_QUERY, q: 'no such run' }
    const props = { rows, shown: queryRuns(rows, none), query: none, onQuery: () => {}, openKey: null, onOpen: () => {}, now: NOW, app: null, hrefOf: (k: string) => k, styleOf: () => ({}) }
    expect(html(createElement(RunsTable, props))).toContain('All apps · 0 of 5<')
    const more = html(createElement(RunsTable, { ...props, more: true }))
    expect(more).toContain('All apps · 0 of 5 loaded')
    expect(more).toContain('Older finished runs are not loaded')
  })

  it('in one app hides the App column and its filter', () => {
    const out = body({ app: 'asf-gui' })
    expect(out).not.toContain('data-col="app"')
    expect(out).not.toContain('data-f="app"')
    expect(body()).toContain('data-col="app"')
  })

  it('has a Sort select, an order button and the State, App and By filters for a narrow table, whose header is hidden', () => {
    const rows = toRunTable(runsOf(withFinished()), null, null)
    const onQuery = vi.fn()
    const props = { rows, shown: rows, query: EMPTY_QUERY, onQuery, openKey: null, onOpen: () => {}, now: NOW, app: null as string | null, hrefOf: (k: string) => k, styleOf: () => ({}) }
    const tree = RunsTable(props)
    const prop = (k: string) => (e: ReactElement) => (e.props as Record<string, unknown>)[k] !== undefined
    const sel = find(tree, prop('data-runs-sort'))!
    ;(sel.props as { onChange: (e: unknown) => void }).onChange({ target: { value: 'spend' } })
    expect(onQuery.mock.calls[0][0]).toMatchObject({ sort: 'spend', dir: 1 })
    ;(find(tree, prop('data-runs-dir'))!.props as { onClick: () => void }).onClick()
    expect(onQuery.mock.calls[1][0]).toMatchObject({ sort: 'at', dir: -1 })
    const out = html(tree)
    for (const k of ['status', 'app', 'origin']) expect(out).toContain(`data-narrow-filter="${k}"`)
    for (const l of ['State', 'Request', 'App', 'Step', 'PR', 'By', 'Spend', 'Updated']) expect(out).toContain(`>${l}</option>`)
    const one = html(createElement(RunsTable, { ...props, app: 'asf-gui' }))
    expect(one).not.toContain('data-narrow-filter="app"')
    expect(one).not.toContain('>App</option>')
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

  it('a Machines hash keeps one machine\'s detail, in the all-apps and the app scope', () => {
    expect(machineOfHash('machines/asf-2')).toBe('asf-2')
    expect(machineOfHash('app/shop/machines/asf-ci-1-1797760200')).toBe('asf-ci-1-1797760200')
    expect(machineOfHash('app/shop/machines/slot-1')).toBe('slot-1')
    for (const h of ['machines', 'app/shop/machines', 'runs/asf', 'app/shop/runs/asf', 'machines/-x', 'machines/a b', 'machines/asf/x', 'app/shop/machines/asf/x', 'machinesx/asf', ''])
      expect(machineOfHash(h), h).toBeNull()
    expect(machineHash(null, 'asf')).toBe('#machines/asf')
    expect(machineHash('shop', 'asf-2')).toBe('#app/shop/machines/asf-2')
    expect(machineHash('shop', null)).toBe('#app/shop/machines')
    expect(machineHash(null, 'a b')).toBe('#machines')
    // The address is kept as it is: canonicalHash does not drop the machine.
    expect(canonicalHash('app/shop/machines/asf-2')).toBe('app/shop/machines/asf-2')
    expect(canonicalHash('app/shop/machines/a b')).toBe('app/shop/machines')
    expect(canonicalHash('machines/asf')).toBe('machines/asf')
    expect(parseAppHash('app/shop/machines/asf-2')).toEqual({ app: 'shop', section: 'machines', item: null })
    expect(parseHash('machines/asf')).toEqual({ view: 'machines', item: null })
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

  it('an app\'s Agents keeps /<id> for one agent\'s detail; a malformed id falls back to the list', () => {
    expect(agentOfHash('app/shop/agents/builder')).toBe('builder')
    expect(agentOfHash('app/shop/agents/context-review')).toBe('context-review')
    expect(agentOfHash('app/shop/agents')).toBeNull()
    // The factory's own worker-name rule: letters, digits, `.`, `_`, `-`, not first; up to 100.
    expect(agentOfHash('app/shop/agents/Builder.v2')).toBe('Builder.v2')
    for (const h of ['app/shop/agents/-x', 'app/shop/agents/a b', 'app/shop/agents/__proto__', 'app/shop/agents/x/y', `app/shop/agents/${'a'.repeat(101)}`,
      'app/shop/runs/builder', 'agents/builder', 'app/-x/agents/builder']) expect(agentOfHash(h)).toBeNull()
    // `constructor` is a well-formed id: the screen looks it up with find, so it is just an agent the answer may not hold.
    expect(agentOfHash('app/shop/agents/constructor')).toBe('constructor')
    expect(agentHash('shop')).toBe('#app/shop/agents')
    expect(agentHash('shop', 'builder')).toBe('#app/shop/agents/builder')
    expect(agentHash('shop', '__proto__')).toBe('#app/shop/agents')
    // Round trip: the canonical address keeps the detail, and drops a malformed id.
    expect(canonicalHash('app/shop/agents/builder')).toBe('app/shop/agents/builder')
    expect(agentOfHash(agentHash('shop', 'builder').slice(1))).toBe('builder')
    expect(canonicalHash('app/shop/agents/_bad')).toBe('app/shop/agents')
    expect(canonicalHash('app/shop/agents/a/b')).toBe('app/shop/agents')
    expect(parseAppHash('app/shop/agents/builder')).toEqual({ app: 'shop', section: 'agents', item: null })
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
    // One app's Context is its files browser (its title for screen readers; the header names the app).
    expect(scopedPage('asf-gui', 'context', d)).toMatch(/data-context-browser="asf-gui"[^>]*><h1 class="sr-only" id="cx-title">asf-gui · Context<\/h1>/)
    expect(scopedPage('asf-gui', 'machines', d)).toContain('<h1>Machines</h1>')
    // The Pipeline screen loads on its own (React Flow and ELK), so a server render shows its loading line.
    const pipeline = scopedPage('asf-gui', 'pipeline', d)
    expect(pipeline).toContain('data-loading="pipeline"')
    // Agents loads on its own too (the factory's agents read), so a server render shows its loading line, never a fixed list.
    const agents = scopedPage('asf-gui', 'agents', d)
    expect(agents).toContain('data-loading="agents"')
    expect(agents).not.toContain('data-worker=')
    const settings = scopedPage('asf-gui', 'settings', d)
    expect(settings).toContain('<h1>App settings</h1>')
    expect(settings).toContain('data-app-config="asf-gui"')
    expect(settings).toContain('data-st-row="repo"')
    const security = scopedPage('asf-gui', 'security', d)
    expect(security).toContain('<h1>Security &amp; access</h1>')
    // Security & access reads on its own (the three access reads): a server render shows the switch from /v1/config
    // (no `access` in the capture: off), the owner from it, and the reading lines, never sample people.
    expect(security).toContain('data-switch="off"')
    expect(security).toContain(`data-owner="${CONFIG.owner.login}"`)
    expect(security.match(/data-read-why="loading"/g)).toHaveLength(3)
    const on = scopedPage('asf-gui', 'security', live(STATUS, { ...CONFIG, access: { fromGitHub: true } }))
    expect(on).toContain('data-switch="on"')
    expect(on).not.toContain('data-owner=')
    for (const out of [inbox, pipeline, settings, security]) expect(out).not.toContain('Sample data')
  })

  it('an app the factory does not list says so once the data is in', () => {
    expect(scopedPage('nope', 'inbox')).toContain('data-no-app="nope"')
  })
})
