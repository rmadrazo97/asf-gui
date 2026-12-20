// The Factory settings and App settings screens' pure rules (the approved Settings mock, read-only): every value from
// the factory's own reads (/v1/config, /v1/status, /v1/operations), each linked to its `.factory/` file at the applied
// commit. A field the factory does not send is "not reported", never a default; a link is built only from a repo, a
// commit and a path that pass the checks in src/links.ts.
import type { ConfigApp, ConfigResponse } from './api.ts'
import { githubBlobHref, githubHref } from './links.ts'
import type { ConfigBudget, ConfigProblem, DriftItem, OperationsResponse } from './settingsApi.ts'

const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const REPO_PART = /^[A-Za-z0-9._-]{1,100}$/
const obj = (x: unknown): Record<string, unknown> | null => x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : null
const str = (x: unknown): string | null => typeof x === 'string' && x.trim() ? x : null
const int = (x: unknown): number | null => typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null
const strings = (x: unknown): string[] | null => Array.isArray(x) && x.every(s => typeof s === 'string') ? x as string[] : null

/** A commit sha as people read it. */
export const short = (sha: string): string => sha.slice(0, 7)

/** The control repo as `{owner, name}` when both parts are valid; else null. */
export function repoOf(x: unknown): { owner: string; name: string } | null {
  const r = obj(x)
  return r && typeof r.owner === 'string' && typeof r.name === 'string' && REPO_PART.test(r.owner) && REPO_PART.test(r.name)
    ? { owner: r.owner, name: r.name } : null
}

/** `owner/name`, or null. */
export const repoText = (x: unknown): string | null => { const r = repoOf(x); return r ? `${r.owner}/${r.name}` : null }

/** The `.factory/` files a setting comes from. */
export type FactoryFile = 'factory.yaml' | 'models.yaml' | 'factory.lock' | 'policies/local.yaml'

/** The links of one config answer: each built only from a valid control repo and a full applied commit. */
export interface Links {
  /** The applied commit, when it is a full sha. */
  commit: string | null
  /** `.factory/<file>` at the applied commit. */
  file: (f: FactoryFile) => string | null
  /** The `.factory/` folder at the applied commit. */
  tree: string | null
  /** One commit of the control repo. */
  commitHref: (sha: string | null) => string | null
  /** The control repo itself. */
  repo: string | null
}

export function linksOf(config: ConfigResponse | null): Links {
  const repo = repoOf(config?.controlRepo)
  const commit = typeof config?.appliedCommit === 'string' && COMMIT.test(config.appliedCommit) ? config.appliedCommit : null
  const base = repo ? `https://github.com/${repo.owner}/${repo.name}` : null
  return {
    commit,
    file: f => githubBlobHref(repo, commit, `.factory/${f}`),
    tree: base && commit ? githubHref(`${base}/tree/${commit}/.factory`) : null,
    commitHref: sha => base && sha && COMMIT.test(sha) ? githubHref(`${base}/commit/${sha}`) : null,
    repo: base ? githubHref(base) : null,
  }
}

/** The text a person pastes into their coding agent to change a setting: a pull request to `.factory/`, never merged by it. */
export function factoryPrompt(config: ConfigResponse | null): string {
  const repo = repoText(config?.controlRepo)
  return `Change <what you want> in .factory/factory.yaml of ${repo ?? 'my factory\'s control repo'} and open a PR. Don't merge it.`
}

export function appPrompt(config: ConfigResponse | null, app: string, listed: boolean): string {
  const repo = repoText(config?.controlRepo) ?? 'my factory\'s control repo'
  return listed
    ? `Change <what you want> for the ${app} app in .factory/ of ${repo} and open a PR. Don't merge it.`
    : `Add the ${app} app to .factory/factory.yaml of ${repo} and open a PR. Don't merge it.`
}

/* ---------- the operations read ---------- */

/** The operations read as the screen sees it: `not-served` is the factory without the action (a legacy tree, or an older factory). */
export type OpsState =
  | { state: 'loading' } | { state: 'failed' } | { state: 'unreachable' } | { state: 'not-served' }
  | { state: 'ok'; data: OperationsResponse; stale?: boolean }

