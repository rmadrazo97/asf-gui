// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HistoryRow, ItemStatusResponse, NeedsYouRow, WhoamiView } from '../../api.ts'
import { DecideContext, seenOf, type ConsoleSession, type ConsoleWhoami, type DecideApi } from '../../decide.ts'
import type { Item, Need } from '../../data.ts'
import { GH101, GH98 } from '../../fixtures.ts'
import {
  BLOCKED, BRIEF, FAILED_RUN_NO_CHANGE, FAILED_RUN_PR_MERGED, FAILED_TRIAGE, HISTORY_ROWS, LEVEL_WAIT, QUESTION, RAISED, RUN_PR_CONFLICT, SESSION_BRANCH, SESSION_PR,
  SESSION_REVIEW, WHOAMI_OWNER,
} from '../../fixtures/v1-inbox.ts'
import { toNeed, type ItemDetail } from '../../live.ts'
import { toViewer, type Viewer } from '../../viewer.ts'
import { ActionCards, type CardEnv } from './ActionCard.tsx'

afterEach(() => { cleanup(); vi.useRealTimers() })

const NOW = Date.parse('2026-12-17T12:00:00.000Z')
const RUN = '0b9f6a52-3c1d-4e8f-9a7b-2c4d6e8f0a1b'
const ON: ConsoleSession = { decide: 'signed-in', decisions: 'on', expiresAt: '2026-12-17T20:00:00.000Z' }
const who = (w: Partial<WhoamiView>): ConsoleWhoami => ({ viewer: 'signed-in', whoami: { ...WHOAMI_OWNER, ...w } })
const OWNER = toViewer(ON, who({}), false)
const BUILD = toViewer(ON, who({ login: 'example-builder', level: 'build', owner: false, canDecide: false }), false)
const PROPOSE = toViewer(ON, who({ login: 'example-proposer', level: 'propose', owner: false, canDecide: false, canAct: false }), false)
const OLD = toViewer(ON, { viewer: 'old-factory' }, false)

const need = (r: unknown): Need => toNeed(r as NeedsYouRow)
// GH-101's triaged draft and GH-98's parked run, read for the Inbox's own keys (the shapes are the live captures').
const draftOf = (key: string): ItemStatusResponse => ({ ...GH101, item: { ...GH101.item, key } })
const QUESTIONS = [
  { n: 1, text: 'Which port should the console use?', recommended: "7461, the service's default" },
  { n: 2, text: 'Keep #overview as an alias?', recommended: 'Yes' },
]
const parkedOf = (key: string, questions = QUESTIONS): ItemStatusResponse => ({
  ...GH98, item: { ...GH98.item, key, runState: 'waiting', waitKind: 'answer' },
  run: { ...GH98.run, id: RUN, state: 'waiting', waitKind: 'answer', questions },
})
const ok = (data: ItemStatusResponse): ItemDetail => ({ state: 'ok', data, at: NOW })
// A failed request's read, made up from GH-101's (its accepted plan stays on it).
const failedOf = (key: string): ItemStatusResponse => ({ ...GH101, item: { ...GH101.item, key, state: 'failed' } })
/** The card's action buttons in the order shown. */
const buttons = (c: HTMLElement) => [...c.querySelectorAll('[data-act-open]')].map(b => b.getAttribute('data-act-open'))

interface Sent { url: string; body: Record<string, unknown> }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

function harness(opts: {
  needs?: Need[]; item?: Item | null; history?: HistoryRow | null; viewer?: Viewer; detail?: ItemDetail; key?: string
  answer?: (s: Sent) => Response; session?: ConsoleSession; onSent?: () => Promise<void>
}) {
  const sent: Sent[] = []
  const fetcher = async (url: string, init?: RequestInit) => {
    const s = { url, body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> }
    sent.push(s)
    return (opts.answer ?? (() => json({ key: 'X', state: 'queued' })))(s)
  }
  const reload = vi.fn(async () => {})
  const api: DecideApi = { session: opts.session ?? ON, fetcher, load: () => {}, reload }
  const onSent = vi.fn(opts.onSent ?? (async () => {}))
  const onReload = vi.fn(async () => {})
  const env: CardEnv = { viewer: opts.viewer ?? OWNER, now: NOW, detail: opts.detail ?? { state: 'loading' }, onSent, onReload }
  const key = opts.key ?? opts.needs?.[0]?.key ?? opts.item?.key ?? opts.history?.key ?? 'SHOP-1'
  const view = render(<DecideContext value={api}><ActionCards itemKey={key} needs={opts.needs ?? []} item={opts.item ?? null} history={opts.history ?? null} env={env} /></DecideContext>)
  return { ...view, sent, onSent, onReload, reload }
}
const q = <T extends Element = HTMLElement>(c: HTMLElement, sel: string) => c.querySelector<T & HTMLElement>(sel)!
const click = async (el: Element) => { await act(async () => { fireEvent.click(el) }) }
const codes = (c: HTMLElement) => [...c.querySelectorAll('code')].map(x => x.textContent)

const working: Item = {
  key: 'SHOP-50', title: 'Index the catalogue', state: 'running', run: 'running', route: 'direct', agent: null, pr: null, tier: null, wait: null,
  updated: '—', steps: null, app: 'shop', updatedAt: null, plain: { text: 'Building the change', who: 'factory' }, progress: { percent: 50, step: 'build' },
}

