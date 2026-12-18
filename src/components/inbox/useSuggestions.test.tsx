// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { REFRESH_MS } from '../../live.ts'
import { readSuggestions, useSuggestions } from './useSuggestions.ts'

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }))

describe('useSuggestions', () => {
  afterEach(() => { vi.useRealTimers() })

  it('a factory without the action (404, or the door refusing it) is absent; other refusals fail', async () => {
    expect(await readSuggestions(() => json({ error: { code: 'not-found', message: 'no such action' } }, 404))).toEqual({ state: 'absent' })
    expect(await readSuggestions(() => json({ error: { code: 'forbidden', rule: 'door' } }, 403))).toEqual({ state: 'absent' })
    expect(await readSuggestions(() => json({ error: { code: 'internal' } }, 500))).toEqual({ state: 'failed' })
    expect(await readSuggestions(() => json({ suggestions: [] }))).toEqual({ state: 'ok', data: { suggestions: [] } })
  })

  it('stops asking after a 404, and keeps asking every 15 s after a failure', async () => {
    vi.useFakeTimers()
    let calls = 0
    const absent = () => { calls++; return json({ error: { code: 'not-found' } }, 404) }
    const a = renderHook(() => useSuggestions(null, true, absent))
    await act(async () => { await vi.advanceTimersByTimeAsync(3 * REFRESH_MS) })
    expect(calls).toBe(1)
    a.unmount()
    calls = 0
    const failing = () => { calls++; return json({}, 500) }
    const b = renderHook(() => useSuggestions(null, true, failing))
    await act(async () => { await vi.advanceTimersByTimeAsync(3 * REFRESH_MS) })
    expect(calls).toBe(4)
    b.unmount()
  })
})
