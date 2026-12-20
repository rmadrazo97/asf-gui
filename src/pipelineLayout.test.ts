// Any blueprint lays out: the core pack's, small and large ones, cycles, and malformed answers. With every group shown,
// each stage has a node, each drawn edge has a route, no coordinate is NaN, and no two nodes overlap. Real ELK.
import { describe, expect, it } from 'vitest'
import { BLUEPRINT_CASES } from './fixtures/v1-pipeline-cases.ts'
import { groupsFor, stageNode, toPipeline, unknownNode, type Box } from './pipeline.ts'
import { layoutPipeline } from './pipelineLayout.ts'

const overlap = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
const finite = (...n: number[]) => n.every(Number.isFinite)

describe.each(BLUEPRINT_CASES)('$name', c => {
  it('reads without throwing, and lays out every stage with routed edges, finite and apart', async () => {
    const p = toPipeline(c.raw)
    expect(p.stages.map(s => s.id).sort()).toEqual([...c.stages].sort())
    if (c.notes !== undefined) expect(p.notes.length > 0).toBe(c.notes)
    const groups = groupsFor(p.stages)
    const all = Object.fromEntries(groups.map(g => [g.id, true]))
    const t0 = performance.now()
    const lay = await layoutPipeline(p, groups, all)
    const ms = performance.now() - t0
    const n = p.stages.length
    expect(ms).toBeLessThan(n > 100 ? 6_000 : n >= 60 ? 1_500 : 1_000)

    const ids = new Set(lay.nodes.map(n => n.node.id))
    for (const s of c.stages) expect(ids.has(stageNode(s)), s).toBe(true)
    for (const u of c.unknown ?? []) expect(ids.has(unknownNode(u)), u).toBe(true)
    expect(lay.nodes).toHaveLength(lay.graph.nodes.length)

    for (const { box } of lay.nodes) expect(finite(box.x, box.y, box.width, box.height) && box.width > 0 && box.height > 0).toBe(true)
    for (const e of lay.edges) {
      expect(ids.has(e.from) && ids.has(e.to), e.id).toBe(true)
      expect(e.points, e.id).not.toBeNull()
      for (const q of e.points!) expect(finite(q.x, q.y), e.id).toBe(true)
    }
    for (let i = 0; i < lay.nodes.length; i++) {
      for (let j = i + 1; j < lay.nodes.length; j++) {
        expect(overlap(lay.nodes[i].box, lay.nodes[j].box), `${lay.nodes[i].node.id} and ${lay.nodes[j].node.id}`).toBe(false)
      }
    }
    for (const g of lay.groups) expect(finite(g.box.x, g.box.y, g.box.width, g.box.height)).toBe(true)
    // A drawn group box takes in no stage of another group; a group without its box tags its stages instead.
    for (const g of lay.groups) {
      const mine = new Set(groups.find(x => x.id === g.id)!.stages.map(stageNode))
      for (const { node, box } of lay.nodes) if (node.kind === 'stage' && !mine.has(node.id)) expect(overlap(g.box, box), `${g.id} takes in ${node.id}`).toBe(false)
    }
    const drawn = new Set(lay.groups.map(g => g.id))
    for (const g of groups) {
      if (drawn.has(g.id)) continue
      for (const { node, tag } of lay.nodes) if (node.kind === 'stage' && g.stages.includes(node.stage)) expect(tag, node.id).toBe(g.label)
    }
  })
})

describe('group boxes', () => {
  it('with every core group shown, a box that would take in another group\'s stage is left out and its stages are tagged', async () => {
    const p = toPipeline(BLUEPRINT_CASES[0].raw)
    const groups = groupsFor(p.stages)
    const lay = await layoutPipeline(p, groups, Object.fromEntries(groups.map(g => [g.id, true])))
    const tagged = lay.nodes.filter(n => n.tag)
    // Either every group keeps its box or some are tagged; never both a box and tags for one group.
    for (const g of lay.groups) expect(tagged.some(n => n.tag === g.label), g.id).toBe(false)
    expect(lay.groups.length + new Set(tagged.map(n => n.tag)).size).toBe(groups.length)
  })
})

describe('the core pack, as the mock shows it', () => {
  it('with Request runs only: Request, the eight stages and End, flat, top to bottom from Request', async () => {
    const p = toPipeline(BLUEPRINT_CASES[0].raw)
    const groups = groupsFor(p.stages)
    const lay = await layoutPipeline(p, groups, { 'g-req': true })
    expect(lay.nodes.map(n => n.node.id)).toEqual(['t:start', 's:triage', 's:spec', 's:build', 's:verify', 's:fix', 's:conflict-fix', 's:merge', 's:review', 't:end'])
    const y = (id: string) => lay.nodes.find(n => n.node.id === id)!.box.y
    expect(y('t:start')).toBeLessThan(y('s:triage'))
    expect(y('s:triage')).toBeLessThan(y('s:verify'))
    expect(y('s:verify')).toBeLessThan(y('s:merge'))
    expect(lay.groups.map(g => g.label)).toEqual(['Request runs'])
  })
})