describe('a card for every kind (AC 3)', () => {
  it.each([
    ['brief', BRIEF], ['question', QUESTION], ['raised', RAISED], ['run-pr', RUN_PR_CONFLICT], ['session-pr', SESSION_PR],
    ['session-review', SESSION_REVIEW], ['session-branch', SESSION_BRANCH], ['failed-run', FAILED_RUN_NO_CHANGE], ['failed-triage', FAILED_TRIAGE],
    ['blocked', BLOCKED], ['level-wait', LEVEL_WAIT],
  ])('%s', (kind, row) => {
    const n = need(row)
    const { container } = harness({ needs: [n], key: n.key === '—' ? 'SHOP-1' : n.key })
    expect(q(container, `[data-card="${kind}"]`)).toBeTruthy()
    // The expiry tag shows wherever the row has `expiresAt`.
    expect(!!container.querySelector('[data-card-expires]')).toBe('expiresAt' in (row as object) && kind !== 'failed-run')
  })

  it('a working request shows its step of six and the percentage, and Stop while its run is active', () => {
    const { container } = harness({ item: working })
    expect(q(container, '[data-card="working"] [data-thinking-percent]').textContent).toBe('50%')
    expect(q(container, '[data-step-state="now"]').textContent).toBe('Build')
    expect(q(container, '[data-act-open="kill"]').textContent).toBe('Stop this run')
  })

  it('a finished request shows what became of it, its reason and its pull request link', () => {
    const merged = harness({ history: HISTORY_ROWS.merged })
    expect(q(merged.container, '[data-lapse="merged"]')).toBeTruthy()
    expect(q<HTMLAnchorElement>(merged.container, '[data-open-pr]').href).toBe('https://github.com/example/shop/pull/12')
    cleanup()
    const cancelled = harness({ history: HISTORY_ROWS.cancelled })
    expect(q(cancelled.container, '[data-lapse="cancelled"]').textContent).toContain('killed')
    expect(q(cancelled.container, '[data-lapse="cancelled"]').textContent).toContain('Untitled')
    cleanup()
    const back = harness({ history: HISTORY_ROWS.takenBack })
    expect(q<HTMLAnchorElement>(back.container, '[data-taken-back-by]').getAttribute('href')).toBe('#inbox/SHOP-13')
  })

  it('a finished request with no history row (an older factory\'s status.merged) shows its outcome, title and pull request', () => {
    const merged: Item = { ...working, key: 'SHOP-12', title: 'Add a sitemap', state: 'merged', run: null, pr: 12, prUrl: 'https://github.com/example/shop/pull/12', plain: undefined, progress: undefined }
    const { container } = harness({ item: merged, history: null, viewer: OLD })
    expect(q(container, '[data-card="ended"] [data-lapse="merged"]').textContent).toContain('Add a sitemap')
    expect(q<HTMLAnchorElement>(container, '[data-open-pr]').href).toBe('https://github.com/example/shop/pull/12')
    expect(container.querySelector('[data-card="unknown"]')).toBeNull()
    cleanup()
    const failed = harness({ item: { ...merged, state: 'failed', prUrl: null, title: '(no title)' } })
    expect(q(failed.container, '[data-lapse="failed"]').textContent).toContain('Untitled')
    expect(failed.container.querySelector('[data-open-pr]')).toBeNull()
  })

  it('a history row in a state the console does not know gets the unknown card, not an error', () => {
    const { container } = harness({ history: { ...HISTORY_ROWS.merged, state: 'archived' as HistoryRow['state'] } })
    expect(q(container, '[data-card="unknown"]')).toBeTruthy()
    expect(codes(container)).toEqual(['factory status SHOP-12'])
  })

  it('a card with no link draws no empty footer row', () => {
    const { container } = harness({ needs: [need(FAILED_TRIAGE)] })
    expect(q(container, '[data-card="failed-triage"]')).toBeTruthy()
    expect(container.querySelector('.min-h-12')).toBeNull()
  })

  it('an unknown kind shows its text and factory status <KEY>', () => {
    const n = need({ kind: 'something-new', key: 'SHOP-60', note: 'x' })
    const { container } = harness({ needs: [n] })
    expect(q(container, '[data-card="unknown"]')).toBeTruthy()
    expect(codes(container)).toEqual(['factory status SHOP-60'])
  })

  it('a key with two needs-you rows gets one card each, in the list\'s order', () => {
    const { container } = harness({ needs: [need({ ...BLOCKED, key: 'SHOP-25' }), need(BRIEF)], key: 'SHOP-25' })
    expect([...container.querySelectorAll('[data-card]')].map(c => c.getAttribute('data-card'))).toEqual(['brief', 'blocked'])
  })

  it('agent text renders as text, never as HTML', () => {
    const { container } = harness({ needs: [need({ ...BLOCKED, blocker: { kind: 'other', reason: '<img src=x onerror=alert(1)>' } })] })
    expect(container.querySelector('img')).toBeNull()
    expect(q(container, '[data-strip]').textContent).toContain('<img src=x onerror=alert(1)>')
  })

  it('run-pr: tier and its reasons, the hand-over reason, the conflict, the GitHub link and the merge command', () => {
    const { container } = harness({ needs: [need(RUN_PR_CONFLICT)] })
    expect(q(container, '[data-tier-reasons]').textContent).toBe('too-many-lines')
    expect(q(container, '[data-hand-over]').textContent).toContain('The branch conflicts with main.')
    expect(q(container, '[data-strip="bad"]').textContent).toContain('Merge the base branch and push')
    expect(q<HTMLAnchorElement>(container, '[data-open-pr]').rel).toBe('noopener noreferrer')
    expect(codes(container)).toEqual(['gh pr merge https://github.com/example/shop/pull/42'])
  })

  it('failed-run: the no-change reason and its way on, the branch link, Retry and the command', () => {
    const { container } = harness({ needs: [need(FAILED_RUN_NO_CHANGE)] })
    expect(q(container, '[data-no-change]').textContent).toContain('The fix was already on main.')
    expect(q<HTMLAnchorElement>(container, '[data-open-branch]').href).toBe('https://github.com/example/shop/tree/run/SHOP-8')
    expect(q(container, '[data-act-open="retry"]')).toBeTruthy()
    expect(codes(container)).toEqual(['factory status SHOP-8'])
    // No prMerged from the factory: no tag and no line.
    expect(container.querySelector('[data-card-pr-merged], [data-pr-merged]')).toBeNull()
  })

  it('failed-run whose pull request merged: the "PR merged" tag, Cancel first, then Retry as a link and one note', () => {
    const { container } = harness({ needs: [need(FAILED_RUN_PR_MERGED)], detail: ok(failedOf('SHOP-9')) })
    expect(q(container, '[data-card-pr-merged]').textContent).toBe('PR merged')
    expect(q(container, '[data-pr-merged]').textContent).toBe('Its pull request merged anyway: cancel clears it.')
    expect(q<HTMLAnchorElement>(container, '[data-open-pr]').href).toBe(FAILED_RUN_PR_MERGED.prUrl)
    expect(buttons(container)).toEqual(['cancel', 'retry'])
    expect(q(container, '[data-act-open="cancel"]').className).toContain('bg-primary')
    expect(q(container, '[data-act-open="cancel"]').className.split(' ')).toContain('text-primary-foreground!')
    expect(q(container, '[data-act-open="retry"]').className).toContain('underline')
    expect(codes(container)).toEqual(['factory status SHOP-9'])
  })

  it('raised with no draft yet: "Triage has not drafted a plan yet", and Close', () => {
    const n = need(RAISED)
    const { container } = harness({ needs: [n], detail: ok({ ...draftOf(n.key), brief: null }) })
    expect(q(container, '[data-not-drafted]').textContent).toBe('Triage has not drafted a plan yet')
    expect(q(container, '[data-act-open="close"]')).toBeTruthy()
  })
})

