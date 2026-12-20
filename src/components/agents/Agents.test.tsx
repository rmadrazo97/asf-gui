// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toAgents } from '../../agents.ts'
import type { AgentRow, AgentsResponse } from '../../agentsApi.ts'
import { AGENTS_RESPONSE } from '../../fixtures/v1-agents.ts'
import type { Fetch } from '../../useItemDetail.ts'
import { AgentsView, AppAgents } from './AgentsScreen.tsx'

afterEach(() => { cleanup(); vi.useRealTimers() })

const NOW = Date.parse('2026-12-20T12:00:00Z')
const json = (status: number, b: unknown) => new Response(typeof b === 'string' ? b : JSON.stringify(b), { status })
const answering = (body: unknown, status = 200): { f: Fetch; calls: { path: string; body: unknown }[] } => {
  const calls: { path: string; body: unknown }[] = []
  const f: Fetch = async (path, init) => { calls.push({ path, body: JSON.parse(String(init?.body)) }); return json(status, body) }
  return { f, calls }
}
const view = (agent: string | null = null, r: AgentsResponse = AGENTS_RESPONSE, stale = false) =>
  render(<AgentsView a={toAgents(r)!} app="shop" agent={agent} now={NOW} stale={stale} />).container
const q = (c: HTMLElement, sel: string) => c.querySelector<HTMLElement>(sel)
const texts = (c: HTMLElement, sel: string) => [...c.querySelectorAll(sel)].map(e => e.textContent)
const card = (c: HTMLElement, id: string) => [...c.querySelectorAll<HTMLElement>('[data-agent-card]')].find(e => e.dataset.agentCard === id)!
const withAgents = (agents: AgentRow[], x: Partial<AgentsResponse> = {}): AgentsResponse => ({ ...AGENTS_RESPONSE, agents, ...x })

describe('Agents screen: the read and its states', () => {
  it('reads POST /v1/agents {app} and shows the list', async () => {
    const { f, calls } = answering(AGENTS_RESPONSE)
    const { container } = render(<AppAgents app="shop" live f={f} now={NOW} />)
    expect(q(container, '[data-loading="agents"]')).toBeTruthy()
    await waitFor(() => expect(q(container, '[data-agent-card="builder"]')).toBeTruthy())
    expect(calls).toEqual([{ path: '/v1/agents', body: { app: 'shop' } }])
    expect(q(container, 'h1')?.textContent).toBe('Agents 11')
  })
  it.each([
    ['off', 404, { error: { code: 'not-found', message: 'no such action' } }, '[data-agents-off]', 'This factory does not serve agents yet.'],
    ['not-found', 404, { error: { code: 'not-found', message: 'no such app' } }, '[data-read-unavailable="agents"]', 'The factory does not know this app.'],
    ['unavailable', 503, { error: { code: 'unavailable', message: 'the packs could not be read' } }, '[data-agents-unavailable]', 'Agents unavailable: the packs could not be read'],
    ['failed', 500, 'oops', '[data-read-unavailable="agents"]', 'Agents unavailable: the factory did not answer.'],
    ['not an answer', 200, { nope: 1 }, '[data-read-unavailable="agents"]', 'Agents unavailable: the factory did not answer.'],
  ])('%s', async (_n, status, body, sel, text) => {
    const { f } = answering(body, status)
    const { container } = render(<AppAgents app="shop" live f={f} now={NOW} />)
    await waitFor(() => expect(q(container, sel)?.textContent).toBe(text))
  })
  it('off is not asked again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { f, calls } = answering({ error: { code: 'not-found', message: 'no such action' } }, 404)
    const { container } = render(<AppAgents app="shop" live f={f} now={NOW} />)
    await waitFor(() => expect(q(container, '[data-agents-off]')).toBeTruthy())
    await act(async () => { await vi.advanceTimersByTimeAsync(130_000) })
    expect(calls).toHaveLength(1)
  })
  it('offline after a read: the last answer stays, marked stale', async () => {
    const { f } = answering(AGENTS_RESPONSE)
    const { container, rerender } = render(<AppAgents app="shop" live f={f} now={NOW} />)
    await waitFor(() => expect(q(container, '[data-agent-card="builder"]')).toBeTruthy())
    rerender(<AppAgents app="shop" live offline f={f} now={NOW} />)
    expect(q(container, '[data-out-of-date="agents"]')).toBeTruthy()
    expect(q(container, '[data-agent-card="builder"]')).toBeTruthy()
  })
  it('offline: unreachable when never read; not live: no sample data', () => {
    const { f, calls } = answering(AGENTS_RESPONSE)
    const a = render(<AppAgents app="shop" live offline f={f} now={NOW} />).container
    expect(q(a, '[data-read-unavailable="agents"]')?.textContent).toBe("Agents unavailable: the factory can't be reached.")
    cleanup()
    const b = render(<AppAgents app="shop" live={false} f={f} now={NOW} />).container
    expect(q(b, '[data-not-live]')).toBeTruthy()
    expect(calls).toHaveLength(0)
  })
  it('a later failed read keeps the last answer, marked stale; a new live step reads again', async () => {
    let n = 0
    const f: Fetch = async () => (n++ === 0 ? json(200, AGENTS_RESPONSE) : json(500, 'x'))
    const { container, rerender } = render(<AppAgents app="shop" live f={f} now={NOW} liveKey="SHOP-8" />)
    await waitFor(() => expect(q(container, '[data-agent-card="builder"]')).toBeTruthy())
    rerender(<AppAgents app="shop" live f={f} now={NOW} liveKey="SHOP-9" />)
    await waitFor(() => expect(q(container, '[data-out-of-date="agents"]')).toBeTruthy())
    expect(n).toBe(2)
    expect(q(container, '[data-agent-card="builder"]')).toBeTruthy()
  })
  it('stale data says so; an empty answer says no agents', () => {
    expect(q(view(null, AGENTS_RESPONSE, true), '[data-out-of-date="agents"]')).toBeTruthy()
    cleanup()
    const c = view(null, withAgents([]))
    expect(q(c, '[data-agents-empty]')?.textContent).toBe('The factory reports no agents.')
    expect(q(c, '[data-group]')).toBeNull()
  })
  it('more agents than the read sends: a note', () => {
    expect(q(view(null, { ...AGENTS_RESPONSE, agentsTruncated: true }), '[data-agents-truncated]')).toBeTruthy()
  })
})

