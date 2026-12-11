import { describe, expect, it } from 'vitest'
import type { ItemEvent } from './api.ts'
import { SAMPLE } from './data.ts'
import { chipCounts, chipOf, dayGroup, matches, openQuestions, stateSentence, toTimeline, validDoc } from './inbox.ts'

const row = (state: string, wait: string | null = null, pr: number | null = null) => ({ state, wait, pr })
const item = (key: string, title: string, app: string | null, state = 'running', wait: string | null = null, pr: number | null = null) =>
  ({ key, title, app, state, wait, pr })

describe('chipOf', () => {
  it('maps every state and wait kind to exactly one chip, in precedence order', () => {
    for (const paused of [false, true]) {
      expect(chipOf(row('failed'), paused)).toBe('failed')
      expect(chipOf(row('failed', 'answer'), paused)).toBe('failed')
      expect(chipOf(row('merged'), paused)).toBe('complete')
      expect(chipOf(row('cancelled', 'review'), paused)).toBe('complete')
      for (const w of ['answer', 'accept', 'review', 'level']) expect(chipOf(row('running', w), paused)).toBe('waiting')
      expect(chipOf(row('in_review', 'ci'), paused)).toBe('blocked')
    }
    for (const st of ['created', 'triaged', 'queued', 'running', 'in_review', 'something_new']) {
      expect(chipOf(row(st), false)).toBe('active')
      expect(chipOf(row(st), true)).toBe('blocked')
    }
    expect(chipOf(row('running', 'unknown-wait'), false)).toBe('active')
  })

  it('counts add up to the list, one chip per item', () => {
    const counts = chipCounts(SAMPLE.items, false)
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(SAMPLE.items.length)
    expect(counts).toEqual({ waiting: 3, active: 2, blocked: 1, failed: 1, complete: 2 })
    const paused = chipCounts(SAMPLE.items, true)
    expect(paused).toEqual({ waiting: 3, active: 0, blocked: 3, failed: 1, complete: 2 })
  })
})

describe('stateSentence', () => {
  it('says where the item stands in one plain line', () => {
    expect(stateSentence(row('running', 'answer'), false)).toBe('A question needs your answer')
    expect(stateSentence(row('triaged', 'accept'), false)).toBe('A brief is waiting for your accept')
    expect(stateSentence(row('in_review', 'review', 64), false)).toBe('In review: PR #64')
    expect(stateSentence(row('in_review', 'review'), false)).toBe('Waiting for your review')
    expect(stateSentence(row('running', 'level'), false)).toBe('Needs a higher level')
    expect(stateSentence(row('in_review', 'ci', 30), false)).toBe('Waiting for CI on PR #30')
    expect(stateSentence(row('in_review', 'ci'), false)).toBe('Waiting for CI')
    expect(stateSentence(row('failed'), false)).toBe('Run failed and needs your attention')
    expect(stateSentence(row('merged', null, 27), false)).toBe('Merged: PR #27')
    expect(stateSentence(row('merged'), false)).toBe('Merged')
    expect(stateSentence(row('cancelled'), false)).toBe('Cancelled')
    expect(stateSentence(row('running'), true)).toBe('Factory paused')
    expect(stateSentence(row('merged', null, 27), true)).toBe('Merged: PR #27')
    expect(stateSentence(row('in_review', null, 64), false)).toBe('In review: PR #64')
    expect(stateSentence(row('running'), false)).toBe('Running')
    expect(stateSentence(row('queued'), false)).toBe('Queued')
    expect(stateSentence(row('triaged'), false)).toBe('Triaged')
    expect(stateSentence(row('created'), false)).toBe('Created')
    expect(stateSentence(row('waiting_for_level_up'), false)).toBe('waiting for level up')
  })
})

describe('dayGroup', () => {
  const now = new Date(2026, 11, 11, 15, 30).getTime()
  const iso = (d: Date) => d.toISOString()
  it('puts items under Today, This week or Older by local calendar day', () => {
    expect(dayGroup(iso(new Date(2026, 11, 11, 0, 0, 0)), now)).toBe('Today')
    expect(dayGroup(iso(new Date(2026, 11, 10, 23, 59, 59)), now)).toBe('This week')
    expect(dayGroup(iso(new Date(now - 6 * 86_400_000)), now)).toBe('This week')
    expect(dayGroup(iso(new Date(now - 8 * 86_400_000)), now)).toBe('Older')
    expect(dayGroup(null, now)).toBe('Older')
    expect(dayGroup('not a time', now)).toBe('Older')
  })

  it('sample data shows all three groups', () => {
    const groups = new Set(SAMPLE.items.map(i => dayGroup(i.updatedAt, Date.now())))
    expect(groups.has('This week')).toBe(true)
    expect(groups.has('Older')).toBe(true)
  })
})

