import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchExplain, fetchItem, fetchItemPaged, REFRESH_MS, timed, type ExplainState, type ItemDetail } from './live.ts'

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>

/**
 * `allEvents`: read every page of the item's log (`sinceLogId`, up to ITEM_EVENTS_CAP), not just the first 200 events.
 * `explain: false`: skip the explain.json read (its state stays `loading`). Both are fixed for the hook's lifetime.
 */
export interface ItemDetailOptions { allEvents?: boolean; explain?: boolean }

/**
 * Reads the open item: its status now and every 15 s, its explain.json once. A failed read after a good
 * one keeps the last description, steps and questions, marked `stale`.
 * Every request is aborted when the panel closes or another row opens, and a read with no answer within
 * READ_TIMEOUT_MS is aborted and counts as failed.
 */
export function useItemDetail(key: string | null, f?: Fetch, opts: ItemDetailOptions = {}): { detail: ItemDetail; explain: ExplainState; reload: () => Promise<void> } {
  const [detail, setDetail] = useState<{ key: string | null; v: ItemDetail }>({ key: null, v: { state: 'loading' } })
  const [explain, setExplain] = useState<{ key: string | null; v: ExplainState }>({ key: null, v: { state: 'loading' } })
  // Reads the open item again at once; the read in flight may predate the change, so one follows it.
  const again = useRef<(() => Promise<void>) | null>(null)
  const allEvents = opts.allEvents === true
  const withExplain = opts.explain !== false
  useEffect(() => {
    if (!key) return
    const go = f ?? ((i: string, init?: RequestInit) => fetch(i, init))
    const ctl = new AbortController()
    let inFlight: Promise<void> | null = null
    let queued: Promise<void> | null = null
    const load = (): Promise<void> => {
      if (inFlight) return inFlight
      const read = (signal: AbortSignal) => (allEvents
        ? fetchItemPaged(key, go, signal)
        : fetchItem(key, go, signal).then(data => (data ? { data, more: false } : null)))
      inFlight = timed(read, ctl.signal, null).then(got => {
        inFlight = null
        if (ctl.signal.aborted) return
        // A failed read keeps the last good one for this item, marked out of date; never "unavailable" after a good read.
        if (got) setDetail({ key, v: { state: 'ok', data: got.data, at: Date.now(), ...(got.more ? { moreEvents: true } : {}) } })
        else setDetail(prev => prev.key === key && prev.v.state === 'ok' ? { key, v: { ...prev.v, stale: true } } : { key, v: { state: 'unavailable' } })
      })
      return inFlight
    }
    again.current = () => {
      if (!inFlight) return load()
      queued ??= inFlight.then(() => { queued = null; return load() })
      return queued
    }
    void load()
    const timer = setInterval(() => { void load() }, REFRESH_MS)
    if (withExplain) timed<ExplainState>(signal => fetchExplain(key, go, signal), ctl.signal, { state: 'unavailable' }).then(v => { if (!ctl.signal.aborted) setExplain({ key, v }) })
    return () => { clearInterval(timer); ctl.abort(); again.current = null }
  }, [key, f, allEvents, withExplain])
  const reload = useCallback(() => again.current?.() ?? Promise.resolve(), [])
  return {
    reload,
    detail: detail.key === key ? detail.v : { state: 'loading' },
    explain: explain.key === key ? explain.v : { state: 'loading' },
  }
}
