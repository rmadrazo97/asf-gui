// Adapted from Beautiful UI's `approval-card`: https://www.beautifului.dev/r/approval-card.json (MIT licence).
// Kept: the card (a surface with the ask as its heading), the padded body and the footer row of pill actions, primary
// last. Removed: the sample questions, the one-question-at-a-time slider, the odometer counter, the dismiss button and
// the glide menu; the console's own controls go in the body. Tokens are mapped onto this repo's (src/tailwind.css).
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../../lib/utils.ts'

/** The tinted strip tucked behind the card's top edge (approval-expired's): what became of the ask, or why it waits. */
export interface CardStrip { tone: 'neutral' | 'warn' | 'bad' | 'ok'; label: string; text?: ReactNode }

const STRIP_TONE: Record<CardStrip['tone'], string> = {
  neutral: 'bg-muted text-muted-foreground', warn: 'bg-warn-soft text-warn', bad: 'bg-bad-soft text-bad', ok: 'bg-ok-soft text-ok',
}

/** The strip on its own, so the lapsed card (approval-expired) can use it too. */
export function Strip({ strip }: { strip: CardStrip }) {
  return (
    <div className={cn('mx-4 -mb-2 rounded-t-[var(--r)] px-3 pt-1 pb-3 text-xs shadow-[0_0_0_1px_var(--line)]', STRIP_TONE[strip.tone])} data-strip={strip.tone}>
      <p className="m-0 flex min-w-0 items-baseline gap-1.5">
        <span className="shrink-0 font-medium">{strip.label}</span>
        {strip.text && <><span className="opacity-50" aria-hidden="true">·</span><span className="min-w-0 break-words opacity-90">{strip.text}</span></>}
      </p>
    </div>
  )
}

/**
 * One ask that waits on a person: a heading, the body (what it asks and the controls to answer it) and a footer whose
 * left side says where it stands and whose right side holds the actions.
 */
export function ApprovalCard({ label, heading, aside, strip, children, footer, status, className, ...props }: Omit<ComponentProps<'section'>, 'children'> & {
  /** The card's accessible name. */
  label: string
  heading?: ReactNode
  /** Beside the heading: an expiry tag. */
  aside?: ReactNode
  strip?: CardStrip | null
  children?: ReactNode
  /** The actions, primary last. */
  footer?: ReactNode
  /** Left of the actions: where the ask stands. */
  status?: ReactNode
}) {
  return (
    <div className="flex flex-col">
      {strip && <Strip strip={strip} />}
      <section aria-label={label} className={cn('relative grid gap-3 rounded-[var(--r)] border border-solid border-border bg-card shadow-[var(--shadow-sm,0_1px_2px_rgb(0_0_0/0.04))]', className)} {...props}>
        {(heading || aside) && (
          <div className="flex items-start gap-2 px-4 pt-4">
            {heading && <h3 className="m-0 min-w-0 flex-1 text-[14px] font-medium leading-snug text-foreground">{heading}</h3>}
            {aside && <span className="ml-auto shrink-0">{aside}</span>}
          </div>
        )}
        {children && <div className={cn('grid min-w-0 gap-3 px-4', !(heading || aside) && 'pt-4', !(footer || status) && 'pb-4')}>{children}</div>}
        {(footer || status) && (
          <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-0 border-t border-solid border-border px-4 py-2.5">
            <div className="min-w-0 text-xs text-muted-foreground">{status}</div>
            <div className="-mr-0.5 flex flex-wrap items-center justify-end gap-1.5">{footer}</div>
          </div>
        )}
      </section>
    </div>
  )
}