describe('matches', () => {
  const a = item('GH-17', 'Map the API layer', 'asf-gui', 'in_review', 'review', 42)
  it('matches key, title, app and state sentence, case-insensitively', () => {
    expect(matches(a, '')).toBe(true)
    expect(matches(a, '   ')).toBe(true)
    expect(matches(a, 'gh-17')).toBe(true)
    expect(matches(a, ' API ')).toBe(true)
    expect(matches(a, 'ASF-GUI')).toBe(true)
    expect(matches(a, 'pr #42')).toBe(true)
    expect(matches(a, 'merged')).toBe(false)
    expect(matches(item('GH-1', 'x', null), 'asf')).toBe(false)
  })
})

describe('toTimeline', () => {
  const NOW = Date.parse('2026-12-04T14:00:00Z')
  const ended = (kind: string, wallMs: number): ItemEvent => ({ event: 'step.ended', kind, wallMs })
  const started = (kind: string): ItemEvent => ({ event: 'step.started', kind })

  it('direct route: Plan never ran and is skipped', () => {
    const t = toTimeline([started('triage'), ended('triage', 40_000), started('build'), ended('build', 660_000), started('verify'), ended('verify', 90_000)],
      { kind: 'verify', state: 'done' }, { state: 'done' }, NOW)
    expect(t).toEqual([
      { name: 'Triage', mark: 'done', duration: '40 s' },
      { name: 'Plan', mark: 'skipped', duration: '' },
      { name: 'Build', mark: 'done', duration: '11 min' },
      { name: 'Review', mark: 'done', duration: '2 min' },
    ])
  })

  it('running Build adds the open span to its duration', () => {
    const t = toTimeline([started('triage'), ended('triage', 30_000), started('spec'), ended('spec', 240_000), started('build')],
      { kind: 'build', state: 'running', startedAt: new Date(NOW - 5 * 60_000).toISOString() }, { state: 'running' }, NOW)
    expect(t?.map(p => [p.name, p.mark, p.duration])).toEqual([
      ['Triage', 'done', '30 s'], ['Plan', 'done', '4 min'], ['Build', 'running', '5 min'], ['Review', 'pending', ''],
    ])
  })

  it('failed Review is marked failed; verify and review both count as Review', () => {
    const t = toTimeline([ended('triage', 20_000), ended('build', 420_000), ended('verify', 60_000), ended('review', 120_000)],
      { kind: 'review', state: 'failed' }, { state: 'failed' }, NOW)
    expect(t?.[3]).toEqual({ name: 'Review', mark: 'failed', duration: '3 min' })
    expect(t?.[2].mark).toBe('done')
    expect(t?.[1].mark).toBe('skipped')
  })

  it('no usable events and no current step: unavailable', () => {
    expect(toTimeline([], null, null, NOW)).toBeNull()
    expect(toTimeline(undefined, undefined, undefined, NOW)).toBeNull()
    expect(toTimeline([{ event: 'run.created' }, { event: 'step.ended', kind: 'deploy', wallMs: 5 }, null as unknown as ItemEvent], { kind: 'other' }, null, NOW)).toBeNull()
  })
})

describe('openQuestions', () => {
  it('takes run questions, else brief questions with their default as recommended', () => {
    expect(openQuestions({ questions: [{ n: 2, text: 'Which port?', recommended: '7461' }] }, { questions: [{ text: 'ignored' }] }))
      .toEqual([{ n: 2, text: 'Which port?', answers: [{ text: '7461', recommended: true }] }])
    expect(openQuestions(null, { questions: [{ text: 'Dark theme?', default: 'yes' }, { text: 'Name?' }] })).toEqual([
      { n: 1, text: 'Dark theme?', answers: [{ text: 'yes', recommended: true }] },
      { n: 2, text: 'Name?', answers: [] },
    ])
    expect(openQuestions(null, null)).toEqual([])
  })
})

describe('validDoc', () => {
  it('accepts version 1 with a root, rejects anything else', () => {
    expect(validDoc({ version: 1, root: { id: 'r', label: 'R' } })).not.toBeNull()
    expect(validDoc({ version: 2, root: { id: 'r', label: 'R' } })).toBeNull()
    expect(validDoc({ version: 1 })).toBeNull()
    expect(validDoc(null)).toBeNull()
    expect(validDoc('x')).toBeNull()
  })
})
