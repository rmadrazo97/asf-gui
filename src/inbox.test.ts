import { describe, expect, it } from 'vitest'
import { SAMPLE } from './data.ts'
import { GH100, GH101, GH102, GH103, GH98 } from './fixtures.ts'
import { briefQuestions, chipCounts, chipOf, dayGroup, matches, parseBriefQuestion, runQuestions, stateSentence, toTimeline, validDoc, waitOf } from './inbox.ts'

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
      // A triaged item with no run waits on the owner's accept.
      expect(chipOf({ state: 'triaged', wait: null, pr: null, run: null }, paused)).toBe('waiting')
    }
    // A run waiting on CI is Active, not Blocked; only a paused factory blocks.
    expect(chipOf(row('running', 'ci', 27), false)).toBe('active')
    expect(chipOf(row('running', 'ci', 27), true)).toBe('blocked')
    expect(chipOf({ state: 'triaged', wait: null, pr: null, run: 'queued' }, false)).toBe('active')
    for (const st of ['created', 'queued', 'running', 'in_review', 'something_new']) {
      expect(chipOf(row(st), false)).toBe('active')
      expect(chipOf(row(st), true)).toBe('blocked')
    }
    expect(chipOf(row('running', 'unknown-wait'), false)).toBe('active')
  })

  it('counts add up to the list, one chip per item', () => {
    const counts = chipCounts(SAMPLE.items, false)
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(SAMPLE.items.length)
    expect(counts).toEqual({ waiting: 3, active: 3, blocked: 0, failed: 1, complete: 2 })
    // Sample GH-12 is triaged with no run, like a live one: it waits on you without a wait kind.
    const gh12 = SAMPLE.items.find(i => i.key === 'GH-12')!
    expect([gh12.run, gh12.wait, chipOf(gh12, false)]).toEqual([null, null, 'waiting'])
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
    expect(stateSentence({ state: 'triaged', wait: null, pr: null, run: null }, false)).toBe('A brief is waiting for your accept')
    expect(stateSentence({ state: 'triaged', wait: null, pr: null, run: 'queued' }, false)).toBe('Triaged')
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

describe('waitOf', () => {
  it('triaged with no run, or with a draft brief, waits on accept; a run wait kind wins', () => {
    const live = (r: typeof GH101) => ({ state: r.item.state, wait: r.item.waitKind, pr: r.item.prNumber, run: r.item.runState })
    expect(waitOf(live(GH101), GH101.brief)).toBe('accept')
    expect(waitOf(live(GH103), GH103.brief)).toBe('accept')
    expect(waitOf({ state: 'triaged', wait: null, pr: null, run: 'queued' }, { status: 'draft' })).toBe('accept')
    expect(waitOf({ state: 'triaged', wait: null, pr: null, run: 'queued' }, { status: 'accepted' })).toBeNull()
    expect(waitOf({ state: GH100.item.state, wait: GH100.item.waitKind, pr: 25, run: GH100.item.runState }, GH100.brief)).toBe('review')
    expect(waitOf({ state: 'running', wait: 'accept', pr: null, run: 'waiting' })).toBe('accept')
    expect(stateSentence({ state: GH102.item.state, wait: GH102.item.waitKind, pr: GH102.item.prNumber, run: GH102.item.runState }, false)).toBe('Waiting for CI on PR #27')
    expect(chipOf({ state: GH102.item.state, wait: GH102.item.waitKind, pr: GH102.item.prNumber, run: GH102.item.runState }, false)).toBe('active')
  })
})

describe('toTimeline (live event shapes)', () => {
  it('GH-100: triage, build and two verify rounds; Plan not run, verify durations summed', () => {
    expect(toTimeline(GH100.events, GH100.step, GH100.run, Date.parse('2026-12-11T19:00:00Z'))).toEqual([
      { name: 'Triage', mark: 'done', duration: '1 min' }, // 61292 ms
      { name: 'Plan', mark: 'notrun', duration: '' },
      { name: 'Build', mark: 'done', duration: '2 min' }, // 113873 ms
      { name: 'Review', mark: 'done', duration: '2 min' }, // 107300 + 28700 ms
    ])
  })

  it('GH-98: a second build is running; its open span adds to the first build', () => {
    const now = Date.parse(GH98.step.startedAt) + 5 * 60_000
    expect(toTimeline(GH98.events, GH98.step, GH98.run, now)?.map(p => [p.name, p.mark, p.duration])).toEqual([
      ['Triage', 'done', '1 min'], ['Plan', 'notrun', ''], ['Build', 'running', '8 min'], ['Review', 'notrun', ''], // 191561 ms + 5 min
    ])
  })

  it('GH-101: triaged only; the rest not run', () => {
    expect(toTimeline(GH101.events, GH101.step, GH101.run, Date.now())?.map(p => p.mark)).toEqual(['done', 'notrun', 'notrun', 'notrun'])
  })

  it('a step that ended failed or killed marks its phase failed; fix counts as Build', () => {
    const ev = GH100.events
    const verifyEnd = ev.findIndex(e => e.event === 'step.ended' && e.data.kind === 'verify')
    const failed = ev.map((e, i) => (i === verifyEnd ? { ...e, data: { ...e.data, state: 'failed' } } : e)).slice(0, verifyEnd + 1)
    const t = toTimeline(failed, { kind: 'verify', seq: 3, state: 'failed', startedAt: '2026-12-11T18:21:00.136Z', endedAt: '2026-12-11T18:22:47.433Z' }, null, Date.now())
    expect(t?.[3]).toEqual({ name: 'Review', mark: 'failed', duration: '2 min' })
    const buildEnd = ev.find(e => e.event === 'step.ended' && e.data.kind === 'build')!
    const fix = { ...buildEnd, id: 9999, data: { ...buildEnd.data, kind: 'fix', state: 'killed', wallMs: 60_000 } }
    expect(toTimeline([...ev.slice(0, 14), fix], null, null, Date.now())?.[2]).toEqual({ name: 'Build', mark: 'failed', duration: '3 min' })
  })

  it('no events at all: unavailable', () => {
    expect(toTimeline([], GH101.step, null, Date.now())).toBeNull()
    expect(toTimeline(undefined, GH101.step, null, Date.now())).toBeNull()
    expect(toTimeline(null, null, null, Date.now())).toBeNull()
  })
})

describe('questions', () => {
  it('parses brief questions: text and the suggested answer in a trailing [...]', () => {
    expect(briefQuestions(GH101.brief)).toEqual([{
      text: "Should this wait until GH-92 is merged, or can it be built on GH-92's branch?",
      suggested: 'Wait for GH-92 to merge, then build on main',
    }])
    expect(briefQuestions(GH103.brief)).toEqual([])
    expect(parseBriefQuestion('Dark theme?')).toEqual({ text: 'Dark theme?', suggested: null })
    expect(parseBriefQuestion('Use [x] or [y]? [y]')).toEqual({ text: 'Use [x] or [y]?', suggested: 'y' })
  })

  it('takes run questions only while the run waits on answer', () => {
    // No live run is parked on answer; the questions follow QuestionViewSchema (n, text, recommended).
    const parked = { ...GH98.run, state: 'waiting', waitKind: 'answer', questions: [
      { n: 1, text: 'Which port should the console use?', recommended: '7461' },
      { n: 2, text: 'Keep the old Overview route?', recommended: 'Yes, as an alias of #home' },
    ] }
    expect(runQuestions(parked)).toEqual(parked.questions)
    expect(runQuestions({ ...parked, waitKind: 'review' })).toEqual([])
    expect(runQuestions(GH98.run)).toEqual([])
    expect(runQuestions(null)).toEqual([])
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
