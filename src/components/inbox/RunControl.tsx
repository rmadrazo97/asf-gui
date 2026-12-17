import { LoaderCircleIcon, LockIcon } from 'lucide-react'
import { useContext, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { closeCommand, killCommand, retryCommand, CLOSE_REASONS, type PersonReason } from '../../commands.ts'
import { DecideContext, sendAct, unavailable, type ActAction } from '../../decide.ts'
import { why, type Action, type Viewer, type Why } from '../../viewer.ts'
import { Cmd } from '../CopyCommand.tsx'
import { Button } from '../ui/button.tsx'

/** Why an action is not offered here, with the command that does it in a terminal. Never a disabled button with no word. */
export function WhyLine({ why: w, command }: { why: Why; command: string | null }) {
  return (
    <div className="grid gap-1.5" data-why>
      <p className="m-0 flex items-center gap-1.5 text-[13px] text-muted-foreground" data-why-text>
        <LockIcon className="size-3.5 shrink-0" aria-hidden="true" />{w.text}
      </p>
      {command && <div data-why-command><Cmd text={command} /></div>}
    </div>
  )
}

/** The words of each run control action. */
const WORDS: Record<ActAction, { button: string; ask: (key: string) => string; yes: (key: string) => string; keep: string; sent: string }> = {
  retry: { button: 'Retry', ask: k => `Retry ${k}?`, yes: k => `Yes, retry ${k}`, keep: 'Keep it', sent: 'Retry sent.' },
  kill: { button: 'Stop this run', ask: k => `Stop ${k}?`, yes: () => 'Yes, stop this run', keep: 'Keep it running', sent: 'Stop sent.' },
  close: { button: 'Close…', ask: k => `Close ${k}?`, yes: k => `Close ${k}`, keep: 'Keep it', sent: 'Close sent.' },
}

/** The command for an action, given the reason picked (close only). */
function commandFor(action: ActAction, key: string, reason: PersonReason | null): string | null {
  switch (action) {
    case 'retry': return retryCommand(key)
    case 'kill': return killCommand(key)
    case 'close': return reason ? closeCommand(key, reason) : null
  }
}

/**
 * The four reasons a person closes or cancels for, as a radio group: one tab stop (the picked reason, else the first),
 * and the arrow keys move and pick, as radios do.
 */
export function ReasonPicker({ value, onChange, label }: { value: PersonReason | null; onChange: (r: PersonReason) => void; label: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const current = value ? CLOSE_REASONS.indexOf(value) : -1
  const keys = (e: KeyboardEvent, i: number) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = (i + step + CLOSE_REASONS.length) % CLOSE_REASONS.length
    onChange(CLOSE_REASONS[next])
    refs.current[next]?.focus()
  }
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5" data-reason-picker>
      {CLOSE_REASONS.map((r, i) => (
        <button key={r} ref={el => { refs.current[i] = el }} type="button" role="radio" aria-checked={value === r} onClick={() => onChange(r)} data-reason={r}
          tabIndex={i === (current >= 0 ? current : 0) ? 0 : -1} onKeyDown={e => keys(e, i)}
          className={`cursor-pointer rounded-full border border-solid px-2.5 py-1 text-xs [font:inherit] ${value === r ? 'border-foreground bg-foreground text-background' : 'border-border bg-card text-foreground hover:bg-muted'}`}>
          {r}
        </button>
      ))}
    </div>
  )
}

/**
 * One run control action on one item (retry, close or kill), for the person signed in here: the button opens a confirm
 * (close: a reason picker), which sends it through the console server. The button then shows a spinner and stays
 * pending until the page has read the factory again (`onSent`). A refusal shows the factory's message unchanged; an
 * unavailable answer shows it with the command. Not allowed here: the reason and the command to copy instead.
 * Kill's command stays on screen whatever happens.
 */
