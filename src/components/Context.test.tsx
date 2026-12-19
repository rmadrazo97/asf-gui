// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { ConfigResponse, ExplainView, LearnSuggestionsResponse } from '../api.ts'
import type { Item } from '../data.ts'
import { Context, type ContextReads } from './Context.tsx'

afterEach(cleanup)

const NOW = Date.parse('2026-12-18T00:00:00Z')

// Fixtures in the /v1/config, /v1/learn/suggestions and explain.json shapes of docs/api/v1-schemas.json.
// The vendored config schema has no apps[].skills yet; the screen reads it only when the factory sends it.
const config = {
  controlRepo: { owner: 'example', name: 'factory-control' }, owner: { login: 'example-owner', id: 1 },
  appliedCommit: null, lastFailedCommit: null, problems: [],
  apps: [
    { name: 'asf-gui', repo: { owner: 'example', name: 'asf-gui' }, url: 'https://github.com/example/asf-gui', skills: ['conventions', 'verify-factory'] },
    { name: 'getrusty', repo: { owner: 'example', name: 'getrusty' }, url: 'https://github.com/example/getrusty' },
  ],
  runner: null, lanes: null, dailyRunCap: 12, paused: false,
  session: { kitText: 'kit', mcpUrl: 'http://127.0.0.1:7461/mcp' },
  pack: { ref: 'core@v0.9.0', commit: '4c1e9a07b2d3e5f6a7b84c1e9a07b2d3e5f6a7b8', contentHash: `sha256:${'a'.repeat(64)}` },
} as unknown as ConfigResponse

const suggestions: LearnSuggestionsResponse = {
  suggestions: [{
    app: 'asf-gui', route: 'direct', accepted: 6, days: 30,
    rule: { app: 'asf-gui', routes: ['direct'], requesters: ['owner'], expires: '2027-03-11' },
    snippet: 'acceptRules:\n  - app: asf-gui\n    routes: [direct]',
  }],
}

const view: ExplainView = {
  key: 'GH-92', stepKind: 'spec', head: 'abc', createdAt: '2026-12-04T13:00:00Z', code: [],
  doc: { version: 1, title: 'Inbox data flow', root: { id: 'root', label: 'Console', children: [{ id: 'ui', label: 'Inbox' }] } },
}

const item = (key: string, updatedAt: string): Item => ({
  key, title: `Item ${key}`, state: 'merged', run: null, route: null, agent: null, pr: null, tier: null, wait: null,
  updated: '', steps: null, app: 'asf-gui', updatedAt,
})
const items = [item('GH-92', '2026-12-04T13:00:00Z'), item('GH-93', '2026-12-04T14:00:00Z')]
const reads: ContextReads = {
  suggestions: { state: 'ok', data: suggestions },
  explains: { 'GH-92': { state: 'ok', view }, 'GH-93': { state: 'none' } },
}

describe('Context', () => {
  it('shows per app the skills, the pinned pack, the accept-rule suggestions and links to explain diagrams', () => {
    const { container } = render(<Context config={config} items={items} reads={reads} live now={NOW} />)
    const skills = container.querySelector('[data-app-skills="asf-gui"]')
    expect([...skills!.querySelectorAll('.tag')].map(t => t.textContent)).toEqual(['conventions', 'verify-factory'])
    expect(container.querySelector('[data-field="pack"]')?.textContent).toContain('core@v0.9.0')
    expect(container.querySelector('[data-field="pack"]')?.textContent).toContain('4c1e9a07b2d3')

    const s = container.querySelector('[data-suggestion="asf-gui"]')
    expect(s?.textContent).toContain('Route direct')
    expect(s?.textContent).toContain('6 briefs accepted unchanged in 30 days')
    expect(s?.textContent).toContain('the rule covers direct requests and expires in 83 days')
    expect(s?.querySelector('pre')?.textContent).toContain('routes: [direct]')

    const d = container.querySelector('[data-explain="GH-92"]')
    expect(d?.textContent).toContain('Inbox data flow')
    expect(d?.querySelector('a')?.getAttribute('href')).toBe('/v1/items/GH-92/explain.json')
    expect(container.querySelector('[data-explain="GH-93"]')).toBeNull()
    fireEvent.click(d!.querySelector('button')!)
    expect(d?.querySelector('svg')).toBeTruthy()
  })

  it('shows a field the factory leaves out as not reported and makes up no value', () => {
    const bare = { ...config, apps: [{ name: 'getrusty' }] } as unknown as ConfigResponse
    delete (bare as Partial<ConfigResponse>).pack
    const noSnippet = { suggestions: [{ app: 'getrusty', route: 'brief' }] } as LearnSuggestionsResponse
    const { container } = render(<Context config={bare} items={[]} reads={{ suggestions: { state: 'ok', data: noSnippet }, explains: {} }} live />)
    expect(container.querySelector('[data-app-skills="getrusty"] [data-not-reported]')?.textContent).toBe('not reported')
    expect(container.querySelector('[data-field="pack"] [data-not-reported]')).toBeTruthy()
    const s = container.querySelector('[data-suggestion="getrusty"]')
    expect(s?.textContent).toContain('accepted count not reported')
    expect(s?.textContent).toContain('rule not reported')
    expect(s?.textContent).toContain('snippet not reported')
    expect(container.textContent).not.toMatch(/conventions|core@|Sample data/)
  })

  it('without a live factory shows no sample data', () => {
    const { container } = render(<Context config={config} items={items} reads={reads} live={false} />)
    expect(container.querySelector('[data-not-live]')).toBeTruthy()
    expect(container.querySelector('[data-app-skills]')).toBeNull()
    expect(container.querySelector('[data-explain]')).toBeNull()
    expect(container.querySelector('[data-read-unavailable="learn/suggestions"]')).toBeTruthy()
  })

  it('says suggestions are not turned on when the factory has none, not that it did not answer', () => {
    const off: ContextReads = { suggestions: { state: 'loading' }, explains: {}, suggestionsOff: true }
    const { container } = render(<Context config={config} items={[]} reads={off} live />)
    expect(container.querySelector('[data-suggestions-off]')?.textContent).toBe('Suggestions are not turned on on this factory.')
    expect(container.querySelector('[data-read-unavailable], [data-loading="learn/suggestions"]')).toBeNull()
    // A read that failed still says the factory did not answer.
    cleanup()
    const failed = render(<Context config={config} items={[]} reads={{ suggestions: { state: 'failed' }, explains: {} }} live />).container
    expect(failed.querySelector('[data-read-unavailable="learn/suggestions"]')?.textContent).toBe('Suggestions unavailable: the factory did not answer.')
    expect(failed.querySelector('[data-suggestions-off]')).toBeNull()
  })

  it('words the screen for the owner: no config paths, endpoint paths or file names', () => {
    const { container } = render(<Context config={config} items={items} reads={{ ...reads, suggestions: { state: 'failed' } }} live now={NOW} />)
    const text = container.textContent ?? ''
    expect(text).not.toMatch(/apps\.<app>|\/v1\/|explain\.json|1 items/)
    expect(container.querySelector('[data-explain="GH-92"] a')?.textContent).toBe('diagram data')
  })
})
