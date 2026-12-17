// Adapted from Beautiful UI's `shimmer`: https://www.beautifului.dev/r/shimmer.json (MIT licence).
// Changes: the gradient and its animation are the `.bui-shimmer` rule in src/styles.css (still with reduced motion),
// and `ShimmerBar` adds a skeleton bar for rows that are still loading.
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils.ts'

/** Shimmering label: says the console is still reading. */
export function Shimmer({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('bui-shimmer inline-block', className)}>{children}</span>
}

/** A skeleton bar the shape of a line of text. */
export function ShimmerBar({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn('bui-shimmer-bar block h-3 rounded-full', className)} />
}
