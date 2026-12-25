// @vitest-environment jsdom
// An action whose answer was lost: it may have been taken, so the page says that, reads again, and offers the same button
// again only after a good read of the item that came later. Made-up names only.
import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppCard } from './apps/model.ts'
import { ACCESS_ENDED, DecideContext, sendAct, sendDecision, type DecideApi } from './decide.ts'
import { FAILED_RUN_NO_CHANGE, WHOAMI_OWNER } from './fixtures/v1-inbox.ts'
import type { ItemDetail } from './live.ts'
import { toViewer } from './viewer.ts'
import { FactoryRead, LOST, LostAnswers, readAt, useLostAnswer, type LostMap } from './useLostAnswer.ts'
import { DecisionPanel } from './components/DecisionPanel.tsx'
import { RunControl } from './components/inbox/RunControl.tsx'
import { BulkBar } from './components/inbox/BulkBar.tsx'
import { NewRequestDialog } from './components/shell/NewRequestDialog.tsx'
import { PauseControl } from './components/shell/PauseControl.tsx'
import { toInboxGroups, type BulkResult } from './inbox.ts'
import { toNeed } from './live.ts'

afterEach(cleanup)

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const OWNER = toViewer({ decide: 'signed-in', decisions: 'on' }, { viewer: 'signed-in', whoami: WHOAMI_OWNER }, false)
const BRIEF = { title: 'Round totals', intent: 'Round half up.', acceptance: ['10.005 shows 10.01'], questions: [], version: 1, status: 'draft', sha256: 'a'.repeat(64), acceptable: true }
const SHOP: AppCard = {
  id: 'shop', repo: 'example/shop', color: 'slate', related: [], state: 'idle',
  counts: { forYou: null, running: 0, done7d: null, failed: null }, doneFloor: false, live: { kind: 'quiet', text: '' }, changedAt: null,
}
const drop = async (): Promise<Response> => { throw new TypeError('network connection was lost') }
const maybe = async (f: () => Promise<Response>) => { const r = await sendAct(f, 'retry', { key: 'SHOP-1' }); return !r.ok && r.maybe === true }

describe('which answers were lost', () => {
  it('a dropped connection, a timeout, a gateway page, an unreadable 200 and a 502 with a code of its own', async () => {
    expect(await maybe(drop)).toBe(true)
    expect(await maybe(async () => { throw new DOMException('timed out', 'TimeoutError') })).toBe(true)
    expect(await maybe(async () => json({ error: 'x' }, 504))).toBe(true)
    expect(await maybe(async () => new Response('<html>Bad gateway</html>', { status: 502 }))).toBe(true)
    expect(await maybe(async () => new Response('error code: 524', { status: 524 }))).toBe(true)
    expect(await maybe(async () => new Response('<html>Log in</html>'))).toBe(true)
    expect(await maybe(async () => json({ error: 'no answer came back', code: 'outcome-unknown' }, 502))).toBe(true)
  })

  it('never a refusal, an ended sign-in, an unavailable factory, or the 502 with no code', async () => {
    for (const [body, status] of [[{ error: 'no' }, 422], [{ error: 'sign in again' }, 401], [{ error: 'x', code: 'not-owner' }, 403], [{ error: { code: 'unavailable' } }, 503],
      [{ error: 'factory unreachable' }, 502], [{ error: { code: 'internal', message: 'x' } }, 500]] as const) expect(await maybe(async () => json(body, status))).toBe(false)
  })

  it('an action gives up waiting: its request carries a time limit', async () => {
    const f = vi.fn(async (_url: string, _init?: RequestInit) => json({}))
    await sendDecision(f, 'accept', {}, null)
    expect(f.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal)
  })
})