describe('the raised card', () => {
  it('with a draft brief: the decision panel (accept, adjust) without Cancel, and Close beside it', () => {
    const n = need(RAISED)
    const { container } = harness({ needs: [n], detail: ok(draftOf(n.key)) })
    expect(q(container, '[data-decide="accept"]')).toBeTruthy()
    expect(container.querySelector('[data-decide="cancel"]')).toBeNull()
    expect(q(container, '[data-act-open="close"]')).toBeTruthy()
  })

  it('a failed read never claims there is no draft: it says the request could not be read, with the command', () => {
    const n = need(RAISED)
    const { container } = harness({ needs: [n], detail: { state: 'unavailable' } })
    expect(container.querySelector('[data-not-drafted]')).toBeNull()
    expect(q(container, '[data-why-text]').textContent).toBe('Could not read this request now')
    expect(codes(container)[0]).toBe('factory accept SHOP-30')
  })
})

describe('the access changes while a person types', () => {
  it('the decision panel stays, locked, with the reason above it, and keeps the note', () => {
    const props = { needs: [need(BRIEF)], detail: ok(draftOf('SHOP-25')) }
    const h = harness(props)
    fireEvent.change(q(h.container, '[data-note]'), { target: { value: 'Split it in two.' } })
    const api: DecideApi = { session: ON, fetcher: async () => json({}), load: () => {}, reload: async () => {} }
    const env: CardEnv = { viewer: toViewer(ON, { viewer: 'unknown' }, false), now: NOW, detail: props.detail, onSent: async () => {}, onReload: async () => {} }
    h.rerender(<DecideContext value={api}><ActionCards itemKey="SHOP-25" needs={props.needs} item={null} history={null} env={env} /></DecideContext>)
    expect(q(h.container, '[data-why-text]').textContent).toBe('Could not check your access')
    expect(q<HTMLTextAreaElement>(h.container, '[data-note]').value).toBe('Split it in two.')
    expect(q(h.container, '[data-decision-panel]').hasAttribute('data-locked')).toBe(true)
  })

  it('signed in, the cards end with the sign-in line (its Sign out)', () => {
    const { container } = harness({ needs: [need(BLOCKED)] })
    expect(q(container, '[data-signed-in-line]').textContent).toContain('Signed in')
  })
})

