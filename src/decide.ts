// The browser side of deciding in the console on this computer. Every call goes to the console's own
// server (/_console/...), which holds the GitHub token, the keys and the nonce: the browser sends only
// what the person typed and the version and sha256 of the plan it showed. See server/decide.ts.
import { createContext, useCallback, useMemo, useRef, useState } from 'react'
import type { ItemBrief } from './api.ts'
import type { Fetch } from './useItemDetail.ts'

/** What the console server says about deciding here. `code` tells why it is off. */
export interface ConsoleSession {
  decide: 'off' | 'signed-out' | 'signed-in'
  code?: string
  reason?: string
  expiresAt?: string
}

export const SESSION_OFF: ConsoleSession = { decide: 'off' }

/** The plan a decision was made on: its version and sha256 as shown. */
export interface SeenPlan { version: number; sha256: string }

export type DecideAction = 'answer' | 'accept' | 'adjust' | 'cancel'
export const CANCEL_REASONS = ['wrong', 'not-worth-it', 'duplicate', 'later'] as const
export type CancelReason = (typeof CANCEL_REASONS)[number]

export type AnswerPart = { n: number; text: string } | { n: number; recommended: true }

const post = (f: Fetch, url: string, body: unknown) =>
  f(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' })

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
      ...(typeof o.code === 'string' ? { code: o.code } : {}),
      ...(typeof o.reason === 'string' ? { reason: o.reason } : {}),
      ...(typeof o.expiresAt === 'string' ? { expiresAt: o.expiresAt } : {}),
    }
  } catch {
    return SESSION_OFF
  }
}

/**
 * The message to show for a failed call, unchanged: the body's `message`, else its `error` string,
 * else the raw body text, else the HTTP status.
 */
export function failureMessage(text: string, status: number): string {
  try {
    const b: unknown = JSON.parse(text)
    if (b && typeof b === 'object') {
      const o = b as Record<string, unknown>
      if (typeof o.message === 'string' && o.message) return o.message
      if (typeof o.error === 'string' && o.error) return o.error
    }
  } catch { /* not JSON: the raw text */ }
  return text || `HTTP ${status}`
}

export type Outcome<T> = { ok: true; body: T } | { ok: false; status: number; message: string; brief?: ItemBrief | null }

async function outcome<T>(r: Promise<Response>): Promise<Outcome<T>> {
  let res: Response
  try {
    res = await r
  } catch {
    return { ok: false, status: 0, message: 'the console server did not answer' }
  }
  const text = await res.text().catch(() => '')
  if (res.ok) {
    try { return { ok: true, body: JSON.parse(text) as T } } catch { return { ok: true, body: {} as T } }
  }
  const out: Outcome<T> = { ok: false, status: res.status, message: failureMessage(text, res.status) }
  if (res.status === 409) {
    try {
      const b = JSON.parse(text) as { brief?: unknown }
      if (b.brief && typeof b.brief === 'object') out.brief = b.brief as ItemBrief
    } catch { /* no new plan to show */ }
  }
  return out
}

export interface DeviceCode { userCode: string; verificationUri: string; expiresAt: string; interval: number }
export const startSignIn = (f: Fetch) => outcome<DeviceCode>(post(f, '/_console/signin/start', {}))
export const pollSignIn = (f: Fetch) => outcome<{ state: 'pending' | 'signed-in' | 'expired' | 'denied'; expiresAt?: string }>(post(f, '/_console/signin/poll', {}))
export const signOut = (f: Fetch) => outcome<unknown>(post(f, '/_console/signout', {}))

/** Sends one decision with the plan it was made on. The server adds the sign-in proof. */
export const sendDecision = (f: Fetch, action: DecideAction, input: Record<string, unknown>, seen: SeenPlan | null) =>
  outcome<Record<string, unknown>>(post(f, '/_console/decide', { action, input, seen }))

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

/** What the item panel needs to decide; absent (no provider), the panel is read-only as before. */
export interface DecideApi {
  session: ConsoleSession | null
  fetcher: Fetch
  /** Reads the session once; later calls do nothing until `reload`. */
  load: () => void
  reload: () => Promise<void>
}

export const DecideContext = createContext<DecideApi | null>(null)

/** The session state for the whole console, read only when a panel first asks for it. */
export function useDecideApi(fetcher: Fetch): DecideApi {
  const [session, setSession] = useState<ConsoleSession | null>(null)
  const started = useRef(false)
  const reload = useCallback(async () => { setSession(await fetchSession(fetcher)) }, [fetcher])
  const load = useCallback(() => {
    if (started.current) return
    started.current = true
    void reload()
  }, [reload])
  return useMemo(() => ({ session, fetcher, load, reload }), [session, fetcher, load, reload])
}
