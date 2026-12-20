import { useEffect, useRef, useState } from 'react'
import { toAgents, type Agents } from '../../agents.ts'
import { readAgents, timed, type AgentsRead } from '../../live.ts'
import type { Fetch } from '../../useItemDetail.ts'

/** The read again this often while the screen is shown, like Pipeline. */
export const AGENTS_REFRESH_MS = 60_000

export type AgentsState =
  | { state: 'loading' }
  /** `stale`: a later read failed, this is the last answer. */
  | { state: 'ok'; data: Agents; stale?: boolean }
  | { state: 'off' } | { state: 'not-found' } | { state: 'failed' } | { state: 'unreachable' }
  /** The factory answered 503: it could not read its packs or the step counts. */
  | { state: 'unavailable'; message: string | null }

/**
 * The app's agents, read at once, every AGENTS_REFRESH_MS, and again when the status poll's live step changes
 * (`liveKey`, read every 15 s), so the working line follows it. A failed read keeps the last answer, marked stale. A
 * factory without the action is not asked again until the app or the link changes. While `enabled` is false
 * (offline) nothing is read; what was never read is unreachable.
 */
export function useAgents(app: string, enabled: boolean, f: Fetch, liveKey: string | null = null): AgentsState {
  const [got, setGot] = useState<AgentsState>({ state: 'loading' })
  const reread = useRef<(() => void) | null>(null)
  useEffect(() => {
    if (!enabled) return
    const ctl = new AbortController()
    let id: ReturnType<typeof setInterval> | undefined
    let off = false
    const run = () => {
      if (off) return
      void timed<AgentsRead>(s => readAgents(app, f, s), ctl.signal, { state: 'failed' }).then(r => {
        if (ctl.signal.aborted) return
        if (r.state === 'off') { off = true; clearInterval(id) }
        const data = r.state === 'ok' ? toAgents(r.data) : null
        setGot(prev => r.state === 'ok' ? (data ? { state: 'ok', data } : prev.state === 'ok' ? { ...prev, stale: true } : { state: 'failed' })
          : (r.state === 'failed' || r.state === 'unavailable') && prev.state === 'ok' ? { ...prev, stale: true } : r)
      })
    }
    id = setInterval(run, AGENTS_REFRESH_MS)
    reread.current = run
    run()
    return () => { clearInterval(id); ctl.abort(); reread.current = null }
  }, [app, enabled, f])
  // The live step moved: read again now (not on the first render, which the effect above reads).
  const seen = useRef(liveKey)
  useEffect(() => {
    if (seen.current === liveKey) return
    seen.current = liveKey
    reread.current?.()
  }, [liveKey])
  // Offline: what was read is kept, marked stale; what was never read is unreachable.
  if (!enabled) return got.state === 'ok' ? { ...got, stale: true } : got.state === 'off' ? got : { state: 'unreachable' }
  return got
}
