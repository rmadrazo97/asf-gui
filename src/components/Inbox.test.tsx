// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HistoryView, LearnSuggestionsResponse, NeedsYouResponse, NeedsYouRow } from '../api.ts'
import { itemCommand } from '../commands.ts'
import { SAMPLE, type ConsoleData, type Item } from '../data.ts'
import { DecideContext, type DecideApi } from '../decide.ts'
import { GH102 } from '../fixtures.ts'
import { BLOCKED, HISTORY_PAGE, HISTORY_ROWS, QUESTION } from '../fixtures/v1-inbox.ts'
import { waitOf } from '../inbox.ts'
import { REFRESH_MS, toBudgetNeeds, toNeed } from '../live.ts'
import { Home, Inbox } from './Inbox.tsx'

afterEach(cleanup)

const NOW = new Date(2026, 11, 11, 15, 0).getTime()
const at = (daysAgo: number, hours = 0) => new Date(NOW - daysAgo * 86_400_000 - hours * 3_600_000).toISOString()
const base = SAMPLE.items[0]
const it_ = (key: string, title: string, state: string, wait: string | null, updatedAt: string, pr: number | null, text: string, who: string, step: string, percent: number): Item =>
  ({ ...base, key, title, state, wait, pr, updatedAt, app: 'asf-gui', updated: '', plain: { text, who }, progress: { percent, step } })
const d: ConsoleData = {
  ...SAMPLE,
  needs: [],
  items: [
    it_('GH-20', 'Answer the port question', 'running', 'answer', at(0, 1), null, 'Waiting for the person who asked to answer its questions', 'requester', 'plan', 16),
    it_('GH-21', 'Build the board', 'running', null, at(0, 2), null, 'Building the change', 'factory', 'build', 33),
    it_('GH-22', 'Wait for CI', 'in_review', 'ci', at(2), 31, 'Testing the change', 'factory', 'check', 50),
    // Live triaged rows have no run and no wait kind (see GH101 in fixtures.ts).
    { ...it_('GH-25', 'Merge Work into Home', 'triaged', null, at(0, 3), null, 'Waiting for the owner to accept the plan', 'owner', 'plan', 16), run: null },
  ],
  merged: [it_('GH-24', 'Old merged work', 'merged', null, at(20), 12, 'Merged', 'nobody', 'live', 100)],
}

/** The keys of the rows, in one section or in all. */
const rows = (c: HTMLElement, group?: string) => [...c.querySelectorAll(`${group ? `[data-group="${group}"] ` : ''}[data-row]`)].map(r => r.getAttribute('data-row'))
const row = (c: HTMLElement, key: string) => c.querySelector<HTMLElement>(`[data-row="${key}"]`)!
const text = (r: HTMLElement, f: string) => r.querySelector(`[data-${f}]`)?.textContent
const never = () => new Promise<Response>(() => {})
/** Opens the pane's Details, where the needs-you row's words and its exact command sit on the Inbox. */
const details = (c: HTMLElement) => {
  const t = c.querySelector<HTMLElement>('[data-panel] [data-details-toggle]')
  if (t && t.getAttribute('aria-expanded') !== 'true') fireEvent.click(t)
}
/** An older factory: no `/v1/history` (404), so Done shows `status.merged`; every other read hangs. */
const oldFactory = (url: string) => url === '/v1/history' ? Promise.resolve(new Response('{"error":"not found"}', { status: 404 })) : never()

