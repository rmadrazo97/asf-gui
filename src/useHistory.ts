import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { HistoryRow, HistoryState, HistoryView } from './api.ts'
import { DONE_STATES } from './inbox.ts'
import { REFRESH_MS, timed } from './live.ts'
import { APP_NAME } from './nav.ts'
import type { Fetch } from './useItemDetail.ts'

/** One `history` page holds at most this many rows here (the factory takes up to 100). */
export const HISTORY_LIMIT = 50
/** The factory's cursor (`next`, sent back as `before`), as the schema gives it. */
const CURSOR = /^[0-9]{1,16}_[0-9a-f-]{36}$/

/**
 * One `history` answer. `old`: this factory serves no history (404, or the `door` rule refuses it), so Done shows
 * `status.merged`. `not-found`: the factory does not know the app; its message is shown as sent.
 */
export type HistoryPage = { state: 'ok'; view: HistoryView } | { state: 'old' } | { state: 'not-found'; message: string } | { state: 'failed' }

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)

/** A row kept only with the fields the Inbox reads in the schema's types; anything else is dropped. */
function row(x: unknown): HistoryRow | null {
  if (!isObj(x)) return null
  const { key, app, title, state, reason, actor, at, prUrl, takenBackBy, runId, origin, reportedCostUsd } = x
  if (typeof key !== 'string' || typeof app !== 'string' || typeof state !== 'string' || typeof at !== 'string') return null
  return {
    key, app, title: typeof title === 'string' ? title : null, state: state as HistoryRow['state'],
    reason: typeof reason === 'string' ? reason as HistoryRow['reason'] : null, actor: typeof actor === 'string' ? actor : null, at,
    prUrl: typeof prUrl === 'string' ? prUrl : null, ...(typeof takenBackBy === 'string' ? { takenBackBy } : {}),
    // Optional fields (factory PR pending): kept only when sent with a valid value, so an older factory's rows are unchanged.
    ...(runId === null || typeof runId === 'string' ? { runId } : {}),
    ...(origin === 'person' || origin === 'agent' ? { origin } : {}),
    ...(reportedCostUsd === null || (typeof reportedCostUsd === 'number' && Number.isFinite(reportedCostUsd) && reportedCostUsd >= 0) ? { reportedCostUsd } : {}),
  }
}

/** POST /v1/history for one page of finished requests in `states` (the Done states unless given). Never throws; a malformed app is never read. */
export async function fetchHistory(f: Fetch, app: string | null, before: string | null, signal?: AbortSignal,
  states: readonly HistoryState[] = DONE_STATES): Promise<HistoryPage> {
  // An app that is not a name fails here: dropping it would read every app's requests.
  if (app && !APP_NAME.test(app)) return { state: 'failed' }
  const body = {
    ...(app ? { app } : {}), states: [...states], limit: HISTORY_LIMIT, ...(before && CURSOR.test(before) ? { before } : {}),
  }
  try {
    const res = await f('/v1/history', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal })
    const json: unknown = await res.json().catch(() => null)
    const error = isObj(json) && isObj(json.error) ? json.error : null
    if (!res.ok) {
      // The factory's own refusal names a rule (`unknown-app`); an older factory, or a proxy without the route, answers a bare 404.
      if (error?.code === 'not-found' && typeof error.rule === 'string' && typeof error.message === 'string') return { state: 'not-found', message: error.message }
      if (res.status === 404 || (error?.code === 'forbidden' && error.rule === 'door')) return { state: 'old' }
      return { state: 'failed' }
    }
    if (!isObj(json) || !Array.isArray(json.items)) return { state: 'failed' }
    const next = typeof json.next === 'string' && CURSOR.test(json.next) ? json.next : null
    return { state: 'ok', view: { items: json.items.map(row).filter((r): r is HistoryRow => !!r), next } }
  } catch {
    return { state: 'failed' }
  }
}

/**
 * What Done shows. `ok`: the rows read so far (page 1 and the older pages loaded), `next` the cursor for Load older
 * (null on the last page), `more` while an older page is read, `stale` when the last re-read failed, `olderFailed` when the
 * last Load older failed.
 */
export type HistoryRead =
  | { state: 'loading' } | { state: 'old' } | { state: 'not-found'; message: string } | { state: 'failed' }
  | { state: 'ok'; rows: HistoryRow[]; next: string | null; more: boolean; stale: boolean; olderFailed: boolean }

/** `reload` reads page 1 again at once and resolves when that read has landed (or failed). */
export interface History { read: HistoryRead; loadOlder: () => void; reload: () => Promise<void> }

