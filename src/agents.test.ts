import { describe, expect, it } from 'vitest'
import {
  AGENTS_MAX, charterSections, countLine, CURATOR_LINE, engineFixedLine, engineLine, gateLabel, groupByKind, handoffSide, joinsText, layerText,
  liveTexts, mcpText, neverCount, runnerParts, runtimeText, sandboxText, stackOf, startLabel, statText, stepsTotal, toAgents, turnsText,
  unpinnedLines, waitsText, writeText, type Agent,
} from './agents.ts'
import { AGENTS_RESPONSE, BUILDER_CHARTER } from './fixtures/v1-agents.ts'

const A = toAgents(AGENTS_RESPONSE)!
const by = (id: string): Agent => A.agents.find(a => a.id === id)!

describe('toAgents reads the answer defensively', () => {
  it('keeps every agent of the fixture, in order', () => {
    expect(A.agents.map(a => a.id)).toEqual(AGENTS_RESPONSE.agents.map(a => a.id))
    expect(A.mode).toBe('legacy')
    expect(A.unpinnedPacks).toEqual(['security'])
  })
  it('not an answer is null; a bad agent is dropped; a repeated id keeps its first row', () => {
    expect(toAgents(null)).toBeNull()
    expect(toAgents([1])).toBeNull()
    expect(toAgents({ agents: 'x' })).toBeNull()
    const r = toAgents({ agents: [{ id: 'a', description: 'one' }, { description: 'no id' }, 7, { id: 'a', description: 'two' }] })!
    expect(r.agents.map(a => [a.id, a.description])).toEqual([['a', 'one']])
    // Missing fields read as missing, never made up.
    expect(r.agents[0]).toMatchObject({ kind: null, status: 'unknown', statusReason: 'not reported', stages: [], live: [], charter: null })
    expect(r.runner).toBeNull()
    expect(r.mode).toBeNull()
    // An agent of unknown kind is listed in its own group, never as a composed one.
    expect(groupByKind(r.agents).map(g => g.kind)).toEqual(['unknown'])
  })
  it('__proto__ and constructor ids are plain agents, stage and tool ids too', () => {
    const r = toAgents({ agents: [
      { id: '__proto__', kind: 'charter', stages: [{ id: '__proto__', name: 'x' }], tools: [{ name: 'constructor', allowed: true }] },
      { id: 'constructor', kind: 'engine' },
    ] })!
    expect(r.agents.map(a => a.id)).toEqual(['__proto__', 'constructor'])
    expect(r.agents[0]?.stages[0]?.id).toBe('__proto__')
    expect(r.agents[0]?.tools[0]).toEqual({ name: 'constructor', allowed: true, reason: null })
    expect(groupByKind(r.agents).map(g => g.kind)).toEqual(['charter', 'engine'])
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })
  it('a url that is not on github.com is dropped', () => {
    expect(by('helper').charter?.url).toBeNull()
    expect(by('builder').charter?.url).toMatch(/^https:\/\/github\.com\/example\//)
    const r = toAgents({ agents: [{ id: 'a', definedIn: { repo: 'r', ref: 'x', path: 'p', url: 'javascript:alert(1)' } }] })!
    expect(r.agents[0]?.definedIn.url).toBeNull()
  })
  it('caps the list at 64 and says it was cut', () => {
    const many = Array.from({ length: AGENTS_MAX + 3 }, (_, i) => ({ id: `a${i}` }))
    const r = toAgents({ agents: many })!
    expect(r.agents).toHaveLength(AGENTS_MAX)
    expect(r.agentsTruncated).toBe(true)
    expect(toAgents({ agents: [], agentsTruncated: true })?.agentsTruncated).toBe(true)
  })
  it('a live step with a bad startedAt keeps the key and drops the time', () => {
    const r = toAgents({ agents: [{ id: 'a', live: [{ key: 'SHOP-1', stage: null, startedAt: 'nope' }] }] })!
    expect(r.agents[0]?.live).toEqual([{ key: 'SHOP-1', stage: null, startedAt: null }])
  })
})

// The answer as A1 (core/packages/api/src/agents.ts) and A2 send it, fed straight to toAgents: each field the console
// once misread (live a list, writeScope a list or 'repo', delivered an object) and each field A1 added for this screen.
describe('toAgents reads the A1 contract', () => {
  const stage = (x: Record<string, unknown>) => ({
    id: 'build', name: 'Build', stepKind: 'build', steps30d: 1, medianMs: 1000, countedWith: null, builtinTools: ['Read'], mcpTools: [], mcp: true,
    turns: 'runner', writeScope: 'repo', ...x,
  })
  const runner = (x: Record<string, unknown> = {}) => ({
    harness: 'h', harnessVersion: '1', modelTier: 't', modelId: null, route: 'seat', plan: null, spendNote: 'seat, uncounted', maxTurns: 10,
    timeoutMinutes: 5, maxBudgetUsd: null, host: 'seat-box', next: { harness: 'h2', harnessVersion: '2', modelTier: 't2' },
    sandbox: { isolation: 'vm', egress: 'package-mirrors', allowHosts: [], delivered: { isolation: 'poc-vm', egress: 'package-mirrors' } }, ...x,
  })
  const one = (agent: Record<string, unknown>, r: Record<string, unknown> = runner()) => toAgents({ mode: 'ofs', runner: r, agents: [{ id: 'a', kind: 'composed', ...agent }] })!

  it('live is a list: every step is read, and the agent is working when it is not empty', () => {
    const a = one({ live: [{ key: 'SHOP-8', stage: 'build', startedAt: null }, { key: 'SHOP-9', stage: null, startedAt: null }], stages: [stage({})] }).agents[0]!
    expect(a.live.map(l => l.key)).toEqual(['SHOP-8', 'SHOP-9'])
    expect(liveTexts(a, null)).toEqual(['SHOP-8 · Build', 'SHOP-9'])
    expect(one({ live: [] }).agents[0]?.live).toEqual([])
  })
  it('writeScope: the repo, a list of globs, nothing, or not reported', () => {
    const w = (writeScope: unknown) => writeText(one({ stages: [stage({ writeScope })] }).agents[0]!.stages[0]!)
    expect(w('repo')).toBe('the repo, except forbidden paths')
    expect(w(['specs/SHOP-1/**', 'AGENTS.md'])).toBe('specs/SHOP-1/**, AGENTS.md')
    expect(w(null)).toBe('nothing')
    expect(w(undefined)).toBe('not reported')
    expect(w('the checkout')).toBe('not reported')
  })
  it('sandbox.delivered: what the adapter delivers, none configured, or not reported', () => {
    const sb = (delivered: unknown) => sandboxText(one({}, runner({ sandbox: { isolation: 'vm', egress: 'package-mirrors', allowHosts: ['r.example.org'], delivered } })).runner)
    expect(sb({ isolation: 'poc-vm', egress: 'package-mirrors' })).toBe('Sandbox: vm, egress package-mirrors (r.example.org) · delivered: poc-vm, egress package-mirrors')
    expect(sb(null)).toBe('Sandbox: vm, egress package-mirrors (r.example.org) · delivered: none, no sandbox configured')
    expect(sb(true)).toBe('Sandbox: vm, egress package-mirrors (r.example.org) · delivered: not reported')
  })
  it('MCP tools by name on a seat-box stage with no built-in tools', () => {
    const s = one({ stages: [stage({ builtinTools: [], mcpTools: ['box_read', 'box_edit'] })] }).agents[0]!.stages[0]!
    expect(mcpText(s)).toBe('box_read, box_edit')
    expect(mcpText({ ...s, mcpTools: [], mcp: false })).toBe('no')
    expect(mcpText({ ...s, mcpTools: [], mcp: null })).toBe('not reported')
  })
  it('the runner line names the spend note, the host and the next runner\'s version', () => {
    expect(runnerParts(one({}).runner)).toEqual(['h 1', 't', 'seat, uncounted', 'on seat-box', '10 turns (build, fix, onboard)', '5 min', 'then h2 2 t2'])
    // A seat plan on the seat route: the spend note already says "seat", so it is not printed twice.
    expect(runnerParts(one({}, runner({ plan: 'seat' })).runner)[2]).toBe('seat, uncounted')
    expect(runnerParts(one({}, runner({ plan: 'max' })).runner)[2]).toBe('seat, uncounted, max')
    expect(runnerParts(one({}, runner({ spendNote: null, route: 'key', plan: 'p', host: null, next: null })).runner))
      .toEqual(['h 1', 't', 'key, p', 'route not wired', '10 turns (build, fix, onboard)', '5 min'])
  })
  it('problem: a charter or a layer whose text is withheld keeps why', () => {
    const a = one({
      kind: 'charter', charter: { path: 'w.md', sourcePath: null, url: null, body: '', truncated: false, problem: 'hidden text' },
      layers: [{ kind: 'stage-prompt', ref: 'p.md', path: 'p.md', url: null, description: '', condition: null, stages: ['build'], body: '', truncated: false, problem: 'unreadable', apps: [] }],
    }).agents[0]!
    expect(a.charter).toMatchObject({ body: '', problem: 'hidden text', sourcePath: null })
    expect(a.layers[0]?.problem).toBe('unreadable')
  })
  it('a layer that joins only some stages names them', () => {
    const a = one({ stages: [stage({}), stage({ id: 'fix', name: 'Fix' })], layers: [
      { kind: 'skill', ref: 'core:x', path: null, url: null, description: '', condition: null, stages: ['fix'], body: null, truncated: false, problem: null, apps: [] },
      { kind: 'skill', ref: 'core:y', path: null, url: null, description: '', condition: null, stages: ['build', 'fix'], body: null, truncated: false, problem: null, apps: [] },
    ] }).agents[0]!
    expect(a.layers.map(l => joinsText(l, a))).toEqual(['Fix', null])
  })
  it('missing kind, mode, turns, timeout, MCP and turns are not reported, never a default', () => {
    const r = toAgents({ runner: { harness: 'h' }, agents: [{ id: 'a', stages: [{ id: 's' }] }] })!
    expect(r.mode).toBeNull()
    expect(r.agents[0]?.kind).toBeNull()
    const s = r.agents[0]!.stages[0]!
    expect([s.mcp, s.turns, s.writeScope]).toEqual([null, undefined, undefined])
    expect(turnsText(s.turns, r.runner)).toBe('not reported')
    expect(runnerParts(r.runner)).toEqual(['h', 'model not reported', 'turns (build, fix, onboard) not reported', 'time limit not reported'])
  })
})

describe('groups and counts', () => {
  it('groups by kind in order, and leaves an empty group out', () => {
    expect(groupByKind(A.agents).map(g => [g.kind, g.agents.length])).toEqual([['charter', 4], ['composed', 5], ['engine', 2]])
    expect(groupByKind(A.agents.filter(a => a.kind !== 'composed')).map(g => g.kind)).toEqual(['charter', 'engine'])
    expect(groupByKind([])).toEqual([])
  })
  it('counts statuses; "not reported" only when some are unknown', () => {
    expect(countLine(A.agents)).toBe('7 active · 3 off · 1 not reported')
    expect(countLine(A.agents.filter(a => a.status !== 'unknown'))).toBe('7 active · 3 off')
    expect(unpinnedLines(A)).toEqual(['security pack not pinned'])
  })
  it('the runtime chip: harness, version and model id, else the tier', () => {
    expect(runtimeText(A.runner)).toBe('Example Harness 3.1.4 · example-model-7')
    expect(runtimeText({ ...A.runner!, modelId: null })).toBe('Example Harness 3.1.4 · tier/large')
    expect(runtimeText(null)).toBe('Runner not reported')
  })
})

describe('the charter', () => {
  it('groups blocks by level-2 heading; "What you never do" is the band', () => {
    const s = charterSections(BUILDER_CHARTER)
    expect(s.map(x => [x.title, x.never])).toEqual([
      ['Who you are', false], ['What you deliver', false], ['What you never do', true], ['When to stop', false],
    ])
    expect(neverCount(BUILDER_CHARTER)).toBe(3)
  })
  it('the heading must match exactly (case aside); no section is no count', () => {
    expect(neverCount('## WHAT YOU NEVER DO\n\n- a\n- b')).toBe(2)
    expect(neverCount('## Things you never do\n\n- a')).toBeNull()
    expect(neverCount('### What you never do\n\n- a')).toBeNull()
    expect(neverCount('## What you never do\n\nNothing listed.')).toBe(0)
    expect(neverCount(null)).toBeNull()
    expect(neverCount(by('helper').charter?.body)).toBeNull()
  })
  it('a frontmatter block is not a section', () => {
    expect(charterSections('---\na: 1\n---\n## Who you are\n\nMe.').map(x => x.title)).toEqual(['Who you are'])
  })
})

describe('handoffs and gates', () => {
  it('a card shows at most two names a side, then …', () => {
    expect(handoffSide(by('builder').from, by('builder'), 'from')).toEqual({ names: ['planner', 'spec'], more: true })
    expect(handoffSide(by('checker').next, by('checker'), 'next')).toEqual({ names: ['mender', 'builder'], more: true })
    expect(handoffSide(by('planner').next, by('planner'), 'next', 3)).toEqual({ names: ['done', 'spec', 'builder'], more: false })
  })
  it('the start node: "a request" for an intake agent, else "starts here"; no next is done', () => {
    expect(startLabel(by('planner'))).toBe('a request')
    expect(handoffSide([], by('planner'), 'from').names).toEqual(['a request'])
    expect(handoffSide([], by('helper'), 'from').names).toEqual(['starts here'])
    expect(handoffSide([], by('helper'), 'next').names).toEqual(['done'])
  })
  it('gate labels: the core ids in words, any other "Waits on you", "may" when a when holds', () => {
    expect(gateLabel({ stage: 'triage', id: 'accept', when: 'asf:x' })).toBe('May: you accept the brief')
    expect(gateLabel({ stage: 'spec', id: 'accept-spec', when: null })).toBe('You accept the spec')
    expect(gateLabel({ stage: 'verify', id: 'approve-merge', when: null })).toBe('You approve the merge')
    expect(gateLabel({ stage: 'verify', id: 'second-look', when: null })).toBe('Waits on you')
    expect(gateLabel({ stage: 'verify', id: '__proto__', when: null })).toBe('Waits on you')
    expect(gateLabel({ stage: 'verify', id: 'constructor', when: 'x' })).toBe('May: waits on you')
    expect(waitsText(by('planner'))).toBe('may wait on you')
    expect(waitsText(by('checker'))).toBe('waits on you')
    expect(waitsText(by('builder'))).toBeNull()
  })
})

describe('stages, stats and live', () => {
  it('stats: count and median, or counted with another stage, or not counted', () => {
    const b = by('builder')
    expect(statText(b, b.stages[0]!)).toBe('12 · 14 min')
    expect(statText(b, b.stages[2]!)).toBe('counted with Fix')
    const r = by('reviewer')
    expect(statText(r, r.stages[0]!)).toBe('not counted separately')
    expect(stepsTotal(b)).toBe(21)
    expect(stepsTotal(r)).toBeNull()
  })
  it('turns: fixed, a range, the runner limit or not reported', () => {
    expect(turnsText({ fixed: 2 }, A.runner)).toBe('2')
    expect(turnsText({ min: 30, max: 60 }, A.runner)).toBe('30 to 60')
    expect(turnsText('runner', A.runner)).toBe('runner limit (150)')
    expect(turnsText(null, A.runner)).toBe('none (no model step)')
    expect(turnsText(undefined, A.runner)).toBe('not reported')
  })
  it('the live line with a fixed now, and without startedAt', () => {
    const now = Date.parse('2026-12-20T12:00:00Z')
    expect(liveTexts(by('builder'), now)).toEqual(['SHOP-8 · Fix · 12 min', 'SHOP-11 · Build'])
    const b = { ...by('builder'), live: [{ key: 'SHOP-8', stage: null, startedAt: null }] }
    expect(liveTexts(b, now)).toEqual(['SHOP-8'])
    expect(liveTexts(by('helper'), now)).toEqual([])
    expect(liveTexts(by('builder'), null)).toEqual(['SHOP-8 · Fix', 'SHOP-11 · Build'])
  })
  it('the curator\'s fixed line is the console\'s, keyed on its agentRef; other engines keep startsWith', () => {
    expect(by('curator').startsWith).toBeNull()
    expect(engineFixedLine(by('curator'))).toBe(CURATOR_LINE)
    expect(engineFixedLine(by('foreman'))).toBeNull()
  })
  it('an engine line stops at the first . ( or :', () => {
    expect(engineLine('The engine. It decides.')).toBe('The engine')
    expect(engineLine('Reviews context (on a schedule)')).toBe('Reviews context')
    expect(engineLine('Note: x')).toBe('Note')
  })
})

describe('layers', () => {
  it('the stack is in order: first layer, charter, skills, launch-added, app skills', () => {
    expect(stackOf(by('builder')).map(l => l.kind)).toEqual(['stage-prompt', 'charter', 'checks-rule', 'raise-skill', 'app-skill'])
    expect(stackOf(by('planner')).map(l => l.kind)).toEqual(['stage-prompt', 'skill', 'pack-skill', 'app-skill'])
  })
  it('fixed copy for layers without a description; the charter counts its nevers', () => {
    const b = by('builder')
    expect(layerText(b.layers[0]!, b)).toBe('Shared by every step of this stage: input, limits, output.')
    expect(layerText(b.layers[1]!, b)).toBe('Who it is, what it delivers, 3 nevers, when it stops.')
    const h = by('helper')
    expect(layerText(h.layers[0]!, h)).toBe('Who it is, what it delivers, when it stops.')
    const p = by('planner')
    expect(layerText(p.layers[2]!, p)).toBe('Added at launch.')
    expect(layerText(p.layers[3]!, p)).toBe("Attached by docs; joins those apps' steps only.")
  })
})
