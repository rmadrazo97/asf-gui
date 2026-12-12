import { SearchIcon } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ConsoleData, Item, Need } from '../data.ts'
import { CHIPS, chipCounts, chipOf, DAY_GROUPS, dayGroup, matches, NEED_CHIP, needIdentity, needMatches, needSentence, orderNeeds, stateSentence, type Chip } from '../inbox.ts'
import { requestCommand } from '../live.ts'
import { useItemDetail, type Fetch } from '../useItemDetail.ts'
import { useNow } from '../useNow.ts'
import { usePanelClose } from '../usePanelClose.ts'
import { Cmd } from './CopyCommand.tsx'
import { ItemDetailPanel } from './ItemDetailPanel.tsx'
import { ItemRow } from './ItemRow.tsx'
import { StatusChip } from './StatusChip.tsx'
import { Input } from './ui/input.tsx'

/** The item a needs-you row is about, or a stand-in built only from the row when no listed item has its key. */
function itemForNeed(n: Need, items: Item[]): Item {
  return items.find(i => i.key === n.key) ?? {
    key: n.key, title: n.text, state: '', run: null, route: null, agent: null, pr: null, tier: n.tier ?? null, wait: null,
    updated: '—', steps: null, app: n.app ?? null, updatedAt: null,
  }
}

/** "9 items · running 2 · in review 2 · …": the item total and the per-state counts the old Work board showed. */
function stateCounts(items: Item[]): string {
  const by = new Map<string, number>()
  for (const i of items) by.set(i.state, (by.get(i.state) ?? 0) + 1)
  return [`${items.length} ${items.length === 1 ? 'item' : 'items'}`, ...[...by].map(([st, n]) => `${st.replaceAll('_', ' ')} ${n}`)].join(' · ')
}

/** Which row is open: an item by key, or a needs-you row by its identity (see `needIdentity`). */
type Open = { type: 'item'; key: string } | { type: 'need'; id: string }

/**
 * The console home: status chips, search, the needs-you rows under Waiting on you, every item by day,
 * and the shared detail panel beside the list.
 */
