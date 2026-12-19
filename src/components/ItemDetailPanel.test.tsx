// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ItemStatusResponse } from '../api.ts'
import { DecideContext, type ConsoleSession, type DecideApi } from '../decide.ts'
import { useState } from 'react'
import { Agents, Runs } from '../AgentsRunsViews.tsx'
import { GH100, GH101, GH103, GH98 } from '../fixtures.ts'
import { LIVE_CONFIG, LIVE_NEEDS, LIVE_STATUS } from '../fixtures/v1-live.ts'
import { toConsoleData, toItem, toNeed } from '../live.ts'
import { Home } from './Inbox.tsx'
import { ItemDetailPanel } from './ItemDetailPanel.tsx'

afterEach(cleanup)
const NOW = Date.parse('2026-12-11T19:00:00Z')

const panel = (data: ItemStatusResponse, onClose = () => {}) =>
  render(<ItemDetailPanel item={toItem(data.item as Parameters<typeof toItem>[0], NOW)} detail={{ state: 'ok', data }} explain={{ state: 'none' }} paused={false} now={NOW} onClose={onClose} />)
const codes = (c: HTMLElement) => [...c.querySelectorAll('code')].map(x => x.textContent)

// No live run is parked on `answer`: GH-98's run with questions in QuestionViewSchema's shape (n, text, recommended).
const PARKED: ItemStatusResponse = {
  ...GH98,
  run: { ...GH98.run, state: 'waiting', waitKind: 'answer', questions: [
    { n: 1, text: 'Which port should the console use?', recommended: "7461, the service's default" },
    { n: 2, text: 'Keep #overview as an alias?', recommended: 'Yes' },
  ] },
  item: { ...GH98.item, runState: 'waiting', waitKind: 'answer' },
}

