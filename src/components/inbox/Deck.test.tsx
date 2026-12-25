// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ItemStatusResponse, NeedsYouRow } from '../../api.ts'
import { SAMPLE, type ConsoleData, type Item, type Need } from '../../data.ts'
import { DecideContext, type ConsoleSession, type DecideApi } from '../../decide.ts'
import { GH101, GH102, GH98 } from '../../fixtures.ts'
import { BARE_ROWS, BLOCKED, FAILED_RUN_NO_CHANGE, FAILED_RUN_PR_MERGED, FAILED_TRIAGE, HISTORY_PAGE, QUESTION, RAISED, RUN_PR_CONFLICT, WHOAMI_OWNER } from '../../fixtures/v1-inbox.ts'
import { toNeed } from '../../live.ts'
import { Home } from '../Inbox.tsx'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const NOW = Date.parse('2026-12-17T12:00:00.000Z')
const ON: ConsoleSession = { decide: 'signed-in', decisions: 'on', expiresAt: '2026-12-17T20:00:00.000Z' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const never = () => new Promise<Response>(() => {})
const need = (r: unknown) => toNeed(r as NeedsYouRow)
// SHOP-26's triaged draft, read as GH-101's live capture is shaped.
const draftOf = (key: string): ItemStatusResponse => ({ ...GH101, item: { ...GH101.item, key } })
// GH-98's parked run, waiting on two answers, read for the Inbox's own keys.
const parkedOf = (key: string): ItemStatusResponse => ({
  ...GH98, item: { ...GH98.item, key, runState: 'waiting', waitKind: 'answer' },
  run: { ...GH98.run, id: QUESTION.runId, state: 'waiting', waitKind: 'answer', questions: [
    { n: 1, text: 'Which port should the console use?', recommended: "7461, the service's default" },
    { n: 2, text: 'Keep #overview as an alias?', recommended: 'Yes' },
  ] },
})
const BRIEF_OK = need(BARE_ROWS[0])
const FAILED = need(FAILED_RUN_NO_CHANGE)
const TRIAGE = need(FAILED_TRIAGE)
const data = (needs: Need[] = [BRIEF_OK, FAILED, TRIAGE, need(BLOCKED)], items: Item[] = []): ConsoleData => ({ ...SAMPLE, items, needs, merged: null })

function world(opts: { session?: ConsoleSession; whoami?: unknown; status?: (key: string) => Response | null } = {}) {
  const calls: string[] = []
  const fetcher = async (url: string, init?: RequestInit) => {
    calls.push(`${url} ${String(init?.body ?? '')}`)
    if (url === '/_console/whoami') return json(opts.whoami ?? { viewer: 'signed-in', whoami: WHOAMI_OWNER })
    if (url === '/v1/history') return json(HISTORY_PAGE)
    if (url === '/v1/status') {
      const key = (JSON.parse(String(init?.body)) as { key: string }).key
      const own = opts.status?.(key)
      if (own) return own
      return json(key === 'SHOP-26' ? draftOf(key) : { ...GH102, item: { ...GH102.item, key } })
    }
    return never()
  }
  const api: DecideApi = { session: opts.session ?? ON, fetcher, load: () => {}, reload: async () => {} }
  return {
    fetcher, api, calls,
    writes: () => calls.filter(c => c.startsWith('/_console/act') || c.startsWith('/_console/decide')),
    statusReads: () => calls.filter(c => c.startsWith('/v1/status')).map(c => (JSON.parse(c.slice('/v1/status '.length)) as { key: string }).key),
  }
}

const click = async (el: Element | null) => { await act(async () => { fireEvent.click(el!) }) }
const key = async (el: Element, k: string) => { await act(async () => { fireEvent.keyDown(el, { key: k }) }) }
const deckOf = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-deck]')!
const currentId = (c: HTMLElement) => c.querySelector('[data-deck-card]')?.getAttribute('data-deck-card') ?? null

async function mount(d: ConsoleData, w = world(), props: { viewOnly?: boolean } = {}) {
  const view = render(<DecideContext value={w.api}><Home d={d} now={NOW} fetcher={w.fetcher} {...props} /></DecideContext>)
  await act(async () => {})
  return view
}
async function start(c: HTMLElement) {
  await click(c.querySelector('[data-deck-start]'))
  await act(async () => {})
}

