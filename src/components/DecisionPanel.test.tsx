// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import schemas from '../../docs/api/v1-schemas.json'
import type { ItemStatusResponse } from '../api.ts'
import { DecideContext, type ConsoleSession, type DecideApi } from '../decide.ts'
import { GH101, GH98 } from '../fixtures.ts'
import { toItem } from '../live.ts'
import { ItemDetailPanel } from './ItemDetailPanel.tsx'

afterEach(cleanup)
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
const panel = (data: ItemStatusResponse, onClose: () => void = () => {}) => (
  <ItemDetailPanel item={toItem(data.item as Parameters<typeof toItem>[0], NOW)} detail={{ state: 'ok', data }} explain={{ state: 'none' }} paused={false} now={NOW} onClose={onClose} />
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

describe('answer the questions', () => {
  it('one box per question, prefilled; one button sends all, unchanged as recommended and edited as text, in the schema shape', async () => {
    const { container, sent, raw } = harness(PARKED)
    const boxes = [...container.querySelectorAll<HTMLTextAreaElement>('[data-decide="answer"] textarea')]
    expect(boxes.map(b => b.value)).toEqual(["7461, the service's default", 'Yes'])
    expect(container.querySelectorAll('[data-send="answer"]')).toHaveLength(1)
    type(boxes[1], 'No, drop it')
    await click(q(container, '[data-send="answer"]'))
    expect(sent).toHaveLength(1)
    expect(sent[0].url).toBe('/_console/decide')
    const { action, input, seen } = sent[0].body
    expect(action).toBe('answer')
    expect(input).toEqual({ key: 'GH-98', answers: [{ n: 1, recommended: true }, { n: 2, text: 'No, drop it' }] })
    expect(valid(decisions['/v1/answer'].input, input)).toBe(true)
    expect(seen).toEqual({ version: GH98.brief.version, sha256: GH98.brief.sha256 })
    expect(q(container, '[data-done="answer"]').textContent).toContain('queued')
    for (const v of PLANTED) for (const b of raw) expect(b).not.toContain(v)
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

  it('plan changed: shows the new plan, says nothing was sent, keeps the typed key, answers and note, and the next accept carries the new plan', async () => {
    const newer = { ...DRAFT.brief, version: 2, sha256: 'c'.repeat(64), intent: 'A narrower plan: only the Home view.', questions: ['Keep the old rail? [Yes]'] }
    let n = 0
    const { container, sent } = harness(DRAFT, () => (n++ === 0
      ? new Response(JSON.stringify({ error: 'plan changed', brief: newer }), { status: 409 })
      : new Response('{"key":"GH-101","state":"queued"}', { status: 200 })))
    type(q(container, '[data-confirm="accept"]'), 'GH-101')
    type(q(container, '[data-confirm="adjust"]'), 'GH-101')
    type(q(container, '[data-adjust-answers] textarea'), 'My own answer')
    type(q(container, '[data-note]'), 'Split it in two.')
    await click(q(container, '[data-send="accept"]'))
    expect(q(container, '[data-plan-changed]').getAttribute('data-plan-changed')).toBe('refused')
    expect(q(container, '[data-plan-changed]').textContent).toContain('nothing was sent')
    expect(q(container, '[data-plan-intent]').textContent).toBe('A narrower plan: only the Home view.')
    expect(q(container, '[data-plan]').getAttribute('data-plan')).toBe('2')
    // What was typed is kept (spec: a 409 keeps the typed text).
    expect(q<HTMLInputElement>(container, '[data-confirm="accept"]').value).toBe('GH-101')
    expect(q<HTMLInputElement>(container, '[data-confirm="adjust"]').value).toBe('GH-101')
    expect(q<HTMLTextAreaElement>(container, '[data-adjust-answers] textarea').value).toBe('My own answer')
    expect(q<HTMLTextAreaElement>(container, '[data-note]').value).toBe('Split it in two.')
    expect(q(container, '[data-error="accept"]').textContent).toBe('plan changed')
    expect(q(container, '[data-error="accept"]').closest('[data-decide]')?.getAttribute('data-decide')).toBe('accept')
    // Accepting now sends the new plan's version and sha256; the old notice goes once a decision is sent.
    await click(q(container, '[data-send="accept"]'))
    expect(sent[1].body.seen).toEqual({ version: 2, sha256: 'c'.repeat(64) })
    expect(sent[1].body.input).toMatchObject({ version: 2, sha256: 'c'.repeat(64) })
    expect(container.querySelector('[data-plan-changed]')).toBeNull()
  })

  it('plan changed in the regular refresh: the new plan shows with a notice and the typed key, answers and note are kept', () => {
    const { container, rerender } = harness(DRAFT)
    type(q(container, '[data-confirm="accept"]'), 'GH-101')
    type(q(container, '[data-adjust-answers] textarea'), 'My own answer')
    type(q(container, '[data-note]'), 'Split it in two.')
    expect(container.querySelector('[data-plan-changed]')).toBeNull()
    const newer: ItemStatusResponse = { ...DRAFT, brief: { ...DRAFT.brief, version: 2, sha256: 'd'.repeat(64), intent: 'Refreshed plan.' } }
    rerender(panel(newer))
    expect(q(container, '[data-plan-intent]').textContent).toBe('Refreshed plan.')
    expect(q(container, '[data-plan-changed]').getAttribute('data-plan-changed')).toBe('refresh')
    expect(q<HTMLInputElement>(container, '[data-confirm="accept"]').value).toBe('GH-101')
    expect(q<HTMLTextAreaElement>(container, '[data-adjust-answers] textarea').value).toBe('My own answer')
    expect(q<HTMLTextAreaElement>(container, '[data-note]').value).toBe('Split it in two.')
  })

  it('a plan change keeps typed answers to the run questions', async () => {
    const newer = { ...PARKED.brief, version: 9, sha256: 'e'.repeat(64) }
    const { container } = harness(PARKED, () => new Response(JSON.stringify({ error: 'plan changed', brief: newer }), { status: 409 }))
    type(container.querySelectorAll<HTMLTextAreaElement>('[data-decide="answer"] textarea')[0], '8080')
    await click(q(container, '[data-send="answer"]'))
    expect(q(container, '[data-error="answer"]').textContent).toBe('plan changed')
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

  it("a 502 shows the proxy's error text", async () => {
    const { container } = harness(DRAFT, () => new Response('{"error":"factory unreachable"}', { status: 502 }))
    type(q(container, '[data-confirm="accept"]'), 'GH-101')
    await click(q(container, '[data-send="accept"]'))
    expect(q(container, '[data-error="accept"]').textContent).toBe('factory unreachable')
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
