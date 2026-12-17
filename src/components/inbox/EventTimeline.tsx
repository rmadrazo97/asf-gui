import { BotIcon, UserIcon } from 'lucide-react'
import type { ItemEvent } from '../../api.ts'
import { toEventRows } from '../../inbox.ts'
import { ago } from '../../live.ts'

/**
 * What happened to the open request, from its `status {key}` events: when, what (the factory's event, in words where the
 * console knows it, else its name as sent) and who acted. Never a narration line: every row is an event the factory logged.
 */
export function EventTimeline({ events, now, loading = false }: { events: readonly ItemEvent[] | null | undefined; now: number; loading?: boolean }) {
  if (loading) return <p className="m-0 text-[13px] text-muted-foreground">Loading…</p>
  const rows = toEventRows(events)
  if (!rows.length) return <p className="m-0 text-[13px] text-muted-foreground" data-events-empty>No events from the factory</p>
  return (
    <ol className="m-0 grid list-none gap-0 p-0" aria-label="Events" data-events>
      {rows.map((r, i) => (
        <li key={i} className="grid grid-cols-[1rem_minmax(0,1fr)_auto] items-baseline gap-x-2 border-0 border-b border-dashed border-border py-1.5 text-[13px] last:border-b-0" data-event>
          <span className="self-center text-faint" aria-hidden="true">
            {r.actor === 'factory' ? <BotIcon className="size-3.5" /> : r.actor ? <UserIcon className="size-3.5" /> : <span className="block size-1.5 rounded-full bg-current" />}
          </span>
          <span className="min-w-0 break-words">
            <span data-event-label>{r.label}</span>
            {r.actor && <span className="text-muted-foreground" data-event-actor> · {r.actor}</span>}
          </span>
          <span className="num text-xs text-faint" title={r.at ?? undefined}>{r.at ? ago(r.at, now) : ''}</span>
        </li>
      ))}
    </ol>
  )
}
