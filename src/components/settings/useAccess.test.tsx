// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { DECISIONS_ON, PEOPLE_ON } from '../../fixtures/v1-access.ts'
import { useAccess } from './useAccess.ts'

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })

describe('useAccess', () => {
  afterEach(cleanup)

  it('another person never sees the last one\'s lists, even when the new read fails', async () => {
    let fail = false
    const f = async (input: RequestInfo | URL) => {
      if (fail) throw new Error('down')
      const path = String(input)
      return path.endsWith('/people') ? ok(PEOPLE_ON) : path.endsWith('/decisions') ? ok(DECISIONS_ON) : ok({})
    }
    const { result, rerender } = renderHook(({ key }) => useAccess(true, f, key), { initialProps: { key: 'true example-owner' } })
    await waitFor(() => expect(result.current.people.last).toEqual(PEOPLE_ON))
    fail = true
    await act(async () => { rerender({ key: 'true ana-example' }) })
    expect(result.current.people.last).toBeNull()
    expect(result.current.decisions.last).toBeNull()
    await waitFor(() => expect(result.current.people.read.state).toBe('failed'))
    expect(result.current.people.last).toBeNull()
  })

  it('the same person keeps the last good lists when GitHub stops answering', async () => {
    let down = false
    const f = async (input: RequestInfo | URL) => {
      if (down) return new Response(JSON.stringify({ error: { code: 'refused', rule: 'role-unreadable' } }), { status: 422 })
      return String(input).endsWith('/people') ? ok(PEOPLE_ON) : ok({})
    }
    const { result, rerender } = renderHook(({ on }) => useAccess(on, f, 'true example-owner'), { initialProps: { on: true } })
    await waitFor(() => expect(result.current.people.last).toEqual(PEOPLE_ON))
    down = true
    await act(async () => { rerender({ on: false }) })
    await act(async () => { rerender({ on: true }) })
    await waitFor(() => expect(result.current.people.read.state).toBe('down'))
    expect(result.current.people.last).toEqual(PEOPLE_ON)
  })
})