describe('ItemDetailPanel', () => {
  it('GH-100: title, description, collapsed details, diagram state and a timeline from the real events', () => {
    const { container } = panel(GH100)
    expect(container.querySelector('h2')?.textContent).toBe(GH100.brief.title)
    expect(container.querySelector('[data-description]')?.textContent).toBe(GH100.brief.intent)
    expect(container.querySelector('[data-description]')?.className).toContain('line-clamp-2')
    expect(container.querySelector('[data-details-toggle]')?.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelectorAll('[data-field]')).toHaveLength(0)
    fireEvent.click(container.querySelector('[data-details-toggle]')!)
    const fields = [...container.querySelectorAll('[data-field]')].map(f => f.getAttribute('data-field'))
    expect(fields).toEqual([
      'Key', 'App', 'Status', 'Waiting', 'Route', 'Agent', 'Review tier', 'Pull request', 'Reason', 'Updated',
      // The live item's facts, as the old Work drawer listed them.
      'origin', 'model route', 'isolation', 'egress', 'containment', 'would auto-merge', 'auto-merge blockers',
    ])
    expect(container.querySelector('[data-field="Route"]')?.textContent).toBe('Routeunavailable')
    expect(container.querySelector('[data-field="Agent"]')?.textContent).toBe('Agentunavailable')
    expect(container.querySelector('[data-field="Review tier"]')?.textContent).toContain('full-review')
    expect(container.querySelector('[data-diagram-empty]')?.textContent).toBe('No design diagram yet')
    const phases = [...container.querySelectorAll('[data-phase]')].map(p => [p.getAttribute('data-phase'), p.getAttribute('data-mark'), p.textContent])
    expect(phases).toEqual([
      ['Triage', 'done', 'Triage1 min'], ['Plan', 'notrun', 'Plannot run'], ['Build', 'done', 'Build2 min'], ['Review', 'done', 'Review2 min'],
    ])
    expect(container.textContent).toContain('In review: PR #25')
    expect(container.textContent).toContain('No open questions')
    // The row's own command, to copy.
    expect(codes(container)).toEqual(['factory status GH-100'])
    expect(container.querySelector('[data-row-command] code')?.textContent).toBe('factory status GH-100')
    expect(container.querySelector('dl')).toBeNull()
  })

  it('GH-101 triaged: waiting on your accept, the brief question with its suggestion, and the commands that answer it and accept', () => {
    const { container } = panel(GH101)
    expect(container.textContent).toContain('A brief is waiting for your accept')
    const q = container.querySelector('[data-brief-question="1"]')!
    expect(q.textContent).toContain("Should this wait until GH-92 is merged, or can it be built on GH-92's branch?")
    expect(q.textContent).not.toContain('[')
    expect(q.querySelector('[data-suggested]')?.textContent).toContain('Wait for GH-92 to merge, then build on main')
    expect(screen.getByRole('region', { name: 'Questions in the brief' })).toBeTruthy()
    expect(codes(container)).toEqual(['factory adjust GH-101 --answer 1=""', 'factory accept GH-101'])
    expect(container.querySelector('[data-row-command] code')?.textContent).toBe('factory accept GH-101')
  })

  it('a command wider than the panel scrolls in its own box: the panel and its sections have one column that can shrink', () => {
    const { container } = panel(GH101)
    expect(container.querySelector('[data-panel]')?.classList.contains('grid-cols-1')).toBe(true)
    for (const section of container.querySelectorAll('[data-panel] > section')) expect(section.classList.contains('grid-cols-1')).toBe(true)
  })

  it('GH-103 triaged with no questions: accept command and "No open questions"', () => {
    const { container } = panel(GH103)
    expect(codes(container)).toEqual(['factory accept GH-103'])
    expect(container.textContent).toContain('No open questions')
  })

  it('a run waiting on accept keeps only the accept command: the service takes answers with a first accept', () => {
    const { container } = panel({ ...GH98, brief: { ...GH98.brief, status: 'draft' }, run: { ...GH98.run, state: 'waiting', waitKind: 'accept' } })
    expect(container.querySelector('[data-brief-question]')).not.toBeNull()
    expect(codes(container)).toEqual(['factory accept GH-98'])
  })

  it('a run parked on answer: one combined command, each recommended answer and its part, no text in commands', () => {
    const { container } = panel(PARKED)
    expect(container.textContent).toContain('A question needs your answer')
    expect(codes(container)).toEqual([
      'factory answer GH-98 1 --recommended 2 --recommended',
      '1 --recommended', 'factory answer GH-98 1 "<your answer>"',
      '2 --recommended', 'factory answer GH-98 2 "<your answer>"',
    ])
    expect(container.querySelector('[data-question="1"] [data-recommended-answer]')?.textContent).toContain("7461, the service's default")
    expect(container.querySelector('[data-question="1"] [data-custom]')?.textContent).toContain('All questions go in one command')
    expect(screen.getAllByRole('button', { name: /^Copy/ })).toHaveLength(1)
    expect(container.querySelector('[data-row-command] code')?.textContent).toBe('factory answer GH-98 1 --recommended 2 --recommended')
    // The accepted brief's question is not open.
    expect(container.querySelector('[data-brief-question]')).toBeNull()
  })

  it('a running item with an accepted brief shows no open questions, only its status command', () => {
    const { container } = panel(GH98)
    expect(container.textContent).toContain('No open questions')
    expect(codes(container)).toEqual(['factory status GH-98'])
  })

  it('per-item status unreadable: keeps the row data and says unavailable', () => {
    const item = toItem(GH100.item, NOW)
    const { container } = render(<ItemDetailPanel item={item} detail={{ state: 'unavailable' }} explain={{ state: 'unavailable' }} paused={false} now={NOW} onClose={() => {}} />)
    expect(container.querySelector('h2')?.textContent).toBe(GH100.item.title)
    expect(container.querySelector('[data-description]')?.textContent).toBe('Description unavailable')
    expect(container.querySelector('[data-timeline-unavailable]')?.textContent).toBe('Timeline unavailable')
    expect(container.querySelector('[data-questions-unavailable]')?.textContent).toBe('Questions unavailable')
    expect(container.querySelector('[data-diagram-empty]')?.textContent).toBe('Design diagram unavailable')
  })

  it('an empty event log: timeline unavailable', () => {
    const { container } = panel({ ...GH101, events: [] })
    expect(container.querySelector('[data-timeline-unavailable]')?.textContent).toBe('Timeline unavailable')
  })

  it('closes with the close button, and with Escape only when focus is in the panel or on the body', async () => {
    const onClose = vi.fn()
    const input = document.body.appendChild(document.createElement('input'))
    const textarea = document.body.appendChild(document.createElement('textarea'))
    try {
      const { container } = panel(GH100, onClose)
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
      expect(onClose).toHaveBeenCalledTimes(1)
      // Opening focuses the panel.
      expect(container.querySelector('[data-panel]')!.contains(document.activeElement)).toBe(true)
      await act(async () => { fireEvent.keyDown(document.activeElement!, { key: 'Escape' }) })
      expect(onClose).toHaveBeenCalledTimes(2)
      for (const el of [input, textarea]) {
        el.focus()
        await act(async () => { fireEvent.keyDown(el, { key: 'Escape' }) })
      }
      expect(onClose).toHaveBeenCalledTimes(2)
      textarea.blur()
      await act(async () => { fireEvent.keyDown(document.body, { key: 'Escape' }) })
      expect(onClose).toHaveBeenCalledTimes(3)
    } finally { input.remove(); textarea.remove() }
  })
})

