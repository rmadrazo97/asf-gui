// The browser side of deciding and acting in the console on this computer. Every call goes to the console's
// own server (/_console/...), which holds the GitHub token, the keys and the nonce: the browser sends only
// what the person typed, the version and sha256 of the plan it showed and the digest of the questions it
// showed. See server/decide.ts.
import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  CloseInput, CloseOutput, ItemBrief, KillInput, KillOutput, PauseInput, PauseOutput, RequestInput, RequestOutput, ResumeInput,
  ResumeOutput, RetryInput, RetryOutput, RunQuestion, WhoamiView,
} from './api.ts'
import { REFRESH_MS } from './live.ts'
import type { Fetch } from './useItemDetail.ts'

/**
 * What the console server says about deciding here. `code` tells why it is off. `decisions` says whether the
 * factory takes the four decisions from the console (its decisionDoors); sign-in and run control work without.
 */
export interface ConsoleSession {
  decide: 'off' | 'signed-out' | 'signed-in'
  decisions?: 'on' | 'off'
  /** Why it is off; or, signed out, `not-owner`: the last sign-in in this browser was not the factory's owner (remote address). */
  code?: string
  reason?: string
  expiresAt?: string
  /**
   * `web`: this console offers GitHub's web sign-in (one click; the console server holds the sign-in App's secret and
   * was opened at 127.0.0.1:<port>). Absent: the device sign-in, as before.
   */
  signIn?: 'web'
}

export const SESSION_OFF: ConsoleSession = { decide: 'off' }

/** The plan a decision was made on: its version and sha256 as shown. */
export interface SeenPlan { version: number; sha256: string }
/** The questions an answer was made on: the run's id and `questionsDigest` of the questions as shown. */
export interface SeenQuestions { runId: string; questionsSha256: string }
/**
 * What a decision was made on; `answer` alone may carry the questions too. Send the plan pair whenever the item
 * has a brief: the server compares it first, and a missing plan on an item with a brief is 409 `plan changed`.
 */
export type Seen = SeenPlan | SeenQuestions | (SeenPlan & SeenQuestions)

export type DecideAction = 'answer' | 'accept' | 'adjust' | 'cancel'
export const CANCEL_REASONS = ['wrong', 'not-worth-it', 'duplicate', 'later'] as const
export type CancelReason = (typeof CANCEL_REASONS)[number]

export type AnswerPart = { n: number; text: string } | { n: number; recommended: true }

/** How long an action waits for its answer: longer than the console server's own reads and send together. */
export const ACT_TIMEOUT_MS = 60_000

/**
 * A redirect is never followed: the console server sends none, so one is Cloudflare's, to its sign-in page, sent in place of
 * passing the request on (`outcome` reads it as `unsent`).
 */
