import { OctagonXIcon, RotateCcwIcon, XCircleIcon } from 'lucide-react'
import { useContext, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useAppRepo } from '../../apps/label.ts'
import type { PersonReason } from '../../commands.ts'
import { DecideContext, sendAct } from '../../decide.ts'
import { bulkActions, BULK_CAP, type BulkResult, type InboxLine } from '../../inbox.ts'
import { LOST, useLostAnswer } from '../../useLostAnswer.ts'
import type { RunAct, Viewer } from '../../viewer.ts'
import { SelectionActions, SelectionButton } from '../bui/selection-actions.tsx'
import { Button } from '../ui/button.tsx'
import { ReasonPicker, WhyLine } from './RunControl.tsx'

const WORDS: Record<RunAct, { button: string; ask: (n: number) => string; yes: (n: number) => string; Icon: typeof RotateCcwIcon }> = {
  retry: { button: 'Retry', ask: n => `Retry ${n === 1 ? 'this request' : `these ${n} requests`}?`, yes: n => `Yes, retry ${n}`, Icon: RotateCcwIcon },
  close: { button: 'Close…', ask: n => `Close ${n === 1 ? 'this request' : `these ${n} requests`}?`, yes: n => `Close ${n}`, Icon: XCircleIcon },
  kill: { button: 'Stop', ask: n => `Stop ${n === 1 ? 'this run' : `these ${n} runs`}?`, yes: n => `Yes, stop ${n}`, Icon: OctagonXIcon },
}

/**
 * The selection bar (PRD §4.2): run control only (Retry, Close with one reason for all, Stop), and only what every
 * selected row takes; else one line saying why. Each action asks first, listing the keys, then sends one request at a
 * time ("3 of 5 done"), and hands what happened to `onFinished`.
 */
export function BulkBar({ rows, viewer, now, note, onClear, onFinished, onBusy }: {
  /** The selected requests: each one's rows in the list (a request may have several). */
  rows: readonly (readonly InboxLine[])[]
  viewer: Viewer; now: number
  /** How the last bulk action ended ("4 done, 1 refused"). */
  note: string | null
  onClear: () => void
  /** After the last call: what went through and what was refused. Resolves once the page read the factory again. */
  onFinished: (r: BulkResult) => Promise<void>
  /** A bulk action starts sending (true) or has ended (false): the page keeps the bar while it sends. */
  onBusy?: (busy: boolean) => void
}) {
  const decide = useContext(DecideContext)
  // Each selected request's role is checked on its own app's repo (only once the factory sends roles).
  const offer = bulkActions(rows, viewer, now, useAppRepo())
  const [step, setStep] = useState<RunAct | null>(null)
  const [reason, setReason] = useState<PersonReason | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const lost = useLostAnswer('bulk', 'bulk')
  const box = useRef<HTMLDivElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  // The action button that opened the confirm: focus goes back to it when the confirm closes.
  const opener = useRef<HTMLElement | null>(null)
  const keys = rows.map(r => r[0].key)
  // The confirm takes focus when it opens.
  useEffect(() => { if (step) box.current?.focus() }, [step])
  // A step for an action the selection no longer takes goes.
  const shownStep = step && offer.actions.includes(step) ? step : null

  const hide = () => { setStep(null); setReason(null) }
  const back = () => {
    const b = opener.current
    if (b?.isConnected) b.focus()
    else wrap.current?.focus()
  }
  const escape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    // Escape closes the confirm only, not the pane or the deck.
    e.preventDefault()
    e.stopPropagation()
    hide()
    back()
  }

  const run = async (action: RunAct) => {
    if (!decide || progress || lost.held) return
    if (action === 'close' && !reason) return
    const picked = reason
    const todo = [...keys]
    hide()
    const result: BulkResult = { done: [], refused: {}, unknown: {}, left: [] }
    let unsure: string | null = null
    setProgress({ done: 0, total: todo.length })
    onBusy?.(true)
    wrap.current?.focus()
    // One at a time: each call waits for the one before it.
    for (const key of todo) {
      const r = action === 'close' ? await sendAct(decide.fetcher, 'close', { key, reason: picked! }) : await sendAct(decide.fetcher, action, { key })
      if (r.ok) result.done.push(key)
      else {
        // Nothing after a lost answer, or one that never left this page, is sent.
        if (r.maybe) { result.unknown[key] = `${LOST} Check where it stands before you send it again.`; unsure = key; break }
        if (r.unsent) { result.why = r.message; break }
        result.refused[key] = r.message
        // The sign-in ended on the server: nothing after this can go through either.
        if (r.ended) { void decide.reload(); break }
      }
      setProgress({ done: result.done.length + Object.keys(result.refused).length, total: todo.length })
    }
    result.left = todo.filter(k => !result.done.includes(k) && !(k in result.refused) && !(k in result.unknown))
    try {
      const finish = () => onFinished(result).catch(() => {})
      await (unsure ? lost.lose(finish, { id: unsure, by: action }) : finish())
    } finally {
      setProgress(null)
      onBusy?.(false)
    }
    // Focus was on the confirm, now gone: back to the action, or the bar.
    const at = document.activeElement
    if (!at || at === document.body || at === wrap.current) back()
  }

  const lead = `${rows.length} selected${rows.length >= BULK_CAP ? ` (${BULK_CAP} at most)` : ''}`
  return (
    <div ref={wrap} tabIndex={-1} className="grid justify-items-start gap-2 outline-none" data-bulk>
      <SelectionActions label="Selected requests" lead={lead} onClear={onClear} data-bulk-bar
        busy={progress ? `${progress.done} of ${progress.total} done` : undefined}>
        {offer.actions.map(a => {
          const { Icon } = WORDS[a]
          return (
            <SelectionButton key={a} tone={a === 'kill' ? 'bad' : 'quiet'} onClick={e => { opener.current = e.currentTarget; setStep(a); setReason(null) }} aria-expanded={shownStep === a} disabled={lost.held} data-bulk-open={a}>
              <Icon aria-hidden="true" />{WORDS[a].button}
            </SelectionButton>
          )
        })}
        {note && <span role="status" className="px-2.5 text-[12.5px] text-muted-foreground" data-bulk-note>{note}</span>}
      </SelectionActions>
      {offer.why && !progress && <div data-bulk-why><WhyLine why={offer.why} command={null} /></div>}
      {shownStep && (
        <div ref={box} tabIndex={-1} role="group" aria-label={WORDS[shownStep].ask(keys.length)} onKeyDown={escape} data-bulk-confirm={shownStep}
          className="grid w-full max-w-xl gap-2 rounded-md border border-solid border-border bg-card p-3 text-[13px] outline-none">
          <p className="m-0 font-medium">{WORDS[shownStep].ask(keys.length)}</p>
          <p className="m-0 flex flex-wrap gap-1" data-bulk-keys>{keys.map(k => <span key={k} className="mono rounded-md bg-muted px-1.5 py-px text-xs text-muted-foreground">{k}</span>)}</p>
          {shownStep === 'close' && <ReasonPicker value={reason} onChange={setReason} label="Reason to close them" />}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={shownStep === 'kill' ? 'destructive' : 'default'} disabled={shownStep === 'close' && !reason}
              onClick={() => void run(shownStep)} data-bulk-send={shownStep}>{WORDS[shownStep].yes(keys.length)}</Button>
            <Button size="sm" variant="ghost" onClick={() => { hide(); back() }} data-bulk-keep>Keep them</Button>
          </div>
        </div>
      )}
    </div>
  )
}
