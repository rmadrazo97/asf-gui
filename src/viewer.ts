// Who is looking, and what they may do here (PRD §4.6). Built from the console server's session, its whoami answer and
// whether this page is view only (src/remote.ts); `why` says why an action is not offered. The factory enforces every level itself: the console hides a
// button only so that nobody presses one that will be refused, and always says why, with the command to copy instead.
import { lacks, needText, type Access, type RoleNeed } from './access.ts'
import type { Level, WhoamiRoles } from './api.ts'
import type { Need } from './data.ts'
import type { ConsoleSession, ConsoleWhoami } from './decide.ts'

/** The owner's four decisions. */
export type DecideAct = 'accept' | 'adjust' | 'cancel' | 'answer'
/** The run control the console sends. */
export type RunAct = 'retry' | 'close' | 'kill'
export type Action = DecideAct | RunAct

export const DECIDE_ACTS: readonly DecideAct[] = ['accept', 'adjust', 'cancel', 'answer']
export const isDecideAct = (a: Action): a is DecideAct => (DECIDE_ACTS as readonly string[]).includes(a)

export type Viewer =
  /**
   * View only on the remote (Cloudflare) address: deciding there is off, or (`notOwner`) the last GitHub sign-in in this
   * browser was not the factory's owner. A person at the remote address who may sign in there is any other kind.
   */
  | { kind: 'remote'; notOwner?: true }
  /** The session or whoami has not answered yet. */
  | { kind: 'checking' }
  /** The console server says acting here is off; `reason` is the line shown. */
  | { kind: 'off'; reason: string }
  | { kind: 'signed-out' }
  /** whoami failed or was unavailable. */
  | { kind: 'unknown' }
  /** Signed in, but the factory refused whoami (not on the people list): its message. */
  | { kind: 'no-access'; message: string }
  /** The factory has no whoami yet (404, or its door refused it); `decisions` is the session's. */
  | { kind: 'old-factory'; decisions: 'on' | 'off' }
  | {
    kind: 'signed-in'; login: string | null; level: Level | null; owner: boolean; canDecide: boolean; canAct: boolean
    /** Whether the factory takes the four decisions from the console (the session's `decisions`). */
    decisions: 'on' | 'off'
    /** The end of the sign-in window a decision needs, when the factory sent one. */
    freshUntil: string | null
    /**
     * The person's GitHub roles (src/access.ts). Never set today: whoami carries `roles` only while access.fromGitHub
     * is on, and the console does not read them yet, so every check below stays as it was.
     */
    access?: Access
    /**
     * whoami's `roles` as sent (only while access.fromGitHub is on), for Security & access's banner and "You" column
     * only. Nothing gates on it: the console's buttons read `access`, which stays unset.
     */
    githubRoles?: WhoamiRoles
  }

/** What each OffCode means here; the console server's own reason is the fallback. */
const OFF: Record<string, string> = {
  'no-console-key': 'Acting here is off: the console has no console key',
  'no-sign-in': 'Acting here is off: the factory has no console sign-in',
  unavailable: 'Acting here is off: the factory config could not be read',
  'door-closed': 'Decisions are off on the console',
}

/**
 * The viewer, top to bottom: `viewOnly` (the remote address with deciding off) → read-only; session off → the reason from
 * its OffCode; signed out → sign in (whoami's level is ignored), or view only when the last sign-in was not the owner;
 * signed in → whoami's flags.
 */
export function toViewer(session: ConsoleSession | null | undefined, whoami: ConsoleWhoami | null | undefined, viewOnly: boolean): Viewer {
  if (viewOnly) return { kind: 'remote' }
  if (!session) return { kind: 'checking' }
  if (session.decide === 'off') {
    if (session.code === 'remote') return { kind: 'remote' }
    return { kind: 'off', reason: (session.code && OFF[session.code]) ?? (session.reason ? `Acting here is off: ${session.reason}` : 'Acting here is off') }
  }
  if (session.decide === 'signed-out') return session.code === 'not-owner' ? { kind: 'remote', notOwner: true } : { kind: 'signed-out' }
  if (!whoami) return { kind: 'checking' }
  switch (whoami.viewer) {
    // Signed out at the remote address: the sign-in this session named is gone.
    case 'remote': return { kind: 'signed-out' }
    case 'unknown': return { kind: 'unknown' }
    case 'old-factory': return { kind: 'old-factory', decisions: session.decisions === 'off' ? 'off' : 'on' }
    case 'no-access': return { kind: 'no-access', message: whoami.message }
    case 'signed-out': return { kind: 'signed-out' }
    case 'signed-in': {
      const w = whoami.whoami
      return {
        kind: 'signed-in', login: w.login, level: w.level, owner: w.owner, canDecide: w.canDecide, canAct: w.canAct,
        decisions: session.decisions === 'off' ? 'off' : 'on', freshUntil: w.signInFreshUntil ?? null,
        ...(w.roles ? { githubRoles: w.roles } : {}),
      }
    }
  }
}