const post = (f: Fetch, url: string, body: unknown, limitMs?: number) =>
  f(url, { redirect: 'manual', ...(limitMs ? { signal: AbortSignal.timeout(limitMs) } : {}), method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' })

/** Reads the session; anything unreadable counts as off, so the panel stays as it is. */
export async function fetchSession(f: Fetch): Promise<ConsoleSession> {
  try {
    const r = await f('/_console/session', { credentials: 'same-origin' })
    if (!r.ok) return SESSION_OFF
    const b: unknown = await r.json()
    if (!b || typeof b !== 'object') return SESSION_OFF
    const o = b as Record<string, unknown>
    if (o.decide !== 'off' && o.decide !== 'signed-out' && o.decide !== 'signed-in') return SESSION_OFF
    return {
      decide: o.decide,
      ...(o.decisions === 'on' || o.decisions === 'off' ? { decisions: o.decisions } : {}),
      ...(typeof o.code === 'string' ? { code: o.code } : {}),
      ...(typeof o.reason === 'string' ? { reason: o.reason } : {}),
      ...(typeof o.expiresAt === 'string' ? { expiresAt: o.expiresAt } : {}),
      ...(o.signIn === 'web' ? { signIn: 'web' as const } : {}),
    }
  } catch {
    return SESSION_OFF
  }
}

/**
 * The message to show for a failed call, unchanged: the factory's refusal `{error: {code, message, rule}}`
 * gives `error.message`; the console server's own `{error: "..."}` gives that string; else a top-level
 * `message`, else the raw body text, else the HTTP status.
 */
export function failureMessage(text: string, status: number): string {
  try {
    const b: unknown = JSON.parse(text)
    if (b && typeof b === 'object') {
      const o = b as Record<string, unknown>
      const e = o.error
      if (e && typeof e === 'object' && typeof (e as Record<string, unknown>).message === 'string' && (e as Record<string, unknown>).message) {
        return (e as Record<string, unknown>).message as string
      }
      if (typeof e === 'string' && e) return e
      if (typeof o.message === 'string' && o.message) return o.message
    }
  } catch { /* not JSON: the raw text */ }
  return text || `HTTP ${status}`
}

/**
 * A 409 carries the live plan (`plan changed`, `brief`) or the live questions (`questions changed`, `runId`
 * and `questions`), so the panel can show what changed while the person looked.
 */
export type Outcome<T> = { ok: true; body: T } | {
  ok: false; status: number; message: string; brief?: ItemBrief | null; runId?: string | null; questions?: RunQuestion[]
  /** The factory refusal's `error.rule`, a code (`design-html-script`), when it sent one. */
  rule?: string
  /** The server ended the sign-in with this refusal (a 401, or a 403 `not-owner`): read the session again. */
  ended?: true
  /** Cloudflare's own sign-in ended, so this answer is its sign-in page: the action was probably not sent. */
  unsent?: true
  /** The answer was lost (a dropped connection, a timeout, one nobody can read), so the action may have been taken. */
  maybe?: true
}

/** The words of a 403 `not-owner`: the factory no longer names this person its owner, so the remote sign-in ended. */
export const NOT_OWNER_ENDED = "Nothing was done: only the factory's owner can decide here, so your sign-in ended."
/** The words of a success nobody can read (a login page in between, a cut answer): never shown as done. */
export const UNREADABLE = 'The answer could not be read, so check where this stands before you try again.'
/** The words when Cloudflare answered with its sign-in page. Probably: a browser can send a request again by itself, and this can be the answer to the second one. */
export const ACCESS_ENDED = 'This was probably not sent: your sign-in to this address ended. Reload the page to sign in again, then check before you send it again.'

/** Whether a refusal is the console server's own `not-owner` (its top-level `code`, never the factory's rule). */
function notOwner(status: number, text: string): boolean {
  if (status !== 403) return false
  try { return (JSON.parse(text) as { code?: unknown } | null)?.code === 'not-owner' } catch { return false }
}

/**
 * Whether an error says the answer was lost on the way: a gateway's own page or time-out, or the console server's 502 with
 * a code of its own (it sent the action, and no answer came back). Its 502 with no code, and any 503, are as they were.
 */
function answerLost(status: number, text: string): boolean {
  if (status < 500 || status === 503) return false
  if (status === 504 || status >= 520) return true
  try { return status === 502 && typeof (JSON.parse(text) as { code?: unknown } | null)?.code === 'string' } catch { return true }
}

/** A refusal's `error.rule` when it is a plain code; null otherwise. */
export function failureRule(text: string): string | null {
  try {
    const e = (JSON.parse(text) as { error?: { rule?: unknown } } | null)?.error
    const rule = e && typeof e === 'object' ? e.rule : null
    return typeof rule === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(rule) ? rule : null
  } catch {
    return null
  }
}

/**
 * The factory could not do it now (its `unavailable` is HTTP 503, for example GitHub down), or nothing answered (the
 * console server's 502, a timeout, no answer at all): the message is shown with the CLI command, which may work from
 * the terminal.
 */
export const unavailable = (r: { status: number; unsent?: true }): boolean => (r.status === 0 && !r.unsent) || r.status === 502 || r.status === 503 || r.status === 504

async function outcome<T>(r: Promise<Response>): Promise<Outcome<T>> {
  let res: Response
  try {
    res = await r
  } catch {
    return { ok: false, status: 0, message: 'the console server did not answer', maybe: true }
  }
  if (res.type === 'opaqueredirect') return { ok: false, status: 0, message: ACCESS_ENDED, unsent: true }
  // A body cut on the way reads as empty, so as an answer nobody can read.
  const text = await res.text().catch(() => '')
  if (res.ok) {
    try { return { ok: true, body: JSON.parse(text) as T } } catch { return { ok: false, status: 0, message: UNREADABLE, maybe: true } }
  }
  const out: Outcome<T> = { ok: false, status: res.status, message: failureMessage(text, res.status) }
  const rule = failureRule(text)
  if (rule) out.rule = rule
  if (answerLost(res.status, text)) out.maybe = true
  if (res.status === 401) out.ended = true
  if (notOwner(res.status, text)) { out.ended = true; out.message = NOT_OWNER_ENDED }
  if (res.status === 409) {
    try {
      const b = JSON.parse(text) as { brief?: unknown; runId?: unknown; questions?: unknown }
      if (b.brief && typeof b.brief === 'object') out.brief = b.brief as ItemBrief
      if (Array.isArray(b.questions)) {
        out.questions = b.questions as RunQuestion[]
        out.runId = typeof b.runId === 'string' ? b.runId : null
      }
    } catch { /* no new plan to show */ }
  }
  return out
}

export interface DeviceCode { userCode: string; verificationUri: string; expiresAt: string; interval: number }
export const startSignIn = (f: Fetch) => outcome<DeviceCode>(post(f, '/_console/signin/start', {}))
export const pollSignIn = (f: Fetch) => outcome<{ state: 'pending' | 'signed-in' | 'expired' | 'denied'; expiresAt?: string }>(post(f, '/_console/signin/poll', {}))
export const signOut = (f: Fetch) => outcome<unknown>(post(f, '/_console/signout', {}))

/** The only address a web sign-in may send the browser to: GitHub's own authorize page. */
export const GITHUB_AUTHORIZE = 'https://github.com/login/oauth/authorize?'

/** Where to come back after GitHub: this page's path and hash (the console server keeps a same-origin path only). */
interface Here { pathname: string; search: string; hash: string }
/** The browser's address; read through globalThis, as this file is also type-checked without the DOM. */
const browser = () => (globalThis as { location?: Here & { assign: (url: string) => void; reload: () => void } }).location

export const returnHere = (loc: Here | undefined = browser()): string => {
  if (!loc) return '/'
  const p = `${loc.pathname}${loc.search}${loc.hash}`
  return p.startsWith('/') && !p.startsWith('//') && p.length <= 512 && !/[\\\s]/.test(p) ? p : '/'
}

/**
 * Starts GitHub's web sign-in: the console server keeps the state and the PKCE verifier and answers GitHub's authorize
 * URL, which is checked to be GitHub's before the browser goes there.
 */
export async function startWebSignIn(f: Fetch, returnTo: string): Promise<Outcome<{ authorizeUrl: string }>> {
  const r = await outcome<{ authorizeUrl?: unknown }>(post(f, '/_console/signin/web', { returnTo }))
  if (!r.ok) return r
  const url = r.body.authorizeUrl
  if (typeof url !== 'string' || !url.startsWith(GITHUB_AUTHORIZE)) return { ok: false, status: 0, message: 'GitHub sent an unexpected address.' }
  return { ok: true, body: { authorizeUrl: url } }
}

/** Sends one decision with the plan (and, for `answer`, the questions) it was made on. The server adds the sign-in proof. */
export const sendDecision = (f: Fetch, action: DecideAction, input: Record<string, unknown>, seen: Seen | null) =>
  outcome<Record<string, unknown>>(post(f, '/_console/decide', { action, input, seen }, ACT_TIMEOUT_MS))

/** Run control the console sends, one item at a time: `kill` is `{key}` only, `close` needs a reason. */
export interface ActInputs { retry: RetryInput; kill: KillInput; close: CloseInput }
export interface ActOutputs { retry: RetryOutput; kill: KillOutput; close: CloseOutput }
export type ActAction = keyof ActInputs

/** Sends one run control action. The server adds the person's GitHub token; the factory checks their level. */
export const sendAct = <A extends ActAction>(f: Fetch, action: A, input: ActInputs[A]) =>
  outcome<ActOutputs[A]>(post(f, '/_console/act', { action, input }, ACT_TIMEOUT_MS))

/** What the console sends through `act` for the whole factory or a new item (not run control on one item). */
export interface FactoryActInputs { request: RequestInput; pause: PauseInput; resume: ResumeInput }
export interface FactoryActOutputs { request: RequestOutput; pause: PauseOutput; resume: ResumeOutput }
export type FactoryAction = keyof FactoryActInputs

/**
 * Sends a new request, pause or resume. The server adds the person's GitHub token; the factory checks who may. A
 * request is not idempotent: it is sent once and never retried here.
 */
export const sendFactoryAct = <A extends FactoryAction>(f: Fetch, action: A, input: FactoryActInputs[A]) =>
  outcome<FactoryActOutputs[A]>(post(f, '/_console/act', { action, input }, ACT_TIMEOUT_MS))

/** The longest request text the factory takes (STEP_LIMITS.requestText in @asf/api; REQUEST_TEXT_MAX in server/decide.ts). */
export const REQUEST_TEXT_MAX = 8000

/** Why a request text cannot be sent, or null. The text is sent trimmed; the factory takes 1 to 8000 characters. */
export function requestProblem(text: string): string | null {
  const t = text.trim()
  if (!t) return 'Write what should change.'
  if (t.length > REQUEST_TEXT_MAX) return `Too long: ${t.length} of ${REQUEST_TEXT_MAX} characters.`
  return null
}

/**
 * Who the person here is, from POST /_console/whoami. `signed-in` and `signed-out` carry the factory's
 * WhoamiView (signed out, its flags are the console key's, not a person's); `no-access` the factory's
 * message; `unknown` when it could not be read; `old-factory` when the factory has no whoami yet.
 */
export type ConsoleWhoami =
  | { viewer: 'signed-in' | 'signed-out'; whoami: WhoamiView }
  | { viewer: 'signed-out' }
  | { viewer: 'remote' }
  | { viewer: 'no-access'; message: string }
  | { viewer: 'unknown' }
  | { viewer: 'old-factory' }

export const WHOAMI_UNKNOWN: ConsoleWhoami = { viewer: 'unknown' }

const isWhoamiView = (w: unknown): w is WhoamiView => {
  if (!w || typeof w !== 'object') return false
  const o = w as Record<string, unknown>
  return (o.login === null || typeof o.login === 'string') && (o.level === null || typeof o.level === 'string')
    && typeof o.owner === 'boolean' && typeof o.canDecide === 'boolean' && typeof o.canAct === 'boolean' && Array.isArray(o.decisionDoors)
}

/** Reads whoami; anything unreadable is `unknown`. */
export async function fetchWhoami(f: Fetch): Promise<ConsoleWhoami> {
  try {
    const r = await post(f, '/_console/whoami', {})
    if (!r.ok) return WHOAMI_UNKNOWN
    const b: unknown = await r.json()
    if (!b || typeof b !== 'object') return WHOAMI_UNKNOWN
    const o = b as Record<string, unknown>
    switch (o.viewer) {
      case 'signed-in':
        return isWhoamiView(o.whoami) ? { viewer: 'signed-in', whoami: o.whoami } : WHOAMI_UNKNOWN
      case 'signed-out':
        if (o.whoami === undefined) return { viewer: 'signed-out' }
        return isWhoamiView(o.whoami) ? { viewer: 'signed-out', whoami: o.whoami } : WHOAMI_UNKNOWN
      case 'no-access':
        return { viewer: 'no-access', message: typeof o.message === 'string' ? o.message : '' }
      case 'remote':
      case 'old-factory':
        return { viewer: o.viewer }
      default:
        return WHOAMI_UNKNOWN
    }
  } catch {
    return WHOAMI_UNKNOWN
  }
}

/**
 * Async (Web Crypto). The sha256 (hex) of a run's questions as shown: the JSON array of their texts, in order. The console
 * server compares it with the live questions before an answer (server/decide.ts questionsSha256).
 */
export async function questionsDigest(questions: readonly Pick<RunQuestion, 'text'>[]): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(questions.map(q => q.text)))
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(hash, b => b.toString(16).padStart(2, '0')).join('')
}

