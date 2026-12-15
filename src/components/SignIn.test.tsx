// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { failureMessage, SESSION_OFF, useDecideApi, type ConsoleSession } from '../decide.ts'
import type { Fetch } from '../useItemDetail.ts'
import { SignIn } from './SignIn.tsx'

afterEach(() => { cleanup(); vi.useRealTimers() })

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe('SignIn', () => {
  it('shows the device code and the GitHub link, polls, and reloads the session when GitHub says yes', async () => {
    vi.useFakeTimers()
    const urls: string[] = []
    const polls = [{ state: 'pending' }, { state: 'signed-in', expiresAt: '2026-12-14T17:00:00Z' }]
    const fetcher = async (url: string) => {
      urls.push(url)
      if (url === '/_console/signin/start') return json({ userCode: 'WDJB-MJHT', verificationUri: 'https://github.com/login/device', expiresAt: '2026-12-14T09:15:00Z', interval: 5 })
      return json(polls.shift())
    }
    const onChange = vi.fn(async () => {})
    const { container } = render(<SignIn session={{ decide: 'signed-out' }} fetcher={fetcher} onChange={onChange} />)
    const button = container.querySelector('[data-sign-in-button]')!
    expect(button.textContent).toBe('Sign in to decide here')
    await act(async () => { fireEvent.click(button) })
    expect(container.querySelector('[data-user-code]')?.textContent).toBe('WDJB-MJHT')
    const link = container.querySelector<HTMLAnchorElement>('[data-verification-uri]')!
    expect(link.href).toBe('https://github.com/login/device')
    expect(link.target).toBe('_blank')
    expect(link.rel).toBe('noreferrer')
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(onChange).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(urls).toEqual(['/_console/signin/start', '/_console/signin/poll', '/_console/signin/poll'])
  })

  it('signed in: "Signed in until HH:MM" and Sign out', async () => {
    const expiresAt = new Date(2026, 11, 14, 17, 5).toISOString()
    const urls: string[] = []
    const onChange = vi.fn(async () => {})
    const fetcher = async (url: string) => { urls.push(url); return json({ decide: 'signed-out' }) }
    const { container } = render(<SignIn session={{ decide: 'signed-in', expiresAt }} fetcher={fetcher} onChange={onChange} />)
    expect(container.querySelector('[data-signed-in]')?.textContent).toContain('Signed in until 17:05')
    expect(container.querySelector('[data-sign-in-button]')).toBeNull()
    await act(async () => { fireEvent.click(container.querySelector('[data-sign-out]')!) })
    expect(urls).toEqual(['/_console/signout'])
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('shows nothing when deciding here is off', () => {
    const off: ConsoleSession = { decide: 'off', code: 'remote', reason: 'decisions are only possible on this computer' }
    const { container } = render(<SignIn session={off} fetcher={async () => json({})} onChange={() => {}} />)
    expect(container.innerHTML).toBe('')
  })

  it("a refused start shows the server's message next to the button", async () => {
    const fetcher = async () => json({ error: 'the factory has no console sign-in set up' }, 403)
    const { container } = render(<SignIn session={{ decide: 'signed-out' }} fetcher={fetcher} onChange={() => {}} />)
    await act(async () => { fireEvent.click(container.querySelector('[data-sign-in-button]')!) })
    expect(container.querySelector('[data-error="signin"]')?.textContent).toBe('the factory has no console sign-in set up')
    expect(container.querySelector('[data-sign-in-button]')).toBeTruthy()
  })

  it('closing the panel during sign-in keeps it going; reopening shows the same code', async () => {
    vi.useFakeTimers()
    const urls: string[] = []
    const fetcher: Fetch = async (url: string) => {
      urls.push(url)
      if (url === '/_console/session') return json({ decide: 'signed-out' })
      if (url === '/_console/signin/start') return json({ userCode: 'WDJB-MJHT', verificationUri: 'https://github.com/login/device', expiresAt: '2026-12-14T09:15:00Z', interval: 5 })
      return json({ state: 'pending' })
    }
    // The console keeps the session and the flow; the panel (here, SignIn alone) comes and goes.
    function Console({ open }: { open: boolean }) {
      const api = useDecideApi(fetcher)
      useEffect(() => { api.load() }, [api])
      return open ? <SignIn session={api.session ?? SESSION_OFF} fetcher={api.fetcher} onChange={api.reload} flow={api.flow} /> : null
    }
    const { container, rerender } = render(<Console open />)
    await act(async () => {})
    await act(async () => { fireEvent.click(container.querySelector('[data-sign-in-button]')!) })
    expect(container.querySelector('[data-user-code]')?.textContent).toBe('WDJB-MJHT')
    rerender(<Console open={false} />)
    expect(container.innerHTML).toBe('')
    // Polling goes on while the panel is closed.
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(urls.filter(u => u === '/_console/signin/poll')).toHaveLength(1)
    rerender(<Console open />)
    expect(container.querySelector('[data-user-code]')?.textContent).toBe('WDJB-MJHT')
    expect(container.querySelector('[data-sign-in-button]')).toBeNull()
    expect(urls.filter(u => u === '/_console/signin/start')).toHaveLength(1)
  })

  it('when the 8 hours end with the page open, the session is read again and sign-in is offered', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(Date.parse('2026-12-14T09:00:00Z'))
    const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString()
    let reads = 0
    const fetcher: Fetch = async () => {
      reads++
      return json(Date.now() < Date.parse(expiresAt) ? { decide: 'signed-in', expiresAt } : { decide: 'signed-out' })
    }
    function Console() {
      const api = useDecideApi(fetcher)
      useEffect(() => { api.load() }, [api])
      return <SignIn session={api.session ?? SESSION_OFF} fetcher={api.fetcher} onChange={api.reload} flow={api.flow} />
    }
    const { container } = render(<Console />)
    await act(async () => {})
    expect(container.querySelector('[data-signed-in]')).toBeTruthy()
    await act(async () => { await vi.advanceTimersByTimeAsync(8 * 60 * 60 * 1000 - 60_000) })
    expect(reads).toBe(1)
    expect(container.querySelector('[data-signed-in]')).toBeTruthy()
    await act(async () => { await vi.advanceTimersByTimeAsync(61_000) })
    expect(reads).toBe(2)
    expect(container.querySelector('[data-signed-in]')).toBeNull()
    expect(container.querySelector('[data-sign-in-button]')?.textContent).toBe('Sign in to decide here')
  })
})

describe('the session while the factory cannot be read', () => {
  const reads = async (answers: unknown[]) => {
    vi.useFakeTimers()
    let n = 0
    const fetcher: Fetch = async () => json(answers[Math.min(n++, answers.length - 1)])
    function Console() { return <i>{useDecideApi(fetcher).session?.decide}</i> }
    const { container } = render(<Console />)
    await act(async () => {})
    expect(container.textContent).toBe('off')
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000) })
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    return { text: container.textContent, n }
  }
  it('is read again until it answers', async () => {
    expect(await reads([{ decide: 'off', code: 'unavailable' }, { decide: 'signed-in' }])).toEqual({ text: 'signed-in', n: 2 })
  })
  it('is not read again when deciding here is switched off', async () => {
    expect(await reads([{ decide: 'off', code: 'remote' }])).toEqual({ text: 'off', n: 1 })
  })
})

describe('failureMessage', () => {
  it("the factory's refusal {error: {code, message, rule}} shows error.message unchanged", () => {
    const body = JSON.stringify({ error: { code: 'refused', message: 'Only the owner may accept GH-101.', rule: 'owner-only' } })
    expect(failureMessage(body, 403)).toBe('Only the owner may accept GH-101.')
  })
  it("the console server's {error: string}, other text and an empty body", () => {
    expect(failureMessage('{"error":"factory unreachable"}', 502)).toBe('factory unreachable')
    expect(failureMessage('Bad Gateway', 502)).toBe('Bad Gateway')
    expect(failureMessage('', 500)).toBe('HTTP 500')
  })
})