describe('the Catch up deck (PRD §4.4, AC 7)', () => {
  it('is a toggle on Needs you that counts the waiting rows (Needs you and Failed, never Blocked); hidden for remote viewers', async () => {
    const { container, unmount } = await mount(data())
    expect(container.querySelector('[data-group="Needs you"] [data-deck-start]')?.textContent).toBe('Catch up')
    // The header strip's Catch up carries the count.
    expect(container.querySelector('[data-deck-head]')?.textContent).toBe('Catch up3')
    unmount()
    const remote = await mount(data(), world(), { viewOnly: true })
    expect(remote.container.querySelector('[data-deck-start], [data-deck-head]')).toBeNull()
  })

  it('steps through the snapshot: Later moves on, Undo brings it back, and it ends with "All caught up" and the counts', async () => {
    const w = world()
    const { container } = await mount(data(), w)
    await start(container)
    const deck = deckOf(container)
    expect(deck.getAttribute('aria-label')).toBe('Catch up')
    expect(document.activeElement).toBe(deck)
    expect(currentId(container)).toBe('SHOP-26')
    expect(container.querySelector('[data-deck-position]')?.textContent).toBe('1 / 3')
    expect(container.querySelector<HTMLButtonElement>('[data-deck-undo]')?.disabled).toBe(true)
    await click(container.querySelector('[data-deck-later]'))
    expect(currentId(container)).toBe('SHOP-8')
    expect(container.querySelector('[data-deck-position]')?.textContent).toBe('2 / 3')
    await click(container.querySelector('[data-deck-undo]'))
    expect(currentId(container)).toBe('SHOP-26')
    // U undoes Later too (the mock's key), and the hint says so.
    await key(deck, 'ArrowLeft')
    expect(currentId(container)).toBe('SHOP-8')
    await key(deck, 'u')
    expect(currentId(container)).toBe('SHOP-26')
    expect(container.querySelector('[data-deck-hint]')?.textContent).toContain('U to undo it')
    // ← is Later too.
    await key(deck, 'ArrowLeft')
    await key(deck, 'ArrowLeft')
    await key(deck, 'ArrowLeft')
    expect(container.querySelector('[data-deck-end]')?.textContent).toContain('All caught up')
    expect(container.querySelector('[data-deck-counts]')?.textContent).toBe('0 handled · 3 left for later')
    // Nothing was ever sent.
    expect(w.writes()).toEqual([])
  })

  it('rows that leave the groups drop out and count as handled; Blocked rows are never in it', async () => {
    const w = world()
    const { container, rerender } = render(<DecideContext value={w.api}><Home d={data()} now={NOW} fetcher={w.fetcher} /></DecideContext>)
    await act(async () => {})
    await start(container)
    expect(currentId(container)).toBe('SHOP-26')
    // The brief was accepted elsewhere: it leaves Needs you on the next read.
    rerender(<DecideContext value={w.api}><Home d={data([FAILED, TRIAGE, need(BLOCKED)])} now={NOW} fetcher={w.fetcher} /></DecideContext>)
    await act(async () => {})
    expect(currentId(container)).toBe('SHOP-8')
    await key(deckOf(container), 'ArrowLeft')
    await key(deckOf(container), 'ArrowLeft')
    expect(container.querySelector('[data-deck-counts]')?.textContent).toBe('1 handled · 2 left for later')
    // A row that comes in after the snapshot is not added.
    rerender(<DecideContext value={w.api}><Home d={data([FAILED, TRIAGE, need(QUESTION)])} now={NOW} fetcher={w.fetcher} /></DecideContext>)
    await act(async () => {})
    expect(container.querySelector('[data-deck-end]')).toBeTruthy()
  })

  it('a confirmed Retry goes through, the row leaves, and the deck keeps focus and its keys', async () => {
    const w = world()
    const acting = async (url: string, init?: RequestInit) => (url === '/_console/act' ? json({ key: 'SHOP-8', state: 'queued' }) : w.fetcher(url, init))
    function Live() {
      const [d, setD] = useState(data([FAILED, TRIAGE]))
      // The re-read after the action: SHOP-8 left Failed.
      const reread = async () => { setD(data([TRIAGE])) }
      return <DecideContext value={{ ...w.api, fetcher: acting }}><Home d={d} now={NOW} fetcher={acting} reread={reread} /></DecideContext>
    }
    const { container } = render(<Live />)
    await act(async () => {})
    await start(container)
    await vi.waitFor(() => expect(container.querySelector('[data-deck-current] [data-act-open="retry"]')).toBeTruthy())
    await key(deckOf(container), 'ArrowRight')
    await click(container.querySelector('[data-deck-current] [data-act-send="retry"]'))
    await vi.waitFor(() => expect(currentId(container)).toBe('SHOP-54'))
    expect(document.activeElement).toBe(deckOf(container))
    await key(document.activeElement!, 'ArrowLeft')
    expect(container.querySelector('[data-deck-counts]')?.textContent).toBe('1 handled · 1 left for later')
    await key(document.activeElement!, 'Escape')
    expect(container.querySelector('[data-deck]')).toBeNull()
  })

  it('→ on a failed card whose pull request merged opens "Cancel <KEY>?" and sends nothing until confirmed', async () => {
    const w = world()
    const { container } = await mount(data([need(FAILED_RUN_PR_MERGED)]), w)
    await start(container)
    await vi.waitFor(() => expect(container.querySelector('[data-deck-current] [data-act-open="cancel"]')).toBeTruthy())
    await key(deckOf(container), 'ArrowRight')
    expect(container.querySelector('[data-deck-current] [data-act-confirm="cancel"]')?.textContent).toContain('Cancel SHOP-9?')
    expect(w.writes()).toEqual([])
    // Escape closes the confirm first, not the deck.
    await key(deckOf(container), 'Escape')
    expect(container.querySelector('[data-deck-current] [data-act-confirm="cancel"]')).toBeNull()
    expect(container.querySelector('[data-deck]')).toBeTruthy()
  })

  it('→ on a failed card whose pull request merged opens Retry when Cancel is not offered (a builder, or the read not in yet)', async () => {
    const builder = world({ whoami: { viewer: 'signed-in', whoami: { ...WHOAMI_OWNER, login: 'example-builder', level: 'build', owner: false, canDecide: false } } })
    const b = await mount(data([need(FAILED_RUN_PR_MERGED)]), builder)
    await start(b.container)
    await vi.waitFor(() => expect(b.container.querySelector('[data-deck-current] [data-act-open="retry"]')).toBeTruthy())
    expect(b.container.querySelector('[data-deck-current] [data-act-open="cancel"]')).toBeNull()
    await key(deckOf(b.container), 'ArrowRight')
    expect(b.container.querySelector('[data-deck-current] [data-act-confirm="retry"]')?.textContent).toContain('Retry SHOP-9?')
    expect(builder.writes()).toEqual([])
    b.unmount()
    // The owner, with the item's read still on its way: Cancel is a skeleton, so → opens Retry.
    const slow = world({ status: () => null })
    const pending = async (url: string, init?: RequestInit) => (url === '/v1/status' ? never() : slow.fetcher(url, init))
    const o = render(<DecideContext value={{ ...slow.api, fetcher: pending }}><Home d={data([need(FAILED_RUN_PR_MERGED)])} now={NOW} fetcher={pending} /></DecideContext>)
    await act(async () => {})
    await start(o.container)
    await vi.waitFor(() => expect(o.container.querySelector('[data-deck-current] [data-act-open="retry"]')).toBeTruthy())
    expect(o.container.querySelector('[data-deck-current] [data-act="cancel"][data-decide-loading]')).toBeTruthy()
    await key(deckOf(o.container), 'ArrowRight')
    expect(o.container.querySelector('[data-deck-current] [data-act-confirm="retry"]')).toBeTruthy()
  })

  it('Up next lists the next three and a count, and a click jumps to one', async () => {
    const more = ['SHOP-101', 'SHOP-102', 'SHOP-103'].map(k => need({ ...FAILED_RUN_NO_CHANGE, key: k, id: `failed-run:${k}`, title: `Fix ${k}` }))
    const { container } = await mount(data([BRIEF_OK, FAILED, TRIAGE, ...more]))
    await start(container)
    expect([...container.querySelectorAll('[data-deck-jump]')].map(b => b.getAttribute('data-deck-jump'))).toEqual(['SHOP-8', 'SHOP-101', 'SHOP-102'])
    expect(container.querySelector('[data-deck-more]')?.textContent).toBe('and 2 more')
    expect(container.querySelector('[data-deck-left]')?.textContent).toBe('5')
    const jumpTo = container.querySelector<HTMLElement>('[data-deck-jump="SHOP-102"]')!
    jumpTo.focus()
    await click(jumpTo)
    expect(currentId(container)).toBe('SHOP-102')
    // The button that held focus went: the deck has it again.
    expect(document.activeElement).toBe(deckOf(container))
  })

  it('→ on a failed card opens "Retry <KEY>?" and sends nothing until confirmed', async () => {
    const w = world()
    const { container } = await mount(data([FAILED]), w)
    await start(container)
    await vi.waitFor(() => expect(container.querySelector('[data-deck-current] [data-act-open="retry"]')).toBeTruthy())
    await key(deckOf(container), 'ArrowRight')
    expect(container.querySelector('[data-deck-current] [data-act-confirm="retry"]')?.textContent).toContain('Retry SHOP-8?')
    expect(w.writes()).toEqual([])
  })

  it('→ on a brief opens the typed-key step and sends nothing; Escape leaves the key step, then closes the deck', async () => {
    const w = world()
    const { container } = await mount(data([BRIEF_OK]), w)
    await start(container)
    await vi.waitFor(() => expect(container.querySelector('[data-deck-current] [data-confirm="accept"]')).toBeTruthy())
    await key(deckOf(container), 'ArrowRight')
    const input = container.querySelector<HTMLInputElement>('[data-deck-current] [data-confirm="accept"]')!
    expect(document.activeElement).toBe(input)
    // Typing → in the key box is just typing.
    await key(input, 'ArrowRight')
    expect(w.writes()).toEqual([])
    await key(input, 'Escape')
    expect(document.activeElement).toBe(deckOf(container))
    expect(container.querySelector('[data-deck]')).toBeTruthy()
    await key(deckOf(container), 'Escape')
    expect(container.querySelector('[data-deck]')).toBeNull()
    expect(w.writes()).toEqual([])
  })

  it('→ on a card whose run is going (a waiting request with no row) opens "Stop <KEY>?"; its Escape closes the confirm only', async () => {
    const waiting: Item = {
      ...SAMPLE.items[0], key: 'SHOP-77', title: 'Wait for the owner', state: 'running', run: 'running', app: 'shop', updatedAt: null,
      plain: { text: 'Waiting for the owner', who: 'owner' }, progress: { percent: 50, step: 'build' },
    }
    const w = world()
    const { container } = await mount(data([], [waiting]), w)
    await start(container)
    await vi.waitFor(() => expect(container.querySelector('[data-deck-current] [data-act-open="kill"]')).toBeTruthy())
    await key(deckOf(container), 'ArrowRight')
    const confirm = container.querySelector<HTMLElement>('[data-deck-current] [data-act-confirm="kill"]')!
    expect(confirm.textContent).toContain('Stop SHOP-77?')
    expect(w.writes()).toEqual([])
    await key(confirm, 'Escape')
    expect(container.querySelector('[data-act-confirm]')).toBeNull()
    expect(container.querySelector('[data-deck]')).toBeTruthy()
  })

  it('a pull request card: → focuses Open pull request, and opening it counts as Later', async () => {
    const { container } = await mount(data([need(RUN_PR_CONFLICT), FAILED]))
    await start(container)
    expect(currentId(container)).toBe('SHOP-17')
    await key(deckOf(container), 'ArrowRight')
    const link = container.querySelector<HTMLAnchorElement>('[data-deck-current] a[data-open-pr]')!
    expect(document.activeElement).toBe(link)
    await click(link)
    expect(currentId(container)).toBe('SHOP-8')
    expect(container.querySelector<HTMLButtonElement>('[data-deck-undo]')?.disabled).toBe(false)
  })

  it('Open shows the pane beside the deck; Escape closes the pane, then the deck', async () => {
    const { container } = await mount(data())
    await start(container)
    await click(container.querySelector('[data-deck-open]'))
    expect(container.querySelector('[data-panel="SHOP-26"]')).toBeTruthy()
    expect(container.querySelector('[data-deck]')).toBeTruthy()
    // Focus in the pane: its own Escape closes it, and the deck takes focus back.
    await act(async () => { fireEvent.keyDown(window, { key: 'Escape' }) })
    expect(container.querySelector('[data-panel]')).toBeNull()
    expect(document.activeElement).toBe(deckOf(container))
    await click(container.querySelector('[data-deck-open]'))
    // Focus in the deck: Escape closes the pane first, then the deck.
    deckOf(container).focus()
    await key(deckOf(container), 'Escape')
    expect(container.querySelector('[data-panel]')).toBeNull()
    expect(container.querySelector('[data-deck]')).toBeTruthy()
    await key(deckOf(container), 'Escape')
    expect(container.querySelector('[data-deck]')).toBeNull()
  })

  it('reads the item only for decision and failed cards: the current one, and the next one ahead of time', async () => {
    const question = need(QUESTION)
    const raised = need(RAISED)
    const w = world()
    const { container } = await mount(data([BRIEF_OK, question, raised, FAILED]), w)
    await start(container)
    await vi.waitFor(() => expect(w.statusReads()).toEqual(expect.arrayContaining(['SHOP-26', 'SHOP-20'])))
    expect(w.statusReads()).not.toContain('SHOP-30')
    // The next card's read is already in when it comes up: no new read for it.
    const before = w.statusReads().filter(k => k === 'SHOP-20').length
    await click(container.querySelector('[data-deck-later]'))
    expect(currentId(container)).toBe('SHOP-20')
    await vi.waitFor(() => expect(w.statusReads()).toContain('SHOP-30'))
    expect(w.statusReads().filter(k => k === 'SHOP-20').length).toBe(before)
    // A failed card reads its item too: its Cancel is sent with the plan it was made on.
    await click(container.querySelector('[data-deck-later]'))
    await click(container.querySelector('[data-deck-later]'))
    expect(currentId(container)).toBe('SHOP-8')
    await vi.waitFor(() => expect(w.statusReads()).toContain('SHOP-8'))
  })

  it('until the read answers, a decision card\'s primary is a skeleton', async () => {
    const w = world()
    const slow = async (url: string, init?: RequestInit) => (url === '/v1/status' ? never() : w.fetcher(url, init))
    const view = render(<DecideContext value={{ ...w.api, fetcher: slow }}><Home d={data([BRIEF_OK])} now={NOW} fetcher={slow} /></DecideContext>)
    await act(async () => {})
    await start(view.container)
    await vi.waitFor(() => expect(view.container.querySelector('[data-deck-current] [data-decide-loading]')).toBeTruthy())
  })

  it('signed out: the banner and Sign in show in the deck too', async () => {
    const { container } = await mount(data(), world({ session: { decide: 'signed-out' } }))
    await start(container)
    expect(container.querySelector('[data-deck]')).toBeTruthy()
    expect(container.querySelector('[data-banner="signed-out"]')).toBeTruthy()
  })
})

