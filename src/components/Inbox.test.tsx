// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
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

describe('Requests', () => {
  it('has three sections and lists every request once, with the factory\'s sentence and percentage', () => {
    const { container } = render(<Inbox d={d} now={NOW} fetcher={never} />)
    expect([...container.querySelectorAll('[data-group]')].map(g => [g.getAttribute('data-group'), g.querySelector('[data-count]')?.textContent]))
      .toEqual([['Needs you', '2'], ['Working', '2'], ['Live', '1']])
    expect(rows(container, 'Needs you')).toEqual(['GH-20', 'GH-25'])
    expect(rows(container, 'Working')).toEqual(['GH-21', 'GH-22'])
    expect(rows(container, 'Live')).toEqual(['GH-24'])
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
    expect([text(r, 'label'), text(r, 'sentence'), text(r, 'percent'), text(r, 'unavailable')]).toEqual(['in review', undefined, '', 'No sentence from the factory'])
    expect(text(row(container, 'GH-21'), 'back')).toBe('Back to Build: the tests failed')
  })

  it('says when a section is empty, and never calls an unknown one empty', () => {
    const { container, rerender } = render(<Inbox d={{ ...d, items: [], merged: [] }} now={NOW} fetcher={never} />)
    const empty = () => [...container.querySelectorAll('[data-empty]')].map(e => e.textContent)
    expect(empty()).toEqual(['Nothing needs you.', 'Nothing is in progress.', 'Nothing is live yet.'])
    rerender(<Inbox d={{ ...d, items: [], merged: null, unavailable: { 'needs-you': 'loading' } }} now={NOW} fetcher={never} />)
    expect(empty()).toEqual(['Nothing is in progress.'])
  })

  it('search narrows the rows and the counts of every section', () => {
    const { container } = render(<Inbox d={d} now={NOW} fetcher={never} />)
    const box = screen.getByRole('searchbox', { name: 'Search requests' })
    fireEvent.change(box, { target: { value: 'merge' } })
    expect(rows(container)).toEqual(['GH-25', 'GH-24'])
    expect([...container.querySelectorAll('[data-count]')].map(c => c.textContent)).toEqual(['1', '0', '1'])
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
const needRows = (c: HTMLElement) => [...c.querySelectorAll('[data-need]')].map(r => [r.getAttribute('data-need'), r.getAttribute('data-row')])

describe('needs-you rows', () => {
  it('every needs-you kind is one row under Needs you, run PRs grouped by review tier, and its request is not listed again', () => {
    const { container } = render(<Home d={dn} now={NOW} fetcher={never} />)
    expect(needRows(container)).toEqual([
      ['brief', 'GH-25'], ['question', 'GH-20'], ['run-pr', 'GH-26'], ['run-pr', 'GH-22'], ['failed-run', 'GH-23'],
      ['session-pr', 'session/strip'], ['session-review', 'session/review'], ['session-branch', 'session/loose'], ['raised', 'GH-30'], ['budget', '—'],
    ])
    expect(rows(container, 'Needs you')).toHaveLength(NEEDS.length)
    expect(rows(container, 'Working')).toEqual(['GH-21'])
    const all = rows(container)
    expect(new Set(all).size).toBe(all.length)
    expect(text(row(container, 'GH-25'), 'sentence')).toBe('Waiting for the owner to accept the plan')
  })

  it('a finished change says "Ready for you" or "Needs your decision", with the reason the factory gives', () => {
    const reason = "Needs the owner's decision: the check found a risk"
    const pr = NEEDS.find(n => n.key === 'GH-26')!
    const { container, rerender } = render(<Home d={{ ...dn, needs: [{ ...pr, handOver: { state: 'decision', reason } }] }} now={NOW} fetcher={never} />)
    expect([text(row(container, 'GH-26'), 'label'), text(row(container, 'GH-26'), 'title'), text(row(container, 'GH-26'), 'sentence')]).toEqual(['Needs your decision', 'Big change', reason])
    rerender(<Home d={{ ...dn, needs: [{ ...pr, handOver: { state: 'ready', reason: 'Ready. Waiting for the owner to approve.' } }] }} now={NOW} fetcher={never} />)
    expect(text(row(container, 'GH-26'), 'label')).toBe('Ready for you')
  })

  it('selecting any row opens the shared ItemDetailPanel with that row\'s exact command and a Copy button', async () => {
    const { container } = render(<Home d={dn} now={NOW} fetcher={never} />)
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
    await act(async () => { fireEvent.click(row(container, 'GH-30')) })
    expect(onLink).toHaveBeenLastCalledWith(null)
    unmount()
    for (const [key, cmd] of [['GH-22', 'gh pr view 31'], ['GH-24', 'factory status GH-24']]) {
      const { container: c } = render(<Home d={dn} now={NOW} fetcher={never} link={key} onLink={onLink} />)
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
    const shownCmd = () => container.querySelector('[data-panel] [data-row-command] code')?.textContent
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

describe('a request that was taken back', () => {
  const gone: Item = { ...it_('GH-3', 'Add a banner', 'merged', null, at(3), 12, 'Taken back by GH-5', 'nobody', 'live', 100), takenBackBy: 'GH-5' }
  const undo = it_('GH-5', 'Undo the banner', 'merged', null, at(1), 13, 'Merged', 'nobody', 'live', 100)
  const page = () => render(<Home d={{ ...d, merged: [undo, gone] }} now={NOW} fetcher={never} />).container
  const line = (c: HTMLElement, key: string) => row(c, key).closest<HTMLElement>('[data-group="Live"] .grid')!

  it('has a quiet badge, no percentage and the factory\'s sentence, with a link to the request that did it', () => {
    const c = page(), r = line(c, 'GH-3')
    expect([text(r, 'label'), text(r, 'sentence'), text(r, 'percent')]).toEqual(['Taken back', 'Taken back by GH-5', ''])
    expect(r.querySelector('.pill')?.className).toBe('pill p-mute')
    const a = r.querySelector('a')!
    expect([a.textContent, a.getAttribute('href'), a.closest('button')]).toEqual(['GH-5', '#inbox/GH-5', null])
    expect(row(c, 'GH-3').getAttribute('aria-label')).toBe('Taken back: Add a banner, Taken back by GH-5, GH-3')
    // One that is live stays as it is.
    const live = row(c, 'GH-5')
    expect([live.tagName, text(live, 'label'), text(live, 'sentence'), text(live, 'percent'), live.querySelector('.pill')?.className, live.querySelector('a')])
      .toEqual(['BUTTON', 'Live', 'Merged', '100%', 'pill p-ok', null])
  })

  it('is listed under Live but not counted; the empty text shows only when there are no rows', () => {
    const live = (merged: Item[]) => {
      const g = render(<Home d={{ ...d, merged }} now={NOW} fetcher={never} />).container.querySelector<HTMLElement>('[data-group="Live"]')!
      const seen = [text(g, 'count'), g.querySelectorAll('[data-row]').length, text(g, 'empty')]
      cleanup()
      return seen
    }
    expect(live([undo, gone])).toEqual(['1', 2, undefined])
    expect(live([gone])).toEqual(['0', 1, undefined])
    expect(live([])).toEqual(['0', 0, 'Nothing is live yet.'])
  })

  it('opens its panel, which says the same with the same link', async () => {
    const c = page()
    await act(async () => { fireEvent.click(row(c, 'GH-3')) })
    const header = c.querySelector('[data-panel="GH-3"] header')!
    expect(header.textContent).toContain('Taken back by GH-5')
    expect(header.textContent).not.toContain('Merged')
    expect(header.querySelector('a')?.getAttribute('href')).toBe('#inbox/GH-5')
  })
})
