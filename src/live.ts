// Reads the live factory through the local proxy (/v1, same origin) and maps the three
// read-only responses every screen needs (status, needs-you, config) onto the console's view data. Pure mapping lives here so it can be tested.
import {
  HEALTH_COMPONENTS,
  type BlockedRow, type CiCheckHealth, type ConfigResponse, type ContextFileInput, type ContextFileResponse, type ContextFilesResponse, type DigestResponse, type ExplainView, type ItemStatusResponse, type FailedRunRow, type HandOver, type HealthCheck, type LocalModeHealth,
  type Level, type NeedsYouResponse, type NeedsYouRow, type NoChange, type RunPrRow, type SessionBranchRow, type StatusItem, type StatusResponse,
} from './api.ts'
import { prAddress } from './commands.ts'
import { currentWeekOf, exportSummary, toObservability, type WeekResult } from './metrics.ts'
import { ITEM_KEY as LINK_KEY } from './nav.ts'
import { factoryVersionOf, versionItems } from './versions.ts'
import { toAgentCards, toRunViews } from './runs.ts'
import { type ConsoleData, type HealthLine, type Item, type Need, type Tone, type Unavailable } from './data.ts'

/** Status, needs-you and config are read every 15 s on every screen. */
export const REFRESH_MS = 15_000
/**
 * The Dashboard reads /v1/digest, one ISO week at a time (`createDigestCache`), and re-reads the current week every 60 s.
 * No other screen shows the digest, so the live loop never reads it.
 */
export const DIGEST_REFRESH_MS = 60_000
export const ACTIONS = ['status', 'needs-you', 'config'] as const

const arr = <T>(x: T[] | null | undefined): T[] => (Array.isArray(x) ? x : [])
const str = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x : null)
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)
const usd = (x: unknown): string | null => { const n = num(x); return n === null ? null : `$${n.toFixed(2)}` }
const ms = (iso: string | null | undefined): number | null => {
  if (!iso) return null
  const t = Date.parse(iso)
  return Number.isNaN(t) ? null : t
}

/** "just now", "2 min ago", "3 h ago", "yesterday", "4 days ago". From a day on, days count by the local calendar. */
export function ago(iso: string | null | undefined, now: number): string {
  const t = ms(iso)
  if (t === null) return '—'
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  // Midnight to midnight, so a time on the 16th is "2 days ago" all through the 18th, whatever the hour.
  const day = (x: number) => { const d = new Date(x); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000 }
  const days = Math.max(1, day(now) - day(t))
  return days === 1 ? 'yesterday' : `${days} days ago`
}

/** "40 s", "11 min", "1.5 h"; an open span runs to `now`. */
export function duration(start: string | null | undefined, end: string | null | undefined, now: number): string {
  const a = ms(start)
  if (a === null) return ''
  const b = ms(end) ?? now
  const s = Math.max(0, Math.round((b - a) / 1000))
  if (s < 60) return `${s} s`
  if (s < 3600) return `${Math.round(s / 60)} min`
  return `${(s / 3600).toFixed(1)} h`
}

/** The command the Home view offers to file a new request; never prints "--app undefined". */
export function requestCommand(app: string | null | undefined): string {
  const a = str(app)
  return a && a !== '—' ? `factory request --app ${a} ""` : 'factory request ""'
}

/** The factory's sentence, percentage and the request that took this one back, as sent; a malformed one is left out. */
function plainFields(r: StatusItem): Pick<Item, 'plain' | 'progress' | 'takenBackBy'> {
  const { plain, progress } = r, takenBackBy = str(r.takenBackBy)
  const back = str(progress?.back), percent = progress?.percent
  return {
    ...(str(plain?.text) && str(plain?.who) ? { plain } : {}),
    ...(progress && str(progress.step) && Number.isInteger(percent) && percent! >= 0 && percent! <= 100
      ? { progress: { percent: percent!, step: progress.step, ...(back ? { back } : {}) } } : {}),
    ...(takenBackBy && LINK_KEY.test(takenBackBy) ? { takenBackBy } : {}),
  }
}
const handOverOf = (h: HandOver | undefined): Pick<Need, 'handOver'> => (str(h?.state) && str(h?.reason) ? { handOver: h } : {})

/** Maps one /v1/status item. Route, agent and steps are not in the live API: null means unavailable. */
export function toItem(r: StatusItem, now: number): Item {
  const facts: [string, string][] = []
  const add = (label: string, v: string | null) => { if (v) facts.push([label, v]) }
  add('origin', str(r.origin))
  add('model route', str(r.modelRoute))
  add('isolation', str(r.isolation))
  add('egress', str(r.egress))
  add('containment', str(r.containment))
  const denied = Array.isArray(r.deniedEgress) ? (r.deniedEgress.length ? r.deniedEgress.join(', ') : null) : num(r.deniedEgress) ? String(r.deniedEgress) : null
  add('denied egress', denied)
  add('spend', usd(r.spendUsd))
  add('reported', usd(r.reportedUsd))
  if (typeof r.wouldAutoMerge === 'boolean') add('would auto-merge', r.wouldAutoMerge ? 'yes' : 'no')
  const blockers = arr(r.autoMergeBlockers).filter(b => typeof b === 'string')
  add('auto-merge blockers', blockers.length ? blockers.join(', ') : null)
  return {
    key: r.key, title: str(r.title) ?? '(no title)', state: r.state, run: r.runState ?? null,
    route: null, agent: null, steps: null,
    pr: num(r.prNumber), prUrl: str(r.prUrl), tier: str(r.tier), wait: str(r.waitKind),
    reason: str(r.reason) ?? undefined, updated: ago(r.updatedAt, now), facts,
    app: str(r.app), updatedAt: ms(r.updatedAt) === null ? null : r.updatedAt,
    ...plainFields(r),
    ...(num(r.reportedCostUsd) !== null && r.reportedCostUsd! >= 0 ? { reportedCostUsd: num(r.reportedCostUsd)! } : {}),
    ...(num(r.spendUsd) !== null ? { spendUsd: num(r.spendUsd)! } : {}),
    ...(str(r.meterMode) ? { meterMode: str(r.meterMode)! } : {}),
  }
}

const isRunPr = (r: NeedsYouRow): r is RunPrRow => r.kind === 'run-pr'
const isFailedRun = (r: NeedsYouRow): r is FailedRunRow => r.kind === 'failed-run'
const isSessionBranch = (r: NeedsYouRow): r is SessionBranchRow => r.kind === 'session-branch'