export function RunControl({ action, itemKey, viewer, now, onSent, primary = false }: {
  action: ActAction; itemKey: string; viewer: Viewer; now: number
  /** After it went through: reads the factory again; resolves when the reads land. */
  onSent: () => Promise<void>
  primary?: boolean
}) {
  const decide = useContext(DecideContext)
  const w = why(action as Action, viewer, now)
  const words = WORDS[action]
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState<PersonReason | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<{ text: string; command: string | null } | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const openRef = useRef<HTMLButtonElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const focus = useRef<'box' | 'button' | null>(null)
  useEffect(() => {
    // After a confirmed action the button is disabled until the reads land: focus goes back to it once it is not.
    if (focus.current === 'button' && busy) return
    const to = focus.current
    focus.current = null
    if (to === 'box') boxRef.current?.focus()
    if (to === 'button') openRef.current?.focus()
  }, [open, busy])
  const show = () => { focus.current = 'box'; setOpen(true); setFailed(null); setDone(null) }
  const hide = () => { focus.current = 'button'; setOpen(false); setReason(null) }
  const keys = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    // Escape closes only the confirm, not the pane around it.
    e.preventDefault()
    e.stopPropagation()
    hide()
  }
  const command = commandFor(action, itemKey, reason)

  if (w) {
    return (
      <div className="grid gap-2" data-act={action} data-act-gated>
        {action === 'close' && <ReasonPicker value={reason} onChange={setReason} label={`Reason to close ${itemKey}`} />}
        <WhyLine why={w} command={command} />
        {action === 'close' && !command && <p className="m-0 text-xs text-faint">Pick a reason to get the command.</p>}
      </div>
    )
  }

  const send = async () => {
    if (!decide || busy) return
    if (action === 'close' && !reason) return
    setBusy(true)
    setFailed(null)
    const r = action === 'close' ? await sendAct(decide.fetcher, 'close', { key: itemKey, reason: reason! })
      : await sendAct(decide.fetcher, action, { key: itemKey })
    if (r.ok) {
      setDone(words.sent)
      focus.current = 'button'
      setOpen(false)
      await onSent().catch(() => {})
      setBusy(false)
      return
    }
    setBusy(false)
    setFailed({ text: r.message, command: unavailable(r) ? commandFor(action, itemKey, reason) : null })
    // The sign-in ended on the server: read the session again, so the page offers sign-in.
    if (r.status === 401) void decide.reload()
  }

  let body: ReactNode
  if (!open) {
    body = (
      <div>
        <Button ref={openRef} size="sm" variant={primary ? (action === 'kill' ? 'destructive' : 'default') : 'outline'} onClick={show} disabled={busy}
          data-act-open={action}>
          {busy && <LoaderCircleIcon className="bui-spin" aria-hidden="true" />}{words.button}
        </Button>
      </div>
    )
  } else {
    body = (
      <div ref={boxRef} tabIndex={-1} role="group" aria-label={words.ask(itemKey)} onKeyDown={keys} className="grid gap-2 rounded-md border border-solid border-border p-3 text-[13px] outline-none" data-act-confirm={action}>
        <p className="m-0 font-medium">{words.ask(itemKey)}</p>
        {action === 'close' && <ReasonPicker value={reason} onChange={setReason} label={`Reason to close ${itemKey}`} />}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={action === 'kill' ? 'destructive' : 'default'} onClick={() => void send()} disabled={busy || (action === 'close' && !reason)} data-act-send={action}>
            {busy && <LoaderCircleIcon className="bui-spin" aria-hidden="true" />}{words.yes(itemKey)}
          </Button>
          <Button size="sm" variant="ghost" onClick={hide} disabled={busy} data-act-keep>{words.keep}</Button>
        </div>
      </div>
    )
  }
  return (
    <div className="grid gap-2" data-act={action}>
      {body}
      {failed && (
        <div role="alert" className="grid gap-1.5" data-act-error={action}>
          <p className="m-0 text-[13px] text-bad">{failed.text}</p>
          {failed.command && <Cmd text={failed.command} />}
        </div>
      )}
      {done && <p role="status" className="m-0 text-[13px] text-ok" data-act-done={action}>{done}</p>}
      {action === 'kill' && <div data-kill-command><Cmd text={killCommand(itemKey)} /></div>}
    </div>
  )
}
