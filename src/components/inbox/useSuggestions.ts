import { useEffect, useState } from 'react'
import type { LearnSuggestion, LearnSuggestionsResponse } from '../../api.ts'
import { REFRESH_MS, timed } from '../../live.ts'
import type { Fetch } from '../../useItemDetail.ts'

/** A suggestion as the Inbox shows it: only the schema's fields, each kept when it has the schema's type. */
export interface Suggestion { app: string | null; route: string | null; accepted: number | null; days: number | null; snippet: string | null }

const str = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x : null)
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)

/** The suggestions of one answer, for one app or all; a malformed entry is dropped. */
export function toSuggestions(r: LearnSuggestionsResponse | null, app: string | null): Suggestion[] {
  const list: unknown[] = Array.isArray(r?.suggestions) ? r.suggestions : []
  return list.filter((s): s is LearnSuggestion => !!s && typeof s === 'object')
    .map(s => ({ app: str(s.app), route: str(s.route), accepted: num(s.accepted), days: num(s.days), snippet: str(s.snippet) }))
    .filter(s => s.snippet && (!app || s.app === app))
}

/** One read of `learn/suggestions`; also the Context screen's (useScreenReads). */
export type SuggestionsRead = { state: 'ok'; data: LearnSuggestionsResponse } | { state: 'failed' } | { state: 'absent' }

/** One read; `absent` when this factory has no such action (a bare 404, or the door refusing it), as useHistory's `old`. */
export async function readSuggestions(f: Fetch, signal?: AbortSignal): Promise<SuggestionsRead> {
  try {
    const res = await f('/v1/learn/suggestions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal })
    if (res.status === 404) return { state: 'absent' }
    const json: unknown = await res.json().catch(() => null)
    const error = json && typeof json === 'object' && 'error' in json ? (json as { error?: { code?: unknown; rule?: unknown } }).error : null
    if (!res.ok) return error?.code === 'forbidden' && error.rule === 'door' ? { state: 'absent' } : { state: 'failed' }
    return json && typeof json === 'object' && !Array.isArray(json) ? { state: 'ok', data: json as LearnSuggestionsResponse } : { state: 'failed' }
  } catch {
    return { state: 'failed' }
  }
}

/**
 * The Inbox's own read of `learn/suggestions`: at once and every 15 s while `enabled`. A failed or not-found read
 * hides the section (an empty list); nothing is kept from an earlier answer. A factory without the action is not asked
 * again while the Inbox stays shown.
 */
export function useSuggestions(app: string | null, enabled: boolean, f?: Fetch): Suggestion[] {
  const [got, setGot] = useState<LearnSuggestionsResponse | null>(null)
  useEffect(() => {
    if (!enabled) return
    const go: Fetch = f ?? ((i, init) => fetch(i, init))
    const ctl = new AbortController()
    let inFlight = false
    const load = () => {
      if (inFlight) return
      inFlight = true
      void timed(s => readSuggestions(go, s), ctl.signal, { state: 'failed' } as SuggestionsRead).then(r => {
        inFlight = false
        if (ctl.signal.aborted) return
        setGot(r.state === 'ok' ? r.data : null)
        if (r.state === 'absent') clearInterval(timer)
      })
    }
    const timer = setInterval(load, REFRESH_MS)
    load()
    return () => { clearInterval(timer); ctl.abort() }
  }, [enabled, f])
  return enabled ? toSuggestions(got, app) : []
}