describe('run control (AC 4)', () => {
  it('Retry asks first, then sends retry {key}, and stays pending until the reads after it land', async () => {
    let land!: () => void
    const { container, sent, onSent } = harness({ needs: [need(FAILED_RUN_NO_CHANGE)], onSent: () => new Promise<void>(r => { land = r }) })
    await click(q(container, '[data-act-open="retry"]'))
    expect(sent).toEqual([])
    expect(q(container, '[data-act-confirm="retry"]').textContent).toContain('Retry SHOP-8?')
    await click(q(container, '[data-act-send="retry"]'))
    expect(sent).toEqual([{ url: '/_console/act', body: { action: 'retry', input: { key: 'SHOP-8' } } }])
    expect(onSent).toHaveBeenCalledTimes(1)
    expect(q<HTMLButtonElement>(container, '[data-act-open="retry"]').disabled).toBe(true)
    expect(q(container, '[data-act-open="retry"] .bui-spin')).toBeTruthy()
    await act(async () => { land() })
    expect(q<HTMLButtonElement>(container, '[data-act-open="retry"]').disabled).toBe(false)
    expect(q(container, '[data-act-done="retry"]').textContent).toBe('Retry sent.')
    // Focus goes back to the button once the reads have landed, not to the page.
    expect(document.activeElement).toBe(q(container, '[data-act-open="retry"]'))
  })

  it('Stop asks "Stop <KEY>?", sends kill {key} only, and keeps factory kill <KEY> on screen; Escape closes only the confirm', async () => {
    const { container, sent } = harness({ needs: [need(BLOCKED)] })
    expect(codes(container)).toEqual(['factory kill SHOP-40'])
    await click(q(container, '[data-act-open="kill"]'))
    const box = q(container, '[data-act-confirm="kill"]')
    expect(box.textContent).toContain('Stop SHOP-40?')
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    await act(async () => { box.dispatchEvent(esc) })
    expect(esc.defaultPrevented).toBe(true)
    expect(container.querySelector('[data-act-confirm]')).toBeNull()
    await click(q(container, '[data-act-open="kill"]'))
    await click(q(container, '[data-act-send="kill"]'))
    expect(sent.map(s => s.body)).toEqual([{ action: 'kill', input: { key: 'SHOP-40' } }])
    expect(codes(container)).toEqual(['factory kill SHOP-40'])
  })

  it('Close needs a reason: nothing is sent until one is picked', async () => {
    const n = need(RAISED)
    const { container, sent } = harness({ needs: [n], detail: ok({ ...draftOf(n.key), brief: null }) })
    await click(q(container, '[data-act-open="close"]'))
    expect(q<HTMLButtonElement>(container, '[data-act-send="close"]').disabled).toBe(true)
    await click(q(container, '[data-act-confirm] [data-reason="duplicate"]'))
    expect(q(container, '[data-act-confirm] [data-reason="duplicate"]').getAttribute('aria-checked')).toBe('true')
    // One tab stop, the picked reason; the arrow keys move and pick.
    expect([...container.querySelectorAll('[data-act-confirm] [data-reason]')].map(r => r.getAttribute('tabindex'))).toEqual(['-1', '-1', '0', '-1'])
    await act(async () => { fireEvent.keyDown(q(container, '[data-act-confirm] [data-reason="duplicate"]'), { key: 'ArrowRight' }) })
    expect(q(container, '[data-act-confirm] [data-reason="later"]').getAttribute('aria-checked')).toBe('true')
    expect(document.activeElement).toBe(q(container, '[data-act-confirm] [data-reason="later"]'))
    await act(async () => { fireEvent.keyDown(q(container, '[data-act-confirm] [data-reason="later"]'), { key: 'ArrowLeft' }) })
    await click(q(container, '[data-act-send="close"]'))
    expect(sent.map(s => s.body)).toEqual([{ action: 'close', input: { key: 'SHOP-30', reason: 'duplicate' } }])
  })

  it("a refusal shows the factory's message unchanged; unavailable shows it with the command; a 401 reads the session again", async () => {
    const refusal = { error: { code: 'refused', message: 'your level does not allow this action', rule: 'level-too-low' } }
    const a = harness({ needs: [need(FAILED_TRIAGE)], answer: () => json(refusal, 422) })
    await click(q(a.container, '[data-act-open="retry"]'))
    await click(q(a.container, '[data-act-send="retry"]'))
    expect(q(a.container, '[data-act-error="retry"]').textContent).toBe('your level does not allow this action')
    expect(a.onSent).not.toHaveBeenCalled()
    cleanup()
    const b = harness({ needs: [need(FAILED_TRIAGE)], answer: () => json({ error: { code: 'unavailable', message: 'GitHub could not be reached' } }, 503) })
    await click(q(b.container, '[data-act-open="retry"]'))
    await click(q(b.container, '[data-act-send="retry"]'))
    expect(q(b.container, '[data-act-error="retry"] p').textContent).toBe('GitHub could not be reached')
    expect(q(b.container, '[data-act-error="retry"] code').textContent).toBe('factory retry SHOP-54')
    cleanup()
    const c = harness({ needs: [need(FAILED_TRIAGE)], answer: () => json({ error: 'sign in again' }, 401) })
    await click(q(c.container, '[data-act-open="retry"]'))
    await click(q(c.container, '[data-act-send="retry"]'))
    expect(c.reload).toHaveBeenCalled()
  })
})

