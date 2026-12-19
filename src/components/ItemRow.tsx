import type { ReactNode } from 'react'
import { useAppLabel } from '../apps/label.ts'
import { ago } from '../live.ts'
import { cn } from '../lib/utils.ts'
import { Badge } from './ui/badge.tsx'

export interface ItemRowProps {
  itemKey: string
  title: string | null | undefined
  sentence: string
  app: string | null | undefined
  /** ISO time of the last change; shown relative to `now`. */
  updatedAt: string | null | undefined
  now: number
  /** Shown when there is no `updatedAt` (sample data keeps a ready-made text). */
  fallbackTime?: string
  selected: boolean
  onOpen: () => void
  /** Small tags shown before the app badge (a run's state and origin on Runs and Agents). */
  tags?: ReactNode
}

/**
 * One row of Agents and Runs: title, one-line sentence, app badge and relative time. A button: click or Enter opens it.
 * The row is its own size container: narrower than 36rem (a phone, or beside an open panel) the title and sentence take
 * the first line and the tags, app and time wrap under them, so the title never shrinks to nothing.
 */
export function ItemRow({ itemKey, title, sentence, app, updatedAt, now, fallbackTime, selected, onOpen, tags }: ItemRowProps) {
  const t = title && title.trim() && title !== '(no title)' ? title : itemKey
  const when = updatedAt ? ago(updatedAt, now) : fallbackTime ?? '—'
  const labelOf = useAppLabel()
  return (
    <button
      type="button"
      data-row={itemKey}
      aria-current={selected ? 'true' : undefined}
      onClick={onOpen}
      className={cn(
        // The row owns its button reset (Tailwind runs without preflight): no default border apart from its divider,
        // inherited font and colour, and token backgrounds for rest (surface), hover and selected.
        '@container flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 text-left cursor-pointer border-0 border-solid border-b border-border last:border-b-0 [font:inherit] text-inherit transition-colors',
        selected ? 'bg-accent' : 'bg-card hover:bg-muted',
      )}
    >
      <span className="min-w-0 flex-1 @max-xl:basis-full" data-head>
        <span className="block truncate font-medium text-foreground">{t}</span>
        <span className="block truncate text-[13px] text-muted-foreground" data-sentence>{sentence}</span>
      </span>
      {tags && <span className="flex shrink-0 items-center gap-1.5" data-tags>{tags}</span>}
      <Badge variant="outline" className={cn('text-muted-foreground', (!app || labelOf(app) === app) && 'mono')} data-app>{app ? labelOf(app) : '—'}</Badge>
      <span className="w-24 shrink-0 text-right text-xs text-faint num @max-xl:ml-auto @max-xl:w-auto" data-time>{when}</span>
    </button>
  )
}