describe('swiping (PRD §4.4, AC 10)', () => {
  const motion = (reduce: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({
    matches: reduce && q.includes('prefers-reduced-motion'), media: q, addEventListener() {}, removeEventListener() {},
  }))
  const drag = async (card: HTMLElement, dx: number, end = true) => {
    await act(async () => { fireEvent.pointerDown(card, { clientX: 200, pointerId: 1 }) })
    await act(async () => { fireEvent.pointerMove(card, { clientX: 200 + dx, pointerId: 1 }) })
    if (end) await act(async () => { fireEvent.pointerUp(card, { clientX: 200 + dx, pointerId: 1 }) })
  }

  it('a left swipe is Later; a right swipe opens the confirm and sends nothing', async () => {
    motion(false)
    const w = world()
    const { container } = await mount(data([BRIEF_OK, FAILED]), w)
    await start(container)
    const card = () => container.querySelector<HTMLElement>('[data-deck-card]')!
    await drag(card(), -200)
    expect(currentId(container)).toBe('SHOP-8')
    await vi.waitFor(() => expect(container.querySelector('[data-deck-current] [data-act-open="retry"]')).toBeTruthy())
    await drag(card(), 200)
    expect(container.querySelector('[data-deck-current] [data-act-confirm="retry"]')).toBeTruthy()
    expect(w.writes()).toEqual([])
  })

  it('the card follows the drag, but not with reduced motion', async () => {
    motion(false)
    const moving = await mount(data([FAILED]))
    await start(moving.container)
    const card = moving.container.querySelector<HTMLElement>('[data-deck-card]')!
    await drag(card, 60, false)
    expect(card.style.transform).toContain('translateX(60px)')
    moving.unmount()
    motion(true)
    const still = await mount(data([FAILED]))
    await start(still.container)
    expect(still.container.querySelector('[data-deck]')?.getAttribute('data-motion')).toBe('reduce')
    const card2 = still.container.querySelector<HTMLElement>('[data-deck-card]')!
    await drag(card2, 60, false)
    expect(card2.style.transform).toBe('')
  })
})

