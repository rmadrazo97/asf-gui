// @vitest-environment jsdom
import { act, cleanup, render, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ItemDetailPanel } from './components/ItemDetailPanel.tsx'
import { GH101 } from './fixtures.ts'
import { READ_TIMEOUT_MS, REFRESH_MS, toItem } from './live.ts'
import { useItemDetail } from './useItemDetail.ts'

const NOW = Date.parse('2026-12-04T14:00:00Z')

describe('useItemDetail: a failed read of the open item', () => {
  beforeEach(() => { vi.useFakeTimers({ now: NOW }) })
  afterEach(() => { cleanup(); vi.useRealTimers() })

  /** /v1/status for one item that fails while `down` is set; explain.json is always 404. */
  function flaky() {
    const ctl = { down: false }
    const f = async (url: string) => {
      if (url.endsWith('/explain.json')) return new Response('{}', { status: 404 })
      if (ctl.down) throw new TypeError('fetch failed')
      return new Response(JSON.stringify(GH101), { status: 200 })
    }
    return { ctl, f }
  }

  it('keeps the last description, steps and questions, marked out of date, and is good again on the next read', async () => {
    const { ctl, f } = flaky()
    const { result } = renderHook(() => useItemDetail(GH101.item.key, f))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(result.current.detail).toMatchObject({ state: 'ok', data: GH101, at: NOW })
    expect(result.current.detail).not.toHaveProperty('stale')

    ctl.down = true
    await act(async () => { await vi.advanceTimersByTimeAsync(REFRESH_MS) })
    expect(result.current.detail).toMatchObject({ state: 'ok', data: GH101, at: NOW, stale: true })

    ctl.down = false
    await act(async () => { await vi.advanceTimersByTimeAsync(REFRESH_MS) })
    expect(result.current.detail).toMatchObject({ state: 'ok', data: GH101, at: NOW + 2 * REFRESH_MS })
    expect(result.current.detail).not.toHaveProperty('stale')
  })

  it('a read with no answer within READ_TIMEOUT_MS is aborted, counts as failed, and the item is read again', async () => {
    const ctl = { hang: false }
    const signals: (AbortSignal | null | undefined)[] = []
    let statusCalls = 0
    const f = (url: string, init?: RequestInit): Promise<Response> => {
      if (url.endsWith('/explain.json')) return Promise.resolve(new Response('{}', { status: 404 }))
      statusCalls++
      if (ctl.hang) { signals.push(init?.signal); return new Promise<Response>(() => {}) }
      return Promise.resolve(new Response(JSON.stringify(GH101), { status: 200 }))
    }
    const { result } = renderHook(() => useItemDetail(GH101.item.key, f))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(result.current.detail).toMatchObject({ state: 'ok', data: GH101, at: NOW })

    ctl.hang = true
    await act(async () => { await vi.advanceTimersByTimeAsync(REFRESH_MS + READ_TIMEOUT_MS - 1) })
    expect(result.current.detail).not.toHaveProperty('stale')
    expect(signals[0]?.aborted).toBe(false)
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(signals[0]?.aborted).toBe(true)
    expect(result.current.detail).toMatchObject({ state: 'ok', data: GH101, at: NOW, stale: true })

    ctl.hang = false
    const before = statusCalls
    await act(async () => { await vi.advanceTimersByTimeAsync(REFRESH_MS) })
    expect(statusCalls).toBeGreaterThan(before)
    expect(result.current.detail).toMatchObject({ state: 'ok', data: GH101 })
    expect(result.current.detail).not.toHaveProperty('stale')
  })

  it('a hung explain.json read becomes unavailable after READ_TIMEOUT_MS', async () => {
    const f = (url: string): Promise<Response> => url.endsWith('/explain.json')
      ? new Promise<Response>(() => {})
      : Promise.resolve(new Response(JSON.stringify(GH101), { status: 200 }))
    const { result } = renderHook(() => useItemDetail(GH101.item.key, f))
    await act(async () => { await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS - 1) })
    expect(result.current.explain).toEqual({ state: 'loading' })
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(result.current.explain).toEqual({ state: 'unavailable' })
  })

  it('is unavailable only when no read of this item has ever answered', async () => {
    const { ctl, f } = flaky()
    ctl.down = true
    const { result } = renderHook(() => useItemDetail(GH101.item.key, f))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(result.current.detail).toEqual({ state: 'unavailable' })
  })

  it('the panel shows the kept description with "Out of date · Last updated 40 s ago", never "unavailable"', () => {
    const item = toItem(GH101.item as Parameters<typeof toItem>[0], NOW)
    const intent = GH101.brief?.intent ?? ''
    const { container } = render(<ItemDetailPanel item={item} detail={{ state: 'ok', data: GH101, at: NOW, stale: true }}
      explain={{ state: 'none' }} paused={false} now={NOW + 40_000} onClose={() => {}} />)
    expect(container.querySelector('[data-description]')?.textContent).toBe(intent)
    expect(container.querySelector('[data-detail-stale]')?.textContent).toBe('Out of date · Last updated 40 s ago')
    expect(container.textContent).not.toContain('Description unavailable')
  })
})
