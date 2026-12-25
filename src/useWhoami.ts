import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { DecideContext, fetchWhoami, type ConsoleSession, type ConsoleWhoami } from './decide.ts'
import type { Fetch } from './useItemDetail.ts'

/** whoami is read again this often, and never on the 15 s tick of the other reads. */
export const WHOAMI_MS = 60_000
/** A whoami that could not be read is read again this soon, up to WHOAMI_RETRIES times, before the next 60 s tick. */
export const WHOAMI_RETRY_MS = 5_000
export const WHOAMI_RETRIES = 3

/** What whoami is read for: the session's state and end. A new sign-in, a sign-out or a new end reads it again. */
const sessionKey = (s: ConsoleSession | null | undefined): string | null =>
  s && s.decide !== 'off' ? `${s.decide} ${s.decisions ?? ''} ${s.expiresAt ?? ''}` : null

/**
 * Who the person here is (POST /_console/whoami), read when the session changes, every 60 s, and on `refresh` (after
 * each action), and 5 s after an answer that could not be read (three times at most, then on the 60 s tick). Nothing is read on a view-only remote page, before the session is known, or while acting here is off: the
 * viewer does not need whoami then (src/viewer.ts). An answer about an older session is dropped. An answer that the
 * sign-in is gone reads the session again (the provider's `reload`).
 */
export function useWhoami(session: ConsoleSession | null | undefined, viewOnly: boolean, f?: Fetch): { whoami: ConsoleWhoami | null; refresh: () => Promise<void> } {
  const key = viewOnly ? null : sessionKey(session)
  const [read, setRead] = useState<{ key: string; v: ConsoleWhoami } | null>(null)
  const latest = useRef<(() => Promise<void>) | null>(null)
  const api = useContext(DecideContext)
  const compared = api?.whoami
  useEffect(() => {
    if (!key) return
    const go = f ?? ((i: string, init?: RequestInit) => fetch(i, init))
    let live = true
    let retry: ReturnType<typeof setTimeout> | null = null
    let tries = 0
    const load = async () => {
      const v = await (compared ? compared() : fetchWhoami(go))
      // Null: someone else is signed in now, and the page is being loaded again (useDecideApi).
      if (!live || !v) return
      setRead({ key, v })
      if (retry) clearTimeout(retry)
      retry = null
      if (v.viewer !== 'unknown') tries = 0
      else if (tries < WHOAMI_RETRIES) {
        tries++
        retry = setTimeout(() => { retry = null; void load() }, WHOAMI_RETRY_MS)
      }
    }
    latest.current = load
    void load()
    const t = setInterval(() => { void load() }, WHOAMI_MS)
    return () => { live = false; clearInterval(t); if (retry) clearTimeout(retry); latest.current = null }
  }, [key, f, compared])
  const refresh = useCallback(() => latest.current?.() ?? Promise.resolve(), [])
  const whoami = key && read?.key === key ? read.v : null
  // whoami found the sign-in gone (GitHub no longer takes the token, the grant was revoked): read the session again, so
  // every page that reads whoami (the sidebar on each one, the Inbox, the header's controls) stops showing Signed in.
  const reloadSession = api?.reload
  // On the remote address a signed-out whoami says `remote`.
  const gone = session?.decide === 'signed-in' && (whoami?.viewer === 'signed-out' || whoami?.viewer === 'remote')
  useEffect(() => { if (gone) void reloadSession?.() }, [gone, reloadSession])
  return { whoami, refresh }
}
