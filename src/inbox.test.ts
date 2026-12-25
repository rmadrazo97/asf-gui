import { describe, expect, it } from 'vitest'
import { SAMPLE, type Item, type Need } from './data.ts'
import { GH100, GH101, GH102, GH103, GH98 } from './fixtures.ts'
import type { NeedsYouRow } from './api.ts'
import { BARE_ROWS, FAILED_RUN_NO_CHANGE, FAILED_RUN_PR_MERGED, FULL_ROWS, HISTORY_ROWS, RUN_PR_CONFLICT, SESSION_BRANCH } from './fixtures/v1-inbox.ts'
import { BULK_CAP, bulkActions, bulkNote, deckEntries, eventActor, expiryShort, expiryTag, standInTitle, historyLine, inboxCount, inboxMatches, inboxSplit, primaryAction, selectable, toEventRows, toInboxGroups } from './inbox.ts'
import { toViewer } from './viewer.ts'
import { briefAssumptions, briefQuestions, lineMatches, needHeading, needLabel, orderNeeds, parseBriefQuestion, runQuestions, stateSentence, toRequests, toTimeline, validDoc, waitOf } from './inbox.ts'
import { toNeed } from './live.ts'

const row = (state: string, wait: string | null = null, pr: number | null = null) => ({ state, wait, pr })

