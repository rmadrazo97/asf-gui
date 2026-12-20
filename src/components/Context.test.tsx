// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ConfigResponse, ContextFilesResponse, ExplainView, LearnSuggestionsResponse } from '../api.ts'
import type { Item } from '../data.ts'
import { APP_COMMIT, CONTEXT_FILES, contextFileFor, contextFilesFor, SHARED_COMMIT, STEP_BUILD } from '../fixtures/v1-context.ts'
import { AppContext, Context, type ContextReads } from './Context.tsx'

afterEach(cleanup)
beforeEach(() => localStorage.clear())

const NOW = Date.parse('2026-12-18T12:00:00Z')

// Fixtures in the /v1/config, /v1/learn/suggestions, explain.json and /v1/context/* shapes of docs/api/v1-schemas.json.
const config = {
  controlRepo: { owner: 'example', name: 'factory-control' }, owner: { login: 'example-owner', id: 1 },
  appliedCommit: null, lastFailedCommit: null, problems: [],
  apps: [{ name: 'shop', repo: { owner: 'example', name: 'shop' }, url: 'https://github.com/example/shop' }],
  runner: null, lanes: null, dailyRunCap: 12, paused: false,
  session: { kitText: 'kit', mcpUrl: 'http://127.0.0.1:7461/mcp' },
  context: { autoMerge: true },
} satisfies ConfigResponse

const suggestions: LearnSuggestionsResponse = {
  suggestions: [{
    app: 'shop', route: 'direct', accepted: 6, days: 30,
    rule: { app: 'shop', routes: ['direct'], requesters: ['owner'], expires: '2027-03-11' },
    snippet: 'acceptRules:\n  - app: shop\n    routes: [direct]',
  }],
}

const view: ExplainView = {
  key: 'GH-92', stepKind: 'spec', head: 'abc', createdAt: '2026-12-04T13:00:00Z', code: [],
  doc: { version: 1, title: 'Inbox data flow', root: { id: 'root', label: 'Console', children: [{ id: 'ui', label: 'Inbox' }] } },
}

const item = (key: string, updatedAt: string): Item => ({
  key, title: `Item ${key}`, state: 'merged', run: null, route: null, agent: null, pr: null, tier: null, wait: null,
  updated: '', steps: null, app: 'shop', updatedAt,
})
const items = [item('GH-92', '2026-12-04T13:00:00Z'), item('GH-93', '2026-12-04T14:00:00Z')]
const reads: ContextReads = {
  suggestions: { state: 'ok', data: suggestions },
  explains: { 'GH-92': { state: 'ok', view }, 'GH-93': { state: 'none' } },
}

