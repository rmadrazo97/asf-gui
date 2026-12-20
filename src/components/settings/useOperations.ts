import { useEffect, useState } from 'react'
import { readOperations, timed } from '../../live.ts'
import { toOperations, type OpsState } from '../../settings.ts'
import type { Fetch } from '../../useItemDetail.ts'

/** The read again this often while Factory settings is shown, like Agents and Pipeline. */
export const OPERATIONS_REFRESH_MS = 60_000

/**
 * POST /v1/operations while Factory settings is shown: at once and every OPERATIONS_REFRESH_MS. A factory that does
 * not serve it (legacy tree, older factory) is `not-served`, and is still asked at the same pace, so a tree migrated to
 * OFS (and restarted) shows its rows without leaving the screen. A failed read
 * keeps the last answer, marked stale. While `enabled` is false (offline) nothing is read; what was never read is
 * unreachable.
 */
export function useOperations(enabled: boolean, f: Fetch): OpsState {
  const [got, setGot] = useState<OpsState>({ state: 'loading' })
  useEffect(() => {
    if (!enabled) return
    const ctl = new AbortController()
    const run = () => {
      void timed(s => readOperations(f, s), ctl.signal, { state: 'failed' as const }).then(r => {
        if (ctl.signal.aborted) return
        if (r.state === 'ok' && r.data === null) { setGot({ state: 'not-served' }); return }
        const data = r.state === 'ok' ? toOperations(r.data) : null
        setGot(prev => data ? { state: 'ok', data } : prev.state === 'ok' ? { ...prev, stale: true } : { state: 'failed' })
      })
    }
    const id = setInterval(run, OPERATIONS_REFRESH_MS)
    run()
    return () => { clearInterval(id); ctl.abort() }
  }, [enabled, f])
  if (!enabled) return got.state === 'ok' ? { ...got, stale: true } : got.state === 'not-served' ? got : { state: 'unreachable' }
  return got
}
