import { useEffect, useState } from 'react'
import { timed } from '../../live.ts'
import {
  readAccess, readSecretStates, type AccessChecks, type AccessDecisions, type AccessPath, type AccessPeople, type AccessRead, type SecretStates,
} from '../../securityAccess.ts'
import type { Fetch } from '../../useItemDetail.ts'

/** Read again this often while Security & access is shown, like Factory settings' operations read. */
export const ACCESS_REFRESH_MS = 60_000

/** One read as the screen holds it: the latest answer, and the last good data (kept when a later read fails). */
export interface Held<T> {
  read: AccessRead<T> | { state: 'loading' }
  last: T | null
  /** When this screen first saw GitHub not answering this read, while it still does (ISO time). */
  downSince?: string
}

export interface AccessReads {
  people: Held<AccessPeople>
  checks: Held<AccessChecks>
  decisions: Held<AccessDecisions>
  secrets: SecretStates
}

const LOADING = { read: { state: 'loading' as const }, last: null }
const INITIAL: AccessReads = { people: LOADING, checks: LOADING, decisions: LOADING, secrets: { signInWeb: null, reviewSecret: null } }

function hold<T>(prev: Held<T>, read: AccessRead<T>): Held<T> {
  const last = read.state === 'ok' ? read.data : read.state === 'down' || read.state === 'failed' ? prev.last : null
  return read.state === 'down' ? { read, last, downSince: prev.downSince ?? new Date().toISOString() } : { read, last }
}

/**
 * The three access reads and the console's secret states, at once and every ACCESS_REFRESH_MS while `enabled`, and again
 * when `key` changes (the switch, or who is signed in). A read GitHub could not serve keeps its last good data. Off
 * (offline) nothing is read.
 */
export function useAccess(enabled: boolean, f: Fetch, key: string): AccessReads {
  // Tagged with the key it was read for: another person (or the switch turned) never sees the last one's lists.
  const [got, setGot] = useState<{ key: string; reads: AccessReads }>({ key, reads: INITIAL })
  useEffect(() => {
    if (!enabled) return
    const ctl = new AbortController()
    const one = <T,>(path: AccessPath) => timed(s => readAccess<T>(path, f, s), ctl.signal, { state: 'failed' } as AccessRead<T>)
    const run = () => {
      void Promise.all([
        one<AccessPeople>('/v1/access/people'), one<AccessChecks>('/v1/access/checks'), one<AccessDecisions>('/v1/access/decisions'),
        timed(s => readSecretStates(f, s), ctl.signal, { signInWeb: null, reviewSecret: null } as SecretStates),
      ]).then(([people, checks, decisions, secrets]) => {
        if (ctl.signal.aborted) return
        setGot(before => {
          const prev = before.key === key ? before.reads : { ...INITIAL, secrets: before.reads.secrets }
          return {
            key,
            reads: {
              people: hold(prev.people, people), checks: hold(prev.checks, checks), decisions: hold(prev.decisions, decisions),
              secrets: secrets.signInWeb === null && secrets.reviewSecret === null ? prev.secrets : secrets,
            },
          }
        })
      })
    }
    const id = setInterval(run, ACCESS_REFRESH_MS)
    run()
    return () => { clearInterval(id); ctl.abort() }
  }, [enabled, f, key])
  return got.key === key ? got.reads : { ...INITIAL, secrets: got.reads.secrets }
}
