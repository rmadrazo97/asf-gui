// Example answers for the Factory settings and App settings screens, in the shapes of docs/api/v1-schemas.json
// (src/api.test.ts checks them). Invented values: no live factory, owner or repo.
import type { ConfigResponse } from '../api.ts'
import type { OperationsResponse } from '../settingsApi.ts'

export const APPLIED = 'b'.repeat(40)
export const FAILED = 'c'.repeat(40)

/** An OFS factory running as its code says: not paused, nothing to restart, no drift. */
export const OPERATIONS_CALM = {
  appliedCommit: APPLIED,
  operations: { paused: false, pauseReason: '', pausedApps: [], dailyRunCap: 100, liveSteps: 2, sessionPollSeconds: 30 },
  code: {},
  scopes: [],
  restartNeeded: [],
  drift: { checkedAt: '2026-12-20T11:45:00.000Z', items: [] },
} satisfies OperationsResponse

/** Paused for a reason, the cap set in code, one key waiting for a restart and two drift checks. */
export const OPERATIONS_BUSY = {
  appliedCommit: APPLIED,
  operations: { paused: true, pauseReason: 'Waiting for the release window', pausedApps: ['shop'], dailyRunCap: 40, liveSteps: 2, sessionPollSeconds: 30 },
  code: { paused: true, pauseReason: 'Waiting for the release window', dailyRunCap: 40, liveSteps: 3 },
  scopes: [{
    scope: { kind: 'factory' }, paused: true, emergency: false, codePaused: true, stopPr: null, resumePr: null, stopPrPending: false, notInCode: false,
  }],
  restartNeeded: ['liveSteps'],
  drift: {
    checkedAt: '2026-12-20T11:45:00.000Z',
    items: [
      { check: 'live-steps', level: 'notice', reason: 'The code asks for 3 live steps; this process started with 2.' },
      { check: 'app-ci', level: 'notice', app: 'shop', reason: 'The app repo has no required check named ci.' },
    ],
  },
} satisfies OperationsResponse

/** A config whose app sets every optional field, with a budget, a pinned pack and a refused commit with one problem. */
export const SETTINGS_CONFIG = {
  controlRepo: { owner: 'example', name: 'factory-control' },
  owner: { login: 'example-owner', id: 1 },
  appliedCommit: APPLIED, lastFailedCommit: FAILED,
  problems: [{
    file: '.factory/factory.yaml', line: 12, rule: 'toolchain-pin', layer: 'schema',
    message: 'apps.shop.toolchains.node: "latest" is not a pinned version', fix: 'Pin an exact version, such as 24.2.0.',
  }],
  apps: [
    {
      name: 'shop', repo: { owner: 'example', name: 'shop' }, url: 'https://github.com/example/shop', triggers: ['request'],
      path: 'web', display: { name: 'Shop front', color: 'teal' }, related: ['admin'],
    },
    { name: 'admin', repo: { owner: 'example', name: 'admin' }, url: 'https://github.com/example/admin', triggers: [] },
  ],
  runner: null, lanes: null, dailyRunCap: 100, paused: false,
  session: { kitText: 'An example kit text.', mcpUrl: 'http://127.0.0.1:7461/mcp' },
  pack: { ref: 'v1.2.0', commit: 'd'.repeat(40), contentHash: `sha256:${'e'.repeat(64)}` },
  budget: {
    route: 'anthropic-api', meterMode: 'usage', monthlyBudgetUsd: 400, monthSpentUsd: 184, monthCounted: true,
    providerLimitUsd: null, tierUsd: null, checkedOn: '2026-12-20', prices: [],
  },
} satisfies ConfigResponse
