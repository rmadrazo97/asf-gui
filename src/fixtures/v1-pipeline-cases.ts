// Blueprints of every shape the Pipeline screen must draw: an agent or a person may write any pipeline in OFS, so the
// screen is tested on more than the core pack's. Each case is a `pipeline` answer as raw JSON (the malformed ones are
// not valid PipelineResponse values on purpose). Made-up values only; the 60-stage one comes from a seeded generator,
// so it is the same on every run.
import type { PipelineResponse, PipelineStage } from '../pipelineApi.ts'
import { PIPELINE } from './v1-pipeline.ts'

const source = { path: '.factory/factory.yaml', repo: 'example/factory', ref: '0123456789abcdef0123456789abcdef01234567', url: null }

/** A stage with the contract's fields; `to` as given. */
const stage = (id: string, to: PipelineStage['to'], more: Partial<PipelineStage> = {}): PipelineStage => ({
  id, displayName: id[0].toUpperCase() + id.slice(1), description: `The ${id} stage.`, worker: 'implement', prompt: null,
  compose: [], gates: [], to, lines: null, ...more,
})
const answer = (stages: PipelineStage[], start: string, more: Partial<PipelineResponse> = {}): PipelineResponse => ({
  source, yaml: '', truncated: false, worker: 'foreman', start, stages, workers: {}, stats: {}, ...more,
})
const go = (stage: string, when: string | null = null) => ({ stage, when })

/** A small seeded generator (mulberry32), so the random blueprint is the same on every run. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** `n` stages, each with one to three edges forward, some back (cycles), some to End, with made-up stats on most. */
export function randomBlueprint(n: number, seed = 7): PipelineResponse {
  const rnd = seeded(seed)
  const id = (i: number) => `stage-${String(i).padStart(2, '0')}`
  const workers = ['implement', 'verify', 'review', 'custom-bot', 'sre']
  const stages = Array.from({ length: n }, (_, i): PipelineStage => {
    const k = 1 + Math.floor(rnd() * 3)
    const to = Array.from({ length: k }, (): PipelineStage['to'][number] => {
      const r = rnd()
      if (i === n - 1 || r < 0.12) return go('end', `custom:done-${Math.floor(rnd() * 5)}`)
      if (r < 0.25) return go(id(Math.floor(rnd() * (i + 1))), `asf:review-asked-fixes-fix-steps-left`)
      return go(id(Math.min(n - 1, i + 1 + Math.floor(rnd() * 4))), rnd() < 0.3 ? null : `acme:path-${Math.floor(rnd() * 9)}`)
    })
    return stage(id(i), to, { worker: workers[Math.floor(rnd() * workers.length)], gates: rnd() < 0.15 ? [{ id: 'approve', when: 'asf:merge-tier-needs-human', prompt: 'Approve?', outputs: null }] : [] })
  })
  const stats = Object.fromEntries(stages.filter(() => rnd() < 0.8).map(s => [s.id, {
    steps30d: Math.floor(rnd() * 50), live: Math.floor(rnd() * 3), medianMs: Math.floor(rnd() * 3_600_000), recent: (['passed', 'failed', 'running'] as const).slice(0, 1 + Math.floor(rnd() * 3)),
  }]))
  return answer(stages, id(0), { stats })
}

export interface BlueprintCase {
  name: string
  raw: unknown
  /** Stage ids the screen must draw (all groups shown). */
  stages: string[]
  /** Unknown targets drawn as "unknown: <id>" markers. */
  unknown?: string[]
  /** The screen says something about what it could not draw. */
  notes?: boolean
}

const linear = Array.from({ length: 10 }, (_, i) => stage(`step-${i + 1}`, [go(i === 9 ? 'end' : `step-${i + 2}`)]))
const LONG = 'a-stage-with-a-very-long-name-that-goes-on-and-on-past-any-node-width-without-a-single-space-in-it'

/** Stage ids that are Object.prototype members: a lookup on a plain object would find the inherited one. */
export const PROTO_IDS = ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__'] as const
/** A blueprint of those ids, some with stats (`__proto__` as an own key, as JSON.parse makes it). */
export const PROTO_BLUEPRINT: PipelineResponse = answer(
  PROTO_IDS.map((id, i) => stage(id, [go(PROTO_IDS[i + 1] ?? 'end', i ? 'custom:next' : null)], { worker: id })),
  'constructor',
  { stats: JSON.parse(JSON.stringify({ toString: { steps30d: 4, live: 1, medianMs: 60_000, recent: ['passed', 'failed'] } }).replace('}}', '},"__proto__":{"steps30d":2,"live":0,"medianMs":null,"recent":["passed"]}}')) },
)

