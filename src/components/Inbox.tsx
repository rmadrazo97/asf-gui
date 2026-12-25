import { ArrowRightIcon, ChevronDownIcon, FolderIcon, SearchIcon } from 'lucide-react'
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import type { HistoryRow, ItemStatusResponse, StatusItem } from '../api.ts'
import { toApps } from '../apps/model.ts'
import { colorVars } from '../apps/view.ts'
import { useAppLabel, useAppRepo } from '../apps/label.ts'
import { DecideContext } from '../decide.ts'
import type { ConsoleData, Item, Need } from '../data.ts'
import { CMD_KEY } from '../commands.ts'
import {
  answerHere, BULK_CAP, bulkNote, deckEntries, deckId, GROUPS, standInTitle, inboxCount, inboxMatches, needHeading, needIdentity, orderNeeds, selectable, toInboxGroups, type GroupId,
  type BulkResult, type InboxLine,
} from '../inbox.ts'
import { fetchItem, timed, toItem } from '../live.ts'
import { appHash, ITEM_KEY, itemHash } from '../nav.ts'
import { useHistory } from '../useHistory.ts'
import { useItemDetail, type Fetch } from '../useItemDetail.ts'
import { useNow } from '../useNow.ts'
import { usePanelClose } from '../usePanelClose.ts'
import { useWhoami } from '../useWhoami.ts'
import { decidesHere, toViewer, why, type Viewer } from '../viewer.ts'
import { LoadingState } from './bui/loading-state.tsx'
import { ShimmerBar } from './bui/shimmer.tsx'
import { inboxBanners, SIGN_IN_FIRST } from './inbox/banners.ts'
import { Banners } from './inbox/Banners.tsx'
import { ActionCards, Said, type CardEnv } from './inbox/ActionCard.tsx'
import { BulkBar } from './inbox/BulkBar.tsx'
import { Deck, type DeckCard } from './inbox/Deck.tsx'
import { cardNeeds, cardsRepo } from './inbox/cards.ts'
import { ActiveGlyph, AskGlyph, BlockedGlyph, CompleteGlyph, DeckGlyph, FailedGlyph } from './inbox/icons.tsx'
import { InboxRow } from './inbox/InboxRow.tsx'
import { greeting } from './inbox/look.ts'
import { Suggestions } from './inbox/Suggestions.tsx'
import { useSuggestions } from './inbox/useSuggestions.ts'
import { ItemDetailPanel } from './ItemDetailPanel.tsx'
import './inbox/inbox.css'

/** A stand-in for the detail panel, built only from a needs-you row whose request is not listed. */
function itemForNeed(n: Need): Item {
  return {
    key: n.key, title: n.title ?? standInTitle(n.key, n)?.title ?? needHeading(n), state: '', run: null, route: null, agent: null, pr: null, tier: n.tier ?? null, wait: null,
    updated: '—', steps: null, app: n.app ?? null, updatedAt: null,
  }
}

/** The same for a finished request from `history`. */
function itemForHistory(h: HistoryRow): Item {
  return {
    key: h.key, title: h.title ?? standInTitle(h.key, null)?.title ?? 'Untitled', state: h.state, run: null, route: null, agent: null, pr: null, tier: null, wait: null,
    updated: '—', steps: null, app: h.app, updatedAt: h.at, ...(h.takenBackBy ? { takenBackBy: h.takenBackBy } : {}),
  }
}

/** The same for a key found only by asking `status {key}`: an old Done link. */
function itemForStatus(key: string, r: ItemStatusResponse, now: number): Item {
  return toItem({ ...r.item, key, state: typeof r.item?.state === 'string' ? r.item.state : '' } as StatusItem, now)
}

/**
 * The height of the shell's sticky header strip (`.strip`), kept as `--strip-h` on the Inbox, so the pane and the deck
 * stick just under it whatever it holds (one row on all apps, two in an app); 57 px until it is measured.
 */
function useStripHeight(): CSSProperties | undefined {
  const [h, setH] = useState<number | null>(null)
  useEffect(() => {
    const strip = document.querySelector<HTMLElement>('.strip')
    if (!strip || typeof ResizeObserver !== 'function') return
    const read = () => setH(Math.round(strip.getBoundingClientRect().height))
    read()
    const ro = new ResizeObserver(read)
    ro.observe(strip)
    return () => ro.disconnect()
  }, [])
  return h ? ({ '--strip-h': `${h}px` } as CSSProperties) : undefined
}