export function Home({ d, now: fixedNow, fetcher, link = null, onLink, loaded = true }: {
  d: ConsoleData; now?: number; fetcher?: Fetch
  /** The item a deep link (`#home/GH-12`) opens; `onLink` reports the open item row (null for none or a needs-you row). */
  link?: string | null; onLink?: (key: string | null) => void
  /** The data has loaded (not the sample shown while connecting), so an unlisted deep-link key can be dropped. */
  loaded?: boolean
}) {
  const now = useNow(fixedNow)
  const [query, setQuery] = useState('')
  const [chip, setChip] = useState<Chip | null>(null)
  const [opened, setOpened] = useState<Open | null>(link ? { type: 'item', key: link } : null)
  const [expanded, setExpanded] = useState(false)
  // A new deep link opens its item (or closes the panel); links this screen wrote itself are already open.
  const [linked, setLinked] = useState(link)
  if (link !== linked) {
    setLinked(link)
    setOpened(link ? { type: 'item', key: link } : null)
  }
  const open = (o: Open | null) => {
    const key = o?.type === 'item' ? o.key : null
    setOpened(o)
    if (onLink) { setLinked(key); onLink(key) }
  }
  const close = useCallback(() => {
    setOpened(null)
    if (onLink) { setLinked(null); onLink(null) }
  }, [onLink])
  const paused = d.paused === true
  const needsWhy = d.unavailable?.['needs-you']

  const found = useMemo(() => d.items.filter(i => matches(i, query, paused)), [d.items, query, paused])
  const foundNeeds = useMemo(() => (needsWhy ? [] : orderNeeds(d.needs).filter(({ need }) => needMatches(need, query))), [d.needs, needsWhy, query])
  const counts = chipCounts(found, paused)
  counts[NEED_CHIP] += foundNeeds.length
  const shown = chip ? found.filter(i => chipOf(i, paused) === chip) : found
  const shownNeeds = !chip || chip === NEED_CHIP ? foundNeeds : []
  const showNeedsState = !!needsWhy && (!chip || chip === NEED_CHIP)

  const openNeed = opened?.type === 'need' && !needsWhy ? d.needs.find(n => needIdentity(n) === opened.id) ?? null : null
  // The open needs-you row went away (resolved, or the read failed): close the panel, never show another row.
  const needGone = opened?.type === 'need' && !openNeed
  if (needGone) setOpened(null)
  const openItem = opened?.type === 'item' ? d.items.find(i => i.key === opened.key) ?? null : openNeed ? itemForNeed(openNeed, d.items) : null
  const { detail, explain } = useItemDetail(openItem?.key ?? null, fetcher)
  // Expanded stays set while items change and resets when the panel closes.
  if (!openItem && expanded) setExpanded(false)
  // A deep link to a key that is not in the loaded list leaves the URL, so its panel never opens by itself later.
  const unknownLink = loaded && !!link && !d.items.some(i => i.key === link)
  if (unknownLink && opened?.type === 'item' && opened.key === link) setOpened(null)
  useEffect(() => { if (unknownLink) onLink?.(null) }, [unknownLink, onLink])
  const list = useRef<HTMLDivElement>(null)
  // Stable across renders, and hands focus back to the row that opened the panel.
  const onClose = usePanelClose(list, !!openItem, close)
  const onExpand = useCallback(() => setExpanded(x => !x), [])

  return (
    <div className="inbox grid gap-4">
      <div className="head">
        <div><h1>Home</h1><p className="lede">{`Everything open on ${d.app}, and every decision waiting on you. The console is read-only: actions are commands to copy.`}</p></div>
        <Cmd text={requestCommand(d.app)} max={420} />
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by status">
        {CHIPS.map(([id, label]) => (
          <StatusChip key={id} label={label} count={counts[id]} selected={chip === id} onSelect={() => setChip(c => (c === id ? null : id))}
            badge={id === NEED_CHIP && !needsWhy ? d.needs.length : undefined} />
        ))}
        <label className="relative ml-auto w-full max-w-72">
          <span className="sr-only">Search items</span>
          <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden="true" />
          <Input type="search" placeholder="Search items" value={query} onChange={e => setQuery(e.target.value)} className="pl-8" />
        </label>
      </div>
      <p className="sub" data-state-counts>{stateCounts(d.items)}</p>
      {d.needsNote && !needsWhy && <p className="sub" data-needs-note>{`Needs you: ${d.needsNote}`}</p>}
      <div className={openItem ? 'inbox-split grid items-start gap-4' : 'grid gap-4'} data-split={openItem ? 'open' : 'closed'}
        data-panel-size={openItem ? (expanded ? 'full' : 'normal') : undefined}>
        <div ref={list} className="grid min-w-0 gap-4" data-list>
          {showNeedsState && (
            <section className="card overflow-hidden" aria-label="Needs you" data-group="Needs you">
              <div className="card-h"><h2>Needs you</h2></div>
              {needsWhy === 'loading'
                ? <div className="card-b sub" data-loading="needs-you">Needs you loading from /v1/needs-you…</div>
                : <div className="card-b sub" data-read-unavailable="needs-you">Needs you unavailable: /v1/needs-you did not answer.</div>}
            </section>
          )}
          {shownNeeds.length > 0 && (
            <section className="card overflow-hidden" aria-label="Needs you" data-group="Needs you">
              <div className="card-h"><h2>Needs you</h2><span className="hint">{shownNeeds.length}</span></div>
              <div>
                {shownNeeds.map(({ need, i }) => {
                  const item = d.items.find(x => x.key === need.key)
                  const id = needIdentity(need)
                  return (
                    <ItemRow key={`need-${i}`} itemKey={need.key} title={need.text} sentence={needSentence(need)} app={need.app ?? item?.app}
                      updatedAt={item?.updatedAt} now={now} fallbackTime={item?.updated} selected={opened?.type === 'need' && opened.id === id}
                      onOpen={() => open({ type: 'need', id })} need={{ id: `need-${i}`, kind: need.kind, sev: need.sev }} />
                  )
                })}
              </div>
            </section>
          )}
          {shown.length === 0 && shownNeeds.length === 0 && !showNeedsState && <p className="card card-b text-muted-foreground" data-no-match>No items match</p>}
          {DAY_GROUPS.map(g => {
            const rows = shown.filter(i => dayGroup(i.updatedAt, now) === g)
            if (!rows.length) return null
            return (
              <section key={g} className="card overflow-hidden" aria-label={g} data-group={g}>
                <div className="card-h"><h2>{g}</h2><span className="hint">{rows.length}</span></div>
                <div>
                  {rows.map(i => (
                    <ItemRow key={i.key} itemKey={i.key} title={i.title} sentence={stateSentence(i, paused)} app={i.app}
                      updatedAt={i.updatedAt} now={now} fallbackTime={i.updated} selected={opened?.type === 'item' && opened.key === i.key}
                      onOpen={() => open({ type: 'item', key: i.key })} />
                  ))}
                </div>
              </section>
            )
          })}
        </div>
        {openItem && <ItemDetailPanel item={openItem} need={openNeed} detail={detail} explain={explain} paused={paused} now={now} onClose={onClose}
          expanded={expanded} onExpand={onExpand} />}
      </div>
    </div>
  )
}

/** The GH-92 name of the home. */
export const Inbox = Home