describe('Requests', () => {
  it('has five groups in order and lists every request once, with the factory\'s sentence and percentage', async () => {
    const { container } = render(<Inbox d={d} now={NOW} fetcher={oldFactory} />)
    await act(async () => {})
    expect([...container.querySelectorAll('[data-group]')].map(g => [g.getAttribute('data-group'), g.querySelector('[data-count]')?.textContent]))
      .toEqual([['Needs you', '2'], ['Failed', '0'], ['Blocked', '0'], ['Working', '2'], ['Done', '1']])
    expect(rows(container, 'Needs you')).toEqual(['GH-20', 'GH-25'])
    expect(rows(container, 'Working')).toEqual(['GH-21', 'GH-22'])
    // An older factory has no history: Done shows the last merged requests, and says why.
    expect(rows(container, 'Done')).toEqual(['GH-24'])
    expect(container.querySelector('[data-history-old]')?.textContent).toBe('The last merged requests. Older history needs a newer factory.')
    for (const i of [...d.items, ...d.merged!]) {
      const r = row(container, i.key)
      expect([text(r, 'title'), text(r, 'sentence'), text(r, 'percent')]).toEqual([i.title, i.plain!.text, `${i.progress!.percent}%`])
    }
  })

  it('shows no sentence and no percentage when the factory sends none, and why work went back when it says so', () => {
    const { plain: _p, progress: _g, ...silent } = d.items[2]
    const back = { ...d.items[1], progress: { percent: 33, step: 'build', back: 'Back to Build: the tests failed' } }
    const { container } = render(<Inbox d={{ ...d, items: [silent, back] }} now={NOW} fetcher={never} />)
    const r = row(container, 'GH-22')
    expect([text(r, 'label'), text(r, 'sentence'), text(r, 'percent'), text(r, 'unavailable')]).toEqual(['in review', undefined, undefined, 'No sentence from the factory'])
    expect(text(row(container, 'GH-21'), 'back')).toBe('Back to Build: the tests failed')
  })

  it('says when a group is empty, and never calls an unknown one empty', async () => {
    const { container, rerender } = render(<Inbox d={{ ...d, items: [], merged: [] }} now={NOW} fetcher={oldFactory} />)
    await act(async () => {})
    const empty = () => [...container.querySelectorAll('[data-empty]')].map(e => e.textContent)
    expect(empty()).toEqual(['Nothing needs you.', 'Nothing failed.', 'Nothing is blocked.', 'Nothing is in progress.', 'Nothing has finished yet.'])
    rerender(<Inbox d={{ ...d, items: [], merged: null, unavailable: { 'needs-you': 'loading' } }} now={NOW} fetcher={oldFactory} />)
    // Needs you, Failed and Blocked are still loading: skeleton rows, no count, no empty line.
    expect(empty()).toEqual(['Nothing is in progress.', 'Nothing has finished yet.'])
    expect(container.querySelectorAll('[data-skeleton]')).toHaveLength(3)
    expect(container.querySelector('[data-group="Needs you"] [data-count]')).toBeNull()
  })

  it('while needs-you loads, Needs you is skeletons only and Catch up waits for it', async () => {
    const { container, rerender } = render(<Inbox d={{ ...d, unavailable: { 'needs-you': 'loading' } }} now={NOW} fetcher={oldFactory} />)
    await act(async () => {})
    // The requests that wait on a person are not drawn as rows yet (they would change once needs-you lands).
    expect(rows(container, 'Needs you')).toEqual([])
    expect(container.querySelector('[data-deck-head], [data-deck-start]')).toBeNull()
    rerender(<Inbox d={{ ...d, unavailable: { 'needs-you': 'failed' } }} now={NOW} fetcher={oldFactory} />)
    // Failed: the status items show, but the deck (whose cards need needs-you) stays closed.
    expect(rows(container, 'Needs you').length).toBeGreaterThan(0)
    expect(container.querySelector('[data-deck-head], [data-deck-start]')).toBeNull()
    rerender(<Inbox d={d} now={NOW} fetcher={oldFactory} />)
    expect(container.querySelector('[data-deck-head]')).toBeTruthy()
  })

  it('search narrows the rows and the counts of every group', async () => {
    const { container } = render(<Inbox d={d} now={NOW} fetcher={oldFactory} />)
    await act(async () => {})
    const box = screen.getByRole('searchbox', { name: 'Search requests' })
    fireEvent.change(box, { target: { value: 'merge' } })
    expect(rows(container)).toEqual(['GH-25', 'GH-24'])
    expect([...container.querySelectorAll('[data-count]')].map(c => c.textContent)).toEqual(['1', '0', '0', '0', '1'])
    fireEvent.change(box, { target: { value: 'nothing like this' } })
    expect(rows(container)).toEqual([])
    expect(container.querySelector('[data-empty]')?.textContent).toBe('No requests match.')
  })

  it('Escape does not close the panel while typing in the search box', async () => {
    const { container } = render(<Inbox d={d} now={NOW} fetcher={never} />)
    await act(async () => { fireEvent.click(container.querySelector('[data-row="GH-22"]')!) })
    const box = screen.getByRole('searchbox', { name: 'Search requests' })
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
    expect(split.className).toContain('ix-split')
    expect([...split.children].map(c => c.hasAttribute('data-list') || c.querySelector('[data-list]') ? 'list' : c.hasAttribute('data-panel') ? 'panel' : '?')).toEqual(['list', 'panel'])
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
    // The list's own reads (Done's history, the suggestions) are left out: this is about the open item's.
    const f = (url: string, init?: RequestInit) => { if (url !== '/v1/history' && url !== '/v1/learn/suggestions') calls.push({ url, signal: init?.signal }); return never() }
    const { container } = render(<Inbox d={d} now={NOW} fetcher={f} />)
    expect(calls).toEqual([])
    await act(async () => { fireEvent.click(container.querySelector('[data-row="GH-20"]')!) })
    expect(calls.map(c => c.url).sort()).toEqual(['/v1/items/GH-20/explain.json', '/v1/status'])
    // A read still in flight is not started again; one with no answer within 12 s is aborted as failed.
    await act(async () => { await vi.advanceTimersByTimeAsync(11_999) })
    expect(calls).toHaveLength(2)
    expect(calls.some(c => c.signal?.aborted)).toBe(false)
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(calls.every(c => c.signal?.aborted)).toBe(true)
    // The next tick reads the item again; explain.json is never read twice.
    await act(async () => { await vi.advanceTimersByTimeAsync(3_000) })
    expect(calls.map(c => c.url).sort()).toEqual(['/v1/items/GH-20/explain.json', '/v1/status', '/v1/status'])
    await act(async () => { fireEvent.keyDown(window, { key: 'Escape' }) })
    expect(calls.every(c => c.signal?.aborted)).toBe(true)
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    expect(calls).toHaveLength(3)
  })

  it('polls again after each answer', async () => {
    vi.useFakeTimers()
    const urls: string[] = []
    const f = async (url: string) => { if (url !== '/v1/history' && url !== '/v1/learn/suggestions') urls.push(url); return new Response('{}', { status: 500 }) }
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
const needRows = (c: HTMLElement) => [...c.querySelectorAll('[data-need]')].map(r => [r.getAttribute('data-need'), r.getAttribute('data-row')])

describe('needs-you rows', () => {
  it('a failed run whose pull request merged carries a "PR merged" tag; one without prMerged does not', () => {
    const merged = toNeed({ kind: 'failed-run', id: 'n10', key: 'GH-31', app: 'asf-gui', runId: RUN, title: 'Old fix', reason: 'checks', branch: 'factory/gh-31',
      branchUrl: null, prNumber: 41, prUrl: 'https://github.com/example/asf-gui/pull/41', prMerged: true } as NeedsYouRow)
    const { container } = render(<Home d={{ ...dn, needs: [...NEEDS, merged] }} now={NOW} fetcher={never} />)
    expect(row(container, 'GH-31').querySelector('[data-pr-merged]')?.textContent).toBe('PR merged')
    expect(row(container, 'GH-23').querySelector('[data-pr-merged]')).toBeNull()
  })

  it('an agent-raised row says so once, on its amber chip, not again before its sentence', () => {
    const { container } = render(<Home d={dn} now={NOW} fetcher={never} />)
    const r = row(container, 'GH-30')
    expect([...r.querySelectorAll('[data-label]')].map(e => e.textContent)).toEqual(['Agent-raised'])
    expect(r.querySelector('[data-raised]')?.hasAttribute('data-label')).toBe(true)
    // The line under the title is the factory's sentence alone.
    expect(r.querySelector('.ix-d')?.textContent).toBe('Agent-raised by security:scanner · evidence checked')
  })

  it('every needs-you kind is one row in its group, run PRs grouped by review tier, and its request is not listed again', () => {
    const { container } = render(<Home d={dn} now={NOW} fetcher={never} />)
    // Budget lines are info rows at the top of Needs you; a failed run is under Failed.
    expect(needRows(container)).toEqual([
      ['budget', '—'], ['brief', 'GH-25'], ['question', 'GH-20'], ['run-pr', 'GH-26'], ['run-pr', 'GH-22'],
      ['session-pr', 'session/strip'], ['session-review', 'session/review'], ['session-branch', 'session/loose'], ['raised', 'GH-30'], ['failed-run', 'GH-23'],
    ])
    expect(rows(container, 'Needs you')).toHaveLength(NEEDS.length - 1)
    expect(rows(container, 'Failed')).toEqual(['GH-23'])
    // The budget line is not counted.
    expect(container.querySelector('[data-group="Needs you"] [data-count]')?.textContent).toBe(String(NEEDS.length - 2))
    expect(rows(container, 'Working')).toEqual(['GH-21'])
    const all = rows(container)
    expect(new Set(all).size).toBe(all.length)
    expect(text(row(container, 'GH-25'), 'sentence')).toBe('Waiting for the owner to accept the plan')
  })

  it('a finished change says what the row is, and the reason the factory gives (never the hand-over twice)', () => {
    const reason = "Needs the owner's decision: the check found a risk"
    const pr = NEEDS.find(n => n.key === 'GH-26')!
    const { container, rerender } = render(<Home d={{ ...dn, needs: [{ ...pr, handOver: { state: 'decision', reason } }] }} now={NOW} fetcher={never} />)
    expect([text(row(container, 'GH-26'), 'label'), text(row(container, 'GH-26'), 'title'), text(row(container, 'GH-26'), 'sentence')]).toEqual(['Pull request to review', 'Big change', reason])
    rerender(<Home d={{ ...dn, needs: [{ ...pr, handOver: { state: 'ready', reason: 'Ready. Waiting for the owner to approve.' } }] }} now={NOW} fetcher={never} />)
    expect(text(row(container, 'GH-26'), 'label')).toBe('Pull request to review')
  })

  it('selecting any row opens the shared ItemDetailPanel with that row\'s exact command and a Copy button', async () => {
    const { container } = render(<Home d={dn} now={NOW} fetcher={oldFactory} />)
    await act(async () => {})
    const all = [...container.querySelectorAll<HTMLElement>('[data-row]')]
    expect(all).toHaveLength(NEEDS.length + 2)
    for (const r of all) {
      await act(async () => { fireEvent.click(r) })
      const panels = container.querySelectorAll('[data-panel]')
      expect(panels).toHaveLength(1)
      const key = r.getAttribute('data-row')!
      const need = NEEDS.find(n => n.kind === r.getAttribute('data-need') && n.key === key)
      expect(panels[0].getAttribute('data-panel')).toBe(key)
      expect([...container.querySelectorAll('[data-row][aria-current="true"]')]).toEqual([r])
      details(container)
      const cmd = panels[0].querySelector('[data-row-command]')!
      const item = d.items.find(i => i.key === key)
      const expected = need ? need.cmd : itemCommand(key, item ? waitOf(item) : null)
      expect(cmd.querySelector('code')?.textContent).toBe(expected)
      expect(cmd.querySelector('button')?.getAttribute('aria-label')).toBe(`Copy: ${expected}`)
    }
    // The old Work drawer is gone.
    expect(container.querySelector('.drawer, [role="dialog"]')).toBeNull()
  })

  it('a row of a listed request has a link, and the link opens the same row with the same command', async () => {
    const onLink = vi.fn()
    const { container, unmount } = render(<Home d={dn} now={NOW} fetcher={never} onLink={onLink} />)
    await act(async () => { fireEvent.click(row(container, 'GH-22')) })
    expect(onLink).toHaveBeenLastCalledWith('GH-22')
    // A needs-you row with a key links to it too (an agent's raised item); a row with no key leaves the link out.
    await act(async () => { fireEvent.click(row(container, 'GH-30')) })
    expect(onLink).toHaveBeenLastCalledWith('GH-30')
    await act(async () => { fireEvent.click(row(container, 'session/strip')) })
    expect(onLink).toHaveBeenLastCalledWith(null)
    unmount()
    for (const [key, cmd] of [['GH-22', 'gh pr view https://github.com/example/asf-gui/pull/31'], ['GH-24', 'factory status GH-24']]) {
      const { container: c } = render(<Home d={dn} now={NOW} fetcher={oldFactory} link={key} onLink={onLink} />)
      await act(async () => {})
      details(c)
      expect(c.querySelector('[data-panel] [data-row-command] code')?.textContent).toBe(cmd)
      expect(c.querySelector('[data-row][aria-current="true"]')?.getAttribute('data-row')).toBe(key)
      cleanup()
    }
  })

  it('a row that goes away leaves its linked request open in its new section', async () => {
    const brief = NEEDS.find(n => n.kind === 'brief')!
    // The link goes back in as it does in App, so the click itself opens the needs-you row.
    const Linked = ({ needs }: { needs: typeof NEEDS }) => {
      const [link, setLink] = useState<string | null>(null)
      return <Home d={{ ...dn, needs }} now={NOW} fetcher={never} link={link} onLink={setLink} />
    }
    const { container, rerender } = render(<Linked needs={[brief]} />)
    const panel = () => container.querySelector('[data-panel]')
    await act(async () => { fireEvent.click(row(container, 'GH-25')) })
    details(container)
    expect([panel()?.getAttribute('data-panel-need'), panel()?.querySelector('[data-row-command] code')?.textContent]).toEqual(['brief', brief.cmd])
    await act(async () => { rerender(<Linked needs={[]} />) })
    expect([panel()?.getAttribute('data-panel'), panel()?.hasAttribute('data-panel-need')]).toEqual(['GH-25', false])
    expect(rows(container, 'Needs you')).toContain('GH-25')
  })

  it('a row about a listed request says what it asks, so two rows of one request differ', () => {
    const of = (over: object) => toNeed({ app: 'asf-gui', key: 'GH-21', prNumber: 33, branch: 'session/GH-21', title: 'Strip port', states: [], ...over } as never)
    const needs = [of({ kind: 'session-pr' }), of({ kind: 'session-review' }), of({ kind: 'raised', raisedBy: 'security:scanner', evidence: 'checked' }), of({ kind: 'brief' }), of({ kind: 'run-pr' })]
    const { container } = render(<Home d={{ ...dn, needs }} now={NOW} fetcher={never} />)
    const shown = [...container.querySelectorAll<HTMLElement>('[data-row="GH-21"]')]
    expect(shown.map(r => [text(r, 'label'), text(r, 'ask')])).toEqual([
      ['Brief to accept', undefined], ['Pull request to review', undefined], ['Session', 'Session pull request #33: Strip port'],
      ['Session', 'Review session pull request #33: Strip port'], ['Agent-raised', 'Agent-raised by security:scanner · evidence checked'],
    ])
    // The request's own title, sentence and percentage stay the factory's on each of them.
    for (const r of shown) expect([text(r, 'title'), text(r, 'sentence'), text(r, 'percent')]).toEqual(['Build the board', 'Building the change', '33%'])
  })

  it('opening one of two budget lines selects only that line', async () => {
    const { container } = render(<Home d={{ ...dn, needs: toBudgetNeeds(['Daily runs 9/10 used', 'Daily spend $9/$10 used']) }} now={NOW} fetcher={never} />)
    await act(async () => { fireEvent.click(container.querySelectorAll('[data-need="budget"]')[1]) })
    expect([...container.querySelectorAll('[data-row][aria-current="true"]')].map(r => text(r as HTMLElement, 'title'))).toEqual(['Daily spend $9/$10 used'])
    details(container)
    expect(container.querySelector('[data-need-detail]')?.textContent).toContain('Daily spend $9/$10 used')
  })

  it('rows that cannot be told apart never leave one behind after a refresh', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const of = (app: string) => toNeed({ kind: 'deploy-key', app } as never)
    const at_ = (...apps: string[]) => <Home d={{ ...dn, items: [], needs: apps.map(of) }} now={NOW} fetcher={never} />
    const { container, rerender } = render(at_('a', 'b'))
    const apps = () => [...container.querySelectorAll('[data-need] [data-app]')].map(e => e.textContent)
    for (const next of [['c', 'b'], ['c']]) { rerender(at_(...next)); expect(apps()).toEqual(next) }
    expect(error).not.toHaveBeenCalled()
    error.mockRestore()
  })

  it('an open needs-you row stays the same row when live data reorders needs, and closes when it goes away', async () => {
    const brief = NEEDS.find(n => n.kind === 'brief')!
    const other = NEEDS.find(n => n.kind === 'question')!
    const { container, rerender } = render(<Home d={dn} now={NOW} fetcher={never} />)
    await act(async () => { fireEvent.click(container.querySelector('[data-need="brief"]')!) })
    const shownCmd = () => { details(container); return container.querySelector('[data-panel] [data-row-command] code')?.textContent }
    expect(shownCmd()).toBe(brief.cmd)
    // A refresh drops the first row and reverses the rest: the panel still shows the brief.
    await act(async () => { rerender(<Home d={{ ...dn, needs: [...NEEDS].filter(n => n !== NEEDS[0]).reverse() }} now={NOW} fetcher={never} />) })
    expect(container.querySelector('[data-panel]')?.getAttribute('data-panel')).toBe(brief.key)
    expect(shownCmd()).toBe(brief.cmd)
    expect([...container.querySelectorAll('[data-need][aria-current="true"]')].map(r => r.getAttribute('data-need'))).toEqual(['brief'])
    // The brief is resolved: the panel closes instead of showing another row's command.
    await act(async () => { rerender(<Home d={{ ...dn, needs: [other] }} now={NOW} fetcher={never} />) })
    expect(container.querySelector('[data-panel]')).toBeNull()
    // It stays closed when an equal row comes back later.
    await act(async () => { rerender(<Home d={dn} now={NOW} fetcher={never} />) })
    expect(container.querySelector('[data-panel]')).toBeNull()
  })

  it('a needs-you read that failed shows in its section, with no count', () => {
    const { container } = render(<Home d={{ ...dn, unavailable: { 'needs-you': 'failed' } }} now={NOW} fetcher={never} />)
    expect(container.querySelector('[data-read-unavailable="needs-you"]')?.textContent).toBe('Needs you unavailable: /v1/needs-you did not answer.')
    expect(container.querySelector('[data-group="Needs you"] [data-count]')).toBeNull()
    expect(needRows(container)).toEqual([])
    // The factory's own sentences still say who waits on a person.
    expect(rows(container, 'Needs you')).toEqual(['GH-20', 'GH-25'])
  })
})

describe('a request that was taken back, on an older factory (status.merged)', () => {
  const gone: Item = { ...it_('GH-3', 'Add a banner', 'merged', null, at(3), 12, 'Taken back by GH-5', 'nobody', 'live', 100), takenBackBy: 'GH-5' }
  const undo = it_('GH-5', 'Undo the banner', 'merged', null, at(1), 13, 'Merged', 'nobody', 'live', 100)
  const page = async () => {
    const c = render(<Home d={{ ...d, merged: [undo, gone] }} now={NOW} fetcher={oldFactory} />).container
    await act(async () => {})
    return c
  }

  it('says "Taken back", with no percentage and the factory\'s sentence, and a link to the request that did it', async () => {
    const c = await page(), r = row(c, 'GH-3')
    expect([text(r, 'label'), text(r, 'sentence'), text(r, 'percent')]).toEqual(['Taken back', 'Taken back by GH-5', undefined])
    const a = r.querySelector('[data-sentence] a')!
    expect([a.textContent, a.getAttribute('href'), a.closest('button')]).toEqual(['GH-5', '#inbox/GH-5', null])
    // One that is live stays as it is.
    const live = row(c, 'GH-5')
    expect([text(live, 'label'), text(live, 'sentence'), text(live, 'percent'), live.querySelector('a')]).toEqual(['Live', 'Merged', '100%', null])
  })

  it('opens its panel, which says the same with the same link; the link itself does not open the row', async () => {
    const c = await page()
    await act(async () => { fireEvent.click(row(c, 'GH-3').querySelector('[data-sentence] a')!) })
    expect(c.querySelector('[data-panel]')).toBeNull()
    await act(async () => { fireEvent.click(row(c, 'GH-3')) })
    const header = c.querySelector('[data-panel="GH-3"] [data-pane-line]')!
    expect(header.textContent).toContain('Taken back by GH-5')
    expect(header.textContent).not.toContain('Merged')
    expect(header.querySelector('a')?.getAttribute('href')).toBe('#inbox/GH-5')
  })
})

/* ---------- the Inbox screen (PRD §4.1, §4.2, §4.7) ---------- */

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }))
/** The factory's reads in the vendored shapes: history and suggestions as given; any other read hangs. */
function serve({ history = HISTORY_PAGE, suggestions = null, status }: {
  history?: HistoryView | Response; suggestions?: LearnSuggestionsResponse | null; status?: (key: string) => unknown
} = {}) {
  const calls: { url: string; body: Record<string, unknown> }[] = []
  const f = (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {}
    calls.push({ url, body })
    if (url === '/v1/history') return history instanceof Response ? Promise.resolve(history.clone()) : json(body.before ? { items: [], next: null } : history)
    if (url === '/v1/learn/suggestions') return suggestions ? json(suggestions) : json({ error: { code: 'not-found', message: 'no such action' } }, 404)
    if (url === '/v1/status' && status && typeof body.key === 'string') {
      const answer = status(body.key)
      return answer instanceof Response ? Promise.resolve(answer.clone()) : json(answer)
    }
    return never()
  }
  return { f, calls }
}
const settle = () => act(async () => {})
const group = (c: HTMLElement, name: string) => c.querySelector<HTMLElement>(`[data-group="${name}"]`)

