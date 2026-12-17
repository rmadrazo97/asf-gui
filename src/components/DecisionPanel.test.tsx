// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import schemas from '../../docs/api/v1-schemas.json'
import type { ItemStatusResponse } from '../api.ts'
import { DecideContext, useDecideApi, type ConsoleSession, type DecideApi } from '../decide.ts'
import { GH101, GH98 } from '../fixtures.ts'
import { toItem, type ItemDetail } from '../live.ts'
import type { Fetch } from '../useItemDetail.ts'
import { ItemDetailPanel } from './ItemDetailPanel.tsx'

afterEach(() => { cleanup(); vi.useRealTimers() })
const NOW = Date.parse('2026-12-11T19:00:00Z')

/* ---------- a small JSON Schema check for the decision inputs in docs/api/v1-schemas.json ---------- */
interface Schema {
  type?: string; properties?: Record<string, Schema>; required?: string[]; additionalProperties?: boolean
  items?: Schema; minItems?: number; maxItems?: number; anyOf?: Schema[]; oneOf?: Schema[]
  minLength?: number; maxLength?: number; pattern?: string; minimum?: number; maximum?: number; exclusiveMinimum?: number
  const?: unknown; enum?: unknown[]
}
function valid(s: Schema, v: unknown): boolean {
  if (s.anyOf) return s.anyOf.some(x => valid(x, v))
  if (s.oneOf) return s.oneOf.filter(x => valid(x, v)).length === 1
  if (s.const !== undefined && v !== s.const) return false
  if (s.enum && !s.enum.includes(v)) return false
  switch (s.type) {
    case 'object': {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return false
      const o = v as Record<string, unknown>
      if (s.required?.some(k => !(k in o))) return false
      if (s.additionalProperties === false && Object.keys(o).some(k => !s.properties?.[k])) return false
      return Object.entries(o).every(([k, x]) => !s.properties?.[k] || valid(s.properties[k], x))
    }
    case 'array':
      return Array.isArray(v) && v.length >= (s.minItems ?? 0) && v.length <= (s.maxItems ?? Infinity) && v.every(x => !s.items || valid(s.items, x))
    case 'string':
      return typeof v === 'string' && v.length >= (s.minLength ?? 0) && v.length <= (s.maxLength ?? Infinity) && (!s.pattern || new RegExp(s.pattern).test(v))
    case 'integer':
      return typeof v === 'number' && Number.isInteger(v) && v >= (s.minimum ?? -Infinity) && v <= (s.maximum ?? Infinity) && (s.exclusiveMinimum === undefined || v > s.exclusiveMinimum)
    case 'boolean':
      return typeof v === 'boolean'
    default:
      return true
  }
}
const decisions = schemas.decisions as unknown as Record<string, { input: Schema }>

/* ---------- fixtures ---------- */
// GH-101 is triaged with a draft brief: waiting on accept, not started. Assumptions added in the schema's shape.
const DRAFT: ItemStatusResponse = { ...GH101, brief: { ...GH101.brief, assumptions: ['The rail keeps its order.'] } }
// GH-98's brief is accepted; its run is parked on two questions (QuestionViewSchema: n, text, recommended).
const PARKED: ItemStatusResponse = {
  ...GH98,
  run: { ...GH98.run, state: 'waiting', waitKind: 'answer', questions: [
    { n: 1, text: 'Which port should the console use?', recommended: "7461, the service's default" },
    { n: 2, text: 'Keep #overview as an alias?', recommended: 'Yes' },
  ] },
  item: { ...GH98.item, runState: 'waiting', waitKind: 'answer' },
}
// Planted values the browser never holds: none may appear in what it sends.
const PLANTED = [['read', 'key', 'planted'].join('-'), ['console', 'key', 'planted'].join('-'), ['github', 'token', 'planted'].join('-'), ['device', 'code', 'planted'].join('-')]