/** The version and sha256 of a plan, when it has both. */
export function seenOf(brief: ItemBrief | null | undefined): SeenPlan | null {
  const v = brief?.version, h = brief?.sha256
  return typeof v === 'number' && Number.isInteger(v) && v > 0 && typeof h === 'string' && /^[0-9a-f]{64}$/.test(h) ? { version: v, sha256: h } : null
}

/**
 * `/v1/answer` answers: a box left at its recommended text is `{n, recommended: true}`, the CLI's
 * `--recommended`; anything else is `{n, text}`.
 */
export function answerParts(questions: readonly { n: number; recommended: string }[], typed: readonly string[]): AnswerPart[] {
  return questions.map((q, i) => {
    const t = typed[i] ?? ''
    return q.recommended.trim() && t === q.recommended ? { n: q.n, recommended: true as const } : { n: q.n, text: t }
  })
}

/** `/v1/adjust` answers: always `{n, text}`, numbered from 1 in the brief's order. */
export function adjustParts(typed: readonly string[]): { n: number; text: string }[] {
  return typed.map((t, i) => ({ n: i + 1, text: t }))
}

/** Why a typed answer cannot be sent, or null: the schema takes 1 to 1000 characters. */
export function answerProblem(text: string): string | null {
  if (!text.trim()) return 'Write an answer.'
  if (text.length > 1000) return `Too long: ${text.length} of 1000 characters.`
  return null
}

