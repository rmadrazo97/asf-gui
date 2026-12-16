// Small helpers the All apps components share.
import type { CSSProperties } from 'react'
import { COLORS, type AppCard } from './model.ts'

/** The gradient ends of an app's colour, as the CSS variables its card reads. */
export const colorVars = (app: Pick<AppCard, 'color'>): CSSProperties => ({ '--c1': COLORS[app.color][0], '--c2': COLORS[app.color][1] } as CSSProperties)

/** True when the person asked for less motion; false where that can't be read. */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
