// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HistoryRow } from './api.ts'
import { HISTORY_PAGE, HISTORY_ROWS } from './fixtures/v1-inbox.ts'
import { REFRESH_MS } from './live.ts'
import { fetchHistory, useHistory } from './useHistory.ts'

afterEach(() => { cleanup(); vi.useRealTimers() })

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const NEXT = HISTORY_PAGE.next
const NEXT2 = '1765000000000_0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const older: HistoryRow = { ...HISTORY_ROWS.merged, key: 'SHOP-2', title: 'An older one', at: '2026-12-01T10:00:00.000Z' }
const bodyOf = (init?: RequestInit) => JSON.parse(String(init?.body)) as Record<string, unknown>

describe('fetchHistory', () => {
  it('keeps the optional runId, origin and reportedCostUsd when valid, and drops malformed ones', async () => {
    const sent = [
      { ...HISTORY_ROWS.merged, runId: '5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e', origin: 'agent', reportedCostUsd: 0.42 },
      { ...HISTORY_ROWS.cancelled, runId: null, origin: 'person', reportedCostUsd: null },
      { ...HISTORY_ROWS.takenBack, runId: 7, origin: 'robot', reportedCostUsd: 'lots' },
      { ...HISTORY_ROWS.merged, key: 'SHOP-9', reportedCostUsd: -1 },
    ]
    const { runId: _r, origin: _o, reportedCostUsd: _c, ...takenBackPlain } = HISTORY_ROWS.takenBack
    const page = await fetchHistory(async () => json({ items: sent, next: null }), 'shop', null)
    expect(page.state === 'ok' && page.view.items).toEqual([
      { ...HISTORY_ROWS.merged, runId: '5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e', origin: 'agent', reportedCostUsd: 0.42 },
      { ...HISTORY_ROWS.cancelled, runId: null, origin: 'person', reportedCostUsd: null },
      takenBackPlain,
      { ...HISTORY_ROWS.merged, key: 'SHOP-9' },
    ])
  })

  it('asks for one page of the Done states, for the app and after the cursor, in the schema\'s shape', async () => {
    const f = vi.fn(async (_url: string, _init?: RequestInit) => json(HISTORY_PAGE))
    expect(await fetchHistory(f, 'shop', NEXT)).toEqual({ state: 'ok', view: HISTORY_PAGE })
    expect(f).toHaveBeenCalledWith('/v1/history', expect.objectContaining({ method: 'POST' }))
    expect(bodyOf(f.mock.calls[0][1])).toEqual({ app: 'shop', states: ['merged', 'taken-back', 'cancelled', 'expired'], limit: 50, before: NEXT })
    // No app and no page before: neither is sent; a malformed cursor is never sent.
    await fetchHistory(f, null, null)
    await fetchHistory(f, 'shop', 'nope')
    expect(bodyOf(f.mock.calls[1][1])).toEqual({ states: ['merged', 'taken-back', 'cancelled', 'expired'], limit: 50 })
    expect(bodyOf(f.mock.calls[2][1])).toEqual({ app: 'shop', states: ['merged', 'taken-back', 'cancelled', 'expired'], limit: 50 })
    // A malformed app fails without a read: dropping it would list every app's requests.
    expect(await fetchHistory(f, '../x', null)).toEqual({ state: 'failed' })
    expect(f).toHaveBeenCalledTimes(3)
  })

  it('tells an older factory, an unknown app and a failed read apart', async () => {
    const one = (r: Response) => fetchHistory(async () => r, 'shop', null)
    // An older factory, or a console server without the route: a bare 404, or the door rule.
    expect(await one(json({ error: 'not found' }, 404))).toEqual({ state: 'old' })
    expect(await one(json({ error: { code: 'not-found', message: 'no such action' } }, 404))).toEqual({ state: 'old' })
    expect(await one(json({ error: { code: 'forbidden', rule: 'door', message: 'not on this door' } }, 403))).toEqual({ state: 'old' })
    // The factory does not know the app: its message, as sent.
    expect(await one(json({ error: { code: 'not-found', rule: 'unknown-app', message: 'unknown app' } }, 404))).toEqual({ state: 'not-found', message: 'unknown app' })
    expect(await one(json({ error: { code: 'unavailable', message: 'x' } }, 503))).toEqual({ state: 'failed' })
    expect(await one(json({}))).toEqual({ state: 'failed' })
    expect(await one(new Response('not json', { status: 200 }))).toEqual({ state: 'failed' })
    expect(await fetchHistory(async () => { throw new Error('down') }, null, null)).toEqual({ state: 'failed' })
  })

  it('drops malformed rows and a malformed cursor', async () => {
    const got = await fetchHistory(async () => json({ items: [HISTORY_ROWS.merged, { key: 5 }, null], next: 'nope' }), null, null)
    expect(got).toEqual({ state: 'ok', view: { items: [HISTORY_ROWS.merged], next: null } })
  })
})

