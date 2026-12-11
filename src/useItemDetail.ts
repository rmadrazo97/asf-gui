import { useEffect, useState } from 'react'
import { fetchExplain, fetchItem, REFRESH_MS, type ExplainState, type ItemDetail } from './live.ts'

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>

/**
 * Reads the open item: its status now and every 15 s, its explain.json once.
 * Every request is aborted when the panel closes or another row opens.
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
      fetchItem(key, go, ctl.signal).then(data => {
        inFlight = false
        if (!ctl.signal.aborted) setDetail({ key, v: data ? { state: 'ok', data } : { state: 'unavailable' } })
      })
    }
    load()
    const timer = setInterval(load, REFRESH_MS)
    fetchExplain(key, go, ctl.signal).then(v => { if (!ctl.signal.aborted) setExplain({ key, v }) })
    return () => { clearInterval(timer); ctl.abort() }
  }, [key, f])
  return {
    detail: detail.key === key ? detail.v : { state: 'loading' },
    explain: explain.key === key ? explain.v : { state: 'loading' },
  }
}
