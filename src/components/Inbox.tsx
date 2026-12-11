import { SearchIcon } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ConsoleData } from '../data.ts'
import { CHIPS, chipCounts, chipOf, DAY_GROUPS, dayGroup, matches, stateSentence, type Chip } from '../inbox.ts'
import { useItemDetail, type Fetch } from '../useItemDetail.ts'
import { ItemDetailPanel } from './ItemDetailPanel.tsx'
import { ItemRow } from './ItemRow.tsx'
import { StatusChip } from './StatusChip.tsx'
import { Input } from './ui/input.tsx'

/** The current time, ticking every 30 s, unless a fixed time is given (tests). */
function useNow(fixed?: number): number {
  const [now, setNow] = useState(() => fixed ?? Date.now())
  useEffect(() => {
    if (fixed !== undefined) return
    const id = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [fixed])
  return fixed ?? now
}

/** The console home: status chips, search, items by day, and the detail panel beside the list. */
export function Inbox({ d, now: fixedNow, fetcher }: { d: ConsoleData; now?: number; fetcher?: Fetch }) {
  const now = useNow(fixedNow)
  const [query, setQuery] = useState('')
  const [chip, setChip] = useState<Chip | null>(null)
  const [openKey, setOpenKey] = useState<string | null>(null)
  const close = useCallback(() => setOpenKey(null), [])
  const paused = d.paused === true

  const found = useMemo(() => d.items.filter(i => matches(i, query, paused)), [d.items, query, paused])
  const counts = chipCounts(found, paused)
  const shown = chip ? found.filter(i => chipOf(i, paused) === chip) : found
  const open = d.items.find(i => i.key === openKey) ?? null
  const { detail, explain } = useItemDetail(open?.key ?? null, fetcher)

  return (
    <div className="inbox grid gap-4">
      <div className="head"><div><h1>Inbox</h1><p className="lede">{`What needs you on ${d.app}, newest first. The console is read-only: actions are commands to copy.`}</p></div></div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by status">
        {CHIPS.map(([id, label]) => (
          <StatusChip key={id} label={label} count={counts[id]} selected={chip === id} onSelect={() => setChip(c => (c === id ? null : id))} />
        ))}
        <label className="relative ml-auto w-full max-w-72">
          <span className="sr-only">Search items</span>
          <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden="true" />
          <Input type="search" placeholder="Search items" value={query} onChange={e => setQuery(e.target.value)} className="pl-8" />
        </label>
      </div>
      <div className={open ? 'inbox-split grid items-start gap-4' : 'grid gap-4'} data-split={open ? 'open' : 'closed'}>
        <div className="grid min-w-0 gap-4" data-list>
          {shown.length === 0 && <p className="card card-b text-muted-foreground" data-no-match>No items match</p>}
          {DAY_GROUPS.map(g => {
            const rows = shown.filter(i => dayGroup(i.updatedAt, now) === g)
            if (!rows.length) return null
            return (
              <section key={g} className="card overflow-hidden" aria-label={g} data-group={g}>
                <div className="card-h"><h2>{g}</h2><span className="hint">{rows.length}</span></div>
                <div>
                  {rows.map(i => (
                    <ItemRow key={i.key} itemKey={i.key} title={i.title} sentence={stateSentence(i, paused)} app={i.app}
                      updatedAt={i.updatedAt} now={now} fallbackTime={i.updated} selected={i.key === openKey} onOpen={() => setOpenKey(i.key)} />
                  ))}
                </div>
              </section>
            )
          })}
        </div>
        {open && <ItemDetailPanel item={open} detail={detail} explain={explain} paused={paused} now={now} onClose={close} />}
      </div>
    </div>
  )
}
