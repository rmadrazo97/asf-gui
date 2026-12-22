// Security & access (#app/<name>/security): the factory's three access reads (/v1/access/people, /v1/access/checks,
// /v1/access/decisions), the console server's App secret states (/_console.json), and the fixed role table. Types are
// mirrored from docs/api/v1-schemas.json (src/api.test.ts checks the fixtures against it). Every code the factory sends
// is mapped to words here; no sentence comes from the factory. Nothing here changes anything: people change on GitHub,
// settings by pull request.
import { ACT_NEEDS, GITHUB_ROLES, roleAtLeast, type AppScopedAct, type ConsoleAct, type GitHubRole } from './access.ts'
import type { WhoamiRoles } from './api.ts'
import type { Fetch } from './useItemDetail.ts'

/* ---------- the three reads ---------- */

export interface AccessRepo { owner: string; name: string }

/** One app the reader holds a role on; `app` null: the control repo when it is not an app. */
export interface AccessApp {
  app: string | null
  repo: AccessRepo
  control: boolean
  state: 'ok' | 'unreadable'
  personal: boolean
}

export interface AccessPerson {
  login: string
  id: number
  name?: string
  roles: { app: string | null; role: GitHubRole }[]
}

/** POST /v1/access/people {}. Switch off: the owner only (`apps` and `people` empty). */
export interface AccessPeople {
  fromGitHub: boolean
  owner: { login: string; id: number }
  readAt: string | null
  apps: AccessApp[]
  people: AccessPerson[]
  hiddenApps: number
  more: boolean
}

export type DeviceFlow = 'on' | 'off' | 'not-known'
export type CallbackUse = 'console-local' | 'mcp-local' | 'console-served'

/** POST /v1/access/checks {}: codes and public IDs only. */
export interface AccessChecks {
  signIn: {
    clientId: string; kind: 'github-app' | 'oauth-app'; slug?: string; deviceFlow: DeviceFlow; checkedAt?: string
    callbacks: { url: string; use: CallbackUse }[]
  } | null
  reviewApp: { clientId: string; slug?: string; deviceFlow: DeviceFlow } | null
  mcp: { public: { url: string; clientId: string; tools: string[]; who: 'owner'; text: boolean; write: boolean } | null }
  github: 'ok' | 'not-answering'
  since?: string
}

export const DECISION_VERBS = [
  'accepted', 'adjusted', 'cancelled', 'answered', 'asked', 'retried', 'closed', 'stopped', 'paused', 'resumed', 'approved',
  'changes-requested', 'merged-on-approval', 'refused',
] as const
export type DecisionVerb = (typeof DECISION_VERBS)[number]
export const DECISION_DOORS = ['cli', 'console', 'chat', 'mcp', 'github'] as const
export type DecisionDoor = (typeof DECISION_DOORS)[number]
export const REFUSED_ACTIONS = [
  'accept', 'adjust', 'cancel', 'answer', 'retry', 'close', 'kill', 'approve', 'requestChanges', 'pause', 'resume', 'onboard', 'request',
] as const
export type RefusedAction = (typeof REFUSED_ACTIONS)[number]

/** One decision or refusal from the run log, newest first. `login` null: someone no list names now. */
export interface DecisionRow {
  at: string
  login: string | null
  verb: DecisionVerb
  key?: string
  app?: string
  role?: GitHubRole | 'owner'
  door: DecisionDoor
  refused?: { action: RefusedAction; rule: string }
}

/** POST /v1/access/decisions {}. `hidden`: rows on apps the reader has no role on; `unnamedRefusals`: refusals of nobody named. */
export interface AccessDecisions { rows: DecisionRow[]; hidden: number; unnamedRefusals: number }

/* ---------- reading them ---------- */

/**
 * One access read. `sign-in`: the console server or the factory wants a signed-in person (the switch is on and nobody
 * is signed in on this computer, or this is the remote console). `refused`: the factory's role gate said no (`rule`,
 * e.g. `role-none` with no role on the control repo). `down`: GitHub did not answer the role read (`role-unreadable`)
 * or the token check (503 `unavailable` with no rule). `off`: this factory does not serve the read (an older factory).
 * `failed`: anything else, also the console server not reading the switch (`access-switch`).
 */