interface Sent { url: string; body: { action: string; input: Record<string, unknown>; seen: unknown } }
const panel = (data: ItemStatusResponse, onClose: () => void = () => {}, detail: ItemDetail = { state: 'ok', data }) => (
  <ItemDetailPanel item={toItem(data.item as Parameters<typeof toItem>[0], NOW)} detail={detail} explain={{ state: 'none' }} paused={false} now={NOW} onClose={onClose} />
)
function harness(data: ItemStatusResponse, answer: (s: Sent) => Response = () => new Response('{"key":"X","state":"queued"}', { status: 200 }), onReload: () => void = () => {}, onClose: () => void = () => {}) {
  const sent: Sent[] = []
  const raw: string[] = []
  const fetcher = async (url: string, init?: RequestInit) => {
    raw.push(String(init?.body ?? ''))
    const s = { url, body: JSON.parse(String(init?.body ?? '{}')) }
    sent.push(s)
    return answer(s)
  }
  const session: ConsoleSession = { decide: 'signed-in', expiresAt: '2026-12-11T23:00:00Z' }
  const api: DecideApi = { session, fetcher, load: () => {}, reload: async () => { onReload() } }
  const view = render(<DecideContext value={api}>{panel(data, onClose)}</DecideContext>)
  const rerender = (el: ReturnType<typeof panel>) => view.rerender(<DecideContext value={api}>{el}</DecideContext>)
  return { ...view, rerender, sent, raw }
}
const q = <T extends Element = HTMLElement>(c: HTMLElement, sel: string) => c.querySelector<T & HTMLElement>(sel)!
const type = (el: Element, value: string) => fireEvent.change(el, { target: { value } })
const click = async (el: Element) => { await act(async () => { fireEvent.click(el) }) }

/** Types both keys, an answer and a note on DRAFT. */
const fill = (c: HTMLElement) => {
  type(q(c, '[data-confirm="accept"]'), 'GH-101')
  type(q(c, '[data-confirm="adjust"]'), 'GH-101')
  type(q(c, '[data-adjust-answers] textarea'), 'My own answer')
  type(q(c, '[data-note]'), 'Split it in two.')
}
const drafts = (c: HTMLElement) => {
  expect(q<HTMLTextAreaElement>(c, '[data-adjust-answers] textarea').value).toBe('My own answer')
  expect(q<HTMLTextAreaElement>(c, '[data-note]').value).toBe('Split it in two.')
}
/** No confirmation is left: both key boxes are empty, their buttons off, and the cancel question closed. */
const unconfirmed = (c: HTMLElement) => {
  for (const id of ['accept', 'adjust']) {
    expect(q<HTMLInputElement>(c, `[data-confirm="${id}"]`).value).toBe('')
    expect(q<HTMLButtonElement>(c, `[data-send="${id}"]`).disabled).toBe(true)
  }
  expect(c.querySelector('[data-cancel-confirm]')).toBeNull()
}