describe('ItemDetailPanel expand button', () => {
  const LIVE = toConsoleData({ status: LIVE_STATUS, needs: LIVE_NEEDS, config: LIVE_CONFIG }, NOW)
  const never = () => new Promise<Response>(() => {})
  const expand = (c: HTMLElement) => c.querySelector<HTMLButtonElement>('[data-panel-expand]')!

  it('has no expand button when the panel is shown on its own', () => {
    const { container } = panel(GH100)
    expect(container.querySelector('[data-panel-expand]')).toBeNull()
  })

  // Runs opens a run on its own page (RunDetail), not in this panel.
  for (const [name, view] of [
    ['Home', () => render(<Home d={LIVE} now={NOW} fetcher={never} link="GH-102" />)],
  ] as const) {
    it(`${name}: toggles between normal width and the full content area, by click and by keyboard`, () => {
      const { container } = view()
      const split = () => container.querySelector('[data-split]')!
      const btn = expand(container)
      // Icon-only, labelled, a native button reachable with Tab, next to Close, controlling the panel.
      expect(btn.tagName).toBe('BUTTON')
      expect(btn.tabIndex).toBe(0)
      expect(btn.getAttribute('aria-label')).toBe('Expand panel')
      expect(btn.getAttribute('aria-expanded')).toBe('false')
      expect(btn.getAttribute('aria-controls')).toBe(container.querySelector('[data-panel="GH-102"]')!.id)
      expect(btn.className).toContain('size-8')
      expect(btn.className).toContain('focus-visible:ring-2')
      expect(btn.nextElementSibling?.getAttribute('aria-label')).toBe('Close')
      expect(split().getAttribute('data-panel-size')).toBe('normal')

      fireEvent.click(btn)
      expect(expand(container).getAttribute('aria-expanded')).toBe('true')
      expect(expand(container).getAttribute('aria-label')).toBe('Collapse panel')
      expect(split().getAttribute('data-panel-size')).toBe('full')
      // The list stays mounted (hidden by CSS), so the open row keeps its state.
      expect(container.querySelector('[data-list]')).toBeTruthy()
      expect(container.querySelector('[data-row="GH-102"]')).toBeTruthy()

      // Keyboard: Tab focus lands on the native button; Enter or Space on it dispatches a click.
      expand(container).focus()
      expect(document.activeElement).toBe(expand(container))
      fireEvent.click(document.activeElement!)
      expect(expand(container).getAttribute('aria-expanded')).toBe('false')
      expect(expand(container).getAttribute('aria-label')).toBe('Expand panel')
      expect(split().getAttribute('data-panel-size')).toBe('normal')
    })

    it(`${name}: closing the panel resets the expanded state`, () => {
      const { container } = view()
      fireEvent.click(expand(container))
      expect(container.querySelector('[data-split]')!.getAttribute('data-panel-size')).toBe('full')
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
      expect(container.querySelector('[data-panel]')).toBeNull()
      expect(container.querySelector('[data-split]')!.hasAttribute('data-panel-size')).toBe(false)
      fireEvent.click(container.querySelector('[data-row="GH-102"]')!)
      expect(expand(container).getAttribute('aria-expanded')).toBe('false')
    })
  }
})

