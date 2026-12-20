import { describe, expect, it } from 'vitest'
import type { ConfigResponse } from './api.ts'
import type { ConfigBudget } from './settingsApi.ts'
import { APPLIED, FAILED, OPERATIONS_BUSY, OPERATIONS_CALM, SETTINGS_CONFIG } from './fixtures/v1-operations.ts'
import {
  appFactsOf, appPrompt, budgetOf, capOf, capShare, configAppNames, driftOf, factoryPrompt, linksOf, packOf, pauseOf, problemsOf, restartOf, toOperations, usd,
  pauseInCode, usdSpent, type OpsState,
} from './settings.ts'

const cfg = (x: Partial<ConfigResponse> = {}): ConfigResponse => ({ ...SETTINGS_CONFIG, ...x } as ConfigResponse)
const ok = (data = OPERATIONS_CALM as typeof OPERATIONS_CALM | typeof OPERATIONS_BUSY): OpsState => ({ state: 'ok', data })
const BASE = 'https://github.com/example/factory-control'

describe('links: every value at the applied commit, built only from checked parts', () => {
  it('a file, the folder, a commit and the repo', () => {
    const l = linksOf(cfg())
    expect(l.commit).toBe(APPLIED)
    expect(l.file('factory.yaml')).toBe(`${BASE}/blob/${APPLIED}/.factory/factory.yaml`)
    expect(l.file('policies/local.yaml')).toBe(`${BASE}/blob/${APPLIED}/.factory/policies/local.yaml`)
    expect(l.tree).toBe(`${BASE}/tree/${APPLIED}/.factory`)
    expect(l.commitHref(FAILED)).toBe(`${BASE}/commit/${FAILED}`)
    expect(l.repo).toBe(BASE)
  })
  it.each([
    ['no applied commit', { appliedCommit: null }],
    ['a short commit', { appliedCommit: 'abc1234' }],
    ['a repo that is not a repo', { controlRepo: { owner: 'a/b', name: 'x' } }],
    ['no control repo', { controlRepo: null }],
  ])('%s: no file link', (_n, x) => {
    const l = linksOf(cfg(x as Partial<ConfigResponse>))
    expect(l.file('factory.yaml')).toBeNull()
    expect(l.tree).toBeNull()
  })
  it('no config: nothing links', () => {
    const l = linksOf(null)
    expect([l.commit, l.tree, l.repo, l.file('models.yaml'), l.commitHref(FAILED)]).toEqual([null, null, null, null, null])
  })
})

describe('the prompts name the control repo and never ask to merge', () => {
  it('factory, app, and an app the config does not list', () => {
    expect(factoryPrompt(cfg())).toBe("Change <what you want> in .factory/factory.yaml of example/factory-control and open a PR. Don't merge it.")
    expect(appPrompt(cfg(), 'shop', true)).toBe("Change <what you want> for the shop app in .factory/ of example/factory-control and open a PR. Don't merge it.")
    expect(appPrompt(cfg(), 'nope', false)).toBe("Add the nope app to .factory/factory.yaml of example/factory-control and open a PR. Don't merge it.")
    expect(factoryPrompt(null)).toContain("my factory's control repo")
  })
})

