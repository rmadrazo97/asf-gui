// GitHub roles in the console (github-signin §5.5, plan item 17). GitHub is the only list of people: a person's role on
// an app is their role on that app's GitHub repo, and the control repo's role governs the factory-wide actions (pause,
// resume). The table mirrors @asf/api's ACTION_ROLES for the actions the console sends.
//
// The factory's whoami carries `roles` (WhoamiView.roles) only while `access.fromGitHub` is on. The console does not
// read them yet: `Viewer.access` is never set, so nothing here changes what anyone sees and the owner's console stays
// exactly as before. `src/api.test.ts` checks ACT_NEEDS against the vendored ACTION_ROLES. The console never reads a role
// from GitHub itself (the person's token is never used to grant power, §5.4).
import { createContext, useContext } from 'react'

/** GitHub's repository roles, weakest first (@asf/api GITHUB_ROLES). No access at all is `null`, never a role. */
export const GITHUB_ROLES = ['read', 'triage', 'write', 'maintain', 'admin'] as const
export type GitHubRole = (typeof GITHUB_ROLES)[number]

/** True when `held` reaches `needed`; `null` (no access) holds nothing. */
export function roleAtLeast(held: GitHubRole | null | undefined, needed: GitHubRole): boolean {
  return !!held && GITHUB_ROLES.indexOf(held) >= GITHUB_ROLES.indexOf(needed)
}

/** The actions the console offers. */
export type ConsoleAct = 'accept' | 'adjust' | 'cancel' | 'answer' | 'retry' | 'close' | 'kill' | 'request' | 'pause' | 'resume'

/**
 * What each console action needs, and on whose repo: `app` is the item's app's repo, `factory` the control repo.
 * Deciding and run control on one item need write; asking for work needs triage; pause and resume of the whole factory
 * need maintain on the control repo (@asf/api roleNeedFor: `kill {key}` is write, `resume {}` is factory maintain,
 * `resume {app}` and `kill {app}` are the app's maintain).
 */
/**
 * The same two actions with another input, which the console does not send (no button): `resume {app}` and `kill {app}`,
 * one app's. Modelled for Security & access's table: maintain on the app's repo, or on the control repo for resume and
 * admin there for kill (`orFactory`).
 */
export type AppScopedAct = 'resume-app' | 'kill-app'

/** What one action needs: the role, on which repo, and the control repo's role that also allows it. */
export interface ActNeed { role: GitHubRole; on: 'app' | 'factory'; orFactory?: GitHubRole }

export const ACT_NEEDS: Readonly<Record<ConsoleAct | AppScopedAct, ActNeed>> = {
  accept: { role: 'write', on: 'app' },
  adjust: { role: 'write', on: 'app' },
  cancel: { role: 'write', on: 'app' },
  answer: { role: 'write', on: 'app' },
  retry: { role: 'write', on: 'app' },
  close: { role: 'write', on: 'app' },
  kill: { role: 'write', on: 'app' },
  request: { role: 'triage', on: 'app' },
  pause: { role: 'maintain', on: 'factory' },
  resume: { role: 'maintain', on: 'factory' },
  'resume-app': { role: 'maintain', on: 'app', orFactory: 'maintain' },
  'kill-app': { role: 'maintain', on: 'app', orFactory: 'admin' },
}

/**
 * The person's roles, as the factory read them from GitHub: by repo ("owner/name"; compared without letter case) and
 * the control repo's name. A repo missing from `roles` is no access.
 */
export interface Access {
  roles: Readonly<Record<string, GitHubRole | null>>
  controlRepo: string
}

/** The role held on one repo; null: no access, or the repo is not known. */
export function roleOn(access: Access, repo: string | null | undefined): GitHubRole | null {
  if (!repo) return null
  const want = repo.toLowerCase()
  for (const [r, role] of Object.entries(access.roles)) if (r.toLowerCase() === want) return role
  return null
}

/** What an action lacks: the role it needs and the repo, for "Needs write on owner/name". */
export interface RoleNeed { role: GitHubRole; repo: string | null }

/** The words for a missing role. An unknown repo still names the role, and fails closed. */
export const needText = (n: RoleNeed): string => `Needs ${n.role} on ${n.repo ?? "this app's repo"}`

/**
 * Null when the roles allow `act`; else the role it needs and where. `repo` is the item's app's repo (null when the
 * config does not say: then nothing app-scoped is allowed).
 */
export function lacks(act: ConsoleAct, access: Access, repo: string | null | undefined): RoleNeed | null {
  const need = ACT_NEEDS[act]
  const where = need.on === 'factory' ? access.controlRepo : repo ?? null
  return roleAtLeast(roleOn(access, where), need.role) ? null : { role: need.role, repo: where }
}

/** What each role lets a person do here, for Your access. */
export const ROLE_SAYS: Readonly<Record<GitHubRole | 'none', string>> = {
  admin: 'everything, including undo and takeover',
  maintain: 'decide, and pause or resume the app',
  write: 'decide: accept, request, retry, stop',
  triage: 'see the work and ask for work',
  read: 'see the work',
  none: 'nothing here',
}

/**
 * The repo of the item an action is on, for its role check: the card that holds the action provides it. Absent, the
 * check has no repo and fails closed (only while roles are known).
 */
export const ItemRepoContext = createContext<string | null>(null)
export const useItemRepo = (): string | null => useContext(ItemRepoContext)
