import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ConfigResponse, NeedsYouResponse, NeedsYouRow, StatusItem, StatusResponse } from './api.ts'
import { Agents, Runs } from './AgentsRunsViews.tsx'
import { Config, Health } from './App.tsx'
import { Home } from './components/Inbox.tsx'
import { SAMPLE, type ConsoleData } from './data.ts'
import {
  BARE_ROWS, BLOCKED, BRIEF, FAILED_RUN_NO_CHANGE, FAILED_RUN_PR_MERGED, FAILED_TRIAGE, FULL_ROWS, LEVEL_WAIT, QUESTION, RAISED, RUN_PR_CONFLICT, SESSION_BRANCH, SESSION_PR, SESSION_REVIEW,
} from './fixtures/v1-inbox.ts'
import {
  ago, duration, fetchExplain, fetchItem, fetchLive, REFRESH_MS, requestCommand, toBudgetNeeds, toConsoleData, toHealth, toItem, toNeed,
} from './live.ts'
import { CONTEXT_Q_MAX, fetchApiPort, fetchConsoleInfo, readAgents, readContextFile, readContextFiles, readOptional, readPipeline, readSkills, repoName } from './live.ts'
import { CONTEXT_FILES, STEP_BUILD } from './fixtures/v1-context.ts'

const NOW = Date.parse('2026-12-04T14:00:00Z')
const minAgo = (m: number) => new Date(NOW - m * 60_000).toISOString()

/* ---------- fixtures in the shapes the live factory serves ---------- */

const status: StatusResponse = {
  kind: 'status',
  health: {
    postgres: { status: 'ok', detail: 'unix socket' },
    vm: { status: 'fail', detail: 'poc-vm stopped' },
    harnessPin: { status: 'ok' },
    config: { status: 'warn', detail: 'last apply failed' },
    ciCheck: [{ status: 'ok', app: 'asf-gui', failures: [] }],
    export: { on: false, backlog: 0, oldestAgeSeconds: null },
    localMode: { mode: 'local', route: 'seat', protectionsOff: ['microvm', 'egress-proxy', 'login-separation'] },
    extraUsageOffConfirmedAt: '2026-12-01T09:00:00Z',
  },
  paused: false,
  pauseReason: null,
  dailyRuns: { used: 3, cap: 12 },
  liveStep: null,
  items: [
    {
      key: 'GH-17', app: 'asf-gui', state: 'in_review', reason: null, title: 'Map the API layer', runState: 'waiting',
      waitKind: 'review', tier: 'full-review', prNumber: 42, prUrl: 'https://github.com/example/asf-gui/pull/42',
      updatedAt: minAgo(2), origin: 'request', isolation: 'poc-vm', egress: 'open', containment: 'local',
      deniedEgress: null, modelRoute: 'tier/coding-mid', spendUsd: 1.234, reportedUsd: 0.9,
      wouldAutoMerge: false, autoMergeBlockers: ['full-review'],
    },
    {
      key: 'GH-8', app: 'asf-gui', state: 'failed', reason: 'checks', title: null, runState: 'failed', waitKind: null,
      tier: null, prNumber: null, prUrl: null, updatedAt: minAgo(300), origin: null, isolation: null, egress: null,
      containment: null, deniedEgress: null, modelRoute: null, spendUsd: null, reportedUsd: null,
      wouldAutoMerge: null, autoMergeBlockers: null,
    },
  ],
  autoMerge: { mode: 'agent-reviewed', apps: [{ app: 'asf-gui', reviews: 'required' }] },
}

const needs: NeedsYouResponse = {
  rows: [
    { kind: 'run-pr', key: 'GH-17', app: 'asf-gui', title: 'Map the API layer', prNumber: 42, prUrl: 'https://github.com/example/asf-gui/pull/42', tier: 'full-review' },
    { kind: 'failed-run', key: 'GH-8', app: 'asf-gui', reason: 'checks', step: 'verify', runId: 'r-9' },
    { kind: 'session-branch', app: 'asf-gui', branch: 'session/fix-strip', prNumber: null },
    { kind: 'brand-new-kind', key: 'GH-99', note: 'something new', count: 2 },
  ],
  briefsTotal: 2,
  openSessionPrs: 1,
  sessionLane: { maxOpenPRs: 2 },
  raisedTotal: 0,
  forgeUnavailable: false,
}

const config: ConfigResponse = {
  controlRepo: { owner: 'example', name: 'factory-control' },
  owner: { login: 'example-owner' },
  appliedCommit: '4c1e9a07b2d3e5f6a7b8',
  lastFailedCommit: null,
  problems: [],
  apps: [{ name: 'asf-gui', repo: '.' }, { name: 'other-app' }],
  runner: { harnessType: 'claude-code', harnessVersion: '2.1.336', modelTier: 'tier/coding-mid', modelId: 'claude-opus-5-5', maxTurns: 200, timeoutMinutes: 180 },
  lanes: { development: { maxOpenPRs: 2 }, attended: null },
  dailyRunCap: 12,
  pack: { ref: 'v0.8.0' },
  sandbox: null,
}

const live = (): ConsoleData => toConsoleData({ status, needs, config }, NOW)
const html = <P extends object>(c: ComponentType<P>, props: P) => renderToStaticMarkup(createElement(c, props))
const home = (d: ConsoleData) => html(Home, { d, now: NOW })

