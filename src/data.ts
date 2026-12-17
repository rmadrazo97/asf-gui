// Sample data, shaped like the factory's /v1 API (status, needs-you, digest, config).
// The console shows it whenever it can't read the live service; every screen then says "Sample data".
import type { AgentCard, RunView } from './runs.ts';

import { versionItems, type VersionItem } from './versions.ts';

import type { BlockedRow, ConfigResponse, HandOver, Level, LiveStep, NoChange, Plain, Progress } from './api.ts';

export type ItemState = 'created' | 'triaged' | 'queued' | 'running' | 'in_review' | 'merged' | 'failed' | 'cancelled';
export type RunState = 'queued' | 'running' | 'waiting' | 'done' | 'failed' | 'cancelled';
export type WaitKind = 'ci' | 'review' | 'answer' | 'accept' | 'level';
export type Route = 'direct' | 'brief' | 'spec' | 'program';
export type Tier = 'approve-merge' | 'full-review';
export type StepMark = 'ok' | 'run' | 'bad' | 'todo';

export interface Step { name: string; mark: StepMark; took: string; note: string }
/** In Live mode the API gives no route, agent or steps: those are null and shown as unavailable. */
export interface Item {
  key: string; title: string; state: ItemState | (string & {}); run: RunState | (string & {}) | null; route: Route | null; agent: string | null;
  pr: number | null; prUrl?: string | null; tier: Tier | (string & {}) | null; tierReason?: string; wait: WaitKind | (string & {}) | null; reason?: string;
  updated: string; steps: Step[] | null;
  /** App the item belongs to, and when it last changed (ISO); null when unknown. */
  app: string | null; updatedAt: string | null;
  /** Extra label/value pairs from the live item (origin, isolation, egress, spend, …). */
  facts?: [string, string][];
  /** The factory's sentence and percentage, shown as they are; absent when it sends none. */
  plain?: Plain; progress?: Progress;
  /** The key of the request that took this merged one back; absent when it is live. */
  takenBackBy?: string;
}
/** One needs-you row: what it asks, the exact command for it, and its app and review tier when the factory sends them. */
export interface Need { kind: string; key: string; text: string; cmd: string; sev: 'warn' | 'accent' | 'bad'; facts?: string[]; /** How many assumptions a brief row counts; absent when none. */ assumptionCount?: number; app?: string | null; tier?: string | null;
  /** The request's title and the factory's hand-over (ready, or why a person must decide), when it sends them. */
  title?: string | null; handOver?: HandOver;
  /** Why a failed run failed (failed-run rows), as the factory says it. */
  reason?: string | null;
  /*
   * The row's own fields, typed, each present only when the factory sends it on this kind (docs/api/v1-schemas.json).
   * `title` above is absent when the row has none (question, raised, blocked and level-wait may leave it out); never
   * filled from `text`.
   */
  /** The row's id, unique in one needs-you answer. */
  id?: string;
  /** When the wait ends by itself (brief, question, raised, blocked, level-wait; run-pr when it has one). */
  expiresAt?: string;
  /** The run the row is about (run-pr, failed-run, question, blocked, level-wait). */
  runId?: string;
  /** A brief: false while the factory cannot accept this plan yet. */
  acceptable?: boolean;
  /** A blocked run: what blocked it, and the masked reason when the step gave one. */
  blocker?: BlockedRow['blocker'];
  /** A level-wait row: the level its person no longer holds. */
  levelNeeded?: Level;
  /** The pull request (run-pr, failed-run, session-pr, session-review) or branch (failed-run, session-branch), when there is one. */
  prUrl?: string; branchUrl?: string;
  /** A run pull request that conflicts with its base (`needs: "conflict"`). */
  conflict?: boolean;
  /** Why a run pull request got its review tier (run-pr `tierReasons`), as sent. */
  tierReasons?: string[];
  /** A failed run that made no change: why, and the way on. */
  noChange?: NoChange }
export interface RunRow { id: string; key: string; agent: string; step: string; state: RunState; took: string; cost: string; isolation: string; egress: string }
export interface Agent { name: string; does: string; state: 'idle' | 'running' | 'waiting' | 'scheduled'; note: string }
export interface Heart { label: string; value: string; note: string; trend: number[] | null }
export type Tone = 'ok' | 'warn' | 'bad' | 'acc' | 'mute';
export interface HealthLine { name: string; tone: Tone; value: string; detail: string }
export interface Module { id: string; what: string; on: boolean; switch: string }

