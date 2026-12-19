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
      hist({ key: 'SHOP-11', state: 'cancelled', runId: '3f6c2a1e-8b4d-4e2f-9a7c-1d5e6f7a8b9c' }),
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
    expect(spendOf(1.84, 0.5)).toEqual({ spend: '$1.84', spendValue: 1.84, spendReported: false })
    expect(spendOf(null, 0.0877)).toEqual({ spend: '$0.09', spendValue: 0.0877, spendReported: true })
    const none = { spend: null, spendValue: null, spendReported: false }
    expect(spendOf(null, null)).toEqual(none)
    expect(spendOf(null, undefined)).toEqual(none)
    expect(spendOf(null, Number.NaN)).toEqual(none)
    expect(spendOf(null, -0.5)).toEqual(none)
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

  it('a count-mode spendUsd of 0 is unpriced: the reported cost shows, marked, on open and merged rows; usage mode keeps $0.00', () => {
    const status: StatusResponse = {
      ...STATUS, liveStep: null,
      items: [
        item({ key: 'SHOP-60', app: 'web-shop', state: 'running', runState: 'running', spendUsd: 0, meterMode: 'count', reportedCostUsd: 0.77 }),
        item({ key: 'SHOP-61', app: 'web-shop', state: 'running', runState: 'running', spendUsd: 0, meterMode: 'usage', reportedCostUsd: 0.77 }),
        item({ key: 'SHOP-62', app: 'web-shop', state: 'running', runState: 'running', spendUsd: 0, meterMode: null, reportedCostUsd: null }),
      ],
    }
    const merged = toItem(item({ key: 'SHOP-63', app: 'web-shop', state: 'merged', spendUsd: 0, meterMode: 'count', reportedCostUsd: 1.1 }), NOW)
    const rows = toRunTable(toRunViews(status, NOW), [hist({ key: 'SHOP-63', state: 'merged', runId: 'c1d2e3f4-5a6b-4c7d-8e9f-0a1b2c3d4e5f' })], [merged])
    expect(byKey(rows, 'SHOP-60')).toMatchObject({ spend: '$0.77', spendValue: 0.77, spendReported: true })
    expect(byKey(rows, 'SHOP-61')).toMatchObject({ spend: '$0.00', spendValue: 0, spendReported: false })
    expect(byKey(rows, 'SHOP-62')).toMatchObject({ spend: null, spendReported: false })
    expect(byKey(rows, 'SHOP-63')).toMatchObject({ spend: '$1.10', spendValue: 1.1, spendReported: true })
    // With no history, status's merged row stands in, read the same way.
    expect(byKey(toRunTable([], null, [merged]), 'SHOP-63')).toMatchObject({ spend: '$1.10', spendReported: true })
    // The sort uses the amount shown: the reported costs above the usage-mode $0.00.
    expect(keys(queryRuns(rows, { ...EMPTY_QUERY, sort: 'spend' }))).toEqual(['SHOP-63', 'SHOP-60', 'SHOP-61', 'SHOP-62'])
  })

  it('shows reported spend with a muted "list" and "all steps" plus the Dashboard\'s wording in its tooltip; priced spend as before', () => {
    const rows = toRunTable([], [hist({ key: 'SHOP-40', state: 'merged', reportedCostUsd: 0.3 }), hist({ key: 'SHOP-41', state: 'merged', reportedCostUsd: 0.3 })], [
      toItem(item({ key: 'SHOP-41', app: 'web-shop', state: 'merged', spendUsd: 0.61 }), NOW),
    ])
    const out = renderToStaticMarkup(createElement(RunsTable, {
      rows, shown: rows, query: EMPTY_QUERY, onQuery: () => {}, openKey: null, onOpen: () => {}, now: NOW, app: null, hrefOf: k => k, styleOf: () => ({}),
    }))
    expect(out).toContain('<span title="Harness-reported, all steps, list price, not a bill" data-spend-reported="true">$0.30<span class="rt-soft"> list</span></span>')
    expect(out).toContain('data-f="spend">$0.61</td>')
    expect(out.match(/data-spend-reported/g)).toHaveLength(1)
  })
})

describe('app names in the table', () => {
  it('shows labelOf in the App column and the count; keys and links keep the id', () => {
    const rows = toRunTable([], [hist({ key: 'SHOP-50', state: 'merged', runId: '7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d' })], null)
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