/** Why a note cannot be sent, or null: the schema takes 1 to 2000 characters. */
export function noteProblem(text: string): string | null {
  if (!text.trim()) return 'Write a note.'
  if (text.length > 2000) return `Too long: ${text.length} of 2000 characters.`
  return null
}

/** A GitHub device sign-in in progress, kept for the whole console so closing a panel does not lose it. */
export interface SignInFlow {
  code: DeviceCode | null
  error: string | null
  busy: boolean
  start: () => Promise<void>
  signOut: () => Promise<void>
}

/** How the browser goes to GitHub, and loads this page again when the person changed (a test replaces it). */
export interface SignInNav { go: (url: string) => void; returnTo: () => string; reload: () => void }
const BROWSER_NAV: SignInNav = { go: url => { browser()?.assign(url) }, returnTo: () => returnHere(), reload: () => { browser()?.reload() } }

/**
 * Starts the sign-in; `onChange` reads the session again. `web` (the session offers it): one click, the browser goes to
 * GitHub and comes back signed in. Else the device sign-in: shows its code and polls until GitHub answers.
 * Once a sign-out went through, the page is loaded again: what it holds in memory (the weeks' digests, the last good
 * reads) was read for that person. After a device sign-in `onSignedIn` decides (useDecideApi compares the person);
 * without it the page is loaded again too, as nobody knows who it was read for.
 */
