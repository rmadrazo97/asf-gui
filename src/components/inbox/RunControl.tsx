import { EyeIcon, LoaderCircleIcon, LockIcon } from 'lucide-react'
import { useContext, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { cancelCommand, closeCommand, killCommand, retryCommand, CLOSE_REASONS, type PersonReason } from '../../commands.ts'
import { useItemRepo } from '../../access.ts'
import { DecideContext, seenOf, sendAct, sendDecision, unavailable, type ActAction } from '../../decide.ts'
import type { ItemDetail } from '../../live.ts'
import { readAt, useLostAnswer, type LostAnswer } from '../../useLostAnswer.ts'
import { why, type Action, type Viewer, type Why } from '../../viewer.ts'
import { ShimmerBar } from '../bui/shimmer.tsx'
import { Cmd } from '../CopyCommand.tsx'
import { Button } from '../ui/button.tsx'

/**
 * Why an action is not offered here, with the command that does it in a terminal. Never a disabled button with no word.
 * Several actions held back for the same reason share one line, their commands side by side (wrapping when narrow).
 */
export function WhyLine({ why: w, command, label }: {
  why: Why; command: string | null | readonly string[]
  /** The action's button words, shown disabled when a GitHub role is missing. */
  label?: string
}) {
  // A missing GitHub role: the button, disabled, says which role on which repo; no command, as the factory refuses it too.
  if (w.need) return <NeedsRole why={w} label={label} />
  const commands = command === null ? [] : typeof command === 'string' ? [command] : command
  return (
    <div className="grid min-w-0 gap-1.5" data-why>
      <p className="m-0 flex items-center gap-1.5 text-[13px] text-muted-foreground" data-why-text>
        <LockIcon className="size-3.5 shrink-0" aria-hidden="true" />{w.text}
      </p>
      {commands.length === 1 && <div className="min-w-0" data-why-command><Cmd text={commands[0]} /></div>}
      {commands.length > 1 && (
        <div className="flex min-w-0 flex-wrap gap-2" data-why-commands>
          {commands.map(c => <div key={c} className="min-w-0 flex-[1_1_14rem]" data-why-command><Cmd text={c} /></div>)}
        </div>
      )}
    </div>
  )
}

/**
 * An action the person's GitHub role does not reach: a disabled button whose tip (hover and focus) says "Needs write on
 * owner/name", and the same words as a line, so they never hide behind a pointer.
 */
export function NeedsRole({ why: w, label }: { why: Why; label?: string }) {
  return (
    <div className="grid min-w-0 gap-1.5" data-why data-needs-role={w.need?.role}>
      {label && <span className="si-tw" data-si-tip={w.text}>
        <Button size="sm" variant="outline" disabled aria-description={w.text} data-needs-role-button>{label}</Button>
      </span>}
      <p className="m-0 flex items-center gap-1.5 text-[13px] text-muted-foreground" data-why-text>
        <EyeIcon className="size-3.5 shrink-0" aria-hidden="true" />{w.text}
      </p>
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

/** The reasons in words; `data-reason` keeps the factory's value. */
const REASON_WORDS: Record<PersonReason, string> = { wrong: 'Wrong', 'not-worth-it': 'Not worth it', duplicate: 'Duplicate', later: 'Later' }

/**
 * Text colour for a filled button: the page's unlayered button reset (`color: inherit`, src/styles.css) beats the
 * Button variants' layered `text-*` utility, so a filled button names its colour with `!` (as chat-composer.tsx does).
 */
const FILLED_INK = { default: 'text-primary-foreground!', destructive: 'text-primary-foreground!' } as const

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
    // The picked chip's `text-background!`: the page's unlayered button reset (`color: inherit`, src/styles.css) beats a
    // layered utility, which left the text the colour of the fill (as in src/components/bui/chat-composer.tsx).
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5" data-reason-picker>
      {CLOSE_REASONS.map((r, i) => (
        <button key={r} ref={el => { refs.current[i] = el }} type="button" role="radio" aria-checked={value === r} onClick={() => onChange(r)} data-reason={r}
          tabIndex={i === (current >= 0 ? current : 0) ? 0 : -1} onKeyDown={e => keys(e, i)}
          className={`cursor-pointer rounded-full border border-solid px-2.5 py-1 text-xs [font:inherit] ${value === r ? 'border-foreground bg-foreground text-background!' : 'border-border bg-card text-foreground hover:bg-muted'}`}>
          {REASON_WORDS[r]}
        </button>
      ))}
    </div>
  )
}

/** That an answer was lost, and whether the item has been read again since. */
const Lost = ({ lost }: { lost: LostAnswer }) => lost.text
  ? <p role="alert" className="m-0 text-[13px] text-warn" data-answer-lost={lost.held ? 'reading' : 'read'}>{lost.text}</p> : null

/**
 * One run control action on one item (retry, close or kill), for the person signed in here: the button opens a confirm
 * (close: a reason picker), which sends it through the console server. The button then shows a spinner and stays
 * pending until the page has read the factory again (`onSent`). A refusal shows the factory's message unchanged; an
 * unavailable answer shows it with the command. Not allowed here: the reason and the command to copy instead.
 * Kill's command stays on screen whatever happens.
 */
export function RunControl({ action, itemKey, viewer, now, detail, onSent, onDone, primary = false, link = false, label }: {
  action: ActAction; itemKey: string; viewer: Viewer; now: number
  /** The item's own read, where there is one: after a lost answer the button waits for it. */
  detail?: ItemDetail
  /** After it went through: reads the factory again; resolves when the reads land. */
  onSent: () => Promise<void>
  /** Says it went through where this control may be gone already. */
  onDone?: (text: string | null) => void
  primary?: boolean
  /** Shown as a link beside another card's primary button. */
  link?: boolean
  /** The button's words, when not the action's own ("Retry triage"). */
  label?: string
}) {
  const decide = useContext(DecideContext)
  const w = why(action as Action, viewer, now, useItemRepo())
  const words = WORDS[action]
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState<PersonReason | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<{ text: string; command: string | null } | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const lost = useLostAnswer(itemKey, action, detail && readAt(detail))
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
  const failure = failed && (
    <div role="alert" className="grid gap-1.5" data-act-error={action}>
      <p className="m-0 text-[13px] text-bad">{failed.text}</p>
      {failed.command && <Cmd text={failed.command} />}
    </div>
  )

  if (w) {
    return (
      <div className="grid gap-2" data-act={action} data-act-gated>
        {/* The refusal that ended the sign-in stays, so it is clear that nothing was done. */}
        {failure}
        <Lost lost={lost} />
        {action === 'close' && <ReasonPicker value={reason} onChange={setReason} label={`Reason to close ${itemKey}`} />}
        <WhyLine why={w} command={command} label={label ?? words.button} />
        {action === 'close' && !command && <p className="m-0 text-xs text-faint">Pick a reason to get the command.</p>}
      </div>
    )
  }

  const send = async () => {
    if (!decide || busy) return
    if (action === 'close' && !reason) return
    setBusy(true)
    setFailed(null)
    lost.clear()
    onDone?.(null)
    const r = action === 'close' ? await sendAct(decide.fetcher, 'close', { key: itemKey, reason: reason! })
      : await sendAct(decide.fetcher, action, { key: itemKey })
    if (r.ok) {
      setDone(words.sent)
      onDone?.(words.sent)
      focus.current = 'button'
      setOpen(false)
      await onSent().catch(() => {})
      setBusy(false)
      return
    }
    setBusy(false)
    if (r.maybe) {
      setOpen(false)
      void lost.lose(onSent)
      return
    }
    setFailed({ text: r.message, command: unavailable(r) ? commandFor(action, itemKey, reason) : null })
    // The sign-in ended on the server: read the session again, so the page offers sign-in.
    if (r.ended) void decide.reload()
  }

  let body: ReactNode
  if (!open) {
    body = (
      <div>
        <Button ref={openRef} size="sm" variant={link ? 'link' : primary ? (action === 'kill' ? 'destructive' : 'default') : 'outline'} onClick={show} disabled={busy || lost.held}
          className={link ? LINK : primary ? FILLED_INK[action === 'kill' ? 'destructive' : 'default'] : undefined} data-act-open={action}>
          {busy && <LoaderCircleIcon className="bui-spin" aria-hidden="true" />}{label ?? words.button}
        </Button>
      </div>
    )
  } else {
    body = (
      <div ref={boxRef} tabIndex={-1} role="group" aria-label={words.ask(itemKey)} onKeyDown={keys} className="grid gap-2 rounded-md border border-solid border-border p-3 text-[13px] outline-none" data-act-confirm={action}>
        <p className="m-0 font-medium">{words.ask(itemKey)}</p>
        {action === 'close' && <ReasonPicker value={reason} onChange={setReason} label={`Reason to close ${itemKey}`} />}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={action === 'kill' ? 'destructive' : 'default'} className={FILLED_INK[action === 'kill' ? 'destructive' : 'default']}
            onClick={() => void send()} disabled={busy || (action === 'close' && !reason)} data-act-send={action}>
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
      {failure}
      <Lost lost={lost} />
      {done && <p role="status" className="m-0 text-[13px] text-ok" data-act-done={action}>{done}</p>}
      {action === 'kill' && <div data-kill-command><Cmd text={killCommand(itemKey)} /></div>}
    </div>
  )
}

/** A control shown as a link beside a card's primary button. */
const LINK = 'px-1 text-muted-foreground! underline underline-offset-4 hover:text-foreground!'

/**
 * Cancel on an item that is not a brief (a failed run or triage): the owner's cancel decision, sent the same way as the
 * brief's (`/_console/decide`, action `cancel`, with the plan it was made on when the item has one). The button opens a
 * confirm with the four reasons; it then stays pending until the page has read the factory again (`onSent`), so the
 * row leaves the Inbox as a cancelled brief does. A refusal shows the factory's message unchanged (a factory that does
 * not cancel failed items yet answers `already-decided`); a changed plan reads the item again. Not allowed here: why,
 * and the command.
 */
export function CancelControl({ itemKey, viewer, now, detail, onSent, onReload, onDone, primary = false, link = false }: {
  itemKey: string; viewer: Viewer; now: number
  /** The item's own read: the plan the cancel is made on. */
  detail: ItemDetail
  onSent: () => Promise<void>
  /** Reads the item again, after the factory said its plan changed. */
  onReload: () => Promise<void>
  /** Says it went through where this control may be gone already. */
  onDone?: (text: string | null) => void
  primary?: boolean
  link?: boolean
}) {
  const decide = useContext(DecideContext)
  const w = why('cancel', viewer, now, useItemRepo())
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState<PersonReason | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<{ text: string; command: string | null } | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const lost = useLostAnswer(itemKey, 'cancel', readAt(detail))
  const openRef = useRef<HTMLButtonElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const focus = useRef<'box' | 'button' | null>(null)
  useEffect(() => {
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
    e.preventDefault()
    e.stopPropagation()
    hide()
  }

  const failure = failed && (
    <div role="alert" className="grid gap-1.5" data-act-error="cancel">
      <p className="m-0 text-[13px] text-bad">{failed.text}</p>
      {failed.command && <Cmd text={failed.command} />}
    </div>
  )

  if (w) return <div className="grid gap-2" data-act="cancel" data-act-gated>{failure}<Lost lost={lost} /><WhyLine why={w} command={cancelCommand(itemKey)} label="Cancel" /></div>
  if (detail.state === 'loading') {
    return <div className="grid gap-2" data-act="cancel" data-decide-loading aria-label="Loading"><ShimmerBar className="h-8 w-20 rounded-md" /></div>
  }
  if (detail.state !== 'ok' || !decide) {
    return <div className="grid gap-2" data-act="cancel"><WhyLine why={{ text: 'Could not read this request now' }} command={cancelCommand(itemKey)} /></div>
  }
  const seen = seenOf(detail.data.brief)

  const send = async () => {
    if (busy || !reason) return
    setBusy(true)
    setFailed(null)
    lost.clear()
    onDone?.(null)
    const r = await sendDecision(decide.fetcher, 'cancel', { key: itemKey, reason }, seen)
    if (r.ok) {
      setDone('Cancel sent.')
      onDone?.('Cancelled.')
      focus.current = 'button'
      setOpen(false)
      await onSent().catch(() => {})
      setBusy(false)
      return
    }
    setBusy(false)
    if (r.maybe) {
      setOpen(false)
      void lost.lose(onSent)
      return
    }
    setFailed({ text: r.message, command: unavailable(r) ? cancelCommand(itemKey, reason) : null })
    // The plan changed while the person looked: read the item again, so the next cancel is made on the live plan.
    if (r.status === 409 && r.brief) void onReload()
    if (r.ended) void decide.reload()
  }

  const body = !open ? (
    <div>
      <Button ref={openRef} size="sm" variant={link ? 'link' : primary ? 'default' : 'outline'} onClick={show} disabled={busy || lost.held}
        className={link ? LINK : primary ? FILLED_INK.default : undefined} data-act-open="cancel">
        {busy && <LoaderCircleIcon className="bui-spin" aria-hidden="true" />}Cancel
      </Button>
    </div>
  ) : (
    <div ref={boxRef} tabIndex={-1} role="group" aria-label={`Cancel ${itemKey}?`} onKeyDown={keys} className="grid gap-2 rounded-md border border-solid border-border p-3 text-[13px] outline-none" data-act-confirm="cancel">
      <p className="m-0 font-medium">Cancel {itemKey}?</p>
      <ReasonPicker value={reason} onChange={setReason} label={`Reason to cancel ${itemKey}`} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="destructive" className={FILLED_INK.destructive} onClick={() => void send()} disabled={busy || !reason} data-act-send="cancel">
          {busy && <LoaderCircleIcon className="bui-spin" aria-hidden="true" />}Yes, cancel {itemKey}
        </Button>
        <Button size="sm" variant="ghost" onClick={hide} disabled={busy} data-act-keep>Keep it</Button>
      </div>
    </div>
  )
  return (
    <div className="grid gap-2" data-act="cancel">
      {body}
      {failure}
      <Lost lost={lost} />
      {done && <p role="status" className="m-0 text-[13px] text-ok" data-act-done="cancel">{done}</p>}
    </div>
  )
}