export type AccessRead<T> =
  | { state: 'ok'; data: T }
  | { state: 'sign-in' }
  | { state: 'refused'; rule: string }
  | { state: 'down' }
  | { state: 'off' }
  | { state: 'failed' }

export type AccessPath = '/v1/access/people' | '/v1/access/checks' | '/v1/access/decisions'

const SIGN_IN_RULES = new Set(['sign-in-again', 'bad-token', 'remote'])

/** POST one access read with `{}`. Never throws. */
export async function readAccess<T>(path: AccessPath, f: Fetch, signal?: AbortSignal): Promise<AccessRead<T>> {
  try {
    const res = await f(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal })
    const json: unknown = await res.json().catch(() => null)
    if (res.ok) return json && typeof json === 'object' && !Array.isArray(json) ? { state: 'ok', data: json as T } : { state: 'failed' }
    const error = json && typeof json === 'object' && 'error' in json ? (json as { error?: { code?: unknown; rule?: unknown; message?: unknown } }).error : null
    const rule = typeof error?.rule === 'string' ? error.rule : null
    if (res.status === 404 && (!error || error.code !== 'refused')) return { state: 'off' }
    if (res.status === 403 && error?.code === 'forbidden' && rule === 'door') return { state: 'off' }
    if (rule === 'role-unreadable' || rule === 'level-unreadable') return { state: 'down' }
    // GitHub did not answer the person's token check (GET /user) or the role read in time: the factory sends 503
    // `unavailable` with no rule. Every other `unavailable` it sends names a rule.
    if (res.status === 503 && error?.code === 'unavailable' && !rule) return { state: 'down' }
    // The console server could not read the switch (`access-switch`): not a refusal, so the held lists stay.
    if (rule === 'access-switch') return { state: 'failed' }
    if (rule && SIGN_IN_RULES.has(rule)) return { state: 'sign-in' }
    if (res.status === 401) return { state: 'sign-in' }
    if (rule) return { state: 'refused', rule }
    return { state: 'failed' }
  } catch {
    return { state: 'failed' }
  }
}

/** The console server's codes for the two App client secrets it holds (GET /_console.json). */
export interface SecretStates { signInWeb: 'on' | 'off' | 'problem' | null; reviewSecret: 'ok' | 'missing' | 'problem' | null }

/** Reads GET /_console.json's `signIn.web` and `review.secret`; null where it does not say. Never throws. */
export async function readSecretStates(f: Fetch, signal?: AbortSignal): Promise<SecretStates> {
  const none: SecretStates = { signInWeb: null, reviewSecret: null }
  try {
    const res = await f('/_console.json', { signal })
    if (!res.ok) return none
    const o: unknown = await res.json()
    if (!o || typeof o !== 'object') return none
    const web = (o as { signIn?: { web?: unknown } }).signIn?.web
    const secret = (o as { review?: { secret?: unknown } }).review?.secret
    return {
      signInWeb: web === 'on' || web === 'off' || web === 'problem' ? web : null,
      reviewSecret: secret === 'ok' || secret === 'missing' || secret === 'problem' ? secret : null,
    }
  } catch {
    return none
  }
}

/* ---------- what each role may do ---------- */

/** One row of "What each role may do": the words, and the actions (by ACT_NEEDS entry or @asf/api action) it stands for. */
export interface RoleTableRow {
  id: string
  text: string
  sub?: string
  need: GitHubRole
  on: 'app' | 'factory'
  /** The @asf/api actions (with the input where ACTION_ROLES splits by input) whose need this row states. */
  actions: { action: string; input?: string; via?: 'orFactory' }[]
}

/**
 * The fixed table, weakest first per repo. Fixed in the factory's code (ACTION_ROLES), not a setting; src/api.test.ts
 * checks every row against the vendored roles table, so a changed need fails the build.
 */
