// Adapted from Beautiful UI's `selection-actions`: https://www.beautifului.dev/r/selection-actions.json (MIT licence).
// Kept: the bar's grammar (a pill whose controls sit at a small inset, hairline separators between groups, one solid
// affirm, quiet secondary actions, and a busy state of a spinner beside a shimmering label). Removed: the text passage,
// the anchoring under a text selection, the prompt box, the streamed rewrite and the expand menu; the console puts
// its own actions in the bar. Icons are lucide; the tokens are mapped onto this repo's (src/tailwind.css); the
// spinner and shimmer stand still with reduced motion.
import { LoaderCircleIcon, XIcon } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../../lib/utils.ts'
import { Shimmer } from './shimmer.tsx'

/** A quiet action in the bar; `tone="solid"` is the one affirm, `tone="bad"` a destructive one. */
export function SelectionButton({ className, tone = 'quiet', children, ...props }: ComponentProps<'button'> & { tone?: 'quiet' | 'solid' | 'bad' }) {
  return (
    <button type="button" className={cn(
      'inline-flex h-7 shrink-0 cursor-pointer items-center rounded-full border-0 px-2.5 text-[12.5px] [font:inherit] transition-[background-color,opacity,scale] duration-150 active:scale-[0.96] disabled:cursor-default disabled:opacity-50 motion-reduce:transition-none',
      tone === 'solid' ? 'bg-foreground hover:opacity-90' : tone === 'bad' ? 'bg-bad-soft hover:opacity-90' : 'bg-transparent hover:bg-muted',
      className,
    )} {...props}>
      {/* The colour sits on a span: the unlayered `button { color: inherit }` beats utilities on the button. */}
      <span className={cn('inline-flex items-center gap-1 text-[12.5px] [&_svg]:size-3.5', tone === 'solid' ? 'text-background' : tone === 'bad' ? 'text-bad' : 'text-foreground')}>{children}</span>
    </button>
  )
}

/** A hairline between groups of controls. */
export const SelectionSeparator = () => <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-border" />

/**
 * The selection bar: what is selected (`lead`), then the actions; while `busy`, a spinner and its shimmering label
 * instead. `onClear` adds the clear control at the end.
 */
export function SelectionActions({ label, lead, children, busy, onClear, clearLabel = 'Clear', className, ...props }: Omit<ComponentProps<'section'>, 'children'> & {
  /** The bar's accessible name. */
  label: string
  lead: ReactNode
  children?: ReactNode
  /** Shown with a spinner in place of the actions while something runs. */
  busy?: ReactNode
  onClear?: () => void
  clearLabel?: string
}) {
  return (
    <section aria-label={label} className={cn(
      'flex min-h-9 w-fit max-w-full flex-wrap items-center gap-0.5 rounded-[18px] bg-card p-1 text-foreground shadow-[0_0_0_1px_var(--line),0_8px_24px_-12px_rgb(0_0_0/0.25)]',
      className,
    )} {...props}>
      <span className="px-2.5 text-[12.5px] font-medium" data-selection-lead>{lead}</span>
      {busy ? (
        <>
          <SelectionSeparator />
          <span role="status" className="inline-flex h-7 items-center gap-1.5 px-2.5 text-[12.5px] text-muted-foreground" data-selection-busy>
            <LoaderCircleIcon className="bui-spin size-3" aria-hidden="true" />
            <Shimmer className="text-[12.5px]">{busy}</Shimmer>
          </span>
        </>
      ) : children && <><SelectionSeparator />{children}</>}
      {onClear && !busy && (
        <>
          <SelectionSeparator />
          <SelectionButton onClick={onClear} data-selection-clear><XIcon aria-hidden="true" />{clearLabel}</SelectionButton>
        </>
      )}
    </section>
  )
}