describe('useHistory', () => {
  it('reads nothing until enabled', async () => {
    const f = vi.fn(async () => json(HISTORY_PAGE))
    const { result, rerender } = renderHook(({ on }) => useHistory(null, on, f), { initialProps: { on: false } })
    await act(async () => {})
    expect([f.mock.calls.length, result.current.read.state]).toEqual([0, 'loading'])
    rerender({ on: true })
    await act(async () => {})
    expect(result.current.read).toMatchObject({ state: 'ok', rows: HISTORY_PAGE.items, next: NEXT })
  })

  it('loads older pages, and the 15 s re-read of page 1 keeps them and their cursor', async () => {
    vi.useFakeTimers()
    let first = HISTORY_PAGE.items
    const f = vi.fn(async (_url: string, init?: RequestInit) => bodyOf(init).before === NEXT ? json({ items: [older], next: NEXT2 }) : json({ items: first, next: NEXT }))
    const { result } = renderHook(() => useHistory('shop', true, f))
    await act(async () => {})
    await act(async () => { result.current.loadOlder() })
    expect(result.current.read).toMatchObject({ state: 'ok', next: NEXT2, more: false })
    if (result.current.read.state !== 'ok') throw new Error('not ok')
    expect(result.current.read.rows.map(r => r.key)).toEqual([...HISTORY_PAGE.items.map(r => r.key), 'SHOP-2'])
    // A new request finished: page 1 changes; the older page and the cursor stay.
    first = [{ ...HISTORY_ROWS.merged, key: 'SHOP-14' }, ...HISTORY_PAGE.items]
    await act(async () => { await vi.advanceTimersByTimeAsync(REFRESH_MS) })
    expect(result.current.read).toMatchObject({ state: 'ok', next: NEXT2 })
    if (result.current.read.state !== 'ok') throw new Error('not ok')
    expect(result.current.read.rows.map(r => r.key)).toEqual(['SHOP-14', ...HISTORY_PAGE.items.map(r => r.key), 'SHOP-2'])
    // `reload` (after an action) reads page 1 at once.
    const calls = f.mock.calls.length
    await act(async () => { result.current.reload() })
    expect(f.mock.calls.length).toBe(calls + 1)
  })

  it('a full page 1 that shifts after Load older keeps the rows pushed off it, between page 1 and the older pages', async () => {
    vi.useFakeTimers()
    // A full page of 50 rows in the schema's shape, newest first, then the page before it.
    const done = (n: number): HistoryRow => ({ ...HISTORY_ROWS.merged, key: `SHOP-${n}`, at: new Date(Date.UTC(2026, 11, 1) + n * 60_000).toISOString() })
    const keys = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => from - i)
    let first = keys(200, 151).map(done)
    const page2 = keys(150, 101).map(done)
    const f = vi.fn(async (_url: string, init?: RequestInit) => json(bodyOf(init).before === NEXT ? { items: page2, next: NEXT2 } : { items: first, next: NEXT }))
    const { result } = renderHook(() => useHistory('shop', true, f))
    await act(async () => {})
    await act(async () => { result.current.loadOlder() })
    // Two requests finish: page 1 now starts with them and ends two rows earlier.
    first = [...keys(202, 201), ...keys(200, 153)].map(done)
    await act(async () => { await vi.advanceTimersByTimeAsync(REFRESH_MS) })
    if (result.current.read.state !== 'ok') throw new Error('not ok')
    expect(result.current.read.rows.map(r => r.key)).toEqual(keys(202, 101).map(n => `SHOP-${n}`))
    expect(result.current.read.next).toBe(NEXT2)
  })

  it('a failed Load older says so until the next try', async () => {
    let fail = true
    const f = vi.fn(async (_url: string, init?: RequestInit) => bodyOf(init).before === NEXT
      ? (fail ? json({}, 503) : json({ items: [older], next: null })) : json(HISTORY_PAGE))
    const { result } = renderHook(() => useHistory('shop', true, f))
    await act(async () => {})
    expect(result.current.read).toMatchObject({ state: 'ok', olderFailed: false })
    await act(async () => { result.current.loadOlder() })
    expect(result.current.read).toMatchObject({ state: 'ok', olderFailed: true, more: false, next: NEXT })
    fail = false
    await act(async () => { result.current.loadOlder() })
    expect(result.current.read).toMatchObject({ state: 'ok', olderFailed: false, next: null })
  })

  it('a failed re-read keeps the rows, marked stale; a read in flight is not started again', async () => {
    vi.useFakeTimers()
    let answer: () => Promise<Response> = async () => json(HISTORY_PAGE)
    const f = vi.fn(() => answer())
    const { result } = renderHook(() => useHistory(null, true, f))
    await act(async () => {})
    answer = async () => json({}, 500)
    await act(async () => { await vi.advanceTimersByTimeAsync(REFRESH_MS) })
    expect(result.current.read).toMatchObject({ state: 'ok', rows: HISTORY_PAGE.items, stale: true })
    answer = () => new Promise<Response>(() => {})
    const calls = f.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(REFRESH_MS) })
    await act(async () => { await vi.advanceTimersByTimeAsync(REFRESH_MS - 1) })
    // Still in flight (no answer within 12 s fails it, and the next tick reads again).
    expect(f.mock.calls.length).toBe(calls + 1)
  })

  it('shows "Load older" for a short or empty page while next is set, and starts over for another app', async () => {
    const f = vi.fn(async (_url: string, init?: RequestInit) => json(bodyOf(init).app === 'shop' ? { items: [], next: NEXT } : { items: [older], next: null }))
    const { result, rerender } = renderHook(({ app }) => useHistory(app, true, f), { initialProps: { app: 'shop' as string | null } })
    await act(async () => {})
    expect(result.current.read).toMatchObject({ state: 'ok', rows: [], next: NEXT })
    rerender({ app: null })
    expect(result.current.read.state).toBe('loading')
    await act(async () => {})
    expect(result.current.read).toMatchObject({ state: 'ok', rows: [older], next: null })
  })
})
