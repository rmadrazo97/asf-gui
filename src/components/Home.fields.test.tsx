// @vitest-environment jsdom
// Nothing the old Work and Needs you views showed is lost: every field they showed is listed here with
// the place Home now shows it, and each place is checked on a rendered Home. A field with no place fails.
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { SAMPLE, type ConsoleData, type Item, type Need } from '../data.ts'
import { requestCommand } from '../live.ts'
import { requestText } from '../apps/request.ts'
import { Home } from './Inbox.tsx'

afterEach(cleanup)

const NOW = new Date(2026, 11, 11, 15, 0).getTime()
const base = SAMPLE.items.find(i => i.key === 'GH-11')!
/** An item with every field the old Work table and drawer could show. */
const FULL: Item = {
  ...base, key: 'GH-11', title: 'Health page renders factory status lines', state: 'in_review', run: 'waiting', route: 'brief', agent: 'core:verify',
  pr: 30, prUrl: 'https://github.com/example/asf-gui/pull/30', tier: 'full-review', tierReason: 'too-many-lines', wait: 'ci', reason: 'checks',
  updated: '1 h ago', updatedAt: null, app: 'asf-gui', plain: { text: 'Testing the change', who: 'factory' }, progress: { percent: 50, step: 'check' }, facts: [['isolation', 'poc-vm'], ['spend', '$1.23']],
}
/** A pull request with no link: the drawer named its branch. */
const NO_LINK: Item = { ...base, key: 'GH-9', title: 'Pin Playwright', state: 'queued', run: 'queued', pr: 29, prUrl: null, wait: null, updatedAt: null, updated: '2 h ago', plain: { text: 'Waiting for a free machine', who: 'factory' }, progress: { percent: 33, step: 'build' } }
const RAISED: Need = { kind: 'raised', key: 'GH-15', app: 'asf-gui', text: 'Agent-raised by security:scanner · evidence checked', cmd: 'factory accept GH-15', sev: 'bad', facts: ['asf-gui', 'raised by security:scanner'] }
const PR: Need = { kind: 'run-pr', key: 'GH-11', app: 'asf-gui', tier: 'full-review', text: 'Review pull request #30: Health page', cmd: 'gh pr view 30', sev: 'accent', facts: ['asf-gui', 'tier full-review'] }
const D: ConsoleData = { ...SAMPLE, app: 'asf-gui', items: [FULL, NO_LINK], needs: [PR, RAISED], needsNote: '2 briefs · 1 raised · 1 open session PRs' }

/** The old views' fields, by view. */
const OLD_FIELDS = [
  // Work: header, board and the "All items" table.
  'work.request command', 'work.item count', 'work.items per state',
  'work.key', 'work.title', 'work.state', 'work.wait', 'work.route', 'work.tier', 'work.pull request', 'work.pull request link', 'work.reason', 'work.updated',
  // Work: the item drawer.
  'drawer.key', 'drawer.app', 'drawer.title', 'drawer.state', 'drawer.wait', 'drawer.route', 'drawer.agent', 'drawer.tier', 'drawer.tier reason',
  'drawer.pull request link', 'drawer.pull request branch', 'drawer.run', 'drawer.reason', 'drawer.updated', 'drawer.facts', 'drawer.steps', 'drawer.next command',
  // Needs you.
  'needs.text', 'needs.key', 'needs.kind', 'needs.facts', 'needs.severity', 'needs.command', 'needs.copy', 'needs.totals', 'needs.unavailable', 'needs.raised note',
] as const
type OldField = (typeof OLD_FIELDS)[number]

/** Renders Home; returns its container. Item reads answer 500, so the panel keeps the row's own data. */
function home(d: ConsoleData = D) {
  return render(<Home d={d} now={NOW} fetcher={async () => new Response('{}', { status: 500 })} />).container
}
/** Opens a row (an item by key, or a needs-you row by kind) and its Details; returns the panel. */
async function open(c: HTMLElement, sel: string): Promise<HTMLElement> {
  await act(async () => { fireEvent.click(c.querySelector(sel)!) })
  const panel = c.querySelector<HTMLElement>('[data-panel]')!
  fireEvent.click(panel.querySelector('[data-details-toggle]')!)
  return panel
}
const field = (p: HTMLElement, label: string) => p.querySelector(`[data-field="${label}"]`)?.textContent ?? ''
const row = (c: HTMLElement, key: string) => c.querySelector(`[data-row="${key}"]`)!
const needRow = (c: HTMLElement, kind: string) => c.querySelector(`[data-need="${kind}"]`)!

/** Each section's title and count. */
const counts = (c: HTMLElement) => [...c.querySelectorAll('[data-group]')].map(g => [g.getAttribute('data-group'), g.querySelector('[data-count]')?.textContent])