/** Which row is open: a request by key, or a needs-you row by its identity (see `needIdentity`). */
type Open = { type: 'item'; key: string } | { type: 'need'; id: string }

type Filter = 'all' | GroupId

/** Each group's mark and colour, as the mock's filters and dividers show them. */
const GROUP_MARK: Record<GroupId, { Icon: ComponentType<{ size?: number }>; color: string }> = {
  needs: { Icon: AskGlyph, color: 'var(--ix-blue)' }, failed: { Icon: FailedGlyph, color: 'var(--ix-red)' },
  blocked: { Icon: BlockedGlyph, color: 'var(--ix-amber)' }, working: { Icon: ActiveGlyph, color: 'var(--ix-violet)' },
  done: { Icon: CompleteGlyph, color: 'var(--ix-green)' },
}

/** One group under its labelled divider: its rows, or one muted line saying why there are none. */
function Group({ id, label, count, children, note, action }: { id: GroupId; label: string; count: string | null; children?: ReactNode; note?: ReactNode; action?: ReactNode }) {
  const { Icon, color } = GROUP_MARK[id]
  return (
    <section aria-label={label} data-group={label}>
      <div className="ix-div">
        <span style={{ color, display: 'inline-flex' }} aria-hidden="true"><Icon size={15} /></span><h2>{label}</h2>
        {count !== null && <span className="ix-n" data-count>{count}</span>}<i />{action}
      </div>
      {children}
      {note}
    </section>
  )
}

const Muted = ({ children, ...data }: { children: ReactNode } & Record<`data-${string}`, string | boolean>) =>
  <p className="ix-muted" {...data}>{children}</p>

/** Rows still loading: shimmering bars the shape of a row. */
function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <ul className="ix-rows" aria-hidden="true" data-skeleton>
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="ix-skel">
          <ShimmerBar className="size-6 rounded-[7px]" />
          <span className="grid flex-1 gap-2"><ShimmerBar className="w-2/5" /><ShimmerBar className="w-3/5" /></span>
        </li>
      ))}
    </ul>
  )
}


/** The pane's badge for a finished request, by its history state. */
const DONE_BADGE: Record<string, string> = { merged: 'Merged', cancelled: 'Cancelled', expired: 'Expired', 'taken-back': 'Taken back' }

const EMPTY: Record<GroupId, string> = {
  needs: 'Nothing needs you.', failed: 'Nothing failed.', blocked: 'Nothing is blocked.', working: 'Nothing is in progress.', done: 'Nothing has finished yet.',
}

/**
 * The Inbox: what needs you, what failed or is blocked, what the factory works on and what is done, across every app
 * or in one (`app`). Every word on a row is the factory's; any row opens the shared detail panel beside the list.
 */
