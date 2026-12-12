import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

/** The list row that opened the panel: an item or needs-you row marked as the current one. */
const OPEN_ROW = '[data-row][aria-current="true"], [data-need-row][aria-current="true"]'

/**
 * The detail panel's close handler, with a stable identity across renders (so the panel's Escape listener is
 * registered once per open panel). Closing moves keyboard focus back to the row in `list` that opened the panel.
 */
export function usePanelClose(list: RefObject<HTMLElement | null>, open: boolean, close: () => void): () => void {
  const latest = useRef(close)
  useLayoutEffect(() => { latest.current = close })
  const back = useRef<HTMLElement | null>(null)
  // Once the panel has closed, the opener row (still mounted, and shown again) takes focus.
  useEffect(() => {
    const el = back.current
    if (open || !el) return
    back.current = null
    if (el.isConnected) el.focus({ preventScroll: true })
  }, [open])
  return useCallback(() => {
    back.current = list.current?.querySelector<HTMLElement>(OPEN_ROW) ?? null
    latest.current()
  }, [list])
}
