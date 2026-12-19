// The Runs table's optional history and status fields (factory PR pending): never-ran rows, who asked and the
// harness-reported spend. Fixtures are fabricated (generic apps); an older factory's rows, without the fields, stay as before.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { HistoryRow, StatusResponse } from './api.ts'
import { item, NOW, STATUS } from './apps/fixtures.ts'
import { RunsTable } from './components/runs/RunsTable.tsx'
import { toItem } from './live.ts'
import { toRunViews } from './runs.ts'
import { EMPTY_QUERY, queryRuns, spendOf, toRunTable, type RunTableRow } from './runsTable.ts'

const hist = (over: Partial<HistoryRow> & Pick<HistoryRow, 'key' | 'state'>): HistoryRow =>
  ({ app: 'web-shop', title: `Title of ${over.key}`, reason: null, actor: 'owner', at: '2026-12-15T10:00:00.000Z', prUrl: null, ...over })
const keys = (rows: readonly RunTableRow[]) => rows.map(r => r.key)
const byKey = (rows: readonly RunTableRow[], k: string) => rows.find(r => r.key === k)!

describe('history rows that never ran', () => {
  it('leaves out a row whose runId is null; keeps one with a run and, from an older factory, one with no runId', () => {
    const rows = toRunTable([], [
      hist({ key: 'SHOP-10', state: 'expired', runId: null }),
      hist({ key: 'SHOP-11', state: 'cancelled', runId: 'run-11' }),
      hist({ key: 'SHOP-12', state: 'cancelled' }),
    ], null)
    expect(keys(rows)).toEqual(['SHOP-11', 'SHOP-12'])
  })
})

describe('who asked, on history rows', () => {
  it('reads history origin when sent; with none, status merged fills it; else it stays empty', () => {
    const merged = toItem(item({ key: 'SHOP-21', app: 'web-shop', state: 'merged', origin: 'person' }), NOW)
    const rows = toRunTable([], [
      hist({ key: 'SHOP-20', state: 'merged', origin: 'agent' }),
      hist({ key: 'SHOP-21', state: 'merged', origin: 'agent' }),
      hist({ key: 'SHOP-22', state: 'merged' }),
    ], [merged, toItem(item({ key: 'SHOP-22', app: 'web-shop', state: 'merged', origin: 'person' }), NOW)])
    expect(byKey(rows, 'SHOP-20').origin).toBe('agent')
    expect(byKey(rows, 'SHOP-21').origin).toBe('agent')
    expect(byKey(rows, 'SHOP-22').origin).toBe('person')
    expect(byKey(toRunTable([], [hist({ key: 'SHOP-23', state: 'failed' })], null), 'SHOP-23').origin).toBeNull()
  })
})

describe('spend', () => {
  it('is spendUsd when set, else the harness-reported cost marked as such, else empty; never a made-up number', () => {
    expect(spendOf('$1.84', 0.5)).toEqual({ spend: '$1.84', spendReported: false })
    expect(spendOf(null, 0.0877)).toEqual({ spend: '$0.09', spendReported: true })
    expect(spendOf(null, null)).toEqual({ spend: null, spendReported: false })
    expect(spendOf(null, undefined)).toEqual({ spend: null, spendReported: false })
    expect(spendOf(null, Number.NaN)).toEqual({ spend: null, spendReported: false })
  })

  it('open rows read status reportedCostUsd; history rows theirs; status spendUsd wins over both', () => {
    const status: StatusResponse = {
      ...STATUS, liveStep: null,
      items: [
        item({ key: 'SHOP-30', app: 'web-shop', state: 'running', runState: 'running', spendUsd: null, reportedCostUsd: 0.42 }),
        item({ key: 'SHOP-31', app: 'web-shop', state: 'running', runState: 'running', spendUsd: 1.5, reportedCostUsd: 0.42 }),
        item({ key: 'SHOP-32', app: 'web-shop', state: 'running', runState: 'running', spendUsd: null }),
      ],
    }
    const rows = toRunTable(toRunViews(status, NOW), [
      hist({ key: 'SHOP-33', state: 'merged', reportedCostUsd: 2.25 }),
      hist({ key: 'SHOP-34', state: 'merged', reportedCostUsd: null }),
    ], null)
    expect(byKey(rows, 'SHOP-30')).toMatchObject({ spend: '$0.42', spendReported: true })
    expect(byKey(rows, 'SHOP-31')).toMatchObject({ spend: '$1.50', spendReported: false })
    expect(byKey(rows, 'SHOP-32')).toMatchObject({ spend: null, spendReported: false })
    expect(byKey(rows, 'SHOP-33')).toMatchObject({ spend: '$2.25', spendReported: true })
    expect(byKey(rows, 'SHOP-34')).toMatchObject({ spend: null, spendReported: false })
    // Reported spend sorts with the priced spend, by amount.
    expect(keys(queryRuns(rows, { ...EMPTY_QUERY, sort: 'spend' }))).toEqual(['SHOP-33', 'SHOP-31', 'SHOP-30', 'SHOP-32', 'SHOP-34'])
  })

  it('shows reported spend with a muted "list" and the Dashboard\'s wording in its tooltip; priced spend as before', () => {
    const rows = toRunTable([], [hist({ key: 'SHOP-40', state: 'merged', reportedCostUsd: 0.3 }), hist({ key: 'SHOP-41', state: 'merged', reportedCostUsd: 0.3 })], [
      toItem(item({ key: 'SHOP-41', app: 'web-shop', state: 'merged', spendUsd: 0.61 }), NOW),
    ])
    const out = renderToStaticMarkup(createElement(RunsTable, {
      rows, shown: rows, query: EMPTY_QUERY, onQuery: () => {}, openKey: null, onOpen: () => {}, now: NOW, app: null, hrefOf: k => k, styleOf: () => ({}),
    }))
    expect(out).toContain('<span title="Harness-reported, list price, not a bill" data-spend-reported="true">$0.30<span class="rt-soft"> list</span></span>')
    expect(out).toContain('data-f="spend">$0.61</td>')
    expect(out.match(/data-spend-reported/g)).toHaveLength(1)
  })
})

describe('app names in the table', () => {
  it('shows labelOf for the App column, its filter and the count; keys, links and filter values keep the id', () => {
    const rows = toRunTable([], [hist({ key: 'SHOP-50', state: 'merged', runId: 'run-50' })], null)
    const props = { rows, shown: rows, query: EMPTY_QUERY, onQuery: () => {}, openKey: null, onOpen: () => {}, now: NOW, hrefOf: (k: string) => `#runs/${k}`, styleOf: () => ({}) }
    const labelOf = (a: string) => (a === 'web-shop' ? 'Web Shop' : a)
    const all = renderToStaticMarkup(createElement(RunsTable, { ...props, app: null, labelOf }))
    expect(all).toMatch(/data-f="app">(<[^>]+>)*Web Shop</)
    expect(all).not.toMatch(/data-f="app">(<[^>]+>)*web-shop</)
    expect(all).toContain('href="#runs/SHOP-50"')
    const one = renderToStaticMarkup(createElement(RunsTable, { ...props, app: 'web-shop', labelOf }))
    expect(one).toMatch(/data-runs-count="true">Web Shop · 1 of 1/)
    // With no labeller (an older factory, or no display.name), the id shows.
    expect(renderToStaticMarkup(createElement(RunsTable, { ...props, app: null }))).toMatch(/data-f="app">(<[^>]+>)*web-shop</)
  })
})
