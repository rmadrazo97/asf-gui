import { CircleCheckIcon, ListIcon, Undo2Icon } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { useAppLabel } from '../../apps/label.ts'
import { prefersReducedMotion } from '../../apps/view.ts'
import type { Item, Need } from '../../data.ts'
import { FAILED_KINDS, needLabel, primaryAction, type InboxLine } from '../../inbox.ts'
import { ago } from '../../live.ts'
import { ITEM_KEY } from '../../nav.ts'
import { useItemDetail, type Fetch } from '../../useItemDetail.ts'
import { ActionCards, type CardEnv } from './ActionCard.tsx'
import { cardNeeds } from './cards.ts'
import { AppTag, RowIcon } from './InboxRow.tsx'
import { deckAsk, markOf } from './look.ts'

/** One deck entry as it stands now: its rows in the live groups, and what its card shows. */
export interface DeckCard {
  id: string
  /** The entry's rows (one per needs-you row of the request), in list order; the first leads. */
  lines: readonly InboxLine[]
  itemKey: string
  needs: readonly Need[]
  item: Item | null
}

/** Kinds whose card decides on the item's own read (the plan, the questions, whether triage drafted a plan). */
const DECISION_KINDS: ReadonlySet<string> = new Set(['brief', 'question', 'raised'])
/** Kinds whose Cancel is sent with the plan from the item's own read. */
const CANCEL_KINDS: ReadonlySet<string> = new Set(['failed-run', 'failed-triage'])
/** How far a card is dragged before it counts as a swipe. */
const SWIPE_PX = 120

/** Where focus may be typing: the deck's keys leave it alone. */
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || !!t.closest('input, textarea, select'))

/**
 * One card of the deck, current or the next one held hidden: reads its item (decision cards, and failed cards for the
 * plan their Cancel is made on) and shows the same action cards as the pane. Kept mounted by its id, so the next
 * card's read is in when it comes up.
 */
function DeckSlot({ card, current, env, fetcher, onSent, slot }: {
  card: DeckCard; current: boolean; env: Omit<CardEnv, 'detail' | 'onSent' | 'onReload'>; fetcher?: Fetch
  onSent: (keys: string[], reload: () => Promise<void>) => Promise<void>
  slot: (el: HTMLDivElement | null) => void
}) {
  const reads = ITEM_KEY.test(card.itemKey) && (card.needs.length === 0 || card.needs.some(n => DECISION_KINDS.has(n.kind) || CANCEL_KINDS.has(n.kind)))
  const { detail, reload } = useItemDetail(reads ? card.itemKey : null, fetcher)
  const shown = reads ? detail : { state: 'unavailable' as const }
  const full: CardEnv = { ...env, detail: shown, onReload: reload, onSent: () => onSent([card.itemKey], reload) }
  const needs = card.item ? cardNeeds(card.item, card.needs, shown) : card.needs
  return (
    <div ref={current ? slot : undefined} hidden={!current} data-deck-slot={card.id} data-deck-current={current || undefined}>
      <ActionCards itemKey={card.itemKey} needs={needs} item={card.item} history={null} env={full} />
    </div>
  )
}

/**
 * The Catch up deck (PRD §4.4): the waiting rows snapshot when it was taken (Needs you and Failed), one card at a
 * time. Later skips a card for this deck only and can be undone; Open shows it in the pane; → and a right swipe open
 * the card's own confirm step and never send; ← and a left swipe are Later. Rows that leave those groups drop out
 * (handled). Up next lists the next three; the end card counts what was handled and left for later.
 */
