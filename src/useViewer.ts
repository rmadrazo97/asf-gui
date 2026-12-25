import { useContext } from 'react'
import { DecideContext } from './decide.ts'
import { useWhoami } from './useWhoami.ts'
import { toViewer, type Viewer } from './viewer.ts'

/**
 * Who is looking and what they may do, for a control outside the Inbox (the header's Pause and Resume, the New request
 * box): the same session, whoami and view-only flag the Inbox reads. With no console server (no provider) every action is a
 * command to copy. `refresh` reads whoami again.
 */
export function useViewer(viewOnly: boolean): { viewer: Viewer; refresh: () => Promise<void> } {
  const decide = useContext(DecideContext)
  const who = useWhoami(decide ? decide.session : null, viewOnly, decide?.fetcher)
  const viewer: Viewer = decide ? toViewer(decide.session, who.whoami, viewOnly)
    : viewOnly ? { kind: 'remote' } : { kind: 'off', reason: 'Read-only here: copy the command' }
  return { viewer, refresh: who.refresh }
}