export const ROLE_TABLE: readonly RoleTableRow[] = [
  { id: 'see', text: 'See an app’s work, runs and context', need: 'read', on: 'app',
    actions: [{ action: 'status' }, { action: 'needsYou' }, { action: 'history' }, { action: 'contextFiles' }, { action: 'contextFile' }] },
  { id: 'ask', text: 'Ask for work', need: 'triage', on: 'app', actions: [{ action: 'request' }] },
  { id: 'decide', text: 'Accept, adjust, answer, cancel, retry, close', need: 'write', on: 'app',
    actions: [{ action: 'accept' }, { action: 'adjust' }, { action: 'answer' }, { action: 'cancel' }, { action: 'retry' }, { action: 'close' }] },
  { id: 'review', text: 'Approve or request changes on a pull request', sub: 'It merges only if GitHub’s rules count the review.', need: 'write', on: 'app',
    actions: [{ action: 'approve' }, { action: 'requestChanges' }] },
  { id: 'stop-item', text: 'Stop one item', need: 'write', on: 'app', actions: [{ action: 'kill', input: 'key' }] },
  { id: 'app-run', text: 'Pause, resume or stop one app', need: 'maintain', on: 'app',
    actions: [{ action: 'resume', input: 'app' }, { action: 'kill', input: 'app' }] },
  { id: 'see-factory', text: 'See factory settings, pipeline, skills, agents', need: 'read', on: 'factory',
    actions: [{ action: 'config' }, { action: 'pipeline' }, { action: 'skills' }, { action: 'agents' }] },
  { id: 'propose', text: 'Propose a settings change (a pull request)', need: 'write', on: 'factory', actions: [{ action: 'settingsPropose' }] },
  { id: 'factory-run', text: 'Pause or resume the whole factory; machines', need: 'maintain', on: 'factory',
    actions: [{ action: 'pause' }, { action: 'resume', input: 'all' }, { action: 'machines' }] },
  { id: 'all', text: 'Stop everything, undo, take over', need: 'admin', on: 'factory',
    actions: [{ action: 'kill', input: 'all' }, { action: 'undo', via: 'orFactory' }, { action: 'takeover', via: 'orFactory' }] },
]

/** The person's role per app (`null` key: the control repo when it is not an app), from the people read. */
export type MyRoles = ReadonlyMap<string | null, GitHubRole>

/**
 * The person's own roles: whoami's `roles` when it sent them (the control repo's role for the control repo, each app's
 * for its app), else their row of the people list. Null: not known (no person, or neither says).
 */
export function myRoles(whoami: WhoamiRoles | undefined, people: AccessPeople | null, login: string | null): MyRoles | null {
  if (!whoami) return rolesOf(people, login)
  const m = new Map<string | null, GitHubRole>()
  if (whoami.factory) m.set(null, whoami.factory)
  for (const r of whoami.apps) m.set(r.app, r.role)
  return m
}

export function rolesOf(people: AccessPeople | null, login: string | null): MyRoles | null {
  if (!people || !login) return null
  const me = people.people.find(p => p.login.toLowerCase() === login.toLowerCase())
  return new Map((me?.roles ?? []).map(r => [r.app, r.role]))
}

/**
 * The People columns, one per repo. The factory lists the control repo (`app` null) and then every app, so when the
 * control repo is also an app's repo the two are one column: that app's, tagged as the control repo.
 */
export function peopleColumns(apps: readonly AccessApp[]): AccessApp[] {
  const ctrl = apps.find(a => a.app === null)
  const same = (a: AccessApp) => !!ctrl && a.repo.owner.toLowerCase() === ctrl.repo.owner.toLowerCase() && a.repo.name.toLowerCase() === ctrl.repo.name.toLowerCase()
  const host = ctrl ? apps.find(a => a.app !== null && same(a)) : undefined
  if (!ctrl || !host) return [...apps]
  return apps.filter(a => a !== ctrl).map(a => a === host
    ? { ...a, control: true, state: ctrl.state === 'unreadable' ? 'unreadable' : a.state }
    : a)
}