describe('the deck\'s step, header and Undo, from review', () => {
  const parked: Item = {
    ...SAMPLE.items[0], key: 'SHOP-78', title: 'Pick the cache', state: 'running', run: 'waiting', app: 'shop', updatedAt: null,
    plain: { text: 'Waiting for the owner', who: 'owner' }, progress: { percent: 50, step: 'build' },
  }

  it('→ on a question card puts focus in the first answer box and sends nothing', async () => {
    const w = world({ status: k => (k === 'SHOP-20' ? json(parkedOf(k)) : null) })
    const { container } = await mount(data([need(QUESTION)]), w)
    await start(container)
    await vi.waitFor(() => expect(container.querySelector('[data-deck-current] [data-answer-box] textarea')).toBeTruthy())
    await key(deckOf(container), 'ArrowRight')
    expect(document.activeElement).toBe(container.querySelector('[data-deck-current] [data-answer-box] textarea'))
    expect(container.querySelector('[data-deck-note]')).toBeNull()
    expect(w.writes()).toEqual([])
  })

  it('→ on a raised card with no plan drafted opens Close with its reason picker and sends nothing', async () => {
    const w = world()
    const { container } = await mount(data([need(RAISED)]), w)
    await start(container)
    await vi.waitFor(() => expect(container.querySelector('[data-deck-current] [data-act-open="close"]')).toBeTruthy())
    await key(deckOf(container), 'ArrowRight')
    expect(container.querySelector('[data-deck-current] [data-act-confirm="close"] [data-reason]')).toBeTruthy()
    expect(w.writes()).toEqual([])
  })

  it('→ again with the confirm open goes back into it, with no note', async () => {
    const { container } = await mount(data([FAILED]))
    await start(container)
    await vi.waitFor(() => expect(container.querySelector('[data-deck-current] [data-act-open="retry"]')).toBeTruthy())
    await key(deckOf(container), 'ArrowRight')
    deckOf(container).focus()
    await key(deckOf(container), 'ArrowRight')
    expect(document.activeElement).toBe(container.querySelector('[data-deck-current] [data-act-confirm="retry"]'))
    expect(container.querySelector('[data-deck-note]')).toBeNull()
  })

  it('Escape with a confirm open closes the confirm first, wherever focus is, then the deck', async () => {
    const { container } = await mount(data([FAILED]))
    await start(container)
    await vi.waitFor(() => expect(container.querySelector('[data-deck-current] [data-act-open="retry"]')).toBeTruthy())
    await key(deckOf(container), 'ArrowRight')
    deckOf(container).focus()
    await key(deckOf(container), 'Escape')
    expect(container.querySelector('[data-act-confirm]')).toBeNull()
    expect(container.querySelector('[data-deck]')).toBeTruthy()
    await key(document.activeElement!, 'Escape')
    expect(container.querySelector('[data-deck]')).toBeNull()
  })

  it('a request with no row whose own read waits on an answer: → goes to its answer box', async () => {
    const w = world({ status: k => (k === 'SHOP-78' ? json(parkedOf(k)) : null) })
    const { container } = await mount(data([], [parked]), w)
    await start(container)
    await vi.waitFor(() => expect(container.querySelector('[data-deck-current] [data-answer-box] textarea')).toBeTruthy())
    await key(deckOf(container), 'ArrowRight')
    expect(document.activeElement).toBe(container.querySelector('[data-deck-current] [data-answer-box] textarea'))
    expect(container.querySelector('[data-deck-note]')).toBeNull()
  })

  it('a request with a brief and a blocked row is one card; → opens the typed key', async () => {
    const blocked = need({ ...BLOCKED, key: 'SHOP-26' })
    const w = world()
    const { container } = await mount(data([BRIEF_OK, blocked]), w)
    await start(container)
    expect(container.querySelector('[data-deck-position]')?.textContent).toBe('1 / 1')
    await vi.waitFor(() => expect(container.querySelector('[data-deck-current] [data-confirm="accept"]')).toBeTruthy())
    await key(deckOf(container), 'ArrowRight')
    expect(document.activeElement).toBe(container.querySelector('[data-deck-current] [data-confirm="accept"]'))
    expect(w.writes()).toEqual([])
  })

  it('a request with a brief and a failed row is one card, led by its first row', async () => {
    const failedToo = need({ ...FAILED_RUN_NO_CHANGE, key: 'SHOP-26', id: 'failed-run:SHOP-26' })
    const w = world()
    const { container } = await mount(data([BRIEF_OK, failedToo]), w)
    await start(container)
    expect(container.querySelector('[data-deck-position]')?.textContent).toBe('1 / 1')
    expect(container.querySelector('[data-deck-state]')?.textContent).toBe('Waiting on you')
    await vi.waitFor(() => expect(container.querySelector('[data-deck-current] [data-confirm="accept"]')).toBeTruthy())
    await key(deckOf(container), 'ArrowRight')
    expect(document.activeElement).toBe(container.querySelector('[data-deck-current] [data-confirm="accept"]'))
    expect(w.writes()).toEqual([])
  })

  it('if the read fails, a decision card shows the command to copy', async () => {
    const w = world({ status: () => json({ error: 'internal' }, 500) })
    const { container } = await mount(data([BRIEF_OK]), w)
    await start(container)
    await vi.waitFor(() => expect(container.querySelector('[data-deck-current]')?.textContent).toContain('Could not read this request now'))
    expect(container.querySelector('[data-deck-current]')?.textContent).toContain('factory accept SHOP-26')
  })

  it('a failed request with no row says Failed', async () => {
    const failed: Item = { ...parked, key: 'SHOP-79', state: 'failed', run: 'failed' }
    const { container } = await mount(data([], [failed]))
    await start(container)
    expect(currentId(container)).toBe('SHOP-79')
    expect(container.querySelector('[data-deck-state]')?.textContent).toBe('Failed')
  })

  it('Undo passes over a card left for later that was handled since, and is off when none is left', async () => {
    const w = world()
    const { container, rerender } = render(<DecideContext value={w.api}><Home d={data()} now={NOW} fetcher={w.fetcher} /></DecideContext>)
    await act(async () => {})
    await start(container)
    await click(container.querySelector('[data-deck-later]'))
    await click(container.querySelector('[data-deck-later]'))
    expect(currentId(container)).toBe('SHOP-54')
    // SHOP-8, the last one left for later, was retried elsewhere.
    rerender(<DecideContext value={w.api}><Home d={data([BRIEF_OK, TRIAGE])} now={NOW} fetcher={w.fetcher} /></DecideContext>)
    await act(async () => {})
    await click(container.querySelector('[data-deck-undo]'))
    expect(currentId(container)).toBe('SHOP-26')
    expect(container.querySelector<HTMLButtonElement>('[data-deck-undo]')?.disabled).toBe(true)
  })

  it('each card and the end are read out in a live region', async () => {
    const { container } = await mount(data([BRIEF_OK, FAILED]))
    await start(container)
    const live = () => container.querySelector('[data-deck-live]')
    expect(live()?.getAttribute('aria-live')).toBe('polite')
    expect(live()?.textContent).toMatch(/^1 of 2: .+ SHOP-26$/)
    await click(container.querySelector('[data-deck-later]'))
    expect(live()?.textContent).toMatch(/^2 of 2: .+ SHOP-8$/)
    await click(container.querySelector('[data-deck-later]'))
    expect(live()?.textContent).toBe('All caught up: 0 handled, 2 left for later')
  })

  it('closing the deck hands focus back to the list', async () => {
    const { container } = await mount(data())
    await start(container)
    await key(deckOf(container), 'Escape')
    expect(container.querySelector('[data-deck]')).toBeNull()
    expect(document.activeElement).toBe(container.querySelector('[data-deck-start]'))
  })

  it('another app\'s Inbox drops the deck taken in the last one', async () => {
    const w = world()
    const { container, rerender } = render(<DecideContext value={w.api}><Home d={data()} now={NOW} fetcher={w.fetcher} app="shop" /></DecideContext>)
    await act(async () => {})
    await start(container)
    expect(container.querySelector('[data-deck]')).toBeTruthy()
    rerender(<DecideContext value={w.api}><Home d={data([])} now={NOW} fetcher={w.fetcher} app="blog" /></DecideContext>)
    await act(async () => {})
    expect(container.querySelector('[data-deck]')).toBeNull()
    expect(container.querySelector('[data-deck-end]')).toBeNull()
  })
})