describe('Agents screen: the list', () => {
  it('the header: counts, the unpinned pack, the working agent, the runtime chip to Machines, Read-only', () => {
    const c = view()
    expect(q(c, '[data-counts]')?.textContent).toBe('7 active · 3 off · 1 not reported')
    expect(texts(c, '[data-unpinned]')).toEqual(['· security pack not pinned'])
    expect(q(c, '[data-working="builder"]')?.textContent).toBe('builder on SHOP-8, SHOP-11')
    expect(q(c, '[data-working] [data-pulse]')).toBeTruthy()
    expect(q(c, '[data-runtime]')?.getAttribute('href')).toBe('#app/shop/machines')
    expect(q(c, '[data-runtime]')?.textContent).toBe('Example Harness 3.1.4 · example-model-7')
    expect(q(c, '[data-agents-readonly]')?.textContent).toBe('Read-only')
  })
  it('none working now', () => {
    const c = view(null, withAgents(AGENTS_RESPONSE.agents.map(a => ({ ...a, live: [] }))))
    expect(q(c, '[data-none-working]')?.textContent).toBe('· none working now')
  })
  it('groups by kind with their captions; an empty group is not drawn', () => {
    const c = view()
    expect(texts(c, '[data-group]')).toEqual([
      'With a charterTheir own written rules, on top of the stage prompt',
      'ComposedBuilt from a stage prompt and skills',
      'No modelDeterministic: nothing is sent to a modelforemanMoves each request from step to step by fixed rulescuratorTidies the notes of an app on a timerOff',
    ])
    cleanup()
    const d = view(null, withAgents(AGENTS_RESPONSE.agents.filter(a => a.kind !== 'composed')))
    expect([...d.querySelectorAll<HTMLElement>('[data-group]')].map(g => g.dataset.group)).toEqual(['charter', 'engine'])
  })
  it('a card is one link named with its id, status and reason; off shows its reason', () => {
    const c = view()
    const b = card(c, 'builder')
    expect(b.tagName).toBe('A')
    expect(b.getAttribute('href')).toBe('#app/shop/agents/builder')
    expect(b.getAttribute('aria-label')).toBe('builder, Active: Runs on the development lane')
    expect(b.querySelectorAll('a, button')).toHaveLength(0)
    expect(q(b, '[data-reason]')).toBeNull()
    const m = card(c, 'mender')
    expect(m.dataset.off).toBe('true')
    expect(q(m, '[data-reason]')?.textContent).toBe('Event triggers are off in every app')
    expect(q(card(c, 'watch'), '[data-status]')?.textContent).toBe('Not reported')
  })
  it('the handoff line: two a side, then …; start and done in words', () => {
    const c = view()
    expect(q(card(c, 'builder'), '[data-handoff]')?.textContent).toBe('planner, spec …→builder→checker')
    expect(q(card(c, 'planner'), '[data-handoff]')?.textContent).toBe('a request→planner→done, spec …')
    expect(q(card(c, 'helper'), '[data-handoff]')?.textContent).toBe('starts here→helper→done')
  })
  it('the footer: live key and stage, nevers, tools (not allowed visible), waits, steps', () => {
    const c = view()
    const b = card(c, 'builder')
    expect(q(b, '[data-live-line]')?.textContent).toBe('SHOP-8 · Fix, SHOP-11 · Build')
    expect(q(b, '[data-nevers]')?.textContent).toBe('3 nevers')
    expect(q(b, '[data-tool="raise"]')?.textContent).toBe('raise not allowed')
    expect(q(b, '[data-tool="raise"] s')?.textContent).toBe('raise')
    expect(q(b, '[data-steps]')?.textContent).toBe('21 in 30d')
    expect(q(card(c, 'mender'), '[data-tool="raise"]')?.textContent).toBe('raise')
    expect(q(card(c, 'helper'), '[data-tool="raise"]')?.textContent).toBe('raise · not reported')
    expect(q(card(c, 'helper'), '[data-nevers]')).toBeNull()
    expect(q(card(c, 'planner'), '[data-no-tools]')?.textContent).toBe('None of its own')
    expect(q(card(c, 'planner'), '[data-waits]')?.textContent).toBe('may wait on you')
    expect(q(card(c, 'reviewer'), '[data-steps]')).toBeNull()
  })
  it('no forms, inputs or write buttons anywhere', () => {
    for (const id of [null, 'builder', 'planner', 'foreman']) {
      const c = view(id)
      expect(c.querySelectorAll('form, input, textarea, select')).toHaveLength(0)
      expect(texts(c, 'button').filter(t => !/^(Read|Source|Read-only)$/.test(t ?? ''))).toEqual([])
      cleanup()
    }
  })
  it('Read-only copy by mode; the pin is left out when the core pack is not pinned', () => {
    const c = view()
    fireEvent.focus(q(c, '[data-agents-readonly]')!)
    expect(document.querySelector('[data-ro-panel]')?.textContent).toContain('pinned packs (@0a1b2c3)')
    cleanup()
    const d = view(null, { ...AGENTS_RESPONSE, mode: 'ofs' })
    fireEvent.focus(q(d, '[data-agents-readonly]')!)
    expect(document.querySelector('[data-ro-panel]')?.textContent).toContain('Workers are files in .factory/workers/')
    cleanup()
    const e = view(null, { ...AGENTS_RESPONSE, packs: [] })
    fireEvent.focus(q(e, '[data-agents-readonly]')!)
    expect(document.querySelector('[data-ro-panel]')?.textContent).toContain('markdown files in the pinned packs; stages')
  })
})