/** One Metrics tile; `value` is "unavailable" when its source is missing, and the note names the source. */
export interface Tile {
  label: string; value: string; note: string;
  /** Small "state n" lines (open items by state). */
  lines?: [string, number][];
  /** Fill ratio 0..1 and its tone (runs today vs cap). */
  bar?: { ratio: number; tone: Tone };
}
/** One recent run on the Observability card: only whitelisted, sanitised fields. */
export interface TraceRun { key: string; title: string; state: string; traceUrl: string | null; traceId: string | null }
export interface Observability {
  /** status.health.export: on/off (null when not reported), queued backlog and the oldest queued age in seconds. */
  on: boolean | null; backlog: number | null; oldestAgeSeconds: number | null;
  /** OTLP host as a URL origin only, or null when not reported. */
  host: string | null;
  runs: TraceRun[];
}
/** What the Metrics view needs from status and needs-you; digest tiles and charts come from the range reads. */
export interface MetricsData { tiles: Tile[]; obs: Observability }

const s = (name: string, mark: StepMark, took = '', note = ''): Step => ({ name, mark, took, note });

export const APP = 'asf-gui';
export const OWNER = 'rmadrazo97';

/** Sample times are relative to when this module loads, so they stay recent. */
const LOADED = Date.now();
const minAgo = (m: number) => new Date(LOADED - m * 60_000).toISOString();
const at = (m: number) => ({ app: APP, updatedAt: minAgo(m) });
/** A sample item's sentence and percentage, in the words the factory uses (its `plain/table.ts`). */
const says = (text: string, who: Plain['who'], step: Progress['step'], percent: number) => ({ plain: { text, who }, progress: { percent, step } });
const READY = 'Ready. Waiting for the owner to approve.';

export const ITEMS: Item[] = [
  { ...at(2), ...says('Building the change', 'factory', 'build', 33), key: 'GH-14', title: 'Skeleton: overview page reads /v1/status', state: 'running', run: 'running', route: 'spec', agent: 'core:build', pr: null, tier: null, wait: null, updated: '2 min ago',
    steps: [s('triage', 'ok', '38 s', 'route spec · 3 criteria'), s('spec', 'ok', '4 min', 'specs/GH-14/SPEC.md committed'), s('accept', 'ok', '', 'accepted by you in the terminal'), s('build', 'run', '11 min so far', 'core:build on tier/coding-mid'), s('verify', 'todo'), s('review brief', 'todo')] },
  { ...at(18), ...says(READY, 'owner', 'ready', 66), key: 'GH-13', title: 'Add noindex header and a visible "not launched" banner', state: 'in_review', run: 'waiting', route: 'direct', agent: 'core:verify', pr: 31, tier: 'approve-merge', wait: 'review', updated: '18 min ago',
    steps: [s('triage', 'ok', '21 s', 'route direct'), s('build', 'ok', '6 min', '2 files, +41 −3'), s('verify', 'ok', '2 min', 'factory/verify green'), s('review brief', 'ok', '', 'tier approve-merge: one click')] },
  { ...at(41), ...says('Waiting for the owner to accept the plan', 'owner', 'plan', 16), key: 'GH-12', title: 'Work board groups items by state', state: 'triaged', run: null, route: 'brief', agent: 'core:triage', pr: null, tier: null, wait: null, updated: '41 min ago',
    steps: [s('triage', 'ok', '44 s', 'route brief · brief drafted'), s('accept', 'run', '', 'waiting for you'), s('build', 'todo')] },
  { ...at(60), ...says('Testing the change', 'factory', 'check', 50), key: 'GH-11', title: 'Health page renders factory status lines', state: 'in_review', run: 'waiting', route: 'brief', agent: 'core:verify', pr: 30, tier: 'full-review', tierReason: 'too-many-lines', wait: 'ci', updated: '1 h ago',
    steps: [s('triage', 'ok', '29 s', 'route brief'), s('build', 'ok', '14 min', '9 files, +412 −20'), s('verify', 'run', '', 'waiting for CI')] },
  { ...at(120), ...says('Waiting for the person who asked to answer its questions', 'requester', 'plan', 16), key: 'GH-10', title: 'Spec: read-only API client with fixed fields', state: 'running', run: 'waiting', route: 'spec', agent: 'core:spec', pr: null, tier: null, wait: 'answer', updated: '2 h ago',
    steps: [s('triage', 'ok', '33 s', 'route spec'), s('spec', 'run', '', '2 questions parked: factory answer GH-10')] },
  { ...at(125), ...says('Waiting for a free machine', 'factory', 'build', 33), key: 'GH-9', title: 'Pin Playwright for the one end-to-end test', state: 'queued', run: 'queued', route: 'direct', agent: 'core:build', pr: null, tier: null, wait: null, updated: '2 h ago',
    steps: [s('triage', 'ok', '19 s', 'route direct'), s('build', 'todo', '', 'queued behind GH-14 (one live step)')] },
  { ...at(300), key: 'GH-8', title: 'CI fix: lint fails on generated types', state: 'failed', run: 'failed', reason: 'checks', route: 'direct', agent: 'core:build', pr: 29, tier: null, wait: null, updated: '5 h ago',
    steps: [s('triage', 'ok', '22 s', 'route direct'), s('build', 'ok', '7 min'), s('verify', 'bad', '3 min', 'reason checks: lint still red after 2 fix rounds')] },
  { ...at(1560), ...says('Merged', 'nobody', 'live', 100), key: 'GH-7', title: 'Onboard asf-gui (level 2)', state: 'merged', run: 'done', route: 'program', agent: 'core:onboard', pr: 27, tier: 'full-review', wait: null, updated: 'yesterday',
    steps: [s('onboard', 'ok', '22 min', 'two pull requests'), s('merge', 'ok', '', 'merged by you')] },
  { ...at(12960), ...says('Merged', 'nobody', 'live', 100), key: 'GH-6', title: 'AGENTS.md: install, build and test commands', state: 'merged', run: 'done', route: 'direct', agent: 'core:build', pr: 26, tier: 'approve-merge', wait: null, updated: '9 days ago',
    steps: [s('build', 'ok', '4 min'), s('merge', 'ok', '', 'merged after your approval')] },
];

