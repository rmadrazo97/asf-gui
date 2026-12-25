// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NeedsYouRow } from '../../api.ts'
import { SAMPLE, type ConsoleData, type Item } from '../../data.ts'
import { DecideContext, type ConsoleSession, type DecideApi } from '../../decide.ts'
import { BARE_ROWS, BLOCKED, FAILED_RUN_NO_CHANGE, FAILED_TRIAGE, HISTORY_PAGE, KILL_OUT, RAISED, RETRY_OUT, WHOAMI_OWNER } from '../../fixtures/v1-inbox.ts'
import { toNeed } from '../../live.ts'
import { Home } from '../Inbox.tsx'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const NOW = Date.parse('2026-12-17T12:00:00.000Z')
const ON: ConsoleSession = { decide: 'signed-in', decisions: 'on', expiresAt: '2026-12-17T20:00:00.000Z' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const never = () => new Promise<Response>(() => {})
const need = (r: unknown) => toNeed(r as NeedsYouRow)
const failedRun = (key: string) => need({ ...FAILED_RUN_NO_CHANGE, key, id: `failed-run:${key}` })
const working: Item = {
  ...SAMPLE.items[0], key: 'SHOP-70', title: 'Index the catalogue', state: 'running', run: 'running', app: 'shop', updatedAt: null,
  plain: { text: 'Building the change', who: 'factory' }, progress: { percent: 50, step: 'build' },
}
const data = (needs = [need(FAILED_RUN_NO_CHANGE), need(FAILED_TRIAGE), need(BLOCKED), need(RAISED), need(BARE_ROWS[0])], items: Item[] = [working]): ConsoleData =>
  ({ ...SAMPLE, items, needs, merged: null })

/** A console with a signed-in owner; `act` answers each /_console/act call. */
function world(opts: { session?: ConsoleSession; whoami?: unknown; act?: (body: { action: string; input: { key: string } }) => Promise<Response> } = {}) {
  const calls: string[] = []
  const fetcher = async (url: string, init?: RequestInit) => {
    calls.push(`${url} ${String(init?.body ?? '')}`)
    if (url === '/_console/whoami') return json(opts.whoami ?? { viewer: 'signed-in', whoami: WHOAMI_OWNER })
    if (url === '/_console/act') return (opts.act ?? (async () => json(RETRY_OUT)))(JSON.parse(String(init?.body)))
    if (url === '/v1/history') return json(HISTORY_PAGE)
    return never()
  }
  const api: DecideApi = { session: opts.session ?? ON, fetcher, load: () => {}, reload: async () => {} }
  return { fetcher, api, calls, acts: () => calls.filter(c => c.startsWith('/_console/act')) }
}

const box = (c: HTMLElement, key: string) => c.querySelector<HTMLInputElement>(`input[data-select="${key}"]`)
const pick = async (c: HTMLElement, ...keys: string[]) => { for (const k of keys) await act(async () => { fireEvent.click(box(c, k)!) }) }
const click = async (el: Element | null) => { await act(async () => { fireEvent.click(el!) }) }

async function mount(d: ConsoleData, w = world(), props: { viewOnly?: boolean; reread?: () => Promise<void> } = {}) {
  const view = render(<DecideContext value={w.api}><Home d={d} now={NOW} fetcher={w.fetcher} {...props} /></DecideContext>)
  await act(async () => {})
  await vi.waitFor(() => expect(view.container.querySelector('input[data-select]')).toBeTruthy())
  return view
}

describe('the selection bar (PRD §4.2, AC 9)', () => {
  it('rows get a checkbox beside the title, which stays the one button; checking does not open the row', async () => {
    const { container } = await mount(data())
    const row = container.querySelector<HTMLElement>('[data-row="SHOP-8"]')!
    expect(row.querySelectorAll('button')).toHaveLength(1)
    expect(box(container, 'SHOP-8')?.getAttribute('aria-label')).toBe('Select SHOP-8')
    await pick(container, 'SHOP-8')
    expect(container.querySelector('[data-panel]')).toBeNull()
    expect(container.querySelector('[data-selection-lead]')?.textContent).toBe('1 selected')
  })

  it('remote and signed-out viewers get no checkboxes and no bar', async () => {
    for (const [w, remote] of [[world({ session: { decide: 'signed-out' } }), false], [world(), true]] as const) {
      const { container, unmount } = render(<DecideContext value={w.api}><Home d={data()} now={NOW} fetcher={w.fetcher} viewOnly={remote} /></DecideContext>)
      await act(async () => {})
      expect(container.querySelector('[data-row="SHOP-8"]')).toBeTruthy()
      expect(container.querySelector('input[data-select]')).toBeNull()
      unmount()
    }
  })

  it('offers only run control valid for every row: Retry for two failed rows, Stop for blocked and working, never a decision', async () => {
    const { container } = await mount(data())
    await pick(container, 'SHOP-8', 'SHOP-54')
    expect([...container.querySelectorAll('[data-bulk-open]')].map(b => b.getAttribute('data-bulk-open'))).toEqual(['retry'])
    await click(container.querySelector('[data-selection-clear]'))
    await pick(container, 'SHOP-40', 'SHOP-70')
    expect([...container.querySelectorAll('[data-bulk-open]')].map(b => b.getAttribute('data-bulk-open'))).toEqual(['kill'])
    await click(container.querySelector('[data-selection-clear]'))
    await pick(container, 'SHOP-30')
    expect([...container.querySelectorAll('[data-bulk-open]')].map(b => b.getAttribute('data-bulk-open'))).toEqual(['close'])
    await click(container.querySelector('[data-selection-clear]'))
    // A brief takes no run control: the bar says so, with no button.
    await pick(container, 'SHOP-26')
    expect(container.querySelector('[data-bulk-open]')).toBeNull()
    expect(container.querySelector('[data-bulk-why] [data-why-text]')?.textContent).toMatch(/No one action fits every selected row/)
  })

  it('a mixed selection offers nothing and says why in one line', async () => {
    const { container } = await mount(data())
    await pick(container, 'SHOP-8', 'SHOP-40')
    expect(container.querySelector('[data-bulk-open]')).toBeNull()
    expect(container.querySelector('[data-bulk-why]')?.textContent).toContain('Retry is for failed rows, Close for agent-raised ones, Stop for rows with a run')
  })

  it('a Build-level gate is the reason line, never a disabled button', async () => {
    const w = world({ whoami: { viewer: 'signed-in', whoami: { ...WHOAMI_OWNER, login: 'example-proposer', level: 'propose', owner: false, canDecide: false, canAct: false } } })
    const { container } = await mount(data(), w)
    await pick(container, 'SHOP-8')
    expect(container.querySelector('[data-bulk-open]')).toBeNull()
    expect(container.querySelector('[data-bulk-why] [data-why-text]')?.textContent).toBe('Needs Build level')
  })

  it('is capped at 20: the other boxes are disabled once 20 are picked', async () => {
    const keys = Array.from({ length: 21 }, (_, i) => `SHOP-${100 + i}`)
    const { container } = await mount(data(keys.map(failedRun), []))
    await pick(container, ...keys.slice(0, 20))
    expect(container.querySelector('[data-selection-lead]')?.textContent).toBe('20 selected (20 at most)')
    expect(box(container, keys[20])?.disabled).toBe(true)
    expect(box(container, keys[0])?.disabled).toBe(false)
  })

  it('Stop asks first and lists the keys; Escape closes only the confirm', async () => {
    const w = world({ act: async () => json(KILL_OUT) })
    const { container } = await mount(data(), w)
    await pick(container, 'SHOP-40', 'SHOP-70')
    await click(container.querySelector('[data-bulk-open="kill"]'))
    const confirm = container.querySelector<HTMLElement>('[data-bulk-confirm="kill"]')!
    expect(confirm.textContent).toContain('Stop these 2 runs?')
    expect([...confirm.querySelectorAll('[data-bulk-keys] span')].map(s => s.textContent)).toEqual(['SHOP-40', 'SHOP-70'])
    expect(w.acts()).toEqual([])
    await act(async () => { fireEvent.keyDown(confirm, { key: 'Escape' }) })
    expect(container.querySelector('[data-bulk-confirm]')).toBeNull()
    expect(container.querySelector('[data-selection-lead]')?.textContent).toBe('2 selected')
  })

  it('Stop sends one kill per key, in order, after the confirm', async () => {
    const w = world({ act: async () => json(KILL_OUT) })
    const { container } = await mount(data(), w)
    await pick(container, 'SHOP-40', 'SHOP-70')
    await click(container.querySelector('[data-bulk-open="kill"]'))
    await click(container.querySelector('[data-bulk-send="kill"]'))
    await vi.waitFor(() => expect(container.querySelector('[data-bulk-note]')?.textContent).toBe('2 done'))
    expect(w.acts().map(c => JSON.parse(c.slice('/_console/act '.length)))).toEqual([
      { action: 'kill', input: { key: 'SHOP-40' } }, { action: 'kill', input: { key: 'SHOP-70' } },
    ])
  })

  it('while a bulk action sends, Catch up waits and the bar stays', async () => {
    let release = () => {}
    const w = world({ act: () => new Promise<Response>(res => { release = () => res(json(RETRY_OUT)) }) })
    const { container, rerender } = await mount(data(), w)
    await pick(container, 'SHOP-8')
    await click(container.querySelector('[data-bulk-open="retry"]'))
    await click(container.querySelector('[data-bulk-send="retry"]'))
    expect(container.querySelector<HTMLButtonElement>('[data-deck-start]')?.disabled).toBe(true)
    // A read on the way drops the row from the groups: the bar keeps showing the progress.
    rerender(<DecideContext value={w.api}><Home d={data([need(FAILED_TRIAGE), need(BARE_ROWS[0])])} now={NOW} fetcher={w.fetcher} /></DecideContext>)
    await act(async () => {})
    expect(container.querySelector('[data-bulk]')?.textContent).toContain('0 of 1 done')
    await act(async () => { release() })
    await vi.waitFor(() => expect(container.querySelector<HTMLButtonElement>('[data-deck-start]')?.disabled).toBe(false))
  })

  it('Close takes one reason for all, and sends nothing until one is picked', async () => {
    const raised2 = need({ ...RAISED, key: 'SHOP-31', id: 'raised:SHOP-31' })
    const w = world({ act: async b => json({ key: b.input.key, state: 'cancelled', reason: 'duplicate' }) })
    const { container } = await mount(data([need(RAISED), raised2], []), w)
    await pick(container, 'SHOP-30', 'SHOP-31')
    await click(container.querySelector('[data-bulk-open="close"]'))
    expect(container.querySelector<HTMLButtonElement>('[data-bulk-send="close"]')?.disabled).toBe(true)
    await click(container.querySelector('[data-bulk-confirm] [data-reason="duplicate"]'))
    await click(container.querySelector('[data-bulk-send="close"]'))
    await vi.waitFor(() => expect(w.acts()).toHaveLength(2))
    expect(w.acts()).toEqual([
      '/_console/act {"action":"close","input":{"key":"SHOP-30","reason":"duplicate"}}',
      '/_console/act {"action":"close","input":{"key":"SHOP-31","reason":"duplicate"}}',
    ])
  })

  it('sends one at a time with "1 of 2 done", ends "1 done, 1 refused", and keeps the refused row selected with the factory\'s message', async () => {
    const answers: ((r: Response) => void)[] = []
    const w = world({ act: () => new Promise<Response>(r => { answers.push(r) }) })
    let land!: () => void
    const reread = vi.fn(() => new Promise<void>(r => { land = r }))
    const { container } = await mount(data(), w, { reread })
    await pick(container, 'SHOP-8', 'SHOP-54')
    await click(container.querySelector('[data-bulk-open="retry"]'))
    expect(container.querySelector('[data-bulk-confirm="retry"]')?.textContent).toContain('Retry these 2 requests?')
    await click(container.querySelector('[data-bulk-send="retry"]'))
    // The second call waits for the first.
    expect(w.acts()).toEqual(['/_console/act {"action":"retry","input":{"key":"SHOP-8"}}'])
    expect(container.querySelector('[data-selection-busy]')?.textContent).toBe('0 of 2 done')
    await act(async () => { answers[0](json(RETRY_OUT)) })
    await vi.waitFor(() => expect(w.acts()).toHaveLength(2))
    expect(w.acts()[1]).toBe('/_console/act {"action":"retry","input":{"key":"SHOP-54"}}')
    expect(container.querySelector('[data-selection-busy]')?.textContent).toBe('1 of 2 done')
    const message = 'SHOP-54 has a run in flight: <b>wait</b> for it'
    await act(async () => { answers[1](json({ error: { code: 'refused', message } }, 409)) })
    // Both rows are pending until the reads after it land.
    await vi.waitFor(() => expect(reread).toHaveBeenCalledTimes(1))
    expect(container.querySelector('[data-row="SHOP-8"]')?.getAttribute('data-pending')).toBe('true')
    await act(async () => { land() })
    await vi.waitFor(() => expect(container.querySelector('[data-bulk-note]')?.textContent).toBe('1 done, 1 refused'))
    expect(box(container, 'SHOP-8')?.checked).toBe(false)
    expect(box(container, 'SHOP-54')?.checked).toBe(true)
    // The factory's message, unchanged and as text.
    expect(container.querySelector('[data-row="SHOP-54"] [data-row-refused]')?.textContent).toBe(message)
    expect(container.querySelector('[data-row="SHOP-54"] b')).toBeNull()
    expect(container.querySelector('[data-selection-lead]')?.textContent).toBe('1 selected')
  })
})

describe('the selection bar when the sign-in ends on the way', () => {
  it('stops at the 401, and keeps the row it never sent selected', async () => {
    const w = world({ act: async () => json({ error: { code: 'signed-out', message: 'Sign in again' } }, 401) })
    const { container } = await mount(data(), w)
    await pick(container, 'SHOP-8', 'SHOP-54')
    await click(container.querySelector('[data-bulk-open="retry"]'))
    await click(container.querySelector('[data-bulk-send="retry"]'))
    await vi.waitFor(() => expect(container.querySelector('[data-bulk-note]')?.textContent).toBe('0 done, 1 refused, 1 not sent'))
    expect(w.acts()).toHaveLength(1)
    expect(box(container, 'SHOP-8')?.checked).toBe(true)
    expect(box(container, 'SHOP-54')?.checked).toBe(true)
  })
})

describe('keyboard in the list (PRD §4.2, AC 10)', () => {
  const titles = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>('li[data-row] [data-title]')]
  const key = async (el: Element, k: string, extra: Record<string, boolean> = {}) => { await act(async () => { fireEvent.keyDown(el, { key: k, ...extra }) }) }

  it('j and k move between rows, x selects, Enter opens, Escape closes the pane', async () => {
    const { container } = await mount(data())
    const t = titles(container)
    t[0].focus()
    await key(t[0], 'j')
    expect(document.activeElement).toBe(t[1])
    await key(t[1], 'j')
    expect(document.activeElement).toBe(t[2])
    await key(t[2], 'k')
    expect(document.activeElement).toBe(t[1])
    const rowKey = t[1].closest('[data-row]')!.getAttribute('data-row')!
    await key(t[1], 'x')
    expect(box(container, rowKey)?.checked).toBe(true)
    await key(t[1], 'x')
    expect(box(container, rowKey)?.checked).toBe(false)
    // Enter on the title opens it by itself (a button); on the row's checkbox, Enter opens the row too.
    const cb = box(container, rowKey)!
    cb.focus()
    await key(cb, 'Enter')
    expect(container.querySelector(`[data-panel="${rowKey}"]`)).toBeTruthy()
    t[1].focus()
    await key(t[1], 'Escape')
    expect(container.querySelector('[data-panel]')).toBeNull()
  })

  it('is ignored with a modifier, in the search box, and outside the list', async () => {
    const { container } = await mount(data())
    const t = titles(container)
    t[0].focus()
    await key(t[0], 'j', { ctrlKey: true })
    await key(t[0], 'j', { metaKey: true })
    await key(t[0], 'x', { altKey: true })
    expect(document.activeElement).toBe(t[0])
    expect(container.querySelector('input[data-select]:checked')).toBeNull()
    const search = container.querySelector<HTMLInputElement>('input[type="search"]')!
    search.focus()
    await key(search, 'j')
    expect(document.activeElement).toBe(search)
    await key(t[0], 'j', { shiftKey: true })
    expect(document.activeElement).toBe(search)
  })

  it('is ignored in a text box or a dialog inside the list', async () => {
    const { container } = await mount(data())
    const row = container.querySelector<HTMLElement>('li[data-row="SHOP-8"]')!
    const text = document.createElement('input')
    const area = document.createElement('textarea')
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    const inDialog = document.createElement('button')
    dialog.append(inDialog)
    row.append(text, area, dialog)
    for (const el of [text, area, inDialog]) {
      el.focus()
      await key(el, 'j')
      await key(el, 'x')
      expect(document.activeElement).toBe(el)
      expect(box(container, 'SHOP-8')?.checked).toBe(false)
    }
    text.remove(); area.remove(); dialog.remove()
  })

  it('Escape with the bar\'s confirm open closes it before the pane, and focus goes back to its button', async () => {
    const { container } = await mount(data())
    await pick(container, 'SHOP-8')
    const t = titles(container)[0]
    await click(t)
    expect(container.querySelector('[data-panel]')).toBeTruthy()
    await click(container.querySelector('[data-bulk-open="retry"]'))
    expect(container.querySelector('[data-bulk-confirm]')).toBeTruthy()
    t.focus()
    await key(t, 'Escape')
    expect(container.querySelector('[data-bulk-confirm]')).toBeNull()
    expect(container.querySelector('[data-panel]')).toBeTruthy()
    expect(document.activeElement).toBe(container.querySelector('[data-bulk-open="retry"]'))
  })
})