/** Every stage of every case, with all groups shown. */
export const BLUEPRINT_CASES: readonly BlueprintCase[] = [
  { name: 'the core pack', raw: PIPELINE, stages: PIPELINE.stages.map(s => s.id) },
  { name: 'one stage', raw: answer([stage('only', [go('end')])], 'only'), stages: ['only'] },
  { name: 'no stages', raw: answer([], 'nothing'), stages: [] },
  { name: 'ten in a line', raw: answer(linear, 'step-1'), stages: linear.map(s => s.id) },
  {
    name: 'a diamond', stages: ['a', 'b', 'c', 'd'],
    raw: answer([stage('a', [go('b', 'acme:left'), go('c', 'acme:right')]), stage('b', [go('d')]), stage('c', [go('d')]), stage('d', [go('end', 'asf:service-merged')])], 'a'),
  },
  {
    name: 'cycles, mutual and self', stages: ['a', 'b', 'c', 'x', 'y'],
    raw: answer([
      stage('a', [go('a', 'asf:change-requested'), go('b')]), stage('b', [go('c')]), stage('c', [go('a', 'asf:head-moved'), go('x', 'asf:checks-passed')]),
      stage('x', [go('y')]), stage('y', [go('x', 'asf:checks-failed-fix-steps-left'), go('end', 'asf:service-merged')]),
    ], 'a'),
  },
  {
    name: 'unreachable stages and only-End exits', stages: ['main', 'orphan', 'island-a', 'island-b'],
    raw: answer([stage('main', [go('end', 'asf:declined'), go('end', 'asf:service-merged')]), stage('orphan', [go('end', 'x:one'), go('end', 'x:two')]),
      stage('island-a', [go('island-b')]), stage('island-b', [go('island-a')])], 'main'),
  },
  { name: 'sixty stages, seeded', raw: randomBlueprint(60), stages: randomBlueprint(60).stages.map(s => s.id) },
  { name: 'ninety stages, seeded', raw: randomBlueprint(90, 11), stages: randomBlueprint(90, 11).stages.map(s => s.id) },
  {
    name: 'malformed stages and edges', notes: true, unknown: ['ghost', 'phantom'],
    stages: ['bare', 'stringy', 'ghosted', 'gated', LONG, 'dup', 'core-ish'],
    raw: {
      source, yaml: 'stages:\n  bare: {}\n', truncated: true, worker: 'foreman', start: 'bare',
      stages: [
        null, 5, 'text', { displayName: 'No id' },
        { id: 'bare' },
        { id: 'stringy', to: 'gated' },
        { id: 'ghosted', displayName: 'Ghosted', to: [{ stage: 'ghost', when: 'asf:checks-passed' }, { stage: 'phantom' }, { stage: 'ghost', when: 'other' }, { nope: 1 }, 'gated'] },
        { id: 'gated', worker: 'never-heard-of-it', gates: [{ id: 'one', when: 'asf:criteria-changed', prompt: 'One?' }, { id: 'two', when: 'acme:who-knows' }, { bad: true }],
          to: [{ stage: 'gated', when: 'asf:change-requested' }, { stage: 'gated', when: 'acme:again' }, { stage: LONG }, { stage: LONG, when: 'acme:twice' }], lines: [900, 950] },
        { id: LONG, displayName: LONG, description: LONG.repeat(3), to: [{ stage: 'end' }], lines: [2, 1] },
        { id: 'dup', to: { stage: 'bare' } },
        { id: 'dup', displayName: 'Second dup' },
        { id: 'end', displayName: 'A stage named end' },
        { id: 'core-ish', worker: 7, displayName: '', to: [{ stage: 'end', when: 7 }] },
      ],
      workers: { 'never-heard-of-it': 'not an object', implement: { description: 5 } },
      stats: { bare: { steps30d: -1, live: 0 }, stringy: 'many', gated: { steps30d: 3, live: 1, medianMs: 'soon', recent: ['passed', 'exploded', 4] }, ghosted: null },
    },
  },
  { name: 'start missing', notes: true, raw: { ...answer([stage('a', [go('b')]), stage('b', [go('end')])], 'a'), start: undefined }, stages: ['a', 'b'] },
  { name: 'start unknown', notes: true, raw: answer([stage('a', [go('end')])], 'nowhere'), stages: ['a'] },
  { name: 'stages as a map, to as a string', raw: { start: 'a', stages: { a: { to: 'b' }, b: { to: 'end' } } }, stages: ['a', 'b'] },
  { name: 'not an object', notes: false, raw: null, stages: [] },
  { name: 'an array', notes: false, raw: [], stages: [] },
  { name: 'ids named like Object.prototype members', notes: false, raw: PROTO_BLUEPRINT, stages: [...PROTO_IDS] },
  {
    name: 'names that would collide as `from>to` edge ids', stages: ['a', 'b>s:c', 'a>s:b', 'c'],
    raw: answer([stage('a', [go('b>s:c'), go('a>s:b')]), stage('b>s:c', [go('end')]), stage('a>s:b', [go('c')]), stage('c', [go('end')])], 'a'),
  },
  { name: 'two hundred stages, seeded', raw: randomBlueprint(200, 13), stages: randomBlueprint(200, 13).stages.map(s => s.id) },
]