describe('answer the questions', () => {
  it('one box per question, prefilled; one button sends all, unchanged as recommended and edited as text, in the schema shape', async () => {
    const { container, sent, raw } = harness(PARKED)
    const boxes = [...container.querySelectorAll<HTMLTextAreaElement>('[data-decide="answer"] textarea')]
    expect(boxes.map(b => b.value)).toEqual(["7461, the service's default", 'Yes'])
    expect(container.querySelectorAll('[data-send="answer"]')).toHaveLength(1)
    type(boxes[1], 'No, drop it')
    await click(q(container, '[data-send="answer"]'))
    // The questions' digest is Web Crypto: the answer goes out a moment after the click.
    await vi.waitFor(() => expect(container.querySelector('[data-done="answer"]')).toBeTruthy())
    expect(sent).toHaveLength(1)
    expect(sent[0].url).toBe('/_console/decide')
    const { action, input, seen } = sent[0].body
    expect(action).toBe('answer')
    expect(input).toEqual({ key: 'GH-98', answers: [{ n: 1, recommended: true }, { n: 2, text: 'No, drop it' }] })
    expect(valid(decisions['/v1/answer'].input, input)).toBe(true)
    // The plan, and the run and the questions as shown (server/decide.ts compares both).
    expect(seen).toEqual({ version: GH98.brief.version, sha256: GH98.brief.sha256, runId: GH98.run.id, questionsSha256: expect.stringMatching(/^[0-9a-f]{64}$/) })
    expect(q(container, '[data-done="answer"]').textContent).toContain('queued')
    for (const v of PLANTED) for (const b of raw) expect(b).not.toContain(v)
  })

  it('questions changed in the regular refresh: a notice, nothing sent until the person says they read them, the answer to the same question kept', async () => {
    const { container, rerender, sent } = harness(PARKED)
    const QS = PARKED.run?.questions ?? []
    const boxes = () => [...container.querySelectorAll<HTMLTextAreaElement>('[data-decide="answer"] textarea')]
    type(boxes()[0], '8080')
    // The same questions read again change nothing.
    rerender(panel({ ...PARKED, run: { ...PARKED.run!, questions: QS.map(x => ({ ...x })) } }))
    expect(container.querySelector('[data-plan-changed]')).toBeNull()
    const newer: ItemStatusResponse = { ...PARKED, run: { ...PARKED.run!, questions: [QS[0], { n: 2, text: 'Keep #home as an alias?', recommended: 'No' }] } }
    rerender(panel(newer))
    const notice = q(container, '[data-plan-changed]')
    expect(notice.getAttribute('data-plan-changed')).toBe('questions-refresh')
    expect(notice.textContent).toContain('This changed while you looked')
    expect(boxes().map(b => b.value)).toEqual(['8080', 'No'])
    expect(q<HTMLButtonElement>(container, '[data-send="answer"]').disabled).toBe(true)
    await click(q(container, '[data-send="answer"]'))
    expect(sent).toEqual([])
    await click(q(container, '[data-questions-read]'))
    expect(container.querySelector('[data-questions-read]')).toBeNull()
    await click(q(container, '[data-send="answer"]'))
    await vi.waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].body.input).toEqual({ key: 'GH-98', answers: [{ n: 1, text: '8080' }, { n: 2, recommended: true }] })
  })

  it('an empty or too long box shows an error next to it and sends nothing', async () => {
    const { container, sent } = harness(PARKED)
    const boxes = [...container.querySelectorAll<HTMLTextAreaElement>('[data-decide="answer"] textarea')]
    type(boxes[0], '  ')
    type(boxes[1], 'x'.repeat(1001))
    await click(q(container, '[data-send="answer"]'))
    expect(sent).toEqual([])
    expect(q(container, '[data-error="box-1"]').textContent).toBe('Write an answer.')
    expect(q(container, '[data-error="box-2"]').textContent).toContain('1001 of 1000')
    expect(boxes[1].value).toHaveLength(1001)
  })
})

