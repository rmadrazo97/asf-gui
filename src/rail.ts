import { useCallback, useEffect, useState } from 'react'

/** localStorage key of the wide-screen rail state; same prefix as the theme key. */
export const RAIL_KEY = 'asf-console.rail'
/** Below 1024 px the rail is an overlay drawer instead of a column. */
export const NARROW_QUERY = '(max-width: 1023px)'

/** The saved rail state; expanded when nothing (or something unknown) is saved, or storage is unavailable. */
export function readRailCollapsed(): boolean {
  try { return globalThis.localStorage?.getItem(RAIL_KEY) === 'collapsed' } catch { return false }
}

function writeRailCollapsed(collapsed: boolean) {
  try { globalThis.localStorage?.setItem(RAIL_KEY, collapsed ? 'collapsed' : 'expanded') } catch { /* storage off: keep the state for this page only */ }
}

/** True while focus is in a text field, where Cmd/Ctrl+B belongs to the user (the same guard ItemDetailPanel uses for Escape). */
export function isTyping(el: Element | null): boolean {
  return el instanceof HTMLElement && (el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')
}

/** True for Cmd+B (macOS) or Ctrl+B (others). */
export function isRailShortcut(e: KeyboardEvent): boolean {
  return (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'b'
}

function useNarrow(): boolean {
  const mq = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(NARROW_QUERY) : null
  const [narrow, setNarrow] = useState(() => mq()?.matches ?? false)
  useEffect(() => {
    const m = mq()
    if (!m) return
    const on = () => setNarrow(m.matches)
    on()
    m.addEventListener?.('change', on)
    return () => m.removeEventListener?.('change', on)
  }, [])
  return narrow
}

export type Rail = {
  /** The saved wide-screen state. */
  collapsed: boolean
  /** The viewport is below 1024 px: the rail is a drawer. */
  narrow: boolean
  /** The drawer is open (narrow screens only). */
  drawerOpen: boolean
  toggle: () => void
  setDrawerOpen: (open: boolean) => void
}

/**
 * The side rail: collapsed or expanded on wide screens (kept in localStorage), an overlay drawer below 1024 px.
 * Cmd/Ctrl+B toggles whichever applies, except while typing in a field; a held key toggles once.
 */
export function useRail(): Rail {
  const [collapsed, setCollapsed] = useState(readRailCollapsed)
  const narrow = useNarrow()
  const [open, setDrawerOpen] = useState(false)
  // The drawer shows only on narrow screens; on wide screens it is always closed.
  const drawerOpen = narrow && open
  const toggle = useCallback(() => setCollapsed(c => { writeRailCollapsed(!c); return !c }), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isRailShortcut(e) || isTyping(document.activeElement)) return
      e.preventDefault()
      // Holding the keys down toggles once: auto-repeated keydowns are ignored.
      if (e.repeat) return
      if (narrow) setDrawerOpen(o => !o)
      else toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [narrow, toggle])

  return { collapsed, narrow, drawerOpen, toggle, setDrawerOpen }
}
