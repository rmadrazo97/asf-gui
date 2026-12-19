// A fabricated `status {key}` answer for the run-detail page, in the factory's wire shape (docs/api/v1-schemas.json,
// `/v1/status` kind `item`). No live data: every id, key and URL here is made up.
import type { ItemEvent, ItemStatusResponse } from '../api.ts'

/** One log row, as `status {key}` lists it. */
export const ev = (id: number, event: string, over: Partial<ItemEvent> = {}): ItemEvent =>
  ({ id, at: `2026-12-18T10:${String(id).padStart(2, '0')}:00.000Z`, event, decision: 'ok', reason: null, actor: 'service', runId: null, stepId: null, data: {}, ...over })

/**
 * A request in review on a key route (`anthropic-api`, so spend, budget and calls are counted): a person asked on the
 * CLI, a rule accepted, three steps ran and a pull request is open.
 */
export const SHOP40: ItemStatusResponse = {
  kind: 'item',
  item: {
    key: 'SHOP-40', app: 'shop', state: 'in_review', reason: null, title: 'Make the cart total round half up',
    runState: 'waiting', waitKind: 'review', tier: 'approve-merge', prNumber: 12, prUrl: 'https://github.com/example-org/shop/pull/12',
    updatedAt: '2026-12-18T10:40:00.000Z', createdAt: '2026-12-18T10:01:00.000Z', origin: 'person', evidence: null, occurrences: 1,
    wouldAutoMerge: false, autoMergeBlockers: ['not-approve-merge', 'coverage-unknown'],
    isolation: 'poc-vm', egress: 'allowlist', containment: 'in-sandbox', deniedEgress: 0,
    modelRoute: 'anthropic-api', meterMode: 'usage', spendUsd: 1.5, reportedUsd: null, budgetUsd: 15, calls: 41, callCap: 400,
    route: 'direct', parentKey: null,
  },
  brief: {
    route: 'direct', title: 'Make the cart total round half up', intent: 'The cart total rounds down; round half up instead.',
    acceptance: ['A total of 10.005 shows 10.01', 'No other screen changes'], questions: [], version: 1, status: 'accepted',
    sha256: '0'.repeat(64), acceptable: true,
  },
  run: {
    id: '00000000-0000-4000-8000-000000000001', state: 'waiting', waitKind: 'review', reason: null, prNumber: 12,
    prUrl: 'https://github.com/example-org/shop/pull/12', tier: 'approve-merge', elapsedMs: 1_860_000, createdAt: '2026-12-18T10:05:00.000Z',
    modelId: 'example-model-1', isolation: 'poc-vm', egress: 'allowlist', containment: 'in-sandbox', deniedEgress: 0,
    wouldAutoMerge: false, autoMergeBlockers: ['not-approve-merge', 'coverage-unknown'],
  },
  step: { kind: 'verify', seq: 3, state: 'ok', startedAt: '2026-12-18T10:30:00.000Z', endedAt: '2026-12-18T10:39:00.000Z' },
  events: [
    ev(1, 'item.created', { actor: 'person:p-1@cli', data: { key: 'SHOP-40', app: 'shop', requesterId: 'p-1' } }),
    ev(2, 'step.started', { stepId: 's-1', data: { seq: 1, kind: 'triage' } }),
    ev(3, 'step.ended', { stepId: 's-1', data: { kind: 'triage', state: 'ok', wallMs: 180_000 } }),
    ev(4, 'brief.drafted', { data: { route: 'direct', version: 1, questions: 0, acceptance: 2 } }),
    ev(5, 'brief.accepted', { data: { via: 'rule', version: 1 } }),
    ev(6, 'step.started', { stepId: 's-2', data: { seq: 2, kind: 'build' } }),
    ev(7, 'step.ended', { stepId: 's-2', data: { kind: 'build', state: 'ok', wallMs: 1_860_000 } }),
    ev(8, 'publish.done', { data: { prNumber: 12, changedPaths: 2 } }),
    ev(9, 'step.started', { stepId: 's-3', data: { seq: 3, kind: 'verify' } }),
    ev(10, 'step.ended', { stepId: 's-3', data: { kind: 'verify', state: 'ok', wallMs: 540_000 } }),
    ev(11, 'tier.chosen', { data: { tier: 'approve-merge', reasons: [] } }),
    ev(12, 'checks.finished', { data: { green: true, failed: 0, pending: 0 } }),
  ],
  lastLogId: 12,
}


/** The same request on the `seat` route: the factory counts no spend, budget or calls there (all null). */
export const SHOP40_SEAT: ItemStatusResponse = {
  ...SHOP40,
  item: { ...SHOP40.item, modelRoute: 'seat', meterMode: null, spendUsd: null, reportedUsd: null, budgetUsd: null, calls: null, callCap: null },
}