describe('the header strip (the mock)', () => {
  it('greets the signed-in person by login, and Select all picks every row shown that can be picked, then clears them', async () => {
    const { container } = await mount(data())
    expect(container.querySelector('[data-inbox-top] h1')?.textContent).toMatch(/^Good (morning|afternoon|evening), example-owner$/)
    const all = container.querySelector('[data-select-all]')!
    expect(all.textContent).toBe('Select all')
    await click(all)
    expect(container.querySelector('[data-selection-lead]')?.textContent).toBe('6 selected')
    expect(all.textContent).toBe('Clear (6)')
    await click(all)
    expect(container.querySelector('[data-selection-lead]')).toBeNull()
    // With a filter on, only that group's rows.
    await click(container.querySelector('[data-filter="failed"]'))
    await click(container.querySelector('[data-select-all]'))
    expect([...container.querySelectorAll<HTMLInputElement>('input[data-select]')].filter(b => b.checked).map(b => b.getAttribute('data-select'))).toEqual(['SHOP-8', 'SHOP-54'])
  })

  it('has no Select all and a neutral title for a signed-out viewer', async () => {
    const w = world({ session: { decide: 'signed-out' } })
    const { container } = render(<DecideContext value={w.api}><Home d={data()} now={NOW} fetcher={w.fetcher} /></DecideContext>)
    await act(async () => {})
    expect(container.querySelector('[data-inbox-top] h1')?.textContent).toBe('Inbox')
    expect(container.querySelector('[data-select-all]')).toBeNull()
    expect(container.querySelector('[data-deck-head]')?.textContent).toMatch(/^Catch up\d+$/)
  })
})
