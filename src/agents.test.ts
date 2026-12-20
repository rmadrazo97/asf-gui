import { describe, expect, it } from 'vitest'
import {
  AGENTS_MAX, charterSections, countLine, engineLine, gateLabel, groupByKind, handoffSide, layerText, liveText, neverCount, runtimeText,
  stackOf, startLabel, statText, stepsTotal, toAgents, turnsText, unpinnedLines, waitsText, type Agent,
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
    expect(r.agents[0]).toMatchObject({ kind: 'composed', status: 'unknown', statusReason: 'not reported', stages: [], live: null, charter: null })
    expect(r.runner).toBeNull()
    expect(r.mode).toBe('legacy')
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
    const r = toAgents({ agents: [{ id: 'a', live: { key: 'SHOP-1', stage: null, startedAt: 'nope' } }] })!
    expect(r.agents[0]?.live).toEqual({ key: 'SHOP-1', stage: null, startedAt: null })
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
    expect(turnsText(null, A.runner)).toBe('not reported')
  })
  it('the live line with a fixed now, and without startedAt', () => {
    const now = Date.parse('2026-12-20T12:00:00Z')
    expect(liveText(by('builder'), now)).toBe('SHOP-8 · Fix · 12 min')
    const b = { ...by('builder'), live: { key: 'SHOP-8', stage: null, startedAt: null } }
    expect(liveText(b, now)).toBe('SHOP-8')
    expect(liveText(by('helper'), now)).toBeNull()
    expect(liveText(by('builder'), null)).toBe('SHOP-8 · Fix')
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