describe('Context (Factory settings)', () => {
  it('shows the accept-rule suggestions and the explain diagrams, no skills table, and points to an app for its files', () => {
    const { container } = render(<Context items={items} reads={reads} live now={NOW} />)
    expect(container.querySelector('[data-card="skills"], [data-app-skills]')).toBeNull()
    expect(container.querySelector('[data-open-an-app]')?.textContent).toBe('Open an app to browse its context files.')

    const s = container.querySelector('[data-suggestion="shop"]')
    expect(s?.textContent).toContain('Route direct')
    expect(s?.textContent).toContain('6 briefs accepted unchanged in 30 days')
    expect(s?.textContent).toMatch(/the rule covers direct requests and expires in 8[23] days/)
    expect(s?.querySelector('pre')?.textContent).toContain('routes: [direct]')

    const d = container.querySelector('[data-explain="GH-92"]')
    expect(d?.textContent).toContain('Inbox data flow')
    expect(d?.querySelector('a')?.getAttribute('href')).toBe('/v1/items/GH-92/explain.json')
    expect(container.querySelector('[data-explain="GH-93"]')).toBeNull()
    fireEvent.click(d!.querySelector('button')!)
    expect(d?.querySelector('svg')).toBeTruthy()
  })

  it('shows a field the factory leaves out as not reported and makes up no value', () => {
    const noSnippet = { suggestions: [{ app: 'catalog', route: 'brief' }] } as LearnSuggestionsResponse
    const { container } = render(<Context items={[]} reads={{ suggestions: { state: 'ok', data: noSnippet }, explains: {} }} live />)
    const s = container.querySelector('[data-suggestion="catalog"]')
    expect(s?.textContent).toContain('accepted count not reported')
    expect(s?.textContent).toContain('rule not reported')
    expect(s?.textContent).toContain('snippet not reported')
    expect(container.textContent).not.toMatch(/Sample data/)
  })

  it('without a live factory shows no sample data', () => {
    const { container } = render(<Context items={items} reads={reads} live={false} />)
    expect(container.querySelector('[data-not-live]')).toBeTruthy()
    expect(container.querySelector('[data-explain]')).toBeNull()
    expect(container.querySelector('[data-read-unavailable="learn/suggestions"]')).toBeTruthy()
  })

  it('says suggestions are not turned on when the factory has none, not that it did not answer', () => {
    const off: ContextReads = { suggestions: { state: 'loading' }, explains: {}, suggestionsOff: true }
    const { container } = render(<Context items={[]} reads={off} live />)
    expect(container.querySelector('[data-suggestions-off]')?.textContent).toBe('Suggestions are not turned on on this factory.')
    expect(container.querySelector('[data-read-unavailable], [data-loading="learn/suggestions"]')).toBeNull()
    cleanup()
    const failed = render(<Context items={[]} reads={{ suggestions: { state: 'failed' }, explains: {} }} live />).container
    expect(failed.querySelector('[data-read-unavailable="learn/suggestions"]')?.textContent).toBe('Suggestions unavailable: the factory did not answer.')
    expect(failed.querySelector('[data-suggestions-off]')).toBeNull()
  })

  it('words the screen for the owner: no config paths, endpoint paths or file names', () => {
    const { container } = render(<Context items={items} reads={{ ...reads, suggestions: { state: 'failed' } }} live now={NOW} />)
    const text = container.textContent ?? ''
    expect(text).not.toMatch(/apps\.<app>|\/v1\/|explain\.json|1 items/)
    expect(container.querySelector('[data-explain="GH-92"] a')?.textContent).toBe('diagram data')
  })
})

/* ---------- an app's Context screen: the context files browser ---------- */

type Call = { url: string; body: Record<string, unknown> }
/** A stub of the console's proxy: the fixture answers by input, `files` overriding the list's. */
function stub(opts: { files?: (q: string | undefined) => { status: number; body: unknown } } = {}) {
  const calls: Call[] = []
  const f = async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
    calls.push({ url, body })
    const json = (status: number, b: unknown) => new Response(JSON.stringify(b), { status })
    if (url === '/v1/context/files') {
      const q = typeof body.q === 'string' ? body.q : undefined
      const r = opts.files?.(q) ?? { status: 200, body: contextFilesFor(q) }
      return json(r.status, r.body)
    }
    if (url === '/v1/context/file') {
      const one = contextFileFor(body)
      return one ? json(200, one) : json(404, { error: { code: 'not-found', message: 'no such file' } })
    }
    return json(404, { error: { code: 'not-found', message: 'no such action' } })
  }
  return { f, calls }
}

const screen = (f: ReturnType<typeof stub>['f'], over: Partial<Parameters<typeof AppContext>[0]> = {}) =>
  render(<AppContext app="shop" config={config} reads={{ suggestions: { state: 'ok', data: suggestions }, explains: {} }} live now={NOW} f={f} {...over} />)

const loaded = async (c: HTMLElement) => waitFor(() => expect(c.querySelector('[data-ctx-tree], [data-ctx-list]')).toBeTruthy())
const fileRows = (c: HTMLElement) => [...c.querySelectorAll('[data-ctx-file]')].map(e => e.getAttribute('data-ctx-file'))
const click = (el: Element | null) => { if (!el) throw new Error('nothing to click'); fireEvent.click(el) }

