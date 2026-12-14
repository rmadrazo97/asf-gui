// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ConsoleSession } from '../decide.ts'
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
})
