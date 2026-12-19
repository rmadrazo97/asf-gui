// The run-detail page's mapping, from fabricated `status {key}` answers (src/fixtures/run-detail.ts).
import { describe, expect, it } from 'vitest'
import type { ItemEvent, ItemStatusResponse } from './api.ts'
import { ev, SHOP40, SHOP40_SEAT } from './fixtures/run-detail.ts'
import { fetchItemPaged, ITEM_EVENTS_CAP, ITEM_EVENTS_PAGE } from './live.ts'
import { detailState, footerFor, stepText, toDetailTimeline, toRunDetail } from './runDetail.ts'

const with_ = (over: { item?: object; run?: object | null; brief?: object | null; step?: object | null; events?: ItemEvent[] }): ItemStatusResponse => ({
  ...SHOP40,
  item: { ...SHOP40.item, ...over.item },
  run: over.run === null ? null : { ...SHOP40.run, ...over.run },
  brief: over.brief === null ? null : { ...SHOP40.brief, ...over.brief },
  step: over.step === undefined ? SHOP40.step : over.step === null ? null : { ...SHOP40.step, ...over.step },
  events: over.events ?? SHOP40.events,
})

describe('toRunDetail: every mock field maps to a served field', () => {
  const v = toRunDetail('SHOP-40', SHOP40)

  it('reads the breadcrumb, the request bubble and Done when from item and brief', () => {
    expect(v.title).toBe('Make the cart total round half up')
    expect(v.app).toBe('shop')
    expect(v.state).toEqual({ status: 'waiting', wait: 'review' })
    expect(v.intent).toBe('The cart total rounds down; round half up instead.')
    expect(v.route).toBe('direct')
    expect(v.createdAt).toBe('2026-12-18T10:01:00.000Z')
    // The door is the `@door` of item.created's actor; the person's id never shows.
    expect(v.door).toBe('cli')
    expect(v.acceptance).toEqual(['A total of 10.005 shows 10.01', 'No other screen changes'])
  })

  it('reads the Artifacts tab from run, falling back to item', () => {
    expect(v.pr).toEqual({ number: 12, href: 'https://github.com/example-org/shop/pull/12' })
    expect(v.tier).toBe('approve-merge')
    expect(v.wouldAutoMerge).toBe(false)
    expect(v.blockers).toEqual(['not-approve-merge', 'coverage-unknown'])
    expect(v.takenBackBy).toBeNull()
    expect(v.questions).toBeNull()
    expect(v.stop).toBeNull()
    const itemOnly = toRunDetail('SHOP-40', with_({ run: null }))
    expect(itemOnly.pr).toEqual({ number: 12, href: 'https://github.com/example-org/shop/pull/12' })
    expect(itemOnly.tier).toBe('approve-merge')
  })

  it('reads the Metadata tab', () => {
    expect(v.runId).toBe('00000000-0000-4000-8000-000000000001')
    expect(v.origin).toBe('person')
    expect(v.modelRoute).toBe('anthropic-api')
    expect(v.modelId).toBe('example-model-1')
    expect([v.isolation, v.egress, v.containment, v.deniedEgress]).toEqual(['poc-vm', 'allowlist', 'in-sandbox', 0])
    expect(v.elapsedMs).toBe(1_860_000)
    expect(v.updatedAt).toBe('2026-12-18T10:40:00.000Z')
    expect(v.spend).toEqual({ usd: 1.5, listPrice: false, budgetUsd: 15 })
    expect([v.calls, v.callCap]).toEqual([41, 400])
  })

  it('spend: spendUsd first (a key route), else reportedCostUsd marked list price (seat), else nothing', () => {
    const seat = (item: object) => toRunDetail('SHOP-40', { ...SHOP40_SEAT, item: { ...SHOP40_SEAT.item, ...item } })
    expect(seat({ reportedCostUsd: 0.42 }).spend).toEqual({ usd: 0.42, listPrice: true, budgetUsd: null })
    expect(seat({}).spend).toBeNull()
    expect([seat({}).calls, seat({}).callCap, seat({}).modelRoute]).toEqual([null, null, 'seat'])
    // reportedUsd (count mode's harness figure) is not the page's spend.
    expect(seat({ reportedUsd: 0.9 }).spend).toBeNull()
  })

  it('a field the answer lacks is null or empty, never a guess', () => {
    const bare = toRunDetail('SHOP-41', { kind: 'item', item: { key: 'SHOP-41' } })
    expect(bare).toMatchObject({
      title: null, app: null, state: null, intent: null, route: null, createdAt: null, updatedAt: null, door: null,
      acceptance: [], timeline: [], pr: null, tier: null, wouldAutoMerge: null, blockers: [], takenBackBy: null, questions: null,
      stop: null, runId: null, origin: null, modelRoute: null, modelId: null, isolation: null, egress: null, containment: null,
      deniedEgress: null, elapsedMs: null, spend: null, calls: null, callCap: null,
    })
    // An actor the console cannot read gives no door.
    const odd = with_({ events: [ev(1, 'item.created', { actor: 'service' })] })
    expect(toRunDetail('SHOP-40', odd).door).toBeNull()
  })

  it('the title falls back to the brief, and the stop reason gathers reason, blocker and step error', () => {
    expect(toRunDetail('SHOP-40', with_({ item: { title: null } })).title).toBe('Make the cart total round half up')
    const failed = toRunDetail('SHOP-40', with_({
      item: { state: 'failed', reason: 'harness' }, run: { state: 'failed', reason: 'harness', blocker: { kind: 'missing-access', reason: 'no token' } },
      step: { state: 'failed', errorCode: 'max-turns' },
    }))
    expect(failed.stop).toEqual({ reason: 'harness', blocker: 'missing-access: no token', stepError: 'max-turns' })
  })

  it('counts open questions only while the run waits on answers', () => {
    const asking = with_({ item: { waitKind: 'answer' }, run: { waitKind: 'answer', questions: [{ n: 1, text: 'Which?', recommended: 'A' }, { n: 2, text: 'Where?', recommended: 'B' }] } })
    expect(toRunDetail('SHOP-40', asking).questions).toBe(2)
  })

  it('taken back: the request that took it back', () => {
    const v2 = toRunDetail('SHOP-40', with_({ item: { state: 'merged', takenBackBy: 'SHOP-44' }, run: { state: 'done', waitKind: null } }))
    expect(v2.state).toEqual({ status: 'taken-back', wait: null })
    expect(v2.takenBackBy).toBe('SHOP-44')
  })
})