export function Deck({ ids, cards, env, fetcher, onSent, onOpen, onExit, paneOpen, onClosePane, showApp, styleOf, app = null, now, banners }: {
  /** The snapshot: deck entry ids in the order taken. */
  ids: readonly string[]
  /** The entries still waiting now, by id; an id missing here has left the groups. */
  cards: ReadonlyMap<string, DeckCard>
  env: Omit<CardEnv, 'detail' | 'onSent' | 'onReload'>
  fetcher?: Fetch
  /** After an action on a card: re-reads the factory (and the card's item); resolves when the reads land. */
  onSent: (keys: string[], reload: () => Promise<void>) => Promise<void>
  onOpen: (line: InboxLine) => void
  onExit: () => void
  /** The pane is open beside the deck: Escape closes it first. */
  paneOpen: boolean
  onClosePane: () => void
  showApp: boolean
  styleOf: (app: string) => CSSProperties
  /** The Inbox's app scope: the header names it. */
  app?: string | null
  now: number
  /** The page's banners, shown above the card. */
  banners?: ReactNode
}) {
  const labelOf = useAppLabel()
  const [later, setLater] = useState<string[]>([])
  const [front, setFront] = useState<string[]>([])
  const [note, setNote] = useState<string | null>(null)
  const [dx, setDx] = useState(0)
  const drag = useRef<{ x: number; id: number } | null>(null)
  const root = useRef<HTMLElement>(null)
  const slotEl = useRef<HTMLDivElement | null>(null)
  const reduce = prefersReducedMotion()

  const order = [...front.filter(id => ids.includes(id)), ...ids.filter(id => !front.includes(id))]
  const left = order.filter(id => cards.has(id) && !later.includes(id))
  const current = left[0] ?? null
  const card = current ? cards.get(current)! : null
  const handled = ids.filter(id => !cards.has(id)).length
  const laterCount = later.filter(id => cards.has(id)).length
  const at = Math.min(handled + laterCount + 1, ids.length)
  const lead = card?.lines[0] ?? null

  // A new card: no note from the last one, nothing dragged.
  const [shownId, setShownId] = useState(current)
  if (shownId !== current) { setShownId(current); setNote(null); setDx(0) }
  // The card that held focus went (handled, or a jump): focus comes back to the deck, so its keys keep working.
  useEffect(() => {
    const el = document.activeElement
    if (!el || el === document.body || !el.isConnected) root.current?.focus({ preventScroll: true })
  }, [current])
  // The deck takes focus when it opens, so its keys work at once, and again when the pane beside it closes.
  useEffect(() => { if (!paneOpen) root.current?.focus({ preventScroll: true }) }, [paneOpen])

  const skip = (id: string | null = current) => {
    if (!id) return
    setLater(l => (l.includes(id) ? l : [...l, id]))
    root.current?.focus({ preventScroll: true })
  }
  // Undo brings back the last card left for later that still waits; one handled since then is passed over.
  const undo = () => {
    const id = later.findLast(x => cards.has(x))
    if (!id) return
    setLater(l => l.filter(x => x !== id))
    setFront(f => [id, ...f.filter(x => x !== id)])
  }
  const jump = (id: string) => setFront(f => [id, ...f.filter(x => x !== id)])

  /** → : open the current card's own confirm step (the typed key, the answer boxes, the reason or the confirm); never send. */
  const step = () => {
    const el = slotEl.current
    if (!el || !card) return
    // The step is open already: back into it.
    const confirm = el.querySelector<HTMLElement>('[data-act-confirm]')
    if (confirm) { confirm.focus(); setNote(null); return }
    const accept = el.querySelector<HTMLElement>('[data-confirm="accept"]')
    const lead = card.lines[0]
    // A request with no needs-you row gets the brief or question card its own read asks for: that is its step.
    const p = !lead.need && accept ? 'accept' : !lead.need && el.querySelector('[data-answer-box] textarea') ? 'answer' : primaryAction(lead, !!accept)
    let target: HTMLElement | null = null
    switch (p) {
      case 'accept': target = el.querySelector<HTMLElement>('[data-confirm="accept"]'); break
      case 'answer': target = el.querySelector<HTMLElement>('[data-answer-box] textarea'); break
      case 'open-pr': target = el.querySelector<HTMLElement>('a[data-open-pr]'); break
      case 'close': case 'cancel': case 'retry': case 'kill': {
        // A failed run whose pull request merged leads with Cancel; with no Cancel here (not allowed for this viewer, or
        // the item's read not in yet), its Retry is the step.
        const act = p === 'cancel' && !el.querySelector('[data-act-open="cancel"]') ? 'retry' : p
        const open = el.querySelector<HTMLButtonElement>(`[data-act-open="${act}"]`)
        if (open && !open.disabled) { open.click(); setNote(null); return }
        // Sending: the step comes back when the answer is in.
        if (open) { setNote(null); return }
        break
      }
      case null: break
    }
    if (target) { target.focus(); setNote(null); return }
    setNote(p ? 'This card has no step to open here: see why on the card.' : 'This card has nothing to confirm: Open it, or Later.')
  }

  const keys = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    if (e.key === 'Escape') {
      e.preventDefault()
      // The typed key or an answer box first: leave it, back to the deck.
      if (typing(e.target)) { root.current?.focus({ preventScroll: true }); return }
      // Then an open confirm on the card, wherever focus is (its own Keep button closes it; not while it sends).
      const keep = slotEl.current?.querySelector<HTMLButtonElement>('[data-act-confirm] [data-act-keep], [data-cancel-confirm] [data-cancel-keep]')
      if (keep) { if (!keep.disabled) keep.click(); return }
      if (paneOpen) { onClosePane(); root.current?.focus({ preventScroll: true }); return }
      onExit()
      return
    }
    if (typing(e.target) || (e.target instanceof HTMLElement && e.target.closest('[role="dialog"]'))) return
    if (e.key === 'ArrowRight') { e.preventDefault(); step() }
    if (e.key === 'ArrowLeft') { e.preventDefault(); skip() }
    // U brings back the last card left for later (the mock's key, beside its Undo button).
    if (e.key === 'u' || e.key === 'U') { e.preventDefault(); undo() }
  }

  // Dragging is extra: the buttons do everything. Controls on the card keep their own pointer.
  const down = (e: PointerEvent) => {
    // The main button only (a mouse's right or middle button is not a drag).
    if (e.button > 0) return
    if ((e.target as Element).closest('button, a, input, textarea, select, label, [role="radio"]')) return
    drag.current = { x: e.clientX, id: e.pointerId }
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
  }
  const move = (e: PointerEvent) => { if (drag.current && drag.current.id === e.pointerId) setDx(e.clientX - drag.current.x) }
  const up = () => {
    if (!drag.current) return
    drag.current = null
    const d = dx
    setDx(0)
    // Selecting text on the card (the plan, a command) is not a swipe.
    if (window.getSelection()?.isCollapsed === false) return
    if (d > SWIPE_PX) step()
    else if (d < -SWIPE_PX) skip()
  }
  // The browser took the gesture (a scroll): drop the drag, never act on it.
  const cancel = () => { drag.current = null; setDx(0) }
  // Opening a pull request counts as Later.
  const clicked = (e: MouseEvent) => { if ((e.target as Element).closest('a[data-open-pr]')) skip() }

  const nextId = left[1] ?? null
  // Failed by its row's kind, or, for a failed request with no row, by its own state.
  const failed = lead?.need ? FAILED_KINDS.has(lead.need.kind) : lead?.item?.state === 'failed'
  const upNext = left.slice(1, 4)
  const more = Math.max(0, left.length - 4)
  const dragStyle: CSSProperties | undefined = dx && !reduce ? { transform: `translateX(${dx}px) rotate(${dx / 24}deg)` } : undefined

  const age = (l: InboxLine) => (l.updatedAt ? ago(l.updatedAt, now) : l.updated)

  return (
    <section ref={root} tabIndex={-1} aria-label="Catch up" onKeyDown={keys} className="ix-deckw wrap-anywhere outline-none" data-deck data-motion={reduce ? 'reduce' : undefined}>
      <div className="ix-deckmain">
        <header className="ix-top">
          <h1>Catch up{app ? ` · ${labelOf(app)}` : ''}</h1>
          <span className="num text-[14px] text-faint" data-deck-position>{card ? `${at} / ${ids.length}` : `${ids.length} / ${ids.length}`}</span>
          <span className="ix-sp" />
          <button type="button" className="ix-btn ghost" onClick={undo} disabled={laterCount === 0} data-deck-undo><Undo2Icon aria-hidden="true" />Undo later</button>
          <button type="button" className="ix-btn" onClick={onExit} data-deck-exit><ListIcon aria-hidden="true" />List</button>
        </header>
        {/* Each card change and the end are read out: focus stays on the deck, so nothing else says the card changed. */}
        <p className="sr-only" aria-live="polite" data-deck-live>{card && lead
          ? `${at} of ${ids.length}: ${lead.label}, ${lead.title}${card.itemKey === '—' ? '' : ` ${card.itemKey}`}`
          : `All caught up: ${handled} handled, ${laterCount} left for later`}</p>
        <div className="ix-stage">
          {banners}
          {card && lead ? (
            <>
              <article aria-label={`${lead.title} ${card.itemKey === '—' ? '' : card.itemKey}`.trim()} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onClickCapture={clicked}
                className="ix-card3" style={dragStyle} data-deck-card={card.id} data-swipe={dx > SWIPE_PX ? 'right' : dx < -SWIPE_PX ? 'left' : undefined}>
                <div className="ix-c3h">
                  <span aria-hidden="true" className={failed ? 'ix-dot bad' : 'ix-dot'} />
                  <b data-deck-state>{failed ? 'Failed' : 'Waiting on you'}</b>
                  {(card.itemKey !== '—' || age(lead)) && <span>·{card.itemKey !== '—' && <> <span className="mono text-xs">{card.itemKey}</span></>}{age(lead) && <>{card.itemKey !== '—' ? ' ·' : ''} {age(lead)}</>}</span>}
                  <span className="flex-1" />
                  {showApp && lead.app && <AppTag app={lead.app} style={styleOf(lead.app)} />}
                </div>
                <p className="ix-c3k"><span className="ix-kd" data-tone={markOf(lead, failed ? 'failed' : 'needs').tone}>{lead.need ? needLabel(lead.need.kind) : lead.label}</span>
                  <span className={lead.untitled && !lead.keyTitle && lead.title === 'Untitled' ? 'italic text-faint' : undefined}>{lead.title}</span></p>
                <h3 className="ix-c3t" data-deck-ask>{deckAsk(lead, failed)}</h3>
                <div className="ix-c3b">
                  {[card, ...(nextId ? [cards.get(nextId)!] : [])].map(c => (
                    <DeckSlot key={c.id} card={c} current={c.id === card.id} env={env} fetcher={fetcher} onSent={onSent} slot={el => { slotEl.current = el }} />
                  ))}
                  {note && <p role="status" className="text-[13px] text-muted-foreground" data-deck-note>{note}</p>}
                </div>
                <div className="ix-c3f">
                  <button type="button" className="ix-open" onClick={() => onOpen(lead)} data-deck-open>Open in the inbox</button>
                  <span className="ix-sp" />
                  <button type="button" className="ix-btn ix-later" onClick={() => skip()} data-deck-later>Later <kbd className="ix-kbd" aria-hidden="true">←</kbd></button>
                </div>
              </article>
              <p className="ix-hint2" data-deck-hint>Drag right or <kbd className="ix-kbd">→</kbd> to open the card&apos;s step: nothing is sent until you confirm · left or <kbd className="ix-kbd">←</kbd> for later · <kbd className="ix-kbd">U</kbd> to undo it</p>
            </>
          ) : (
            <div className="ix-caught" data-deck-end>
              <CircleCheckIcon aria-hidden="true" />
              <h3>All caught up</h3>
              <p data-deck-counts>{handled} handled · {laterCount} left for later</p>
              <button type="button" className="ix-btn" onClick={onExit} data-deck-back>Back to the list</button>
            </div>
          )}
        </div>
      </div>
      <aside aria-label="Up next" className="ix-upnext" data-deck-next>
        <div className="ix-unh"><b>Up next</b><span data-deck-left>{Math.max(left.length - 1, 0)}</span></div>
        {upNext.map(id => {
          const c = cards.get(id)!
          const l = c.lines[0]
          const bad = l.need ? FAILED_KINDS.has(l.need.kind) : l.item?.state === 'failed'
          return (
            <button key={id} type="button" onClick={() => jump(id)} data-deck-jump={id} className="ix-un">
              <RowIcon mark={markOf(l, bad ? 'failed' : 'needs')} />
              <span>
                <b className={l.untitled && !l.keyTitle && l.title === 'Untitled' ? 'none' : undefined}>{l.title}</b>
                <span className="ix-sub">{l.label}{l.sentence ? ` · ${l.sentence}` : ''}</span>
                {showApp && l.app && <em style={styleOf(l.app)}><span className="ix-folder" aria-hidden="true" />{labelOf(l.app)}</em>}
              </span>
              {age(l) && <i>{age(l)}</i>}
            </button>
          )
        })}
        {more > 0 && <p className="ix-muted" data-deck-more>{`and ${more} more`}</p>}
        {!upNext.length && <p className="ix-muted">Nothing after this one.</p>}
      </aside>
    </section>
  )
}