describe('accept', () => {
  it('shows the full plan with intent, acceptance, questions and assumptions', () => {
    const { container } = harness(DRAFT)
    const plan = q(container, '[data-plan]')
    expect(q(plan, '[data-plan-title]').textContent).toBe(GH101.brief.title)
    expect(q(plan, '[data-plan-intent]').textContent).toBe(GH101.brief.intent)
    expect([...plan.querySelectorAll('[data-plan-acceptance] li')].map(l => l.textContent)).toEqual(GH101.brief.acceptance)
    expect(q(plan, '[data-plan-questions]').textContent).toContain('Should this wait until GH-92 is merged')
    expect(q(plan, '[data-plan-questions]').textContent).toContain('Wait for GH-92 to merge, then build on main')
    expect(q(plan, '[data-plan-assumptions]').textContent).toBe('The rail keeps its order.')
  })

  it('stays disabled until the typed text equals the key exactly, then sends key, confirmKey, version and sha256', async () => {
    const { container, sent } = harness(DRAFT)
    const button = q<HTMLButtonElement>(container, '[data-send="accept"]')
    const input = q(container, '[data-confirm="accept"]')
    for (const t of ['', 'gh-101', 'GH-10', 'GH-101 ', ' GH-101']) {
      type(input, t)
      expect(button.disabled).toBe(true)
    }
    type(input, 'GH-101')
    expect(button.disabled).toBe(false)
    await click(button)
    const { action, input: body, seen } = sent[0].body
    expect(action).toBe('accept')
    expect(body).toEqual({ key: 'GH-101', confirmKey: 'GH-101', version: GH101.brief.version, sha256: GH101.brief.sha256 })
    expect(valid(decisions['/v1/accept'].input, { ...body, userToken: 'u' })).toBe(true)
    expect(seen).toEqual({ version: GH101.brief.version, sha256: GH101.brief.sha256 })
  })

  it('stays disabled when the factory cannot accept the plan yet', () => {
    const { container } = harness({ ...DRAFT, brief: { ...DRAFT.brief, acceptable: false } })
    type(q(container, '[data-confirm="accept"]'), 'GH-101')
    expect(q<HTMLButtonElement>(container, '[data-send="accept"]').disabled).toBe(true)
    expect(q(container, '[data-not-acceptable]').textContent).toBe('The factory cannot accept this plan yet.')
  })

  it('plan changed: shows the new plan, says nothing was sent, clears the typed keys, keeps the note, and the next accept carries the new plan', async () => {
    const newer = { ...DRAFT.brief, version: 2, sha256: 'c'.repeat(64), intent: 'A narrower plan: only the Home view.', questions: ['Keep the old rail? [Yes]'] }
    let n = 0
    const { container, sent } = harness(DRAFT, () => (n++ === 0
      ? new Response(JSON.stringify({ error: 'plan changed', brief: newer }), { status: 409 })
      : new Response('{"key":"GH-101","state":"queued"}', { status: 200 })))
    type(q(container, '[data-confirm="accept"]'), 'GH-101')
    type(q(container, '[data-confirm="adjust"]'), 'GH-101')
    type(q(container, '[data-adjust-answers] textarea'), 'My own answer')
    type(q(container, '[data-note]'), 'Split it in two.')
    await click(q(container, '[data-cancel-open]'))
    await click(q(container, '[data-send="accept"]'))
    expect(q(container, '[data-plan-changed]').getAttribute('data-plan-changed')).toBe('refused')
    expect(q(container, '[data-plan-changed]').textContent).toContain('nothing was sent')
    expect(q(container, '[data-plan-intent]').textContent).toBe('A narrower plan: only the Home view.')
    expect(q(container, '[data-plan]').getAttribute('data-plan')).toBe('2')
    // Every confirmation is asked again; the answer to a question the new plan no longer asks goes.
    unconfirmed(container)
    expect(q<HTMLTextAreaElement>(container, '[data-adjust-answers] textarea').value).toBe('Yes')
    expect(q<HTMLTextAreaElement>(container, '[data-note]').value).toBe('Split it in two.')
    expect(q(container, '[data-error="accept"]').textContent).toBe('plan changed')
    expect(q(container, '[data-error="accept"]').closest('[data-decide]')?.getAttribute('data-decide')).toBe('accept')
    // Accepting now needs the key again and sends the new plan's version and sha256; the old notice goes once a decision is sent.
    type(q(container, '[data-confirm="accept"]'), 'GH-101')
    await click(q(container, '[data-send="accept"]'))
    expect(sent[1].body.seen).toEqual({ version: 2, sha256: 'c'.repeat(64) })
    expect(sent[1].body.input).toMatchObject({ version: 2, sha256: 'c'.repeat(64) })
    expect(container.querySelector('[data-plan-changed]')).toBeNull()
  })

  it('plan changed in the regular refresh: the new plan shows with a notice, the typed keys go, and the note and the answer to the same question stay', () => {
    const { container, rerender } = harness(DRAFT)
    fill(container)
    expect(container.querySelector('[data-plan-changed]')).toBeNull()
    const newer: ItemStatusResponse = { ...DRAFT, brief: { ...DRAFT.brief, version: 2, sha256: 'd'.repeat(64), intent: 'Refreshed plan.' } }
    rerender(panel(newer))
    expect(q(container, '[data-plan-intent]').textContent).toBe('Refreshed plan.')
    expect(q(container, '[data-plan-changed]').getAttribute('data-plan-changed')).toBe('refresh')
    unconfirmed(container)
    drafts(container)
  })

  it('answers follow their question by its text, not its number; other boxes get the new suggestions', () => {
    const withQuestions = (version: number, sha: string, questions: string[]): ItemStatusResponse =>
      ({ ...DRAFT, brief: { ...DRAFT.brief, version, sha256: sha.repeat(64), questions } })
    const { container, rerender } = harness(withQuestions(1, 'a', ['Which port? [5174]', 'Keep the rail? [Yes]', 'Which colour? [Blue]']))
    const boxes = () => [...container.querySelectorAll<HTMLTextAreaElement>('[data-adjust-answers] textarea')]
    type(boxes()[0], '8080')
    type(boxes()[1], 'No')
    rerender(panel(withQuestions(2, 'b', ['Keep the rail? [Maybe]', 'Which font? [Inter]', 'Which colour? [Green]'])))
    expect(boxes().map(b => b.value)).toEqual(['No', 'Inter', 'Green'])
  })

  it('an unchanged plan clears nothing: a plain refresh, a read without a plan, and a failed read kept out of date', () => {
    const { container, rerender } = harness(DRAFT)
    const kept = () => {
      expect(container.querySelector('[data-plan-changed]')).toBeNull()
      expect(q<HTMLInputElement>(container, '[data-confirm="accept"]').value).toBe('GH-101')
      expect(q<HTMLInputElement>(container, '[data-confirm="adjust"]').value).toBe('GH-101')
      drafts(container)
    }
    fill(container)
    rerender(panel({ ...DRAFT, brief: { ...DRAFT.brief } }))
    kept()
    rerender(panel(DRAFT, undefined, { state: 'ok', data: DRAFT, at: NOW - 40_000, stale: true }))
    expect(container.querySelector('[data-detail-stale]')).toBeTruthy()
    kept()
    rerender(panel({ ...DRAFT, brief: null } as unknown as ItemStatusResponse))
    rerender(panel(DRAFT))
    kept()
  })

  it('a failed read after a refusal keeps the new plan the refusal brought, and what was typed for it', async () => {
    const newer = { ...DRAFT.brief, version: 2, sha256: 'c'.repeat(64) }
    const { container, rerender } = harness(DRAFT, () => new Response(JSON.stringify({ error: 'plan changed', brief: newer }), { status: 409 }))
    type(q(container, '[data-confirm="accept"]'), 'GH-101')
    await click(q(container, '[data-send="accept"]'))
    type(q(container, '[data-confirm="accept"]'), 'GH-101')
    rerender(panel(DRAFT, undefined, { state: 'ok', data: DRAFT, at: NOW - 40_000, stale: true }))
    expect(q(container, '[data-plan]').getAttribute('data-plan')).toBe('2')
    expect(q<HTMLInputElement>(container, '[data-confirm="accept"]').value).toBe('GH-101')
    // The refresh that brings the same plan is not another change.
    rerender(panel({ ...DRAFT, brief: newer }))
    expect(q<HTMLInputElement>(container, '[data-confirm="accept"]').value).toBe('GH-101')
    expect(q(container, '[data-plan-changed]').getAttribute('data-plan-changed')).toBe('refused')
  })

  it('a plan change keeps typed answers to the run questions', async () => {
    const newer = { ...PARKED.brief, version: 9, sha256: 'e'.repeat(64) }
    const { container } = harness(PARKED, () => new Response(JSON.stringify({ error: 'plan changed', brief: newer }), { status: 409 }))
    type(container.querySelectorAll<HTMLTextAreaElement>('[data-decide="answer"] textarea')[0], '8080')
    await click(q(container, '[data-send="answer"]'))
    await vi.waitFor(() => expect(q(container, '[data-error="answer"]').textContent).toBe('plan changed'))
    expect(container.querySelectorAll<HTMLTextAreaElement>('[data-decide="answer"] textarea')[0].value).toBe('8080')
  })

  it('names the network sources the plan reads', () => {
    const sources = [{ url: 'https://github.com/example/lib/blob/0123456789abcdef0123456789abcdef01234567/src/x.ts', pin: '0123456789abcdef0123456789abcdef01234567' }]
    const { container } = harness({ ...DRAFT, brief: { ...DRAFT.brief, network: { sources } } })
    const items = [...container.querySelectorAll('[data-plan] [data-plan-network] li')]
    expect(items).toHaveLength(1)
    expect(items[0].textContent).toContain(sources[0].url)
    expect(items[0].textContent).toContain(sources[0].pin)
    cleanup()
    expect(harness(DRAFT).container.querySelector('[data-plan-network]')).toBeNull()
  })

  it('a 401 (the sign-in ended) shows the message and reads the session again', async () => {
    const reloads: number[] = []
    const { container } = harness(DRAFT, () => new Response('{"error":"sign in again"}', { status: 401 }), () => { reloads.push(1) })
    type(q(container, '[data-confirm="accept"]'), 'GH-101')
    await click(q(container, '[data-send="accept"]'))
    expect(q(container, '[data-error="accept"]').textContent).toBe('sign in again')
    expect(reloads).toHaveLength(1)
  })

  it("a refusal shows the factory's message unchanged next to the button and keeps the typed key", async () => {
    // The factory's refusal shape: {error: {code, message, rule}}.
    const refusal = { error: { code: 'refused', message: 'This GitHub account is not the owner of GH-101.', rule: 'owner-only' } }
    const { container } = harness(DRAFT, () => new Response(JSON.stringify(refusal), { status: 403 }))
    type(q(container, '[data-confirm="accept"]'), 'GH-101')
    await click(q(container, '[data-send="accept"]'))
    const err = q(container, '[data-error="accept"]')
    expect(err.textContent).toBe('This GitHub account is not the owner of GH-101.')
    expect(err.closest('[data-decide]')?.getAttribute('data-decide')).toBe('accept')
    expect(q<HTMLInputElement>(container, '[data-confirm="accept"]').value).toBe('GH-101')
  })

  it("a 502 shows the proxy's error text, with the command that does it in a terminal", async () => {
    const { container } = harness(DRAFT, () => new Response('{"error":"factory unreachable"}', { status: 502 }))
    type(q(container, '[data-confirm="accept"]'), 'GH-101')
    await click(q(container, '[data-send="accept"]'))
    expect(q(container, '[data-error="accept"] [data-error-text]').textContent).toBe('factory unreachable')
    expect(q(container, '[data-error="accept"] [data-error-command] code').textContent).toBe('factory accept GH-101')
  })

  it("the factory's unavailable (503) shows its message unchanged and the command; a refusal shows no command", async () => {
    const { container } = harness(DRAFT, () => new Response(JSON.stringify({ error: { code: 'unavailable', message: 'GitHub could not be reached' } }), { status: 503 }))
    type(q(container, '[data-confirm="accept"]'), 'GH-101')
    await click(q(container, '[data-send="accept"]'))
    expect(q(container, '[data-error="accept"] [data-error-text]').textContent).toBe('GitHub could not be reached')
    expect(q(container, '[data-error="accept"] [data-error-command] code').textContent).toBe('factory accept GH-101')
    const refused = harness(DRAFT, () => new Response(JSON.stringify({ error: { code: 'refused', message: 'Only the owner may accept GH-101.', rule: 'owner-only' } }), { status: 422 }))
    type(q(refused.container, '[data-confirm="accept"]'), 'GH-101')
    await click(q(refused.container, '[data-send="accept"]'))
    expect(q(refused.container, '[data-error="accept"]').textContent).toBe('Only the owner may accept GH-101.')
    expect(refused.container.querySelector('[data-error-command]')).toBeNull()
  })
})

