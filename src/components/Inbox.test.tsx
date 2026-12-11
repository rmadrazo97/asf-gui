// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SAMPLE, type ConsoleData, type Item } from '../data.ts'
import { Inbox } from './Inbox.tsx'

afterEach(cleanup)

const NOW = new Date(2026, 11, 11, 15, 0).getTime()
const at = (daysAgo: number, hours = 0) => new Date(NOW - daysAgo * 86_400_000 - hours * 3_600_000).toISOString()
const base = SAMPLE.items[0]
const it_ = (key: string, title: string, state: string, wait: string | null, updatedAt: string, pr: number | null = null): Item =>
  ({ ...base, key, title, state, wait, pr, updatedAt, app: 'asf-gui', updated: '' })
const d: ConsoleData = {
  ...SAMPLE,
  items: [
    it_('GH-20', 'Answer the port question', 'running', 'answer', at(0, 1)),
    it_('GH-21', 'Build the board', 'running', null, at(0, 2)),
    it_('GH-22', 'Wait for CI', 'in_review', 'ci', at(2), 31),
    it_('GH-23', 'Broken lint', 'failed', null, at(3)),
    it_('GH-24', 'Old merged work', 'merged', null, at(20), 12),
    // Live triaged rows have no run and no wait kind (see GH101 in fixtures.ts).
    { ...it_('GH-25', 'Merge Work into Home', 'triaged', null, at(0, 3)), run: null },
  ],
}

/** Rows that appear, and the day groups they sit under. */
const rows = (c: HTMLElement) => [...c.querySelectorAll('[data-row]')].map(r => r.getAttribute('data-row'))
const groups = (c: HTMLElement) => [...c.querySelectorAll('[data-group]')].map(g => g.getAttribute('data-group'))
const chip = (label: string) => screen.getByRole('button', { name: new RegExp(`^${label}\\d+$`) })
const never = () => new Promise<Response>(() => {})

describe('Inbox', () => {
  it('groups by day and counts chips that match the listed items', () => {
    const { container } = render(<Inbox d={d} now={NOW} fetcher={never} />)
    expect(groups(container)).toEqual(['Today', 'This week', 'Older'])
    expect(rows(container)).toEqual(['GH-20', 'GH-21', 'GH-25', 'GH-22', 'GH-23', 'GH-24'])
    // Triaged GH-25 waits on your accept; GH-22 waiting on CI is Active.
    expect(['Waiting on you', 'Active', 'Blocked', 'Failed', 'Complete'].map(l => chip(l).textContent)).toEqual(
      ['Waiting on you2', 'Active2', 'Blocked0', 'Failed1', 'Complete1'])
    expect(container.querySelector('[data-row="GH-25"] [data-sentence]')?.textContent).toBe('A brief is waiting for your accept')
  })

  it('a chip filters the list to its status; clicking it again clears the filter', () => {
    const { container } = render(<Inbox d={d} now={NOW} fetcher={never} />)
    fireEvent.click(chip('Waiting on you'))
    expect(chip('Waiting on you').getAttribute('aria-pressed')).toBe('true')
    expect(rows(container)).toEqual(['GH-20', 'GH-25'])
    expect(groups(container)).toEqual(['Today'])
    fireEvent.click(chip('Waiting on you'))
    expect(rows(container)).toHaveLength(6)
  })

  it('search narrows the rows, their groups and the chip counts', () => {
    const { container } = render(<Inbox d={d} now={NOW} fetcher={never} />)
    const box = screen.getByRole('searchbox', { name: 'Search items' })
    fireEvent.change(box, { target: { value: 'b' } })
    expect(rows(container)).toEqual(['GH-21', 'GH-25', 'GH-23'])
    expect(groups(container)).toEqual(['Today', 'This week'])
    expect(chip('Waiting on you').textContent).toBe('Waiting on you1')
    expect(chip('Active').textContent).toBe('Active1')
    expect(chip('Failed').textContent).toBe('Failed1')
    expect(chip('Complete').textContent).toBe('Complete0')
    fireEvent.change(box, { target: { value: 'nothing like this' } })
    expect(rows(container)).toEqual([])
    expect(container.querySelector('[data-no-match]')?.textContent).toBe('No items match')
  })

  it('Escape does not close the panel while typing in the search box', async () => {
    const { container } = render(<Inbox d={d} now={NOW} fetcher={never} />)
    await act(async () => { fireEvent.click(container.querySelector('[data-row="GH-22"]')!) })
    const box = screen.getByRole('searchbox', { name: 'Search items' })
    box.focus()
    await act(async () => { fireEvent.keyDown(box, { key: 'Escape' }) })
    expect(container.querySelector('[data-panel="GH-22"]')).toBeTruthy()
    box.blur()
    await act(async () => { fireEvent.keyDown(document.body, { key: 'Escape' }) })
    expect(container.querySelector('[data-panel]')).toBeNull()
  })

  it('clicking a row opens the detail panel beside the list; Escape closes it', async () => {
    const { container } = render(<Inbox d={d} now={NOW} fetcher={never} />)
    expect(container.querySelector('[data-panel]')).toBeNull()
    await act(async () => { fireEvent.click(container.querySelector('[data-row="GH-22"]')!) })
    const panel = container.querySelector('[data-panel="GH-22"]')!
    expect(panel).toBeTruthy()
    const split = container.querySelector('[data-split="open"]')!
    expect(split.className).toContain('inbox-split')
    expect([...split.children].map(c => c.hasAttribute('data-list') ? 'list' : c.hasAttribute('data-panel') ? 'panel' : '?')).toEqual(['list', 'panel'])
    expect(panel.textContent).toContain('Waiting for CI on PR #31')
    // Opening moves focus into the panel, so Escape works right after the click.
    expect(panel.contains(document.activeElement)).toBe(true)
    await act(async () => { fireEvent.keyDown(window, { key: 'Escape' }) })
    expect(container.querySelector('[data-panel]')).toBeNull()
  })
})

describe('open item reads', () => {
  afterEach(() => { vi.useRealTimers() })

  it('reads the item every 15 s while open, explain.json once, and stops and aborts on close', async () => {
    vi.useFakeTimers()
    const calls: { url: string; signal: AbortSignal | null | undefined }[] = []
    const f = (url: string, init?: RequestInit) => { calls.push({ url, signal: init?.signal }); return never() }
    const { container } = render(<Inbox d={d} now={NOW} fetcher={f} />)
    expect(calls).toEqual([])
    await act(async () => { fireEvent.click(container.querySelector('[data-row="GH-20"]')!) })
    expect(calls.map(c => c.url).sort()).toEqual(['/v1/items/GH-20/explain.json', '/v1/status'])
    // A read still in flight is not started again.
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000) })
    expect(calls).toHaveLength(2)
    await act(async () => { fireEvent.keyDown(window, { key: 'Escape' }) })
    expect(calls.every(c => c.signal?.aborted)).toBe(true)
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    expect(calls).toHaveLength(2)
  })

  it('polls again after each answer', async () => {
    vi.useFakeTimers()
    const urls: string[] = []
    const f = async (url: string) => { urls.push(url); return new Response('{}', { status: 500 }) }
    const { container } = render(<Inbox d={d} now={NOW} fetcher={f} />)
    await act(async () => { fireEvent.click(container.querySelector('[data-row="GH-20"]')!) })
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
    expect(urls.filter(u => u === '/v1/status')).toHaveLength(3)
    expect(urls.filter(u => u.endsWith('explain.json'))).toHaveLength(1)
    expect(container.querySelector('[data-description]')?.textContent).toBe('Description unavailable')
  })
})
