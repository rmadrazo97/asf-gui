import { describe, expect, it } from 'vitest'
import { BLUEPRINT_YAML, PIPELINE, PIPELINE_FIRST_LINE } from './fixtures/v1-pipeline.ts'
import {
  anyWaiting, countedWith, edgeId, includedNames, isWait, statsOf, uncountedText, comesFrom, duration, edgeLabel, graphOf, groupBox, groupsFor, initialShown, labelPoint, layoutKey, nodeCount, nodeHeight, NOT_COUNTED, roundedPath,
  shortRef, squares, stageKey, stageRange, stageStarts, statFigures, toPipeline, whenText, words, workerColor, yamlLines, yamlTokens, ROW,
} from './pipeline.ts'

const core = toPipeline(PIPELINE)
const groups = groupsFor(core.stages)
const reqOnly = { 'g-req': true }

describe('toPipeline: the core pack reads as sent', () => {
  it('notes a stage list the factory cut at 200', () => {
    expect(core.stagesTruncated).toBe(false)
    const p = toPipeline({ stages: [{ id: 'a' }], stagesTruncated: true })
    expect(p.stagesTruncated).toBe(true)
    expect(p.notes).toContain('Only the first 200 stages are drawn.')
  })
  it('stage ids named like Object.prototype members are plain stages, with or without stats', () => {
    const ids = ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__']
    const p = toPipeline({ start: 'constructor', stages: ids.map((id, i) => ({ id, worker: id, to: ids[i + 1] ?? 'end' })),
      stats: { toString: { steps30d: 2, live: 1, medianMs: 1000, recent: ['passed'] }, ['__proto__']: { steps30d: 1, live: 0, medianMs: null, recent: [] } } })
    expect(p.stages.map(s => s.id)).toEqual(ids)
    expect(statsOf(p, 'constructor')).toBeNull()
    expect(statsOf(p, 'valueOf')).toBeNull()
    expect(statsOf(p, 'toString')?.steps30d).toBe(2)
    expect(uncountedText(p, 'hasOwnProperty')).toBe('not counted separately')
    expect(p.notes).toEqual([])
  })
  it('keeps every stage, in file order, and the start', () => {
    expect(core.stages.map(s => s.id)).toEqual(PIPELINE.stages.map(s => s.id))
    expect(core.start).toBe('triage')
    expect(core.notes).toEqual([])
    expect(core.stats['conflict-fix']).toBeUndefined()
    expect(core.stats.verify).toEqual(PIPELINE.stats.verify)
  })
})

describe('groups', () => {
  it('the core pack: Request runs on, Event runs and One-step runs off; nothing left over', () => {
    expect(groups.map(g => [g.label, g.on, g.stages.length])).toEqual([['Request runs', true, 8], ['Event runs', false, 3], ['One-step runs', false, 4]])
  })
  it('another pack: its stages are in Other stages, in file order, shown at first; empty core groups are dropped', () => {
    const g = groupsFor([{ id: 'design' }, { id: 'build' }, { id: 'ship' }])
    expect(g.map(x => [x.label, x.on, x.stages])).toEqual([['Request runs', true, ['build']], ['Other stages', true, ['design', 'ship']]])
  })
})

