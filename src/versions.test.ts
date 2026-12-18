import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ConfigResponse, StatusResponse } from './api.ts'
import { Console } from './App.tsx'
import { SAMPLE } from './data.ts'
import { LIVE_CONFIG } from './fixtures/v1-live.ts'
import { toConsoleData } from './live.ts'
import { factoryItem, factoryVersionOf, githubRepo, harnessItem, packItem, versionItems } from './versions.ts'

const SHA = '9f2c4b7e1a0d3c5b8e6f7a9d2c1b0e4f3a5d6c7e'
const GIT = 'https://github.com/example/asf-pack-core'

describe('version links', () => {
  it('links a pack tag to its release page on the pack repo', () => {
    expect(packItem('v0.8.0', GIT)).toEqual({
      label: 'core pack', text: 'v0.8.0', title: 'core pack v0.8.0', href: 'https://github.com/example/asf-pack-core/releases/tag/v0.8.0',
    })
    expect(packItem('v0.8.0', 'git@github.com:example/asf-pack-core.git')?.href).toBe('https://github.com/example/asf-pack-core/releases/tag/v0.8.0')
  })

  it('shows a pack sha as its first 7 characters, linked to the commit page for the full sha', () => {
    expect(packItem(SHA, `${GIT}.git`)).toEqual({
      label: 'core pack', text: '9f2c4b7', title: `core pack ${SHA}`, href: `https://github.com/example/asf-pack-core/commit/${SHA}`,
    })
  })

  it('keeps the text but gives no link when the pack URL is not GitHub', () => {
    const tag = packItem('v0.8.0', 'https://gitlab.com/example/pack')
    expect(tag).toMatchObject({ text: 'v0.8.0' })
    expect(tag).not.toHaveProperty('href')
    expect(packItem(SHA, null)).not.toHaveProperty('href')
    expect(githubRepo('https://example.com/github.com/a/b')).toBeNull()
  })

  it('links the harness version to its v<version> release page', () => {
    expect(harnessItem('2.1.336', 'claude-code')).toEqual({
      label: 'harness', text: '2.1.336', title: 'harness claude-code 2.1.336', href: 'https://github.com/anthropics/claude-code/releases/tag/v2.1.336',
    })
    expect(harnessItem('v2.1.336', undefined)?.href).toBe('https://github.com/anthropics/claude-code/releases/tag/v2.1.336')
  })

  it('links the factory version to its release page', () => {
    expect(factoryItem('0.4.1')?.href).toBe('https://github.com/rmadrazo97/agentic-software-factory/releases/tag/v0.4.1')
  })

  it('produces nothing for missing values', () => {
    expect(packItem(undefined, GIT)).toBeNull()
    expect(packItem('  ', GIT)).toBeNull()
    expect(harnessItem(null, 'claude-code')).toBeNull()
    expect(factoryItem(undefined)).toBeNull()
    expect(versionItems({})).toEqual([])
    expect(versionItems({ harnessVersion: '2.1.336' }).map(v => v.label)).toEqual(['harness'])
  })

  it('reads the factory version from status or config, only when reported', () => {
    expect(factoryVersionOf({}, {})).toBeNull()
    expect(factoryVersionOf({ factoryVersion: '0.4.1' }, {})).toBe('0.4.1')
    expect(factoryVersionOf({}, { factoryVersion: '0.4.2' })).toBe('0.4.2')
    // A generic `version` field (a schema version) is never taken as the factory's.
    expect(factoryVersionOf({ version: '1' }, { version: '2' })).toBeNull()
  })
})

/* ---------- the sidebar's This factory panel ---------- */

const status = { kind: 'status', health: {}, paused: false, pauseReason: null, dailyRuns: { used: 1, cap: 4 }, liveStep: null, items: [], autoMerge: null } as unknown as StatusResponse
/** The live /v1/config capture, with the core pack's git URL the factory will serve after GH-107. */
const config: ConfigResponse = {
  ...LIVE_CONFIG,
  runner: { ...LIVE_CONFIG.runner, harnessType: 'claude-code', harnessVersion: '2.1.336' },
  pack: { ref: SHA, commit: SHA, contentHash: 'sha256:0', git: GIT },
}
const NOW = Date.parse('2026-12-04T14:00:00Z')
const foot = (html: string) => /<div class="hp-versions"[^>]*>(.*?)<\/div>/.exec(html)?.[1] ?? ''
const render = (s: StatusResponse, c: ConfigResponse) =>
  renderToStaticMarkup(createElement(Console, { view: 'overview', d: toConsoleData({ status: s, config: c }, NOW), link: 'live', ageMs: 0 }))

