// The Inbox review card's reads: the factory's `reviewCard {key}` and the reviews this page sent (src/review.ts).
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { readReviewCard, sentFor, subscribeSent, type CardRead } from '../../review.ts'
import type { ReviewCard } from '../../reviewApi.ts'
import type { Fetch } from '../../useItemDetail.ts'

/** The browser's fetch, bound, for a card shown with no DecideContext. */
export const fetchOf: Fetch = (u, i) => fetch(u, i)

/**
 * The factory's review card for `key`: read when shown and whenever `tick` changes, and on `reload` (after each review).
 * Nothing answered, or no card after one was read (a sign-in that ended, a refused read): the last card stays, so an
 * open panel and a typed note are never lost; the console server and the factory check again on the send.
 */
export function useReviewCard(key: string, f: Fetch, on: boolean, tick: unknown): { card: ReviewCard | null; loaded: boolean; reload: () => Promise<void> } {
  const [read, setRead] = useState<{ key: string; card: ReviewCard | null } | null>(null)
  const seq = useRef(0)
  const reload = useCallback(async () => {
    const n = ++seq.current
    const r = await readReviewCard(f, key)
    if (n !== seq.current) return
    setRead(prev => keep(prev, key, r))
  }, [f, key])
  useEffect(() => {
    if (!on) return
    const n = ++seq.current
    readReviewCard(f, key).then(r => {
      if (n !== seq.current) return
      setRead(prev => keep(prev, key, r))
    })
  }, [on, f, key, tick])
  return { card: read?.key === key ? read.card : null, loaded: read?.key === key, reload }
}

/** The card after a read: the new one, else the last one read for this key. */
function keep(prev: { key: string; card: ReviewCard | null } | null, key: string, r: CardRead): { key: string; card: ReviewCard | null } {
  if (r.state === 'ok' && r.card) return { key, card: r.card }
  return prev?.key === key && prev.card ? prev : { key, card: null }
}

/** The reviews this page sent for `key` (kept for the page's life). */
export const useSentReviews = (key: string) => useSyncExternalStore(subscribeSent, () => sentFor(key), () => sentFor(key))