describe('response mapping', () => {
  it('maps owner, app, pack, harness and daily runs from config and status', () => {
    expect(live()).toMatchObject({
      owner: 'example-owner', app: 'asf-gui', pack: 'v0.8.0', harness: '2.1.336', dailyRuns: '3/12', applied: '4c1e9a07b2d3', paused: false,
    })
    expect(toConsoleData({ status: { ...status, paused: true }, needs, config }, NOW).paused).toBe(true)
  })

  it('builds the request command from config.apps[0].name, never "--app undefined"', () => {
    const d = live()
    expect(requestCommand(d.app)).toBe('factory request --app asf-gui ""')
    const bare = toConsoleData({ status, needs, config: { ...config, apps: [] } }, NOW)
    expect(requestCommand(bare.app)).not.toContain('--app')
    expect(requestCommand(undefined)).not.toContain('undefined')
  })

  it('renders one health line per status.health component with its status', () => {
    const d = live()
    expect(d.health.map(h => [h.name, h.value])).toEqual([
      ['postgres', 'ok'], ['vm', 'fail'], ['harnessPin', 'ok'], ['config', 'warn'], ['ciCheck', 'ok'], ['export', 'off'], ['localMode', 'local'],
    ])
    expect(d.health[0]).toEqual({ name: 'postgres', tone: 'ok', value: 'ok', detail: 'unix socket' })
    expect(d.health[1]).toMatchObject({ tone: 'bad', detail: 'poc-vm stopped' })
    expect(d.health[5]).toMatchObject({ tone: 'mute' })
    const out = html(Health, { d })
    for (const name of ['postgres', 'vm', 'harnessPin', 'config', 'ciCheck', 'export', 'localMode']) expect(out).toContain(`>${name}<`)
    expect(toHealth(undefined)).toEqual([])
  })

  it('maps status items: tier, state, PR number and link, and the other fields', () => {
    const i = toItem(status.items[0], NOW)
    expect(i).toMatchObject({
      key: 'GH-17', title: 'Map the API layer', state: 'in_review', run: 'waiting', wait: 'review', tier: 'full-review',
      pr: 42, prUrl: 'https://github.com/example/asf-gui/pull/42', updated: '2 min ago',
    })
    expect(i.facts).toEqual([
      ['origin', 'request'], ['model route', 'tier/coding-mid'], ['isolation', 'poc-vm'], ['egress', 'open'],
      ['containment', 'local'], ['spend', '$1.23'], ['reported', '$0.90'], ['would auto-merge', 'no'], ['auto-merge blockers', 'full-review'],
    ])
    expect(i).toMatchObject({ app: 'asf-gui', updatedAt: minAgo(2) })
    const failed = toItem(status.items[1], NOW)
    expect(failed).toMatchObject({ title: '(no title)', state: 'failed', reason: 'checks', pr: null, tier: null, updated: '5 h ago', facts: [] })

    const d = live()
    // Home shows these in the opened row's detail panel: see Home.fields.test.tsx.
    // The factory says nothing about this one, so the row has no sentence of the console's own.
    expect(home(d)).not.toContain('In review: PR #42')
  })

  it("carries the factory's sentence, percentage, hand-over and merged requests to the page, word for word", () => {
    const row = (key: string, text: string, who: string, step: string, percent: number, back?: string): StatusItem =>
      ({ ...status.items[0], key, title: `Title of ${key}`, plain: { text, who }, progress: { percent, step, ...(back ? { back } : {}) } })
    const s: StatusResponse = {
      ...status,
      items: [row('GH-20', 'Fixing the change: the tests failed', 'factory', 'build', 33, 'Back to Build: the tests failed'), row('GH-21', 'Testing the change', 'factory', 'check', 50)],
      merged: [row('GH-19', 'Merged', 'nobody', 'live', 100)],
    }
    const reason = 'Needs a decision: the tests still fail after the last fix'
    const n: NeedsYouResponse = { ...needs, rows: [{ kind: 'failed-run', key: 'GH-8', app: 'asf-gui', title: 'Broken lint', reason: 'checks', handOver: { state: 'decision', reason } }] }
    const d = toConsoleData({ status: s, needs: n, config }, NOW)
    const out = home(d)
    // Merged requests reach the page's data; Done shows them from `history`, or from here on an older factory (Inbox.test.tsx).
    expect(d.merged?.map(i => [i.key, i.plain?.text, i.progress?.percent])).toEqual([['GH-19', 'Merged', 100]])
    for (const r of s.items) {
      expect(out).toContain(`>${r.plain!.text}</span>`)
      expect(out).toContain(`>${r.progress!.percent}%</span>`)
    }
    expect(out).toContain('>Back to Build: the tests failed</span>')
    expect(out).toContain(`>${reason}</span>`)
    expect(out).toContain('Broken lint')
    // A malformed field is left out, never half shown.
    const bad = toItem({ ...status.items[0], plain: {} as never, progress: { percent: '50', step: 'check' } as never }, NOW)
    expect([bad.plain, bad.progress]).toEqual([undefined, undefined])
    const progress = (p: object) => toItem({ ...status.items[0], progress: { percent: 50, step: 'check', ...p } as never }, NOW).progress
    for (const back of [{}, 5, ['x'], '']) expect(progress({ back })).toEqual({ percent: 50, step: 'check' })
    for (const percent of [-5, 250, 33.3, Number.NaN, null]) expect(progress({ percent })).toBeUndefined()
    for (const percent of [0, 100]) expect(progress({ percent })).toEqual({ percent, step: 'check' })
  })

  it('keeps the key of the request that took one back; a malformed one is left out', () => {
    const by = (takenBackBy: unknown) => toItem({ ...status.items[0], takenBackBy } as StatusItem, NOW).takenBackBy
    expect(by('GH-5')).toBe('GH-5')
    for (const bad of [undefined, null, 5, '', 'GH-0', 'GH-007', 'GH-5/../x', 'javascript:x']) expect(by(bad)).toBeUndefined()
  })

  it('says so when the factory does not list merged requests, or could not read every needs-you row', () => {
    expect(live()).toMatchObject({ merged: null, needsPartial: false })
    expect(home(live())).not.toContain('data-banner="github-partial"')
    const d = toConsoleData({ status: { ...status, items: [], merged: [] }, needs: { ...needs, rows: [], forgeUnavailable: true }, config }, NOW)
    const out = home(d)
    expect(out).toContain('Nothing is in progress.')
    expect(out).toContain('data-banner="github-partial"')
    expect(out).toContain('GitHub could not be read:')
    expect(out).toContain('Nothing else is known to need you.')
    expect(out).not.toContain('Nothing needs you.')
  })

  it('renders needs-you rows by kind, and unknown kinds generically', () => {
    const [pr, failed, session, other] = needs.rows.map(toNeed)
    expect(pr).toMatchObject({ kind: 'run-pr', key: 'GH-17', sev: 'accent', text: 'Review pull request #42: Map the API layer', cmd: 'gh pr view https://github.com/example/asf-gui/pull/42' })
    expect(pr.facts).toContain('tier full-review')
    expect(failed).toMatchObject({ kind: 'failed-run', key: 'GH-8', sev: 'bad', text: 'Run failed: checks', cmd: 'factory status GH-8' })
    expect(failed.facts).toEqual(['asf-gui', 'step verify', 'run r-9'])
    expect(session).toMatchObject({ kind: 'session-branch', key: 'session/fix-strip', text: 'Session branch session/fix-strip has no pull request' })
    expect(other).toMatchObject({ kind: 'brand-new-kind', key: 'GH-99', text: 'brand-new-kind', cmd: 'factory status' })
    expect(other.facts).toEqual(['note something new', 'count 2'])

    const d = live()
    expect(d.needsNote).toBe('2 briefs · 1 open session PR')
    const out = home(d)
    // A row about a listed request shows the request's title and says what the row is, also when the factory sends no sentence.
    expect(out).toContain('Map the API layer')
    expect(out).toContain('Pull request to review')
    expect(out).toContain('data-need="failed-run"')
    expect(out).toContain('session/fix-strip')
    expect(out).toContain('brand-new-kind')
  })

  it('maps every other needs-you kind and the budget lines to rows with their exact command', () => {
    const run = '0b9f6a52-3c1d-4e8f-9a7b-2c4d6e8f0a1b'
    const rows = [
      { kind: 'brief', id: 'b', key: 'GH-25', app: 'asf-gui', title: 'Merge Work into Home', route: 'brief', acceptable: true, version: 1, acceptanceCount: 8, questionCount: 1, expiresAt: '2026-12-18T15:00:00Z' },
      { kind: 'question', id: 'q', key: 'GH-20', app: 'asf-gui', runId: run, count: 2, expiresAt: '2026-12-18T15:00:00Z' },
      { kind: 'raised', id: 'r', key: 'GH-30', app: 'asf-gui', raisedBy: 'security:scanner', evidence: 'checked', occurrences: 1 },
      { kind: 'session-pr', id: 's', app: 'asf-gui', key: null, prNumber: 33, prUrl: 'https://github.com/example/asf-gui/pull/33', branch: 'session/strip', title: 'Strip port', states: ['in_review'], sharedFiles: [] },
      { kind: 'session-review', id: 'v', app: 'asf-gui', key: null, prNumber: 34, prUrl: 'https://github.com/example/asf-gui/pull/34', branch: 'session/review', title: 'Review me', headSha: 'abc', reviewBrief: {} },
      { kind: 'failed-triage', id: 't', key: 'GH-31', app: 'asf-gui', reason: 'limit' },
    ] as unknown as NeedsYouResponse['rows']
    expect(rows.map(toNeed).map(n => [n.kind, n.key, n.text, n.cmd])).toEqual([
      ['brief', 'GH-25', 'Accept the brief for "Merge Work into Home"', 'factory accept GH-25'],
      ['question', 'GH-20', '2 questions parked: answer in your terminal', 'factory answer GH-20'],
      ['raised', 'GH-30', 'Agent-raised by security:scanner · evidence checked', 'factory accept GH-30'],
      ['session-pr', 'session/strip', 'Session pull request #33: Strip port', 'gh pr view https://github.com/example/asf-gui/pull/33'],
      ['session-review', 'session/review', 'Review session pull request #34: Review me', 'gh pr view https://github.com/example/asf-gui/pull/34'],
      ['failed-triage', 'GH-31', 'Triage failed: limit', 'factory status GH-31'],
    ])
    expect(toNeed(rows[0]).facts).toEqual(['asf-gui', 'route brief', '1 question', '8 criteria', 'expires 2026-12-18T15:00:00Z'])
    const counting = (over: object) => toNeed({ ...rows[0], ...over } as unknown as NeedsYouResponse['rows'][number])
    const assuming = (assumptionCount: unknown) => counting({ assumptionCount }).facts
    expect(assuming(2)).toEqual(['asf-gui', 'route brief', '1 question', '2 assumptions', '8 criteria', 'expires 2026-12-18T15:00:00Z'])
    expect(assuming(1)).toContain('1 assumption')
    expect(counting({ assumptionCount: 2 }).assumptionCount).toBe(2)
    for (const bad of [0, -1, 1.5, '2', null, NaN]) {
      expect(assuming(bad)).toEqual(toNeed(rows[0]).facts)
      expect(counting({ assumptionCount: bad }).assumptionCount).toBeUndefined()
      expect(counting({ questionCount: bad }).facts).toEqual(['asf-gui', 'route brief', '8 criteria', 'expires 2026-12-18T15:00:00Z'])
    }
    expect(toBudgetNeeds(['Daily runs 9/10 used', '', 3])).toEqual([{ kind: 'budget', key: '—', text: 'Daily runs 9/10 used', cmd: 'factory status', sev: 'warn' }])
    const d = toConsoleData({ status, needs: { ...needs, budget: ['Daily runs 9/10 used'] }, config }, NOW)
    expect(d.needs.map(n => n.kind)).toEqual(['run-pr', 'failed-run', 'session-branch', 'brand-new-kind', 'budget'])
  })

  it('fills each known row\'s typed fields from the schema-shaped rows, and keeps the text and command', () => {
    const [brief, question, raised, blocked, levelWait, failedTriage, sessionPr, sessionReview] = FULL_ROWS.map(toNeed)
    const run = QUESTION.runId, expiresAt = QUESTION.expiresAt
    expect(brief).toMatchObject({ id: BRIEF.id, title: 'Add a dark theme', expiresAt, acceptable: false, assumptionCount: 1,
      text: 'Accept the brief for "Add a dark theme"', cmd: 'factory accept SHOP-25' })
    expect(question).toMatchObject({ id: QUESTION.id, title: 'Cache the price list', runId: run, expiresAt,
      text: '2 questions parked: answer in your terminal', cmd: 'factory answer SHOP-20' })
    expect(raised).toMatchObject({ id: RAISED.id, title: 'Pin the base image', expiresAt, cmd: 'factory accept SHOP-30' })
    expect(blocked).toEqual({
      kind: 'blocked', key: 'SHOP-40', app: 'shop', sev: 'bad', id: BLOCKED.id, title: 'Move the checkout to the new API', runId: run, expiresAt,
      blocker: { kind: 'missing-access', reason: 'The step cannot read the payments repo.' },
      facts: ['shop', `run ${run}`, `expires ${expiresAt}`],
      text: 'Blocked (missing-access): The step cannot read the payments repo.', cmd: 'factory kill SHOP-40',
    })
    expect(levelWait).toEqual({
      kind: 'level-wait', key: 'SHOP-41', app: 'shop', sev: 'warn', id: LEVEL_WAIT.id, title: 'Ship the search page', runId: run, expiresAt,
      levelNeeded: 'build', facts: ['shop', `run ${run}`, `expires ${expiresAt}`],
      text: 'Waiting: its person no longer holds build', cmd: 'factory status SHOP-41',
    })
    expect(failedTriage).toEqual({ kind: 'failed-triage', key: 'SHOP-54', app: 'shop', sev: 'bad', id: FAILED_TRIAGE.id, facts: ['shop'],
      text: 'Triage failed: harness', cmd: 'factory status SHOP-54' })
    expect(sessionPr).toMatchObject({ key: 'SHOP-33', id: SESSION_PR.id, title: 'Strip the port from links', prUrl: SESSION_PR.prUrl,
      text: 'Session pull request #33: Strip the port from links', cmd: `gh pr view ${SESSION_PR.prUrl}` })
    expect(sessionReview).toMatchObject({ key: 'SHOP-34', id: SESSION_REVIEW.id, title: 'Tidy the order emails', prUrl: SESSION_REVIEW.prUrl,
      text: 'Review session pull request #34: Tidy the order emails', cmd: `gh pr view ${SESSION_REVIEW.prUrl}` })
    // No title on failed-triage; nothing else a row does not carry.
    expect(failedTriage).not.toHaveProperty('title')
    expect(sessionPr).not.toHaveProperty('runId')
  })

  it('leaves a title out when the row has none, and never fills it from the text', () => {
    const bare = BARE_ROWS.map(toNeed)
    for (const n of bare.filter(n => ['question', 'raised', 'blocked', 'level-wait'].includes(n.kind))) expect(n).not.toHaveProperty('title')
    const blocked = bare.find(n => n.kind === 'blocked')!
    expect(blocked).toMatchObject({ blocker: { kind: 'other' }, text: 'Blocked (other)' })
    expect(blocked.blocker).not.toHaveProperty('reason')
    expect(bare.find(n => n.kind === 'raised')).not.toHaveProperty('expiresAt')
    expect(bare.find(n => n.kind === 'brief')).toMatchObject({ acceptable: true })
    // A session pull request with no request key is keyed by its branch, as before.
    expect(bare.find(n => n.kind === 'session-pr')).toMatchObject({ key: 'session/no-key', title: 'Rename the env file' })
  })

  it('reads a run pull request\'s conflict and expiry, and a failed run\'s branch and no-change', () => {
    const pr = toNeed(RUN_PR_CONFLICT as NeedsYouRow)
    expect(pr).toMatchObject({ kind: 'run-pr', id: RUN_PR_CONFLICT.id, runId: RUN_PR_CONFLICT.runId, conflict: true, expiresAt: RUN_PR_CONFLICT.expiresAt,
      prUrl: RUN_PR_CONFLICT.prUrl, tier: 'full-review', title: 'Map the API layer', text: 'Review pull request #42: Map the API layer', cmd: `gh pr view ${RUN_PR_CONFLICT.prUrl}` })
    expect(toNeed({ ...RUN_PR_CONFLICT, needs: undefined } as NeedsYouRow)).not.toHaveProperty('conflict')
    const failed = toNeed(FAILED_RUN_NO_CHANGE as NeedsYouRow)
    expect(failed).toMatchObject({ branchUrl: FAILED_RUN_NO_CHANGE.branchUrl, noChange: { reason: 'The fix was already on main.', next: 'close' }, reason: 'no-change' })
    expect(failed).not.toHaveProperty('prUrl')
  })

  it('marks a failed run whose pull request merged only when the factory sends prMerged: true', () => {
    expect(toNeed(FAILED_RUN_PR_MERGED as NeedsYouRow)).toMatchObject({ kind: 'failed-run', prMerged: true, prUrl: FAILED_RUN_PR_MERGED.prUrl })
    // Absent (an older factory, or not looked up yet), false, or not a boolean: nothing changes.
    for (const prMerged of [undefined, false, 'true', 1]) {
      expect(toNeed({ ...FAILED_RUN_PR_MERGED, prMerged } as unknown as NeedsYouRow)).not.toHaveProperty('prMerged')
    }
    // Only a failed run carries it.
    expect(toNeed({ ...RUN_PR_CONFLICT, prMerged: true } as NeedsYouRow)).not.toHaveProperty('prMerged')
  })

  it('keeps a link only when it is an https://github.com/ URL, and builds the kill command only from a request key', () => {
    for (const bad of ['javascript:alert(1)', 'http://github.com/example/shop/pull/42', 'https://github.com.evil.test/x', 'not a url']) {
      expect(toNeed({ ...RUN_PR_CONFLICT, prUrl: bad } as NeedsYouRow)).not.toHaveProperty('prUrl')
      expect(toNeed({ ...FAILED_RUN_NO_CHANGE, branchUrl: bad } as NeedsYouRow)).not.toHaveProperty('branchUrl')
    }
    expect(toNeed({ ...BLOCKED, key: 'SHOP-40; rm -rf ~' } as NeedsYouRow).cmd).toBe('factory status')
    expect(toNeed({ ...BLOCKED, key: '--all' } as NeedsYouRow).cmd).toBe('factory status')
  })

  it('keys a session branch with no request by its branch, with its id and link', () => {
    expect(toNeed(SESSION_BRANCH)).toEqual({
      kind: 'session-branch', key: 'session/try-it', app: 'shop', sev: 'warn', id: SESSION_BRANCH.id, branchUrl: SESSION_BRANCH.branchUrl,
      facts: ['shop'], text: 'Session branch session/try-it has no pull request', cmd: 'git log --oneline origin/session/try-it',
    })
  })

  it('drops a typed field the factory sent malformed, and fills none for an unknown kind', () => {
    const of = (row: object) => toNeed(row as NeedsYouRow)
    expect(of({ ...BLOCKED, blocker: { kind: 'stuck', reason: 'x' } })).not.toHaveProperty('blocker')
    expect(of({ ...BLOCKED, blocker: { kind: 'stuck' } }).text).toBe('Blocked')
    expect(of({ ...LEVEL_WAIT, levelNeeded: 'admin' })).toMatchObject({ text: 'Waiting for a level' })
    expect(of({ ...LEVEL_WAIT, levelNeeded: 'admin' })).not.toHaveProperty('levelNeeded')
    expect(of({ ...BRIEF, acceptable: 'no', expiresAt: 'soon' })).not.toHaveProperty('acceptable')
    expect(of({ ...BRIEF, expiresAt: 'soon' })).not.toHaveProperty('expiresAt')
    expect(of({ ...FAILED_RUN_NO_CHANGE, noChange: { reason: 3, next: 'close' } })).not.toHaveProperty('noChange')
    expect(of({ ...QUESTION, title: '  ' })).not.toHaveProperty('title')
    expect(of({ kind: 'deploy-key', id: 'd', key: 'SHOP-1', title: 'New', expiresAt: QUESTION.expiresAt })).toEqual({
      kind: 'deploy-key', key: 'SHOP-1', sev: 'warn', app: null, text: 'deploy-key', cmd: 'factory status',
      facts: ['id d', `title New`, `expiresAt ${QUESTION.expiresAt}`],
    })
  })

  it('shows route, agent, steps, runs, agents, events, config text and modules as unavailable, never sample data', () => {
    const d = live()
    expect(d).toMatchObject({ runs: null, agents: null, events: null, files: null, modules: null })
    expect(d.items.every(i => i.route === null && i.agent === null && i.steps === null)).toBe(true)

    // Without /v1/config the Agents screen says unavailable, never "no agents".
    expect(html(Agents, { d: toConsoleData({ status, needs, config: null }, NOW) })).toContain('Agents unavailable')
    expect(html(Config, { d })).toContain('Config file text unavailable')
    expect(html(Config, { d })).toContain('Modules unavailable')

    // None of the sample data leaks into a live render.
    const all = [Runs, Agents, Config, Health].map(c => html(c, { d })).join('') + home(d)
    for (const a of SAMPLE.agents ?? []) expect(all).not.toContain(a.name)
    for (const r of SAMPLE.runs ?? []) expect(all).not.toContain(r.id)
    for (const m of SAMPLE.modules ?? []) expect(all).not.toContain(m.what)
    for (const [, kind, text] of SAMPLE.events ?? []) expect(all).not.toContain(`<code>${kind}</code> ${text}`)
    expect(all).not.toContain('rmadrazo97')
  })

  it('still renders sample data when offline', () => {
    expect(html(Runs, { d: SAMPLE })).not.toContain('unavailable')
    expect(html(Agents, { d: SAMPLE })).not.toContain('unavailable')
    expect(home(SAMPLE)).toContain(SAMPLE.items[0].title)
  })

  it('formats times', () => {
    expect(ago(minAgo(0.5), NOW)).toBe('just now')
    // Days count by the local calendar: the 16th is "2 days ago" on the 18th, even under 48 h later.
    const local = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString()
    expect(ago(local(16, 14, 19), Date.parse(local(18, 0, 38)))).toBe('2 days ago')
    expect(ago(local(17, 1), Date.parse(local(18, 9)))).toBe('yesterday')
    expect(ago(local(17, 23), Date.parse(local(18, 23, 30)))).toBe('yesterday')
    expect(ago(local(17, 9), Date.parse(local(18, 8)))).toBe('23 h ago')
    expect(ago(minAgo(60 * 24 * 3), NOW)).toBe('3 days ago')
    expect(ago('nonsense', NOW)).toBe('—')
    expect(duration(minAgo(90), minAgo(0), NOW)).toBe('1.5 h')
    expect(duration(null, null, NOW)).toBe('')
  })

  it('tolerates missing fields', () => {
    const d = toConsoleData({
      status: {} as unknown as StatusResponse, needs: {} as unknown as NeedsYouResponse,
      config: {} as unknown as ConfigResponse,
    }, NOW)
    expect(d).toMatchObject({
      owner: '—', app: '—', pack: '—', harness: '—', dailyRuns: '—', applied: '—',
      items: [], needs: [], health: [], runs: null, agents: null, events: null, files: null, modules: null,
    })
  })
})