describe('graphOf: edge aggregation and filtering', () => {
  const g = graphOf(core, groups, reqOnly)
  const ids = g.edges.map(e => e.id)
  it('draws the request edge to the start stage', () => {
    expect(g.edges[0]).toEqual({ id: edgeId('t:start', 's:triage'), from: 't:start', to: 's:triage', when: ['start'] })
  })
  it('leaves self-loops out (they are chips) and edges to hidden groups out', () => {
    expect(ids).not.toContain(edgeId('s:triage', 's:triage'))
    expect(ids.some(id => id.includes('event-'))).toBe(false)
  })
  it('draws only the service-merged exit to End from a stage with other edges', () => {
    expect(g.edges.filter(e => e.to === 't:end')).toEqual([{ id: edgeId('s:merge', 't:end'), from: 's:merge', to: 't:end', when: ['asf:service-merged'] }])
  })
  it('folds two edges between the same nodes into one with both conditions', () => {
    const p = toPipeline({ start: 'a', stages: [{ id: 'a', to: [{ stage: 'b', when: 'asf:checks-passed' }, { stage: 'b', when: 'asf:review-done' }] }, { id: 'b', to: 'end' }] })
    const gg = graphOf(p, groupsFor(p.stages), { 'g-more': true })
    expect(gg.edges.find(e => e.id === edgeId('s:a', 's:b'))?.when).toEqual(['asf:checks-passed', 'asf:review-done'])
    expect(edgeLabel(gg.edges.find(e => e.id === edgeId('s:a', 's:b'))!)).toBe('Checks passed · Review done')
  })
  it('edge ids never collide, whatever the stage names (`a` to `b>s:c` and `a>s:b` to `c`)', () => {
    const p = toPipeline({ start: 'a', stages: [
      { id: 'a', to: ['b>s:c', 'a>s:b'] }, { id: 'b>s:c', to: 'end' }, { id: 'a>s:b', to: 'c' }, { id: 'c', to: 'end' },
    ] })
    const gg = graphOf(p, groupsFor(p.stages), { 'g-more': true })
    const all = gg.edges.map(e => e.id)
    expect(new Set(all).size).toBe(all.length)
    expect(all).toContain(edgeId('s:a', 's:b>s:c'))
    expect(all).toContain(edgeId('s:a>s:b', 's:c'))
  })
  it('a one-step stage draws all its exits to End', () => {
    const one = graphOf(core, groups, { 'g-oth': true })
    expect(one.edges.map(e => e.id)).toEqual(['ask', 'session', 'onboard', 'context-review'].map(id => edgeId(`s:${id}`, 't:end')))
    expect(one.nodes.some(n => n.kind === 'start')).toBe(false)
  })
  it('an edge to a stage that does not exist goes to an unknown marker', () => {
    const p = toPipeline({ start: 'a', stages: [{ id: 'a', to: [{ stage: 'ghost' }] }] })
    const gg = graphOf(p, groupsFor(p.stages), { 'g-more': true })
    expect(gg.nodes.map(n => n.id)).toEqual(['t:start', 's:a', 'u:ghost'])
    expect(p.notes).toEqual(['a goes to ghost, which is not a stage of this blueprint.'])
  })
  it('a stage called start or end does not clash with the terminals', () => {
    const p = toPipeline({ start: 'start', stages: [{ id: 'start', to: 'end' }, { id: 'end' }] })
    expect(p.stages.map(s => s.id)).toEqual(['start'])
    expect(graphOf(p, groupsFor(p.stages), { 'g-more': true }).nodes.map(n => n.id)).toEqual(['t:start', 's:start', 't:end'])
  })
  it('labels: an edge with no when is "always"', () => {
    expect(edgeLabel({ when: [null] })).toBe('always')
    expect(edgeLabel({ when: ['start'] })).toBe('always')
  })
})

describe('comesFrom', () => {
  it('the start stage comes from a new request first, then its own loops are left out', () => {
    expect(comesFrom(core, 'triage')).toEqual([{ from: null, when: null }])
  })
  it('verify, in file order across all groups', () => {
    expect(comesFrom(core, 'verify').map(e => e.from)).toEqual(['spec', 'build', 'fix', 'merge', 'conflict-fix', 'event-fix', 'event-conflict-fix', 'event-build'])
  })
})

describe('when-keys in words', () => {
  it.each([
    ['asf:checks-passed', 'Checks passed'], ['asf:service-merged', 'Merged by the factory'], ['asf:no-standing-accept-rule', 'No standing rule accepts it'],
    ['asf:brand-new-key', 'Brand new key'], ['acme:deploy-ok', 'Acme:deploy ok'], ['checks-passed', 'Checks passed'], ['', ''], [null, ''],
  ])('%s → %s', (k, w) => {
    expect(words(k)).toBe(w)
  })
  it('a non-asf key never takes an asf word', () => {
    expect(words('acme:checks-passed')).toBe('Acme:checks passed')
  })
  it('null when is always', () => { expect(whenText(null)).toBe('always') })
})