export function Home({ d, now: fixedNow, fetcher, link = null, onLink, loaded = true, app = null, viewOnly = false, offline = false, unread = false, reread }: {
  d: ConsoleData; now?: number; fetcher?: Fetch
  /** The request a deep link (`#inbox/GH-12`) opens; `onLink` reports the open request (null for none, or a row with no key). */
  link?: string | null; onLink?: (key: string | null) => void
  /** The data has loaded (not the empty data shown while connecting): before that the list is skeleton rows. */
  loaded?: boolean
  /** One app's Inbox (`#app/<name>/inbox`): no app filter, and `history` is read for that app. */
  app?: string | null
  /** The remote address with deciding off: read-only for everyone. */
  viewOnly?: boolean
  /** Before any read: the factory can't be reached. */
  offline?: boolean
  /** Reads are refused as nobody is signed in (roles from GitHub are on). */
  unread?: boolean
  /** Reads status and needs-you again at once, after an action here; resolves when they land. */
  reread?: () => Promise<void>
}) {
  const now = useNow(fixedNow)
  const stripH = useStripHeight()
  const decide = useContext(DecideContext)
  const who = useWhoami(decide ? decide.session : null, viewOnly, decide?.fetcher)
  // Without the console's provider (no console server), nothing is done here: every action is a command to copy.
  const viewer: Viewer = decide ? toViewer(decide.session, who.whoami, viewOnly) : viewOnly ? { kind: 'remote' } : { kind: 'off', reason: 'Read-only here: copy the command' }
  const repoOf = useAppRepo()
  // A question the person can answer here says so, not "in your terminal".
  const here = (n: Need | null | undefined) => n?.kind === 'question' && !why('answer', viewer, now, n.app ? repoOf(n.app) : null)
  const lineHere = (l: InboxLine): InboxLine => (l.sentence && here(l.need) ? { ...l, sentence: answerHere(l.sentence) } : l)
  // whoami found the sign-in gone: useWhoami reads the session again, so sign-in is offered.
  // Requests with an action sent from here, until the reads after it land.
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set())
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [appFilter, setAppFilter] = useState('')
  const [opened, setOpened] = useState<Open | null>(link ? { type: 'item', key: link } : null)
  // What an action here did. When its row goes and the pane with it, the list says it and takes focus.
  const [acted, setActed] = useState<string | null>(null)
  // Bulk selection: request keys, in the order picked; the factory's message for each row the last bulk action refused.
  const [selected, setSelected] = useState<readonly string[]>([])
  const [refused, setRefused] = useState<Readonly<Record<string, string>>>({})
  const [bulkDone, setBulkDone] = useState<string | null>(null)
  // The Catch up deck: the entries snapshot when it was taken; null while the list shows.
  const [deck, setDeck] = useState<readonly string[] | null>(null)
  // Another app's Inbox (the same screen, a new scope): the deck taken in the last one goes.
  const [deckApp, setDeckApp] = useState(app)
  if (app !== deckApp) { setDeckApp(app); setDeck(null) }
  // The deck closed: focus goes back to the list (Catch up, else the first row), so its keys keep working.
  const refocus = useRef(false)
  // A bulk action is sending: the bar stays, and the deck waits until it ends.
  const [bulkBusy, setBulkBusy] = useState(false)
  const [expanded, setExpanded] = useState(false)
  // A new deep link opens its item (or closes the panel); links this screen wrote itself are already open.
  const [linked, setLinked] = useState(link)
  if (link !== linked) {
    setLinked(link)
    setOpened(link ? { type: 'item', key: link } : null)
  }
  const history = useHistory(app, loaded, fetcher)
  const suggestions = useSuggestions(app, loaded, fetcher)
  const read = history.read
  const historyRows = read.state === 'ok' ? read.rows : null

  const open = (l: InboxLine) => {
    setActed(null)
    const key = ITEM_KEY.test(l.key) ? l.key : null
    setOpened(l.need ? { type: 'need', id: needIdentity(l.need) } : { type: 'item', key: l.key })
    if (onLink) { setLinked(key); onLink(key) }
  }
  const close = useCallback(() => {
    setActed(null)
    setOpened(null)
    if (onLink) { setLinked(null); onLink(null) }
  }, [onLink])
  const needsWhy = d.unavailable?.['needs-you']

  const groups = useMemo(() => toInboxGroups(d, historyRows), [d, historyRows])
  const colors = useMemo(() => new Map(toApps(d, 0).map(a => [a.id, colorVars(a)])), [d])
  const styleOf = useCallback((a: string): CSSProperties => colors.get(a) ?? colorVars({ color: 'slate' }), [colors])
  const labelOf = useAppLabel()
  const apps = useMemo(() => [...new Set([...groups.needs, ...groups.failed, ...groups.blocked, ...groups.working, ...groups.done ?? []]
    .map(l => l.app).filter((a): a is string => !!a))].sort(), [groups])
  // The filter holds only while its app has rows: once it has none, the select may be gone, so nothing is filtered.
  const shownApp = !app && apps.includes(appFilter) ? appFilter : ''
  const found = (lines: InboxLine[]) => lines.filter(l => (!shownApp || l.app === shownApp) && inboxMatches(l, query))
  const shown: Record<GroupId, InboxLine[]> = {
    needs: found(groups.needs), failed: found(groups.failed), blocked: found(groups.blocked), working: found(groups.working),
    done: read.state === 'ok' || read.state === 'old' ? found(groups.done ?? []) : [],
  }
  const more = read.state === 'ok' && read.next !== null
  const counts: Record<GroupId, string | null> = {
    needs: needsWhy ? null : String(inboxCount({ needs: shown.needs, failed: [], blocked: [] })),
    failed: needsWhy ? null : String(shown.failed.length), blocked: needsWhy ? null : String(shown.blocked.length),
    working: String(shown.working.length),
    done: read.state === 'ok' || read.state === 'old' ? `${shown.done.length}${more ? '+' : ''}` : null,
  }

  // Every key a link may open: requests listed, merged, needs-you rows and the finished requests loaded.
  const listed = useMemo(() => [...d.items, ...d.merged ?? []], [d.items, d.merged])
  const known = (key: string) => listed.some(i => i.key === key) || d.needs.some(n => n.key === key) || !!historyRows?.some(h => h.key === key)
  // A key found nowhere is asked for once with `status {key}` (an old Done link) before the link is dropped.
  const [probe, setProbe] = useState<{ key: string; item: Item | null } | null>(null)
  const unknown = loaded && read.state !== 'loading' && !!link && !known(link) ? link : null
  useEffect(() => {
    if (!unknown) return
    const ctl = new AbortController()
    void timed(s => fetchItem(unknown, fetcher ?? ((i, init) => fetch(i, init)), s), ctl.signal, null).then(r => {
      // Only an answer about this very key opens it, and in one app's Inbox only a request of that app.
      const ours = r?.item?.key === unknown && (!app || r.item.app === app)
      if (!ctl.signal.aborted) setProbe({ key: unknown, item: ours ? itemForStatus(unknown, r, Date.now()) : null })
    })
    return () => ctl.abort()
  }, [unknown, fetcher, app])
  const probed = probe && unknown && probe.key === unknown ? probe.item : null
  const dropped = !!unknown && probe?.key === unknown && probe.item === null

  // A request opened by its key shows its needs-you row's command too, when it has one.
  const openNeed = needsWhy || !opened ? null
    : opened.type === 'need' ? d.needs.find(n => needIdentity(n) === opened.id) ?? null : orderNeeds(d.needs).find(n => n.key === opened.key) ?? null
  const openHistory = opened?.type === 'item' ? historyRows?.find(h => h.key === opened.key) ?? null : null
  const openItem = opened?.type === 'item'
    ? listed.find(i => i.key === opened.key) ?? (openNeed ? itemForNeed(openNeed) : null) ?? (openHistory ? itemForHistory(openHistory) : null)
      ?? (probed && probed.key === opened.key ? probed : null)
    : openNeed ? listed.find(i => i.key === openNeed.key) ?? itemForNeed(openNeed) : null
  // The open needs-you row went away (resolved, or the read failed): stay on its request, or close; never show another row.
  if (opened?.type === 'need' && !openNeed) setOpened(linked && listed.some(i => i.key === linked) ? { type: 'item', key: linked } : null)
  const { detail, explain, reload: reloadDetail } = useItemDetail(openItem?.key ?? null, fetcher)
  // Expanded stays set while items change and resets when the panel closes.
  if (!openItem && expanded) setExpanded(false)
  // A deep link to a key found nowhere leaves the URL, so its panel never opens by itself later.
  if (dropped && opened?.type === 'item' && opened.key === link) setOpened(null)
  useEffect(() => { if (dropped) onLink?.(null) }, [dropped, onLink])
  const list = useRef<HTMLDivElement>(null)
  const bulk = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!refocus.current || deck) return
    refocus.current = false
    const at = document.activeElement
    if (at && at !== document.body && at.isConnected) return
    const to = list.current?.querySelector<HTMLElement>('[data-deck-start]:not(:disabled)') ?? list.current?.querySelector<HTMLElement>('li[data-row] [data-title]')
    to?.focus()
  })
  // Stable across renders, and hands focus back to the row that opened the panel.
  const onClose = usePanelClose(list, !!openItem, close)
  const onExpand = useCallback(() => setExpanded(x => !x), [])

  // The pane's cards: every needs-you row of the open request (one card each), else the one row opened.
  const openKey = openItem?.key ?? null
  const openNeeds = useMemo(() => {
    if (needsWhy || !openKey) return []
    if (openKey !== '—' && ITEM_KEY.test(openKey)) return d.needs.filter(n => n.key === openKey)
    return openNeed ? [openNeed] : []
  }, [needsWhy, openKey, d.needs, openNeed])
  const refreshWho = who.refresh
  const reloadHistory = history.reload
  // After an action here (the pane, the deck or the selection bar): its rows stay pending until status, needs-you,
  // history page 1, whoami and the item's own read have landed.
  const afterAction = useCallback(async (keys: readonly string[], reloadItem?: () => Promise<void>) => {
    setPending(p => new Set([...p, ...keys]))
    try {
      await Promise.all([reread?.(), reloadHistory(), reloadItem?.(), refreshWho()])
    } finally {
      setPending(p => { const n = new Set(p); for (const k of keys) n.delete(k); return n })
    }
  }, [reread, reloadHistory, refreshWho])
  const onSent = useCallback(() => (openKey ? afterAction([openKey], reloadDetail) : Promise.resolve()), [openKey, afterAction, reloadDetail])
  const shut = !openItem && !deck ? acted : null
  const line = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (!shut) return
    list.current?.focus({ preventScroll: true })
    line.current?.scrollIntoView?.({ block: 'center' })
  }, [shut])
  const onDone = useCallback((text: string | null) => setActed(text && openKey ? (openKey === '—' ? text : `${openKey}: ${text}`) : null), [openKey])
  const env: CardEnv = { viewer, now, detail, onSent, onReload: reloadDetail, app, onDone }
  // Run details only for a request the Runs screen lists: any other key lands on the bare list there.
  const runListed = !!openKey && !!d.runList?.some(r => r.key === openKey)
  const runHref = openKey && ITEM_KEY.test(openKey) && runListed ? (app ? appHash(app, 'runs', openKey) : itemHash('runs', openKey)) : null
  // A finished request's pane names what became of it, beside the title.
  const doneState = openHistory?.state ?? (openItem && !openNeed && (openItem.state === 'merged' || openItem.state === 'cancelled') ? openItem.state : null)
  const done = doneState && DONE_BADGE[doneState] ? { label: DONE_BADGE[doneState], tone: doneState === 'merged' ? 'd' : 'r' } : null

  // Selection: live rows only (Needs you, Failed, Blocked, Working) with a request key; never for view-only or signed-out
  // viewers, nor where run control is commands only (no console server, acting off, an older factory).
  const canSelect = !!decide && !['remote', 'signed-out', 'off', 'old-factory'].includes(viewer.kind)
  const liveLines = useMemo(() => [...groups.needs, ...groups.failed, ...groups.blocked, ...groups.working].filter(selectable), [groups])
  const chosen = canSelect ? selected.filter(k => liveLines.some(l => l.key === k)) : []
  const chosenRows = chosen.map(k => liveLines.filter(l => l.key === k))
  const toggle = (key: string) => {
    setSelected(sel => {
      const live = sel.filter(k => liveLines.some(l => l.key === k))
      return live.includes(key) ? live.filter(k => k !== key) : live.length >= BULK_CAP ? live : [...live, key]
    })
    setBulkDone(null)
    setRefused(r => { const { [key]: _, ...rest } = r; return rest })
  }
  const clearSelection = () => { setSelected([]); setRefused({}); setBulkDone(null); refocus.current = true }
  const onBulk = async (r: BulkResult) => {
    // Rows that went through leave the selection; each refused or unknown one stays, with what to say, and so does any
    // row not sent.
    setSelected(sel => sel.filter(k => !r.done.includes(k)))
    setRefused({ ...r.refused, ...r.unknown, ...(r.why && r.left.length ? { [r.left[0]]: r.why } : {}) })
    setBulkDone(bulkNote(r))
    await afterAction([...r.done, ...Object.keys(r.refused), ...Object.keys(r.unknown)])
  }

  // The Catch up deck takes the waiting rows (Needs you without the budget lines, and Failed) of the app filtered to.
  const inApp = (lines: InboxLine[]) => lines.filter(l => !shownApp || l.app === shownApp)
  const deckCards = !deck ? new Map<string, DeckCard>() : (() => {
    const out = new Map<string, DeckCard>()
    for (const l of [...inApp(groups.needs).filter(l => !l.info), ...inApp(groups.failed)]) {
      const id = deckId(l)
      const had = out.get(id)
      if (had) { out.set(id, { ...had, lines: [...had.lines, lineHere(l)] }); continue }
      const keyed = CMD_KEY.test(l.key)
      out.set(id, {
        id, lines: [lineHere(l)], itemKey: l.key,
        needs: keyed ? (needsWhy ? [] : d.needs.filter(n => n.key === l.key)) : l.need ? [l.need] : [],
        item: keyed ? listed.find(i => i.key === l.key) ?? null : null,
      })
    }
    return out
  })()
  const waiting = deckEntries({ needs: inApp(groups.needs), failed: inApp(groups.failed) }).length
  const startDeck = () => { close(); setDeck(deckEntries({ needs: inApp(groups.needs), failed: inApp(groups.failed) })) }
  const deckEnv = { viewer, now, app }
  const deckSent = useCallback((keys: string[], reload: () => Promise<void>) => afterAction(keys, reload), [afterAction])

  // Keyboard in the list (PRD §4.2): j/k move between rows, Enter opens, x selects, Escape closes the pane. Only with
  // focus in the list, never with a modifier, nor in a text box or a dialog.
  const onListKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    const t = e.target as HTMLElement
    if (t.isContentEditable || t.closest('textarea, select, [role="dialog"], input:not([type="checkbox"])')) return
    const titles = [...(list.current?.querySelectorAll<HTMLElement>('li[data-row] [data-title]') ?? [])]
    const row = t.closest<HTMLElement>('li[data-row]')
    const at = row ? titles.findIndex(b => row.contains(b)) : -1
    switch (e.key) {
      case 'j': case 'k': {
        const next = titles[at < 0 ? 0 : Math.max(0, Math.min(titles.length - 1, at + (e.key === 'j' ? 1 : -1)))]
        if (next) { e.preventDefault(); next.focus() }
        return
      }
      case 'x': {
        const box = row?.querySelector<HTMLInputElement>('input[data-select]')
        if (box && !box.disabled) { e.preventDefault(); box.click() }
        return
      }
      case 'Enter':
        // The title button opens on Enter by itself; from the checkbox, Enter opens the row too.
        if (row && t.matches('input[data-select]')) { e.preventDefault(); row.querySelector<HTMLElement>('[data-title]')?.click() }
        return
      case 'Escape': {
        // The selection bar's confirm first, then the pane.
        const keep = bulk.current?.querySelector<HTMLElement>('[data-bulk-keep]')
        if (keep) { e.preventDefault(); keep.click(); return }
        if (openItem) { e.preventDefault(); onClose() }
        return
      }
    }
  }

  const banners = inboxBanners({ viewOnly, session: decide?.session, paused: d.paused === true, needsPartial: !!d.needsPartial })
  const chips: (readonly [Filter, string])[] = [['all', 'All'], ...GROUPS]

  const idOf = (l: InboxLine) => (l.need ? needIdentity(l.need) : l.history ? `done ${l.key}` : l.key)
  const isOpen = (l: InboxLine) => !!openItem && (l.need ? !!openNeed && needIdentity(l.need) === needIdentity(openNeed)
    : !openNeed && l.key === openItem.key)
  const rows = (id: GroupId, lines: InboxLine[]) => lines.length > 0 && (
    // Rows with the same identity are told apart by their position among each other.
    <ul className="ix-rows">{lines.map((l, i) => (
      <InboxRow key={`${idOf(l)} ${lines.slice(0, i).filter(x => idOf(x) === idOf(l)).length}`} line={lineHere(l)} group={id} now={now} onOpen={() => open(l)}
        pending={pending.has(l.key)} refused={refused[l.key] ?? null}
        check={canSelect && selectable(l) ? { checked: chosen.includes(l.key), disabled: chosen.length >= BULK_CAP, onToggle: () => toggle(l.key) } : undefined}
        selected={isOpen(l)} showApp={!app} app={app ?? null} appStyle={l.app ? styleOf(l.app) : undefined} />
    ))}</ul>
  )
  const none = (id: GroupId) => (query.trim() || shownApp ? 'No requests match.' : id === 'needs' && d.needsPartial ? 'Nothing else is known to need you.' : EMPTY[id])
  const empty = (id: GroupId) => shown[id].length === 0 && <Muted data-empty>{none(id)}</Muted>
  // Catch up waits for needs-you: without it the deck would hold only the status items, with the wrong cards.
  const catchUp = viewer.kind !== 'remote' && !needsWhy && waiting > 0

  const group = (id: GroupId, label: string): ReactNode => {
    switch (id) {
      case 'needs': return <Group key={id} id={id} label={label} count={counts.needs} action={catchUp && (
        <button type="button" onClick={startDeck} disabled={bulkBusy} data-deck-start className="ix-go">Catch up<ArrowRightIcon aria-hidden="true" /></button>
      )}>
        {needsWhy === 'loading' && <><Skeleton /><span className="sr-only" data-loading="needs-you">Needs you loading from /v1/needs-you…</span></>}
        {needsWhy === 'failed' && <Muted data-read-unavailable="needs-you">Needs you unavailable: /v1/needs-you did not answer.</Muted>}
        {/* While needs-you loads, only skeletons: the status items alone would show with the wrong marks, then change. */}
        {needsWhy !== 'loading' && rows(id, shown.needs)}
        {!needsWhy && empty(id)}
        {/* Factory-wide totals: not in one app's scope, where they would count other apps' rows. */}
        {d.needsNote && !needsWhy && !app && !shownApp && <p className="ix-muted text-xs" data-needs-note>{`In total: ${d.needsNote}`}</p>}
      </Group>
      case 'failed': case 'blocked': return <Group key={id} id={id} label={label} count={counts[id]}>
        {needsWhy === 'loading' && <Skeleton rows={1} />}
        {needsWhy === 'failed' && <Muted data-group-unavailable>Not known: /v1/needs-you did not answer.</Muted>}
        {rows(id, shown[id])}
        {!needsWhy && empty(id)}
      </Group>
      case 'working': return <Group key={id} id={id} label={label} count={counts.working}>{rows(id, shown.working)}{empty(id)}</Group>
      case 'done': return <Group key={id} id={id} label={label} count={counts.done}>
        {read.state === 'loading' && <Skeleton rows={2} />}
        {read.state === 'failed' && <Muted data-history-unavailable>Done unavailable: /v1/history did not answer.</Muted>}
        {read.state === 'not-found' && <Muted data-history-not-found>{read.message}</Muted>}
        {read.state === 'ok' && read.stale && <Muted data-history-stale>Done may be out of date: /v1/history did not answer.</Muted>}
        {read.state === 'old' && <Muted data-history-old>The last merged requests. Older history needs a newer factory.</Muted>}
        {(read.state === 'ok' || read.state === 'old') && <>{rows(id, shown.done)}{empty(id)}</>}
        {more && <div className="flex flex-col items-center gap-1">
          <button type="button" className="ix-more" onClick={history.loadOlder} disabled={read.more} data-load-older>{read.more ? 'Loading older…' : 'Load older'}</button>
          {read.olderFailed && !read.more && <span className="text-xs text-faint" data-older-failed>Older requests could not be read.</span>}
        </div>}
      </Group>
    }
  }

  // Select all: every row shown that can be picked, in list order, up to the cap; once some are picked, it clears them.
  const shownLive = [...new Set(GROUPS.filter(([id]) => id !== 'done' && (filter === 'all' || filter === id)).flatMap(([id]) => shown[id]).filter(selectable).map(l => l.key))]
  const selectAll = () => {
    if (chosen.length) { clearSelection(); return }
    setSelected(shownLive.slice(0, BULK_CAP)); setBulkDone(null); setRefused({})
  }
  const top = (
    <header className="ix-top" data-inbox-top>
      <h1>{app
        ? <><span className="ix-folder" style={styleOf(app)} aria-hidden="true" />{labelOf(app)} · Inbox</>
        : greeting(now, viewer.kind === 'signed-in' ? viewer.login : null) ?? 'Inbox'}</h1>
      <span className="ix-sp" />
      {loaded && catchUp && (
        <button type="button" className="ix-catch" onClick={startDeck} disabled={bulkBusy} data-deck-head>
          <DeckGlyph size={15} />Catch up<span className="ix-n">{waiting}</span>
        </button>
      )}
      {loaded && canSelect && (shownLive.length > 0 || chosen.length > 0) && (
        <button type="button" className="ix-btn" onClick={selectAll} data-select-all>{chosen.length ? `Clear (${chosen.length})` : 'Select all'}</button>
      )}
    </header>
  )

  if (!loaded) {
    return (
      <div className="inbox ix" data-inbox="loading" style={stripH}>
        {top}
        <div className="ix-body">
          {unread && <Banners banners={banners} unread />}
          <div data-not-loaded={unread ? 'signed-out' : offline ? 'offline' : 'connecting'}>
            {unread ? <Muted>{SIGN_IN_FIRST}</Muted> : offline ? <Muted>Nothing to show: the factory can&apos;t be reached.</Muted> : <LoadingState label="Connecting to the factory…" />}
          </div>
          {!offline && !unread && <Skeleton rows={4} />}
        </div>
      </div>
    )
  }

  // The open item's cards: its needs-you rows and its list row; decidesHere checks the same app repo the cards do.
  const openCardNeeds = openItem ? cardNeeds(openItem, openNeeds, detail) : []
  const openCardItem = openItem ? listed.find(i => i.key === openItem.key) ?? (probed?.key === openItem.key ? probed : null) : null
  const pane = openItem && <ItemDetailPanel item={openItem} need={openNeed && here(openNeed) ? { ...openNeed, text: answerHere(openNeed.text) } : openNeed} detail={detail} explain={explain} paused={d.paused === true} now={now} onClose={onClose}
    expanded={expanded} onExpand={onExpand} inbox={{
      runHref, done, deciding: decidesHere(openCardNeeds, viewer, now, cardsRepo(openCardNeeds, openCardItem, repoOf)),
      cards: <ActionCards key={openItem.key} itemKey={openItem.key} needs={openCardNeeds} item={openCardItem} history={openHistory} env={env} />,
    }} />
  const split = (main: ReactNode) => (
    // The open item's app colour reaches the pane's square (--c1, --c2).
    <div className={openItem ? 'ix-split' : undefined} data-split={openItem ? 'open' : 'closed'} style={openItem?.app ? styleOf(openItem.app) : undefined}
      data-panel-size={openItem ? (expanded ? 'full' : 'normal') : undefined}>
      {main}
      {pane}
    </div>
  )

  if (deck) {
    return (
      <div className="inbox ix" style={stripH}>
        {split(<Deck ids={deck} cards={deckCards} env={deckEnv} fetcher={fetcher} onSent={deckSent} onOpen={open} onExit={() => { refocus.current = true; setDeck(null) }}
          paneOpen={!!openItem} onClosePane={close} showApp={!app} styleOf={styleOf} app={app} now={now}
          banners={<Banners banners={banners} pauseReason={d.pauseReason} viewer={viewer} onResumed={reread} now={now} unread={unread} />} />)}
      </div>
    )
  }

  return (
    <div className="inbox ix" style={stripH}>
      {split(
        <div className="ix-listcol">
          {top}
          <div className="ix-body">
            <Banners banners={banners} pauseReason={d.pauseReason} viewer={viewer} onResumed={reread} now={now} unread={unread} />
            <div role="group" aria-label="Show" className="ix-chips" data-segmented>
              {chips.map(([id, label]) => {
                const mark = id === 'all' ? null : GROUP_MARK[id]
                const count = id === 'all' ? null : counts[id]
                return (
                  <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} data-filter={id} className={mark ? 'ix-chip' : 'ix-chip all'}>
                    {mark && <span className="ix-ci" style={{ color: mark.color }} aria-hidden="true"><mark.Icon size={15} /></span>}
                    {label}{count != null && <span className="ix-n" data-filter-count>{count}</span>}
                  </button>
                )
              })}
            </div>
            <div className="ix-find">
              <label className="ix-search">
                <span className="sr-only">Search requests</span>
                <SearchIcon aria-hidden="true" />
                <input type="search" placeholder={`Search ${app ? labelOf(app) : 'all apps'}…`} value={query} onChange={e => setQuery(e.target.value)} />
              </label>
              {!app && apps.length > 1 && <label className="ix-appf">
                <FolderIcon aria-hidden="true" /><span className="sr-only">App</span>
                <select value={shownApp} onChange={e => setAppFilter(e.target.value)} data-app-filter>
                  <option value="">All apps</option>
                  {apps.map(a => <option key={a} value={a}>{labelOf(a)}</option>)}
                </select>
                <ChevronDownIcon className="ix-caret" aria-hidden="true" />
              </label>}
            </div>
            {query.trim() && more && <p className="ix-note" data-search-note>Search covers the rows loaded so far: Load older under Done to search further back.</p>}
            {(chosenRows.length > 0 || bulkDone || bulkBusy) && (
              <div ref={bulk} className="ix-bulk">
                <BulkBar rows={chosenRows} viewer={viewer} now={now} note={bulkDone} onClear={clearSelection} onFinished={onBulk} onBusy={setBulkBusy} />
              </div>
            )}
            {shut && <div className="mb-3"><Said ref={line} text={shut} /></div>}
            <div ref={list} tabIndex={-1} role="group" aria-label="Requests" onKeyDown={onListKey} className="ix-groups outline-none" data-list>
              {GROUPS.filter(([id]) => filter === 'all' || filter === id).flatMap(([id, label]) => [
                group(id, label),
                id === 'needs' && suggestions.length > 0 && <Suggestions key="suggestions" list={suggestions} showApp={!app} styleOf={styleOf} />,
              ])}
            </div>
          </div>
        </div>,
      )}
    </div>
  )
}

/** The GH-92 name of the home. */
export const Inbox = Home