describe('fetchLive', () => {
  it('POSTs the three read-only actions to the same-origin proxy, and never the digest', async () => {
    const calls: [string, RequestInit | undefined][] = []
    const bodies: Record<string, unknown> = { '/v1/status': status, '/v1/needs-you': needs, '/v1/config': config }
    const f = async (url: string, init?: RequestInit) => {
      calls.push([url, init])
      return new Response(JSON.stringify(bodies[url]), { status: 200 })
    }
    const d = await fetchLive(f, NOW)
    expect(calls.map(c => c[0]).sort()).toEqual(['/v1/config', '/v1/needs-you', '/v1/status'])
    expect(calls.every(c => c[1]?.method === 'POST')).toBe(true)
    expect(d.items).toHaveLength(2)
    expect(d.owner).toBe('example-owner')
    expect(REFRESH_MS).toBe(15_000)
  })

  it('rejects when the factory is unreachable or answers with an error', async () => {
    await expect(fetchLive(async () => { throw new TypeError('fetch failed') }, NOW)).rejects.toThrow()
    await expect(fetchLive(async () => new Response('{"error":"factory unreachable"}', { status: 502 }), NOW)).rejects.toThrow(/502/)
  })
})

describe('which factory', () => {
  it('names the control repo as owner/name, or a dash when missing', () => {
    expect(repoName({ owner: 'o', name: 'n' })).toBe('o/n')
    expect(repoName(null)).toBe('—')
    expect(repoName(undefined)).toBe('—')
    expect(repoName({ owner: '', name: 'n' })).toBe('—')
  })

  it('reads the API port from the proxy, or null when it is unknown', async () => {
    const seen: string[] = []
    const ok = async (url: string) => { seen.push(url); return new Response('{"apiPort":7471}', { status: 200 }) }
    expect(await fetchApiPort(ok)).toBe(7471)
    expect(seen).toEqual(['/_console.json'])
    expect(await fetchApiPort(async () => new Response('{"apiPort":"x"}', { status: 200 }))).toBeNull()
    expect(await fetchApiPort(async () => new Response('nope', { status: 404 }))).toBeNull()
    expect(await fetchApiPort(async () => { throw new TypeError('fetch failed') })).toBeNull()
  })

  it('reads the verified remote email from the proxy, or null on loopback', async () => {
    expect(await fetchConsoleInfo(async () => new Response('{"apiPort":7461,"email":"alice@example.test"}', { status: 200 })))
      .toEqual({ apiPort: 7461, email: 'alice@example.test' })
    expect(await fetchConsoleInfo(async () => new Response('{"apiPort":7461}', { status: 200 }))).toEqual({ apiPort: 7461, email: null })
    expect(await fetchConsoleInfo(async () => new Response('{"apiPort":7461,"email":5}', { status: 200 }))).toEqual({ apiPort: 7461, email: null })
    expect(await fetchConsoleInfo(async () => new Response('nope', { status: 403 }))).toEqual({ apiPort: null, email: null })
  })
})

