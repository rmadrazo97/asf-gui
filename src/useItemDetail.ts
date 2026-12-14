import { useEffect, useState } from 'react'
import { fetchExplain, fetchItem, REFRESH_MS, timed, type ExplainState, type ItemDetail } from './live.ts'

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>

/**
 * Reads the open item: its status now and every 15 s, its explain.json once. A failed read after a good
 * one keeps the last description, steps and questions, marked `stale`.
 * Every request is aborted when the panel closes or another row opens, and a read with no answer within
 * READ_TIMEOUT_MS is aborted and counts as failed.
 */
export function useItemDetail(key: string | null, f?: Fetch): { detail: ItemDetail; explain: ExplainState } {
  const [detail, setDetail] = useState<{ key: string | null; v: ItemDetail }>({ key: null, v: { state: 'loading' } })
  const [explain, setExplain] = useState<{ key: string | null; v: ExplainState }>({ key: null, v: { state: 'loading' } })
  useEffect(() => {
    if (!key) return
    const go = f ?? ((i: string, init?: RequestInit) => fetch(i, init))
    const ctl = new AbortController()
    let inFlight = false
    const load = () => {
      if (inFlight) return
      inFlight = true
      timed(signal => fetchItem(key, go, signal), ctl.signal, null).then(data => {
        inFlight = false
        if (ctl.signal.aborted) return
        // A failed read keeps the last good one for this item, marked out of date; never "unavailable" after a good read.
        if (data) setDetail({ key, v: { state: 'ok', data, at: Date.now() } })
        else setDetail(prev => prev.key === key && prev.v.state === 'ok' ? { key, v: { ...prev.v, stale: true } } : { key, v: { state: 'unavailable' } })
      })
    }
    load()
    const timer = setInterval(load, REFRESH_MS)
    timed<ExplainState>(signal => fetchExplain(key, go, signal), ctl.signal, { state: 'unavailable' }).then(v => { if (!ctl.signal.aborted) setExplain({ key, v }) })
    return () => { clearInterval(timer); ctl.abort() }
  }, [key, f])
  return {
    detail: detail.key === key ? detail.v : { state: 'loading' },
    explain: explain.key === key ? explain.v : { state: 'loading' },
  }
}