export const NEEDS: Need[] = [
  { kind: 'brief', key: 'GH-12', app: APP, text: 'Accept the brief for "Work board groups items by state"', cmd: 'factory accept GH-12', sev: 'warn', facts: ['asf-gui', 'route brief', '1 question'] },
  { kind: 'question', key: 'GH-10', app: APP, text: '2 questions parked on the spec for the API client', cmd: 'factory answer GH-10', sev: 'warn', facts: ['asf-gui'] },
  { kind: 'run-pr', key: 'GH-13', app: APP, tier: 'approve-merge', text: 'Review pull request #31: Add noindex header and a visible "not launched" banner', cmd: 'gh pr view 31', sev: 'accent', facts: ['asf-gui', 'tier approve-merge'], handOver: { state: 'ready', reason: READY } },
  { kind: 'failed-run', key: 'GH-8', app: APP, text: 'Run failed: checks · CI fix: lint fails on generated types', cmd: 'factory status GH-8', sev: 'bad', facts: ['asf-gui', 'step verify'],
    title: 'CI fix: lint fails on generated types', handOver: { state: 'decision', reason: "Needs the owner's decision: the tests still fail after the last fix. Approving its change on GitHub does nothing." } },
  { kind: 'session-pr', key: 'session/strip-port', app: APP, text: 'Session pull request #33: Show the API port in the strip', cmd: 'gh pr view 33', sev: 'warn', facts: ['asf-gui', 'PR #33', 'in_review'] },
  { kind: 'raised', key: 'GH-15', app: APP, text: 'Agent-raised by security:scanner · evidence checked', cmd: 'factory accept GH-15', sev: 'bad', facts: ['asf-gui', 'raised by security:scanner', 'evidence checked'] },
  { kind: 'budget', key: '—', text: 'Daily runs 4/10 used', cmd: 'factory status', sev: 'warn' },
];

export const RUNS: RunRow[] = [
  { id: 'r-0412', key: 'GH-14', agent: 'core:build', step: 'build', state: 'running', took: '11 min', cost: '—', isolation: 'poc-vm', egress: 'open' },
  { id: 'r-0411', key: 'GH-13', agent: 'core:verify', step: 'verify', state: 'done', took: '2 min', cost: '$0.41', isolation: 'poc-vm', egress: 'open' },
  { id: 'r-0410', key: 'GH-11', agent: 'core:build', step: 'build', state: 'done', took: '14 min', cost: '$1.92', isolation: 'poc-vm', egress: 'open' },
  { id: 'r-0409', key: 'GH-10', agent: 'core:spec', step: 'spec', state: 'waiting', took: '6 min', cost: '$0.77', isolation: 'poc-vm', egress: 'open' },
  { id: 'r-0408', key: '—', agent: 'core:context-review', step: 'schedule', state: 'done', took: '40 s', cost: '$0.00', isolation: 'poc-vm', egress: 'open' },
  { id: 'r-0407', key: 'GH-8', agent: 'core:build', step: 'fix', state: 'failed', took: '3 min', cost: '$0.58', isolation: 'poc-vm', egress: 'open' },
];