describe('detailState', () => {
  const s = (item: object, run: object | null = {}, brief: object | null = {}) => detailState(with_({ item, run, brief }))
  it('names the state as the Runs table does', () => {
    expect(s({}, {})).toEqual({ status: 'waiting', wait: 'review' })
    expect(s({ state: 'running' }, { state: 'running', waitKind: null })).toEqual({ status: 'running', wait: null })
    expect(s({ state: 'queued' }, { state: 'queued', waitKind: null })).toEqual({ status: 'queued', wait: null })
    expect(s({}, { state: 'waiting', waitKind: 'blocked' })).toEqual({ status: 'blocked', wait: null })
    expect(s({ state: 'failed' }, { state: 'failed' })).toEqual({ status: 'failed', wait: null })
    expect(s({ state: 'merged' }, { state: 'done' })).toEqual({ status: 'merged', wait: null })
    expect(s({ state: 'cancelled' }, null)).toEqual({ status: 'cancelled', wait: null })
    expect(s({ state: 'cancelled', reason: 'expired', runState: null, waitKind: null }, null, { status: 'draft' })).toEqual({ status: 'expired', wait: null })
    // No run yet: a draft brief waits on the owner's accept.
    expect(s({ state: 'triaged', runState: null, waitKind: null }, null, { status: 'draft' })).toEqual({ status: 'waiting', wait: 'accept' })
    expect(detailState({ kind: 'item' })).toBeNull()
    // A request still `created`: running while its (triage) step runs, else queued.
    const created = (step: object | null) => detailState({ kind: 'item', item: { key: 'SHOP-42', state: 'created', runState: null, waitKind: null }, run: null, brief: null, step: step as never })
    expect(created({ kind: 'triage', seq: 1, state: 'running', startedAt: '2026-12-18T10:00:00.000Z' })).toEqual({ status: 'running', wait: null })
    expect(created(null)).toEqual({ status: 'queued', wait: null })
    expect(created({ kind: 'triage', seq: 1, state: 'failed', startedAt: '2026-12-18T10:00:00.000Z' })).toEqual({ status: 'queued', wait: null })
  })
})