describe('who can act (PRD §4.6) on the cards', () => {
  it('a Build person: the brief says "Only the owner decides this" with factory accept, and Retry is a button', () => {
    const b = harness({ needs: [need(BRIEF)], viewer: BUILD, detail: ok(draftOf('SHOP-25')) })
    expect(q(b.container, '[data-why-text]').textContent).toBe('Only the owner decides this')
    expect(codes(b.container)).toEqual(['factory accept SHOP-25'])
    expect(b.container.querySelector('[data-decision-panel]')).toBeNull()
    cleanup()
    const r = harness({ needs: [need(FAILED_RUN_NO_CHANGE)], viewer: BUILD })
    expect(q(r.container, '[data-act-open="retry"]')).toBeTruthy()
  })

  it('a Propose person: "Needs Build level" and factory retry <KEY>, never a disabled button', () => {
    const { container } = harness({ needs: [need(FAILED_RUN_NO_CHANGE)], viewer: PROPOSE })
    expect(container.querySelector('[data-act-open]')).toBeNull()
    expect(q(container, '[data-why-text]').textContent).toBe('Needs Build level')
    expect(codes(container)).toContain('factory retry SHOP-8')
  })

  it('a gated Close shows the command only once a reason is picked', async () => {
    const n = need(RAISED)
    const { container } = harness({ needs: [n], viewer: PROPOSE, detail: ok({ ...draftOf(n.key), brief: null }) })
    expect(codes(container)).toEqual([])
    await click(q(container, '[data-reason="later"]'))
    expect(codes(container)).toEqual(['factory close SHOP-30 --reason later'])
  })

  it('signed out: Sign in leads, and every action says "Sign in to act" with its command', () => {
    const { container } = harness({ needs: [need(BLOCKED)], viewer: { kind: 'signed-out' }, session: { decide: 'signed-out', decisions: 'on' } })
    expect(q(container, '[data-sign-in-cta]')).toBeTruthy()
    expect(q(container, '[data-why-text]').textContent).toBe('Sign in to act')
    expect(codes(container)).toEqual(['factory kill SHOP-40'])
  })

  it('signed out: no Sign in on a card it would not unlock (a pull request, a session branch)', () => {
    const out = { viewer: { kind: 'signed-out' } as Viewer, session: { decide: 'signed-out', decisions: 'on' } as ConsoleSession }
    for (const row of [RUN_PR_CONFLICT, SESSION_BRANCH]) {
      const { container } = harness({ needs: [need(row)], ...out })
      expect(container.querySelector('[data-sign-in-cta]'), row.kind).toBeNull()
      cleanup()
    }
  })

  it('a failed triage with no title is headed by its key, not "Untitled"', () => {
    const { container } = harness({ needs: [need(FAILED_TRIAGE)] })
    expect(q(container, '[data-card="failed-triage"] h3').textContent).toBe(FAILED_TRIAGE.key)
  })

  it('remote: view only, every action a command', () => {
    const { container } = harness({ needs: [need(FAILED_TRIAGE)], viewer: { kind: 'remote' } })
    expect(q(container, '[data-why-text]').textContent).toBe('View only on the remote address')
    expect(container.querySelector('[data-sign-in-cta]')).toBeNull()
  })

  it('an older factory with the console door closed: decisions say so with the command', () => {
    const { container } = harness({ needs: [need(BRIEF)], viewer: toViewer({ ...ON, decisions: 'off' }, { viewer: 'old-factory' }, false), detail: ok(draftOf('SHOP-25')) })
    expect(container.querySelector('[data-decision-panel]')).toBeNull()
    expect(q(container, '[data-why-text]').textContent).toBe('Decisions are off on the console')
    expect(codes(container)).toContain('factory accept SHOP-25')
  })

  it('an older factory (AC 15): the owner decides as before, run control is a command', () => {
    const b = harness({ needs: [need(BRIEF)], viewer: OLD, detail: ok(draftOf('SHOP-25')) })
    expect(q(b.container, '[data-decision-panel]')).toBeTruthy()
    cleanup()
    const r = harness({ needs: [need(FAILED_RUN_NO_CHANGE)], viewer: OLD })
    expect(r.container.querySelector('[data-act-open]')).toBeNull()
    expect(q(r.container, '[data-why-text]').textContent).toBe('Needs a newer factory')
    expect(codes(r.container)).toContain('factory retry SHOP-8')
  })
})