/** The control repo's entry of the people read, if it lists one. */
export const controlOf = (people: AccessPeople | null): AccessApp | null => people?.apps.find(a => a.control) ?? null

/** The "You" cell: for an app row the apps the role reaches (in the read's order), for a control-repo row yes or no. */
export function youCan(row: RoleTableRow, mine: MyRoles, apps: readonly AccessApp[]): { ok: boolean; apps: string[] } {
  if (row.on === 'factory') {
    const ctrl = apps.find(a => a.control)
    return { ok: roleAtLeast(ctrl ? mine.get(ctrl.app) ?? mine.get(null) : mine.get(null), row.need), apps: [] }
  }
  // An app's action is on apps only: a control repo that is not an app has none.
  const reach = apps.filter(a => a.app !== null && roleAtLeast(mine.get(a.app), row.need)).map(a => a.app as string)
  return { ok: reach.length > 0, apps: reach }
}

/* ---------- recent decisions in words ---------- */

const VERB: Record<DecisionVerb, string> = {
  accepted: 'accepted', adjusted: 'adjusted', cancelled: 'cancelled', answered: 'answered', asked: 'asked for',
  retried: 'retried', closed: 'closed', stopped: 'stopped', paused: 'paused', resumed: 'resumed', approved: 'approved',
  'changes-requested': 'requested changes on', 'merged-on-approval': 'approved', refused: 'refused',
}

const REFUSED_WORDS: Record<RefusedAction, string> = {
  accept: 'accept', adjust: 'adjust', cancel: 'cancel', answer: 'answer', retry: 'retry', close: 'close', kill: 'stop',
  approve: 'approve', requestChanges: 'request changes on', pause: 'pause', resume: 'resume', onboard: 'onboard an app',
  request: 'ask for work',
}

/** What the row says after the person's login: the verb, and what it was done to when that is not an item. */
export function decisionWords(r: DecisionRow): string {
  const item = !!r.key
  const scope = r.app ? 'the app' : 'the factory'
  if (r.verb === 'refused' && r.refused) {
    const w = REFUSED_WORDS[r.refused.action] ?? r.refused.action
    if (item) return w
    if (r.refused.action === 'kill') return r.app ? 'stop the app' : 'stop everything'
    if (r.refused.action === 'pause' || r.refused.action === 'resume') return `${w} ${scope}`
    return w
  }
  if (!item) {
    if (r.verb === 'paused' || r.verb === 'resumed') return `${VERB[r.verb]} ${scope}`
    if (r.verb === 'stopped') return r.app ? 'stopped the app' : 'stopped everything'
  }
  return VERB[r.verb] ?? r.verb
}

/** Where the row came from. A row with no door of the factory's is GitHub's: a review there, or a merge it counted. */
export function doorWords(r: DecisionRow): string {
  switch (r.door) {
    case 'cli': return 'CLI'
    case 'console': return 'console'
    case 'chat': return 'chat'
    case 'mcp': return 'MCP'
    default: return r.verb === 'approved' || r.verb === 'changes-requested' || r.verb === 'merged-on-approval' ? 'GitHub review' : 'GitHub'
  }
}

/** The need of a refused action, from ACT_NEEDS: for "needs maintain on owner/name". Null: no single need (onboard). */
export function refusedNeed(action: RefusedAction, app: string | undefined, hasKey: boolean): { role: GitHubRole; on: 'app' | 'factory' } | null {
  const pick = (k: ConsoleAct | AppScopedAct) => ({ role: ACT_NEEDS[k].role, on: ACT_NEEDS[k].on })
  switch (action) {
    case 'approve': case 'requestChanges': return { role: 'write', on: 'app' }
    case 'onboard': return null
    case 'kill': return hasKey ? pick('kill') : app ? pick('kill-app') : { role: 'admin', on: 'factory' }
    case 'resume': return pick(app ? 'resume-app' : 'resume')
    default: return pick(action)
  }
}

