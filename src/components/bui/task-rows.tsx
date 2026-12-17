// Adapted from Beautiful UI's `task-rows`: https://www.beautifului.dev/r/task-rows.json (MIT licence).
// Kept: the list grammar (hairline-divided rows with a status badge in front), the spinner ring and the round badges.
// Removed: the sample rows, the self-running demo sequence and the expandable details. Icons are lucide; the
// foundation tokens are mapped onto this repo's (src/tailwind.css); the ring does not spin with reduced motion.
import { CheckIcon, XIcon } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../../lib/utils.ts'

/** The list: one `<ul>`, its rows divided by hairlines. */
export function TaskRows({ className, ...props }: ComponentProps<'ul'>) {
  return <ul className={cn('m-0 flex list-none flex-col p-0', className)} {...props} />
}

/** One row: a `<li>`, hover and selected backgrounds. */
export function TaskRow({ className, selected = false, ...props }: ComponentProps<'li'> & { selected?: boolean }) {
  return <li className={cn('border-0 border-b border-solid border-border transition-colors duration-150 last:border-b-0 motion-reduce:transition-none',
    selected ? 'bg-accent' : 'hover:bg-muted', className)} {...props} />
}

/** A ring with a short label inside (a step or a percentage); `active` turns an arc around it. */
export function SpinnerRing({ active = false, children }: { active?: boolean; children?: ReactNode }) {
  const size = 24, stroke = 2, r = (size - stroke) / 2, c = 2 * Math.PI * r
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className={cn('absolute inset-0', active && 'bui-spin')} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        {active && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--faint)" strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${c * 0.28} ${c * 0.72}`} />}
      </svg>
      <span className="relative text-[9.5px] font-semibold tabular-nums text-foreground">{children}</span>
    </span>
  )
}

/** A round badge: a check for done, a cross for failed. */
export function TaskBadge({ tone }: { tone: 'done' | 'failed' }) {
  const Icon = tone === 'done' ? CheckIcon : XIcon
  return (
    <span className={cn('flex size-5.5 shrink-0 items-center justify-center rounded-full', tone === 'done' ? 'bg-ok-soft text-ok' : 'bg-bad-soft text-bad')}>
      <Icon className="size-3" strokeWidth={3} aria-hidden="true" />
    </span>
  )
}
