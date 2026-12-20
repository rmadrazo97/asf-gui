// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ConfigResponse } from '../../api.ts'
import { APPLIED, FAILED, OPERATIONS_BUSY, OPERATIONS_CALM, SETTINGS_CONFIG } from '../../fixtures/v1-operations.ts'
import type { Fetch } from '../../useItemDetail.ts'
import { AppSettings } from './AppSettings.tsx'
import { FactorySettings } from './FactorySettings.tsx'

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

const BASE = 'https://github.com/example/factory-control'
const json = (status: number, b: unknown) => new Response(typeof b === 'string' ? b : JSON.stringify(b), { status })
const answering = (body: unknown, status = 200): { f: Fetch; calls: string[] } => {
  const calls: string[] = []
  const f: Fetch = async (path, init) => { calls.push(`${init?.method} ${path} ${String(init?.body)}`); return json(status, body) }
  return { f, calls }
}
const q = <T extends HTMLElement = HTMLElement>(c: HTMLElement, sel: string) => c.querySelector<T>(sel)
const row = (c: HTMLElement, id: string) => q(c, `[data-st-row="${id}"]`)!
const value = (c: HTMLElement, id: string) => row(c, id).querySelector('.st-v')!.textContent
const src = (c: HTMLElement, id: string) => row(c, id).querySelector<HTMLElement>('.st-s > *')!
const cfg = (x: Partial<ConfigResponse> = {}): ConfigResponse => ({ ...SETTINGS_CONFIG, ...x } as ConfigResponse)
const STATUS = { paused: false, dailyRuns: { used: 3, cap: 100 } }
const factory = (f: Fetch, config: ConfigResponse | null = cfg(), x: { why?: 'loading' | 'failed'; live?: boolean; status?: typeof STATUS | null } = {}) =>
  render(<FactorySettings config={config} why={x.why} status={x.status === undefined ? STATUS : x.status} cards={[]} live={x.live ?? true} f={f} />).container