describe('Done (history)', () => {
  it('lists the finished requests with how each one ended, "Untitled" for a missing title, and N+ while there are more', async () => {
    const { f, calls } = serve()
    const { container } = render(<Home d={{ ...d, merged: null }} now={NOW} fetcher={f} />)
    await settle()
    expect(calls.find(c => c.url === '/v1/history')?.body).toEqual({ states: ['merged', 'taken-back', 'cancelled', 'expired'], limit: 50 })
    expect(rows(container, 'Done')).toEqual(['SHOP-12', 'SHOP-11', 'SHOP-10', 'SHOP-9'])
    expect(group(container, 'Done')?.querySelector('[data-count]')?.textContent).toBe('4+')
    const line = (k: string) => { const r = row(container, k); return [text(r, 'title'), text(r, 'label'), text(r, 'sentence')] }
    expect(line('SHOP-12')).toEqual(['Add a sitemap', 'Merged', undefined])
    // No title: named by its key, which then shows once.
    expect(line('SHOP-10')).toEqual(['SHOP-10', 'Cancelled', 'killed'])
    expect(line('SHOP-9')).toEqual(['Old idea', 'Expired', 'expired'])
    expect(line('SHOP-11')).toEqual(['Inline the fonts', 'Taken back', 'Taken back by SHOP-13'])
    expect(row(container, 'SHOP-10').querySelector('[data-untitled]')).toBeTruthy()
    expect(row(container, 'SHOP-10').querySelector('[data-request-key]')).toBeNull()
    expect(row(container, 'SHOP-11').querySelector('[data-sentence] a')?.getAttribute('href')).toBe('#inbox/SHOP-13')
    // The pull request links out to GitHub only.
    const pr = row(container, 'SHOP-12').querySelector('[data-pr-link]')!
    expect([pr.getAttribute('href'), pr.getAttribute('rel'), pr.getAttribute('target')]).toEqual([HISTORY_ROWS.merged.prUrl, 'noopener noreferrer', '_blank'])
  })

  it('a pull request address that is not GitHub\'s is text, never a link', async () => {
    const { f } = serve({ history: { items: [{ ...HISTORY_ROWS.merged, prUrl: 'https://github.com.evil.example/x' }], next: null } })
    const { container } = render(<Home d={d} now={NOW} fetcher={f} />)
    await settle()
    expect(row(container, 'SHOP-12').querySelector('a')).toBeNull()
    expect(row(container, 'SHOP-12').querySelector('[data-pr-text]')?.textContent).toBe('Pull request')
  })

  it('Load older shows whenever next is set, also after an empty page, and reads the page before', async () => {
    const { f, calls } = serve({ history: { items: [], next: HISTORY_PAGE.next } })
    const { container } = render(<Home d={d} now={NOW} fetcher={f} />)
    await settle()
    expect(text(group(container, 'Done')!, 'empty')).toBe('Nothing has finished yet.')
    await act(async () => { fireEvent.click(container.querySelector('[data-load-older]')!) })
    expect(calls.filter(c => c.url === '/v1/history').at(-1)?.body.before).toBe(HISTORY_PAGE.next)
    // That was the last page: no more Load older, and the count is exact.
    expect(container.querySelector('[data-load-older]')).toBeNull()
    expect(group(container, 'Done')?.querySelector('[data-count]')?.textContent).toBe('0')
  })

  it('one app\'s Inbox reads history for that app, and shows the factory\'s message when it does not know the app', async () => {
    const { f, calls } = serve({ history: new Response(JSON.stringify({ error: { code: 'not-found', rule: 'unknown-app', message: 'unknown app' } }), { status: 404 }) })
    const { container } = render(<Home d={d} now={NOW} fetcher={f} app="nope" />)
    await settle()
    expect(calls.find(c => c.url === '/v1/history')?.body.app).toBe('nope')
    expect(container.querySelector('[data-history-not-found]')?.textContent).toBe('unknown app')
  })

  it('a failed read says so; failed items are never asked for, so no key shows twice', async () => {
    const { f, calls } = serve({ history: new Response('{}', { status: 500 }) })
    const { container } = render(<Home d={d} now={NOW} fetcher={f} />)
    await settle()
    expect(container.querySelector('[data-history-unavailable]')?.textContent).toBe('Done unavailable: /v1/history did not answer.')
    expect(calls.find(c => c.url === '/v1/history')?.body.states).not.toContain('failed')
  })

  it('a failed re-read keeps Done and says it may be out of date; a failed Load older says so beside the button', async () => {
    vi.useFakeTimers()
    try {
      let history: HistoryView | Response = HISTORY_PAGE
      const calls: string[] = []
      const f = (url: string, init?: RequestInit) => {
        if (url !== '/v1/history') return never()
        const before = !!JSON.parse(String(init?.body)).before
        calls.push(before ? 'older' : 'first')
        if (before) return json({}, 503)
        return history instanceof Response ? Promise.resolve(history.clone()) : json(history)
      }
      const { container } = render(<Home d={d} now={NOW} fetcher={f} />)
      await settle()
      expect(container.querySelector('[data-history-stale]')).toBeNull()
      await act(async () => { fireEvent.click(container.querySelector('[data-load-older]')!) })
      expect(calls).toEqual(['first', 'older'])
      expect(container.querySelector('[data-older-failed]')?.textContent).toBe('Older requests could not be read.')
      history = new Response('{}', { status: 500 })
      await act(async () => { await vi.advanceTimersByTimeAsync(REFRESH_MS) })
      expect(container.querySelector('[data-history-stale]')?.textContent).toBe('Done may be out of date: /v1/history did not answer.')
      expect(rows(container, 'Done')).toEqual(['SHOP-12', 'SHOP-11', 'SHOP-10', 'SHOP-9'])
    } finally { vi.useRealTimers() }
  })

  it('in one app\'s Inbox, a taken-back row links to the request that took it back in that app', async () => {
    const { f } = serve()
    const { container } = render(<Home d={d} now={NOW} fetcher={f} app="shop" />)
    await settle()
    expect(row(container, 'SHOP-11').querySelector('[data-sentence] a')?.getAttribute('href')).toBe('#app/shop/inbox/SHOP-13')
  })

  it('opens a Done row in the detail panel, with its key in the link', async () => {
    const { f } = serve()
    // The link goes back in as it does in App.
    const Linked = () => {
      const [link, setLink] = useState<string | null>(null)
      return <><Home d={d} now={NOW} fetcher={f} link={link} onLink={setLink} /><output data-link>{link}</output></>
    }
    const { container } = render(<Linked />)
    await settle()
    await act(async () => { fireEvent.click(row(container, 'SHOP-10')) })
    expect(container.querySelector('[data-link]')?.textContent).toBe('SHOP-10')
    expect(container.querySelector('[data-panel="SHOP-10"]')).toBeTruthy()
  })
})