describe('adjust', () => {
  it('changed answers are sent as adjust mode accept, in the schema branch for it', async () => {
    const { container, sent } = harness(DRAFT)
    const boxes = [...container.querySelectorAll<HTMLTextAreaElement>('[data-adjust-answers] textarea')]
    expect(boxes.map(b => b.value)).toEqual(['Wait for GH-92 to merge, then build on main'])
    type(boxes[0], "Build on GH-92's branch")
    type(q(container, '[data-confirm="adjust"]'), 'GH-101')
    await click(q(container, '[data-send="adjust"]'))
    const { action, input } = sent[0].body
    expect(action).toBe('adjust')
    expect(input).toEqual({
      key: 'GH-101', mode: 'accept', confirmKey: 'GH-101', version: GH101.brief.version, sha256: GH101.brief.sha256,
      answers: [{ n: 1, text: "Build on GH-92's branch" }],
    })
    const [acceptBranch] = (decisions['/v1/adjust'].input.oneOf ?? [])
    expect(valid(acceptBranch, { ...input, userToken: 'u' })).toBe(true)
    expect(valid(decisions['/v1/adjust'].input, { ...input, userToken: 'u' })).toBe(true)
  })

  it('send back with a note is offered for triaged + draft, sent as mode triage, and absent otherwise', async () => {
    const { container, sent } = harness(DRAFT)
    expect(q(container, '[data-send-back]')).toBeTruthy()
    type(q(container, '[data-note]'), 'Split it in two.')
    await click(q(container, '[data-send="note"]'))
    expect(sent[0].body.input).toEqual({ key: 'GH-101', mode: 'triage', version: GH101.brief.version, note: 'Split it in two.' })
    expect(valid(decisions['/v1/adjust'].input, sent[0].body.input)).toBe(true)
    cleanup()

    // An accepted brief (the plan has started) and a triaged item whose brief is no longer a draft: no note form.
    for (const data of [PARKED, { ...DRAFT, brief: { ...DRAFT.brief, status: 'accepted' } }, { ...DRAFT, item: { ...DRAFT.item, state: 'building' } }] as ItemStatusResponse[]) {
      const h = harness(data)
      expect(h.container.querySelector('[data-send-back]')).toBeNull()
      cleanup()
    }
  })
})