describe('needLabel and orderNeeds', () => {
  it('name every kind the factory serves, and list blocked and level-wait after the failed ones and before budget', () => {
    const served = FULL_ROWS.map(r => r.kind)
    for (const kind of served) expect(needLabel(kind)).not.toBe(kind)
    expect(needLabel('blocked')).toBe('Blocked')
    expect(needLabel('level-wait')).toBe('Waiting for a level')
    expect(needLabel('something-new')).toBe('something-new')
    const kinds = ['budget', 'level-wait', 'something-new', 'blocked', 'failed-triage', 'brief']
    const needs = kinds.map(kind => ({ kind, key: '—', sev: 'warn', text: kind, cmd: 'factory status', facts: [] }) as unknown as Need)
    expect(orderNeeds(needs).map(n => n.kind)).toEqual(['brief', 'failed-triage', 'blocked', 'level-wait', 'budget', 'something-new'])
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

/* ---------- the Requests page ---------- */

const listed = (key: string, over: Partial<Item> = {}): Item => ({
  key, title: `Title of ${key}`, state: 'running', run: 'running', route: null, agent: null, pr: null, tier: null, wait: null,
  updated: '1 h ago', steps: null, app: 'asf-gui', updatedAt: null, ...over,
})
const says = (text: string, who: string, step: string, percent: number, back?: string): Pick<Item, 'plain' | 'progress'> =>
  ({ plain: { text, who }, progress: { percent, step, ...(back ? { back } : {}) } })
const need = (kind: string, key: string, over: Partial<Need> = {}): Need => ({ kind, key, text: `Text of ${key}`, cmd: `factory status ${key}`, sev: 'warn', app: 'asf-gui', ...over })
const READY = { state: 'ready', reason: 'Ready. Waiting for the owner to approve.' }
const keys = (ls: { key: string }[] | null) => ls && ls.map(l => l.key)

describe('toRequests', () => {
  const items = [
    listed('GH-1', says('Fixing the change: the tests failed', 'factory', 'build', 33, 'Back to Build: the tests failed')),
    listed('GH-2', says('Ready. Waiting for the owner to approve.', 'owner', 'ready', 66)),
    listed('GH-3', says('Waiting: the factory is paused', 'owner', 'build', 33)),
    listed('GH-4', says('Waiting for the person who asked to answer its questions', 'requester', 'plan', 16)),
    listed('GH-5', { state: 'in_review', wait: 'review', pr: 42 }),
  ]
  const d = { items, needs: [need('run-pr', 'GH-2', { handOver: READY, tier: 'full-review' }), need('brief', 'GH-9')], merged: [listed('GH-7', says('Merged', 'nobody', 'live', 100))] }

  it('heads a row with no listed request as before: the title on a pull request or failed run, else the text', () => {
    const needs = [...FULL_ROWS, RUN_PR_CONFLICT as NeedsYouRow].map(toNeed)
    const lines = toRequests({ items: [], needs, merged: [] }).needs
    const heading = (kind: string) => lines.find(l => l.need?.kind === kind)!.title
    expect(heading('session-pr')).toBe('Session pull request #33: Strip the port from links')
    expect(heading('session-review')).toBe('Review session pull request #34: Tidy the order emails')
    expect(heading('brief')).toBe('Accept the brief for "Add a dark theme"')
    expect(heading('blocked')).toBe('Blocked (missing-access): The step cannot read the payments repo.')
    expect(heading('run-pr')).toBe('Map the API layer')
    expect(needHeading({ kind: 'failed-run', title: null, text: 'Run failed: checks' })).toBe('Run failed: checks')
  })

  it('lists every request once: a person acts next, the factory does, or it is merged', () => {
    const r = toRequests(d)
    expect(keys(r.needs)).toEqual(['GH-9', 'GH-2', 'GH-3', 'GH-4'])
    expect(keys(r.working)).toEqual(['GH-1', 'GH-5'])
    expect(keys(r.live)).toEqual(['GH-7'])
  })

  it("shows the factory's sentence, percentage and reason for going back as they are sent", () => {
    const r = toRequests(d)
    for (const l of [...r.needs, ...r.working, ...r.live!]) {
      if (!l.item) continue
      expect([l.sentence, l.percent, l.back]).toEqual([l.item.plain?.text ?? null, l.item.progress?.percent ?? null, l.item.progress?.back ?? null])
    }
    expect(r.working[0]).toMatchObject({ label: 'Build', sentence: 'Fixing the change: the tests failed', percent: 33, back: 'Back to Build: the tests failed' })
    expect(r.needs[1]).toMatchObject({ label: 'Pull request to review', title: 'Title of GH-2', percent: 66 })
  })

  it('makes up nothing for a request the factory says nothing about', () => {
    const nothing = { key: 'GH-5', sentence: null, percent: null, back: null }
    expect(toRequests(d).working[1]).toMatchObject({ ...nothing, label: 'in review' })
    // Nor when needs-you has a row for it without a hand-over: the label then says what the row is.
    expect(toRequests({ ...d, needs: [need('run-pr', 'GH-5', { tier: 'full-review' })] }).needs[0]).toMatchObject({ ...nothing, label: 'Pull request to review', ask: null })
  })

  it('a failed request is only a needs-you row: its hand-over says why, or else the row says what it is', () => {
    const reason = "Needs the owner's decision: the tests still fail after the last fix"
    const of = (over: Partial<Need>) => toRequests({ items: [], merged: null, needs: [need('failed-run', 'GH-8', { text: 'Run failed: checks', title: 'CI fix', ...over })] }).needs[0]
    expect(of({ handOver: { state: 'decision', reason } })).toMatchObject({ label: 'Failed run', title: 'CI fix', sentence: reason, percent: null })
    expect(of({})).toMatchObject({ label: 'Failed run', title: 'CI fix', sentence: null })
    expect(of({ title: null })).toMatchObject({ title: 'Run failed: checks' })
  })

  it('without the needs-you answer the factory still says who acts next; without a merged list Live is not known', () => {
    const r = toRequests({ ...d, merged: null, unavailable: { 'needs-you': 'failed' } })
    expect(keys(r.needs)).toEqual(['GH-2', 'GH-3', 'GH-4'])
    expect(r.live).toBeNull()
  })

  it('search matches the key, title, app, step, sentence and the facts of the needs-you row', () => {
    const [, ready] = toRequests({ ...d, needs: [need('brief', 'GH-9'), need('run-pr', 'GH-2', { handOver: READY, facts: ['tier full-review'] })] }).needs
    for (const q of ['', '  ', 'gh-2', ' TITLE of ', 'ASF-GUI', 'pull request to review', 'to approve', 'full-review']) expect(lineMatches(ready, q), q).toBe(true)
    expect(lineMatches(ready, 'merged')).toBe(false)
  })
})

describe('sample data', () => {
  it('has what the factory sends: a sentence and a percentage for every request, the merged ones on their own', () => {
    for (const i of [...SAMPLE.items, ...SAMPLE.merged!]) expect([i.key, !!i.plain?.text, typeof i.progress?.percent]).toEqual([i.key, true, 'number'])
    const r = toRequests(SAMPLE)
    expect(keys(r.needs)).toHaveLength(SAMPLE.needs.length)
    expect(keys(r.working)).toEqual(['GH-14', 'GH-11', 'GH-9'])
    expect(keys(r.live)).toEqual(['GH-7', 'GH-6'])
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

  // GH-100's build rows under another step kind.
  const buildAs = (kind: string, end: Record<string, unknown> = {}) =>
    GH100.events.map(e => ('kind' in e.data && e.data.kind === 'build' ? { ...e, data: { ...e.data, kind, ...(e.event === 'step.ended' ? end : {}) } } : e))

  it('an undo takes the place of the build and is named Undo', () => {
    const marks = (events: Parameters<typeof toTimeline>[0], step: Parameters<typeof toTimeline>[1] = GH100.step) =>
      toTimeline(events, step, null, Date.now())?.map(p => [p.name, p.mark])
    expect(toTimeline(buildAs('undo'), GH100.step, null, Date.now())?.[2]).toEqual({ name: 'Undo', mark: 'done', duration: '2 min' })
    expect(marks(buildAs('undo'))).toEqual([['Triage', 'done'], ['Plan', 'notrun'], ['Undo', 'done'], ['Review', 'done']])
    expect(marks(buildAs('undo', { state: 'failed' }))?.[2]).toEqual(['Undo', 'failed'])
    expect(marks(GH101.events, { ...GH101.step, kind: 'undo', state: 'running' })?.[2]).toEqual(['Undo', 'running'])
  })

  it('a step kind the console does not know gets a phase of its own, done, failed or running', () => {
    const now = Date.parse(GH101.step.startedAt) + 60_000
    expect(toTimeline(buildAs('context-review'), GH100.step, null, now)?.slice(2)).toEqual([
      { name: 'Build', mark: 'notrun', duration: '' }, { name: 'Review', mark: 'done', duration: '2 min' },
      { name: 'Context review', mark: 'done', duration: '2 min' },
    ])
    expect(toTimeline(buildAs('onboard', { state: 'killed' }), GH100.step, null, now)?.[4]).toEqual({ name: 'Onboard', mark: 'failed', duration: '2 min' })
    expect(toTimeline(GH101.events, { ...GH101.step, kind: 'onboard', state: 'running' }, null, now)?.[4]).toEqual({ name: 'Onboard', mark: 'running', duration: '1 min' })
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

  it('takes the assumptions of a brief as sent, and none from a brief without them', () => {
    expect(briefAssumptions({ ...GH101.brief, assumptions: ['Amounts are in euros [EUR].', ' '] })).toEqual(['Amounts are in euros [EUR].'])
    expect(briefAssumptions(GH101.brief)).toEqual([])
    expect(briefAssumptions(null)).toEqual([])
    const sent = (assumptions: unknown) => briefAssumptions({ ...GH101.brief, assumptions } as never)
    for (const malformed of ['Amounts are in euros.', null, {}, 2, []]) expect(sent(malformed)).toEqual([])
    expect(sent([1, {}, null, '', 'One file per month.'])).toEqual(['One file per month.'])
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

/* ---------- the Inbox screen ---------- */

describe('toInboxGroups', () => {
  const needs = [...[...FULL_ROWS, RUN_PR_CONFLICT, FAILED_RUN_NO_CHANGE, SESSION_BRANCH].map(r => toNeed(r as unknown as NeedsYouRow)),
    toNeed({ kind: 'deploy-key', key: 'SHOP-99', app: 'shop' } as unknown as NeedsYouRow),
    { kind: 'budget', key: '—', text: 'Daily runs 9/10 used', cmd: 'factory status', sev: 'warn' } as Need]
  const item = (key: string, state: string, who: string): Item => ({ ...SAMPLE.items[0], key, state, app: 'shop', title: `Title of ${key}`, plain: { text: 'x', who } })
  const base = { items: [item('SHOP-70', 'running', 'factory'), item('SHOP-71', 'triaged', 'owner'), item('SHOP-72', 'failed', 'factory')], needs, merged: null }
  const keys = (ls: { need: Need | null; key: string }[]) => ls.map(l => l.need?.kind ?? l.key)

  it('puts every needs-you kind in its group: failed runs and triage under Failed, blocked and level-wait under Blocked, the rest (unknown too) under Needs you', () => {
    const g = toInboxGroups(base, null)
    expect(keys(g.needs)).toEqual(['budget', 'brief', 'question', 'run-pr', 'session-pr', 'session-review', 'session-branch', 'raised', 'deploy-key', 'SHOP-71'])
    expect(keys(g.failed)).toEqual(['failed-run', 'failed-triage', 'SHOP-72'])
    expect(keys(g.blocked)).toEqual(['blocked', 'level-wait'])
    expect(keys(g.working)).toEqual(['SHOP-70'])
    expect(g.done).toBeNull()
    // The budget line is an info row with no key.
    expect([g.needs[0].info, g.needs[0].title]).toEqual([true, 'Daily runs 9/10 used'])
    expect(inboxCount(g)).toBe(9 + 3 + 2)
    // The header pill splits the same rows: Needs you and Blocked need the person, Failed is said apart.
    expect(inboxSplit(g)).toEqual({ need: 9 + 2, failed: 3 })
  })

  it('a row with no title is named by its branch or its key, never a guess; a row with one shows it', () => {
    const bare = BARE_ROWS.map(r => toNeed(r as unknown as NeedsYouRow))
    const g = toInboxGroups({ items: [], needs: [...bare, toNeed(SESSION_BRANCH as unknown as NeedsYouRow)], merged: null }, null)
    const all = [...g.needs, ...g.failed, ...g.blocked]
    const shown = Object.fromEntries(all.map(l => [l.need!.kind, l.untitled ? null : l.title]))
    expect(shown).toMatchObject({
      question: null, raised: null, blocked: null, 'level-wait': null, 'failed-triage': null, 'session-branch': null,
      brief: 'Add a light theme', 'session-pr': 'Rename the env file', 'session-review': 'Tidy the order emails',
    })
    const named = Object.fromEntries(all.filter(l => l.untitled).map(l => [l.need!.kind, [l.title, l.keyTitle ?? false]]))
    expect(named).toEqual({
      question: ['SHOP-20', true], raised: ['SHOP-31', true], blocked: ['SHOP-40', true], 'level-wait': ['SHOP-41', true],
      'failed-triage': ['SHOP-54', true], 'session-branch': ['session/try-it', true],
    })
    // The row's own sentence is the factory's need text, as sent.
    expect(all.find(l => l.need!.kind === 'blocked')?.sentence).toBe('Blocked (other)')
  })

  it('a raised or session row about a listed request with no sentence of its own says the need text once', () => {
    const raised = toNeed(FULL_ROWS.find(r => r.kind === 'raised') as unknown as NeedsYouRow)
    const listed: Item = { ...SAMPLE.items[0], key: raised.key, app: 'shop', title: 'Pin the base image', plain: undefined }
    const [line] = toInboxGroups({ items: [listed], needs: [raised], merged: null }, null).needs
    expect([line.sentence, line.ask]).toEqual([raised.text, null])
    // With its own sentence, the request keeps the need text as the ask beside it.
    const said = toInboxGroups({ items: [{ ...listed, plain: { text: 'Building the change', who: 'factory' } }], needs: [raised], merged: null }, null).needs[0]
    expect([said.sentence, said.ask]).toEqual(['Building the change', raised.text])
  })

  it('carries a row\'s expiresAt', () => {
    const g = toInboxGroups(base, null)
    expect(g.blocked[0].expiresAt).toBe(FULL_ROWS.find(r => r.kind === 'blocked')!.expiresAt)
    expect(g.failed[0].expiresAt).toBeNull()
  })

  it('Done lists the finished requests of history, never a key shown above or a failed one; without history it is status.merged', () => {
    const rows = [...Object.values(HISTORY_ROWS), { ...HISTORY_ROWS.merged, key: 'SHOP-70' }, { ...HISTORY_ROWS.merged, key: 'SHOP-80', state: 'failed' as const }]
    expect(toInboxGroups(base, rows).done!.map(l => l.key)).toEqual(['SHOP-12', 'SHOP-11', 'SHOP-10', 'SHOP-9'])
    const merged = [{ ...SAMPLE.items[0], key: 'SHOP-60', state: 'merged' }]
    expect(toInboxGroups({ ...base, merged }, null).done!.map(l => l.key)).toEqual(['SHOP-60'])
    expect(toInboxGroups({ ...base, merged }, []).done).toEqual([])
  })

  it('a needs-you read that failed leaves Needs you, Failed and Blocked empty; the requests that wait on a person still show', () => {
    const g = toInboxGroups({ ...base, unavailable: { 'needs-you': 'failed' } }, null)
    expect([keys(g.needs), g.failed.map(l => l.key), g.blocked]).toEqual([['SHOP-71'], ['SHOP-72'], []])
  })
})

describe('historyLine', () => {
  it('says how each request finished, as sent', () => {
    const l = (k: keyof typeof HISTORY_ROWS) => { const x = historyLine(HISTORY_ROWS[k]); return [x.label, x.sentence, x.title, x.untitled, x.takenBackBy] }
    expect(l('merged')).toEqual(['Merged', null, 'Add a sitemap', false, null])
    expect(l('takenBack')).toEqual(['Taken back', 'Taken back by SHOP-13', 'Inline the fonts', false, 'SHOP-13'])
    expect(l('cancelled')).toEqual(['Cancelled', 'killed', 'SHOP-10', true, null])
    expect(l('expired')).toEqual(['Expired', 'expired', 'Old idea', false, null])
  })

  it('is found by its state and reason', () => {
    expect(inboxMatches(historyLine(HISTORY_ROWS.cancelled), 'kill')).toBe(true)
    expect(inboxMatches(historyLine(HISTORY_ROWS.expired), 'expired')).toBe(true)
    expect(inboxMatches(historyLine(HISTORY_ROWS.merged), 'nothing like this')).toBe(false)
  })
})

describe('standInTitle and expiryShort', () => {
  it('name a row by its session branch, else its request key, else nothing', () => {
    expect(standInTitle('GH-4', { kind: 'session-pr', facts: ['shop', 'branch session/x'] })).toEqual({ title: 'session/x', keyTitle: false })
    expect(standInTitle('pack/core', { kind: 'session-branch', facts: [] })).toEqual({ title: 'pack/core', keyTitle: true })
    expect(standInTitle('GH-4', { kind: 'question', facts: [] })).toEqual({ title: 'GH-4', keyTitle: true })
    expect(standInTitle('—', { kind: 'question', facts: [] })).toBeNull()
    expect(standInTitle('pack/core', { kind: 'question' })).toBeNull()
  })
  it('shorten the expiry for the chip', () => {
    expect(['expires in 8 days', 'expires in 3 h', 'expires now'].map(expiryShort)).toEqual(['8 days', '3 h', 'now'])
  })
})

describe('expiryTag', () => {
  const NOW = Date.parse('2026-12-17T12:00:00Z')
  const at = (ms: number) => new Date(NOW + ms).toISOString()
  it('says when the wait expires, in red under 24 h', () => {
    expect(expiryTag(at(3 * 3_600_000), NOW)).toEqual({ text: 'expires in 3 h', soon: true })
    expect(expiryTag(at(25 * 60_000), NOW)).toEqual({ text: 'expires in 25 min', soon: true })
    expect(expiryTag(at(30 * 3_600_000), NOW)).toEqual({ text: 'expires in 30 h', soon: false })
    expect(expiryTag(at(8 * 86_400_000), NOW)).toEqual({ text: 'expires in 8 days', soon: false })
    expect(expiryTag(at(-1000), NOW)).toEqual({ text: 'expires now', soon: true })
  })
  it('is absent with no expiresAt', () => {
    for (const x of [null, undefined, '', 'soon']) expect(expiryTag(x, NOW)).toBeNull()
  })
})

describe('toEventRows', () => {
  it('names who acted: the factory, the owner or a person on a door, never an id; anything else has no actor', () => {
    expect(eventActor('service')).toBe('factory')
    expect(eventActor('owner:1@console')).toBe('owner · console')
    expect(eventActor('person:b3028737-6315-4206-8624-dd7f694d70b3@cli')).toBe('a person · cli')
    // A person with no door: shown as no actor, and the id never appears.
    expect(eventActor('person:662f7c3b-2235-4a4e-80a7-5bb1f4d5f440')).toBeNull()
    for (const x of ['owner:1@', 'robot:1@cli', '', null, 3]) expect(eventActor(x)).toBeNull()
  })

  it('puts the events the console knows in words, and shows any other by its name as sent', () => {
    const rows = toEventRows([
      { at: '2026-12-16T10:00:00.000Z', event: 'item.created', actor: 'person:b3028737-6315-4206-8624-dd7f694d70b3@cli' },
      { at: '2026-12-16T10:01:00.000Z', event: 'item.transition', actor: 'service', data: { from: 'created', to: 'triaged' } },
      { at: '2026-12-16T10:02:00.000Z', event: 'step.started', actor: 'service', data: { kind: 'build' } },
      { at: '2026-12-16T10:03:00.000Z', event: 'step.ended', actor: 'service', data: { kind: 'build', state: 'ok', wallMs: 1 } },
      { at: '2026-12-16T10:04:00.000Z', event: 'something.new', actor: 'owner:1@console' },
      { at: 'not a time', event: 'run.transition', data: { to: 'waiting' } },
      { event: null }, { at: '2026-12-16T10:05:00.000Z' },
    ])
    expect(rows).toEqual([
      { at: '2026-12-16T10:00:00.000Z', label: 'Request created', actor: 'a person · cli' },
      { at: '2026-12-16T10:01:00.000Z', label: 'Request: created → triaged', actor: 'factory' },
      { at: '2026-12-16T10:02:00.000Z', label: 'Build started', actor: 'factory' },
      { at: '2026-12-16T10:03:00.000Z', label: 'Build ended · ok', actor: 'factory' },
      { at: '2026-12-16T10:04:00.000Z', label: 'something.new', actor: 'owner · console' },
      { at: null, label: 'Run: waiting', actor: null },
    ])
  })

  it('reads the live events fixture without a narration line, and a missing log is no rows', () => {
    const rows = toEventRows(GH100.events)
    expect(rows.length).toBe(GH100.events!.filter(e => typeof e.event === 'string').length)
    expect(rows.every(r => r.label.length > 0)).toBe(true)
    expect(toEventRows(null)).toEqual([])
    expect(toEventRows(undefined)).toEqual([])
  })
})

/* ---------- B3: primary action, bulk run control and the deck ---------- */

describe('primaryAction (PRD §4.5)', () => {
  const lineOf = (row: unknown, item: Item | null = null) => ({ need: toNeed(row as NeedsYouRow), item })
  it.each([
    ['brief, acceptable', BARE_ROWS[0], 'accept'], ['brief the factory cannot accept', FULL_ROWS[0], null], ['question', FULL_ROWS[1], 'answer'],
    ['raised, no draft yet', FULL_ROWS[2], 'close'], ['blocked', FULL_ROWS[3], 'kill'], ['level-wait', FULL_ROWS[4], null],
    ['failed-triage', FULL_ROWS[5], 'retry'], ['session-pr', FULL_ROWS[6], 'open-pr'], ['session-review', FULL_ROWS[7], 'open-pr'],
    ['run-pr', RUN_PR_CONFLICT, 'open-pr'], ['failed-run', FAILED_RUN_NO_CHANGE, 'retry'], ['failed-run whose pull request merged', FAILED_RUN_PR_MERGED, 'cancel'], ['session-branch', SESSION_BRANCH, null],
  ])('%s', (_, row, want) => {
    expect(primaryAction(lineOf(row))).toBe(want)
  })
  it('a raised item with a drafted plan leads with Accept; an unknown kind has none', () => {
    expect(primaryAction(lineOf(FULL_ROWS[2]), true)).toBe('accept')
    expect(primaryAction({ need: { kind: 'new-kind', key: 'SHOP-1', text: 'x', cmd: 'factory status SHOP-1', sev: 'warn' }, item: null })).toBeNull()
  })
  it('a request with no row: Stop while its run is active, else nothing', () => {
    expect(primaryAction({ need: null, item: { ...SAMPLE.items[0], run: 'running' } })).toBe('kill')
    expect(primaryAction({ need: null, item: { ...SAMPLE.items[0], run: null } })).toBeNull()
  })
})

describe('bulkActions (PRD §4.2, AC 9)', () => {
  const ON = { decide: 'signed-in', decisions: 'on', expiresAt: '2026-12-17T20:00:00.000Z' } as const
  const as = (w: Record<string, unknown>) => toViewer(ON, { viewer: 'signed-in', whoami: { login: 'example-owner', level: 'ship', owner: true, canDecide: true, canAct: true, decisionDoors: ['console'], ...w } as never }, false)
  const OWNER = as({})
  const PROPOSE = as({ login: 'example-proposer', level: 'propose', owner: false, canDecide: false, canAct: false })
  const row = (r: unknown) => ({ need: toNeed(r as NeedsYouRow), item: null })
  const failedRun = row(FAILED_RUN_NO_CHANGE)
  const failedTriage = row(FULL_ROWS[5])
  const raised = row(FULL_ROWS[2])
  const blocked = row(FULL_ROWS[3])
  const levelWait = row(FULL_ROWS[4])
  const brief = row(BARE_ROWS[0])
  const running = { need: null, item: { ...SAMPLE.items[0], key: 'SHOP-70', run: 'running', state: 'running' } }

  it('offers Retry for failed rows, Close for raised ones, Stop for rows with a run', () => {
    expect(bulkActions([failedRun, failedTriage], OWNER).actions).toEqual(['retry'])
    expect(bulkActions([raised], OWNER).actions).toEqual(['close'])
    expect(bulkActions([blocked, levelWait, running], OWNER).actions).toEqual(['kill'])
  })
  it('never offers a decision, and a mixed selection gets one line saying why', () => {
    expect(bulkActions([brief], OWNER)).toEqual({ actions: [], why: expect.objectContaining({ text: expect.stringContaining('No one action fits') }) })
    const mixed = bulkActions([failedRun, blocked], OWNER)
    expect(mixed.actions).toEqual([])
    expect(mixed.why?.text).toMatch(/Retry is for failed rows, Close for agent-raised ones, Stop for rows with a run/)
  })
  it('is gated by why(), not by level: a Propose person is told so, a signed-out one to sign in', () => {
    expect(bulkActions([failedRun], PROPOSE)).toEqual({ actions: [], why: { text: 'Needs Build level' } })
    expect(bulkActions([failedRun], { kind: 'signed-out' }).why).toEqual({ text: 'Sign in to act', signIn: true })
    expect(bulkActions([failedRun], { kind: 'remote' }).why?.text).toBe('View only on the remote address')
  })
  it('a request with several rows takes what any of them takes', () => {
    const sessionPr = row({ ...FULL_ROWS[6], key: 'SHOP-8' })
    expect(bulkActions([failedRun, sessionPr], OWNER).actions).toEqual([])
    expect(bulkActions([[failedRun, sessionPr]], OWNER).actions).toEqual(['retry'])
  })
  it('takes 20 rows at most', () => {
    expect(BULK_CAP).toBe(20)
    expect(bulkActions(Array(20).fill(failedRun), OWNER).actions).toEqual(['retry'])
    expect(bulkActions(Array(21).fill(failedRun), OWNER)).toEqual({ actions: [], why: { text: 'Select 20 at most' } })
    expect(bulkActions([], OWNER)).toEqual({ actions: [], why: null })
  })
  it('says how it ended: "4 done, 1 refused", or "5 done"', () => {
    expect(bulkNote({ done: ['A-1', 'A-2', 'A-3', 'A-4'], refused: { 'A-5': 'no' }, unknown: {}, left: [] })).toBe('4 done, 1 refused')
    expect(bulkNote({ done: ['A-1'], refused: {}, unknown: { 'A-2': 'lost' }, left: ['A-3', 'A-4', 'A-5'] })).toBe('1 done, 1 unknown, 3 not sent')
    expect(bulkNote({ done: ['A-1', 'A-2', 'A-3', 'A-4', 'A-5'], refused: {}, unknown: {}, left: [] })).toBe('5 done')
  })
})

describe('selectable and deckEntries', () => {
  const needs = [toNeed(BARE_ROWS[0] as NeedsYouRow), toNeed(FAILED_RUN_NO_CHANGE as NeedsYouRow), toNeed(FULL_ROWS[3] as NeedsYouRow),
    toNeed(SESSION_BRANCH as NeedsYouRow), { kind: 'budget', key: '—', text: 'Budget: 80% of the daily runs used', cmd: 'factory status', sev: 'warn' } satisfies Need]
  const g = toInboxGroups({ items: [], needs, merged: null }, [HISTORY_ROWS.merged])
  it('a row with a request key in a live group can be selected; budget lines, keyless rows and Done rows cannot', () => {
    expect([...g.needs, ...g.failed, ...g.blocked].filter(selectable).map(l => l.key)).toEqual(['SHOP-26', 'SHOP-8', 'SHOP-40'])
    expect(g.done!.filter(selectable)).toEqual([])
  })
  it('the deck takes Needs you (no budget line) and Failed, never Blocked; a keyless row by its own identity', () => {
    const ids = deckEntries(g)
    expect(ids).toHaveLength(3)
    expect(ids).toContain('SHOP-26')
    expect(ids).toContain('SHOP-8')
    expect(ids).not.toContain('SHOP-40')
    expect(ids.find(i => i.startsWith('need '))).toContain('session-branch')
  })
  it('one entry per request, however many rows it has', () => {
    const two = toInboxGroups({ items: [], needs: [toNeed(FULL_ROWS[1] as NeedsYouRow), { ...toNeed(FULL_ROWS[1] as NeedsYouRow), cmd: 'factory answer SHOP-20 --other' }], merged: null }, null)
    expect(two.needs).toHaveLength(2)
    expect(deckEntries(two)).toEqual(['SHOP-20'])
  })
})