export function useSignInFlow(fetcher: Fetch, onChange: () => void | Promise<void>, web = false, nav: SignInNav = BROWSER_NAV, onSignedIn?: () => Promise<unknown>): SignInFlow {
  const [code, setCode] = useState<DeviceCode | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  // Back from GitHub restores this page from the browser's cache: the button is usable again.
  useEffect(() => {
    const w = page()
    if (!w.addEventListener) return
    const shown: Shown = e => { if (e.persisted) setBusy(false) }
    w.addEventListener('pageshow', shown)
    return () => w.removeEventListener?.('pageshow', shown)
  }, [])

  const poll = useCallback(function next(interval: number) {
    timer.current = setTimeout(async () => {
      timer.current = null
      const r = await pollSignIn(fetcher)
      if (!r.ok) { setError(r.message); setCode(null); return }
      if (r.body.state === 'pending') { next(interval); return }
      setCode(null)
      if (r.body.state === 'signed-in') {
        if (onSignedIn) { await onSignedIn(); return }
        nav.reload()
        await onChange()
        return
      }
      setError(r.body.state === 'denied' ? 'Sign-in was denied on GitHub.' : 'The code expired. Start again.')
    }, Math.max(1, interval) * 1000)
  }, [fetcher, onChange, nav, onSignedIn])

  const start = useCallback(async () => {
    setError(null)
    setBusy(true)
    if (web) {
      const w = await startWebSignIn(fetcher, nav.returnTo())
      if (!w.ok) { setBusy(false); setError(w.message); return }
      // Busy until the page goes: GitHub sends the browser back to this console, signed in.
      nav.go(w.body.authorizeUrl)
      return
    }
    const r = await startSignIn(fetcher)
    setBusy(false)
    if (!r.ok) { setError(r.message); return }
    // Only GitHub's own address is ever shown as the link.
    if (!r.body.verificationUri.startsWith('https://github.com/')) { setError('GitHub sent an unexpected address.'); return }
    if (timer.current) clearTimeout(timer.current)
    setCode(r.body)
    poll(r.body.interval)
  }, [fetcher, poll, web, nav])

  const out = useCallback(async () => {
    setError(null)
    const r = await signOut(fetcher)
    if (!r.ok) { setError(r.message); return }
    // The next page must not say that the sign-in ended (SIGNED_IN_KEY).
    markSignedIn(false)
    nav.reload()
    await onChange()
  }, [fetcher, onChange, nav])

  return useMemo(() => ({ code, error, busy, start, signOut: out }), [code, error, busy, start, out])
}

