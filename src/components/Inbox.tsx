import { SearchIcon } from 'lucide-react'
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { DecideContext } from '../decide.ts'
import type { ConsoleData, Item, Need } from '../data.ts'
import { lineMatches, needHeading, needIdentity, orderNeeds, toRequests, type RequestLine } from '../inbox.ts'
import { requestCommand } from '../live.ts'
import { useItemDetail, type Fetch } from '../useItemDetail.ts'
import { useNow } from '../useNow.ts'
import { usePanelClose } from '../usePanelClose.ts'
import { Cmd } from './CopyCommand.tsx'
import { ItemDetailPanel } from './ItemDetailPanel.tsx'
import { RequestRow } from './RequestRow.tsx'
import { Input } from './ui/input.tsx'

/** A stand-in for the detail panel, built only from a needs-you row whose request is not listed. */
function itemForNeed(n: Need): Item {
  return {
    key: n.key, title: needHeading(n), state: '', run: null, route: null, agent: null, pr: null, tier: n.tier ?? null, wait: null,
    updated: '—', steps: null, app: n.app ?? null, updatedAt: null,
  }
}

/** Which row is open: a request by key, or a needs-you row by its identity (see `needIdentity`). */
type Open = { type: 'item'; key: string } | { type: 'need'; id: string }

/** One section of the page: its rows, or a line that says why there are none (`empty`; null when there are rows the count leaves out). */
function Section({ title, count, empty, children }: { title: string; count: number | null; empty: string | null; children?: ReactNode }) {
  return (
    <section className="card overflow-hidden" aria-label={title} data-group={title}>
      <div className="card-h"><h2>{title}</h2>{count !== null && <span className="hint num" data-count>{count}</span>}</div>
      {children}
      {count === 0 && empty && <div className="card-b sub" data-empty>{empty}</div>}
    </section>
  )
}

/**
 * The Requests page: what needs you, what the factory works on and what is live, each row with the factory's own
 * sentence and percentage, and the shared detail panel beside the list.
 */
