// An action whose answer was lost (src/decide.ts, `maybe`): it may have been taken, so its buttons stay off until the item
// has been read again after it.
import { useState } from 'react'
import type { ItemDetail } from './live.ts'

/** When the item was last read well; null when the last read failed; undefined when this place does not read the item. */
export const readAt = (d: ItemDetail): number | null | undefined => d.state === 'ok' ? (d.stale ? null : d.at) : undefined

export const LOST = 'The answer was lost, so this may have been done.'

export interface LostAnswer {
  /** No button may be offered: the item has not been read again yet. */
  held: boolean
  /** What to say; null when no answer was lost. */
  text: string | null
  /** An answer was lost now: reads again with `reread`. */
  lose: (reread?: () => Promise<void>) => Promise<void>
  clear: () => void
}

/** `at`: `readAt` of the item. With none (undefined), it holds only until `reread` settles. */
export function useLostAnswer(at: number | null | undefined): LostAnswer {
  const [lost, setLost] = useState<{ since: number; reading: boolean } | null>(null)
  const held = !!lost && (lost.reading || (at !== undefined && (at === null || at < lost.since)))
  return {
    held,
    text: lost && `${LOST} ${held ? 'It can be sent again once the item has been read again.' : 'It was read again: check where it stands before you send it again.'}`,
    lose: async reread => {
      const since = Date.now()
      setLost({ since, reading: true })
      await reread?.().catch(() => {})
      setLost(l => (l?.since === since ? { since, reading: false } : l))
    },
    clear: () => setLost(null),
  }
}