describe('Agents screen: one agent', () => {
  it('an agent with a charter: hero, flow, stack, Runs as, charter with its Never band, side', () => {
    const c = view('builder')
    expect(q(c, '[data-agent-heading]')?.textContent).toBe('buildercore:builder')
    expect(document.activeElement).toBe(q(c, '[data-agent-heading]'))
    expect(texts(c, '[data-chips] span')).toEqual(['With a charter', 'core pack', 'role: agent', 'Build · Fix · Conflict fix', 'tool: raise'])
    expect(texts(c, '.ag-hero-s [data-live-line]')).toEqual(['Working on SHOP-8 · Fix · 12 min', 'Working on SHOP-11 · Build'])
    // Every from and next, no cap; agent nodes are links, the others are not focusable.
    expect(texts(c, '[data-from] [data-node]')).toEqual(['planner', 'spec', 'checker', 'reviewer'])
    expect([...c.querySelectorAll('[data-from] [data-node]')].every(n => n.tagName === 'A')).toBe(true)
    expect(q(c, '[data-node-me]')?.textContent).toBe('builder')
    expect([...c.querySelectorAll('[data-stack] [data-layer]')].map(l => l.getAttribute('data-layer')))
      .toEqual(['stage-prompt', 'charter', 'checks-rule', 'raise-skill', 'app-skill'])
    expect(q(c, '[data-layer="charter"] .ag-d')?.textContent).toBe('Who it is, what it delivers, 3 nevers, when it stops.')
    expect(q(c, '[data-layer="checks-rule"] [data-condition]')?.textContent).toBe('Every build and fix step (the never-weaken-a-check rule)')
    expect(q(c, '[data-layer="checks-rule"] [data-joins]')?.textContent).toBe('Joins Build, Fix')
    expect(q(c, '[data-layer="stage-prompt"] [data-joins]')?.textContent).toBe('Joins Build')
    expect(q(c, '[data-layer="app-skill"] [data-apps]')?.textContent).toBe('Attached by shop')
    expect(q(c, '[data-runs-as] .ag-run-main')?.textContent)
      .toBe('Example Harness 3.1.4 · example-model-7 (tier/large) · seat, uncounted · on seat-box · 150 turns (build, fix, onboard) · 90 min')
    expect(q(c, '[data-stage-run="build"]')?.textContent)
      .toBe('Build tools Read, Edit, Bash · MCP get_step_input · turns runner limit (150) · writes the repo, except forbidden paths')
    expect(q(c, '[data-stage-run="fix"]')?.textContent)
      .toBe('Fix tools none · MCP box_read, box_edit · turns runner limit (150) · writes the repo, except forbidden paths')
    expect(q(c, '[data-sandbox]')?.textContent).toBe('Sandbox: vm, egress package-mirrors (registry.example.org) · delivered: poc-vm, egress package-mirrors')
    expect(q(c, '[data-autonomy]')?.textContent).toBe('Autonomy: 3 fix steps · 2 conflict-fix steps · raises 2 a day at most · 5 raised open at most')
    expect(q(c, '[data-never-band]')?.textContent).toBe('Never')
    expect(q(c, '[data-never] li')?.textContent).toBe('Never edit a file the brief leaves out.')
    expect(c.querySelectorAll('[data-never]')).toHaveLength(1)
    expect(q(c, '[data-open-github]')?.getAttribute('href')).toMatch(/^https:\/\/github\.com\/example\/factory-packs\/blob\//)
    expect(q(c, '[data-open-github]')?.getAttribute('target')).toBe('_blank')
    expect(q(c, '[data-open-github]')?.getAttribute('rel')).toBe('noopener noreferrer')
    expect(q(c, '[data-stat="conflict-fix"]')?.textContent).toBe('Conflict fixcounted with Fix')
    expect(q(c, '[data-tool-row="raise"]')?.textContent).toBe('raiseNot allowedNot in the tool ceiling of the policy')
    expect(q(c, '[data-raise-caps]')?.textContent).toBe('Raise caps2 a day · 5 open')
    expect(q(c, '[data-step-input]')).toBeTruthy()
    expect(q(c, '[data-lane="agent"]')?.textContent).toBe('development · agentrequests · 4 open PRs')
    expect(q(c, '[data-pin]')?.textContent).toBe('pinned @0a1b2c3')
  })
  it('Source shows the raw markdown with line numbers', () => {
    const c = view('builder')
    fireEvent.click([...c.querySelectorAll('button')].find(b => b.textContent === 'Source')!)
    expect(q(c, '[data-source] .ag-srch')?.textContent).toBe('packs/core/agents/builder.md')
    const first = q(c, '[data-source] .ag-srcl')
    expect(first?.textContent).toBe('1# Builder\n')
    expect(q(c, '[role="group"][aria-label="Charter view"]')).toBeTruthy()
  })
  it('a composed worker: gates, start node, its definition and skills, no get_step_input without MCP', () => {
    const c = view('planner')
    expect(texts(c, '[data-from] [data-node]')).toEqual(['a request'])
    expect(q(c, '[data-from] [data-node]')?.tagName).toBe('SPAN')
    expect(texts(c, '[data-next] [data-node]')).toEqual(['done', 'spec', 'builder'])
    expect(texts(c, '[data-gate]')).toEqual(['May: you accept the brief'])
    expect(q(c, '[data-gate]')?.tagName).toBe('SPAN')
    expect(q(c, '[data-no-charter]')).toBeTruthy()
    expect(q(c, '[data-skill="kit-plan"]')?.textContent).toBe('kit-planTurns a request into a short plan with a goal and its checks.')
    expect(q(c, '[data-step-input]')).toBeNull()
    expect(q(c, '[data-stage-run="triage"]')?.textContent).toBe('Triage tools Read · MCP no · turns 2 to 4 · writes nothing')
    expect(q(c, '[data-lane="intake"]')?.textContent).toBe('development · intakerequests · 4 open PRs')
    fireEvent.click([...c.querySelectorAll('button')].find(b => b.textContent === 'Source')!)
    expect(texts(c, '[data-source] .ag-srcl')).toEqual(['1# Triage\n', '2\n', '3Read the request. Write a brief.\n'])
  })
  it('gate labels on another agent: the core id, and any other id', () => {
    const c = view('checker')
    expect(texts(c, '[data-gate]')).toEqual(['May: you approve the merge', 'Waits on you'])
  })
  it('an engine: nothing is sent to a model, no charter, its fixed line', () => {
    const c = view('curator')
    expect(q(c, '[data-no-model]')?.textContent).toBe(
      "Nothing is sent to a model.Tidies the notes of an app on a timer (a small edit each time).Runs as the service's own scheduled job; its model step is not wired yet")
    // The fixed line shows once, in the box, not again in the hero.
    expect(q(c, '[data-starts]')).toBeNull()
    expect(q(c, '[data-doc]')).toBeNull()
    expect(q(c, '[data-stack]')).toBeNull()
    expect(q(c, '[data-reason]')?.textContent).toBe('Curator switched off for shop')
  })
  it('a text the factory withheld is named, never shown as an empty document', () => {
    const c = view('reviewer')
    expect(q(c, '[data-doc-problem]')?.textContent).toBe('Text not shown: unreadable.')
    expect(q(c, '[data-layer="stage-prompt"] [data-layer-problem]')?.textContent).toBe('Text not shown: unreadable.')
    expect(q(c, '[role="group"][aria-label="Charter view"]')).toBeNull()
    expect(q(c, '[data-source]')).toBeNull()
    // A worker without a charter still shows what is true of it: no charter, and its skills.
    expect(q(c, '[data-no-charter]')).toBeTruthy()
    cleanup()
    const p = AGENTS_RESPONSE.agents.find(x => x.id === 'planner')!
    const e = view('planner', withAgents([{ ...p, layers: p.layers.map(l => (l.kind === 'stage-prompt' ? { ...l, body: '', problem: 'hidden text' } : l)) }]))
    expect(q(e, '[data-doc-problem]')?.textContent).toBe('Text not shown: hidden text.')
    expect(q(e, '[data-skill="kit-plan"]')).toBeTruthy()
    cleanup()
    // Past the answer's total size the factory sends '' and truncated, with no problem: named, not an empty charter.
    const w = AGENTS_RESPONSE.agents.find(x => x.id === 'watch')!
    const f = view('watch', withAgents([{ ...w, charter: { ...w.charter!, body: '', truncated: true } }]))
    expect(q(f, '[data-doc-problem]')?.textContent).toBe('Text not shown: the answer reached its total size limit.')
    expect(q(f, '[data-doc-truncated]')).toBeNull()
    expect(q(f, '[data-charter]')).toBeNull()
    cleanup()
    const b = AGENTS_RESPONSE.agents[0]!
    const d = view('builder', withAgents([{ ...b, charter: { ...b.charter!, body: '', problem: 'over the size limit' } }]))
    expect(q(d, '[data-doc-problem]')?.textContent).toBe('Text not shown: over the size limit.')
    expect(q(d, '[data-charter]')).toBeNull()
  })
  it('an unknown kind gets its own group, and an unknown mode no mode-specific copy', () => {
    const raw = { ...AGENTS_RESPONSE, mode: 'other', agents: [{ ...AGENTS_RESPONSE.agents[3]!, kind: 'robot' }] }
    const c = render(<AgentsView a={toAgents(raw)!} app="shop" now={NOW} />).container
    expect([...c.querySelectorAll<HTMLElement>('[data-group]')].map(g => g.dataset.group)).toEqual(['unknown'])
    expect(q(c, '[data-group="unknown"]')?.textContent).toBe('Kind not reportedThe factory did not say how these are built')
    cleanup()
    const d = render(<AgentsView a={toAgents(raw)!} app="shop" agent="planner" now={NOW} />).container
    expect(texts(d, '[data-chips] span')[0]).toBe('Kind not reported')
    expect(q(d, '[data-stack]')).toBeTruthy()
  })
  it('a charter with no never section: no band; a non-github url has no link; a cut charter says so', () => {
    const c = view('helper')
    expect(q(c, '[data-never]')).toBeNull()
    expect(q(c, '[data-open-github]')).toBeNull()
    expect(q(c, '[data-starts]')?.textContent).toBe('Starts when a person asks a question')
    expect(q(c, '[data-tool-row="raise"]')?.textContent).toBe('raisenot reported')
    expect(q(c, '[data-stage-run="ask"]')?.textContent).toContain('turns 12')
    cleanup()
    expect(q(view('watch'), '[data-doc-truncated]')).toBeTruthy()
  })
  it('OFS: the charter shows the vendored file, and names the pack file to edit', () => {
    const c = view('watch')
    expect(q(c, '[data-edit-at]')?.textContent).toBe('Shown from .factory/workers/watch/worker.md; edit it at packs/core/agents/watch.md.')
    fireEvent.click([...c.querySelectorAll('button')].find(b => b.textContent === 'Source')!)
    expect(q(c, '[data-source] .ag-srch')?.textContent).toBe('.factory/workers/watch/worker.md')
    expect(q(c, '[data-defined-in]')?.textContent).toContain('example/factory-control')
    cleanup()
    expect(q(view('builder'), '[data-edit-at]')).toBeNull()
  })
  it('a pack skill added at launch shows with its condition', () => {
    const c = view('planner')
    expect(q(c, '[data-layer="pack-skill"]')?.textContent).toBe('Pack skillextras:diagramAdded at launch.On triage while the extras pack is pinned')
  })
  it('an agent whose id the factory cannot address is shown without a link, and no node links to it', () => {
    const odd = { ...AGENTS_RESPONSE.agents[0]!, id: '_odd one', live: [] }
    const r = withAgents([odd, { ...AGENTS_RESPONSE.agents[3]!, next: ['_odd one'] }])
    const c = view(null, r)
    const k = card(c, '_odd one')
    expect(k.tagName).toBe('DIV')
    expect(k.hasAttribute('href')).toBe(false)
    expect(k.getAttribute('aria-label')).toBe('_odd one, Active: Runs on the development lane')
    cleanup()
    const d = view('planner', r)
    expect(q(d, '[data-next] [data-node="_odd one"]')?.tagName).toBe('SPAN')
  })
  it('a scan lane has no PR count; a maintenance lane with no triggers says so', () => {
    expect(q(view('watch'), '[data-lane="scan"]')?.textContent).toBe('nightly · scanschedule')
    cleanup()
    expect(q(view('mender'), '[data-lane="maintenance"]')?.textContent).toBe('maintenance · maintenanceno triggers')
  })
  it('a charter holding <script> and HTML is shown as text', () => {
    const evil = { ...AGENTS_RESPONSE.agents[0]!, charter: { ...AGENTS_RESPONSE.agents[0]!.charter!, body: '## Who you are\n\n<script>alert(1)</script> <img src=x onerror=alert(1)>' } }
    const c = view('builder', withAgents([evil]))
    expect(c.querySelector('script, img')).toBeNull()
    expect(q(c, '[data-charter]')?.textContent).toContain('<script>alert(1)</script>')
  })
  it('__proto__ and constructor agents open like any other', () => {
    const r = withAgents([
      { ...AGENTS_RESPONSE.agents[0]!, id: 'constructor', from: ['__proto__'], next: ['end'], live: [] },
      { ...AGENTS_RESPONSE.agents[0]!, id: '__proto__', from: [], next: ['constructor'], live: [] },
    ])
    const c = view('constructor', r)
    expect(q(c, '[data-agent-heading]')?.textContent).toContain('constructor')
    expect(q(c, '[data-from] [data-node]')?.textContent).toBe('__proto__')
    cleanup()
    expect(q(view('toString', r), '[data-agent-missing]')).toBeTruthy()
  })
  it('an unknown agent id: "No agent named <id>" and a link back', () => {
    const c = view('nobody')
    expect(q(c, '[data-agent-missing]')?.textContent).toBe('No agent named nobody. Back to the agents')
    expect(q(c, '[data-agent-missing] a')?.getAttribute('href')).toBe('#app/shop/agents')
  })
  it('nulls: no runner, no model id, no stats', () => {
    const r = { ...AGENTS_RESPONSE, runner: { ...AGENTS_RESPONSE.runner, modelId: null } }
    expect(q(view('builder', r), '[data-runs-as] .ag-run-main')?.textContent).toMatch(/^Example Harness 3\.1\.4 · tier\/large · /)
    cleanup()
    const n = view('builder', { ...AGENTS_RESPONSE, runner: null as unknown as AgentsResponse['runner'] })
    expect(q(n, '[data-runs-as] .ag-run-main')?.textContent).toBe('Runner not reported')
    cleanup()
    expect(q(view('reviewer'), '[data-stat="review-agent"]')?.textContent).toBe('Review agentnot counted separately')
  })
  it('Back returns focus to the card of the agent that was open', () => {
    const a = toAgents(AGENTS_RESPONSE)!
    const { container, rerender } = render(<AgentsView a={a} app="shop" agent="planner" now={NOW} />)
    expect(q(container, '[data-agents-back]')?.getAttribute('href')).toBe('#app/shop/agents')
    rerender(<AgentsView a={a} app="shop" agent={null} now={NOW} />)
    expect(document.activeElement).toBe(card(container, 'planner'))
  })
})

// Every field of the answer has a place on the screen (the spec's "every value the screen shows"); a field added to
// src/agentsApi.ts must be added here, with where it shows.
describe('Agents screen: every field shows', () => {
  const r: AgentsResponse = {
    ...AGENTS_RESPONSE,
    runner: { ...AGENTS_RESPONSE.runner, maxBudgetUsd: 12, next: { harness: 'Other Harness', harnessVersion: '9.9', modelTier: 'tier/small' }, sandbox: { ...AGENTS_RESPONSE.runner.sandbox!, delivered: null } },
  }
  const AGENT_FIELDS: Record<keyof AgentRow, string> = {
    id: '[data-agent-heading]', pack: '[data-chips]', agentRef: '[data-agent-heading] .ag-ref', workerRole: '[data-worker-role]',
    kind: '[data-chips]', description: '.ag-hr', definedIn: '[data-defined-in]', status: '.ag-hero-s [data-status]', statusReason: '.ag-hero-s [data-reason]',
    stages: '[data-stat]', from: '[data-from]', next: '[data-next]', gates: '[data-gate]', layers: '[data-layer]', charter: '[data-charter]',
    tools: '[data-tool-row]', autonomy: '[data-autonomy]', lanes: '[data-lane]', startsWith: '[data-starts]', live: '.ag-hero-s [data-live-line]',
  }
  it('each agent field has an element', () => {
    const shown = (id: string, sel: string) => { const c = view(id, r); const ok = !!q(c, sel); cleanup(); return ok }
    for (const [field, sel] of Object.entries(AGENT_FIELDS)) {
      const id = field === 'startsWith' ? 'helper' : field === 'workerRole' || field === 'gates' ? 'planner' : 'builder'
      expect(shown(id, sel), field).toBe(true)
    }
    expect(Object.keys(AGENT_FIELDS).sort()).toEqual(Object.keys(AGENTS_RESPONSE.agents[0]!).sort())
  })
  it('each runner and top-level field has its words', () => {
    const c = view('builder', r)
    expect(q(c, '[data-runs-as] .ag-run-main')?.textContent).toBe(
      'Example Harness 3.1.4 · example-model-7 (tier/large) · seat, uncounted · on seat-box · 150 turns (build, fix, onboard) · 90 min · budget $12 · then Other Harness 9.9 tier/small')
    expect(q(c, '[data-sandbox]')?.textContent).toBe('Sandbox: vm, egress package-mirrors (registry.example.org) · delivered: none, no sandbox configured')
    expect(Object.keys(AGENTS_RESPONSE).sort()).toEqual(['agents', 'agentsTruncated', 'mode', 'packs', 'runner', 'unpinnedPacks'])
  })
})
