import { useEffect, useState } from 'react'
import type { LearnSuggestion, LearnSuggestionsResponse } from '../../api.ts'
import { readScreen, REFRESH_MS, timed } from '../../live.ts'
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

/**
 * The Inbox's own read of `learn/suggestions`: at once and every 15 s while `enabled`. A failed or not-found read
 * hides the section (an empty list); nothing is kept from an earlier answer.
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
      void timed(s => readScreen<LearnSuggestionsResponse>('learn/suggestions', go, s), ctl.signal, { state: 'failed' as const }).then(r => {
        inFlight = false
        if (!ctl.signal.aborted) setGot(r.state === 'ok' ? r.data : null)
      })
    }
    load()
    const timer = setInterval(load, REFRESH_MS)
    return () => { clearInterval(timer); ctl.abort() }
  }, [enabled, f])
  return enabled ? toSuggestions(got, app) : []
}