describe("versions in the health pill's detail", () => {
  it('shows no sha longer than 7 characters', () => {
    const f = foot(render(status, config))
    expect(f).toContain('<span class="ver-k">core pack</span> 9f2c4b7</a>')
    // The full sha only appears in the link and the tooltip, never as text.
    const text = f.replace(/<[^>]*>/g, ' ')
    expect(text).not.toMatch(/[0-9a-f]{8,}/i)
    expect(text).not.toContain(SHA)
  })

  it('renders each item as a link opening in a new tab with its full value as tooltip', () => {
    const f = foot(render({ ...status, factoryVersion: '0.4.1' }, config))
    expect(f).toContain(`href="${GIT}/commit/${SHA}" target="_blank" rel="noopener noreferrer" title="core pack ${SHA}"`)
    expect(f).toContain('href="https://github.com/anthropics/claude-code/releases/tag/v2.1.336" target="_blank"')
    expect(f).toContain('<span class="ver-k">factory</span> 0.4.1</a>')
    expect(f.match(/class="ver"/g)).toHaveLength(3)
  })

  it('gives a non-claude-code harness its version but no link', () => {
    expect(harnessItem('1.2.3', 'other-harness')).toEqual({ label: 'harness', text: '1.2.3', title: 'harness other-harness 1.2.3' })
    const f = foot(render(status, { ...config, runner: { ...LIVE_CONFIG.runner, harnessVersion: '1.2.3', harnessType: 'other-harness' } }))
    expect(f).toContain('<span class="ver" title="harness other-harness 1.2.3"><span class="ver-k">harness</span> 1.2.3</span>')
    expect(f).not.toContain('claude-code')
  })

  it('leaves out missing values and the factory version when not reported', () => {
    const f = foot(render(status, { ...config, runner: {} as ConfigResponse['runner'] }))
    expect(f.match(/class="ver"/g)).toHaveLength(1)
    expect(f).not.toContain('harness')
    expect(f).not.toContain('factory')
  })

  it('shows the signed-in email for a remote request, and none on loopback', () => {
    const d = toConsoleData({ status, config }, NOW)
    const html = renderToStaticMarkup(createElement(Console, { view: 'overview', d, link: 'live', ageMs: 0, remoteEmail: 'alice@example.test' }))
    // The email has its own element, apart from the versions: the person row, with initials and a read-only note.
    const signedIn = /<div class="sb-me" data-person="remote"[^>]*>(.*?)<\/div>/.exec(html)?.[1] ?? ''
    expect(signedIn).toContain('<b>alice@example.test</b>')
    expect(signedIn).toContain('>AL</span>')
    expect(signedIn).toContain('<small>Signed in remotely · read-only</small>')
    expect(foot(html)).not.toContain('@')
    expect(foot(html)).not.toBe('')
    const local = renderToStaticMarkup(createElement(Console, { view: 'overview', d, link: 'live', ageMs: 0 }))
    // Class names may hold an "@" (container queries); an address has a word on both sides of it.
    expect(html).toMatch(/\w@\w/)
    expect(local).not.toMatch(/\w@\w/)
    expect(local).not.toContain('data-person')
  })

  it('no longer shows the read-only door sentence; the strip has a read-only badge', () => {
    const out = renderToStaticMarkup(createElement(Console, { view: 'overview', d: SAMPLE, link: 'offline', ageMs: null }))
    expect(out).not.toContain('read-only door · accept stays in your terminal')
    expect(out).toMatch(/<span class="ro"[^>]*>read-only<\/span>/)
    expect(foot(out)).toContain('<span class="ver-k">core pack</span> v0.8.0</a>')
  })
})