describe("Cloudflare's own sign-in ended", () => {
  // The browser's answer to a redirect that is not followed.
  const login = async () => Object.defineProperty(new Response(null), 'type', { value: 'opaqueredirect' })

  it('probably not sent: said so, with what to do, and never as a lost answer', async () => {
    const f = vi.fn(async (_url: string, _init?: RequestInit) => login())
    expect(await sendAct(f, 'retry', { key: 'SHOP-1' })).toEqual({ ok: false, status: 0, message: ACCESS_ENDED, unsent: true })
    expect(f.mock.calls[0][1]?.redirect).toBe('manual')
    expect(ACCESS_ENDED).toMatch(/^This was probably not sent: .*Reload the page to sign in again, then check before you send it again\.$/)
  })

  it('a bulk action stops there: that row says why, and every row left was not sent', async () => {
    const api: DecideApi = { session: { decide: 'signed-in', decisions: 'on' }, fetcher: login, load: () => {}, reload: async () => {} }
    const rows = ['SHOP-1', 'SHOP-2'].map(key => toInboxGroups({ items: [], merged: null, needs: [toNeed({ ...FAILED_RUN_NO_CHANGE, key } as never)] }, null).failed)
    const onFinished = vi.fn<(r: BulkResult) => Promise<void>>(async () => {})
    const { container: c } = render(<DecideContext value={api}><BulkBar rows={rows} viewer={OWNER} now={Date.now()} note={null} onClear={() => {}} onFinished={onFinished} /></DecideContext>)
    fireEvent.click(c.querySelector('[data-bulk-open="retry"]')!)
    await act(async () => { fireEvent.click(document.querySelector('[data-bulk-send="retry"]')!) })
    expect(onFinished.mock.calls[0][0]).toEqual({ done: [], refused: {}, unknown: {}, left: ['SHOP-1', 'SHOP-2'], why: ACCESS_ENDED })
  })
})

describe('useLostAnswer', () => {
  it('holds while it reads, and after a read that failed, until a good read that came later', async () => {
    let end = () => {}
    const old = Date.now() - 1000
    const { result, rerender } = renderHook(({ at }: { at: number | null }) => useLostAnswer('SHOP-1', 'retry', at), { initialProps: { at: old as number | null } })
    expect(result.current).toMatchObject({ held: false, text: null })
    act(() => { void result.current.lose(() => new Promise<void>(r => { end = r })) })
    expect(result.current.held).toBe(true)
    // A read asked for before the action can land now: it still waits for the one after.
    rerender({ at: Date.now() + 5 })
    expect(result.current.held).toBe(true)
    rerender({ at: null })
    await act(async () => { end() })
    expect(result.current.held).toBe(true)
    rerender({ at: Date.now() + 5 })
    expect(result.current.held).toBe(false)
    expect(result.current.text).toContain('check where it stands')
  })

  it('readAt: a stale read does not count', () => {
    const ok = { state: 'ok', data: {}, at: 5 } as unknown as ItemDetail
    expect(readAt(ok)).toBe(5)
    expect(readAt({ ...ok, stale: true } as ItemDetail)).toBeNull()
    expect(readAt({ state: 'loading' })).toBeUndefined()
  })
})