describe('one item for the detail panel', () => {
  it('fetchItem POSTs /v1/status with the key and expects kind item', async () => {
    const calls: [string, RequestInit | undefined][] = []
    const f = async (url: string, init?: RequestInit) => {
      calls.push([url, init])
      return new Response(JSON.stringify({ kind: 'item', item: { key: 'GH-92' }, run: null }), { status: 200 })
    }
    expect(await fetchItem('GH-92', f)).toMatchObject({ kind: 'item', item: { key: 'GH-92' } })
    expect(calls).toHaveLength(1)
    expect(calls[0][0]).toBe('/v1/status')
    expect(calls[0][1]?.method).toBe('POST')
    expect(calls[0][1]?.body).toBe('{"key":"GH-92"}')
    expect(await fetchItem('GH-92', async () => new Response('{"kind":"status"}', { status: 200 }))).toBeNull()
    expect(await fetchItem('GH-92', async () => new Response('{}', { status: 502 }))).toBeNull()
    expect(await fetchItem('GH-92', async () => { throw new TypeError('fetch failed') })).toBeNull()
  })

  it('never sends a key that is not an item key', async () => {
    const calls: string[] = []
    const f = async (url: string) => { calls.push(url); return new Response('{}', { status: 200 }) }
    for (const k of ['gh-92', 'GH-92/../x', 'GH-', '../GH-1', 'GH-1 ', '']) {
      expect(await fetchItem(k, f)).toBeNull()
      expect(await fetchExplain(k, f)).toEqual({ state: 'unavailable' })
    }
    expect(calls).toEqual([])
  })

  it('fetchExplain maps 200 to the view, 404 to none and anything else to unavailable', async () => {
    const seen: [string, string | undefined][] = []
    const reply = (status: number, body = '{}') => async (url: string, init?: RequestInit) => { seen.push([url, init?.method]); return new Response(body, { status }) }
    const doc = { key: 'GH-92', doc: { version: 1, title: 'T', root: { id: 'r', label: 'R' } } }
    expect(await fetchExplain('GH-92', reply(200, JSON.stringify(doc)))).toEqual({ state: 'ok', view: doc })
    expect(await fetchExplain('GH-92', reply(404))).toEqual({ state: 'none' })
    expect(await fetchExplain('GH-92', reply(500))).toEqual({ state: 'unavailable' })
    expect(await fetchExplain('GH-92', reply(200, 'not json'))).toEqual({ state: 'unavailable' })
    expect(await fetchExplain('GH-92', async () => { throw new TypeError('fetch failed') })).toEqual({ state: 'unavailable' })
    expect(seen.every(([u, m]) => u === '/v1/items/GH-92/explain.json' && m === 'GET')).toBe(true)
  })
})