describe('cancel', () => {
  it('asks for confirmation naming the key and title, then sends the optional reason', async () => {
    const { container, sent } = harness(DRAFT)
    await click(q(container, '[data-cancel-open]'))
    expect(q(container, '[data-cancel-open]')).toBeNull()
    const confirm = q(container, '[data-cancel-confirm]')
    expect(confirm.textContent).toContain('GH-101')
    expect(confirm.textContent).toContain(GH101.brief.title)
    expect(q(container, '[data-send="cancel"]').textContent).toBe('Yes, cancel GH-101')
    expect(sent).toEqual([])
    fireEvent.change(q(container, '[data-cancel-reason]'), { target: { value: 'duplicate' } })
    await click(q(container, '[data-send="cancel"]'))
    expect(sent[0].body.input).toEqual({ key: 'GH-101', reason: 'duplicate' })
    expect(valid(decisions['/v1/cancel'].input, sent[0].body.input)).toBe(true)
  })

  it('moves focus into the question and back to the button; Escape closes only the question', async () => {
    const closes: number[] = []
    const { container } = harness(DRAFT, undefined, undefined, () => { closes.push(1) })
    const open = q<HTMLButtonElement>(container, '[data-cancel-open]')
    open.focus()
    await click(open)
    expect(container.querySelector('[data-cancel-confirm]')!.contains(document.activeElement)).toBe(true)
    // "Keep it" closes the question and gives focus back to the button that opened it.
    await click(q(container, '[data-cancel-keep]'))
    expect(container.querySelector('[data-cancel-confirm]')).toBeNull()
    expect(document.activeElement).toBe(q(container, '[data-cancel-open]'))
    // Escape inside the question closes it, not the item.
    await click(q(container, '[data-cancel-open]'))
    await act(async () => { fireEvent.keyDown(document.activeElement!, { key: 'Escape' }) })
    expect(container.querySelector('[data-cancel-confirm]')).toBeNull()
    expect(document.activeElement).toBe(q(container, '[data-cancel-open]'))
    expect(closes).toEqual([])
    // With the question closed, Escape closes the item as before.
    await act(async () => { fireEvent.keyDown(document.activeElement!, { key: 'Escape' }) })
    expect(closes).toEqual([1])
  })
})