describe('Factory settings: the operations read', () => {
  it('reads POST /v1/operations {} once and shows what is in force', async () => {
    const { f, calls } = answering(OPERATIONS_BUSY)
    const c = factory(f)
    expect(value(c, 'restart')).toContain('Not reported')
    await waitFor(() => expect(value(c, 'restart')).toBe('Yes liveSteps' + 'Takes effect after the factory restarts.'))
    expect(calls).toEqual(['POST /v1/operations {}'])
    expect(value(c, 'paused')).toBe('Paused “Waiting for the release window”Paused apps: shopNo new run starts while it is paused. Paused in code: resume opens a pull request.')
    // Code holds the pause: the chip is its file, not the pause command.
    expect((src(c, 'paused') as HTMLAnchorElement).href).toBe(`${BASE}/blob/${APPLIED}/.factory/factory.yaml`)
    expect(src(c, 'paused').textContent).toBe('factory.yamlpaused in code')
    // An OFS tree: the budget is set in factory.yaml (x-asf.models), not models.yaml.
    expect((src(c, 'budget') as HTMLAnchorElement).href).toBe(`${BASE}/blob/${APPLIED}/.factory/factory.yaml`)
    expect(src(c, 'budget').textContent).toBe('factory.yamlx-asf.models')
    expect(value(c, 'cap')).toBe('3 of 40 runs todaySet in code.')
    expect(q(c, '[data-st-row="cap"] [role="meter"]')?.getAttribute('aria-valuenow')).toBe('3')
    expect(q(c, '[data-st-row="cap"] [role="meter"]')?.getAttribute('aria-valuetext')).toBe('3 of 40')
    expect(row(c, 'drift').querySelectorAll('li')).toHaveLength(2)
    expect(row(c, 'drift').textContent).toContain('app-ci · shop (notice): The app repo has no required check named ci.')
    expect((src(c, 'restart') as HTMLAnchorElement).href).toBe(`${BASE}/blob/${APPLIED}/.factory/factory.yaml`)
  })

  it('calm: not paused, the cap a default, nothing to restart, no drift', async () => {
    const { f } = answering(OPERATIONS_CALM)
    const c = factory(f)
    await waitFor(() => expect(value(c, 'restart')).toBe('NoEvery applied setting is in effect.'))
    expect(value(c, 'paused')).toBe('Running not pausedNew runs start as work is accepted.')
    expect(src(c, 'paused').textContent).toBe('set with factory pause / resume')
    expect(value(c, 'cap')).toBe('3 of 100 runs todayNot set in code: the default, 100.')
    expect(src(c, 'cap').textContent).toBe('factory.yamldefault')
    expect(value(c, 'drift')).toBe('NoneCode and what runs agree.')
  })

  it.each([
    ['not served (404 no such action)', 404, { error: { code: 'not-found', message: 'no such action' } }, 'needs an OFS tree', 'a legacy .factory tree'],
    ['refused by the door', 403, { error: { code: 'forbidden', message: 'x', rule: 'door' } }, 'needs an OFS tree', 'a legacy .factory tree'],
    ['failed', 500, 'oops', 'not read', '/v1/operations did not answer.'],
    ['not an answer', 200, { nope: 1 }, 'not read', '/v1/operations did not answer.'],
  ])('%s: restart and drift are Not reported, with why', async (_n, status, body, chip, why) => {
    const { f } = answering(body, status)
    const c = factory(f)
    await waitFor(() => expect(row(c, 'drift').textContent).toContain(why))
    for (const id of ['restart', 'drift']) {
      expect(row(c, id).querySelector('[data-not-reported]')).toBeTruthy()
      expect(src(c, id).textContent).toBe(chip)
      expect(src(c, id).tagName).toBe('SPAN')
    }
    // Without the read the cap's file is not known: no link.
    expect(src(c, 'cap').textContent).toBe(chip)
    // Pause and the cap still come from status and config.
    expect(value(c, 'paused')).toContain('Running')
    expect(value(c, 'cap')).toBe('3 of 100 runs today')
  })

  it('a factory without the read (a legacy tree): the budget links models.yaml, and it is asked again at the same pace', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { f, calls } = answering({ error: { code: 'not-found', message: 'no such action' } }, 404)
    const c = factory(f)
    await waitFor(() => expect(src(c, 'restart').textContent).toBe('needs an OFS tree'))
    expect((src(c, 'budget') as HTMLAnchorElement).href).toBe(`${BASE}/blob/${APPLIED}/.factory/models.yaml`)
    await act(async () => { vi.advanceTimersByTime(180_000) })
    expect(calls).toHaveLength(4)
  })

  it('an emergency factory pause with an app paused in code: the factory chip is the command, the app line says in code', async () => {
    const appScope = { ...OPERATIONS_BUSY.scopes[0], scope: { kind: 'app' as const, app: 'shop' } }
    const data = { ...OPERATIONS_BUSY, code: { pausedApps: ['shop'] }, scopes: [{ ...OPERATIONS_BUSY.scopes[0], codePaused: false, emergency: true }, appScope] }
    const { f } = answering(data)
    const c = factory(f)
    await waitFor(() => expect(q(c, '[data-apps-in-code]')?.textContent).toBe(' · in code: shop; resume opens a pull request'))
    expect(src(c, 'paused').textContent).toBe('set with factory pause / resume')
    expect(value(c, 'paused')).not.toContain('Paused in code')
  })

  it('a meter over its cap: the value is clamped, the text says the count', async () => {
    const { f } = answering(OPERATIONS_CALM)
    const c = factory(f, cfg(), { status: { paused: false, dailyRuns: { used: 130, cap: 100 } } })
    await waitFor(() => expect(value(c, 'restart')).toContain('No'))
    const meter = q(c, '[data-st-row="cap"] [role="meter"]')!
    expect([meter.getAttribute('aria-valuenow'), meter.getAttribute('aria-valuemax'), meter.getAttribute('aria-valuetext')]).toEqual(['100', '100', '130 of 100'])
  })

  it('offline: nothing is read, and the rows say the factory can\'t be reached', () => {
    const { f, calls } = answering(OPERATIONS_CALM)
    const c = factory(f, cfg(), { live: false })
    expect(calls).toEqual([])
    expect(row(c, 'restart').textContent).toContain("The factory can't be reached.")
  })
})