/**
 * Why an action is not offered: the line shown, and whether signing in (again) would help. `need`: the GitHub role the
 * person lacks (only when roles are known), shown as a disabled button that says "Needs write on owner/name".
 */
export interface Why { text: string; signIn?: true; need?: RoleNeed }

/** A role the signed-in person lacks for `act` on `repo`, as a Why; null when roles are not known or allow it. */
function roleWhy(act: Parameters<typeof lacks>[0], v: Viewer, repo: string | null | undefined): Why | null {
  if (v.kind !== 'signed-in' || !v.access) return null
  const need = lacks(act, v.access, repo)
  return need ? { text: needText(need), need } : null
}

/** Why a person who is not the owner stays view only on the remote address. */
export const OWNER_ONLY = "only the factory's owner can decide"

/** The level that lets a person retry, close and kill, in words. */
const LEVEL_WORDS: Record<Level, string> = { ship: 'Ship', build: 'Build', propose: 'Propose' }

/**
 * Null when the viewer may do `action` here; else why not. Gates on the sign-in, `canDecide`, `canAct`, the session and
 * view only; `level` and `owner` only choose the words.
 */
export function why(action: Action, v: Viewer, now: number = Date.now(), repo?: string | null): Why | null {
  const decide = isDecideAct(action)
  switch (v.kind) {
    case 'remote': return { text: v.notOwner ? `View only on the remote address: ${OWNER_ONLY}` : 'View only on the remote address' }
    case 'checking': return { text: 'Checking your access…' }
    case 'off': return { text: v.reason }
    case 'signed-out': return { text: 'Sign in to act', signIn: true }
    case 'unknown': return { text: 'Could not check your access' }
    case 'no-access': return { text: v.message || 'The factory does not know you' }
    // An older factory decides as before (unless the console door is closed); its run control is commands only.
    case 'old-factory':
      if (!decide) return { text: 'Needs a newer factory' }
      return v.decisions === 'off' ? { text: 'Decisions are off on the console' } : null
    case 'signed-in': break
  }
  // Roles known (never today): the role on the item's app repo comes first, then the factory's own flags as before.
  const role = roleWhy(action, v, repo)
  if (role) return role
  if (!decide) {
    if (v.canAct) return null
    return { text: v.level === 'build' || v.level === 'ship' ? `Your ${LEVEL_WORDS[v.level]} level does not allow this` : 'Needs Build level' }
  }
  const until = v.freshUntil ? Date.parse(v.freshUntil) : Number.NaN
  const stale = !Number.isNaN(until) && until <= now
  if (v.canDecide && v.decisions === 'on' && !stale) return null
  if (!v.owner) return { text: 'Only the owner decides this' }
  if (v.decisions === 'off') return { text: 'Decisions are off on the console' }
  // The pane's Sign out is the way to a new sign-in.
  if (stale) return { text: 'Sign out, then sign in again to decide', signIn: true }
  // The owner, the door open, a fresh sign-in, and still the factory says no: its door list leaves the console out.
  return { text: 'Decisions are off on the console' }
}

/**
 * Whether the cards for these needs-you rows show a decision panel here (so the pane leaves out its read-only copies).
 * `repo`: the item's own app repo (itemRepo), the same one its cards check, so the pane and the cards never disagree.
 */
export function decidesHere(needs: readonly Pick<Need, 'kind'>[], v: Viewer, now: number = Date.now(), repo?: string | null): boolean {
  return needs.some(n => ((n.kind === 'brief' || n.kind === 'raised') && !why('accept', v, now, repo)) || (n.kind === 'question' && !why('answer', v, now, repo)))
}

/**
 * The repo of one item's app, for its role checks: the first of its needs-you rows that names an app, else the item's
 * own app, through the config's lookup. Null when neither names one or the config does not say.
 */
export function itemRepo(needs: readonly Pick<Need, 'app'>[], item: { app?: string | null } | null | undefined, repoOf: (app: string) => string | null): string | null {
  const app = needs.find(n => n.app)?.app ?? item?.app ?? null
  return app ? repoOf(app) : null
}

/**
 * Null when the viewer may send a new request here; else why not. Signed in is enough on the console's side: the
 * factory checks who may request (the configured owner, at a level once a config is applied) and its refusal is shown
 * as sent. Every other viewer gets the same words as run control.
 */
export function whyRequest(v: Viewer, now: number = Date.now(), repo?: string | null): Why | null {
  return v.kind === 'signed-in' ? roleWhy('request', v, repo) : why('kill', v, now)
}

/**
 * Pause and resume are run control: Build level or above (`canAct`), as kill is. With roles known, they need maintain
 * on the control repo, and no app role: once that passes, only the factory's own flags count (kill's app-role check
 * would fail closed with no app repo).
 */
export const whyPause = (v: Viewer, now: number = Date.now()): Why | null =>
  roleWhy('pause', v, null) ?? why('kill', v.kind === 'signed-in' ? { ...v, access: undefined } : v, now)