describe('swiping, from review', () => {
  const press = async (card: HTMLElement, dx: number, end: 'up' | 'cancel') => {
    await act(async () => { fireEvent.pointerDown(card, { clientX: 200, pointerId: 1 }) })
    await act(async () => { fireEvent.pointerMove(card, { clientX: 200 + dx, pointerId: 1 }) })
    await act(async () => { (end === 'up' ? fireEvent.pointerUp : fireEvent.pointerCancel)(card, { clientX: 200 + dx, pointerId: 1 }) })
  }

  it('a cancelled pointer drops the drag and does nothing', async () => {
    const { container } = await mount(data([BRIEF_OK, FAILED]))
    await start(container)
    await press(container.querySelector<HTMLElement>('[data-deck-card]')!, -200, 'cancel')
    expect(currentId(container)).toBe('SHOP-26')
    expect(container.querySelector<HTMLElement>('[data-deck-card]')!.style.transform).toBe('')
  })

  it('selecting text on the card is not a swipe', async () => {
    const { container } = await mount(data([BRIEF_OK, FAILED]))
    await start(container)
    vi.spyOn(window, 'getSelection').mockReturnValue({ isCollapsed: false } as Selection)
    await press(container.querySelector<HTMLElement>('[data-deck-card]')!, -200, 'up')
    expect(currentId(container)).toBe('SHOP-26')
    vi.restoreAllMocks()
  })
})