describe('the sign-in ends with an item open', () => {
  const START = Date.parse('2026-12-14T09:00:00Z')
  const HOURS_8 = 8 * 3_600_000
  /** The console's own session handling, over a console server whose sign-in `srv` holds. */
  const signedInConsole = async () => {
    vi.useFakeTimers()
    vi.setSystemTime(START)
    const srv = { until: START + HOURS_8, off: false }
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
    const fetcher: Fetch = async url => {
      const live = Date.now() < srv.until
      if (url === '/_console/session') {
        if (srv.off) return json({ decide: 'off', code: 'unavailable', reason: 'the factory config could not be read' })
        return json(live ? { decide: 'signed-in', expiresAt: new Date(srv.until).toISOString() } : { decide: 'signed-out' })
      }
      if (url === '/_console/signin/start') return json({ userCode: 'WDJB-MJHT', verificationUri: 'https://github.com/login/device', expiresAt: new Date(Date.now() + 900_000).toISOString(), interval: 5 })
      if (url === '/_console/signin/poll') { srv.until = Date.now() + HOURS_8; return json({ state: 'signed-in' }) }
      if (url === '/_console/signout') { srv.until = 0; return json({}) }
      return live ? json({ key: 'GH-101', state: 'queued' }) : json({ error: 'sign in again' }, 401)
    }
    function Page() { return <DecideContext value={useDecideApi(fetcher)}>{panel(DRAFT)}</DecideContext> }
    const { container } = render(<Page />)
    await act(async () => {})
    fill(container)
    await click(q(container, '[data-cancel-open]'))
    return { container, srv }
  }
  const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  const endedThenBack = async (c: HTMLElement) => {
    expect(q(c, '[data-sign-in-ended]').textContent).toContain('Your sign-in ended. Sign in again to decide.')
    expect(q<HTMLFieldSetElement>(c, '[data-decision-panel]').disabled).toBe(true)
    unconfirmed(c)
    drafts(c)
    await click(q(c, '[data-sign-in-button]'))
    await pass(5_000)
    expect(c.querySelector('[data-sign-in-ended]')).toBeNull()
    expect(c.querySelector('[data-error="accept"]')).toBeNull()
    expect(q<HTMLFieldSetElement>(c, '[data-decision-panel]').disabled).toBe(false)
    unconfirmed(c)
    drafts(c)
  }

  it('after 8 hours: says so, offers sign-in, and keeps the answers and note but not the keys', async () => {
    const { container } = await signedInConsole()
    await pass(HOURS_8 + 1_000)
    await endedThenBack(container)
  })

  it('by a 401 on a decision: the same, with the message next to the button until the next sign-in', async () => {
    const { container, srv } = await signedInConsole()
    srv.until = 0
    await click(q(container, '[data-send="accept"]'))
    expect(q(container, '[data-error="accept"]').textContent).toBe('sign in again')
    await endedThenBack(container)
  })

  it('by Sign out: the same', async () => {
    const { container } = await signedInConsole()
    await click(q(container, '[data-sign-out]'))
    await endedThenBack(container)
  })

  it('while the factory config cannot be read: says why, and offers sign-in once it can', async () => {
    const { container, srv } = await signedInConsole()
    srv.off = true
    await pass(HOURS_8 + 1_000)
    expect(q(container, '[data-sign-in-ended]').textContent).toContain('Deciding here is off for now: the factory config could not be read.')
    expect(container.querySelector('[data-sign-in-button]')).toBeNull()
    drafts(container)
    srv.off = false
    await pass(15_000)
    await endedThenBack(container)
  })
})