describe('filters, search and scope', () => {
  it('each filter shows only its group; All shows every group in order', async () => {
    const { f } = serve()
    const { container } = render(<Home d={dn} now={NOW} fetcher={f} />)
    await settle()
    const groups = () => [...container.querySelectorAll('[data-group]')].map(g => g.getAttribute('data-group'))
    expect(groups()).toEqual(['Needs you', 'Failed', 'Blocked', 'Working', 'Done'])
    const filters = [...container.querySelectorAll('[data-filter]')].map(b => [b.textContent, b.getAttribute('aria-pressed')])
    expect(filters).toEqual([['All', 'true'], ['Needs you8', 'false'], ['Failed1', 'false'], ['Blocked0', 'false'], ['Working1', 'false'], ['Done4+', 'false']])
    for (const [id, name] of [['failed', 'Failed'], ['blocked', 'Blocked'], ['working', 'Working'], ['done', 'Done'], ['needs', 'Needs you']]) {
      fireEvent.click(container.querySelector(`[data-filter="${id}"]`)!)
      expect(groups()).toEqual([name])
    }
    fireEvent.click(container.querySelector('[data-filter="all"]')!)
    expect(groups()).toHaveLength(5)
  })

  it('search says it covers loaded rows only while Done has more pages', async () => {
    const { f } = serve()
    const { container } = render(<Home d={d} now={NOW} fetcher={f} />)
    await settle()
    expect(container.querySelector('[data-search-note]')).toBeNull()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search requests' }), { target: { value: 'fonts' } })
    expect(rows(container)).toEqual(['SHOP-11'])
    expect(container.querySelector('[data-search-note]')?.textContent).toContain('Load older')
  })

  it('the app filter shows on the all-apps scope only, and narrows every group', async () => {
    const { f } = serve()
    const { container, rerender } = render(<Home d={d} now={NOW} fetcher={f} />)
    await settle()
    const select = container.querySelector<HTMLSelectElement>('[data-app-filter]')!
    expect([...select.options].map(o => o.value)).toEqual(['', 'asf-gui', 'shop'])
    fireEvent.change(select, { target: { value: 'shop' } })
    expect(rows(container)).toEqual(['SHOP-12', 'SHOP-11', 'SHOP-10', 'SHOP-9'])
    expect(rows(container, 'Working')).toEqual([])
    rerender(<Home d={d} now={NOW} fetcher={f} app="asf-gui" />)
    expect(container.querySelector('[data-app-filter]')).toBeNull()
    // One app's rows carry no app chip.
    expect(container.querySelector('[data-row] [data-app]')).toBeNull()
  })
})