describe('Cancel on a failed run in the Inbox pane', () => {
  it('after the factory takes it, needs-you drops the row and it leaves the Inbox, as a cancelled brief does', async () => {
    const sent: string[] = []
    // The item's own read: failed, then cancelled once the factory took the cancel.
    const w = world({ status: key => json({ ...GH101, item: { ...GH101.item, key, state: sent.length ? 'cancelled' : 'failed' } }) })
    const deciding = async (url: string, init?: RequestInit) => {
      if (url === '/_console/decide') { sent.push(String(init?.body)); return json({ key: 'SHOP-9', state: 'cancelled' }) }
      return w.fetcher(url, init)
    }
    const merged = need(FAILED_RUN_PR_MERGED)
    function Live() {
      const [d, setD] = useState(data([merged, TRIAGE]))
      // The re-read after the cancel: needs-you no longer lists SHOP-9.
      const reread = async () => { setD(data([TRIAGE])) }
      return <DecideContext value={{ ...w.api, fetcher: deciding }}><Home d={d} now={NOW} fetcher={deciding} reread={reread} /></DecideContext>
    }
    const { container } = render(<Live />)
    await act(async () => {})
    // (History page 1 has a done SHOP-9 of its own: the failed row is the one with the needs-you kind.)
    expect(container.querySelector('[data-row="SHOP-9"][data-need="failed-run"]')).toBeTruthy()
    await click(container.querySelector('[data-row="SHOP-9"][data-need="failed-run"]'))
    await vi.waitFor(() => expect(container.querySelector('[data-act-open="cancel"]')).toBeTruthy())
    await click(container.querySelector('[data-act-open="cancel"]'))
    await click(container.querySelector('[data-act-confirm="cancel"] [data-reason="not-worth-it"]'))
    await click(container.querySelector('[data-act-send="cancel"]'))
    expect(sent.map(b => JSON.parse(b) as { action: string; input: unknown })).toEqual([
      expect.objectContaining({ action: 'cancel', input: { key: 'SHOP-9', reason: 'not-worth-it' } }),
    ])
    await vi.waitFor(() => expect(container.querySelector('[data-row="SHOP-9"][data-need="failed-run"]')).toBeNull())
    expect(container.querySelector(`[data-row="${TRIAGE.key}"][data-need="failed-triage"]`)).toBeTruthy()
    // The pane closes with it, as for a cancelled brief.
    expect(container.querySelector('[data-panel="SHOP-9"]')).toBeNull()
  })
})

describe('the deck signed out', () => {
  it('a failed card says "Sign in to act" once, with Retry and Cancel as commands', async () => {
    const w = world({ session: { decide: 'signed-out', decisions: 'on' }, whoami: { viewer: 'signed-out' } })
    const { container } = await mount(data([need(FAILED_RUN_PR_MERGED)]), w)
    await start(container)
    await vi.waitFor(() => expect(container.querySelector('[data-deck-current] [data-why-commands]')).toBeTruthy())
    expect([...container.querySelectorAll('[data-deck-current] [data-why-text]')].map(x => x.textContent)).toEqual(['Sign in to act'])
    expect([...container.querySelectorAll('[data-deck-current] [data-why-commands] code')].map(x => x.textContent)).toEqual(['factory cancel SHOP-9', 'factory retry SHOP-9'])
  })
})
