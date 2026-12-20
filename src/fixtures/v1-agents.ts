// The factory's `agents` answer for the Agents screen's tests and the Playwright stub factory. Invented example
// agents in the answer's shape: the charters, descriptions, reasons, pins, versions and model names are made up for
// these tests and copy no pack's text. Repos are `example/...`, apps `shop` and `docs` only. The shape is the factory's
// contract (A1): src/api.test.ts checks this answer against `/v1/agents` in docs/api/v1-schemas.json.
import type { AgentLayer, AgentRow, AgentsResponse, AgentStage } from '../agentsApi.ts'

export const AGENTS_PIN = '0a1b2c3d4e5f60718293a4b5c6d7e8f901234567'
const PACKS = 'example/factory-packs'
const blob = (path: string) => `https://github.com/${PACKS}/blob/${AGENTS_PIN}/${path}`
const src = (path: string) => ({ repo: PACKS, ref: AGENTS_PIN, path, url: blob(path) })

const stage = (id: string, name: string, x: Partial<AgentStage> = {}): AgentStage => ({
  id, name, stepKind: null, steps30d: null, medianMs: null, countedWith: null, builtinTools: ['Read', 'Grep'], mcpTools: [], mcp: true, turns: 'runner',
  writeScope: null, ...x,
})
const layer = (kind: AgentLayer['kind'], ref: string, x: Partial<AgentLayer> = {}): AgentLayer => ({
  kind, ref, path: null, url: null, description: '', condition: null, stages: [], body: null, truncated: false, problem: null, apps: [], ...x,
})
const prompt = (name: string, body: string): AgentLayer =>
  layer('stage-prompt', `packs/core/stages/${name}.md`, { path: `packs/core/stages/${name}.md`, url: blob(`packs/core/stages/${name}.md`), stages: [name], body })

/** An invented charter, in the sections a charter has. */
export const BUILDER_CHARTER = [
  '# Builder',
  '',
  '## Who you are',
  '',
  'You are the hands of the factory: given a brief, you edit the code it is about and nothing else.',
  '',
  '## What you deliver',
  '',
  '- Edited code, and a test for each edit.',
  '- A few lines for the reviewer: the edits, and the checks you ran.',
  '',
  '## What you never do',
  '',
  '- Never edit a file the brief leaves out.',
  '- Never mark a red check as fine.',
  '- Never write to the default branch.',
  '',
  '## When to stop',
  '',
  'Stop once the brief is done and the checks are green, or when only a person can unblock you.',
].join('\n')

const MENDER_CHARTER = [
  '## Who you are',
  '',
  'Your job is upkeep: an event arrives, and you answer it with one repair.',
  '',
  '## What you never do',
  '',
  '- Never widen the repair past the event.',
  '- Never silence a check.',
  '',
  '## When to stop',
  '',
  'Stop when the repair is ready to look at.',
].join('\n')

const HELPER_CHARTER = [
  '## Who you are',
  '',
  'You look things up in the notes an app keeps, and answer with quotes.',
  '',
  '## When to stop',
  '',
  'Stop after one answer, or after saying the notes hold nothing on it.',
].join('\n')

const WATCH_CHARTER = [
  '## Who you are',
  '',
  'On a timer you read through one app and flag the single most useful issue.',
  '',
  '## What you never do',
  '',
  '- Never flag an issue a second time.',
].join('\n')

const base = (id: string, x: Partial<AgentRow>): AgentRow => ({
  id, pack: 'core', agentRef: null, workerRole: null, kind: 'composed', description: '', definedIn: src(`packs/core/workers/${id}/worker.md`),
  status: 'active', statusReason: 'Runs on the development lane', stages: [], from: [], next: [], gates: [], layers: [], charter: null,
  tools: [], autonomy: null, lanes: [], startsWith: null, live: [], ...x,
})

const DEV_LANE = { name: 'development', triggers: ['requests'], maxOpenPRs: 4 }