/** The longest delay setTimeout takes. */
const MAX_TIMER_MS = 2 ** 31 - 1

/** What the item panel needs to decide; absent (no provider), the panel is read-only as before. */
export interface DecideApi {
  session: ConsoleSession | null
  fetcher: Fetch
  /**
   * Reads whoami and compares its login with the person this page was read for. Null: someone else is signed in, and the
   * page is being loaded again, so the answer must not be shown. Absent (no provider): nothing is compared.
   */
  whoami?: () => Promise<ConsoleWhoami | null>
  /** Reads the session once; later calls do nothing until `reload`. */
  load: () => void
  reload: () => Promise<void>
  /** The console-wide sign-in in progress; without it the sign-in keeps its own state. */
  flow?: SignInFlow
  /** A sign-in here ended without Sign out (its time ran out, or GitHub no longer takes it); cleared by a new one. */
  ended?: boolean
}

export const DecideContext = createContext<DecideApi | null>(null)

/**
 * localStorage key, "1" while this browser was last read signed in here. A page that finds it but reads signed out
 * (with no Sign out) knows the sign-in ended while no page was open, so it says so. It holds no secret and no name.
 */
export const SIGNED_IN_KEY = 'asf-console.signed-in'
const wasSignedIn = (): boolean => {
  try { return globalThis.localStorage?.getItem(SIGNED_IN_KEY) === '1' } catch { return false }
}
const markSignedIn = (on: boolean): void => {
  try {
    if (on) globalThis.localStorage?.setItem(SIGNED_IN_KEY, '1')
    else globalThis.localStorage?.removeItem(SIGNED_IN_KEY)
  } catch { /* storage off: only an end seen by an open page is said */ }
}

/**
 * localStorage key: the end time of the last sign-in any page here read, so a page the browser kept knows whether somebody
 * signed in since. No name, no secret.
 */
export const LAST_SIGN_IN_KEY = 'asf-console.last-sign-in'
const lastSignIn = (): string | null => { try { return globalThis.localStorage?.getItem(LAST_SIGN_IN_KEY) ?? null } catch { return null } }

