// /v1 answers for the All apps tests: the live capture's shapes (src/fixtures/v1-live.ts) with generic apps, so
// `satisfies` proves every field is one the factory serves. `display` and `related` are the optional fields the
// factory change "Apps: a colour and related apps, as code" adds; ConfigApp allows them.
import type { ConfigResponse, NeedsYouResponse, StatusItem, StatusResponse } from '../api.ts'
import { LIVE_CONFIG, LIVE_STATUS } from '../fixtures/v1-live.ts'

export const NOW = Date.parse('2026-12-16T12:00:00Z')
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString()

const base = LIVE_STATUS.items[0]
/** One status item with the live capture's fields, changed where a test needs it. */
export const item = (over: Partial<StatusItem> & Pick<StatusItem, 'key' | 'app'>): StatusItem => ({ ...base, ...over })

export const STATUS = {
  ...LIVE_STATUS,
  liveStep: { key: 'BILL-4', kind: 'build', startedAt: at(14) },
  items: [
    item({ key: 'BILL-4', app: 'billing-api', state: 'running', runState: 'running', title: 'Invoice totals in cents', updatedAt: at(2),
      plain: { text: 'Building the change.', who: 'factory' }, progress: { percent: 33, step: 'build' } }),
    item({ key: 'BILL-5', app: 'billing-api', state: 'triaged', title: 'Refund endpoint', updatedAt: at(30),
      plain: { text: 'The plan is ready for you.', who: 'owner' }, progress: { percent: 17, step: 'plan' } }),
    item({ key: 'SHOP-2', app: 'web-shop', state: 'queued', title: 'Cart badge', updatedAt: at(240) }),
  ],
  merged: [
    item({ key: 'BILL-1', app: 'billing-api', state: 'merged', title: 'Currency codes', updatedAt: at(60 * 24 * 2) }),
    item({ key: 'BILL-2', app: 'billing-api', state: 'merged', title: 'Old change', updatedAt: at(60 * 24 * 10) }),
    item({ key: 'BILL-3', app: 'billing-api', state: 'merged', title: 'Taken back', updatedAt: at(60 * 24), takenBackBy: 'BILL-6' }),
    item({ key: 'SHOP-1', app: 'web-shop', state: 'merged', title: 'Product grid', updatedAt: at(60 * 5) }),
  ],
} satisfies StatusResponse

export const NEEDS = {
  rows: [
    { kind: 'failed-run', id: 'failed-run:1', key: 'SHOP-3', app: 'web-shop', runId: '8b55da52-15ba-42f9-9dba-02cad052a8a5', title: 'Checkout copy',
      reason: 'CI still red after 2 fix rounds', branch: null, branchUrl: null, prNumber: null, prUrl: null },
    { kind: 'run-pr', id: 'run-pr:1', key: 'DOCS-1', app: 'docs-site', runId: 'e8d97272-8c7d-405a-972f-40b9ec1a6ac3', title: 'Search page',
      prNumber: 7, prUrl: 'https://github.com/acme/docs-site/pull/7', tier: 'full-review', tierReasons: [], state: 'waiting', waitKind: 'review' },
  ],
  briefsTotal: 0, openSessionPrs: 0, sessionLane: null, raisedTotal: 0, forgeUnavailable: false,
} satisfies NeedsYouResponse

const app = (name: string, extra: Record<string, unknown> = {}) => ({
  name, repo: { owner: 'acme', name }, url: `https://github.com/acme/${name}`, triggers: ['request'], ...extra,
})

/** Three apps; billing-api and web-shop share context, docs-site has a colour of its own. */
export const CONFIG = {
  ...LIVE_CONFIG,
  controlRepo: { owner: 'acme', name: 'factory-control' },
  owner: { login: 'acme-owner' },
  apps: [
    app('billing-api', { display: { color: 'teal' }, related: ['web-shop'] }),
    app('web-shop'),
    app('docs-site', { display: { color: 'rose' }, related: ['no-such-app', 'docs-site'] }),
  ],
} satisfies ConfigResponse

/** The same apps as an older factory sends them: no colour, no links. */
export const CONFIG_PLAIN = { ...CONFIG, apps: [app('billing-api'), app('web-shop'), app('docs-site')] } satisfies ConfigResponse