export const AGENTS_RESPONSE: AgentsResponse = {
  mode: 'legacy',
  packs: [{ name: 'core', pin: AGENTS_PIN }],
  unpinnedPacks: ['security'],
  runner: {
    harness: 'Example Harness', harnessVersion: '3.1.4', modelTier: 'tier/large', modelId: 'example-model-7',
    route: 'seat', plan: null, spendNote: 'seat, uncounted', maxTurns: 150, timeoutMinutes: 90, maxBudgetUsd: null, host: 'seat-box',
    sandbox: { isolation: 'vm', egress: 'package-mirrors', allowHosts: ['registry.example.org'], delivered: { isolation: 'poc-vm', egress: 'package-mirrors' } },
    next: null,
  },
  agentsTruncated: false,
  agents: [
    base('builder', {
      kind: 'charter', agentRef: 'core:builder', workerRole: 'agent',
      description: 'Takes a brief someone approved and ships it as a small, tested edit.',
      definedIn: src('packs/core/agents/builder.md'),
      stages: [
        stage('build', 'Build', { stepKind: 'build', steps30d: 12, medianMs: 840_000, builtinTools: ['Read', 'Edit', 'Bash'], mcpTools: ['get_step_input'], turns: 'runner', writeScope: 'repo' }),
        stage('fix', 'Fix', { stepKind: 'fix', steps30d: 9, medianMs: 1_260_000, builtinTools: [], mcpTools: ['box_read', 'box_edit'], turns: 'runner', writeScope: 'repo' }),
        stage('conflict-fix', 'Conflict fix', { stepKind: 'fix', countedWith: 'fix', builtinTools: ['Read', 'Edit'], writeScope: 'repo' }),
      ],
      from: ['planner', 'spec', 'checker', 'reviewer'], next: ['checker'],
      layers: [
        prompt('build', 'You get one brief. Read it, then make the change.\n\nYou have the runner\'s turns.'),
        layer('charter', 'packs/core/agents/builder.md', { path: 'packs/core/agents/builder.md', url: blob('packs/core/agents/builder.md') }),
        layer('checks-rule', 'checks-rule', { condition: 'Every build and fix step (the never-weaken-a-check rule)', stages: ['build', 'fix'] }),
        layer('raise-skill', 'raise-skill', { condition: 'When the launch carries the raise tool' }),
        layer('app-skill', 'shop:style', { description: 'House style for the shop code.', apps: ['shop'], condition: 'While shop attaches it' }),
      ],
      charter: { path: 'packs/core/agents/builder.md', sourcePath: 'packs/core/agents/builder.md', url: blob('packs/core/agents/builder.md'), body: BUILDER_CHARTER, truncated: false, problem: null },
      tools: [{ name: 'raise', allowed: false, reason: 'Not in the tool ceiling of the policy' }],
      autonomy: { fixSteps: 3, conflictSteps: 2, reviewFixOn: null, raisedPerDay: 2, openRaised: 5 },
      lanes: [{ ...DEV_LANE, role: 'agent' }],
      live: [{ key: 'SHOP-8', stage: 'fix', startedAt: '2026-12-20T11:48:00Z' }, { key: 'SHOP-11', stage: 'build', startedAt: null }],
    }),
    base('mender', {
      kind: 'charter', agentRef: 'core:mender', workerRole: 'maintenance',
      description: 'Answers an upkeep event for one app with a small, tested repair.',
      status: 'off', statusReason: 'Event triggers are off in every app',
      definedIn: src('packs/core/agents/mender.md'),
      stages: [stage('event-fix', 'Event fix', { stepKind: 'fix', steps30d: 0, writeScope: 'repo' })],
      from: ['checker'], next: ['checker'],
      layers: [
        layer('kit-text', 'packs/core/kit/fix.md', { path: 'packs/core/kit/fix.md', body: 'One event in, one fix out.' }),
        layer('charter', 'packs/core/agents/mender.md', { path: 'packs/core/agents/mender.md' }),
      ],
      charter: { path: 'packs/core/agents/mender.md', sourcePath: 'packs/core/agents/mender.md', url: blob('packs/core/agents/mender.md'), body: MENDER_CHARTER, truncated: false, problem: null },
      tools: [{ name: 'raise', allowed: true, reason: null }],
      autonomy: { fixSteps: 2, conflictSteps: null, reviewFixOn: null, raisedPerDay: 1, openRaised: 3 },
      lanes: [{ name: 'maintenance', triggers: [], role: 'maintenance', maxOpenPRs: null }],
    }),
    base('helper', {
      kind: 'charter', agentRef: 'core:helper', description: 'Looks up an answer in the notes an app keeps, and quotes where it found it.',
      status: 'active', statusReason: 'Questions are switched on',
      stages: [stage('ask', 'Ask', { stepKind: 'ask', steps30d: 3, medianMs: 40_000, builtinTools: ['Read'], turns: { fixed: 12 } })],
      layers: [layer('charter', 'packs/core/agents/helper.md', { path: 'packs/core/agents/helper.md' })],
      charter: { path: 'packs/core/agents/helper.md', sourcePath: 'packs/core/agents/helper.md', url: 'https://example.org/not-github', body: HELPER_CHARTER, truncated: false, problem: null },
      tools: [{ name: 'raise', allowed: null, reason: null }],
      startsWith: 'Starts when a person asks a question',
    }),
    base('planner', {
      description: 'Reads a new request and writes it up as a brief a person can approve.', workerRole: 'intake',
      statusReason: 'Takes in requests for the development lane',
      stages: [stage('triage', 'Triage', { stepKind: 'triage', steps30d: 20, medianMs: 55_000, builtinTools: ['Read'], mcp: false, turns: { min: 2, max: 4 } })],
      next: ['end', 'spec', 'builder'],
      gates: [{ stage: 'triage', id: 'accept', when: 'asf:no-standing-accept-rule' }],
      layers: [
        prompt('triage', '# Triage\n\nRead the request. Write a brief.'),
        layer('skill', 'kit-plan', { path: 'packs/core/skills/kit-plan/SKILL.md', url: blob('packs/core/skills/kit-plan/SKILL.md'), description: 'Turns a request into a short plan with a goal and its checks.' }),
        layer('pack-skill', 'extras:diagram', { condition: 'On triage while the extras pack is pinned' }),
        layer('app-skill', 'docs:tone', { description: '', apps: ['docs'] }),
      ],
      lanes: [{ ...DEV_LANE, role: 'intake' }],
    }),
    base('spec', {
      description: 'Breaks an approved brief into a written plan.',
      stages: [stage('spec', 'Spec', { stepKind: 'spec', steps30d: 2, medianMs: 300_000, turns: { fixed: 40 }, writeScope: ['specs/**'] })],
      from: ['planner'], next: ['checker', 'builder'],
      gates: [{ stage: 'spec', id: 'accept-spec', when: 'asf:criteria-changed' }],
      layers: [prompt('spec', 'Write the spec.'), layer('skill', 'kit-spec', { description: 'Writes a spec in small parts.' })],
    }),
    base('checker', {
      description: 'Compares a finished edit with the brief it came from, after the checks pass.',
      stages: [stage('verify', 'Verify', { stepKind: 'verify', steps30d: 11, medianMs: 80_000, turns: { min: 30, max: 60 } }), stage('review', 'Review', { stepKind: 'verify', countedWith: 'verify' })],
      from: ['spec', 'builder', 'mender'], next: ['mender', 'builder', 'end'],
      gates: [{ stage: 'verify', id: 'approve-merge', when: 'asf:merge-tier-needs-human' }, { stage: 'verify', id: 'second-look', when: null }],
      layers: [prompt('verify', 'Check the change.')],
    }),
    base('reviewer', {
      description: 'Gives an open pull request one more read while it waits for review.',
      status: 'off', statusReason: 'Review agent not set in policy',
      stages: [stage('review-agent', 'Review agent')],
      from: ['foreman'], next: ['mender', 'builder'],
      autonomy: { fixSteps: null, conflictSteps: null, reviewFixOn: ['blocking'], raisedPerDay: null, openRaised: null },
      layers: [layer('stage-prompt', 'packs/core/stages/review.md', { path: 'packs/core/stages/review.md', body: '', problem: 'unreadable' })],
      tools: [{ name: 'raise', allowed: false, reason: 'Its step kind cannot carry this tool' }],
    }),
    base('session', {
      description: 'Looks over the pull requests a person opened during a live session.',
      statusReason: 'Session reviews are switched on',
      stages: [stage('session', 'Session', { steps30d: 0 })],
      lanes: [{ name: 'session', triggers: ['pull requests'], role: 'session-review', maxOpenPRs: 2 }],
      layers: [prompt('session', 'Review the session.')],
    }),
    base('watch', {
      kind: 'charter', agentRef: 'core:watch', description: 'Looks over one app every night for a single issue someone should see.',
      status: 'unknown', statusReason: 'not reported',
      stages: [stage('scan', 'Scan', { stepKind: 'scan', steps30d: 1, medianMs: 600_000, turns: { fixed: 30 } })],
      layers: [layer('charter', 'packs/core/agents/watch.md', { path: 'packs/core/agents/watch.md' })],
      definedIn: { repo: 'example/factory-control', ref: AGENTS_PIN, path: '.factory/workers/watch/worker.md', url: `https://github.com/example/factory-control/blob/${AGENTS_PIN}/.factory/workers/watch/worker.md` },
      charter: { path: '.factory/workers/watch/worker.md', sourcePath: 'packs/core/agents/watch.md', url: blob('packs/core/agents/watch.md'), body: WATCH_CHARTER, truncated: true, problem: null },
      tools: [{ name: 'raise', allowed: true, reason: null }],
      lanes: [{ name: 'nightly', triggers: ['schedule'], role: 'scan', maxOpenPRs: null }],
    }),
    base('foreman', {
      kind: 'engine', description: 'Moves each request from step to step by fixed rules. Nothing here calls a model.',
      statusReason: 'Always on', next: ['planner'],
    }),
    base('curator', {
      kind: 'engine', agentRef: 'core:context-review', description: 'Tidies the notes of an app on a timer (a small edit each time).',
      status: 'off', statusReason: 'Curator switched off for shop',
      stages: [stage('context-review', 'Context review', { builtinTools: [], mcp: false, turns: null })],
    }),
  ],
}

/** The stub factory's answer: the example agents for `shop` and `docs`, the factory's own not-found for any other app. */
export function agentsFor(app: unknown): AgentsResponse | null {
  return app === 'shop' || app === 'docs' ? AGENTS_RESPONSE : null
}