describe('panel review follow-ups (GH-138)', () => {
  const LIVE = toConsoleData({ status: LIVE_STATUS, needs: LIVE_NEEDS, config: LIVE_CONFIG }, NOW)
  // Agents lists a lane's recent outcomes; give the development lane the fixture runs so its rows open the panel.
  const AGENTS = { ...LIVE, agentCards: LIVE.agentCards!.map(c => (c.id === 'development' ? { ...c, outcomes: LIVE.runList! } : c)) }
  const never = () => new Promise<Response>(() => {})
  const row = (c: HTMLElement, key: string) => c.querySelector<HTMLElement>(`[data-row="${key}"]`)!
  const views = [
    ['Agents', () => render(<Agents d={AGENTS} now={NOW} fetcher={never} />)],
    ['Home', () => render(<Home d={LIVE} now={NOW} fetcher={never} />)],
  ] as const

  for (const [name, view] of views) {
    for (const how of ['Escape', 'Close'] as const) {
      it(`${name}: closing the panel with ${how} moves focus back to the row that opened it`, async () => {
        const { container } = view()
        await act(async () => { fireEvent.click(row(container, 'GH-102')) })
        const panelEl = container.querySelector('[data-panel="GH-102"]')!
        expect(panelEl.contains(document.activeElement)).toBe(true)
        if (how === 'Escape') await act(async () => { fireEvent.keyDown(window, { key: 'Escape' }) })
        else await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Close' })) })
        expect(container.querySelector('[data-panel]')).toBeNull()
        // An Inbox row hands focus to its title button, which opens it again with Enter; other rows are the button.
        const back = row(container, 'GH-102')
        expect(document.activeElement).toBe(back.querySelector('[data-title]') ?? back)
      })
    }

    it(`${name}: re-renders that keep the panel open do not re-register the Escape listener`, async () => {
      const add = vi.spyOn(window, 'addEventListener')
      const remove = vi.spyOn(window, 'removeEventListener')
      const keydown = (spy: typeof add) => spy.mock.calls.filter(([type]) => type === 'keydown').length
      const { container } = view()
      await act(async () => { fireEvent.click(row(container, 'GH-102')) })
      const added = keydown(add)
      expect(added).toBeGreaterThan(0)
      const removed = keydown(remove)
      // Expanding, collapsing and opening another row re-render the owner and the panel; the listener stays put.
      await act(async () => { fireEvent.click(container.querySelector('[data-panel-expand]')!) })
      await act(async () => { fireEvent.click(container.querySelector('[data-panel-expand]')!) })
      await act(async () => { fireEvent.click(row(container, 'GH-100')) })
      expect(container.querySelector('[data-panel="GH-100"]')).toBeTruthy()
      expect(keydown(add)).toBe(added)
      expect(keydown(remove)).toBe(removed)
      add.mockRestore(); remove.mockRestore()
    })
  }

  describe('a deep link to a key not in the loaded list', () => {
    const MORE = toConsoleData({
      status: { ...LIVE_STATUS, items: [...LIVE_STATUS.items, { ...LIVE_STATUS.items.find(i => i.key === 'GH-102')!, key: 'GH-9999' }] },
      needs: LIVE_NEEDS, config: LIVE_CONFIG,
    }, NOW)
    type D = typeof LIVE
    const fail = async () => new Response('{}', { status: 500 })
    /** The App's hash route in small: `onLink` writes the open key back, as `history.replaceState` does. */
    function Linked({ screenName, d, loaded, start, onLink }: { screenName: 'Runs' | 'Home'; d: D; loaded: boolean; start: string; onLink: (k: string | null) => void }) {
      const [link, setLink] = useState<string | null>(start)
      const report = (k: string | null) => { onLink(k); setLink(k) }
      return screenName === 'Runs'
        // History answers (here: fails) before an unlisted key is dropped; the item's own read never lands.
        ? <Runs d={d} now={NOW} fetcher={(u: RequestInfo | URL) => (String(u) === '/v1/history' ? fail() : never())} link={link} onLink={report} loaded={loaded} />
        : <Home d={d} now={NOW} fetcher={fail} link={link} onLink={report} loaded={loaded} />
    }

    for (const screenName of ['Runs', 'Home'] as const) {
      it(`${screenName}: is removed from the URL once data has loaded, and its panel never opens later`, async () => {
        const onLink = vi.fn()
        const { container, rerender } = render(<Linked screenName={screenName} d={LIVE} loaded={false} start="GH-9999" onLink={onLink} />)
        // Still loading: the key may yet arrive, so the link stays.
        expect(onLink).not.toHaveBeenCalled()
        rerender(<Linked screenName={screenName} d={LIVE} loaded start="GH-9999" onLink={onLink} />)
        // The Inbox first asks `status {key}` once (an old Done link); here that read fails.
        await vi.waitFor(() => expect(onLink).toHaveBeenCalledWith(null))
        expect(container.querySelector('[data-panel], [data-run-detail]')).toBeNull()
        // The key shows up in a later read: nothing opens by itself.
        rerender(<Linked screenName={screenName} d={MORE} loaded start="GH-9999" onLink={onLink} />)
        expect(row(container, 'GH-9999')).toBeTruthy()
        expect(container.querySelector('[data-panel], [data-run-detail]')).toBeNull()
      })

      // Runs opens a listed run on its own page; the Inbox in its panel.
      const opened = (key: string) => (screenName === 'Runs' ? `[data-run-detail="${key}"]` : `[data-panel="${key}"]`)
      it(`${screenName}: a listed key still opens, also when it arrives with the loaded data`, () => {
        const onLink = vi.fn()
        const { container, rerender } = render(<Linked screenName={screenName} d={LIVE} loaded={false} start="GH-9999" onLink={onLink} />)
        rerender(<Linked screenName={screenName} d={MORE} loaded start="GH-9999" onLink={onLink} />)
        expect(container.querySelector(opened('GH-9999'))).toBeTruthy()
        expect(onLink).not.toHaveBeenCalled()
        cleanup()
        const valid = render(<Linked screenName={screenName} d={LIVE} loaded start="GH-102" onLink={onLink} />)
        expect(valid.container.querySelector(opened('GH-102'))).toBeTruthy()
        expect(onLink).not.toHaveBeenCalled()
      })
    }
  })
})