/** Needs-you kinds of docs/api/v1-schemas.json whose typed fields `toNeed` fills; any other kind is shown generically. */
const KNOWN_KINDS = new Set(['brief', 'run-pr', 'failed-run', 'question', 'failed-triage', 'session-pr', 'session-review', 'session-branch', 'raised', 'blocked', 'level-wait'])
/** The kinds whose title the schema lists (run-pr and failed-run set theirs on their own). */
const TITLED = new Set(['brief', 'question', 'raised', 'blocked', 'level-wait', 'session-pr', 'session-review'])
const BLOCKER_KINDS: readonly string[] = ['rule-conflict', 'missing-access', 'other'] satisfies BlockedRow['blocker']['kind'][]
const LEVELS: readonly string[] = ['ship', 'build', 'propose'] satisfies Level[]
const NO_CHANGE_NEXT: readonly string[] = ['retry-later', 'answer', 'close'] satisfies NoChange['next'][]
/** A GitHub link as PRD §9 allows one: an https://github.com/ URL, else nothing. */
const githubUrl = (x: unknown): string | null => {
  const v = str(x)
  if (!v) return null
  try { const u = new URL(v); return u.protocol === 'https:' && u.hostname === 'github.com' ? v : null } catch { return null }
}
const record = (x: unknown): Record<string, unknown> | null => (x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : null)

/**
 * A known row's typed fields (`Need`), each kept only when the factory sent it with the schema's shape; a missing or
 * malformed one is left out, never filled in. `title` stays absent when the row has none.
 */
export function needFields(r: NeedsYouRow): Partial<Need> {
  if (!KNOWN_KINDS.has(r.kind)) return {}
  const o = r as Record<string, unknown>
  const id = str(o.id), title = str(o.title), runId = str(o.runId), prUrl = githubUrl(o.prUrl), branchUrl = githubUrl(o.branchUrl)
  const expiresAt = str(o.expiresAt) && ms(o.expiresAt as string) !== null ? o.expiresAt as string : null
  const blocker = r.kind === 'blocked' ? record(o.blocker) : null
  const noChange = r.kind === 'failed-run' ? record(o.noChange) : null
  return {
    ...(id ? { id } : {}),
    ...(title && TITLED.has(r.kind) ? { title } : {}),
    ...(expiresAt ? { expiresAt } : {}),
    ...(runId ? { runId } : {}),
    ...(r.kind === 'brief' && typeof o.acceptable === 'boolean' ? { acceptable: o.acceptable } : {}),
    ...(blocker && typeof blocker.kind === 'string' && BLOCKER_KINDS.includes(blocker.kind)
      ? { blocker: { kind: blocker.kind as BlockedRow['blocker']['kind'], ...(str(blocker.reason) ? { reason: blocker.reason as string } : {}) } } : {}),
    ...(r.kind === 'level-wait' && typeof o.levelNeeded === 'string' && LEVELS.includes(o.levelNeeded) ? { levelNeeded: o.levelNeeded as Level } : {}),
    ...(prUrl ? { prUrl } : {}),
    ...(branchUrl ? { branchUrl } : {}),
    ...(r.kind === 'run-pr' && o.needs === 'conflict' ? { conflict: true } : {}),
    ...(r.kind === 'run-pr' && Array.isArray(o.tierReasons) && o.tierReasons.length
      ? { tierReasons: o.tierReasons.filter((x): x is string => typeof x === 'string' && /^[a-z][a-z-]{0,39}$/.test(x)) } : {}),
    ...(noChange && typeof noChange.next === 'string' && NO_CHANGE_NEXT.includes(noChange.next) && (noChange.reason === null || typeof noChange.reason === 'string')
      ? { noChange: { reason: noChange.reason, next: noChange.next as NoChange['next'] } } : {}),
    ...(r.kind === 'failed-run' && o.prMerged === true ? { prMerged: true as const } : {}),
  }
}

/**
 * `gh pr view <address>`: with the full address it shows that pull request from any folder (two repos can both have a
 * #65); `gh pr view N` only when the factory sends no address. Null without either.
 */
function viewCommand(prUrl: unknown, pr: number | null): string | null {
  const url = prAddress(typeof prUrl === 'string' ? prUrl : null)
  return url ? `gh pr view ${url}` : pr ? `gh pr view ${pr}` : null
}