export function Home({ d, now: fixedNow, fetcher, link = null, onLink, loaded = true }: {
  d: ConsoleData; now?: number; fetcher?: Fetch
  /** The request a deep link (`#home/GH-12`) opens; `onLink` reports the open request (null for none, or a row with no listed request). */
  link?: string | null; onLink?: (key: string | null) => void
  /** The data has loaded (not the sample shown while connecting), so an unlisted deep-link key can be dropped. */
  loaded?: boolean
}) {
  const now = useNow(fixedNow)
  // Signed in on this computer, the console is no longer read-only.
  const signedIn = useContext(DecideContext)?.session?.decide === 'signed-in'
  const [query, setQuery] = useState('')
  const [opened, setOpened] = useState<Open | null>(link ? { type: 'item', key: link } : null)
  const [expanded, setExpanded] = useState(false)
  // A new deep link opens its item (or closes the panel); links this screen wrote itself are already open.
  const [linked, setLinked] = useState(link)
  if (link !== linked) {
    setLinked(link)
    setOpened(link ? { type: 'item', key: link } : null)
  }
  const open = (l: RequestLine) => {
    const key = l.item?.key ?? null
    setOpened(l.need ? { type: 'need', id: needIdentity(l.need) } : { type: 'item', key: l.key })
    if (onLink) { setLinked(key); onLink(key) }
  }
  const close = useCallback(() => {
    setOpened(null)
    if (onLink) { setLinked(null); onLink(null) }
  }, [onLink])
  const needsWhy = d.unavailable?.['needs-you']

  const all = useMemo(() => toRequests(d), [d])
  const found = (lines: RequestLine[]) => lines.filter(l => lineMatches(l, query))
  const needs = found(all.needs), working = found(all.working), live = all.live && found(all.live)
  const listed = useMemo(() => [...d.items, ...d.merged ?? []], [d.items, d.merged])

  // A request opened by its key shows its needs-you row's command too, when it has one.
  const openNeed = needsWhy || !opened ? null
    : opened.type === 'need' ? d.needs.find(n => needIdentity(n) === opened.id) ?? null : orderNeeds(d.needs).find(n => n.key === opened.key) ?? null
  const openItem = opened?.type === 'item' ? listed.find(i => i.key === opened.key) ?? null
    : openNeed ? listed.find(i => i.key === openNeed.key) ?? itemForNeed(openNeed) : null
  // The open needs-you row went away (resolved, or the read failed): stay on its request, or close; never show another row.
  if (opened?.type === 'need' && !openNeed) setOpened(linked && listed.some(i => i.key === linked) ? { type: 'item', key: linked } : null)
  const { detail, explain } = useItemDetail(openItem?.key ?? null, fetcher)
  // Expanded stays set while items change and resets when the panel closes.
  if (!openItem && expanded) setExpanded(false)
  // A deep link to a key that is not in the loaded list leaves the URL, so its panel never opens by itself later.
  const unknownLink = loaded && !!link && !listed.some(i => i.key === link)
  if (unknownLink && opened?.type === 'item' && opened.key === link) setOpened(null)
  useEffect(() => { if (unknownLink) onLink?.(null) }, [unknownLink, onLink])
  const list = useRef<HTMLDivElement>(null)
  // Stable across renders, and hands focus back to the row that opened the panel.
  const onClose = usePanelClose(list, !!openItem, close)
  const onExpand = useCallback(() => setExpanded(x => !x), [])

  const idOf = (l: RequestLine) => (l.need ? needIdentity(l.need) : l.key)
  const rows = (lines: RequestLine[], tone: 'p-warn' | 'p-mute' | 'p-ok') => (
    // Rows with the same identity are told apart by their position among each other.
    <div>{lines.map((l, i) => (
      <RequestRow key={`${idOf(l)} ${lines.slice(0, i).filter(x => idOf(x) === idOf(l)).length}`} line={l} tone={tone} now={now} onOpen={() => open(l)}
        selected={!!openItem && (l.need ? !!openNeed && needIdentity(l.need) === needIdentity(openNeed) : l.key === openItem.key)} />
    ))}</div>
  )
  const none = (text: string) => (query.trim() ? 'No requests match.' : text)

  return (
    <div className="inbox grid gap-4">
      <div className="head">
        <div><h1>Requests</h1><p className="lede">What needs you, what the factory works on, and what is live. {signedIn
          ? 'Signed in here: an item\'s panel can answer, accept, adjust and cancel; other actions are commands to copy.'
          : 'The console is read-only: actions are commands to copy.'}</p></div>
        <Cmd text={requestCommand(d.app)} max={420} />
      </div>
      <label className="relative w-full max-w-72">
        <span className="sr-only">Search requests</span>
        <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden="true" />
        <Input type="search" placeholder="Search requests" value={query} onChange={e => setQuery(e.target.value)} className="pl-8" />
      </label>
      <div className={openItem ? 'inbox-split grid items-start gap-4' : 'grid gap-4'} data-split={openItem ? 'open' : 'closed'}
        data-panel-size={openItem ? (expanded ? 'full' : 'normal') : undefined}>
        <div ref={list} className="@container grid min-w-0 gap-4" data-list>
          <Section title="Needs you" count={needsWhy ? null : needs.length} empty={none(d.needsPartial ? 'Nothing else is known to need you.' : 'Nothing needs you.')}>
            {needsWhy === 'loading' && <div className="card-b sub" data-loading="needs-you">Needs you loading from /v1/needs-you…</div>}
            {needsWhy === 'failed' && <div className="card-b sub" data-read-unavailable="needs-you">Needs you unavailable: /v1/needs-you did not answer.</div>}
            {d.needsPartial && <div className="card-b sub" data-needs-partial>Some rows are missing: the factory could not read all of them.</div>}
            {rows(needs, 'p-warn')}
            {d.needsNote && !needsWhy && <p className="sub border-0 border-t border-solid border-border px-4 py-2 text-xs" data-needs-note>{`In total: ${d.needsNote}`}</p>}
          </Section>
          <Section title="Working" count={working.length} empty={none('Nothing is in progress.')}>{rows(working, 'p-mute')}</Section>
          <Section title="Live" count={live ? live.filter(l => !l.takenBackBy).length : null} empty={live?.length ? null : none('Nothing is live yet.')}>
            {live ? rows(live, 'p-ok') : <div className="card-b sub" data-unavailable>Live unavailable: this factory does not list merged requests.</div>}
          </Section>
        </div>
        {openItem && <ItemDetailPanel item={openItem} need={openNeed} detail={detail} explain={explain} paused={d.paused === true} now={now} onClose={onClose}
          expanded={expanded} onExpand={onExpand} />}
      </div>
    </div>
  )
}

/** The GH-92 name of the home. */
export const Inbox = Home