describe('the line above the questions of a brief', () => {
  const line = (over: object) => panel({ ...GH101, brief: { ...GH101.brief, ...over } }).container.querySelector('[aria-label="Questions in the brief"] p')?.textContent
  it('says accepting records no answers, with or without suggestions, and points to the command only where it is shown', () => {
    for (const questions of [['Which port? [5174]'], ['Which port? [5174]', 'Which name?']]) {
      expect(line({ questions })).toBe('Accepting the brief as it is records no answers. To answer, use the command below.')
      cleanup()
    }
    const { container } = panel({ ...GH101, run: { ...GH98.run, state: 'waiting', waitKind: 'accept' }, brief: { ...GH101.brief, status: 'accepted' } })
    expect(container.querySelector('[data-adjust-command]')).toBeNull()
    expect(container.querySelector('[aria-label="Questions in the brief"] p')?.textContent).toBe('Accepting the brief as it is records no answers.')
  })
})

describe('what the brief assumed', () => {
  const assumptions = ['Amounts are in euros.', 'One <b>file</b> per month.']
  const assuming = (over: object = {}): ItemStatusResponse => ({ ...GH101, brief: { ...GH101.brief, assumptions }, ...over })
  const section = () => screen.queryByRole('region', { name: 'What we assumed' })

  it('lists each assumption as plain text, above the questions and every command that accepts', () => {
    const { container } = panel(assuming())
    expect([...section()!.querySelectorAll('li')].map(li => li.textContent)).toEqual(assumptions)
    expect(section()!.querySelector('b')).toBeNull()
    const titles = [...container.querySelectorAll('[data-panel] > section')].map(x => x.getAttribute('aria-label'))
    expect(titles.slice(-3)).toEqual(['What we assumed', 'Questions in the brief', 'Accept'])
    expect(codes(container)).toEqual(['factory adjust GH-101 --note ""', 'factory adjust GH-101 --answer 1=""', 'factory accept GH-101'])
    expect(container.querySelector('[data-row-command] code')?.textContent).toBe('factory accept GH-101')
  })

  it('shows nothing when the brief has none', () => {
    const { container } = panel(GH101)
    expect(section()).toBeNull()
    expect(container.querySelector('[data-note-command]')).toBeNull()
  })

  it('says so while the assumptions its row counts are loading or unavailable, beside the accept command', () => {
    const unread = (state: 'loading' | 'unavailable', over: object) => render(<ItemDetailPanel item={toItem({ ...GH101.item, waitKind: 'accept' } as Parameters<typeof toItem>[0], NOW)}
      need={toNeed({ ...LIVE_NEEDS.rows[0], key: 'GH-101', ...over } as Parameters<typeof toNeed>[0])} detail={{ state }} explain={{ state: 'none' }} paused={false} now={NOW} onClose={() => {}} />)
    for (const [state, text] of [['loading', 'Loading…'], ['unavailable', 'Assumptions unavailable: reload to read them before accepting.']] as const) {
      const { container } = unread(state, { assumptionCount: 2 })
      expect(section()?.querySelector('p')?.textContent).toBe(text)
      expect(codes(container)).toContain('factory accept GH-101')
      cleanup()
      unread(state, {})
      expect(section()).toBeNull()
      cleanup()
    }
  })

  it('offers the note only while the brief is a draft that can go back', () => {
    const { container } = panel({ ...GH98, brief: { ...GH98.brief, assumptions } })
    expect(section()).not.toBeNull()
    expect(container.querySelector('[data-note-command]')).toBeNull()
    expect(codes(container)).toEqual(['factory status GH-98'])
  })
})