describe('stats', () => {
  it.each([[null, '–'], [0, '0 s'], [400, '1 s'], [40_000, '40 s'], [360_000, '6 min'], [7_200_000, '2 h'], [3 * 86_400_000, '3 d'], [-5, '–'], [Number.NaN, '–']])(
    'duration(%s) is %s', (ms, text) => { expect(duration(ms)).toBe(text) })
  it('a node says runs here now, else the 30-day count', () => {
    expect(nodeCount(core.stats.build)).toEqual({ text: '2 now', live: true })
    expect(nodeCount(core.stats.triage)).toEqual({ text: '41 in 30d', live: false })
  })
  it('a stage with no stats is not counted separately: no number at all', () => {
    expect(nodeCount(core.stats['conflict-fix'])).toBeNull()
    expect(statFigures(null)).toBeNull()
    expect(squares(undefined)).toEqual([])
    expect(NOT_COUNTED).toBe('not counted separately')
  })
  it('a wait (no steps, no outcomes, no median, runs here) says how many wait', () => {
    expect(isWait(core.stats.merge)).toBe(true)
    expect(nodeCount(core.stats.merge)).toEqual({ text: '3 waiting', live: true })
    expect(isWait({ steps30d: 0, live: 0, medianMs: null, recent: [] })).toBe(false)
    expect(isWait(core.stats.build)).toBe(false)
  })
  it("the read's `wait` decides when sent: a wait with nobody is \"0 waiting\", a step is never a wait", () => {
    const st = { steps30d: 0, live: 0, medianMs: null, recent: [], wait: true }
    expect(isWait(st)).toBe(true)
    expect(nodeCount(st)).toEqual({ text: '0 waiting', live: false })
    expect(isWait({ steps30d: 0, live: 2, medianMs: null, recent: [], wait: false })).toBe(false)
    expect(toPipeline({ stages: [{ id: 'm' }], stats: { m: st } }).stats.m.wait).toBe(true)
    expect(toPipeline({ stages: [{ id: 'm' }], stats: { m: { ...st, wait: 'yes' } } }).stats.m).not.toHaveProperty('wait')
  })
  it("a stage counted in another's `includes` says so; the including stage names them", () => {
    expect(uncountedText(core, 'review')).toBe('counted with Verify')
    expect(uncountedText(core, 'conflict-fix')).toBe('counted with Fix')
    expect(uncountedText(core, 'event-conflict-fix')).toBe('counted with Fix (event run)')
    expect(uncountedText(core, 'session')).toBe('not counted separately')
    expect(countedWith(core, 'review')?.id).toBe('verify')
    expect(includedNames(core, 'verify')).toEqual(['Review agent'])
    expect(includedNames(core, 'triage')).toEqual([])
    // No hard-coded ids: without `includes`, review is not counted separately.
    expect(uncountedText(toPipeline({ stages: [{ id: 'review' }, { id: 'verify' }] }), 'review')).toBe('not counted separately')
    // An include that names no stage is shown by its id; junk entries are dropped.
    const p = toPipeline({ stages: [{ id: 'a' }], stats: { a: { steps30d: 1, live: 0, medianMs: null, recent: [], includes: ['ghost', 3, ''] } } })
    expect(includedNames(p, 'a')).toEqual(['ghost'])
  })
  it('the legend shows "waiting on a person" only when an outcome is waiting', () => {
    // The factory reserves `waiting` and sends none today, as the fixture.
    expect(anyWaiting(core)).toBe(false)
    expect(anyWaiting(toPipeline({ stages: [{ id: 'a' }], stats: { a: { steps30d: 1, live: 0, medianMs: 1, recent: ['passed', 'waiting'] } } }))).toBe(true)
  })
  it('a counted zero is a zero, not "not counted"', () => {
    expect(statFigures(core.stats.onboard)).toEqual({ steps: '0', live: '0', median: '–' })
  })
  it('squares keep the last 12', () => {
    expect(squares({ steps30d: 20, live: 0, medianMs: null, recent: Array(20).fill('passed') })).toHaveLength(12)
  })
  it('junk stats are dropped, so the stage reads as not counted', () => {
    const p = toPipeline({ stages: [{ id: 'a' }], stats: { a: { steps30d: 'x', live: 0 } } })
    expect(p.stats.a).toBeUndefined()
  })
})

describe('node heights match the drawn rows', () => {
  const s = (id: string) => core.stages.find(x => x.id === id)!
  it.each([
    ['build', ROW.pad * 2 + ROW.head + ROW.worker + ROW.foot],
    ['triage', ROW.pad * 2 + ROW.head + ROW.worker + ROW.loop + ROW.foot],
    ['conflict-fix', ROW.pad * 2 + ROW.head + ROW.worker + ROW.foot],
    ['onboard', ROW.pad * 2 + ROW.head + ROW.worker],
  ])('%s is %i px', (id, h) => { expect(nodeHeight(s(id), core.stats[id])).toBe(h) })
  it('the layout key changes with the groups and the heights, not with the counts', () => {
    const k = layoutKey(core, graphOf(core, groups, reqOnly))
    const moreCounts = toPipeline({ ...PIPELINE, stats: { ...PIPELINE.stats, verify: { ...PIPELINE.stats.verify, steps30d: 99 } } })
    expect(layoutKey(moreCounts, graphOf(moreCounts, groups, reqOnly))).toBe(k)
    expect(layoutKey(core, graphOf(core, groups, initialShown(groups.map(g => ({ ...g, on: true })))))).not.toBe(k)
  })
  it('the layout key changes with a when, so the labels follow the read', () => {
    const k = layoutKey(core, graphOf(core, groups, reqOnly))
    const stages = PIPELINE.stages.map(s => s.id !== 'verify' ? s : { ...s, to: s.to.map(e => ({ ...e, when: e.when ? `${e.when}-renamed` : e.when })) })
    const renamed = toPipeline({ ...PIPELINE, stages })
    expect(layoutKey(renamed, graphOf(renamed, groups, reqOnly))).not.toBe(k)
  })
})