/** Maps one /v1/needs-you row; kinds the console does not know render generically. */
export function toNeed(r: NeedsYouRow): Need {
  const key = str(r.key) ?? '—'
  const app = str(r.app)
  const typed = needFields(r)
  if (isRunPr(r)) {
    const pr = num(r.prNumber)
    const facts = [str(r.app), str(r.tier) && `tier ${r.tier}`, str(r.prUrl),
      typeof r.wouldAutoMerge === 'boolean' ? (r.wouldAutoMerge ? 'would auto-merge' : 'no auto-merge') : null,
      arr(r.autoMergeBlockers).length ? `blockers: ${arr(r.autoMergeBlockers).join(', ')}` : null].filter((x): x is string => !!x)
    return {
      ...typed, kind: r.kind, key, sev: 'accent', facts, app, tier: str(r.tier),
      text: `Review pull request${pr ? ` #${pr}` : ''}${str(r.title) ? `: ${r.title}` : ''}`,
      cmd: viewCommand(r.prUrl, pr) ?? `factory status ${key}`,
      title: str(r.title), ...handOverOf(r.handOver),
    }
  }
  if (isFailedRun(r)) {
    const facts = [str(r.app), str(r.step) && `step ${r.step}`, str(r.runId) && `run ${r.runId}`, str(r.failedAt)].filter((x): x is string => !!x)
    return {
      ...typed, kind: r.kind, key, sev: 'bad', facts, app,
      text: `Run failed${str(r.reason) ? `: ${r.reason}` : ''}${str(r.title) ? ` · ${r.title}` : ''}`,
      cmd: `factory status ${key}`,
      title: str(r.title), reason: str(r.reason), ...handOverOf(r.handOver),
    }
  }
  if (isSessionBranch(r)) {
    const pr = num(r.prNumber)
    const facts = [str(r.app), pr ? `PR #${pr}` : null, str(r.prUrl)].filter((x): x is string => !!x)
    const branch = str(r.branch)
    return {
      ...typed, kind: r.kind, key: str(r.key) ?? branch ?? '—', sev: 'warn', facts, app,
      text: `Session branch${branch ? ` ${branch}` : ''}${pr ? ` has pull request #${pr}` : ' has no pull request'}`,
      cmd: viewCommand(r.prUrl, pr) ?? (branch ? `git log --oneline origin/${branch}` : 'factory status'),
    }
  }
  // The other kinds the factory serves (docs/api/v1-schemas.json); every field is read defensively.
  const o = r as Record<string, unknown>
  const list = (...xs: (string | null | false | undefined)[]) => xs.filter((x): x is string => !!x)
  const count = (n: unknown, one: string, many: string) => { const v = num(n); return v === null ? null : `${v} ${v === 1 ? one : many}` }
  const positive = (n: unknown) => (typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : null)
  switch (r.kind) {
    case 'brief': return {
      ...typed, kind: r.kind, key, sev: 'warn', app, assumptionCount: positive(o.assumptionCount) ?? undefined,
      facts: list(app, str(o.route) && `route ${o.route}`, count(positive(o.questionCount), 'question', 'questions'),
        count(positive(o.assumptionCount), 'assumption', 'assumptions'),
        count(o.acceptanceCount, 'criterion', 'criteria'), o.acceptable === false && 'not acceptable yet', str(o.expiresAt) && `expires ${o.expiresAt}`),
      text: `Accept the brief${str(o.title) ? ` for "${o.title}"` : ''}`,
      cmd: key !== '—' ? `factory accept ${key}` : 'factory status',
    }
    case 'question': return {
      ...typed, kind: r.kind, key, sev: 'warn', app,
      facts: list(app, str(o.runId) && `run ${o.runId}`, str(o.expiresAt) && `expires ${o.expiresAt}`),
      text: `${count(o.count, 'question', 'questions') ?? 'Questions'} parked: answer in your terminal`,
      cmd: key !== '—' ? `factory answer ${key}` : 'factory status',
    }
    case 'raised': return {
      ...typed, kind: r.kind, key, sev: 'bad', app,
      facts: list(app, str(o.raisedBy) && `raised by ${o.raisedBy}`, str(o.evidence) && `evidence ${o.evidence}`, count(o.occurrences, 'occurrence', 'occurrences')),
      text: `Agent-raised${str(o.raisedBy) ? ` by ${o.raisedBy}` : ''}${str(o.evidence) ? ` · evidence ${o.evidence}` : ''}`,
      cmd: key !== '—' ? `factory accept ${key}` : 'factory status',
    }
    case 'session-pr': case 'session-review': {
      const pr = num(o.prNumber)
      const branch = str(o.branch)
      const states = arr(o.states as string[] | null).filter(x => typeof x === 'string')
      return {
        ...typed, kind: r.kind, key: str(r.key) ?? branch ?? '—', sev: 'warn', app,
        facts: list(app, branch && `branch ${branch}`, states.length ? states.join(', ') : null, str(o.prUrl)),
        text: `${r.kind === 'session-review' ? 'Review session pull request' : 'Session pull request'}${pr ? ` #${pr}` : ''}${str(o.title) ? `: ${o.title}` : ''}`,
        cmd: viewCommand(o.prUrl, pr) ?? (branch ? `git log --oneline origin/${branch}` : 'factory status'),
      }
    }
    case 'failed-triage': return {
      ...typed, kind: r.kind, key, sev: 'bad', app, facts: list(app),
      text: `Triage failed${str(o.reason) ? `: ${o.reason}` : ''}`,
      cmd: key !== '—' ? `factory status ${key}` : 'factory status',
    }
    // The CLI's words for these two (`factory needs-you`): a blocked run ends by `factory kill` or its expiry.
    case 'blocked': {
      const b = typed.blocker
      return {
        ...typed, kind: r.kind, key, sev: 'bad', app,
        facts: list(app, str(o.runId) && `run ${o.runId}`, typed.expiresAt && `expires ${typed.expiresAt}`),
        text: `Blocked${b ? ` (${b.kind})${b.reason ? `: ${b.reason}` : ''}` : ''}`,
        cmd: LINK_KEY.test(key) ? `factory kill ${key}` : 'factory status',
      }
    }
    case 'level-wait': return {
      ...typed, kind: r.kind, key, sev: 'warn', app,
      facts: list(app, str(o.runId) && `run ${o.runId}`, typed.expiresAt && `expires ${typed.expiresAt}`),
      text: typed.levelNeeded ? `Waiting: its person no longer holds ${typed.levelNeeded}` : 'Waiting for a level',
      cmd: key !== '—' ? `factory status ${key}` : 'factory status',
    }
  }
  const facts = Object.entries(r)
    .filter(([k, v]) => k !== 'kind' && k !== 'key' && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'))
    .map(([k, v]) => `${k} ${String(v)}`)
  return { kind: String(r.kind ?? 'unknown'), key, sev: 'warn', facts, app, text: String(r.kind ?? 'unknown'), cmd: 'factory status' }
}

/** One needs-you row per budget line (needs-you `budget`, up to 8 plain strings). */
export function toBudgetNeeds(lines: unknown): Need[] {
  return (Array.isArray(lines) ? lines : []).filter((l): l is string => typeof l === 'string' && !!l.trim())
    .map(text => ({ kind: 'budget', key: '—', text, cmd: 'factory status', sev: 'warn' }))
}

/** Tone for a health status word; unknown words stay neutral. */
export function statusTone(status: string): Tone {
  switch (status.toLowerCase()) {
    case 'ok': case 'pass': case 'passed': case 'green': case 'healthy': case 'up': case 'on': return 'ok'
    case 'warn': case 'warning': case 'degraded': case 'stale': return 'warn'
    case 'fail': case 'failed': case 'error': case 'down': case 'red': case 'drift': return 'bad'
    case 'info': case 'running': return 'acc'
    default: return 'mute'
  }
}

/** One line per component of status.health, in the order `factory status` prints them. */
export function toHealth(health: StatusResponse['health'] | null | undefined): HealthLine[] {
  if (!health || typeof health !== 'object') return []
  return HEALTH_COMPONENTS.map(name => {
    if (name === 'export') {
      const x = exportSummary(health.export)
      return { name, tone: x.tone, value: x.value, detail: [x.backlog, x.oldest].filter(Boolean).join(' · ') }
    }
    if (name === 'ciCheck') return ciCheckLine(health.ciCheck)
    if (name === 'localMode') return localModeLine(health.localMode)
    const c: Partial<HealthCheck> | undefined = health[name]
    const status = str(c?.status) ?? 'unknown'
    return { name, tone: statusTone(status), value: status, detail: str(c?.detail) ?? str(c?.message) ?? str(c?.reason) ?? str(c?.rule) ?? '' }
  })
}

/** status.health.ciCheck is one check per app: the line shows the worst status and the apps that fail. */
function ciCheckLine(x: unknown): HealthLine {
  const checks = (Array.isArray(x) ? x as unknown[] : []).filter((c): c is CiCheckHealth => !!c && typeof c === 'object')
  if (!checks.length) return { name: 'ciCheck', tone: 'mute', value: 'unknown', detail: '' }
  const status = (s: string) => checks.filter(c => str(c.status) === s)
  const value = status('fail').length ? 'fail' : checks.every(c => str(c.status) === 'ok') ? 'ok' : 'unknown'
  const failing = status('fail').map(c => `${str(c.app) ?? '?'}: ${arr(c.failures).length} failures`)
  const detail = failing.length ? failing.join(' · ') : `${checks.length} apps`
  return { name: 'ciCheck', tone: statusTone(value), value, detail }
}

/** status.health.localMode: the mode, its model route and the protections that are off; absent when not reported. */
function localModeLine(x: unknown): HealthLine {
  const m = x && typeof x === 'object' ? (x as Partial<LocalModeHealth>) : null
  const mode = str(m?.mode)
  if (!m || !mode) return { name: 'localMode', tone: 'mute', value: 'not reported', detail: '' }
  const off = arr(m.protectionsOff).filter((p): p is string => typeof p === 'string')
  const detail = [str(m.route) && `route ${m.route}`, off.length ? `off: ${off.join(', ')}` : null].filter(Boolean).join(' · ')
  return { name: 'localMode', tone: off.length ? 'warn' : 'ok', value: mode, detail }
}

/** "owner/name" of the factory's control repo, or "—" when the factory did not say. */
export function repoName(r: unknown): string {
  const o = r && typeof r === 'object' ? (r as { owner?: unknown; name?: unknown }) : null
  return o && typeof o.owner === 'string' && o.owner && typeof o.name === 'string' && o.name ? `${o.owner}/${o.name}` : '—'
}

export interface LiveResponses {
  status: StatusResponse
  needs: NeedsYouResponse
  config: ConfigResponse
}

/** Status is required; a missing (null) needs-you or config marks only its own panels unavailable. */
export interface PartialResponses {
  status: StatusResponse
  needs?: NeedsYouResponse | null
  config?: ConfigResponse | null
}

export function toConsoleData(
  { status, needs: n, config: c }: PartialResponses, now: number, why: Unavailable = {},
): ConsoleData {
  const unavailable: Unavailable = {}
  if (!n) unavailable['needs-you'] = why['needs-you'] ?? 'failed'
  if (!c) unavailable.config = why.config ?? 'failed'
  const needs = n ?? ({} as NeedsYouResponse)
  const config = c ?? ({} as ConfigResponse)
  const runList = toRunViews(status, now)
  const runs = status.dailyRuns
  const used = num(runs?.used), cap = num(runs?.cap)
  // Counts above zero only, in the singular for one: "1 brief · 2 open session PRs".
  const total = (n: unknown, one: string, many: string) => { const v = num(n); return v !== null && v > 0 ? `${v} ${v === 1 ? one : many}` : null }
  const totals = [
    total(needs.briefsTotal, 'brief', 'briefs'),
    total(needs.raisedTotal, 'raised', 'raised'),
    total(needs.openSessionPrs, 'open session PR', 'open session PRs'),
  ].filter((x): x is string => !!x)
  return {
    owner: str(config.owner?.login) ?? '—',
    app: str(arr(config.apps)[0]?.name) ?? '—',
    paused: status.paused === true,
    ...(status.paused === true && str(status.pauseReason) ? { pauseReason: status.pauseReason! } : {}),
    pack: str(config.pack?.ref) ?? '—',
    harness: str(config.runner?.harnessVersion) ?? '—',
    dailyRuns: used !== null && cap !== null ? `${used}/${cap}` : '—',
    applied: str(config.appliedCommit)?.slice(0, 12) ?? '—',
    controlRepo: repoName(config.controlRepo),
    versions: versionItems({
      packRef: config.pack?.ref, packGit: config.pack?.git,
      harnessVersion: config.runner?.harnessVersion, harnessType: config.runner?.harnessType,
      factoryVersion: factoryVersionOf(status, config),
    }),
    items: arr(status.items).map(r => toItem(r, now)),
    merged: Array.isArray(status.merged) ? status.merged.map(r => toItem(r, now)) : null,
    needs: [...arr(needs.rows).filter(r => r && typeof r === 'object').map(toNeed), ...toBudgetNeeds(needs.budget)],
    health: toHealth(status.health),
    // Not in the live API: shown as unavailable, never filled with sample data.
    runs: null, agents: null, events: null, files: null, modules: null,
    needsPartial: needs.forgeUnavailable === true,
    needsNote: totals.length ? totals.join(' · ') : undefined,
    metrics: { obs: toObservability(status, n) },
    runList: Array.isArray(status.items) ? runList : null,
    agentCards: toAgentCards(status, c, runList, now),
    raw: { health: status.health, config: c ?? null, liveStep: status.liveStep ?? null, dailyRuns: status.dailyRuns ?? null },
    ...(Object.keys(unavailable).length ? { unavailable } : {}),
  }
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>

class SignInNeeded extends Error {}
/** Whether a refusal's rule says that nobody is signed in (roles from GitHub are on). */
function needsSignIn(text: string): boolean {
  try { return (JSON.parse(text) as { error?: { rule?: unknown } } | null)?.error?.rule === 'sign-in-again' } catch { return false }
}

async function call<T>(f: Fetch, action: (typeof ACTIONS)[number] | 'digest', signal?: AbortSignal, body = '{}'): Promise<T> {
  const res = await f(`/v1/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal })
  if (!res.ok) {
    // The factory is there, so this is not offline.
    throw (res.status === 401 || res.status === 422) && needsSignIn(await res.text().catch(() => '')) ? new SignInNeeded(`/v1/${action}`) : new Error(`/v1/${action}: HTTP ${res.status}`)
  }
  const json: unknown = await res.json()
  if (!json || typeof json !== 'object') throw new Error(`/v1/${action}: not an object`)
  return json as T
}

/** Reads one ISO week ("YYYY-Www") of /v1/digest: the same POST as `call`, with only the `week` field. */
export function callDigestWeek(f: Fetch, week: string, signal?: AbortSignal): Promise<DigestResponse> {
  return call<DigestResponse>(f, 'digest', signal, JSON.stringify({ week }))
}

/**
 * Runs `read` with a signal that aborts when `parent` does or after `limitMs`; a read that has not
 * settled by then resolves to `failed` instead.
 */
export function timed<T>(read: (signal: AbortSignal) => Promise<T>, parent: AbortSignal | undefined, failed: T, limitMs = READ_TIMEOUT_MS): Promise<T> {
  const ctl = new AbortController()
  const onAbort = () => ctl.abort()
  parent?.addEventListener('abort', onAbort)
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<T>(resolve => {
    timer = setTimeout(() => { ctl.abort(); resolve(failed) }, limitMs)
  })
  return Promise.race([read(ctl.signal), timeout]).finally(() => {
    clearTimeout(timer)
    parent?.removeEventListener('abort', onAbort)
  })
}

/** At most this many weekly digest reads are in flight at once. */
export const DIGEST_PARALLEL = 4

/**
 * `at`: when the read was asked for (so a 60 s tick always finds the last read due). `ended`: the week had
 * ended when it was read. `rereads`: reads of the week after it ended that replaced an earlier answer.
 */
interface CachedWeek { result: WeekResult; at: number; ended: boolean; rereads: number }

/**
 * In-memory cache of weekly digests for the page's lifetime. Ended weeks are read once; the current
 * week again at most every DIGEST_REFRESH_MS. A week read while it was current is read once more after it
 * has ended. A read with no answer within DIGEST_TIMEOUT_MS of its start is aborted and counts as failed.
 * A failed or aborted week is read again on the next load.
 */
export function createDigestCache(f: Fetch = fetch, clock: () => number = Date.now) {
  const cache = new Map<string, CachedWeek>()
  // Week -> signal of its read in flight; a read under an aborted signal no longer counts.
  const inFlight = new Map<string, AbortSignal | undefined>()
  const busy = (w: string) => inFlight.has(w) && !inFlight.get(w)?.aborted
  // One limit shared by every load() call, so overlapping loads never exceed DIGEST_PARALLEL reads.
  let active = 0
  const waiting: Array<() => void> = []
  // A free slot is taken synchronously, so the read starts in the same tick as before.
  const acquire = (signal?: AbortSignal): boolean | Promise<boolean> => {
    if (signal?.aborted) return false
    if (active < DIGEST_PARALLEL) { active++; return true }
    return new Promise(resolve => {
      const onAbort = () => {
        const i = waiting.indexOf(grant)
        if (i >= 0) waiting.splice(i, 1)
        resolve(false)
      }
      const grant = () => { signal?.removeEventListener('abort', onAbort); resolve(true) }
      waiting.push(grant)
      signal?.addEventListener('abort', onAbort, { once: true })
    })
  }
  const release = () => {
    const next = waiting.shift()
    if (next) next() // hands the slot over; `active` stays the same
    else active--
  }
  const fresh = (w: string, now: number) => {
    const c = cache.get(w)
    if (!c || c.result.state !== 'ok') return false
    if (w === currentWeekOf(now)) return now - c.at < DIGEST_REFRESH_MS
    return c.ended || c.rereads > 0
  }
  return {
    get: (w: string): WeekResult | undefined => cache.get(w)?.result ?? (busy(w) ? { state: 'loading' } : undefined),
    /** Reads the weeks not cached (or stale), at most DIGEST_PARALLEL at a time across all loads; calls `onUpdate` after each. */
    async load(weeks: string[], signal?: AbortSignal, onUpdate: () => void = () => {}): Promise<void> {
      const now = clock()
      const todo = weeks.filter(w => !busy(w) && !fresh(w, now))
      const one = async (w: string) => {
        if (busy(w)) return
        inFlight.set(w, signal)
        if (cache.get(w)?.result.state === 'failed') cache.delete(w)
        onUpdate()
        const got = acquire(signal)
        const slot = got === true || got === false ? got : await got
        try {
          if (!slot || signal?.aborted) return
          const data = await timed<DigestResponse | null>(s => callDigestWeek(f, w, s), signal, null, DIGEST_TIMEOUT_MS)
          if (!data) throw new Error(`/v1/digest: no answer within ${DIGEST_TIMEOUT_MS} ms`)
          const ended = w !== currentWeekOf(now)
          const prev = cache.get(w)
          const rereads = prev?.result.state === 'ok' && ended ? prev.rereads + 1 : 0
          cache.set(w, { result: { state: 'ok', data }, at: now, ended, rereads })
        } catch {
          // An aborted read leaves the week uncached; a failed one is marked, unless older data is kept.
          if (!signal?.aborted && cache.get(w)?.result.state !== 'ok') cache.set(w, { result: { state: 'failed' }, at: now, ended: false, rereads: 0 })
        } finally {
          if (slot) release()
          if (inFlight.get(w) === signal) inFlight.delete(w)
        }
        if (!signal?.aborted) onUpdate()
      }
      const queue = [...todo]
      const worker = async () => {
        for (let w = queue.shift(); w !== undefined && !signal?.aborted; w = queue.shift()) await one(w)
      }
      await Promise.all(Array.from({ length: Math.min(DIGEST_PARALLEL, queue.length) }, worker))
    },
  }
}
export type DigestCache = ReturnType<typeof createDigestCache>

/**
 * What the proxy says about this console: the factory API port, and for a remote (Cloudflare Access) request its verified
 * email and `remoteDecisions`, whether the owner may sign in and decide at the remote address. Absent means off.
 */
export interface ConsoleInfo { apiPort: number | null; email: string | null; remoteDecisions?: 'on' }

/** Reads GET /_console.json; both fields null when unknown (e.g. Vite without the proxy). Never throws. */
export async function fetchConsoleInfo(f: Fetch = fetch, signal?: AbortSignal): Promise<ConsoleInfo> {
  try {
    const res = await f('/_console.json', { signal })
    if (!res.ok) return { apiPort: null, email: null }
    const body: unknown = await res.json()
    const o = body && typeof body === 'object' ? (body as { apiPort?: unknown; email?: unknown; remoteDecisions?: unknown }) : {}
    const port = o.apiPort
    return {
      apiPort: typeof port === 'number' && Number.isInteger(port) && port > 0 && port <= 65535 ? port : null,
      email: typeof o.email === 'string' && o.email ? o.email : null,
      ...(o.remoteDecisions === 'on' ? { remoteDecisions: 'on' as const } : {}),
    }
  } catch {
    return { apiPort: null, email: null }
  }
}

/** Reads the factory API port this console's proxy talks to; null when unknown (e.g. Vite without the proxy). */
export async function fetchApiPort(f: Fetch = fetch, signal?: AbortSignal): Promise<number | null> {
  return (await fetchConsoleInfo(f, signal)).apiPort
}

/* ---------- one item, for the detail panel ---------- */

/** Item keys as the tracker writes them (GH-92); anything else is never sent. */
export const ITEM_KEY = /^[A-Z][A-Z0-9]*-[0-9]+$/

/** Reads one item with POST /v1/status {"key": "<KEY>"}; null when it can't be read. Never throws. */
export async function fetchItem(key: string, f: Fetch = fetch, signal?: AbortSignal): Promise<ItemStatusResponse | null> {
  if (!ITEM_KEY.test(key)) return null
  try {
    const res = await f('/v1/status', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key }), signal })
    if (!res.ok) return null
    const body: unknown = await res.json()
    return body && typeof body === 'object' && (body as { kind?: unknown }).kind === 'item' ? (body as ItemStatusResponse) : null
  } catch {
    return null
  }
}

/** The most events one `status {key}` answer carries (the factory's EVENTS_PER_PAGE), oldest first. */
export const ITEM_EVENTS_PAGE = 200
/** The most events a paged read gathers, so a long log never turns one refresh into many reads. */
export const ITEM_EVENTS_CAP = 2000

/**
 * Reads one item with every event of its log: the first `status {key}` answer, then, while a page comes back full,
 * the next with `sinceLogId` (the last answer's `lastLogId`), until a page is short, `lastLogId` stops moving or
 * ITEM_EVENTS_CAP events are in. `more`: there may be events after the ones gathered (the cap was reached, or a later
 * page did not answer). Null when the first read fails. Never throws.
 */
export async function fetchItemPaged(key: string, f: Fetch = fetch, signal?: AbortSignal): Promise<{ data: ItemStatusResponse; more: boolean } | null> {
  const first = await fetchItem(key, f, signal)
  if (!first) return null
  const events = Array.isArray(first.events) ? [...first.events] : []
  let page = events.length
  let last = typeof first.lastLogId === 'number' ? first.lastLogId : null
  let more = false
  while (page >= ITEM_EVENTS_PAGE && last !== null) {
    if (events.length >= ITEM_EVENTS_CAP) { more = true; break }
    let next: ItemStatusResponse | null = null
    try {
      const res = await f('/v1/status', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, sinceLogId: last }), signal })
      const body: unknown = res.ok ? await res.json() : null
      next = body && typeof body === 'object' && (body as { kind?: unknown }).kind === 'item' ? (body as ItemStatusResponse) : null
    } catch { next = null }
    if (!next) { more = true; break }
    const got = Array.isArray(next.events) ? next.events : []
    const room = ITEM_EVENTS_CAP - events.length
    events.push(...got.slice(0, room))
    if (got.length > room) {
      const id = events.at(-1)?.id
      if (typeof id === 'number') last = id
      more = true
      break
    }
    page = got.length
    if (typeof next.lastLogId !== 'number' || next.lastLogId <= last) break
    last = next.lastLogId
  }
  return { data: { ...first, events, ...(last !== null ? { lastLogId: last } : {}) }, more }
}

/**
 * What the panel knows about one item from its own status read. `stale`: a later read failed, so `data`
 * is the last good read, made at `at` (ms), shown marked out of date.
 */
export type ItemDetail = { state: 'loading' } | { state: 'ok'; data: ItemStatusResponse; at?: number; stale?: boolean; moreEvents?: boolean } | { state: 'unavailable' }

/** What the panel knows about an item's design diagram. */
export type ExplainState = { state: 'loading' } | { state: 'ok'; view: ExplainView } | { state: 'none' } | { state: 'unavailable' }

/** Reads GET /v1/items/<KEY>/explain.json: 200 gives the view, 404 "none", anything else "unavailable". Never throws. */
export async function fetchExplain(key: string, f: Fetch = fetch, signal?: AbortSignal): Promise<ExplainState> {
  if (!ITEM_KEY.test(key)) return { state: 'unavailable' }
  try {
    const res = await f(`/v1/items/${key}/explain.json`, { method: 'GET', headers: { accept: 'application/json' }, signal })
    if (res.status === 404) return { state: 'none' }
    if (!res.ok) return { state: 'unavailable' }
    const body: unknown = await res.json()
    return body && typeof body === 'object' ? { state: 'ok', view: body as ExplainView } : { state: 'unavailable' }
  } catch {
    return { state: 'unavailable' }
  }
}

/** Calls the three read-only actions every screen needs; throws when the factory (or the proxy) can't be reached. */
export async function fetchLive(f: Fetch = fetch, now = Date.now(), signal?: AbortSignal): Promise<ConsoleData> {
  const [status, needs, config] = await Promise.all([
    call<StatusResponse>(f, 'status', signal),
    call<NeedsYouResponse>(f, 'needs-you', signal),
    call<ConfigResponse>(f, 'config', signal),
  ])
  return toConsoleData({ status, needs, config }, now)
}

/* ---------- independent loading ---------- */

export type ReadAction = (typeof ACTIONS)[number]
export const INTERVAL_MS: Readonly<Record<ReadAction, number>> = {
  status: REFRESH_MS, 'needs-you': REFRESH_MS, config: REFRESH_MS,
}

/** A read with no answer within this time counts as failed: just above the console server's default limit (10 s). */
export const READ_TIMEOUT_MS = 12_000
/**
 * The same for /v1/digest and /v1/needs-you, which the server allows 30 s (server/proxy.ts UPSTREAM_TIMEOUT_MS): just
 * above that, so a slow read the server still waits for is not dropped here first.
 */
export const DIGEST_TIMEOUT_MS = 32_000
export const TIMEOUT_MS: Readonly<Record<ReadAction, number>> = {
  status: READ_TIMEOUT_MS, 'needs-you': DIGEST_TIMEOUT_MS, config: READ_TIMEOUT_MS,
}
/** The console says offline only after this many failed status reads in a row ... */
export const OFFLINE_FAILS = 3
/** ... or this long without a good status read. */
export const OFFLINE_MS = 60_000

/**
 * One action's last result. `data` and `at` are those of the last good read and stay through failed
 * reads; `fails` counts the failed reads since then (a hung read counts once it times out). `signIn`: the last one was
 * refused only because nobody is signed in.
 */
export interface Slot<T> { state: 'loading' | 'ok' | 'failed'; data: T | null; at: number | null; fails: number; signIn?: true }
export interface LiveState {
  status: Slot<StatusResponse>
  'needs-you': Slot<NeedsYouResponse>
  config: Slot<ConfigResponse>
}

const loading = <T>(): Slot<T> => ({ state: 'loading', data: null, at: null, fails: 0 })
export const emptyLiveState = (): LiveState => ({ status: loading(), 'needs-you': loading(), config: loading() })

/** What `startLive` returns: call it to stop; `read` reads some actions again at once (after an action here). */
export interface LiveHandle {
  (): void
  /**
   * Reads these actions now and resolves once each answer (or failure) has been reported. A read already in flight may
   * have started before the change, so another one follows it.
   */
  read: (actions?: readonly ReadAction[]) => Promise<void>
}

/**
 * Reads each action on its own timer and reports every change. An action is never requested
 * again while its previous request is in flight; a request with no answer within TIMEOUT_MS is
 * aborted and counts as failed. A failed read keeps the last good data. Returns a stop function,
 * which also reads again at once (`read`).
 */
export function startLive(onChange: (s: LiveState) => void, f: Fetch = fetch, clock: () => number = Date.now): LiveHandle {
  let state = emptyLiveState()
  let stopped = false
  const inFlight = new Map<ReadAction, Promise<void>>()
  const queued = new Map<ReadAction, Promise<void>>()
  const ctls = new Set<AbortController>()
  const set = (a: ReadAction, slot: Slot<unknown>) => {
    state = { ...state, [a]: slot }
    onChange(state)
  }
  const load = (a: ReadAction): Promise<void> => {
    if (stopped) return Promise.resolve()
    const running = inFlight.get(a)
    if (running) return running
    const ctl = new AbortController()
    ctls.add(ctl)
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { ctl.abort(); reject(new Error(`/v1/${a}: no answer within ${TIMEOUT_MS[a]} ms`)) }, TIMEOUT_MS[a])
    })
    const done = () => { clearTimeout(timer); inFlight.delete(a); ctls.delete(ctl) }
    const p = Promise.race([call<unknown>(f, a, ctl.signal), timeout]).then(
      data => { done(); if (!stopped) set(a, { state: 'ok', data, at: clock(), fails: 0 }) },
      (e: unknown) => {
        done()
        const prev = state[a] as Slot<unknown>
        if (!stopped) set(a, { state: 'failed', data: prev.data, at: prev.at, fails: (prev.fails ?? 0) + 1, ...(e instanceof SignInNeeded ? { signIn: true as const } : {}) })
      },
    )
    inFlight.set(a, p)
    return p
  }
  const again = (a: ReadAction): Promise<void> => {
    const running = inFlight.get(a)
    if (!running) return load(a)
    let next = queued.get(a)
    if (!next) {
      next = running.then(() => { queued.delete(a); return load(a) })
      queued.set(a, next)
    }
    return next
  }
  const timers = ACTIONS.map(a => { void load(a); return setInterval(() => { void load(a) }, INTERVAL_MS[a]) })
  const stop = () => {
    stopped = true
    timers.forEach(clearInterval)
    ctls.forEach(c => c.abort())
  }
  return Object.assign(stop, {
    read: (actions: readonly ReadAction[] = ['status', 'needs-you']) => Promise.all(actions.map(again)).then(() => undefined),
  })
}

/**
 * `connecting`: nothing read yet. `live`: the last status, needs-you and config reads answered. `stale`: one
 * of them failed, the last good data stays on screen. `offline`: OFFLINE_FAILS status reads failed in a row, or none answered
 * for OFFLINE_MS (or, before any good read, status failed). `signed-out`: the factory answers, but reads need a sign-in.
 */
export type Link = 'connecting' | 'live' | 'stale' | 'offline' | 'signed-out'
/**
 * `loaded`: a status read has answered at least once, so `d` is real data; false means `d` is NO_DATA.
 * `ageMs`: age of the oldest data on screen when live, else of the data that is out of date.
 */
export interface LiveView { d: ConsoleData; link: Link; ageMs: number | null; loaded: boolean }

/** What the console holds before any status read has answered: nothing, and never sample data. */
export const NO_DATA: ConsoleData = {
  owner: '—', app: '—', paused: false, pack: '—', harness: '—', dailyRuns: '—', applied: '—', controlRepo: '—',
  items: [], merged: null, needs: [], runs: null, agents: null, events: null, health: [], files: null, modules: null,
  runList: null, agentCards: null, unavailable: { 'needs-you': 'loading', config: 'loading' },
}

/** The factory is offline: OFFLINE_FAILS status reads failed in a row, or none answered for OFFLINE_MS. */
export function isOffline(status: Slot<unknown>, now: number): boolean {
  return (status.fails ?? 0) >= OFFLINE_FAILS || (status.at !== null && now - status.at >= OFFLINE_MS)
}

/**
 * Before any good status read: NO_DATA, except the owner, app, control repo and applied commit when
 * /v1/config has answered, so the page never says that settings can't be read when they can.
 */
function notLoaded(config: Slot<ConfigResponse>): ConsoleData {
  const c = config.data
  if (!c) return { ...NO_DATA, unavailable: { ...NO_DATA.unavailable, config: config.state === 'failed' ? 'failed' : 'loading' } }
  return {
    ...NO_DATA,
    owner: str(c.owner?.login) ?? '—',
    app: str(arr(c.apps)[0]?.name) ?? '—',
    applied: str(c.appliedCommit)?.slice(0, 12) ?? '—',
    controlRepo: repoName(c.controlRepo),
    unavailable: { 'needs-you': 'loading' },
  }
}

/**
 * The last real data, marked stale or offline when reads fail; never sample data. Offline follows the status
 * read alone (the heartbeat). A failed status, needs-you or config read makes the page out of date, with the
 * age of the oldest part that failed (none when that part has never answered), until that part's next good
 * read. A read still in flight changes nothing.
 */
export function toLiveView(s: LiveState, now: number): LiveView {
  if (!s.status.data) return { d: notLoaded(s.config), link: s.status.signIn ? 'signed-out' : (s.status.fails ?? 0) > 0 ? 'offline' : 'connecting', ageMs: null, loaded: false }
  const why = (slot: Slot<unknown>) => (slot.state === 'loading' ? 'loading' : 'failed') as 'loading' | 'failed'
  const d = toConsoleData(
    { status: s.status.data, needs: s['needs-you'].data, config: s.config.data }, now,
    { 'needs-you': why(s['needs-you']), config: why(s.config) },
  )
  if (s.status.signIn) return { d, link: 'signed-out', ageMs: ageOf([s.status], now), loaded: true }
  if (isOffline(s.status, now)) return { d, link: 'offline', ageMs: ageOf([s.status], now), loaded: true }
  const failed = [s.status, s['needs-you'], s.config].filter(slot => slot.state === 'failed')
  if (failed.length) return { d, link: 'stale', ageMs: ageOf(failed, now), loaded: true }
  return { d, link: 'live', ageMs: liveAge(s, now), loaded: true }
}

/** Age of the earliest last success among the slots that have data; null when none has. */
function ageOf(slots: Slot<unknown>[], now: number): number | null {
  const ats = slots.map(slot => slot.at).filter((t): t is number => t !== null)
  return ats.length ? Math.max(0, now - Math.min(...ats)) : null
}

/** Age of the oldest data on screen: the earliest last success among the actions that have data. */
export const liveAge = (s: LiveState, now: number): number | null => ageOf(ACTIONS.map(a => s[a]), now)

/** "5 s", "50 s", "2 min". */
export function ageText(ageMs: number): string {
  const s = Math.max(0, Math.round(ageMs / 1000))
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min`
}

/* ---------- reads of the Machines and Context screens ---------- */

/** The read-only actions only the Machines and Context screens call, each with POST {}. */
export const SCREEN_ACTIONS = ['slots', 'vm/toolchains', 'learn/suggestions', 'machines'] as const
export type ScreenAction = (typeof SCREEN_ACTIONS)[number]

/** Reads one screen action with POST {}; a failed or non-object answer is "failed". Never throws. */
export async function readScreen<T>(action: ScreenAction, f: Fetch = fetch, signal?: AbortSignal): Promise<{ state: 'ok'; data: T } | { state: 'failed' }> {
  try {
    const res = await f(`/v1/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal })
    if (!res.ok) return { state: 'failed' }
    const json: unknown = await res.json()
    return json && typeof json === 'object' && !Array.isArray(json) ? { state: 'ok', data: json as T } : { state: 'failed' }
  } catch {
    return { state: 'failed' }
  }
}

/**
 * Reads a screen action the factory may not serve, with POST {}: `data: null` when it does not (the 404 of an action
 * it lacks, or the door refusing it), so the screen can tell an older factory from a failed read. Never throws.
 */
export async function readOptional<T>(action: ScreenAction | 'operations', f: Fetch = fetch, signal?: AbortSignal): Promise<{ state: 'ok'; data: T | null } | { state: 'failed' }> {
  try {
    const res = await f(`/v1/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal })
    const json: unknown = await res.json().catch(() => null)
    if (res.status === 404) return { state: 'ok', data: null }
    const error = json && typeof json === 'object' && 'error' in json ? (json as { error?: { code?: unknown; rule?: unknown } }).error : null
    if (res.status === 403 && error?.code === 'forbidden' && error.rule === 'door') return { state: 'ok', data: null }
    if (!res.ok) return { state: 'failed' }
    return json && typeof json === 'object' && !Array.isArray(json) ? { state: 'ok', data: json as T } : { state: 'failed' }
  } catch {
    return { state: 'failed' }
  }
}

/**
 * POST /v1/operations {} (the Factory settings screen): pause, cap, restart-needed and drift as the factory runs them.
 * The factory serves it only while its applied tree is OFS; a legacy tree or an older factory answers as an unbound
 * route (404 "no such action"), which is `data: null`. Never throws.
 */
export function readOperations(f: Fetch = fetch, signal?: AbortSignal): Promise<{ state: 'ok'; data: unknown } | { state: 'failed' }> {
  return readOptional<unknown>('operations', f, signal)
}

/* ---------- reads of an app's Context screen ---------- */

/**
 * One read of `context/files` or `context/file`. `off`: this factory does not serve the action (the 404 an unknown
 * route gets, "no such action", or the door refusing it). `not-found`: the factory's own not-found for this app or file
 * (a file no longer listed, or left out); it never means the action is off.
 */
export type ContextRead<T> = { state: 'ok'; data: T } | { state: 'off' } | { state: 'not-found' } | { state: 'failed' }

/** contextFiles' `q`: 1 to 200 code points, so an empty search is left out and a long one is cut. */
export const CONTEXT_Q_MAX = 200
export const contextQuery = (q: string): string | undefined => {
  const t = q.trim()
  return t ? [...t].slice(0, CONTEXT_Q_MAX).join('') : undefined
}

async function postRead<T>(path: '/v1/context/files' | '/v1/context/file' | '/v1/pipeline' | '/v1/skills' | '/v1/agents', body: object, f: Fetch, signal?: AbortSignal): Promise<ContextRead<T>> {
  try {
    const res = await f(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal })
    const json: unknown = await res.json().catch(() => null)
    const error = json && typeof json === 'object' && 'error' in json ? (json as { error?: { code?: unknown; message?: unknown; rule?: unknown } }).error : null
    if (res.status === 404) return error?.code === 'not-found' && error.message !== 'no such action' ? { state: 'not-found' } : { state: 'off' }
    if (!res.ok) return error?.code === 'forbidden' && error.rule === 'door' ? { state: 'off' } : { state: 'failed' }
    return json && typeof json === 'object' && !Array.isArray(json) ? { state: 'ok', data: json as T } : { state: 'failed' }
  } catch {
    return { state: 'failed' }
  }
}

/** POST /v1/context/files `{app, q?}`; `q` only when the search holds something. Never throws. */
export function readContextFiles(app: string, q: string, f: Fetch = fetch, signal?: AbortSignal): Promise<ContextRead<ContextFilesResponse>> {
  const query = contextQuery(q)
  return postRead('/v1/context/files', query === undefined ? { app } : { app, q: query }, f, signal)
}

/** POST /v1/context/file with exactly the schema's fields: `{app, step}` for a short row, else `{app, scope, path}`. Never throws. */
export function readContextFile(input: ContextFileInput, f: Fetch = fetch, signal?: AbortSignal): Promise<ContextRead<ContextFileResponse>> {
  const body = 'step' in input ? { app: input.app, step: input.step } : { app: input.app, scope: input.scope, path: input.path }
  return postRead('/v1/context/file', body, f, signal)
}

/* ---------- the Pipeline screen's read ---------- */

/** The pipeline read: the context reads' states, plus `unavailable` (503): the factory could not read its blueprint or the counts. */
export type PipelineRead = ContextRead<unknown> | { state: 'unavailable'; message: string | null }

/**
 * POST /v1/pipeline `{app}`: the blueprint the factory runs and this app's counts per stage. `off` when the factory
 * does not serve the action (404 "no such action", or the door refusing it), `not-found` for the factory's own
 * not-found (an unknown app), `unavailable` for its 503 (no blueprint readable, or the step counts not readable).
 * The answer is read defensively by `toPipeline` (src/pipeline.ts), so it is passed on as it came. Never throws.
 */
export function readPipeline(app: string, f: Fetch = fetch, signal?: AbortSignal): Promise<PipelineRead> {
  return readOrUnavailable('/v1/pipeline', app, f, signal)
}

/** One `{app}` read whose 503 `unavailable` has its own state; otherwise as `postRead`. Never throws. */
async function readOrUnavailable(path: '/v1/pipeline' | '/v1/skills' | '/v1/agents', app: string, f: Fetch, signal?: AbortSignal): Promise<PipelineRead> {
  try {
    const res = await f(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app }), signal })
    if (res.status === 503) {
      const json: unknown = await res.clone().json().catch(() => null)
      const error = json && typeof json === 'object' && 'error' in json ? (json as { error?: { code?: unknown; message?: unknown } }).error : null
      if (error?.code === 'unavailable') return { state: 'unavailable', message: typeof error.message === 'string' ? error.message : null }
    }
    return await postRead(path, { app }, async () => res, signal)
  } catch {
    return { state: 'failed' }
  }
}