describe('the app filter', () => {
  it('lets go once its app has no rows, so the list is never stuck on a filter with no control', async () => {
    const { f } = serve({ history: { items: [], next: null } })
    const two: ConsoleData = { ...d, merged: null, items: [...d.items, { ...d.items[1], key: 'SHOP-70', app: 'shop' }] }
    const { container, rerender } = render(<Home d={two} now={NOW} fetcher={f} />)
    await settle()
    fireEvent.change(container.querySelector<HTMLSelectElement>('[data-app-filter]')!, { target: { value: 'shop' } })
    expect(rows(container)).toEqual(['SHOP-70'])
    // shop's last row finishes: one app is left, the select goes, and so does the filter.
    rerender(<Home d={{ ...two, items: d.items }} now={NOW} fetcher={f} />)
    expect(container.querySelector('[data-app-filter]')).toBeNull()
    expect(rows(container, 'Working')).toEqual(['GH-21', 'GH-22'])
  })
})

describe('rows', () => {
  const blocked = toNeed(BLOCKED as unknown as NeedsYouRow)
  const question = toNeed({ ...QUESTION, title: undefined, expiresAt: new Date(NOW + 30 * 3_600_000).toISOString() } as unknown as NeedsYouRow)

  it('show the expiry tag, in red under 24 h, and none without expiresAt', () => {
    const soon = { ...blocked, expiresAt: new Date(NOW + 3 * 3_600_000).toISOString() }
    const { container } = render(<Home d={{ ...d, items: [], needs: [soon, question, ...toBudgetNeeds(['Daily runs 9/10 used'])] }} now={NOW} fetcher={never} />)
    const tag = (k: string) => { const e = row(container, k).querySelector('[data-expires]'); return e && [e.textContent, e.getAttribute('data-expires'), e.querySelector('.sr-only')?.textContent] }
    // The chip shows the short words; the start of the sentence is read out with them.
    expect(tag('SHOP-40')).toEqual(['expires in 3 h', 'soon', 'expires in '])
    expect(tag('SHOP-20')).toEqual(['expires in 30 h', 'later', 'expires in '])
    expect(container.querySelector('[data-need="budget"] [data-expires]')).toBeNull()
    // The question has no title: named by its key, never its text.
    expect(text(row(container, 'SHOP-20'), 'title')).toBe('SHOP-20')
  })

  it('are list items whose one button is the title', () => {
    const { container } = render(<Home d={dn} now={NOW} fetcher={never} />)
    for (const r of container.querySelectorAll('[data-row]')) {
      expect(r.tagName).toBe('LI')
      expect(r.querySelectorAll('button')).toHaveLength(1)
      expect(r.querySelector('button')?.hasAttribute('data-title')).toBe(true)
    }
  })

  it('show agent text as text, never as HTML', () => {
    const html = '<img src=x onerror="alert(1)"><b>bold</b>'
    const hostile = { ...blocked, title: html, text: html, blocker: { kind: 'other' as const, reason: html } }
    const { container } = render(<Home d={{ ...d, items: [], needs: [hostile], paused: true, pauseReason: html }} now={NOW} fetcher={never} />)
    expect(container.querySelector('img')).toBeNull()
    expect([...container.querySelectorAll('b')].map(b => b.textContent)).not.toContain('bold')
    expect(text(row(container, 'SHOP-40'), 'title')).toBe(html)
    expect(text(row(container, 'SHOP-40'), 'sentence')).toBe(html)
    expect(container.querySelector('[data-pause-reason]')?.textContent).toBe(html)
  })
})

