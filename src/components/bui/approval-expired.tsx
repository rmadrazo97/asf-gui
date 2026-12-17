// Adapted from Beautiful UI's `approval-expired`: https://www.beautifului.dev/r/approval-expired.json (MIT licence).
// Kept: an ask that is over never ends as a dead button; the strip behind its top edge takes the outcome's tint and says
// what became of it, and the card folds to one muted line with a disc. Removed: the self-running storyboard, the
// countdown, the sample order and its tile, and the Undo button (undo is CLI only here). Tokens are this repo's.
import { CheckIcon, HourglassIcon, Undo2Icon, XIcon, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils.ts'
import { Strip, type CardStrip } from './approval-card.tsx'

/** What became of an ask. */
export type Lapse = 'merged' | 'cancelled' | 'expired' | 'taken-back' | 'failed'

const LAPSE: Record<Lapse, { tone: CardStrip['tone']; label: string; icon: LucideIcon }> = {
  merged: { tone: 'ok', label: 'Merged', icon: CheckIcon },
  cancelled: { tone: 'neutral', label: 'Cancelled', icon: XIcon },
  expired: { tone: 'warn', label: 'Expired', icon: HourglassIcon },
  'taken-back': { tone: 'neutral', label: 'Taken back', icon: Undo2Icon },
  failed: { tone: 'bad', label: 'Failed', icon: XIcon },
}

/** A finished ask: the tinted strip with its outcome and one line saying what is left to do, if anything. */
export function ApprovalExpired({ lapse, why, children, footer }: {
  lapse: Lapse
  /** Beside the outcome in the strip: the reason, as sent. */
  why?: ReactNode
  /** The folded line. */
  children: ReactNode
  /** The one way on (a link or a command), when there is one. */
  footer?: ReactNode
}) {
  const l = LAPSE[lapse]
  const Icon = l.icon
  return (
    <div className="flex flex-col" data-lapse={lapse}>
      <Strip strip={{ tone: l.tone, label: l.label, text: why }} />
      <section aria-label={l.label} className="grid gap-2 rounded-[var(--r)] border border-solid border-border bg-card px-4 py-3">
        <p className="m-0 flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground">
          <span className={cn('flex size-4 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground')} aria-hidden="true">
            <Icon className="size-2.5" strokeWidth={3.2} />
          </span>
          <span className="min-w-0 break-words">{children}</span>
        </p>
        {footer}
      </section>
    </div>
  )
}
