// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ConsoleSession } from './decide.ts'
import { WHOAMI_OWNER } from './fixtures/v1-inbox.ts'
import { REFRESH_MS } from './live.ts'
import { useWhoami, WHOAMI_MS, WHOAMI_RETRIES, WHOAMI_RETRY_MS } from './useWhoami.ts'

afterEach(() => { cleanup(); vi.useRealTimers() })

const ON: ConsoleSession = { decide: 'signed-in', decisions: 'on', expiresAt: '2026-12-17T20:00:00.000Z' }
const owner = () => new Response(JSON.stringify({ viewer: 'signed-in', whoami: WHOAMI_OWNER }), { status: 200 })

function stub() {
  const calls: string[] = []
  const f = vi.fn(async (url: string, init?: RequestInit) => { calls.push(`${init?.method ?? 'GET'} ${url} ${String(init?.body ?? '')}`); return owner() })
  return { f, calls }
}

describe('useWhoami', () => {
  it('reads POST /_console/whoami {} when the session is known, every 60 s, and never on the 15 s tick', async () => {
    vi.useFakeTimers()
    const { f, calls } = stub()
    const { result } = renderHook(() => useWhoami(ON, false, f))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(calls).toEqual(['POST /_console/whoami {}'])
    expect(result.current.whoami).toEqual({ viewer: 'signed-in', whoami: WHOAMI_OWNER })
    await act(async () => { await vi.advanceTimersByTimeAsync(REFRESH_MS * 3) })
    expect(calls).toHaveLength(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(WHOAMI_MS - REFRESH_MS * 3) })
    expect(calls).toHaveLength(2)
  })

  it('reads again when the session changes (sign-in, sign-out, a new end) and on refresh, after an action', async () => {
    vi.useFakeTimers()
    const { f, calls } = stub()
    const { result, rerender } = renderHook(({ s }) => useWhoami(s, false, f), { initialProps: { s: { decide: 'signed-out' } as ConsoleSession } })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(calls).toHaveLength(1)
    rerender({ s: ON })
    // An answer about the session before is never shown for the new one.
    expect(result.current.whoami).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(calls).toHaveLength(2)
    rerender({ s: { ...ON } })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(calls).toHaveLength(2)
    await act(async () => { await result.current.refresh() })
    expect(calls).toHaveLength(3)
  })

  it('reads nothing on the remote address, before the session is known, or while acting here is off', async () => {
    const { f } = stub()
    renderHook(() => useWhoami(ON, true, f))
    renderHook(() => useWhoami(null, false, f))
    const { result } = renderHook(() => useWhoami({ decide: 'off', code: 'no-console-key' }, false, f))
    await act(async () => { await result.current.refresh() })
    expect(f).not.toHaveBeenCalled()
    expect(result.current.whoami).toBeNull()
  })

  it('reads again 5 s after an answer that could not be read, not on the next 60 s tick, and stops once it can', async () => {
    vi.useFakeTimers()
    let fail = 2
    const calls: string[] = []
    const f = vi.fn(async (url: string) => { calls.push(url); return fail-- > 0 ? new Response('{}', { status: 502 }) : owner() })
    const { result } = renderHook(() => useWhoami(ON, false, f))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(result.current.whoami).toEqual({ viewer: 'unknown' })
    await act(async () => { await vi.advanceTimersByTimeAsync(WHOAMI_RETRY_MS) })
    expect(calls).toHaveLength(2)
    expect(result.current.whoami).toEqual({ viewer: 'unknown' })
    await act(async () => { await vi.advanceTimersByTimeAsync(WHOAMI_RETRY_MS) })
    expect(calls).toHaveLength(3)
    expect(result.current.whoami).toEqual({ viewer: 'signed-in', whoami: WHOAMI_OWNER })
    await act(async () => { await vi.advanceTimersByTimeAsync(WHOAMI_RETRY_MS * 4) })
    expect(calls).toHaveLength(3)
  })

  it('stops reading again after three tries that could not be read, until the next 60 s tick', async () => {
    vi.useFakeTimers()
    const calls: string[] = []
    const f = vi.fn(async (url: string) => { calls.push(url); return new Response('{}', { status: 502 }) })
    renderHook(() => useWhoami(ON, false, f))
    await act(async () => { await vi.advanceTimersByTimeAsync(WHOAMI_RETRY_MS * 6) })
    expect(calls).toHaveLength(1 + WHOAMI_RETRIES)
    await act(async () => { await vi.advanceTimersByTimeAsync(WHOAMI_MS - WHOAMI_RETRY_MS * 6) })
    expect(calls).toHaveLength(2 + WHOAMI_RETRIES)
  })
})