/** Where Home shows each old field, and the check that it does. */
const WHERE: Record<OldField, [place: string, check: () => Promise<void>]> = {
  // The Inbox has no command box any more (the mock): the header's New request dialog gives the same command to copy
  // (its CLI tab is checked in src/sidebar.test.tsx); here, that it is the same command.
  'work.request command': ['New request dialog', async () => { expect(requestText('cli', 'asf-gui', 'Fix it')).toBe(requestCommand('asf-gui').replace('""', '"Fix it"')) }],
  'work.item count': ['count of each section', async () => { expect(counts(home())).toEqual([['Needs you', '2'], ['Failed', '0'], ['Blocked', '0'], ['Working', '1'], ['Done', undefined]]) }],
  'work.items per state': ['row step, or what a needs-you row is', async () => { const c = home(); expect(['GH-11', 'GH-9'].map(k => row(c, k).querySelector('[data-label]')?.textContent)).toEqual(['Pull request to review', 'Build']) }],
  'work.key': ['row key and panel Key', async () => { const c = home(); expect(row(c, 'GH-11')).toBeTruthy(); expect(field(await open(c, '[data-row="GH-11"]'), 'Key')).toContain('GH-11') }],
  'work.title': ['row title', async () => { expect(row(home(), 'GH-11').textContent).toContain(FULL.title) }],
  'work.state': ['row sentence and panel Status', async () => {
    const c = home(); expect(row(c, 'GH-11').querySelector('[data-sentence]')?.textContent).toBe('Testing the change')
    expect(field(await open(c, '[data-row="GH-11"]'), 'Status')).toContain('in review')
  }],
  'work.wait': ['panel Waiting', async () => { expect(field(await open(home(), '[data-row="GH-11"]'), 'Waiting')).toContain('waiting for CI') }],
  'work.route': ['panel Route', async () => { expect(field(await open(home(), '[data-row="GH-11"]'), 'Route')).toContain('brief') }],
  'work.tier': ['panel Review tier', async () => { expect(field(await open(home(), '[data-row="GH-11"]'), 'Review tier')).toContain('full-review') }],
  'work.pull request': ['panel Pull request', async () => {
    const c = home(); expect(field(await open(c, '[data-row="GH-11"]'), 'Pull request')).toContain('#30')
  }],
  'work.pull request link': ['panel Pull request link', async () => {
    expect((await open(home(), '[data-row="GH-11"]')).querySelector('[data-field="Pull request"] a')?.getAttribute('href')).toBe(FULL.prUrl)
  }],
  'work.reason': ['panel Reason', async () => { expect(field(await open(home(), '[data-row="GH-11"]'), 'Reason')).toContain('checks') }],
  'work.updated': ['row time and panel Updated', async () => {
    const c = home(); expect(row(c, 'GH-11').querySelector('[data-time]')?.textContent).toBe('1 h ago'); expect(field(await open(c, '[data-row="GH-11"]'), 'Updated')).toContain('1 h ago')
  }],
  'drawer.key': ['panel key line', async () => { expect((await open(home(), '[data-row="GH-11"]')).querySelector('[data-pane-line] .mono')?.textContent).toBe('GH-11') }],
  'drawer.app': ['row app and panel App', async () => {
    const c = home(); expect(row(c, 'GH-11').querySelector('[data-app]')?.textContent).toBe('asf-gui'); expect(field(await open(c, '[data-row="GH-11"]'), 'App')).toContain('asf-gui')
  }],
  'drawer.title': ['panel heading', async () => { expect((await open(home(), '[data-row="GH-11"]')).querySelector('h2')?.textContent).toBe(FULL.title) }],
  'drawer.state': ['panel Status', async () => { expect(field(await open(home(), '[data-row="GH-11"]'), 'Status')).toContain('in review') }],
  'drawer.wait': ['panel Waiting', async () => { expect(field(await open(home(), '[data-row="GH-11"]'), 'Waiting')).toContain('waiting for CI') }],
  'drawer.route': ['panel Route', async () => { expect(field(await open(home(), '[data-row="GH-11"]'), 'Route')).toContain('brief') }],
  'drawer.agent': ['panel Agent', async () => { expect(field(await open(home(), '[data-row="GH-11"]'), 'Agent')).toContain('core:verify') }],
  'drawer.tier': ['panel Review tier', async () => { expect(field(await open(home(), '[data-row="GH-11"]'), 'Review tier')).toContain('full-review') }],
  'drawer.tier reason': ['panel Review tier', async () => { expect(field(await open(home(), '[data-row="GH-11"]'), 'Review tier')).toContain('too-many-lines') }],
  'drawer.pull request link': ['panel Pull request link', async () => {
    expect((await open(home(), '[data-row="GH-11"]')).querySelector('[data-field="Pull request"] a')?.getAttribute('href')).toBe(FULL.prUrl)
  }],
  'drawer.pull request branch': ['panel Pull request', async () => { expect(field(await open(home(), '[data-row="GH-9"]'), 'Pull request')).toContain('#29 on factory/gh-9') }],
  'drawer.run': ['panel Status', async () => { expect(field(await open(home(), '[data-row="GH-11"]'), 'Status')).toContain('run waiting') }],
  'drawer.reason': ['panel Reason', async () => { expect(field(await open(home(), '[data-row="GH-11"]'), 'Reason')).toContain('checks') }],
  'drawer.updated': ['panel Updated', async () => { expect(field(await open(home(), '[data-row="GH-11"]'), 'Updated')).toContain('1 h ago') }],
  'drawer.facts': ['panel Details, one field per fact', async () => {
    const p = await open(home(), '[data-row="GH-11"]')
    expect(field(p, 'isolation')).toContain('poc-vm'); expect(field(p, 'spend')).toContain('$1.23')
  }],
  'drawer.steps': ['panel Steps', async () => {
    const c = home()
    await act(async () => { fireEvent.click(row(c, 'GH-11')) })
    await act(async () => { await new Promise(r => setTimeout(r, 0)) })
    const steps = c.querySelector('[data-sample-steps]')?.textContent ?? ''
    for (const st of FULL.steps!) { expect(steps).toContain(st.name); if (st.note) expect(steps).toContain(st.note); if (st.took) expect(steps).toContain(st.took) }
  }],
  'drawer.next command': ['panel Details Command', async () => { expect((await open(home(), '[data-row="GH-9"]')).querySelector('[data-row-command] code')?.textContent).toBe('factory status GH-9') }],
  'needs.text': ['row title when its request is not listed, a line of its own for a session or an agent-raised row, and panel Details', async () => {
    const c = home(); expect(needRow(c, 'raised').textContent).toContain(RAISED.text); expect((await open(c, '[data-need="run-pr"]')).querySelector('[data-need-detail]')?.textContent).toContain(PR.text)
  }],
  'needs.key': ['row key and panel', async () => {
    // A raised row with no title is named by its key, once (no key chip beside it).
    const c = home(); expect(needRow(c, 'raised').querySelector('[data-title]')?.textContent).toBe('GH-15'); expect(needRow(c, 'raised').querySelector('[data-request-key]')).toBeNull(); expect((await open(c, '[data-need="raised"]')).getAttribute('data-panel')).toBe('GH-15')
  }],
  'needs.kind': ['row label, and panel Details Kind', async () => {
    const c = home(); expect(['raised', 'run-pr'].map(k => needRow(c, k).querySelector('[data-label]')?.textContent)).toEqual(['Agent-raised', 'Pull request to review'])
    expect(field(await open(c, '[data-need="run-pr"]'), 'Kind')).toContain('Pull request to review')
  }],
  'needs.facts': ['panel Details Facts', async () => { expect((await open(home(), '[data-need="raised"]')).querySelector('[data-need-facts]')?.textContent).toBe(RAISED.facts!.join(' · ')) }],
  'needs.severity': ['row lead colour', async () => { const c = home(); expect(['raised', 'run-pr'].map(k => needRow(c, k).querySelector('[data-sev]')?.getAttribute('data-sev'))).toEqual(['bad', 'accent']) }],
  'needs.command': ['panel Details Command', async () => { expect((await open(home(), '[data-need="run-pr"]')).querySelector('[data-row-command] code')?.textContent).toBe('gh pr view 30') }],
  'needs.copy': ['panel Details Command Copy button', async () => {
    expect((await open(home(), '[data-need="run-pr"]')).querySelector('[data-row-command] button')?.getAttribute('aria-label')).toBe('Copy: gh pr view 30')
  }],
  'needs.totals': ['last line of the Needs you section', async () => { expect(home().querySelector('[data-needs-note]')?.textContent).toContain(D.needsNote!) }],
  'needs.unavailable': ['Needs you section', async () => {
    expect(home({ ...D, unavailable: { 'needs-you': 'failed' } }).querySelector('[data-read-unavailable="needs-you"]')?.textContent).toContain('/v1/needs-you did not answer')
  }],
  'needs.raised note': ['panel of an agent-raised row', async () => {
    expect((await open(home(), '[data-need="raised"]')).textContent).toContain('Agent-raised items show no title here by design')
  }],
}

describe('Home keeps every field of the old Work and Needs you views', () => {
  it('every listed field has a place in Home', () => {
    const missing = OLD_FIELDS.filter(f => !(f in WHERE))
    expect(missing).toEqual([])
    expect(Object.keys(WHERE).sort()).toEqual([...OLD_FIELDS].sort())
  })

  it.each(OLD_FIELDS.map(f => [f, WHERE[f]?.[0] ?? '(no place)'] as const))('%s → %s', async f => {
    expect(WHERE[f], `${f} has no place in Home`).toBeDefined()
    await WHERE[f][1]()
    cleanup()
  })
})