describe('suggestions', () => {
  const SUGGESTIONS: LearnSuggestionsResponse = { suggestions: [
    { app: 'shop', route: 'direct', accepted: 4, days: 30, rule: { app: 'shop', routes: ['direct'], requesters: ['owner'], expires: '2027-01-17' }, snippet: 'autoAccept:\n  routes: [direct]' },
    { app: 'asf-gui', route: 'brief', accepted: 1, days: 30, rule: { app: 'asf-gui', routes: ['brief'], requesters: ['owner'], expires: '2027-01-17' }, snippet: 'autoAccept: brief' },
  ] }

  it('show under Needs you, read-only, with the snippet to copy; not counted, not rows', async () => {
    const { f } = serve({ suggestions: SUGGESTIONS })
    const { container } = render(<Home d={d} now={NOW} fetcher={f} />)
    await settle()
    expect([...container.querySelectorAll('[data-group]')].map(g => g.getAttribute('data-group'))).toEqual(['Needs you', 'Suggestions', 'Failed', 'Blocked', 'Working', 'Done'])
    const shown = [...container.querySelectorAll('[data-suggestion]')]
    expect(shown.map(s => s.querySelector('[data-snippet]')?.textContent)).toEqual(['autoAccept:\n  routes: [direct]', 'autoAccept: brief'])
    expect(shown[0].textContent).toContain('4 briefs accepted unchanged in 30 days')
    expect(shown[0].querySelector('button')?.getAttribute('aria-label')).toBe('Copy: autoAccept:\n  routes: [direct]')
    expect(container.querySelectorAll('[data-suggestion][data-row]')).toHaveLength(0)
    // Drawn like the rows: a static list item with the violet mark, and the app chip on the all-apps scope.
    expect(shown.every(s => s.matches('ul.ix-rows > li.ix-row.static') && s.querySelector('.ix-ri[data-tone="a"]'))).toBe(true)
    expect(shown.map(s => s.querySelector('[data-app]')?.textContent)).toEqual(['shop', 'asf-gui'])
  })

  it('show only the app\'s own in one app\'s Inbox, and hide when the read fails', async () => {
    const { f } = serve({ suggestions: SUGGESTIONS })
    const { container } = render(<Home d={d} now={NOW} fetcher={f} app="shop" />)
    await settle()
    expect(container.querySelectorAll('[data-suggestion]')).toHaveLength(1)
    cleanup()
    const failed = render(<Home d={d} now={NOW} fetcher={serve().f} />)
    await settle()
    expect(failed.container.querySelector('[data-group="Suggestions"]')).toBeNull()
  })
})

