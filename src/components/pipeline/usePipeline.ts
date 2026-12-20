import { useEffect, useState } from 'react'
import { toPipeline, type Pipeline } from '../../pipeline.ts'
import { readPipeline, timed, type PipelineRead } from '../../live.ts'
import type { Fetch } from '../../useItemDetail.ts'

/** The read again this often while the screen is shown: the counts move, the blueprint rarely does. */
export const PIPELINE_REFRESH_MS = 60_000

export type PipelineState =
  | { state: 'loading' }
  /** `stale`: a later read failed, this is the last answer. */
  | { state: 'ok'; data: Pipeline; stale?: boolean }
  | { state: 'off' } | { state: 'not-found' } | { state: 'failed' } | { state: 'unreachable' }
  /** The factory answered 503: it could not read its blueprint, or the step counts. */
  | { state: 'unavailable'; message: string | null }

/**
 * The app's pipeline, read at once and every PIPELINE_REFRESH_MS. A failed read keeps the last answer, marked stale.
 * A factory without the action is not asked again until the app or the link changes. While `enabled` is false
 * (offline) nothing is read; what was never read is unreachable.
 */
export function usePipeline(app: string, enabled: boolean, f: Fetch): PipelineState {
  const [got, setGot] = useState<PipelineState>({ state: 'loading' })
  useEffect(() => {
    if (!enabled) return
    const ctl = new AbortController()
    let id: ReturnType<typeof setInterval> | undefined
    const run = () => {
      void timed<PipelineRead>(s => readPipeline(app, f, s), ctl.signal, { state: 'failed' }).then(r => {
        if (ctl.signal.aborted) return
        if (r.state === 'off') clearInterval(id)
        setGot(prev => r.state === 'ok' ? { state: 'ok', data: toPipeline(r.data) }
          : (r.state === 'failed' || r.state === 'unavailable') && prev.state === 'ok' ? { ...prev, stale: true } : r)
      })
    }
    id = setInterval(run, PIPELINE_REFRESH_MS)
    run()
    return () => { clearInterval(id); ctl.abort() }
  }, [app, enabled, f])
  if (!enabled && got.state !== 'ok') return got.state === 'off' ? got : { state: 'unreachable' }
  return got
}