describe('Factory settings: what the config says', () => {
  it('the applied commit, the refused commit with its problem, the pack, the control repo', async () => {
    const { f } = answering(OPERATIONS_CALM)
    const c = factory(f)
    expect(q(c, '[data-applied]')?.textContent).toBe(`Applied ${APPLIED.slice(0, 7)}.factory/ at ${APPLIED.slice(0, 7)} ↗`)
    expect(q(c, '[data-refused]')?.getAttribute('role')).toBe('alert')
    expect(q(c, '[data-refused]')?.textContent).toContain(`refused commit ${FAILED.slice(0, 7)}`)
    expect(q<HTMLAnchorElement>(c, '[data-st-row="failed"] .st-s a')?.href).toBe(`${BASE}/blob/${FAILED}/.factory/factory.yaml`)
    expect(row(c, 'failed').textContent).toContain('.factory/factory.yaml:12 · apps.shop.toolchains.node')
    expect(value(c, 'pack')).toBe('v1.2.0 @ddddddd' + 'Pinned with a content hash; the factory refuses a pack that does not match it.')
    expect((src(c, 'pack') as HTMLAnchorElement).href).toBe(`${BASE}/blob/${APPLIED}/.factory/factory.lock`)
    expect(value(c, 'budget')).toBe('$184 of $400 this monthRoute: anthropic-api')
    // Before the operations read answers, the tree format (so the budget's file) is not known.
    expect(src(c, 'budget').tagName).toBe('SPAN')
    expect(q<HTMLAnchorElement>(c, '[data-st-row="control"] .st-v a')?.href).toBe(BASE)
    // Every external link opens apart, with the external rel.
    for (const a of c.querySelectorAll<HTMLAnchorElement>('a[href^="https:"]')) expect([a.target, a.rel]).toEqual(['_blank', 'noopener noreferrer'])
    await waitFor(() => expect(value(c, 'restart')).toContain('No'))
  })

  it('no problems: no banner; a failed commit says no open problem; budget null is not counted in dollars', () => {
    const { f } = answering(OPERATIONS_CALM)
    const c = factory(f, cfg({ problems: [], budget: null }))
    expect(q(c, '[data-refused]')).toBeNull()
    expect(value(c, 'failed')).toBe(`${FAILED.slice(0, 7)}The factory reports no open problem for it.`)
    expect(src(c, 'failed').textContent).toBe('no open problem')
    expect(value(c, 'budget')).toBe('Not counted in dollarsThe factory reports no budget, as it does on the seat route: runs are not counted in dollars.')
  })

  it('a key route with no monthly budget: No budget set; spend rounds down', () => {
    const { f } = answering(OPERATIONS_CALM)
    expect(value(factory(f, cfg({ budget: { ...SETTINGS_CONFIG.budget, monthlyBudgetUsd: null } })), 'budget')).toBe('No budget setRoute: anthropic-api')
    cleanup()
    expect(value(factory(f, cfg({ budget: { ...SETTINGS_CONFIG.budget, monthSpentUsd: 399.6 } })), 'budget')).toContain('$399 of $400 this month')
  })

  it('fields the config does not send are Not reported, never a default', () => {
    const { f } = answering(OPERATIONS_CALM)
    const c = factory(f, cfg({ budget: undefined, pack: undefined, lastFailedCommit: null, problems: [], controlRepo: null }), { status: null, live: false })
    expect(value(c, 'budget')).toBe('Not reported')
    expect(value(c, 'pack')).toBe('Not reported')
    expect(value(c, 'failed')).toBe('None')
    expect(value(c, 'control')).toContain('Not reported')
    // Without a control repo nothing links.
    expect(c.querySelectorAll('a[href^="https:"]')).toHaveLength(0)
  })

  it('the screens set elsewhere and each app\'s settings', () => {
    const { f } = answering(OPERATIONS_CALM)
    const c = factory(f)
    expect([...c.querySelectorAll('[data-setting]')].map(a => a.getAttribute('href'))).toEqual(['#agents', '#machines', '#context', '#health', '#config'])
    expect([...c.querySelectorAll('[data-st-app]')].map(a => a.getAttribute('href'))).toEqual(['#app/shop/settings', '#app/admin/settings'])
    expect(q(c, '.st-title')?.textContent).toBe('Factory settingsHow the whole factory runs, across 2 apps')
  })

  it.each([['loading', 'Reading /v1/config…'], ['failed', 'Settings unavailable: /v1/config did not answer.']] as const)('config %s', (why, text) => {
    const { f } = answering(OPERATIONS_CALM)
    const c = factory(f, null, { why })
    expect(q(c, '[data-read-unavailable="config"]')?.textContent).toBe(text)
    expect(q(c, '[data-st-row]')).toBeNull()
    expect(q(c, '[data-setting="machines"]')).toBeTruthy()
  })
})