describe('loading, deep links and banners', () => {
  it('before any read shows skeleton rows, or says the factory can\'t be reached', () => {
    const { container, rerender } = render(<Home d={d} now={NOW} fetcher={never} loaded={false} />)
    expect(container.querySelector('[data-not-loaded="connecting"]')?.textContent).toBe('Connecting to the factory…')
    expect(container.querySelector('[data-skeleton]')).toBeTruthy()
    expect(container.querySelector('[data-row]')).toBeNull()
    rerender(<Home d={d} now={NOW} fetcher={never} loaded={false} offline />)
    expect(container.querySelector('[data-not-loaded="offline"]')?.textContent).toBe("Nothing to show: the factory can't be reached.")
  })

  it('a key found nowhere is asked for once with status {key}, and opens when the factory knows it (an old Done link)', async () => {
    const onLink = vi.fn()
    const { f, calls } = serve({ history: { items: [], next: null }, status: key => ({ ...GH102, item: { ...GH102.item, key } }) })
    const { container } = render(<Home d={d} now={NOW} fetcher={f} link="GH-77" onLink={onLink} />)
    await settle()
    await settle()
    expect(calls.filter(c => c.url === '/v1/status' && c.body.key === 'GH-77').length).toBeGreaterThanOrEqual(1)
    expect(container.querySelector('[data-panel="GH-77"]')).toBeTruthy()
    expect(onLink).not.toHaveBeenCalled()
  })

  it('an old Done link to a merged request opened by status {key} shows its outcome card, not the unknown one', async () => {
    const { f } = serve({ history: { items: [], next: null }, status: key => ({ ...GH102, item: { ...GH102.item, key, state: 'merged' } }) })
    const { container } = render(<Home d={d} now={NOW} fetcher={f} link="GH-77" />)
    await settle()
    await settle()
    expect(container.querySelector('[data-panel="GH-77"] [data-card="ended"] [data-lapse="merged"]')).toBeTruthy()
    expect(container.querySelector('[data-card="unknown"]')).toBeNull()
  })

  it('a key the factory does not know is asked for once, across ticks, and the link is dropped once', async () => {
    vi.useFakeTimers()
    try {
      const onLink = vi.fn()
      const { f, calls } = serve({ history: { items: [], next: null }, status: () => new Response(JSON.stringify({ error: { code: 'not-found', message: 'no such item' } }), { status: 404 }) })
      const { container } = render(<Home d={d} now={NOW} fetcher={f} link="GH-77" onLink={onLink} />)
      await settle()
      await settle()
      await act(async () => { await vi.advanceTimersByTimeAsync(REFRESH_MS) })
      expect(calls.filter(c => c.url === '/v1/status' && c.body.key === 'GH-77')).toHaveLength(1)
      expect(onLink.mock.calls).toEqual([[null]])
      expect(container.querySelector('[data-panel]')).toBeNull()
    } finally { vi.useRealTimers() }
  })

  it('one app\'s Inbox opens an old link only to a request of that app', async () => {
    const onLink = vi.fn()
    const { f } = serve({ history: { items: [], next: null }, status: key => ({ ...GH102, item: { ...GH102.item, key, app: 'other' } }) })
    const { container } = render(<Home d={d} now={NOW} fetcher={f} app="shop" link="GH-77" onLink={onLink} />)
    await settle()
    await settle()
    expect(container.querySelector('[data-panel]')).toBeNull()
    expect(onLink).toHaveBeenCalledWith(null)
  })

  it('shows each banner for its state, the paused one with the factory\'s reason and the resume command', async () => {
    const decide = (session: DecideApi['session']): DecideApi => ({ session, fetcher: never, load: () => {}, reload: async () => {} })
    const banners = (dd: ConsoleData, api: DecideApi | null = null, remote = false) => {
      const { container } = render(<DecideContext value={api}><Home d={dd} now={NOW} fetcher={never} viewOnly={remote} /></DecideContext>)
      const out = [...container.querySelectorAll('[data-banner]')].map(b => b.getAttribute('data-banner'))
      const paused = container.querySelector('[data-banner="paused"]')
      const signIn = !!container.querySelector('[data-banner="signed-out"] [data-sign-in-button]')
      cleanup()
      return { out, paused: paused && [paused.textContent?.includes('restart in progress'), paused.querySelector('code')?.textContent], signIn }
    }
    expect(banners(d).out).toEqual([])
    expect(banners(d, null, true).out).toEqual(['remote'])
    expect(banners(d, decide({ decide: 'signed-out' }))).toMatchObject({ out: ['signed-out'], signIn: true })
    expect(banners({ ...d, paused: true, pauseReason: 'restart in progress' })).toMatchObject({ out: ['paused'], paused: [true, 'factory resume'] })
    expect(banners(d, decide({ decide: 'off', code: 'door-closed' })).out).toEqual(['decisions-off'])
    expect(banners({ ...d, needsPartial: true }).out).toEqual(['github-partial'])
  })
})