describe('Running: pause, cap, budget, restart and drift', () => {
  it('pause: operations first, then status, then config; nothing is not reported', () => {
    expect(pauseOf(ok(OPERATIONS_BUSY), { paused: false }, cfg())).toEqual({ paused: true, reason: 'Waiting for the release window', apps: ['shop'] })
    expect(pauseOf({ state: 'not-served' }, { paused: true, pauseReason: 'Holiday' }, cfg())).toEqual({ paused: true, reason: 'Holiday', apps: [] })
    expect(pauseOf({ state: 'failed' }, null, cfg({ paused: true }))).toEqual({ paused: true, reason: null, apps: [] })
    expect(pauseOf({ state: 'failed' }, null, cfg({ paused: undefined }))).toBeNull()
    // A reason is never shown for a factory that runs.
    expect(pauseOf({ state: 'loading' }, { paused: false, pauseReason: 'old' }, null)).toEqual({ paused: false, reason: null, apps: [] })
  })
  it('pause in code: the applied code, a paused app in code, or a scope\'s code pause; never without the read', () => {
    expect(pauseInCode(ok(OPERATIONS_BUSY))).toEqual({ factory: true, apps: [] })
    expect(pauseInCode(ok())).toEqual({ factory: false, apps: [] })
    // An app paused in code is not the factory paused in code.
    expect(pauseInCode(ok({ ...OPERATIONS_CALM, code: { pausedApps: ['shop'] } }))).toEqual({ factory: false, apps: ['shop'] })
    const appScope = { ...OPERATIONS_BUSY.scopes[0], scope: { kind: 'app' as const, app: 'admin' } }
    // An emergency factory pause with one app paused in code: the factory pause is not in code.
    const emergency = { ...OPERATIONS_CALM, scopes: [{ ...OPERATIONS_BUSY.scopes[0], codePaused: false, emergency: true }, appScope] } as typeof OPERATIONS_CALM
    expect(pauseInCode(ok(emergency))).toEqual({ factory: false, apps: ['admin'] })
    expect(pauseInCode({ state: 'not-served' })).toEqual({ factory: false, apps: [] })
  })
  it('cap: in force now, today\'s runs from status, and whether code sets it', () => {
    expect(capOf(ok(), { used: 3, cap: 100 }, cfg())).toEqual({ cap: 100, used: 3, inCode: false })
    expect(capOf(ok(OPERATIONS_BUSY), { used: 3, cap: 100 }, cfg())).toEqual({ cap: 40, used: 3, inCode: true })
    expect(capOf({ state: 'not-served' }, { used: 5, cap: 60 }, cfg())).toEqual({ cap: 60, used: 5, inCode: null })
    expect(capOf({ state: 'not-served' }, null, cfg({ dailyRunCap: 7 }))).toEqual({ cap: 7, used: null, inCode: null })
    expect(capOf({ state: 'failed' }, { used: 'x' }, cfg({ dailyRunCap: null }))).toEqual({ cap: null, used: null, inCode: null })
  })
  it('the bar: a share of the cap, full at a cap of 0, none without a count', () => {
    expect(capShare({ cap: 100, used: 3, inCode: null })).toBe(3)
    expect(capShare({ cap: 10, used: 30, inCode: null })).toBe(100)
    expect(capShare({ cap: 0, used: 0, inCode: null })).toBe(100)
    expect(capShare({ cap: 10, used: null, inCode: null })).toBeNull()
  })
  it('budget: read only when it has its fields', () => {
    expect((budgetOf(cfg()) as ConfigBudget).monthlyBudgetUsd).toBe(400)
    expect(budgetOf(cfg({ budget: undefined }))).toBeNull()
    expect(budgetOf(cfg({ budget: null }))).toBe('uncounted')
    expect(budgetOf(cfg({ budget: { route: 'seat' } }))).toBeNull()
    expect((budgetOf(cfg({ budget: { ...SETTINGS_CONFIG.budget, monthlyBudgetUsd: null } })) as ConfigBudget).monthlyBudgetUsd).toBeNull()
    expect([usd(184), usd(2.5), usd(400)]).toEqual(['$184', '$2.50', '$400'])
    expect([usdSpent(399.6), usdSpent(2.509), usdSpent(184), usdSpent(0.29), usdSpent(1.15)]).toEqual(['$399', '$2.50', '$184', '$0.29', '$1.15'])
  })
  it('restart and drift: only from the operations read', () => {
    expect(restartOf(ok())).toEqual([])
    expect(restartOf(ok(OPERATIONS_BUSY))).toEqual(['liveSteps'])
    expect(driftOf(ok(OPERATIONS_BUSY))?.map(d => d.check)).toEqual(['live-steps', 'app-ci'])
    for (const s of [{ state: 'not-served' }, { state: 'failed' }, { state: 'loading' }, { state: 'unreachable' }] as OpsState[]) {
      expect(restartOf(s)).toBeNull()
      expect(driftOf(s)).toBeNull()
    }
  })
  it('an operations answer without its parts is not read', () => {
    expect(toOperations(OPERATIONS_CALM)).toBe(OPERATIONS_CALM)
    expect(toOperations({})).toBeNull()
    expect(toOperations({ ...OPERATIONS_CALM, drift: { items: 'x' } })).toBeNull()
    expect(toOperations(null)).toBeNull()
  })
})

describe('Configuration: problems and the pack', () => {
  it('a problem links to its file at the refused commit, only for a clean .factory/ path', () => {
    expect(problemsOf(cfg())).toEqual([{
      file: '.factory/factory.yaml', line: 12, rule: 'toolchain-pin', message: 'apps.shop.toolchains.node: "latest" is not a pinned version',
      href: `${BASE}/blob/${FAILED}/.factory/factory.yaml`,
    }])
    const odd = problemsOf(cfg({ problems: [
      { file: '../etc/passwd', line: null, rule: 'x', layer: 'parse', message: 'm', fix: 'f' },
      { file: '.factory/../x', line: null, rule: 'x', layer: 'parse', message: 'm', fix: 'f' },
      { nope: 1 },
    ] }))
    expect(odd.map(p => p.href)).toEqual([null, null])
  })
  it('the pack: not reported, none pinned, or a ref with its commit', () => {
    expect(packOf(cfg())).toEqual({ ref: 'v1.2.0', commit: 'd'.repeat(40), hashed: true })
    expect(packOf(cfg({ pack: null }))).toBeNull()
    expect(packOf(cfg({ pack: undefined }))).toBeUndefined()
    expect(packOf(null)).toBeUndefined()
  })
})

describe('App settings: one entry, field by field', () => {
  it('every optional field set', () => {
    expect(appFactsOf(SETTINGS_CONFIG.apps[0])).toEqual({
      repo: 'example/shop', repoHref: 'https://github.com/example/shop', path: 'web', triggers: ['request'],
      displayName: 'Shop front', color: 'teal', related: ['admin'],
    })
  })
  it('none set: not set, never a default; a repo URL off GitHub is not linked', () => {
    expect(appFactsOf({ name: 'x', repo: { owner: 'example', name: 'x' }, url: 'https://example.com/x' })).toEqual({
      repo: 'example/x', repoHref: null, path: undefined, triggers: null, displayName: undefined, color: undefined, related: undefined,
    })
  })
  it('the apps in config order', () => {
    expect(configAppNames(cfg())).toEqual(['shop', 'admin'])
    expect(configAppNames(null)).toEqual([])
  })
})