describe('decisions in the cards (AC 4, AC 5)', () => {
  it('until the item is read the decision is a skeleton; a failed read gives the command', () => {
    const a = harness({ needs: [need(BRIEF)] })
    expect(q(a.container, '[data-decide-loading]')).toBeTruthy()
    cleanup()
    const b = harness({ needs: [need(BRIEF)], detail: { state: 'unavailable' } })
    expect(codes(b.container)).toEqual(['factory accept SHOP-25'])
  })

  it('Accept needs the typed key; Cancel needs a reason; after sending, the button stays pending until the re-read lands', async () => {
    let land!: () => void
    const { container, sent } = harness({ needs: [need(BRIEF)], detail: ok(draftOf('SHOP-25')), onSent: () => new Promise<void>(r => { land = r }) })
    expect(q<HTMLButtonElement>(container, '[data-send="accept"]').disabled).toBe(true)
    fireEvent.change(q(container, '[data-confirm="accept"]'), { target: { value: 'SHOP-25' } })
    await click(q(container, '[data-send="accept"]'))
    expect(sent[0].body.action).toBe('accept')
    expect(q<HTMLButtonElement>(container, '[data-send="accept"]').disabled).toBe(true)
    expect(q(container, '[data-send="accept"] .bui-spin')).toBeTruthy()
    await act(async () => { land() })
    expect(q(container, '[data-send="accept"] .bui-spin')).toBeNull()
    await click(q(container, '[data-cancel-open]'))
    expect(q<HTMLButtonElement>(container, '[data-send="cancel"]').disabled).toBe(true)
    fireEvent.change(q(container, '[data-cancel-reason]'), { target: { value: 'later' } })
    expect(q<HTMLButtonElement>(container, '[data-send="cancel"]').disabled).toBe(false)
  })

  it('an answer carries the run and the digest of the questions shown, as the console server computes it', async () => {
    const { container, sent } = harness({ needs: [need(QUESTION)], detail: ok(parkedOf('SHOP-20')) })
    await click(q(container, '[data-send="answer"]'))
    // The digest is Web Crypto, so the answer goes out a moment after the click.
    await vi.waitFor(() => expect(sent).toHaveLength(1))
    const seen = sent[0].body.seen as Record<string, unknown>
    const crypto = (await import(/* @vite-ignore */ ['node', 'crypto'].join(':'))) as { createHash(a: string): { update(s: string, e: string): { digest(e: string): string } } }
    const expected = crypto.createHash('sha256').update(JSON.stringify(QUESTIONS.map(x => x.text)), 'utf8').digest('hex')
    expect(seen).toEqual({ version: GH98.brief.version, sha256: GH98.brief.sha256, runId: RUN, questionsSha256: expected })
  })

  it('a changed question set (409 questions changed): "This changed while you looked", nothing sent, unchanged answers kept, Reload', async () => {
    const live = [QUESTIONS[0], { n: 2, text: 'Keep #home as an alias?', recommended: 'No' }]
    const { container, sent, onReload, onSent } = harness({
      needs: [need(QUESTION)], detail: ok(parkedOf('SHOP-20')), answer: () => json({ error: 'questions changed', runId: RUN, questions: live }, 409),
    })
    const boxes = () => [...container.querySelectorAll<HTMLTextAreaElement>('[data-decide="answer"] textarea')]
    fireEvent.change(boxes()[0], { target: { value: 'Port 7461' } })
    await click(q(container, '[data-send="answer"]'))
    await vi.waitFor(() => expect(container.querySelector('[data-plan-changed="questions"]')).toBeTruthy())
    expect(sent).toHaveLength(1)
    expect(onSent).not.toHaveBeenCalled()
    const notice = q(container, '[data-plan-changed="questions"]')
    expect(notice.textContent).toContain('This changed while you looked')
    expect(notice.textContent).toContain('nothing was sent')
    expect(boxes().map(b => b.value)).toEqual(['Port 7461', 'No'])
    await click(q(container, '[data-reload]'))
    expect(onReload).toHaveBeenCalled()
  })

  it('questions changed by the regular re-read: the card says so and sends nothing until "I read them"', async () => {
    const sent: unknown[] = []
    const api: DecideApi = { session: ON, fetcher: async (_u, init) => { sent.push(init?.body); return json({ key: 'SHOP-20', state: 'queued' }) }, load: () => {}, reload: async () => {} }
    const n = need(QUESTION)
    const env = (data: ItemStatusResponse): CardEnv => ({ viewer: OWNER, now: NOW, detail: ok(data), onSent: async () => {}, onReload: async () => {} })
    const view = (data: ItemStatusResponse) => <DecideContext value={api}><ActionCards itemKey={n.key} needs={[n]} item={null} history={null} env={env(data)} /></DecideContext>
    const { container, rerender } = render(view(parkedOf('SHOP-20')))
    rerender(view(parkedOf('SHOP-20', [QUESTIONS[0], { n: 2, text: 'Keep #home as an alias?', recommended: 'No' }])))
    expect(q(container, '[data-plan-changed="questions-refresh"]').textContent).toContain('This changed while you looked')
    expect(q<HTMLButtonElement>(container, '[data-send="answer"]').disabled).toBe(true)
    await click(q(container, '[data-questions-read]'))
    await click(q(container, '[data-send="answer"]'))
    await vi.waitFor(() => expect(sent).toHaveLength(1))
  })

  it('a changed plan (409 plan changed) says the same, and nothing is sent', async () => {
    const changed = { ...GH101.brief, version: GH101.brief.version + 1, sha256: 'f'.repeat(64) }
    const { container, sent } = harness({ needs: [need(BRIEF)], detail: ok(draftOf('SHOP-25')), answer: () => json({ error: 'plan changed', brief: changed }, 409) })
    fireEvent.change(q(container, '[data-confirm="accept"]'), { target: { value: 'SHOP-25' } })
    await click(q(container, '[data-send="accept"]'))
    expect(sent).toHaveLength(1)
    expect(q(container, '[data-plan-changed="refused"]').textContent).toContain('This changed while you looked')
  })
})