describe('the Context screen\'s reads', () => {
  const calls: { url: string; method?: string; body: unknown; headers?: HeadersInit }[] = []
  const reply = (status: number, body: unknown) => async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method, body: JSON.parse(String(init?.body)), headers: init?.headers })
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
  }
  const notFound = (message: string) => ({ error: { code: 'not-found', message } })

  it('sends {app} alone for an empty search, {app, q} otherwise, q cut to 200 code points; POST, JSON, no token', async () => {
    calls.length = 0
    expect(await readContextFiles('shop', '  ', reply(200, CONTEXT_FILES))).toEqual({ state: 'ok', data: CONTEXT_FILES })
    await readContextFiles('shop', ' tax ', reply(200, CONTEXT_FILES))
    await readContextFiles('shop', '🙂'.repeat(250), reply(200, CONTEXT_FILES))
    expect(calls.map(c => c.body)).toEqual([{ app: 'shop' }, { app: 'shop', q: 'tax' }, { app: 'shop', q: '🙂'.repeat(CONTEXT_Q_MAX) }])
    expect(calls.every(c => c.url === '/v1/context/files' && c.method === 'POST')).toBe(true)
    expect(JSON.stringify(calls.map(c => c.headers))).not.toMatch(/authorization/i)
  })

  it('a factory without the action (404 "no such action", a bare 404, or the door refusing it) is off', async () => {
    expect(await readContextFiles('shop', '', reply(404, notFound('no such action')))).toEqual({ state: 'off' })
    expect(await readContextFiles('shop', '', reply(404, 'Not found'))).toEqual({ state: 'off' })
    expect(await readContextFiles('shop', '', reply(403, { error: { code: 'forbidden', message: 'x', rule: 'door' } }))).toEqual({ state: 'off' })
  })

  it('the factory\'s own not-found is not-found, never off; other failures fail', async () => {
    expect(await readContextFiles('shop', '', reply(404, notFound('no such app')))).toEqual({ state: 'not-found' })
    expect(await readContextFile({ app: 'shop', scope: 'app', path: 'AGENTS.md' }, reply(404, notFound('no such file')))).toEqual({ state: 'not-found' })
    expect(await readContextFiles('shop', '', reply(500, { error: { code: 'internal', message: 'x' } }))).toEqual({ state: 'failed' })
    expect(await readContextFiles('shop', '', reply(502, 'bad gateway'))).toEqual({ state: 'failed' })
    expect(await readContextFiles('shop', '', async () => { throw new TypeError('fetch failed') })).toEqual({ state: 'failed' })
  })

  it('asks for one file with exactly the schema\'s fields', async () => {
    calls.length = 0
    await readContextFile({ app: 'shop', step: STEP_BUILD }, reply(200, {}))
    await readContextFile({ app: 'shop', scope: 'shared', path: 'context/glossary.md' }, reply(200, {}))
    expect(calls.map(c => [c.url, c.body])).toEqual([
      ['/v1/context/file', { app: 'shop', step: STEP_BUILD }],
      ['/v1/context/file', { app: 'shop', scope: 'shared', path: 'context/glossary.md' }],
    ])
  })
})