describe('what the page does', () => {
  it('accept: says it may have been done, never Done, and Accept needs the key again after the read', async () => {
    const onSent = vi.fn(async () => {})
    const ui = (at: number | null) => <DecisionPanel itemKey="SHOP-60" title="Round totals" state="triaged" wait="accept" brief={BRIEF as never} asked={[]} adjustShown fetcher={drop} onSent={onSent} readAt={at} />
    const { container: c, rerender } = render(ui(1))
    const key = () => c.querySelector<HTMLInputElement>('[data-confirm="accept"]')!
    const accept = () => c.querySelector<HTMLButtonElement>('[data-send="accept"]')!
    fireEvent.change(key(), { target: { value: 'SHOP-60' } })
    await act(async () => { fireEvent.click(accept()) })
    expect(c.querySelector('[data-answer-lost="reading"]')?.textContent).toContain(LOST)
    expect(c.querySelector('[data-done]')).toBeNull()
    expect(onSent).toHaveBeenCalledTimes(1)
    fireEvent.change(key(), { target: { value: 'SHOP-60' } })
    expect(accept().disabled).toBe(true)
    rerender(ui(Date.now() + 5))
    expect(accept().disabled).toBe(false)
  })

  it('closing and opening the item again while reads still fail forgets nothing', async () => {
    const lost = (() => { let map: LostMap = {}; return { get: () => map, set: (f: unknown) => { map = typeof f === 'function' ? (f as (m: LostMap) => LostMap)(map) : f as LostMap } } })()
    const ui = (at: number | null, key = 'SHOP-60') => <LostAnswers value={[lost.get(), lost.set]}>
      <DecisionPanel itemKey={key} title="Round totals" state="triaged" wait="accept" brief={BRIEF as never} asked={[]} adjustShown fetcher={drop} onSent={async () => {}} readAt={at} /></LostAnswers>
    const first = render(ui(1))
    const type = (c: HTMLElement, key = 'SHOP-60') => fireEvent.change(c.querySelector('[data-confirm="accept"]')!, { target: { value: key } })
    const accept = (c: HTMLElement) => c.querySelector<HTMLButtonElement>('[data-send="accept"]')!
    type(first.container)
    await act(async () => { fireEvent.click(accept(first.container)) })
    first.unmount()
    const again = render(ui(1))
    expect(again.container.querySelector('[data-answer-lost="reading"]')?.textContent).toContain(LOST)
    type(again.container)
    expect(accept(again.container).disabled).toBe(true)
    // Another item is not held by it.
    again.unmount()
    const other = render(ui(1, 'SHOP-61'))
    type(other.container, 'SHOP-61')
    expect(accept(other.container).disabled).toBe(false)
    other.unmount()
    // Read again, well: Accept is back.
    const read = render(ui(Date.now() + 5))
    type(read.container)
    expect(accept(read.container).disabled).toBe(false)
  })

  it('retry: the button stays off until the item is read again', async () => {
    const api: DecideApi = { session: { decide: 'signed-in', decisions: 'on' }, fetcher: drop, load: () => {}, reload: async () => {} }
    const ui = (at: number, stale: boolean) => <DecideContext value={api}><RunControl action="retry" itemKey="SHOP-1" viewer={OWNER} now={Date.now()} onSent={async () => {}}
      detail={{ state: 'ok', data: {}, at, stale } as unknown as ItemDetail} /></DecideContext>
    const { container: c, rerender } = render(ui(1, false))
    const open = () => c.querySelector<HTMLButtonElement>('[data-act-open="retry"]')!
    fireEvent.click(open())
    await act(async () => { fireEvent.click(c.querySelector('[data-act-send="retry"]')!) })
    expect(c.textContent).toContain(LOST)
    expect(open().disabled).toBe(true)
    rerender(ui(Date.now() + 5, true))
    expect(open().disabled).toBe(true)
    rerender(ui(Date.now() + 5, false))
    expect(open().disabled).toBe(false)
  })

  it('a new request: it may have been created, the text stays, and the Inbox is read before "Send it again"', async () => {
    let end = () => {}
    const onSent = vi.fn(() => new Promise<void>(r => { end = r }))
    const api: DecideApi = { session: { decide: 'signed-in', decisions: 'on' }, fetcher: drop, load: () => {}, reload: async () => {} }
    render(<DecideContext value={api}><NewRequestDialog open onOpenChange={() => {}} apps={[SHOP]} app={SHOP} viewer={OWNER} onSent={onSent} /></DecideContext>)
    const send = () => document.querySelector<HTMLButtonElement>('[data-request-send]')!
    fireEvent.change(document.querySelector('[data-request-dialog] textarea')!, { target: { value: 'Fix the total' } })
    await act(async () => { fireEvent.click(send()) })
    expect(document.querySelector('[data-request-error]')?.textContent).toContain('so this request may have been created')
    expect(document.querySelector('[data-request-check-inbox]')).toBeTruthy()
    expect(send().disabled).toBe(true)
    await act(async () => { end() })
    expect(send().disabled).toBe(false)
    expect(send().textContent).toBe('Send it again')
    expect(document.querySelector<HTMLTextAreaElement>('[data-request-dialog] textarea')!.value).toBe('Fix the total')
  })

  it('pause: the dialog closes with the notice, and opened again it cannot send until the factory is read again', async () => {
    let end = () => {}
    const onSent = vi.fn(() => new Promise<void>(r => { end = r }))
    const api: DecideApi = { session: { decide: 'signed-in', decisions: 'on' }, fetcher: drop, load: () => {}, reload: async () => {} }
    render(<DecideContext value={api}><PauseControl paused={false} viewer={OWNER} onSent={onSent} /></DecideContext>)
    const button = () => document.querySelector('[data-factory-run="pause"]')!
    const send = () => document.querySelector<HTMLButtonElement>('[data-factory-run-send="pause"]')
    fireEvent.click(button())
    await act(async () => { fireEvent.click(send()!) })
    expect(send()).toBeNull()
    expect(document.querySelector('[data-factory-run-done]')?.textContent).toBe(`${LOST} The header shows what the factory says now.`)
    expect(onSent).toHaveBeenCalledTimes(1)
    fireEvent.click(button())
    expect(send()!.disabled).toBe(true)
    await act(async () => { end() })
    expect(send()!.disabled).toBe(false)
  })

  it('a bulk action: stops at the first lost answer, and never counts it as done', async () => {
    const f = vi.fn(drop)
    const api: DecideApi = { session: { decide: 'signed-in', decisions: 'on' }, fetcher: f, load: () => {}, reload: async () => {} }
    const rows = toInboxGroups({ items: [], merged: null, needs: ['SHOP-1', 'SHOP-2'].map(key => toNeed({ ...FAILED_RUN_NO_CHANGE, key, id: `failed-run:${key}` } as never)) }, null).failed.map(l => [l])
    const onFinished = vi.fn<(r: BulkResult) => Promise<void>>(async () => {})
    const { container: c } = render(<DecideContext value={api}><BulkBar rows={rows} viewer={OWNER} now={Date.now()} note={null} onClear={() => {}} onFinished={onFinished} onBusy={() => {}} /></DecideContext>)
    fireEvent.click(c.querySelector('[data-bulk-open="retry"]')!)
    await act(async () => { fireEvent.click(document.querySelector('[data-bulk-send="retry"]')!) })
    expect(f).toHaveBeenCalledTimes(1)
    const result = onFinished.mock.calls[0][0]
    expect(result.done).toEqual([])
    expect(result).toMatchObject({ refused: {}, unknown: { 'SHOP-1': expect.stringContaining(LOST) }, left: ['SHOP-2'] })
  })

  // The phone lost its connection: the read that follows the action fails at once too. Only a good read frees the button.
  describe('the read after it fails too', () => {
    const api: DecideApi = { session: { decide: 'signed-in', decisions: 'on' }, fetcher: drop, load: () => {}, reload: async () => {} }
    const failing = async () => { throw new TypeError('offline') }
    const wait = async (ui: (at: number | null) => ReactNode, start: () => void, send: () => HTMLButtonElement | null) => {
      const { rerender } = render(ui(1))
      start()
      await act(async () => { fireEvent.click(send()!) })
      rerender(ui(null))
      return { at: (at: number | null) => rerender(ui(at)) }
    }

    it('a new request, also after the dialog is closed and opened again', async () => {
      const send = () => document.querySelector<HTMLButtonElement>('[data-request-send]')
      const type = () => fireEvent.change(document.querySelector('[data-request-dialog] textarea')!, { target: { value: 'Fix the total' } })
      let open = true
      const ui = (at: number | null) => <DecideContext value={api}><FactoryRead value={at}>
        <NewRequestDialog open={open} onOpenChange={() => {}} apps={[SHOP]} app={SHOP} viewer={OWNER} onSent={failing} /></FactoryRead></DecideContext>
      const w = await wait(ui, type, send)
      expect(send()!.disabled).toBe(true)
      expect(document.querySelector('[data-request-note]')?.textContent).toContain('once the Inbox has been read again')
      open = false
      w.at(null)
      open = true
      w.at(null)
      type()
      expect(send()!.disabled).toBe(true)
      w.at(Date.now() + 5)
      expect(send()!.disabled).toBe(false)
    })

    it('pause', async () => {
      const send = () => document.querySelector<HTMLButtonElement>('[data-factory-run-send="pause"]')
      const open = () => fireEvent.click(document.querySelector('[data-factory-run="pause"]')!)
      const w = await wait(at => <DecideContext value={api}><FactoryRead value={at}><PauseControl paused={false} viewer={OWNER} onSent={failing} /></FactoryRead></DecideContext>, open, send)
      open()
      expect(send()!.disabled).toBe(true)
      expect(document.querySelector('[data-factory-run-held]')?.textContent).toContain(LOST)
      w.at(Date.now() + 5)
      expect(send()!.disabled).toBe(false)
    })

    it('a bulk action', async () => {
      const rows = toInboxGroups({ items: [], merged: null, needs: [toNeed({ ...FAILED_RUN_NO_CHANGE, key: 'SHOP-1' } as never)] }, null).failed.map(l => [l])
      const open = () => document.querySelector<HTMLButtonElement>('[data-bulk-open="retry"]')!
      const w = await wait(at => <DecideContext value={api}><FactoryRead value={at}><BulkBar rows={rows} viewer={OWNER} now={Date.now()} note={null} onClear={() => {}} onFinished={failing} /></FactoryRead></DecideContext>,
        () => fireEvent.click(open()), () => document.querySelector('[data-bulk-send="retry"]'))
      expect(open().disabled).toBe(true)
      w.at(Date.now() + 5)
      expect(open().disabled).toBe(false)
    })
  })
})
