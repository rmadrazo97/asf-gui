// Adapted from Beautiful UI's `segmented-control`: https://www.beautifului.dev/r/segmented-control.json (MIT licence).
// Changes: buttons with aria-pressed in a labelled group (a filter, not tabs), an optional count per segment, the
// foundation tokens mapped onto this repo's (src/tailwind.css), no slide with reduced motion, and its own button reset
// (preflight is off, src/tailwind.css).
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils.ts'

export interface Segment<T extends string> { value: T; label: string; count?: string | null; icon?: ReactNode }

/** Segmented control: equal-width segments, a sliding thumb under the one picked. */
export function SegmentedControl<T extends string>({ options, value, onChange, label, className }: {
  options: readonly Segment<T>[]; value: T; onChange: (v: T) => void
  /** What the group picks, for screen readers. */
  label: string; className?: string
}) {
  const index = Math.max(0, options.findIndex(o => o.value === value))
  return (
    <div role="group" aria-label={label} data-segmented
      className={cn('relative inline-grid min-h-8 select-none rounded-full bg-muted p-0.5', className)}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(max-content, 1fr))` }}>
      <span aria-hidden="true"
        className="absolute inset-y-0.5 rounded-full bg-card shadow-[0_0_0_1px_var(--line)] transition-transform duration-200 motion-reduce:transition-none"
        style={{
          width: `calc((100% - 4px) / ${options.length})`, left: 2, transform: `translateX(${index * 100}%)`,
          transitionTimingFunction: 'cubic-bezier(0.23, 1, 0.32, 1)',
        }} />
      {options.map(o => (
        // The button strips its own chrome, so it is transparent over the thumb outside `.inbox` too. Its colour sits on
        // the inner span: the unlayered `button { color: inherit }` in styles.css beats any utility on the button.
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)} data-filter={o.value}
          className="group relative z-10 inline-flex cursor-pointer items-center justify-center rounded-full border-0 bg-transparent px-3 py-1 whitespace-nowrap">
          <span data-segment-label className={cn(
            'inline-flex items-center gap-1.5 text-[13px] font-medium transition-colors duration-150 motion-reduce:transition-none',
            o.value === value ? 'text-foreground' : 'text-muted-foreground group-hover:text-foreground',
          )}>
            {o.icon}<span className="text-[13px] font-medium">{o.label}</span>{o.count != null && <span className="num text-xs text-faint" data-filter-count>{o.count}</span>}
          </span>
        </button>
      ))}
    </div>
  )
}