describe('Context (one app): the files browser', () => {
  it('lists every memory in a tree, with counts on the tabs and the folders, and Shared last', async () => {
    const { f, calls } = stub()
    const { container } = screen(f)
    await loaded(container)
    expect(calls[0]).toEqual({ url: '/v1/context/files', body: { app: 'shop' } })
    const tabs = [...container.querySelectorAll('[data-filter]')].map(b => b.textContent)
    expect(tabs).toEqual(['All15', 'Short3', 'Medium2', 'Long10'])
    expect([...container.querySelectorAll('[data-ctx-dir]')].map(d => d.getAttribute('data-ctx-dir'))).toEqual([
      'short', 'short/SHOP-28', 'short/SHOP-30', 'medium', 'long', 'long/context', 'long/context/decisions', 'long/Shared', 'long/Shared/context', 'long/Shared/context/decisions',
    ])
    expect(container.querySelector('[data-ctx-dir="long/Shared"]')?.textContent).toBe('Shared factory-wide5')
    expect(container.querySelector('[data-ctx-count]')?.textContent).toBe('15 files')
    expect(container.querySelector('[data-ctx-truncated]')).toBeNull()
    // A folder closes and opens.
    click(container.querySelector('[data-ctx-dir="short"]'))
    expect(container.querySelector('[data-ctx-dir="short/SHOP-30"]')).toBeNull()
    click(container.querySelector('[data-ctx-dir="short"]'))
    expect(container.querySelector('[data-ctx-dir="short/SHOP-30"]')).toBeTruthy()
  })

  it('a tab shows only that memory, and is kept for the next visit', async () => {
    const { f } = stub()
    const first = screen(f)
    await loaded(first.container)
    click(first.container.querySelector('[data-filter="short"]'))
    expect(fileRows(first.container)).toEqual([`step:${'00000000-0000-4000-8000-000000000281'}`, `step:${STEP_BUILD}`, 'step:00000000-0000-4000-8000-000000000302'])
    expect(first.container.querySelector('[data-ctx-count]')?.textContent).toBe('3 files')
    cleanup()
    const again = screen(f)
    await loaded(again.container)
    expect(again.container.querySelector('[data-filter="short"]')?.getAttribute('aria-pressed')).toBe('true')
  })

  it('the red dot marks only a file past its review date', async () => {
    const { container } = screen(stub().f)
    await loaded(container)
    const dots = [...container.querySelectorAll('[data-overdue]')]
    expect(dots).toHaveLength(1)
    expect(dots[0]?.closest('[data-ctx-file]')?.getAttribute('data-ctx-file')).toBe('shared:context/glossary.md')
    expect(dots[0]?.getAttribute('title')).toBe('Past its review date')
  })

  it('opens a file with only served meta, a GitHub link at its commit, and its text', async () => {
    const { f, calls } = stub()
    const { container } = screen(f)
    await loaded(container)
    click(container.querySelector('[data-ctx-file="shared:context/glossary.md"]'))
    await waitFor(() => expect(container.querySelector('[data-ctx-body]')).toBeTruthy())
    expect(calls.at(-1)).toEqual({ url: '/v1/context/file', body: { app: 'shop', scope: 'shared', path: 'context/glossary.md' } })
    const meta = container.querySelector('[data-ctx-meta]')?.textContent ?? ''
    expect(meta).toMatch(/^@c0ffee0·5 commits behind·review was due Dec 1[45]·modified Dec [67]·GitHub$/)
    expect(meta).not.toMatch(/merged|draft|agent|#\d/)
    expect(container.querySelector('[data-ctx-github]')?.getAttribute('href')).toBe(`https://github.com/example/factory-control/blob/${SHARED_COMMIT}/context/glossary.md`)
    expect(container.querySelector('[data-frontmatter]')?.textContent).toBe('stale_after: 2026-12-15')
    expect(container.querySelector('[data-ctx-body] h2')?.textContent).toBe('Glossary')

    // The app's own file links to the app's repo; a short report has no commit and no link.
    click(container.querySelector('[data-ctx-file="app:AGENTS.md"]'))
    await waitFor(() => expect(container.querySelector('[data-ctx-github]')?.getAttribute('href')).toBe(`https://github.com/example/shop/blob/${APP_COMMIT}/AGENTS.md`))
    expect(container.querySelector('[data-ctx-meta]')?.textContent).toMatch(/^@a1b2c3d·up to date·modified /)
    click(container.querySelector(`[data-ctx-file="step:${STEP_BUILD}"]`))
    await waitFor(() => expect(container.querySelector('[data-ctx-body] h2')?.textContent).toBe('Build report'))
    expect(container.querySelector('[data-ctx-github]')).toBeNull()
    expect(container.querySelector('[data-ctx-meta]')?.textContent).toMatch(/^kept until Jan 1[67], 2027·modified Today /)
    expect(calls.at(-1)?.body).toEqual({ app: 'shop', step: STEP_BUILD })
  })

  it('a left-out file opens to one line saying why, and is never asked for', async () => {
    const { f, calls } = stub()
    const { container } = screen(f)
    await loaded(container)
    click(container.querySelector('[data-ctx-file="shared:context/vendor-table.md"]'))
    expect(container.querySelector('[data-left-out="too-large"]')?.textContent).toBe('Not shown: it is too large to read.')
    expect(container.querySelector('[data-ctx-body]')).toBeNull()
    expect(calls.filter(c => c.url === '/v1/context/file')).toEqual([])
  })

  it('search sends q after a pause and shows the hit, with a snippet in the list', async () => {
    const { f, calls } = stub()
    const { container } = screen(f)
    await loaded(container)
    click(container.querySelector('[data-view="list"]'))
    fireEvent.change(container.querySelector('[data-ctx-search]')!, { target: { value: 'banker' } })
    await waitFor(() => expect(fileRows(container)).toEqual(['app:context/recent/2026-12-17-SHOP-28.md']))
    expect(calls.filter(c => c.url === '/v1/context/files').map(c => c.body)).toEqual([{ app: 'shop' }, { app: 'shop', q: 'banker' }])
    const sn = container.querySelector('[data-snippet]')
    expect(sn?.textContent).toContain("banker's")
    expect(sn?.querySelector('mark')?.textContent).toBe('banker')
    expect(container.querySelector('[data-filter="medium"]')?.textContent).toBe('Medium1')
    // Nothing found says so.
    fireEvent.change(container.querySelector('[data-ctx-search]')!, { target: { value: 'zzzz' } })
    await waitFor(() => expect(container.querySelector('[data-ctx-none]')?.textContent).toBe('Nothing matches.'))
  })

  it('the list sorts by each column both ways and says where each file comes from', async () => {
    const { container } = screen(stub().f)
    await loaded(container)
    click(container.querySelector('[data-view="list"]'))
    expect(fileRows(container)[0]).toBe('step:00000000-0000-4000-8000-000000000302')
    expect(container.querySelector('[data-ctx-file="shared:AGENTS.md"] .cx-where')?.textContent).toBe('Long · Shared')
    expect(container.querySelector(`[data-ctx-file="step:${STEP_BUILD}"] .cx-where`)?.textContent).toBe('Short · run SHOP-30')
    click(container.querySelector('[data-sort="mod"]'))
    expect(fileRows(container)[0]).toBe('shared:context/glossary.md')
    expect(fileRows(container).at(-1)).toBe('shared:context/vendor-table.md')
    click(container.querySelector('[data-sort="name"]'))
    expect(fileRows(container)[0]).toBe('shared:context/decisions/0001-prices-in-cents.md')
    click(container.querySelector('[data-sort="name"]'))
    expect(fileRows(container)[0]).toBe('shared:context/vendor-table.md')
    fireEvent.change(container.querySelector('[data-date-pick]')!, { target: { value: 'add' } })
    expect(fileRows(container)[0]).toBe('app:context/recent/2026-12-17-SHOP-28.md')
    // No date added: a dash, last.
    expect(container.querySelector(`[data-ctx-file="step:${STEP_BUILD}"] .cx-d`)?.textContent).toBe('—')
    const last = fileRows(container).at(-1)
    expect(container.querySelector(`[data-ctx-file="${last}"] .cx-d`)?.textContent).toBe('—')
  })

  it('on a narrow screen the open file replaces the list, and Back returns to it', async () => {
    const { container } = screen(stub().f)
    await loaded(container)
    const body = container.querySelector('.cx-body')!
    expect(body.getAttribute('data-file')).toBeNull()
    click(container.querySelector('[data-ctx-file="app:AGENTS.md"]'))
    expect(body.getAttribute('data-file')).toBe('open')
    click(container.querySelector('[data-ctx-back]'))
    expect(body.getAttribute('data-file')).toBeNull()
  })

  it('opens the app\'s accept-rule suggestions in a dialog; hidden when suggestions are off', async () => {
    const { container } = screen(stub().f)
    await loaded(container)
    const link = container.querySelector('[data-ctx-suggestions]')
    expect(link?.textContent).toBe('Accept-rule suggestions (1)')
    click(link)
    await waitFor(() => expect(document.querySelector('[data-suggestions-dialog] [data-suggestion="shop"]')).toBeTruthy())
    cleanup()
    const off = screen(stub().f, { reads: { suggestions: { state: 'loading' }, explains: {}, suggestionsOff: true } })
    await loaded(off.container)
    expect(off.container.querySelector('[data-ctx-suggestions]')).toBeNull()
  })

  it('says who merges context changes only when the factory reports it, with the setting to copy', async () => {
    const { container } = screen(stub().f)
    await loaded(container)
    const am = container.querySelector('[data-ctx-automerge]')
    expect(am?.textContent).toBe('Agents may merge context changes')
    click(am)
    await waitFor(() => expect(document.querySelector('[data-ctx-automerge-snippet]')?.textContent).toBe('spec:\n  context:\n    autoMerge: true'))
    cleanup()
    const { context: _drop, ...older } = config
    const old = screen(stub().f, { config: older })
    await loaded(old.container)
    expect(old.container.querySelector('[data-ctx-automerge]')).toBeNull()
  })

  it('a factory without the action says so and nothing else', async () => {
    const { container } = screen(stub({ files: () => ({ status: 404, body: { error: { code: 'not-found', message: 'no such action' } } }) }).f)
    await waitFor(() => expect(container.querySelector('[data-ctx-off]')?.textContent).toBe("This factory doesn't serve context files yet."))
    expect(container.querySelector('[data-ctx-tree], [data-ctx-list], [data-read-unavailable]')).toBeNull()
  })

  it('a failed read says the factory did not answer; truncated and an unread control repo are said too', async () => {
    const failed = screen(stub({ files: () => ({ status: 500, body: { error: { code: 'internal', message: 'x' } } }) }).f)
    await waitFor(() => expect(failed.container.querySelector('[data-read-unavailable="context/files"]')?.textContent).toBe('Context files unavailable: the factory did not answer.'))
    cleanup()
    const partial: ContextFilesResponse = { ...CONTEXT_FILES, commits: { app: APP_COMMIT, shared: null }, files: CONTEXT_FILES.files.filter(r => r.scope === 'app'), truncated: true }
    const { container } = screen(stub({ files: () => ({ status: 200, body: partial }) }).f)
    await loaded(container)
    expect(container.querySelector('[data-ctx-truncated]')?.textContent).toBe('Some files are not listed')
    expect(container.querySelector('[data-shared-unread]')?.textContent).toBe('Shared could not be read')
    expect(container.querySelector('[data-ctx-dir="long/Shared"]')).toBeNull()
  })

  it('offline, reads nothing; not live, shows no data at all', async () => {
    const { f, calls } = stub()
    const off = screen(f, { offline: true })
    await waitFor(() => expect(off.container.querySelector('[data-read-unavailable="context/files"]')?.textContent).toBe("Context files unavailable: the factory can't be reached."))
    expect(calls).toEqual([])
    cleanup()
    const notLive = screen(f, { live: false })
    await act(async () => { await Promise.resolve() })
    expect(notLive.container.querySelector('[data-not-live]')).toBeTruthy()
    expect(notLive.container.querySelector('[data-context-browser]')).toBeNull()
    expect(calls).toEqual([])
  })
})
