import { cn } from '../lib/utils.ts'

/** A filter chip with a count; a toggle button. Selecting the selected chip clears the filter (the parent decides). */
export function StatusChip({ label, count, selected, onSelect, badge }: {
  label: string; count: number; selected: boolean; onSelect: () => void
  /** The needs-you count badge (Waiting on you only); hidden when undefined. */
  badge?: number
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      data-chip={label}
      onClick={onSelect}
      className={cn(
        'group inline-flex items-center gap-2 rounded-full border px-3 py-1 cursor-pointer transition-colors',
        selected ? 'border-primary bg-accent' : 'border-border bg-card hover:bg-muted',
      )}
    >
      <span className={cn('text-[13px] font-medium', selected ? 'text-foreground' : 'text-muted-foreground group-hover:text-foreground')}>{label}</span>
      <span className={cn('num rounded-full px-1.5 text-xs font-semibold', selected ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground')}>{count}</span>
      {badge !== undefined && (
        <span className="num rounded-full bg-[var(--bad)] px-1.5 text-xs font-semibold text-[var(--panel)]" data-needs-count title="needs-you rows">{badge}</span>
      )}
    </button>
  )
}