/** What a person sends from the page. Held back while the page does not know that it still shows the person signed in. */
const PERSON_ACTS = /^\/_console\/(decide|act|sync|review\/(start|submit))$/
export const PERSON_CHANGED = 'Someone else signed in here. Nothing was sent; the page is loading again.'
export const PERSON_UNSURE = 'Checking who is signed in. Nothing was sent; try again in a moment.'

type Shown = (e: { persisted?: boolean; key?: string | null; newValue?: string | null }) => void
/** The browser's events and page, through globalThis, as this file is also type-checked without the DOM. */
const page = () => globalThis as {
  addEventListener?: (t: string, f: Shown) => void; removeEventListener?: (t: string, f: Shown) => void
  document?: { documentElement: { style: { visibility: string } } }
}

/**
 * The session state for the whole console, read when it starts, and read again when a signed-in session
 * reaches its end time, so the panel offers sign-in again. `ended` is set when a read finds signed out after signed in
 * without Sign out, on this page or, through SIGNED_IN_KEY, on one closed before the end. While the console server or the factory's
 * config can't be read, it is read again every 15 s.
 *
 * It also keeps one person's data from the next one. The page remembers the login it was read for (from whoami, every
 * read of it). When that login changes, in this tab or another, the page is loaded again; when the same person signs in
 * again it is not, so what they typed stays. A sign-in may be new here (a device sign-in), in another tab
 * (SIGNED_IN_KEY changes) or behind the Back button (`pageshow` from the page cache): then it asks at once who it is, and
 * until whoami says so nothing a person does is sent (PERSON_ACTS).
 */
