import { useEffect, useState } from 'react'
import { readSkills, timed, type SkillsRead } from '../../live.ts'
import { toCatalogue, type Catalogue } from '../../skills.ts'
import type { Fetch } from '../../useItemDetail.ts'

/** The read again this often while the screen is shown: skills change only with a pull request, so not often. */
export const SKILLS_REFRESH_MS = 60_000

export type SkillsState =
  | { state: 'loading' }
  /** `stale`: a later read failed, this is the last answer. */
  | { state: 'ok'; data: Catalogue; stale?: boolean }
  | { state: 'off' } | { state: 'not-found' } | { state: 'failed' } | { state: 'unreachable' }
  /** The factory answered 503: it could not read a source of the catalogue. */
  | { state: 'unavailable'; message: string | null }

/**
 * The factory's skills and tools, read at once and every SKILLS_REFRESH_MS. A failed read keeps the last answer,
 * marked stale. A factory without the action is not asked again until the app or the link changes. While `enabled` is
 * false (offline) nothing is read; what was never read is unreachable.
 */
export function useSkills(app: string, enabled: boolean, f: Fetch): SkillsState {
  const [got, setGot] = useState<SkillsState>({ state: 'loading' })
  useEffect(() => {
    if (!enabled) return
    const ctl = new AbortController()
    let id: ReturnType<typeof setInterval> | undefined
    const run = () => {
      void timed<SkillsRead>(s => readSkills(app, f, s), ctl.signal, { state: 'failed' }).then(r => {
        if (ctl.signal.aborted) return
        if (r.state === 'off') clearInterval(id)
        setGot(prev => r.state === 'ok' ? { state: 'ok', data: toCatalogue(r.data) }
          : (r.state === 'failed' || r.state === 'unavailable') && prev.state === 'ok' ? { ...prev, stale: true } : r)
      })
    }
    id = setInterval(run, SKILLS_REFRESH_MS)
    run()
    return () => { clearInterval(id); ctl.abort() }
  }, [app, enabled, f])
  if (!enabled && got.state !== 'ok') return got.state === 'off' ? got : { state: 'unreachable' }
  return got
}