export const AGENTS: Agent[] = [
  { name: 'core:triage', does: 'Sizes each request and picks the route', state: 'idle', note: '9 runs this week' },
  { name: 'core:spec', does: 'Writes SPEC.md, parks up to five questions', state: 'waiting', note: '3 runs' },
  { name: 'core:build', does: 'Builds on factory/** branches', state: 'running', note: '12 runs' },
  { name: 'core:verify', does: 'Runs checks and writes the review brief', state: 'idle', note: '8 runs' },
  { name: 'core:onboard', does: 'Onboards a repo, drafts AGENTS.md', state: 'idle', note: '1 run' },
  { name: 'core:context-review', does: 'Curator: proposes removals of stale context', state: 'scheduled', note: 'nightly 03:17 UTC' },
];

export const EVENTS: [string, string, string][] = [
  ['14:02', 'run.started', 'GH-14 build on core:build'],
  ['13:51', 'brief.accepted', 'GH-14 accepted in your terminal'],
  ['13:44', 'review.brief', 'GH-13 → tier approve-merge'],
  ['13:40', 'ci.green', 'factory/verify on PR #31'],
  ['13:12', 'item.raised', 'GH-15 by security:scanner (private)'],
  ['12:37', 'question.parked', 'GH-10 asks 2 questions'],
  ['11:58', 'run.failed', 'GH-8 reason checks'],
  ['03:17', 'schedule.fired', 'lane context → core:context-review'],
];

export const HEART: Heart[] = [
  { label: 'changes released', value: '6', note: 'merged, not released', trend: [1, 0, 2, 1, 0, 1, 1] },
  { label: 'lead time, median', value: '3.4 h', note: '9 events', trend: [6, 5.2, 4.8, 4.1, 3.9, 3.6, 3.4] },
  { label: 'change fail rate', value: '0%', note: 'reverts only', trend: [0, 0, 0, 0, 0, 0, 0] },
  { label: 'merge rate', value: '75%', note: '8 events', trend: [50, 60, 60, 66, 70, 75, 75] },
  { label: 'model cost / accepted change', value: '$1.38', note: 'harness-reported, at list price, not a bill', trend: [2.1, 1.9, 1.7, 1.6, 1.5, 1.4, 1.38] },
  { label: 'health-gate trips', value: '—', note: 'not measured', trend: null },
];

export const HEALTH: HealthLine[] = [
  { name: 'mode', tone: 'warn', value: 'LOCAL MODE', detail: 'seat route; owner’s own repos only; off: no microVM (poc-vm), open egress, claude login in the same VM' },
  { name: 'postgres', tone: 'ok', value: 'ok', detail: 'unix socket, no TCP listener' },
  { name: 'vm', tone: 'ok', value: 'ok', detail: 'Lima VM asf running' },
  { name: 'harness pin', tone: 'ok', value: 'ok', detail: 'pinned 2.1.336, found 2.1.336' },
  { name: 'config', tone: 'ok', value: 'ok', detail: 'applied 4c1e9a07b2d3' },
  { name: 'ci check', tone: 'ok', value: 'ok', detail: 'asf-gui' },
  { name: 'extra usage', tone: 'ok', value: 'off', detail: 'confirmed 2026-12-04' },
  { name: 'export', tone: 'mute', value: 'off', detail: 'Langfuse not configured' },
  { name: 'factory', tone: 'ok', value: 'running', detail: '' },
  { name: 'daily runs', tone: 'acc', value: '4/10', detail: '' },
  { name: 'live step', tone: 'acc', value: 'GH-14 build', detail: 'one live step at a time' },
];