describe('deciding here, by session', () => {
  const never = () => new Promise<Response>(() => {})
  const html = (c: HTMLElement) => c.innerHTML.replace(/ (id|aria-controls)="[^"]*"/g, '')
  const within = (session: ConsoleSession | null, data: ItemStatusResponse = GH101) => {
    const loads: number[] = []
    const api: DecideApi | null = session && { session, fetcher: never, load: () => { loads.push(1) }, reload: async () => {} }
    const el = <ItemDetailPanel item={toItem(data.item as Parameters<typeof toItem>[0], NOW)} detail={{ state: 'ok', data }} explain={{ state: 'none' }} paused={false} now={NOW} onClose={() => {}} />
    const view = render(api ? <DecideContext value={api}>{el}</DecideContext> : el)
    return { ...view, loads }
  }

  it.each([
    ['no console sign-in in /v1/config', { decide: 'off', code: 'no-sign-in', reason: 'the factory has no console sign-in set up' }],
    ['the remote address', { decide: 'off', code: 'remote', reason: 'decisions are only possible on this computer' }],
    ['the console door closed', { decide: 'off', code: 'door-closed', reason: 'the factory takes no decisions from the console' }],
    ['a session not read yet', null],
  ] as [string, ConsoleSession | null][])('off (%s): the panel is exactly today\'s read-only panel, with no sign-in button', (_name, session) => {
    for (const data of [GH101, PARKED, GH100]) {
      const today = html(within(null, data).container)
      cleanup()
      const { container, loads } = within(session ?? { decide: 'off' }, data)
      expect(html(container)).toBe(today)
      expect(container.querySelector('[data-sign-in-button]')).toBeNull()
      expect(loads.length).toBeGreaterThan(0)
      cleanup()
    }
  })

  it('a missing console key keeps the panel read-only and names the setting and path, never a value', () => {
    const reason = 'no console API key at /home/owner/.config/asf/api-token-console; set --console-token-file or ASF_API_CONSOLE_TOKEN_FILE'
    const { container } = within({ decide: 'off', code: 'no-console-key', reason })
    expect(container.querySelector('[data-decide-off]')?.textContent).toBe(`Deciding here is off: ${reason}.`)
    expect(container.querySelector('[data-sign-in-button]')).toBeNull()
    expect(container.querySelector('[data-decision-panel]')).toBeNull()
  })

  it('signed out: the sign-in button appears and no decision control does', () => {
    const { container } = within({ decide: 'signed-out' })
    expect(container.querySelector('[data-sign-in-button]')?.textContent).toBe('Sign in to decide here')
    expect(container.querySelector('[data-decision-panel]')).toBeNull()
    // The commands to copy stay.
    expect(codes(container)).toEqual(['factory adjust GH-101 --answer 1=""', 'factory accept GH-101'])
  })

  it('signed in: the decision controls appear beside the commands to copy', () => {
    const { container } = within({ decide: 'signed-in', expiresAt: '2026-12-11T23:00:00Z' })
    expect(container.querySelector('[data-decision-panel]')).toBeTruthy()
    expect(container.querySelector('[data-signed-in]')).toBeTruthy()
    expect(codes(container)).toContain('factory accept GH-101')
  })
})
