import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Runs } from '../AgentsRunsViews.tsx'
import { SAMPLE } from '../data.ts'
import { scopeTo } from './scope.ts'

describe('scopeTo', () => {
  it("keeps only the app's runs, so an app's Runs screen does not list another app's", () => {
    const all = SAMPLE.runList ?? []
    expect(all.some(r => r.app === 'getrusty')).toBe(true)
    const scoped = scopeTo(SAMPLE, 'getrusty').runList ?? []
    expect(scoped.length).toBeGreaterThan(0)
    expect(scoped.every(r => r.app === 'getrusty')).toBe(true)
    expect(scoped.map(r => r.key)).toEqual(all.filter(r => r.app === 'getrusty').map(r => r.key))
  })

  it('leaves an unread run list unread', () => {
    expect(scopeTo({ ...SAMPLE, runList: null }, 'getrusty').runList).toBeNull()
  })

  it("an app's Runs screen hides the App column and its filter and lists only that app's runs", () => {
    const other = (SAMPLE.runList ?? []).filter(r => r.app !== 'getrusty')
    const html = renderToStaticMarkup(createElement(Runs, { d: scopeTo(SAMPLE, 'getrusty'), now: 0, app: 'getrusty' }))
    expect(html).not.toContain('data-col="app"')
    expect(html).not.toContain('data-filter="app"')
    for (const r of other) expect(html).not.toContain(`data-run="${r.key}"`)
    const all = renderToStaticMarkup(createElement(Runs, { d: SAMPLE, now: 0 }))
    expect(all).toContain('data-col="app"')
    expect(all).toContain('data-filter="app"')
  })
})