describe('the CLI footer: the command per state', () => {
  const f = (d: ItemStatusResponse) => footerFor('SHOP-40', d, detailState(d))
  it('running or waiting on review: status, and Open in Inbox only while it needs you', () => {
    expect(f(with_({ item: { state: 'running' }, run: { state: 'running', waitKind: null } }))).toEqual({ lead: 'Follow it from the CLI:', command: 'factory status SHOP-40', inbox: false })
    expect(f(SHOP40)).toEqual({ lead: 'Follow it from the CLI:', command: 'factory status SHOP-40', inbox: true })
  })
  it('waiting on answers: every listed question with its recommended answer', () => {
    const d = with_({ item: { waitKind: 'answer' }, run: { waitKind: 'answer', questions: [{ n: 1, text: 'Q', recommended: 'A' }, { n: 2, text: 'Q', recommended: 'B' }] } })
    expect(f(d)).toEqual({ lead: 'Answer in the Inbox, or:', command: 'factory answer SHOP-40 1 --recommended 2 --recommended', inbox: true })
    // Waiting on answers it does not list: status, never a made-up question number.
    expect(f(with_({ item: { waitKind: 'answer' }, run: { waitKind: 'answer', questions: [] } })).command).toBe('factory status SHOP-40')
  })
  it('failed: retry; blocked: status (the console offers no kill here); finished: status', () => {
    expect(f(with_({ item: { state: 'failed' }, run: { state: 'failed' } }))).toEqual({ lead: 'Retry from the Inbox, or:', command: 'factory retry SHOP-40', inbox: true })
    expect(f(with_({ run: { state: 'waiting', waitKind: 'blocked' } }))).toEqual({ lead: 'Follow it from the CLI:', command: 'factory status SHOP-40', inbox: true })
    expect(f(with_({ item: { state: 'merged' }, run: { state: 'done' } }))).toEqual({ lead: 'This run has finished.', command: 'factory status SHOP-40', inbox: false })
  })
  it('never builds a command from a key that does not match', () => {
    expect(footerFor('bad key; rm', with_({ item: { state: 'failed' } }), { status: 'failed', wait: null }).command).toBe('factory status')
  })
})

describe('toDetailTimeline', () => {
  it('folds each step into one row by stepId, and keeps the mock\'s events in order', () => {
    const rows = toDetailTimeline(SHOP40.events, false)
    expect(rows.map(r => (r.type === 'step' ? `${r.kind}:${r.state}` : r.type))).toEqual([
      'request', 'triage:ok', 'accepted', 'build:ok', 'pr', 'verify:ok', 'handover',
    ])
    expect(rows[0]).toMatchObject({ type: 'request', by: 'a person · cli' })
    // A rule accepted: never "by owner".
    expect(rows[2]).toMatchObject({ type: 'accepted', by: 'a rule' })
    expect(rows[4]).toMatchObject({ type: 'pr', value: 12 })
    expect(rows[6]).toMatchObject({ type: 'handover', value: 'approve-merge' })
  })

  it('a repeated kind (a fix after a build) stays two rows; a step with no end runs, or stopped once the run is over', () => {
    const events = [
      ev(1, 'step.started', { stepId: 'a', data: { kind: 'build' } }), ev(2, 'step.ended', { stepId: 'a', data: { kind: 'build', state: 'failed', wallMs: 40_000 } }),
      ev(3, 'step.started', { stepId: 'b', data: { kind: 'build' } }),
    ]
    expect(toDetailTimeline(events, false).map(r => r.type === 'step' && r.state)).toEqual(['failed', 'running'])
    expect(toDetailTimeline(events, true).map(r => r.type === 'step' && r.state)).toEqual(['failed', 'stopped'])
  })

  it('shows the end of a request: merged, failed with its reason, cancelled, expired, blocked, parked questions', () => {
    const rows = toDetailTimeline([
      ev(1, 'run.parked', { data: { count: 2 } }),
      ev(2, 'run.blocked', { data: { step: 'build', kind: 'rule-conflict' } }),
      ev(3, 'item.transition', { reason: 'harness', data: { from: 'running', to: 'failed' } }),
      ev(4, 'item.transition', { data: { from: 'in_review', to: 'merged' } }),
      ev(5, 'item.cancelled', { actor: 'owner:o-1@console', data: { via: 'close', reason: 'duplicate' } }),
      ev(6, 'brief.expired', { data: { briefId: 'b' } }),
      ev(7, 'item.transition', { data: { from: 'created', to: 'triaged' } }),
    ], true)
    expect(rows).toEqual([
      { type: 'asked', at: expect.any(String), by: null, value: 2 },
      { type: 'blocked', at: expect.any(String), by: null, value: 'rule-conflict' },
      { type: 'failed', at: expect.any(String), by: null, value: 'harness' },
      { type: 'merged', at: expect.any(String), by: null, value: null },
      { type: 'cancelled', at: expect.any(String), by: 'owner · console', value: 'duplicate' },
      { type: 'expired', at: expect.any(String), by: null, value: null },
    ])
  })

  it('a move to cancelled with no item.cancelled or brief.expired row shows Cancelled with its reason; otherwise those rows speak', () => {
    const moved = ev(2, 'item.transition', { reason: 'killed', data: { from: 'running', to: 'cancelled' } })
    expect(toDetailTimeline([moved], true)).toEqual([{ type: 'cancelled', at: expect.any(String), by: null, value: 'killed' }])
    const closed = toDetailTimeline([ev(1, 'item.cancelled', { actor: 'owner:o-1@cli', data: { via: 'close', reason: 'later' } }), moved], true)
    expect(closed).toEqual([{ type: 'cancelled', at: expect.any(String), by: 'owner · cli', value: 'later' }])
    const expired = toDetailTimeline([ev(1, 'brief.expired', { data: { briefId: 'b' } }), { ...moved, reason: 'expired' }], true)
    expect(expired.map(r => r.type)).toEqual(['expired'])
  })

  it('no events: an empty timeline', () => {
    expect(toDetailTimeline(null, false)).toEqual([])
    expect(toDetailTimeline(undefined, false)).toEqual([])
  })

  it('says how a step went', () => {
    const s = (state: string, wallMs: number | null) => stepText({ type: 'step', at: null, kind: 'build', state, wallMs, stepId: null })
    expect(s('running', null)).toBe('Running…')
    expect(s('ok', 180_000)).toBe('Completed in 3 min')
    expect(s('failed', 40_000)).toBe('Failed after 40 s')
    expect(s('stopped', null)).toBe('Stopped')
  })
})

