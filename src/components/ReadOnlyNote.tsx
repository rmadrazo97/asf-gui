// A screen's "Read-only" note, shared by the screens that only show code (Agents and Machines): a real button whose
// panel opens on hover, focus and tap (never a toggle, so hover-then-click keeps it open), stays open while the pointer
// is over the panel or a press inside it, and closes on Escape, blur and a tap outside. The panel is the
// shared Radix popover (portalled, kept inside the viewport by `collisionPadding`), described by the button. Each
// screen passes its own copy as children.
import { InfoIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover.tsx'
import './readOnlyNote.css'

/** How long the panel waits for the pointer to cross from the button to the panel before it closes. */
const LEAVE_MS = 150

export function ReadOnlyNote({ label = 'Read-only', variant = 'pill', children, ...rest }: {
  label?: string; variant?: 'pill' | 'line'; children: ReactNode; [data: `data-${string}`]: string
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const over = useRef({ button: false, panel: false })
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  const hold = () => clearTimeout(timer.current)
  const leaveSoon = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => { if (!over.current.button && !over.current.panel) setOpen(false) }, LEAVE_MS)
  }
  const mouse = (e: { pointerType: string }) => e.pointerType === 'mouse'
  return <Popover open={open} onOpenChange={o => { if (!o) setOpen(false) }}>
    <PopoverTrigger asChild>
      <button type="button" className={`ro-note ro-note-${variant}`} aria-describedby={open ? id : undefined} aria-controls={open ? id : undefined}
        // The panel is a tooltip-like note, not a dialog: Radix's trigger attributes are dropped.
        aria-haspopup={undefined} aria-expanded={undefined} {...rest}
        onPointerEnter={e => { if (mouse(e)) { over.current.button = true; hold(); setOpen(true) } }}
        onPointerLeave={e => { if (mouse(e)) { over.current.button = false; leaveSoon() } }}
        onFocus={() => setOpen(true)}
        // Focus moving into the panel (a press there, to select its text) keeps it open; Radix closes it when focus
        // then leaves the panel, or on a press outside.
        onBlur={e => { over.current.button = false; if (!(e.relatedTarget instanceof Node && panel.current?.contains(e.relatedTarget))) setOpen(false) }}
        // A click or tap opens it and never closes it: Radix's toggle is skipped.
        onClick={e => { e.preventDefault(); setOpen(true) }}
        onKeyDown={e => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false) } }}>
        <InfoIcon aria-hidden="true" />{label}
      </button>
    </PopoverTrigger>
    <PopoverContent ref={panel} id={id} role="tooltip" className="ro-pop" align={variant === 'pill' ? 'end' : 'start'} side={variant === 'pill' ? 'bottom' : 'top'}
      sideOffset={8} collisionPadding={8} data-ro-panel=""
      onOpenAutoFocus={e => e.preventDefault()} onCloseAutoFocus={e => e.preventDefault()}
      onPointerEnter={e => { if (mouse(e)) { over.current.panel = true; hold() } }}
      onPointerLeave={e => { if (mouse(e)) { over.current.panel = false; leaveSoon() } }}>
      {children}
    </PopoverContent>
  </Popover>
}