/** An operations answer the screen can read: the four parts it shows have their shapes. Else null (shown as failed). */
export function toOperations(x: unknown): OperationsResponse | null {
  const o = obj(x)
  const now = obj(o?.operations), code = obj(o?.code), drift = obj(o?.drift)
  if (!o || !now || !code || !drift || !Array.isArray(o.restartNeeded) || !Array.isArray(drift.items)) return null
  return x as OperationsResponse
}

/* ---------- Factory settings: Running ---------- */

/** Paused or not, and why: the operations read's effective value first, else /v1/status, else /v1/config. */
export interface PauseFact { paused: boolean; reason: string | null; apps: string[] }

/**
 * Which pauses the applied code holds (resuming those opens a pull request), from the operations read only: `factory`
 * for the whole factory (`code.paused`, or the factory scope's code pause), `apps` for the apps (`code.pausedApps`, or
 * an app scope's code pause). An emergency pause is neither.
 */
export interface CodePause { factory: boolean; apps: string[] }

export function pauseInCode(ops: OpsState): CodePause {
  if (ops.state !== 'ok') return { factory: false, apps: [] }
  const code = obj(ops.data.code)
  const scopes = Array.isArray(ops.data.scopes) ? ops.data.scopes.map(obj).filter(s => s !== null) : []
  const factory = code?.paused === true || scopes.some(s => obj(s.scope)?.kind === 'factory' && s.codePaused === true)
  const apps = new Set(strings(code?.pausedApps) ?? [])
  for (const s of scopes) {
    const sc = obj(s.scope)
    if (sc?.kind === 'app' && typeof sc.app === 'string' && s.codePaused === true) apps.add(sc.app)
  }
  return { factory, apps: [...apps] }
}

export function pauseOf(ops: OpsState, status: { paused?: unknown; pauseReason?: unknown } | null, config: ConfigResponse | null): PauseFact | null {
  if (ops.state === 'ok' && typeof ops.data.operations?.paused === 'boolean') {
    const o = ops.data.operations
    return { paused: o.paused, reason: o.paused ? str(o.pauseReason) : null, apps: strings(o.pausedApps) ?? [] }
  }
  if (status && typeof status.paused === 'boolean') return { paused: status.paused, reason: status.paused ? str(status.pauseReason) : null, apps: [] }
  if (typeof config?.paused === 'boolean') return { paused: config.paused, reason: null, apps: [] }
  return null
}

/**
 * The daily run cap and today's count. `cap`: in force now (operations, else status, else config). `used`: today's
 * runs from /v1/status. `inCode`: whether the applied code sets it (null: not known without the operations read).
 */
export interface CapFact { cap: number | null; used: number | null; inCode: boolean | null }

export function capOf(ops: OpsState, dailyRuns: unknown, config: ConfigResponse | null): CapFact {
  const runs = obj(dailyRuns)
  const now = ops.state === 'ok' ? int(ops.data.operations?.dailyRunCap) : null
  const cap = now ?? int(runs?.cap) ?? int(config?.dailyRunCap)
  const inCode = ops.state === 'ok' && obj(ops.data.code) ? int(ops.data.code.dailyRunCap) !== null : null
  return { cap, used: int(runs?.used), inCode }
}

/** The share of the cap used, 0 to 100, for the bar; null with no cap. */
export const capShare = (c: CapFact): number | null =>
  c.cap === null || c.used === null ? null : c.cap === 0 ? 100 : Math.min(100, Math.round(c.used / c.cap * 100))

/**
 * /v1/config's budget: the budget when it has the fields the row shows; `uncounted` when the factory sends `budget: null`
 * (it counts no dollars: the seat route, no applied config, or no budget view); null when absent or malformed (not
 * reported: an older factory).
 */
export type BudgetFact = ConfigBudget | 'uncounted' | null

