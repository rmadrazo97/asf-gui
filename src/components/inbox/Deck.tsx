import { ArrowLeftIcon, CircleCheckIcon, ListIcon, PanelRightOpenIcon, Undo2Icon } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { prefersReducedMotion } from '../../apps/view.ts'
import type { Item, Need } from '../../data.ts'
import { FAILED_KINDS, primaryAction, type InboxLine } from '../../inbox.ts'
import { ITEM_KEY } from '../../nav.ts'
import { useItemDetail, type Fetch } from '../../useItemDetail.ts'
import { EntityChip } from '../bui/entity-chip.tsx'
import { Button } from '../ui/button.tsx'
import { ActionCards, type CardEnv } from './ActionCard.tsx'
import { cardNeeds } from './cards.ts'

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
/** How far a card is dragged before it counts as a swipe. */
const SWIPE_PX = 120

/** Where focus may be typing: the deck's keys leave it alone. */
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || !!t.closest('input, textarea, select'))

/**
 * One card of the deck, current or the next one held hidden: reads its item (decision cards only) and shows the same
 * action cards as the pane. Kept mounted by its id, so the next card's read is in when it comes up.
 */
function DeckSlot({ card, current, env, fetcher, onSent, slot }: {
  card: DeckCard; current: boolean; env: Omit<CardEnv, 'detail' | 'onSent' | 'onReload'>; fetcher?: Fetch
  onSent: (keys: string[], reload: () => Promise<void>) => Promise<void>
  slot: (el: HTMLDivElement | null) => void
}) {
  const reads = ITEM_KEY.test(card.itemKey) && (card.needs.length === 0 || card.needs.some(n => DECISION_KINDS.has(n.kind)))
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
export function Deck({ ids, cards, env, fetcher, onSent, onOpen, onExit, paneOpen, onClosePane, showApp, styleOf }: {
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
}) {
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
      case 'close': case 'retry': case 'kill': {
        const open = el.querySelector<HTMLButtonElement>(`[data-act-open="${p}"]`)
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

  return (
    <section ref={root} tabIndex={-1} aria-label="Catch up" onKeyDown={keys} className="inbox-deck grid min-w-0 gap-4 outline-none" data-deck data-motion={reduce ? 'reduce' : undefined}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-[15px] font-semibold">Catch up</h2>
        <span className="num text-[13px] text-faint" data-deck-position>{card ? `${at} / ${ids.length}` : `${ids.length} / ${ids.length}`}</span>
        <span className="flex-1" />
        <Button variant="ghost" size="sm" onClick={undo} disabled={laterCount === 0} data-deck-undo><Undo2Icon aria-hidden="true" />Undo later</Button>
        <Button variant="outline" size="sm" onClick={onExit} data-deck-exit><ListIcon aria-hidden="true" />List</Button>
      </div>
      {/* Each card change and the end are read out: focus stays on the deck, so nothing else says the card changed. */}
      <p className="sr-only" aria-live="polite" data-deck-live>{card && lead
        ? `${at} of ${ids.length}: ${lead.label}, ${lead.title}${card.itemKey === '—' ? '' : ` ${card.itemKey}`}`
        : `All caught up: ${handled} handled, ${laterCount} left for later`}</p>
      <div className="inbox-deck-body grid items-start gap-4">
        {card && lead ? (
          <div className="grid min-w-0 gap-2">
            <article aria-label={`${lead.title} ${card.itemKey === '—' ? '' : card.itemKey}`.trim()} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onClickCapture={clicked}
              className="inbox-deck-card grid gap-3 rounded-[calc(var(--r)*2)] border border-solid border-border bg-card p-4" style={dragStyle}
              data-deck-card={card.id} data-swipe={dx > SWIPE_PX ? 'right' : dx < -SWIPE_PX ? 'left' : undefined}>
              <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
                <span aria-hidden="true" className={`size-2 rounded-sm ${failed ? 'bg-bad' : 'bg-info'}`} />
                <span className="font-medium text-foreground" data-deck-state>{failed ? 'Failed' : 'Waiting on you'}</span>
                {card.itemKey !== '—' && <span className="mono text-xs">{card.itemKey}</span>}
                <span className="flex-1" />
                {showApp && lead.app && <EntityChip name={lead.app} style={styleOf(lead.app)} />}
              </div>
              <p className="text-[13px] text-muted-foreground"><span className="font-medium text-foreground">{lead.label}</span>
                {' · '}<span className={lead.untitled ? 'italic text-faint' : undefined}>{lead.title}</span></p>
              {[card, ...(nextId ? [cards.get(nextId)!] : [])].map(c => (
                <DeckSlot key={c.id} card={c} current={c.id === card.id} env={env} fetcher={fetcher} onSent={onSent} slot={el => { slotEl.current = el }} />
              ))}
              {note && <p role="status" className="text-[13px] text-muted-foreground" data-deck-note>{note}</p>}
              <div className="-mx-4 -mb-4 flex flex-wrap items-center gap-2 rounded-b-[calc(var(--r)*2)] border-0 border-t border-solid border-border bg-muted px-4 py-2.5">
                <Button variant="ghost" size="sm" onClick={() => onOpen(lead)} data-deck-open><PanelRightOpenIcon aria-hidden="true" />Open</Button>
                <span className="flex-1" />
                <Button variant="outline" size="sm" onClick={() => skip()} data-deck-later><ArrowLeftIcon aria-hidden="true" />Later</Button>
              </div>
            </article>
            <p className="text-xs text-faint" data-deck-hint>→ or drag right opens the card&apos;s step: nothing is sent until you confirm. ← or drag left: Later.</p>
          </div>
        ) : (
          <div className="grid justify-items-center gap-2 rounded-[calc(var(--r)*2)] border border-solid border-border bg-card p-8 text-center" data-deck-end>
            <CircleCheckIcon className="size-10 text-ok" aria-hidden="true" />
            <h3 className="text-[18px] font-semibold">All caught up</h3>
            <p className="text-[13px] text-muted-foreground" data-deck-counts>{handled} handled · {laterCount} left for later</p>
            <Button variant="outline" size="sm" onClick={onExit} data-deck-back>Back to the list</Button>
          </div>
        )}
        <aside aria-label="Up next" className="inbox-deck-next grid content-start gap-1" data-deck-next>
          <div className="flex items-center justify-between px-1 text-[13px]"><span className="font-semibold">Up next</span><span className="num text-faint" data-deck-left>{Math.max(left.length - 1, 0)}</span></div>
          {upNext.map(id => {
            const c = cards.get(id)!
            const l = c.lines[0]
            return (
              <button key={id} type="button" onClick={() => jump(id)} data-deck-jump={id}
                className="grid w-full cursor-pointer gap-0.5 rounded-md px-2 py-1.5 text-left hover:bg-muted">
                <span className={l.untitled ? 'truncate text-[13px] italic text-faint' : 'truncate text-[13px] font-medium text-foreground'}>{l.title}</span>
                <span className="truncate text-xs text-muted-foreground">{l.label}{c.itemKey !== '—' ? ` · ${c.itemKey}` : ''}</span>
              </button>
            )
          })}
          {more > 0 && <p className="px-2 text-xs text-faint" data-deck-more>{`and ${more} more`}</p>}
          {!upNext.length && <p className="px-2 text-xs text-faint">Nothing after this one.</p>}
        </aside>
      </div>
    </section>
  )
}