describe('fetchItemPaged: the whole event log, page by page', () => {
  /** A factory whose log for SHOP-40 holds `total` events, answering 200 at a time after `sinceLogId`. */
  const factory = (total: number, failAfter: number | null = null) => {
    const bodies: string[] = []
    const f = async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { key: string; sinceLogId?: number }
      bodies.push(String(init?.body))
      const after = body.sinceLogId ?? 0
      if (failAfter !== null && after >= failAfter) return new Response('{}', { status: 500 })
      const ids = Array.from({ length: Math.max(0, Math.min(ITEM_EVENTS_PAGE, total - after)) }, (_, i) => after + i + 1)
      return new Response(JSON.stringify({ ...SHOP40, events: ids.map(id => ev(id % 60, 'checks.finished', { id })), lastLogId: ids.at(-1) ?? after }), { status: 200 })
    }
    return { f, bodies }
  }

  it('one short page: one read, nothing more', async () => {
    const { f, bodies } = factory(12)
    const got = await fetchItemPaged('SHOP-40', f)
    expect(got?.data.events).toHaveLength(12)
    expect(got?.more).toBe(false)
    expect(bodies).toEqual(['{"key":"SHOP-40"}'])
  })

  it('pages with sinceLogId until a page is short', async () => {
    const { f, bodies } = factory(450)
    const got = await fetchItemPaged('SHOP-40', f)
    expect(got?.data.events?.map(e => e.id)).toEqual(Array.from({ length: 450 }, (_, i) => i + 1))
    expect(got?.data.lastLogId).toBe(450)
    expect(got?.more).toBe(false)
    expect(bodies).toEqual(['{"key":"SHOP-40"}', '{"key":"SHOP-40","sinceLogId":200}', '{"key":"SHOP-40","sinceLogId":400}'])
  })

  it('stops at the cap and says there is more', async () => {
    const { f, bodies } = factory(5000)
    const got = await fetchItemPaged('SHOP-40', f)
    expect(got?.data.events).toHaveLength(ITEM_EVENTS_CAP)
    expect(got?.more).toBe(true)
    expect(bodies).toHaveLength(ITEM_EVENTS_CAP / ITEM_EVENTS_PAGE)
  })

  it('a later page that fails keeps what came in and says there is more; a failed first read is null', async () => {
    const got = await fetchItemPaged('SHOP-40', factory(900, 200).f)
    expect(got?.data.events).toHaveLength(200)
    expect(got?.more).toBe(true)
    expect(await fetchItemPaged('SHOP-40', factory(900, 0).f)).toBeNull()
  })
})