describe('the pane: action cards, events and who can act (B2)', () => {
  const blocked = toNeed(BLOCKED as NeedsYouRow)
  const withBlocked: ConsoleData = { ...d, needs: [blocked], items: [...d.items, it_('SHOP-40', 'Move the checkout to the new API', 'running', null, at(0, 1), null, 'Blocked', 'owner', 'build', 50)],
    runList: [{ key: 'SHOP-40' }] as ConsoleData['runList'] }
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  const item = { ...GH102, item: { ...GH102.item, key: 'SHOP-40' } }

  function world(viewer: unknown, act_: (body: unknown) => Response = () => json({ cancelled: [{ key: 'SHOP-40', runId: 'r' }], paused: false, killedLiveStep: true })) {
    const calls: string[] = []
    const fetcher = async (url: string, init?: RequestInit) => {
      calls.push(`${url} ${String(init?.body ?? '')}`)
      if (url === '/_console/whoami') return json(viewer)
      if (url === '/_console/act') return act_(JSON.parse(String(init?.body)))
      if (url === '/v1/status') return json(item)
      if (url === '/v1/history') return json(HISTORY_PAGE)
      return never()
    }
    const api: DecideApi = { session: { decide: 'signed-in', decisions: 'on', expiresAt: '2026-12-11T23:00:00Z' }, fetcher, load: () => {}, reload: async () => {} }
    return { fetcher, api, calls }
  }

  it('a blocked row opens the pane with its card, the Run details link, the events, and Stop; a Stop re-reads at once and marks the row pending until it lands', async () => {
    const { fetcher, api, calls } = world({ viewer: 'signed-in', whoami: { login: 'example-owner', level: 'ship', owner: true, canDecide: true, canAct: true, decisionDoors: ['console'] } })
    let land!: () => void
    const reread = vi.fn(() => new Promise<void>(r => { land = r }))
    const { container } = render(<DecideContext value={api}><Home d={withBlocked} now={NOW} fetcher={fetcher} reread={reread} /></DecideContext>)
    await act(async () => {})
    fireEvent.click(row(container, 'SHOP-40').querySelector('[data-title]')!)
    await vi.waitFor(() => expect(container.querySelector('[data-events] [data-event]')).toBeTruthy())
    const pane = container.querySelector<HTMLElement>('[data-panel="SHOP-40"]')!
    expect(pane.querySelector('[data-card="blocked"]')).toBeTruthy()
    expect(pane.querySelector('[data-run-details]')?.getAttribute('href')).toBe('#runs/SHOP-40')
    await vi.waitFor(() => expect(pane.querySelector('[data-act-open="kill"]')).toBeTruthy())
    await act(async () => { fireEvent.click(pane.querySelector('[data-act-open="kill"]')!) })
    await act(async () => { fireEvent.click(pane.querySelector('[data-act-send="kill"]')!) })
    expect(calls).toContain('/_console/act {"action":"kill","input":{"key":"SHOP-40"}}')
    await vi.waitFor(() => expect(reread).toHaveBeenCalledTimes(1))
    expect(row(container, 'SHOP-40').getAttribute('data-pending')).toBe('true')
    // Whoami and Done's page 1 are read again too.
    expect(calls.filter(c => c.startsWith('/_console/whoami')).length).toBeGreaterThanOrEqual(2)
    await act(async () => { land() })
    await vi.waitFor(() => expect(row(container, 'SHOP-40').hasAttribute('data-pending')).toBe(false))
  })

  it('the pane header names the app, and Back (shown below 1024 px) closes it', async () => {
    const { fetcher, api } = world({ viewer: 'unknown' })
    const { container } = render(<DecideContext value={api}><Home d={withBlocked} now={NOW} fetcher={fetcher} link="SHOP-40" /></DecideContext>)
    await act(async () => {})
    expect(container.querySelector('[data-pane-app]')?.textContent).toBe('asf-gui')
    expect(container.querySelector('[data-pane-back]')?.classList.contains('inbox-back')).toBe(true)
    await act(async () => { fireEvent.click(container.querySelector('[data-pane-back]')!) })
    expect(container.querySelector('[data-panel]')).toBeNull()
  })

  it('Run details shows only for a request the Runs screen lists', async () => {
    const { fetcher, api } = world({ viewer: 'unknown' })
    const { container } = render(<DecideContext value={api}><Home d={{ ...withBlocked, runList: [] }} now={NOW} fetcher={fetcher} link="SHOP-40" /></DecideContext>)
    await act(async () => {})
    expect(container.querySelector('[data-panel="SHOP-40"]')).toBeTruthy()
    expect(container.querySelector('[data-run-details]')).toBeNull()
  })

  it('in one app\'s Inbox, Run details stays in the app', async () => {
    const { fetcher, api } = world({ viewer: 'unknown' })
    const { container } = render(<DecideContext value={api}><Home d={withBlocked} now={NOW} fetcher={fetcher} app="shop" link="SHOP-40" /></DecideContext>)
    await act(async () => {})
    expect(container.querySelector('[data-run-details]')?.getAttribute('href')).toBe('#app/shop/runs/SHOP-40')
    // whoami could not be read: the card says so, with the command.
    await vi.waitFor(() => expect(container.querySelector('[data-why-text]')?.textContent).toBe('Could not check your access'))
    expect(container.querySelector('[data-why-command] code')?.textContent).toBe('factory kill SHOP-40')
  })

  it('with no console server (no provider) every action is a command to copy', async () => {
    const { container } = render(<Home d={withBlocked} now={NOW} fetcher={oldFactory} link="SHOP-40" />)
    await act(async () => {})
    expect(container.querySelector('[data-card="blocked"] [data-why-text]')?.textContent).toBe('Read-only here: copy the command')
  })
})