const RULE_WORDS: Record<string, string> = {
  'bad-token': 'the sign-in was not valid',
  'stale-version': 'the item had moved on',
  'sha-mismatch': 'the pull request had moved',
  expired: 'it had expired',
  'key-mismatch': 'the wrong item',
  door: 'not on this door',
  'unknown-app': 'no such app',
  'trigger-not-allowed': 'the app takes no such request',
  'config-invalid': 'the configuration is not valid',
  'door-off': 'that door is off',
  'bad-nonce': 'the page was out of date',
  'stale-proof': 'the page was out of date',
  'answers-incomplete': 'not every question was answered',
  'already-decided': 'someone had already decided',
  'not-waiting': 'it was not waiting on anyone',
  'not-requester': 'only the person who asked may do this',
  'note-unredacted': 'the note held a likely secret',
  'head-moved': 'the pull request had moved',
  'self-review': 'you cannot approve your own request',
  'review-token': 'the review sign-in did not match',
  'review-rejected': 'GitHub refused the review',
  'cross-app': 'it reaches another app',
  'not-a-member': 'not a collaborator on the repo',
  'level-unreadable': 'GitHub did not answer',
  paused: 'the factory is paused',
}

/**
 * Why a refusal: a role refusal (`not-owner`, `level-too-low`) names the role the action needs and the repo, when the
 * table and the repos say; with the switch off only the owner decides. Other rules have fixed words; an unknown one is
 * its code with spaces.
 */
export function refusalWords(r: DecisionRow, fromGitHub: boolean, repoOf: (app: string | null) => string | null): string {
  const rule = r.refused?.rule ?? ''
  if (rule === 'not-owner' || rule === 'level-too-low') {
    if (!fromGitHub && rule === 'not-owner') return 'only the owner decides'
    const need = r.refused ? refusedNeed(r.refused.action, r.app, !!r.key) : null
    if (need) {
      const repo = need.on === 'factory' ? repoOf(null) : r.app ? repoOf(r.app) : null
      return repo ? `needs ${need.role} on ${repo}` : `needs ${need.role}`
    }
    return 'their role does not allow it'
  }
  return RULE_WORDS[rule] ?? rule.replace(/-/g, ' ')
}

/** Initials for the round badge: two words' first letters, else the login's first two. */
export function initials(name: string | null | undefined, login: string | null): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (words.length >= 2) return (words[0][0] + words[words.length - 1][0]).toUpperCase()
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return (login ?? '?').replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || '?'
}

/** "owner/name". */
export const ownerName = (r: AccessRepo): string => `${r.owner}/${r.name}`

/** What a callback URL is for. */
export const CALLBACK_USE: Record<CallbackUse, string> = {
  'console-local': 'the console on this computer, any port',
  'mcp-local': 'agents on this computer (MCP)',
  'console-served': 'the served console',
}

/** The role chip's class: green for write and above, blue for read and triage. */
export const roleTone = (r: GitHubRole | 'owner'): 'strong' | 'weak' =>
  r === 'owner' || GITHUB_ROLES.indexOf(r) >= GITHUB_ROLES.indexOf('write') ? 'strong' : 'weak'

/** "14:05", local time; null when the time is not readable. */
export function clock(iso: string | null | undefined): string | null {
  if (!iso) return null
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return null
  const d = new Date(t)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** The switch's key in `.factory/factory.yaml`. */
export const SWITCH_KEY = 'x-asf.policy.access.fromGitHub'

/** The prompt to copy: turn the switch on, or change what the screen shows, by pull request. */
export function securityPrompt(on: boolean, ctrl: string | null): string {
  const repo = ctrl ?? "the factory's control repo"
  return on
    ? `Change <what you want> in .factory/ of ${repo} (x-asf.policy.access in factory.yaml, remoteMcp in policies/local.yaml) and open a PR. Don't merge it.`
    : `Turn on GitHub roles: set ${SWITCH_KEY}: true in .factory/factory.yaml of ${repo} and open a PR. Don't merge it.`
}