describe('Cancel on a failed run or triage', () => {
  const REFUSED = { error: { code: 'conflict', message: 'the item is already decided', rule: 'already-decided' } }
  const PLAN = seenOf(GH101.brief)

  it.each([
    ['failed-run', FAILED_RUN_NO_CHANGE, 'Retry'],
    ['failed-triage', FAILED_TRIAGE, 'Retry triage'],
  ])('%s without a merged pull request: Retry leads, Cancel follows as a link, and no note', (_, row, label) => {
    const n = need(row)
    const { container } = harness({ needs: [n], detail: ok(failedOf(n.key)) })
    expect(buttons(container)).toEqual(['retry', 'cancel'])
    expect(q(container, '[data-act-open="retry"]').textContent).toBe(label)
    expect(q(container, '[data-act-open="retry"]').className).toContain('bg-primary')
    expect(q(container, '[data-act-open="retry"]').className.split(' ')).toContain('text-primary-foreground!')
    expect(q(container, '[data-act-open="cancel"]').className).toContain('underline')
    expect(container.querySelector('[data-pr-merged]')).toBeNull()
  })

  it('asks for one of the four reasons, then sends the brief\'s cancel (/_console/decide) with the key, the reason and the plan', async () => {
    expect(PLAN).not.toBeNull()
    let land!: () => void
    const { container, sent, onSent } = harness({
      needs: [need(FAILED_RUN_PR_MERGED)], detail: ok(failedOf('SHOP-9')), onSent: () => new Promise<void>(r => { land = r }),
      answer: () => json({ key: 'SHOP-9', state: 'cancelled' }),
    })
    await click(q(container, '[data-act-open="cancel"]'))
    expect(sent).toEqual([])
    expect(q(container, '[data-act-confirm="cancel"]').textContent).toContain('Cancel SHOP-9?')
    // The reasons in words; data-reason keeps the factory's value.
    const chips = [...container.querySelectorAll('[data-act-confirm="cancel"] [data-reason]')]
    expect(chips.map(b => b.textContent)).toEqual(['Wrong', 'Not worth it', 'Duplicate', 'Later'])
    expect(chips.map(b => b.getAttribute('data-reason'))).toEqual(['wrong', 'not-worth-it', 'duplicate', 'later'])
    expect(q<HTMLButtonElement>(container, '[data-act-send="cancel"]').disabled).toBe(true)
    await click(q(container, '[data-reason="duplicate"]'))
    // The picked chip and the filled buttons name their text colour with `!`: the page's unlayered button reset
    // (src/styles.css) beats a plain layered utility and left the text the colour of the fill.
    expect(q(container, '[data-reason="duplicate"]').className.split(' ')).toContain('text-background!')
    expect(q(container, '[data-act-send="cancel"]').className.split(' ')).toContain('text-primary-foreground!')
    await click(q(container, '[data-act-send="cancel"]'))
    expect(sent).toEqual([{ url: '/_console/decide', body: { action: 'cancel', input: { key: 'SHOP-9', reason: 'duplicate' }, seen: PLAN } }])
    // Pending until the reads after it land (needs-you again: the row leaves as a cancelled brief's does).
    expect(onSent).toHaveBeenCalledTimes(1)
    expect(q<HTMLButtonElement>(container, '[data-act-open="cancel"]').disabled).toBe(true)
    await act(async () => { land() })
    expect(q(container, '[data-act-done="cancel"]').textContent).toBe('Cancel sent.')
  })

  it('a failed triage with no plan sends no plan', async () => {
    const n = need(FAILED_TRIAGE)
    const { container, sent } = harness({ needs: [n], detail: ok({ ...failedOf(n.key), brief: null }) })
    await click(q(container, '[data-act-open="cancel"]'))
    await click(q(container, '[data-reason="wrong"]'))
    await click(q(container, '[data-act-send="cancel"]'))
    expect(sent).toEqual([{ url: '/_console/decide', body: { action: 'cancel', input: { key: n.key, reason: 'wrong' }, seen: null } }])
  })

  it('a factory that refuses (already-decided) shows its message unchanged, with no command, and reads nothing again', async () => {
    const { container, onSent } = harness({ needs: [need(FAILED_RUN_PR_MERGED)], detail: ok(failedOf('SHOP-9')), answer: () => json(REFUSED, 409) })
    await click(q(container, '[data-act-open="cancel"]'))
    await click(q(container, '[data-reason="later"]'))
    await click(q(container, '[data-act-send="cancel"]'))
    expect(q(container, '[data-act-error="cancel"]').getAttribute('role')).toBe('alert')
    expect(q(container, '[data-act-error="cancel"]').textContent).toBe('the item is already decided')
    expect(onSent).not.toHaveBeenCalled()
    // The confirm stays open, so the person can keep it or try again.
    expect(q(container, '[data-act-confirm="cancel"]')).toBeTruthy()
  })

  it('a plan that changed while the person looked reads the item again', async () => {
    const { container, onReload } = harness({
      needs: [need(FAILED_RUN_PR_MERGED)], detail: ok(failedOf('SHOP-9')), answer: () => json({ error: 'plan changed', brief: GH101.brief }, 409),
    })
    await click(q(container, '[data-act-open="cancel"]'))
    await click(q(container, '[data-reason="wrong"]'))
    await click(q(container, '[data-act-send="cancel"]'))
    expect(q(container, '[data-act-error="cancel"]').textContent).toBe('plan changed')
    expect(onReload).toHaveBeenCalledTimes(1)
  })

  it('follows the brief\'s cancel rules: a builder can retry but sees why not and the command for Cancel', () => {
    const { container } = harness({ needs: [need(FAILED_RUN_PR_MERGED)], detail: ok(failedOf('SHOP-9')), viewer: BUILD })
    expect(buttons(container)).toEqual(['retry'])
    expect(q(container, '[data-act="cancel"][data-act-gated] [data-why-text]').textContent).toBeTruthy()
    expect(codes(container)).toContain('factory cancel SHOP-9')
  })

  it('the decision door off: Cancel is not offered, with why and the command', () => {
    const off = toViewer({ ...ON, decisions: 'off' }, who({}), false)
    const { container } = harness({ needs: [need(FAILED_RUN_NO_CHANGE)], detail: ok(failedOf('SHOP-8')), viewer: off })
    expect(container.querySelector('[data-act-open="cancel"]')).toBeNull()
    expect(codes(container)).toContain('factory cancel SHOP-8')
  })

  it('until the item is read, Cancel is a skeleton; a read that failed gives why and the command', () => {
    const loading = harness({ needs: [need(FAILED_RUN_NO_CHANGE)] })
    expect(q(loading.container, '[data-act="cancel"][data-decide-loading]')).toBeTruthy()
    cleanup()
    const failed = harness({ needs: [need(FAILED_RUN_NO_CHANGE)], detail: { state: 'unavailable' } })
    expect(q(failed.container, '[data-act="cancel"] [data-why-text]').textContent).toBe('Could not read this request now')
    expect(codes(failed.container)).toContain('factory cancel SHOP-8')
  })
})