export const FILES: Record<string, string> = {
  '.factory/factory.yaml': `# the control repo's whole configuration; applied only from main after you merge
spec:
  apps:
    asf-gui: { repo: ., triggers: [request] }
  lanes:
    attended: { maxOpenPRs: 2 }
    context:  { triggers: [schedule], agent: core:context-review, maxOpenPRs: 1 }
  packs:
    core: { git: https://github.com/rmadrazo97/asf-pack-core, ref: v0.8.0 }`,
  '.factory/policies/local.yaml': `spec:
  packs: { allow: ["https://github.com/rmadrazo97/asf-pack-core"] }
  apps:
    asf-gui: { triggers: [request, schedule] }
  ceilings:
    tools: []          # add raise to let a scan open a private request`,
  '.factory/models.yaml': `plan: seat            # your Claude subscription seat; no API key
tiers:
  tier/coding-mid: claude-opus-5-5   # write-once`,
  '.factory/factory.lock': `core  https://github.com/rmadrazo97/asf-pack-core  v0.8.0
      sha256:9f2c…e41a  # never move a locked tag`,
  '~/.config/asf/service.yaml · deploy': `# on your machine, 0600; names files, never a secret value
deploy:
  mode: local
  clientWork: false
  tracker:
    adapter: github-issues
    repo: { owner: rmadrazo97, name: factory-tracker }
    label: factory
    keyPrefix: GH`,
};

export const MODULES: Module[] = [
  { id: 'ACC', what: 'Accept screen', on: false, switch: 'deploy.accept' },
  { id: 'ASK', what: 'Ask your context', on: false, switch: 'deploy.ask' },
  { id: 'TRG', what: 'Schedules', on: true, switch: 'deploy.schedules' },
  { id: 'CUR', what: 'Curator', on: true, switch: 'lane context' },
  { id: 'NPR', what: 'New-product pack', on: false, switch: 'packs.new-product' },
  { id: 'SEC', what: 'Scheduled scan', on: false, switch: 'packs.security' },
  { id: 'MAP', what: 'Multi-app', on: false, switch: 'apps.<n>.path' },
  { id: 'CHT', what: 'Team chat', on: false, switch: 'deploy.chat' },
  { id: 'SHD', what: 'Shadowing', on: false, switch: 'on your machine' },
  { id: 'PRS', what: 'Presidio', on: false, switch: 'deploy.redactor' },
];

/**
 * Everything the five views show; filled from sample data or, when connected, from the live /v1 API.
 * A null list means the live API does not provide it: the view says "unavailable", never sample data.
 */
export interface ConsoleData {
  owner: string; app: string; pack: string; harness: string; dailyRuns: string; applied: string;
  /** The factory is paused (status.paused), and why when it says (status.pauseReason). */
  paused: boolean; pauseReason?: string;
  /** Control repo "owner/name" from /v1/config, or "—". */
  controlRepo: string;
  items: Item[]; needs: Need[];
  /** The last merged requests, newest first; null when the factory does not list them. */
  merged: Item[] | null;
  /** The factory says some needs-you rows are missing. */
  needsPartial?: boolean;
  runs: RunRow[] | null; agents: Agent[] | null; events: [string, string, string][] | null;
  heart: Heart[]; health: HealthLine[]; files: Record<string, string> | null; modules: Module[] | null;
  /** Totals from /v1/needs-you (briefs, raised, open session PRs), when live. */
  needsNote?: string;
  /** Live actions whose panels have no data: still loading, or the last read failed. */
  unavailable?: Unavailable;
  /** Tiles and Observability card of the Metrics view. */
  metrics?: MetricsData;
  /** Rail footer version block (core pack, harness, factory); missing values have no item. */
  versions?: VersionItem[];
  /** Rows of the Runs screen (live, then waiting, then finished); null: unavailable. */
  runList?: RunView[] | null;
  /** Cards of the Agents screen, one per lane agent; null: unavailable. */
  agentCards?: AgentCard[] | null;
  /**
   * The live status.health block and /v1/config answer, for the Machines and Context screens, and status.liveStep
   * for the All apps screen, and status.dailyRuns for the Dashboard. Absent with sample data: those screens then show
   * every field as not reported.
   */
  raw?: { health: unknown; config: ConfigResponse | null; liveStep?: LiveStep | null; dailyRuns?: unknown };
}

export type Unavailable = Partial<Record<'needs-you' | 'digest' | 'config', 'loading' | 'failed'>>;