export function useDecideApi(fetcher: Fetch, nav: SignInNav = BROWSER_NAV): DecideApi {
  const [session, setSession] = useState<ConsoleSession | null>(null)
  const [ended, setEnded] = useState(false)
  const started = useRef(false)
  const was = useRef<ConsoleSession['decide'] | null>(null)
  // Set while Sign out runs, so a sign-out is never taken for a sign-in that ended.
  const leaving = useRef(false)
  // The login this page was read for; how many new sign-ins it heard of, and up to which one whoami confirmed the login.
  const login = useRef<string | null>(null)
  const signIns = useRef(0)
  const confirmed = useRef(0)
  // LAST_SIGN_IN_KEY as this page found it, then as it last wrote it.
  const lastRead = useRef(useState(lastSignIn)[0])
  // Someone else is signed in: the page is being loaded again.
  const moved = useRef(false)
  const leave = useCallback(() => { moved.current = true; nav.reload() }, [nav])
  const guarded = useCallback<Fetch>((url, init) => {
    if (!PERSON_ACTS.test(url) || (!moved.current && confirmed.current === signIns.current)) return fetcher(url, init)
    return Promise.resolve(new Response(JSON.stringify({ error: moved.current ? PERSON_CHANGED : PERSON_UNSURE }), { status: 409 }))
  }, [fetcher])
  const whoami = useCallback(async () => {
    const asked = signIns.current
    const w = await fetchWhoami(fetcher)
    if (moved.current) return null
    const now = w.viewer === 'signed-in' ? w.whoami.login : null
    const other = now !== null && login.current !== null && now !== login.current
    // A new sign-in that whoami answers without a login (no access) cannot be shown to be the same person.
    const nameless = now === null && confirmed.current !== asked && (w.viewer === 'no-access' || w.viewer === 'signed-in')
    if (other || nameless) { leave(); return null }
    if (now !== null) login.current = now
    // An answer asked for before the last sign-in confirms nothing about it.
    if (w.viewer !== 'unknown') confirmed.current = Math.max(confirmed.current, asked)
    return w
  }, [fetcher, leave])
  const reload = useCallback(async () => {
    const next = await fetchSession(fetcher)
    // Signed in before: on this page, or (the first read after the tab was closed) on an earlier one in this browser.
    const before = was.current === 'signed-in' || wasSignedIn()
    was.current = next.decide
    if (next.decide === 'signed-in') setEnded(false)
    // Someone who is not the owner has no sign-in to renew: the page says that instead.
    else if (next.code === 'not-owner') setEnded(false)
    else if (before && next.decide === 'signed-out' && !leaving.current) setEnded(true)
    else if (leaving.current) setEnded(false)
    // A Sign out that went through drops the mark whatever this read says. Else an unreadable session ('off') says
    // nothing about the sign-in: the mark stays until a read says which.
    if (leaving.current) markSignedIn(false)
    else if (next.decide !== 'off') markSignedIn(next.decide === 'signed-in')
    if (next.decide === 'signed-in' && next.expiresAt) {
      lastRead.current = next.expiresAt
      try { globalThis.localStorage?.setItem(LAST_SIGN_IN_KEY, next.expiresAt) } catch { /* storage off: nothing to compare */ }
    }
    setSession(next)
  }, [fetcher])
  /**
   * There may be a new sign-in: reads the session and who it is, and loads the page again when it is another person. True
   * when whoami named the same one.
   */
  const recheck = useCallback(async (): Promise<boolean> => {
    // Nothing was read yet: the first reads are for whoever is signed in now.
    if (was.current === null) return false
    signIns.current++
    await reload()
    // Read afresh: `reload` set it.
    const now = was.current as ConsoleSession['decide']
    // Signed out, nothing can be sent as somebody else; the server answers 401.
    if (now === 'signed-out') confirmed.current = signIns.current
    if (now !== 'signed-in') return false
    if (login.current === null) { leave(); return false }
    return (await whoami())?.viewer === 'signed-in'
  }, [reload, whoami, leave])
  useEffect(() => {
    const w = page()
    if (!w.addEventListener) return
    // Another tab signed out or in (a web sign-in too): it wrote SIGNED_IN_KEY.
    const stored: Shown = e => { if (e.key === SIGNED_IN_KEY) void recheck() }
    // Back to this page from the browser's page cache, as it was left: hidden until the server answered who it is.
    // When somebody signed in since, it is shown only if whoami names the same person now.
    const shown: Shown = e => {
      if (!e.persisted) return
      const root = w.document?.documentElement
      if (root) root.style.visibility = 'hidden'
      const since = lastSignIn() !== lastRead.current
      void recheck().then(same => { if (since && !same && !moved.current) leave() }).finally(() => { if (root && !moved.current) root.style.visibility = '' })
    }
    w.addEventListener('storage', stored)
    w.addEventListener('pageshow', shown)
    return () => { w.removeEventListener?.('storage', stored); w.removeEventListener?.('pageshow', shown) }
  }, [recheck, leave])
  const load = useCallback(() => {
    if (started.current) return
    started.current = true
    void reload()
  }, [reload])
  useEffect(() => { load() }, [load])
  const unread = session?.decide === 'off' && (!session.code || session.code === 'unavailable')
  useEffect(() => {
    if (!unread) return
    const t = setInterval(() => { void reload() }, REFRESH_MS)
    return () => clearInterval(t)
  }, [unread, reload])
  const inner = useSignInFlow(fetcher, reload, session?.signIn === 'web', nav, recheck)
  const innerOut = inner.signOut
  const out = useCallback(async () => {
    leaving.current = true
    try { await innerOut() } finally { leaving.current = false }
  }, [innerOut])
  const flow = useMemo(() => ({ ...inner, signOut: out }), [inner, out])
  const endsAt = session?.decide === 'signed-in' && session.expiresAt ? Date.parse(session.expiresAt) : NaN
  useEffect(() => {
    if (Number.isNaN(endsAt)) return
    // A little after the end, so the server has dropped the session when it is read again.
    const t = setTimeout(() => { void reload() }, Math.min(MAX_TIMER_MS, Math.max(0, endsAt - Date.now()) + 1000))
    return () => clearTimeout(t)
  }, [endsAt, reload])
  return useMemo(() => ({ session, fetcher: guarded, whoami, load, reload, flow, ended }), [session, guarded, whoami, load, reload, flow, ended])
}