/** Rows of `a`, then the rows of `b` whose key `a` does not hold. */
const merge = (a: readonly HistoryRow[], b: readonly HistoryRow[]): HistoryRow[] => {
  const keys = new Set(a.map(r => r.key))
  return [...a, ...b.filter(r => !keys.has(r.key))]
}

interface Pages { first: HistoryView; older: HistoryRow[]; olderNext: string | null | undefined; stale: boolean }

/**
 * Done's reads of `history` (app, the Done states, `before`, limit 50). Page 1 is read at once, again every 15 s and on
 * `reload` (after an action); the older pages loaded stay, and so does their cursor. Rows that a re-read pushes off page 1
 * join the older rows, so none falls between page 1 and the older pages. A read is never started while the
 * same one is in flight; one with no answer in 12 s fails. A failed re-read keeps the rows, marked stale. A new app
 * starts over. Nothing is read while `enabled` is false. `states` must be a stable list (a module constant): the Runs
 * table reads all five, the Inbox's Done its four.
 */
export function useHistory(app: string | null, enabled: boolean, f?: Fetch, states: readonly HistoryState[] = DONE_STATES): History {
  const [pages, setPages] = useState<{ app: string | null; v: Pages | Exclude<HistoryRead, { state: 'ok' }> }>({ app, v: { state: 'loading' } })
  const [more, setMore] = useState(false)
  const [olderFailed, setOlderFailed] = useState(false)
  const [tick, setTick] = useState(0)
  const ctl = useRef<AbortController | null>(null)
  // Who waits for the next page 1 to land (after an action here).
  const waiting = useRef<(() => void)[]>([])
  const settle = () => { const w = waiting.current; waiting.current = []; w.forEach(r => r()) }
  const go = useCallback<Fetch>((i, init) => (f ?? fetch)(i, init), [f])

  useEffect(() => {
    if (!enabled) return
    const c = new AbortController()
    ctl.current = c
    let inFlight = false
    const load = () => {
      if (inFlight) return
      inFlight = true
      void timed<HistoryPage>(s => fetchHistory(go, app, null, s, states), c.signal, { state: 'failed' }).then(p => {
        inFlight = false
        if (c.signal.aborted) return
        queueMicrotask(settle)
        setPages(prev => {
          const was = prev.app === app && 'first' in prev.v ? prev.v : null
          if (p.state === 'ok') {
            // Rows of the old page 1 that the new one no longer holds (newer requests finished) come before the older pages.
            const keys = new Set(p.view.items.map(r => r.key))
            const fallen = was ? was.first.items.filter(r => !keys.has(r.key)) : []
            return { app, v: { first: p.view, older: merge(fallen, was?.older ?? []), olderNext: was?.olderNext, stale: false } }
          }
          if (p.state === 'failed' && was) return { app, v: { ...was, stale: true } }
          return { app, v: p }
        })
      })
    }
    load()
    const timer = setInterval(load, REFRESH_MS)
    return () => { clearInterval(timer); c.abort(); setMore(false); setOlderFailed(false) }
  }, [app, enabled, go, tick, states])

  const read = useMemo((): HistoryRead => {
    const v = pages.app === app ? pages.v : { state: 'loading' as const }
    return 'first' in v
      ? { state: 'ok', rows: merge(v.first.items, v.older), next: v.olderNext === undefined ? v.first.next : v.olderNext, more, stale: v.stale, olderFailed }
      : v
  }, [pages, app, more, olderFailed])
  const before = read.state === 'ok' ? read.next : null

  const loadOlder = useCallback(() => {
    const c = ctl.current
    if (!before || more || !c || c.signal.aborted) return
    setMore(true)
    setOlderFailed(false)
    void timed<HistoryPage>(s => fetchHistory(go, app, before, s, states), c.signal, { state: 'failed' }).then(p => {
      if (c.signal.aborted) return
      setMore(false)
      if (p.state !== 'ok') { setOlderFailed(true); return }
      setPages(prev => prev.app === app && 'first' in prev.v
        ? { app, v: { ...prev.v, older: merge(prev.v.older, p.view.items), olderNext: p.view.next } }
        : prev)
    })
  }, [app, go, before, more, states])
  const reload = useCallback((): Promise<void> => {
    if (!enabled) return Promise.resolve()
    return new Promise<void>(resolve => {
      waiting.current.push(resolve)
      setTick(t => t + 1)
    })
  }, [enabled])
  // Nobody waits on a read that will never come.
  useEffect(() => () => settle(), [])
  return { read, loadOlder, reload }
}