const SAMPLE_RUN: Record<string, Pick<RunView, 'app' | 'step' | 'elapsed' | 'cost'>> = {
  'GH-14': { app: APP, step: 'build', elapsed: '11 min', cost: null },
  'GH-13': { app: APP, step: null, elapsed: null, cost: '$0.41' },
  'GH-12': { app: APP, step: null, elapsed: null, cost: '$0.06' },
  'GH-11': { app: APP, step: null, elapsed: null, cost: '$1.92' },
  'GH-10': { app: 'getrusty', step: null, elapsed: null, cost: '$0.77' },
  'GH-9': { app: 'getrusty', step: null, elapsed: null, cost: null },
  'GH-8': { app: APP, step: null, elapsed: null, cost: '$0.58' },
  'GH-7': { app: APP, step: null, elapsed: null, cost: '$2.10' },
  'GH-6': { app: APP, step: null, elapsed: null, cost: '$0.33' },
};
const sampleGroup = (i: Item): RunView['group'] => i.run === 'running' ? 'live' : i.run === 'waiting' || i.run === 'queued' ? 'waiting' : 'finished';
/** Sample runs: only items with a run, as on the live Runs screen. */
export const SAMPLE_RUNS: RunView[] = (['live', 'waiting', 'finished'] as const).flatMap(g => ITEMS.filter(i => i.run !== null && sampleGroup(i) === g)).map(i => ({
  key: i.key, state: i.run ?? '', group: sampleGroup(i), wait: i.wait, pr: i.pr, prUrl: i.prUrl ?? null, fixSteps: null,
  updatedMs: null, origin: 'person', item: i, ...SAMPLE_RUN[i.key] ?? { app: APP, step: null, elapsed: null, cost: null },
}));
export const SAMPLE_AGENTS: AgentCard[] = [
  {
    id: 'development', agent: 'implementer', lane: 'development', source: 'core pack', intake: 'triage', state: 'running', maxOpenPRs: 10,
    runner: { harnessType: 'claude-code', harnessVersion: '2.1.336', modelTier: 'tier/coding-mid', modelId: 'claude-opus-5-5', maxTurns: 200, timeoutMinutes: 180 },
    now: { key: 'GH-14', kind: 'build', elapsed: '11 min' },
    outcomes: SAMPLE_RUNS.filter(r => r.group === 'finished'),
    note: 'Builds each factory run on a factory/ branch; triage sizes the request first.',
  },
  { id: 'attended', agent: 'your session', lane: 'attended', source: 'your own Claude Code session', intake: null, state: 'on', maxOpenPRs: 2,
    note: 'Session lane: you drive one item in your own session, on a session/ branch.' },
  { id: 'review', agent: 'review agent', lane: null, source: 'core pack', intake: null, state: 'on', maxOpenPRs: null, note: 'Reviews run pull requests.' },
];

export const SAMPLE: ConsoleData = {
  owner: OWNER, app: APP, paused: false, pack: 'v0.8.0', harness: 'claude 2.1.336', dailyRuns: '4/10', applied: '4c1e9a07b2d3',
  controlRepo: `${OWNER}/${APP}`,
  // As /v1/status lists them: the open ones, and the merged ones on their own. A failed one is only a needs-you row.
  items: ITEMS.filter(i => i.state !== 'merged' && i.state !== 'failed'), merged: ITEMS.filter(i => i.state === 'merged'), needs: NEEDS, runs: RUNS, agents: AGENTS, events: EVENTS,
  heart: HEART, health: HEALTH, files: FILES, modules: MODULES,
  versions: versionItems({ packRef: 'v0.8.0', packGit: 'https://github.com/rmadrazo97/asf-pack-core', harnessVersion: '2.1.336', harnessType: 'claude-code' }),
  runList: SAMPLE_RUNS, agentCards: SAMPLE_AGENTS,
  metrics: {
    tiles: [
      { label: 'Active agents', value: 'unavailable', note: 'the factory API does not provide it' },
      { label: 'Live steps · slot use', value: '1/1', note: 'one live step at a time (local mode)' },
      { label: 'Sessions', value: '1', note: 'open session PRs' },
      { label: 'Open items by state', value: '7', note: 'not merged or cancelled', lines: [['triaged', 1], ['queued', 1], ['running', 2], ['in_review', 2], ['failed', 1]] },
      { label: 'Runs today vs cap', value: '4/10', note: 'daily run cap', bar: { ratio: 0.4, tone: 'ok' } },
    ],
    obs: { on: false, backlog: 0, oldestAgeSeconds: null, host: null, runs: [] },
  },
};