describe('a failed card held back for one reason', () => {
  const OUT = { viewer: { kind: 'signed-out' } as Viewer, session: { decide: 'signed-out', decisions: 'on' } as ConsoleSession }
  const whyLines = (c: HTMLElement) => [...c.querySelectorAll('[data-why-text]')].map(x => x.textContent)

  it.each([
    ['failed-run', FAILED_RUN_NO_CHANGE, ['factory retry SHOP-8', 'factory cancel SHOP-8']],
    ['failed-run whose pull request merged', FAILED_RUN_PR_MERGED, ['factory cancel SHOP-9', 'factory retry SHOP-9']],
    ['failed-triage', FAILED_TRIAGE, [`factory retry ${FAILED_TRIAGE.key}`, `factory cancel ${FAILED_TRIAGE.key}`]],
  ])('signed out, %s: one "Sign in to act" line, then both commands side by side', (_, row, cmds) => {
    const n = need(row)
    const { container } = harness({ needs: [n], detail: ok(failedOf(n.key)), ...OUT })
    expect(whyLines(container)).toEqual(['Sign in to act'])
    expect([...container.querySelectorAll('[data-why-commands] code')].map(x => x.textContent)).toEqual(cmds)
    expect(container.querySelector('[data-act-open]')).toBeNull()
  })

  it('remote: one "View only" line for Retry and Cancel', () => {
    const { container } = harness({ needs: [need(FAILED_RUN_PR_MERGED)], detail: ok(failedOf('SHOP-9')), viewer: { kind: 'remote' } })
    expect(whyLines(container)).toEqual(['View only on the remote address'])
    expect(q(container, '[data-pr-merged]').textContent).toBe('Its pull request merged anyway: cancel clears it.')
  })

  it('different reasons keep their own lines: a builder can retry, and only Cancel says why', () => {
    const { container } = harness({ needs: [need(FAILED_RUN_NO_CHANGE)], detail: ok(failedOf('SHOP-8')), viewer: BUILD })
    expect(whyLines(container)).toHaveLength(1)
    expect(container.querySelector('[data-why-commands]')).toBeNull()
    expect(q(container, '[data-act-open="retry"]')).toBeTruthy()
  })
})

describe('a sign-in in progress', () => {
  it('never shows the GitHub code inside a card: the card drops its Sign in until GitHub answers', () => {
    const fetcher = async () => json({})
    const flow = {
      code: { userCode: 'ABCD-1234', verificationUri: 'https://github.com/login/device', expiresAt: '2026-12-17T12:15:00.000Z', interval: 5 },
      error: null, busy: false, start: async () => {}, signOut: async () => {},
    }
    const api: DecideApi = { session: { decide: 'signed-out', decisions: 'on' }, fetcher, load: () => {}, reload: async () => {}, flow }
    const env: CardEnv = { viewer: { kind: 'signed-out' }, now: NOW, detail: ok(failedOf('SHOP-8')), onSent: async () => {}, onReload: async () => {} }
    const { container } = render(<DecideContext value={api}><ActionCards itemKey="SHOP-8" needs={[need(FAILED_RUN_NO_CHANGE)]} item={null} history={null} env={env} /></DecideContext>)
    expect(container.querySelector('[data-device-code]')).toBeNull()
    expect(container.querySelector('[data-sign-in-cta]')).toBeNull()
    expect(container.textContent).not.toContain('ABCD-1234')
    // The card still says why and gives the commands.
    expect(q(container, '[data-why-text]').textContent).toBe('Sign in to act')
  })
})