describe('line ranges and the YAML', () => {
  const lines = yamlLines(BLUEPRINT_YAML)
  const at = (n: number) => lines[n - PIPELINE_FIRST_LINE]
  it('every stage of the fixture starts on its own key line, in file numbering from firstLine', () => {
    expect(core.firstLine).toBe(PIPELINE_FIRST_LINE)
    for (const s of PIPELINE.stages) expect(at(s.lines[0]), s.id).toBe(`    ${s.id}:`)
    expect(at(PIPELINE.stages.find(s => s.id === 'verify')!.lines[0])).toBe('    verify:')
  })
  it('firstLine defaults to 1 and refuses junk', () => {
    expect(toPipeline({ stages: [] }).firstLine).toBe(1)
    expect(toPipeline({ stages: [], firstLine: 0 }).firstLine).toBe(1)
    expect(toPipeline({ stages: [], firstLine: 2.5 }).firstLine).toBe(1)
    expect(toPipeline({ stages: [], firstLine: 40 }).firstLine).toBe(40)
  })
  it('ranges are in file lines: the text shown is firstLine to firstLine + count - 1', () => {
    expect(stageRange([40, 45], 10, 40)).toEqual([40, 45])
    expect(stageRange([45, 99], 10, 40)).toEqual([45, 49])
    expect(stageRange([39, 41], 10, 40)).toBeNull()
    expect(stageRange([50, 51], 10, 40)).toBeNull()
  })
  it('clamps, and refuses ranges outside the text', () => {
    expect(stageRange([5, 999], 100)).toEqual([5, 100])
    expect(stageRange([101, 120], 100)).toBeNull()
    expect(stageRange([0, 3], 100)).toBeNull()
    expect(stageRange([4, 3], 100)).toBeNull()
    expect(stageRange(null, 100)).toBeNull()
  })
  it('maps each stage start line to its stage', () => {
    const m = stageStarts(core.stages, lines.length, core.firstLine)
    expect(m.get(PIPELINE.stages.find(s => s.id === 'verify')!.lines[0])).toBe('verify')
    expect(m.size).toBe(core.stages.length)
  })
  it('a final newline makes no empty last line; no text is no lines', () => {
    expect(yamlLines('a\nb\n')).toEqual(['a', 'b'])
    expect(yamlLines('')).toEqual([])
  })
  it('tokens: comments, keys and double-quoted strings, as text', () => {
    expect(yamlTokens('  # a comment')).toEqual([{ t: 'c', v: '  # a comment' }])
    expect(yamlTokens('    when: "asf:declined"')).toEqual([{ t: 'p', v: '    ' }, { t: 'k', v: 'when' }, { t: 'p', v: ':' }, { t: 'p', v: ' ' }, { t: 's', v: '"asf:declined"' }])
    expect(yamlTokens('<b>x</b>').map(t => t.v).join('')).toBe('<b>x</b>')
  })
})

describe('geometry', () => {
  it('a group box is 20 px around its members, 30 above for the label', () => {
    expect(groupBox([{ x: 0, y: 0, width: 10, height: 10 }, { x: 50, y: 100, width: 10, height: 10 }])).toEqual({ x: -20, y: -30, width: 100, height: 160 })
    expect(groupBox([])).toBeNull()
  })
  it('rounds the corners of an orthogonal route and labels its longest leg', () => {
    const pts = [{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 40, y: 100 }]
    expect(roundedPath(pts)).toBe('M0,0 L0,91 Q0,100 9,100 L40,100')
    expect(labelPoint(pts)).toEqual({ x: 0, y: 50 })
  })
})

describe('source and look', () => {
  it('names the key the stage sits under', () => {
    expect(stageKey('.factory/factory.yaml', 'verify')).toBe('blueprint.stages.verify')
    expect(stageKey('packs/core/ofs/blueprint.yaml', 'verify')).toBe('stages.verify')
  })
  it('short refs', () => { expect(shortRef(PIPELINE.source.ref)).toBe('5e1f0c2'); expect(shortRef('main')).toBe('main') })
  it('an unknown worker is neutral', () => { expect(workerColor('custom-bot')).toBe('#64748b'); expect(workerColor('constructor')).toBe('#64748b') })
})