export function budgetOf(config: ConfigResponse | null): BudgetFact {
  if (config && 'budget' in config && config.budget === null) return 'uncounted'
  const b = obj(config?.budget)
  if (!b || typeof b.route !== 'string' || typeof b.monthCounted !== 'boolean' || int(b.monthSpentUsd) === null) return null
  if (b.monthlyBudgetUsd !== null && int(b.monthlyBudgetUsd) === null) return null
  return b as unknown as ConfigBudget
}

/** Dollars as the factory counts them: whole dollars, cents only under 10. */
export const usd = (n: number): string => n < 10 && n % 1 ? `$${n.toFixed(2)}` : `$${Math.round(n)}`

/** Dollars spent: rounded down, so a spend under the budget never reads as the budget. */
export const usdSpent = (n: number): string => n < 10 && n % 1 ? `$${(Math.floor(n * 100 + 1e-6) / 100).toFixed(2)}` : `$${Math.floor(n)}`

/** Restart-needed keys, or null when the operations read does not report them. */
export const restartOf = (ops: OpsState): string[] | null =>
  ops.state === 'ok' ? strings(ops.data.restartNeeded) : null

/** Drift items, or null when the operations read does not report them. */
export function driftOf(ops: OpsState): DriftItem[] | null {
  if (ops.state !== 'ok' || !Array.isArray(ops.data.drift?.items)) return null
  return ops.data.drift.items.filter(i => obj(i) && typeof i.check === 'string' && typeof i.reason === 'string')
}

/* ---------- Factory settings: Configuration ---------- */

/** The problems of the last refused commit, each with a link to its file at that commit when the path is a clean `.factory/` path. */
export interface Problem { file: string; line: number | null; message: string; rule: string; href: string | null }

export function problemsOf(config: ConfigResponse | null): Problem[] {
  const repo = repoOf(config?.controlRepo)
  const failed = typeof config?.lastFailedCommit === 'string' && COMMIT.test(config.lastFailedCommit) ? config.lastFailedCommit : null
  const list = Array.isArray(config?.problems) ? config.problems : []
  return list.flatMap(p => {
    const o = obj(p) as Partial<ConfigProblem> | null
    if (!o || typeof o.file !== 'string' || typeof o.message !== 'string') return []
    const clean = o.file.replace(/^\.\//, '')
    const href = clean.startsWith('.factory/') ? githubBlobHref(repo, failed, clean) : null
    return [{ file: o.file, line: int(o.line), message: o.message, rule: typeof o.rule === 'string' ? o.rule : '', href }]
  })
}

/** The core pack pin: `undefined` when the factory does not send it, null when no pack is pinned. */
export type PackFact = { ref: string; commit: string | null; hashed: boolean } | null | undefined

export function packOf(config: ConfigResponse | null): PackFact {
  if (!config || !('pack' in config) || config.pack === undefined) return undefined
  if (config.pack === null) return null
  const p = obj(config.pack)
  const ref = str(p?.ref)
  if (!p || !ref) return undefined
  return { ref, commit: typeof p.commit === 'string' && COMMIT.test(p.commit) ? p.commit : null, hashed: typeof p.contentHash === 'string' }
}

/* ---------- App settings ---------- */

/** One app's entry, field by field. `undefined`: the factory did not send the field (not set in code). */
export interface AppFacts {
  repo: string | null
  repoHref: string | null
  path: string | undefined
  /** null: the field is not in the answer (not reported). */
  triggers: string[] | null
  displayName: string | undefined
  color: string | undefined
  related: string[] | undefined
}

export function appFactsOf(entry: ConfigApp): AppFacts {
  const display = obj(entry.display)
  return {
    repo: repoText(entry.repo),
    repoHref: githubHref(entry.url),
    path: str(entry.path) ?? undefined,
    triggers: strings(entry.triggers),
    displayName: str(display?.name) ?? undefined,
    color: str(display?.color) ?? undefined,
    related: strings(entry.related) ?? undefined,
  }
}

/** The apps of the config, in its order, by name. */
export const configAppNames = (config: ConfigResponse | null): string[] =>
  Array.isArray(config?.apps) ? config.apps.flatMap(a => a && typeof a.name === 'string' ? [a.name] : []) : []