describe('the Pipeline screen\'s read', () => {
  const calls: { url: string; method?: string; body: unknown }[] = []
  const reply = (status: number, body: unknown) => async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method, body: JSON.parse(String(init?.body)) })
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
  }
  it('POST /v1/pipeline with {app} alone; the answer is passed on as it came', async () => {
    calls.length = 0
    const data = { stages: [], start: 'triage' }
    expect(await readPipeline('shop', reply(200, data))).toEqual({ state: 'ok', data })
    expect(calls).toEqual([{ url: '/v1/pipeline', method: 'POST', body: { app: 'shop' } }])
  })
  it('off, not-found and failed, as the context reads', async () => {
    expect(await readPipeline('shop', reply(404, { error: { code: 'not-found', message: 'no such action' } }))).toEqual({ state: 'off' })
    expect(await readPipeline('shop', reply(403, { error: { code: 'forbidden', message: 'x', rule: 'door' } }))).toEqual({ state: 'off' })
    expect(await readPipeline('nope', reply(404, { error: { code: 'not-found', message: 'no such app' } }))).toEqual({ state: 'not-found' })
    expect(await readPipeline('shop', reply(503, { error: { code: 'unavailable', message: 'the blueprint could not be read' } })))
      .toEqual({ state: 'unavailable', message: 'the blueprint could not be read' })
    expect(await readPipeline('shop', reply(503, 'Service Unavailable'))).toEqual({ state: 'failed' })
    expect(await readPipeline('shop', reply(200, [1, 2]))).toEqual({ state: 'failed' })
    expect(await readPipeline('shop', reply(500, 'oops'))).toEqual({ state: 'failed' })
  })
})