/* ---------- the Skills & tools screen's read ---------- */

/** The skills read: the pipeline read's states (`unavailable`: the factory's 503, a source it could not read). */
export type SkillsRead = PipelineRead

/**
 * POST /v1/skills `{app}`: every skill and tool the factory gives its agents, where each is defined and who uses it.
 * `off` when the factory does not serve the action, `not-found` for an unknown app, `unavailable` for its 503. The
 * answer is read defensively by `toCatalogue` (src/skills.ts), so it is passed on as it came. Never throws.
 */
export function readSkills(app: string, f: Fetch = fetch, signal?: AbortSignal): Promise<SkillsRead> {
  return readOrUnavailable('/v1/skills', app, f, signal)
}

/* ---------- the Agents screen's read ---------- */

/** The agents read: the pipeline read's states (`unavailable` is its 503: the factory could not read its packs). */
export type AgentsRead = PipelineRead

/**
 * POST /v1/agents `{app}`: the factory's agents, every fact from code, with this app's stats, live step and per-app
 * statuses. `off` when the factory does not serve the action, `not-found` for an unknown app, `unavailable` for its
 * 503. The answer is read defensively by `toAgents` (src/agents.ts), so it is passed on as it came. Never throws.
 */
export function readAgents(app: string, f: Fetch = fetch, signal?: AbortSignal): Promise<AgentsRead> {
  return readOrUnavailable('/v1/agents', app, f, signal)
}