describe('the prompt to copy and the Read-only note', () => {
  it('copies the prompt and says so; a refused clipboard shows the text', async () => {
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    const { f } = answering(OPERATIONS_CALM)
    const c = factory(f)
    fireEvent.click(q(c, '[data-copy-prompt]')!)
    await waitFor(() => expect(q(c, '[data-copy-prompt]')?.textContent).toBe('Prompt copied'))
    expect(writeText).toHaveBeenCalledWith("Change <what you want> in .factory/factory.yaml of example/factory-control and open a PR. Don't merge it.")
    expect(q(c, '[role="status"]')?.textContent).toBe('Prompt copied')
    writeText.mockRejectedValueOnce(new Error('no'))
    fireEvent.click(q(c, '[data-copy-prompt]')!)
    await waitFor(() => expect(q(c, '[data-prompt-text] code')?.textContent).toContain('.factory/factory.yaml of example/factory-control'))
  })

  it('the note opens on focus, is described by the button, and closes on Escape', async () => {
    const { f } = answering(OPERATIONS_CALM)
    const c = factory(f)
    const note = q(c, '[data-settings-readonly]')!
    expect(note.tagName).toBe('BUTTON')
    expect(note.textContent).toBe('Read-only. Edit in code')
    act(() => note.focus())
    const panel = await waitFor(() => { const p = document.querySelector<HTMLElement>('[data-ro-panel]'); expect(p).toBeTruthy(); return p! })
    expect(panel.getAttribute('role')).toBe('tooltip')
    expect(note.getAttribute('aria-describedby')).toBe(panel.id)
    expect(panel.textContent).toContain('a pull request to .factory/ in example/factory-control')
    fireEvent.keyDown(note, { key: 'Escape' })
    await waitFor(() => expect(document.querySelector('[data-ro-panel]')).toBeNull())
  })
})

describe('App settings', () => {
  const app = (name: string, config: ConfigResponse | null = cfg(), why?: 'loading' | 'failed') =>
    render(<AppSettings app={name} config={config} why={why} />).container

  it('every field set, each linked to its file at the applied commit', () => {
    const c = app('shop')
    expect(q(c, '.st-title')?.textContent).toBe('App settingsshop · how the factory runs this app')
    expect(value(c, 'repo')).toBe('example/shop ↗')
    expect(q<HTMLAnchorElement>(c, '[data-st-row="repo"] .st-v a')?.href).toBe('https://github.com/example/shop')
    expect(value(c, 'path')).toBe('webThe folder runs work in.')
    expect(value(c, 'triggers')).toBe('requestWhat starts a run. request: someone asks through the CLI, MCP or console.')
    // Where triggers live depends on the tree format, which App settings does not read: no file link.
    expect(src(c, 'triggers').tagName).toBe('SPAN')
    expect(src(c, 'triggers').textContent).toBe('in .factory/; the file depends on the tree')
    expect(value(c, 'display')).toBe('Shop front · tealThe name and colour on cards and in the app menu.')
    expect(q(c, '[data-st-row="related"] a')?.getAttribute('href')).toBe('#app/admin/settings')
    for (const id of ['repo', 'path', 'display', 'related']) {
      expect((src(c, id) as HTMLAnchorElement).href, id).toBe(`${BASE}/blob/${APPLIED}/.factory/factory.yaml`)
      expect(src(c, id).textContent, id).toBe('factory.yaml')
    }
    expect(q(c, '[data-refused]')?.textContent).toContain('the problems are on Factory settings')
    expect(q<HTMLAnchorElement>(c, '[data-refused] a[href="#settings"]')).toBeTruthy()
  })

  it('nothing optional set: Repo root, None, Not set, each marked not set', () => {
    const c = app('admin', cfg({ problems: [] }))
    expect(value(c, 'path')).toBe('Repo rootThe folder runs work in. Not set: the whole repo.')
    expect(value(c, 'triggers')).toBe('NoneNothing starts a run for this app.')
    expect(value(c, 'display')).toBe('Not set · shows adminThe name and colour on cards and in the app menu.')
    expect(value(c, 'related')).toBe('NoneLinks between apps on the All apps graph.')
    for (const id of ['path', 'display', 'related']) expect(src(c, id).textContent, id).toBe('factory.yamlnot set')
    expect(q(c, '[data-refused]')).toBeNull()
  })

  it('an app the config does not list, and the config read missing', () => {
    expect(q(app('nope'), '[data-app-unlisted="nope"]')?.textContent).toBe("The factory's configuration does not list nope.")
    expect(q(app('nope'), '[data-copy-prompt]')?.dataset.prompt).toContain('Add the nope app')
    expect(q(app('shop', null, 'failed'), '[data-read-unavailable="config"]')?.textContent).toBe('Settings unavailable: /v1/config did not answer.')
  })
})