describe('the Skills & tools screen\'s read', () => {
  const calls: { url: string; method?: string; body: unknown }[] = []
  const reply = (status: number, body: unknown) => async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method, body: JSON.parse(String(init?.body)) })
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
  }
  it('POST /v1/skills with {app} alone; the answer is passed on as it came', async () => {
    calls.length = 0
    const data = { skills: [], tools: [], mode: 'ofs' }
    expect(await readSkills('shop', reply(200, data))).toEqual({ state: 'ok', data })
    expect(calls).toEqual([{ url: '/v1/skills', method: 'POST', body: { app: 'shop' } }])
  })
  it('off, not-found, unavailable and failed, as the pipeline read', async () => {
    expect(await readSkills('shop', reply(404, { error: { code: 'not-found', message: 'no such action' } }))).toEqual({ state: 'off' })
    expect(await readSkills('shop', reply(403, { error: { code: 'forbidden', message: 'x', rule: 'door' } }))).toEqual({ state: 'off' })
    expect(await readSkills('nope', reply(404, { error: { code: 'not-found', message: 'no such app' } }))).toEqual({ state: 'not-found' })
    expect(await readSkills('shop', reply(503, { error: { code: 'unavailable', message: 'a pack could not be read' } })))
      .toEqual({ state: 'unavailable', message: 'a pack could not be read' })
    expect(await readSkills('shop', reply(200, [1, 2]))).toEqual({ state: 'failed' })
    expect(await readSkills('shop', async () => { throw new Error('down') })).toEqual({ state: 'failed' })
  })
})

