// Adapted from Beautiful UI's `entity-chip`: https://www.beautifului.dev/r/entity-chip.json (MIT licence).
// Changes: the monogram takes the app's colour variables (--c1, --c2, see src/apps/view.ts) and is a plain dot when it
// has no glyph; the foundation tokens are mapped onto this repo's (src/tailwind.css).
import type { CSSProperties, ReactNode } from 'react'
import { cn } from '../../lib/utils.ts'

/** Monogram mark: a coloured disc with an initial or a short glyph, or a dot with none. */
export function Monogram({ children, className, style }: { children?: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <span aria-hidden="true" style={{ background: 'linear-gradient(150deg, var(--c1, var(--faint)), var(--c2, var(--faint)))', ...style }}
      className={cn('flex size-2.5 shrink-0 items-center justify-center rounded-[3px] text-[9px] font-semibold leading-none text-white', children != null && 'size-4 rounded-full', className)}>
      {children}
    </span>
  )
}

/** Inline entity reference: a monogram and a name in a soft pill. Names an app or an actor; no state. */
export function EntityChip({ name, monogram, className, style }: { name: string; monogram?: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <span style={style} className={cn('inline-flex max-w-full items-center gap-1.5 rounded-full bg-muted py-px pr-2 pl-1.5 align-middle shadow-[0_0_0_1px_var(--line)]', className)}>
      <Monogram>{monogram}</Monogram>
      <span className="truncate text-xs font-medium text-foreground">{name}</span>
    </span>
  )
}
