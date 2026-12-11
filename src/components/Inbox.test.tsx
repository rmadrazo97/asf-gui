// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NeedsYouResponse } from '../api.ts'
import { itemCommand } from '../commands.ts'
import { SAMPLE, type ConsoleData, type Item } from '../data.ts'
import { waitOf } from '../inbox.ts'
import { toBudgetNeeds, toNeed } from '../live.ts'
import { Home, Inbox } from './Inbox.tsx'

afterEach(cleanup)

const NOW = new Date(2026, 11, 11, 15, 0).getTime()
const at = (daysAgo: number, hours = 0) => new Date(NOW - daysAgo * 86_400_000 - hours * 3_600_000).toISOString()
const base = SAMPLE.items[0]
const it_ = (key: string, title: string, state: string, wait: string | null, updatedAt: string, pr: number | null = null): Item =>
  ({ ...base, key, title, state, wait, pr, updatedAt, app: 'asf-gui', updated: '' })
const d: ConsoleData = {
  ...SAMPLE,
  needs: [],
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
const chip = (label: string) => document.querySelector<HTMLElement>(`[data-chip="${label}"]`)!
/** The chip's own count, without the needs-you badge. */
const count = (label: string) => `${label}${chip(label).querySelector('.num')?.textContent}`
const never = () => new Promise<Response>(() => {})

describe('Inbox', () => {
  it('groups by day and counts chips that match the listed items', () => {
    const { container } = render(<Inbox d={d} now={NOW} fetcher={never} />)
    expect(groups(container)).toEqual(['Today', 'This week', 'Older'])
    expect(rows(container)).toEqual(['GH-20', 'GH-21', 'GH-25', 'GH-22', 'GH-23', 'GH-24'])
    // Triaged GH-25 waits on your accept; GH-22 waiting on CI is Active.
    expect(['Waiting on you', 'Active', 'Blocked', 'Failed', 'Complete'].map(count)).toEqual(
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
    expect(count('Waiting on you')).toBe('Waiting on you1')
    expect(count('Active')).toBe('Active1')
    expect(count('Failed')).toBe('Failed1')
    expect(count('Complete')).toBe('Complete0')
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

/* ---------- needs-you rows on Home ---------- */

const RUN = '0b9f6a52-3c1d-4e8f-9a7b-2c4d6e8f0a1b'
// Rows in the shapes docs/api/v1-schemas.json gives for /v1/needs-you.
const NEEDS_YOU: NeedsYouResponse = {
  rows: [
    { kind: 'run-pr', id: 'n1', key: 'GH-22', app: 'asf-gui', runId: RUN, title: 'Wait for CI', prNumber: 31, prUrl: 'https://github.com/example/asf-gui/pull/31',
      tier: 'approve-merge', tierReasons: [], state: 'waiting', waitKind: 'review' },
    { kind: 'brief', id: 'n2', key: 'GH-25', app: 'asf-gui', title: 'Merge Work into Home', route: 'brief', acceptable: true, version: 1,
      acceptanceCount: 8, questionCount: 1, expiresAt: '2026-12-18T15:00:00Z' },
    { kind: 'question', id: 'n3', key: 'GH-20', app: 'asf-gui', runId: RUN, count: 2, expiresAt: '2026-12-18T15:00:00Z' },
    { kind: 'run-pr', id: 'n4', key: 'GH-26', app: 'asf-gui', runId: RUN, title: 'Big change', prNumber: 40, prUrl: 'https://github.com/example/asf-gui/pull/40',
      tier: 'full-review', tierReasons: ['too-many-lines'], state: 'waiting', waitKind: 'review' },
    { kind: 'failed-run', id: 'n5', key: 'GH-23', app: 'asf-gui', runId: RUN, title: 'Broken lint', reason: 'checks', branch: 'factory/gh-23', branchUrl: null, prNumber: null, prUrl: null },
    { kind: 'session-pr', id: 'n6', app: 'asf-gui', key: null, prNumber: 33, prUrl: 'https://github.com/example/asf-gui/pull/33', branch: 'session/strip', title: 'Strip port', states: ['in_review'], sharedFiles: [] },
    { kind: 'session-review', id: 'n7', app: 'asf-gui', key: null, prNumber: 34, prUrl: 'https://github.com/example/asf-gui/pull/34', branch: 'session/review', title: 'Review me', headSha: 'abc', reviewBrief: {} },
    { kind: 'session-branch', id: 'n8', app: 'asf-gui', key: null, branch: 'session/loose', branchUrl: null },
    { kind: 'raised', id: 'n9', key: 'GH-30', app: 'asf-gui', raisedBy: 'security:scanner', evidence: 'checked', occurrences: 1 },
  ],
  briefsTotal: 1, openSessionPrs: 2, sessionLane: [], raisedTotal: 1, budget: ['Daily runs 9/10 used'],
} as unknown as NeedsYouResponse
const NEEDS = [...NEEDS_YOU.rows.map(toNeed), ...toBudgetNeeds(NEEDS_YOU.budget)]
const dn: ConsoleData = { ...d, needs: NEEDS }
const needRows = (c: HTMLElement) => [...c.querySelectorAll('[data-need-row]')].map(r => [r.getAttribute('data-need'), r.querySelector('.tag')?.textContent])

describe('needs-you rows on Home', () => {
  it('every needs-you kind is a row under Waiting on you, run PRs grouped by review tier', () => {
    const { container } = render(<Home d={dn} now={NOW} fetcher={never} />)
    expect(needRows(container)).toEqual([
      ['brief', 'GH-25'], ['question', 'GH-20'], ['run-pr', 'GH-26'], ['run-pr', 'GH-22'], ['failed-run', 'GH-23'],
      ['session-pr', 'session/strip'], ['session-review', 'session/review'], ['session-branch', 'session/loose'], ['raised', 'GH-30'], ['budget', '—'],
    ])
    expect(container.querySelector('[data-need="run-pr"] [data-sentence]')?.textContent).toBe('Pull request to review · tier full-review')
    // The item rows are all still there.
    expect(rows(container)).toEqual(['GH-20', 'GH-21', 'GH-25', 'GH-22', 'GH-23', 'GH-24'])
    // Waiting on you holds the two waiting items and all ten needs-you rows.
    expect(count('Waiting on you')).toBe('Waiting on you12')
    fireEvent.click(chip('Waiting on you'))
    expect(needRows(container)).toHaveLength(10)
    expect(rows(container)).toEqual(['GH-20', 'GH-25'])
    for (const other of ['Active', 'Blocked', 'Failed', 'Complete']) {
      fireEvent.click(chip(other))
      expect(needRows(container)).toEqual([])
    }
  })

  it('the needs-you count badge is on Waiting on you and equals the number of needs-you rows', () => {
    const { container } = render(<Home d={dn} now={NOW} fetcher={never} />)
    const badges = [...container.querySelectorAll('[data-needs-count]')]
    expect(badges).toHaveLength(1)
    expect(badges[0].closest('[data-chip]')?.getAttribute('data-chip')).toBe('Waiting on you')
    expect(badges[0].textContent).toBe(String(NEEDS.length))
    // Search narrows the rows, never the badge.
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search items' }), { target: { value: 'session' } })
    expect(needRows(container)).toHaveLength(3)
    expect(container.querySelector('[data-needs-count]')?.textContent).toBe(String(NEEDS.length))
  })

  it('selecting any row opens the shared ItemDetailPanel with that row\'s exact command and a Copy button', async () => {
    const { container } = render(<Home d={dn} now={NOW} fetcher={never} />)
    const all = [...container.querySelectorAll<HTMLElement>('[data-need-row], [data-row]')]
    expect(all).toHaveLength(NEEDS.length + d.items.length)
    for (const row of all) {
      await act(async () => { fireEvent.click(row) })
      const panels = container.querySelectorAll('[data-panel]')
      expect(panels).toHaveLength(1)
      const needId = row.getAttribute('data-need-row')
      const need = needId ? NEEDS[Number(needId.replace('need-', ''))] : null
      const key = need?.key ?? row.getAttribute('data-row')!
      expect(panels[0].getAttribute('data-panel')).toBe(key)
      const cmd = panels[0].querySelector('[data-row-command]')!
      const item = d.items.find(i => i.key === key)
      const expected = need ? need.cmd : itemCommand(key, item ? waitOf(item) : null)
      expect(cmd.querySelector('code')?.textContent).toBe(expected)
      expect(cmd.querySelector('button')?.getAttribute('aria-label')).toBe(`Copy: ${expected}`)
    }
    // The old Work drawer is gone.
    expect(container.querySelector('.drawer, [role="dialog"]')).toBeNull()
  })

  it('an open needs-you row stays the same row when live data reorders needs, and closes when it goes away', async () => {
    const brief = NEEDS.find(n => n.kind === 'brief')!
    const other = NEEDS.find(n => n.kind === 'question')!
    const { container, rerender } = render(<Home d={dn} now={NOW} fetcher={never} />)
    await act(async () => { fireEvent.click(container.querySelector('[data-need="brief"]')!) })
    const shownCmd = () => container.querySelector('[data-panel] [data-row-command] code')?.textContent
    expect(shownCmd()).toBe(brief.cmd)
    // A refresh drops the first row and reverses the rest: the panel still shows the brief.
    await act(async () => { rerender(<Home d={{ ...dn, needs: [...NEEDS].filter(n => n !== NEEDS[0]).reverse() }} now={NOW} fetcher={never} />) })
    expect(container.querySelector('[data-panel]')?.getAttribute('data-panel')).toBe(brief.key)
    expect(shownCmd()).toBe(brief.cmd)
    expect([...container.querySelectorAll('[data-need-row][aria-current="true"]')].map(r => r.getAttribute('data-need'))).toEqual(['brief'])
    // The brief is resolved: the panel closes instead of showing another row's command.
    await act(async () => { rerender(<Home d={{ ...dn, needs: [other] }} now={NOW} fetcher={never} />) })
    expect(container.querySelector('[data-panel]')).toBeNull()
    // It stays closed when an equal row comes back later.
    await act(async () => { rerender(<Home d={dn} now={NOW} fetcher={never} />) })
    expect(container.querySelector('[data-panel]')).toBeNull()
  })

  it('a needs-you read that failed shows on Home, with no badge', () => {
    const { container } = render(<Home d={{ ...dn, unavailable: { 'needs-you': 'failed' } }} now={NOW} fetcher={never} />)
    expect(container.querySelector('[data-read-unavailable="needs-you"]')?.textContent).toBe('Needs you unavailable: /v1/needs-you did not answer.')
    expect(container.querySelector('[data-needs-count]')).toBeNull()
    expect(needRows(container)).toEqual([])
  })
})
