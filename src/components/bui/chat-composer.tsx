// Adapted from Beautiful UI's `chat-composer`: https://www.beautifului.dev/r/chat-composer.json (MIT licence).
// Kept: the composer (a growing text box in a rounded well, a hint under it and a round send button). Removed: the tabs,
// the scripted replies, the suggestion chips and the thread. Icons are lucide; tokens are this repo's.
import { ArrowUpIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils.ts'

/** A text box with a send button: the note that sends a brief back, or an own answer. */
type Data = Record<`data-${string}`, string>

export function ChatComposer({ value, onChange, onSend, placeholder, labelledBy, hint, sendLabel, max, disabled = false, busy = false, invalid = false, boxData, sendData, ...data }: {
  value: string; onChange: (v: string) => void; onSend: () => void
  placeholder: string
  /** The id of the visible sentence that names the box; without one, the placeholder names it. */
  labelledBy?: string
  /** Under the box, left of the button. */
  hint?: ReactNode
  /** The send button's accessible name. */
  sendLabel: string
  /** The longest text the factory takes; the count shows near it. */
  max?: number
  disabled?: boolean
  busy?: boolean
  invalid?: boolean
  /** Data attributes for the text box and the send button. */
  boxData?: Data; sendData?: Data
} & Record<`data-${string}`, string | undefined>) {
  const near = max !== undefined && value.length > max * 0.9
  return (
    <div className={cn('grid gap-1 rounded-[calc(var(--r)+2px)] border border-solid bg-card p-2 focus-within:border-ring', invalid ? 'border-bad' : 'border-border')} {...data}>
      <textarea value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} rows={2} disabled={disabled} aria-invalid={invalid || undefined}
        aria-labelledby={labelledBy} aria-label={labelledBy ? undefined : placeholder}
        onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !disabled && !busy) { e.preventDefault(); onSend() } }}
        className="w-full min-w-0 resize-y border-0 bg-transparent px-1.5 py-1 text-sm text-foreground outline-none placeholder:text-faint [font:inherit]" {...boxData} />
      <div className="flex items-center gap-2 pl-1.5">
        <span className="min-w-0 flex-1 text-xs text-faint">{hint}</span>
        {near && <span className={cn('num text-xs', value.length > max! ? 'text-bad' : 'text-faint')}>{value.length}/{max}</span>}
        <button type="button" onClick={onSend} disabled={disabled || busy} aria-label={sendLabel} title={sendLabel} data-composer-send {...sendData}
          // `text-background!`: the page's unlayered button reset (`color: inherit`, src/styles.css) beats a layered utility,
          // which left the arrow the colour of the disc.
          className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-foreground text-background! disabled:cursor-default disabled:opacity-40">
          <ArrowUpIcon className={cn('size-4', busy && 'bui-spin')} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
