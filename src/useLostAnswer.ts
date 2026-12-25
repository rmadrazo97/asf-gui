// An action whose answer was lost (src/decide.ts, `maybe`): it may have been taken, so its buttons stay off until the item
// (or, where the item is not read by itself, the factory's status) has been read again after it.
import { createContext, useContext, useState, type Dispatch, type SetStateAction } from 'react'
import type { ItemDetail } from './live.ts'

/** When the item was last read well; null when the last read failed; undefined when this place does not read the item. */
export const readAt = (d: ItemDetail): number | null | undefined => d.state === 'ok' ? (d.stale ? null : d.at) : undefined

/** The same for the factory's status, which lists every item: when it was last read well, or null when the last read failed. */
export const FactoryRead = createContext<number | null | undefined>(undefined)

export const LOST = 'The answer was lost, so this may have been done.'

/** `by`: the action that lost its answer, which says so. */
interface Lost { since: number; reading: boolean; by: string }
export type LostMap = Readonly<Record<string, Lost>>
/** What lost its answer, by item key (or `pause`, `request`, `bulk`). Held by the page, so closing an item forgets nothing. */
export const LostAnswers = createContext<readonly [LostMap, Dispatch<SetStateAction<LostMap>>] | null>(null)

export interface LostAnswer {
  /** No button may be offered: the item has not been read again yet. */
  held: boolean
  /** What to say; null when no answer of this action was lost. */
  text: string | null
  /** An answer was lost now: reads again with `reread`. `item`: the item and action it was, when not this one's own. */
  lose: (reread?: () => Promise<void>, item?: { id: string; by: string }) => Promise<void>
  clear: () => void
}

/**
 * `id`: the item, held for every action on it. `by`: this action. `item`: the item's `readAt`; with none (undefined), the
 * factory's status stands in, so a read that fails keeps the button off.
 */
export function useLostAnswer(id: string, by: string, item?: number | null): LostAnswer {
  const own = useState<LostMap>({})
  const [all, setAll] = useContext(LostAnswers) ?? own
  const factory = useContext(FactoryRead)
  const at = item === undefined ? factory : item
  const lost = all[id]
  const held = !!lost && (lost.reading || (at !== undefined && (at === null || at < lost.since)))
  // Once read again it is said only where it was seen held: an item opened later was read after it anyway.
  const [seen, setSeen] = useState<number | null>(null)
  if (held && seen !== lost.since) setSeen(lost.since)
  const says = !!lost && lost.by === by && (held || seen === lost.since)
  return {
    held,
    text: says ? `${LOST} ${held ? 'It can be sent again once the item has been read again.' : 'It was read again: check where it stands before you send it again.'}` : null,
    lose: async (reread, other) => {
      const since = Date.now()
      const set = (reading: boolean) => setAll(m => {
        const next = { ...m }
        for (const [k, v] of [[id, by], ...(other ? [[other.id, other.by]] : [])]) if (reading || m[k]?.since === since) next[k] = { since, reading, by: v }
        return next
      })
      set(true)
      await reread?.().catch(() => {})
      set(false)
    },
    clear: () => setAll(m => { const { [id]: _, ...rest } = m; return rest }),
  }
}