describe('readOptional: a screen action the factory may not serve', () => {
  const answer = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status })
  it('posts {} and passes an object answer on', async () => {
    const seen: [string, RequestInit | undefined][] = []
    const r = await readOptional('machines', async (url, init) => { seen.push([String(url), init]); return new Response('{"machines":[]}', { status: 200 }) })
    expect(r).toEqual({ state: 'ok', data: { machines: [] } })
    expect(seen[0][0]).toBe('/v1/machines')
    expect(seen[0][1]?.method).toBe('POST')
    expect(seen[0][1]?.body).toBe('{}')
  })
  it('gives data null for a 404 (an older factory, or one slot) and the door refusing it', async () => {
    expect(await readOptional('machines', answer(404, { error: { code: 'not-found', message: 'no such action' } }))).toEqual({ state: 'ok', data: null })
    expect(await readOptional('slots', answer(404, { error: 'not-found' }))).toEqual({ state: 'ok', data: null })
    expect(await readOptional('machines', answer(403, { error: { code: 'forbidden', rule: 'door' } }))).toEqual({ state: 'ok', data: null })
  })
  it('fails on any other error, a non-object answer or a thrown fetch', async () => {
    expect(await readOptional('machines', answer(500, { error: 'boom' }))).toEqual({ state: 'failed' })
    expect(await readOptional('machines', answer(403, { error: { code: 'forbidden', rule: 'level' } }))).toEqual({ state: 'failed' })
    expect(await readOptional('machines', answer(200, [1]))).toEqual({ state: 'failed' })
    expect(await readOptional('machines', async () => { throw new TypeError('fetch failed') })).toEqual({ state: 'failed' })
  })
})

describe('the Agents screen\'s read', () => {
  const calls: { url: string; method?: string; body: unknown }[] = []
  const reply = (status: number, body: unknown) => async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method, body: JSON.parse(String(init?.body)) })
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
  }
  it('POST /v1/agents with {app} alone; the answer is passed on as it came', async () => {
    calls.length = 0
    const data = { mode: 'legacy', agents: [] }
    expect(await readAgents('shop', reply(200, data))).toEqual({ state: 'ok', data })
    expect(calls).toEqual([{ url: '/v1/agents', method: 'POST', body: { app: 'shop' } }])
  })
  it('off, not-found, unavailable and failed, as the pipeline read', async () => {
    expect(await readAgents('shop', reply(404, { error: { code: 'not-found', message: 'no such action' } }))).toEqual({ state: 'off' })
    expect(await readAgents('shop', reply(403, { error: { code: 'forbidden', message: 'x', rule: 'door' } }))).toEqual({ state: 'off' })
    expect(await readAgents('nope', reply(404, { error: { code: 'not-found', message: 'no such app' } }))).toEqual({ state: 'not-found' })
    expect(await readAgents('shop', reply(503, { error: { code: 'unavailable', message: 'the packs could not be read' } })))
      .toEqual({ state: 'unavailable', message: 'the packs could not be read' })
    expect(await readAgents('shop', reply(503, 'Service Unavailable'))).toEqual({ state: 'failed' })
    expect(await readAgents('shop', reply(200, [1, 2]))).toEqual({ state: 'failed' })
    expect(await readAgents('shop', async () => { throw new Error('down') })).toEqual({ state: 'failed' })
  })
})
