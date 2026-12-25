// Pause and resume the whole factory from the console (MOCK-1, UI-A). Each button opens a confirm that says what the
// action does, with the CLI command beside it; it sends through the console server's `act` route (server/decide.ts),
// which adds the signed-in person's GitHub token, and the factory checks their level (Build or above, as kill). What
// the header and the banner say afterwards comes from the factory's next status read, never from the click.
import { LoaderCircleIcon, PauseIcon, PlayIcon, XIcon } from 'lucide-react'
import { useContext, useEffect, useRef, useState } from 'react'
import { DecideContext, sendFactoryAct, unavailable } from '../../decide.ts'
import { LOST, useLostAnswer } from '../../useLostAnswer.ts'
import { whyPause, type Viewer } from '../../viewer.ts'
import { Cmd } from '../CopyCommand.tsx'
import { WhyLine } from '../inbox/RunControl.tsx'
import { Button } from '../ui/button.tsx'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog.tsx'
import { doneText, FACTORY_RUN_COMMAND, FactoryRunNotice, type FactoryRun } from '../../factoryRun.ts'

/** What each confirm says. Pause keeps no reason: the factory's `pause` takes no fields. */
const WORDS: Record<FactoryRun, { button: string; title: string; points: readonly string[]; yes: string }> = {
  pause: {
    button: 'Pause', title: 'Pause the factory?', yes: 'Pause the factory',
    points: [
      'No new run starts. Accepted work waits in the queue.',
      'Steps already running finish.',
      'The Inbox keeps working: you can still answer, accept and cancel.',
      'New requests are refused until it resumes.',
      'Anyone at Build level or above can resume.',
    ],
  },
  resume: {
    button: 'Resume', title: 'Resume the factory?', yes: 'Resume the factory',
    points: [
      'New runs start again, from the queue.',
      'It also lifts every app that was stopped on its own.',
      'A pause written in the control repo stays until a pull request lifts it.',
    ],
  },
}

/**
 * The banner's button goes with the pause, whenever the next status read lands: once it has gone, and focus with it,
 * focus moves to the header's control, which stays. Gives up after about two seconds.
 */
function handOff(el: HTMLElement | null) {
  let frames = 0
  const tick = () => {
    if (el?.isConnected && frames++ < 120) { requestAnimationFrame(tick); return }
    const at = document.activeElement
    if (!at || at === document.body) document.querySelector<HTMLElement>('header [data-factory-run]')?.focus()
  }
  requestAnimationFrame(tick)
}

/**
 * The header's Pause (or, while paused, Resume) button and its confirm. Nothing before status has answered (`paused`
 * undefined) and nothing on a view-only remote page (an open confirm stays, to say why it was refused). `only="resume"` is the paused banner's button.
 */
export function PauseControl({ paused, viewer, onSent, only, now }: {
  /** `status.paused`; undefined while status has not answered. */
  paused: boolean | undefined
  viewer: Viewer
  /** Reads status and needs-you again; resolves when they land. */
  onSent?: () => Promise<void>
  /** Show only this action (the banner's Resume). */
  only?: FactoryRun
  now?: number
}) {
  const decide = useContext(DecideContext)
  const notice = useContext(FactoryRunNotice)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<{ text: string; command: boolean } | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const lost = useLostAnswer('pause', 'pause')
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 4000)
    return () => clearTimeout(t)
  }, [toast])

  const done = toast && <div className="toast" role="status" data-factory-run-done>{toast}</div>
  if (paused === undefined || (viewer.kind === 'remote' && !open)) return done || null
  const action: FactoryRun = paused ? 'resume' : 'pause'
  if (only && only !== action) return done || null
  const words = WORDS[action]
  const w = whyPause(viewer, now)
  const Icon = action === 'pause' ? PauseIcon : PlayIcon
  const banner = only === 'resume'

  const send = async () => {
    if (!decide || busy || lost.held || w) return
    setBusy(true)
    lost.clear()
    setFailed(null)
    const r = await sendFactoryAct(decide.fetcher, action, {})
    if (r.ok) {
      setOpen(false)
      const text = doneText(action, r.body.paused === true)
      if (notice) notice(text)
      else setToast(text)
      await onSent?.().catch(() => {})
      setBusy(false)
      if (banner) handOff(button.current)
      return
    }
    if (r.maybe) {
      // The dialog closes, as the button behind it may now say the other thing.
      setOpen(false)
      const text = `${LOST} The header shows what the factory says now.`
      if (notice) notice(text)
      else setToast(text)
      setBusy(false)
      await lost.lose(onSent)
      return
    }
    setBusy(false)
    setFailed({ text: r.message, command: unavailable(r) })
    if (r.ended) void decide.reload()
  }

  return <>
    {banner
      ? <Button ref={button} size="sm" variant="outline" onClick={() => { setFailed(null); setOpen(true) }} data-factory-run={action} data-factory-run-banner>
        <Icon aria-hidden="true" />{words.button}
      </Button>
      : <button ref={button} type="button" className="btn btn-sync" onClick={() => { setFailed(null); setOpen(true) }} data-factory-run={action}
        aria-label={action === 'pause' ? 'Pause the factory' : 'Resume the factory'} title={action === 'pause' ? 'Pause the factory (factory pause)' : 'Resume the factory (factory resume)'}>
        <Icon className="size-3.5" aria-hidden="true" /><span className="btn-lbl">{words.button}</span>
      </button>}
    <Dialog open={open} onOpenChange={o => { if (!busy) setOpen(o) }}>
      <DialogContent showClose={false} className="w-[min(480px,94vw)] gap-0 px-6 py-[22px]" data-factory-run-dialog={action}
        onCloseAutoFocus={e => { e.preventDefault(); button.current?.focus() }}>
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-[var(--warn-soft)] text-[var(--warn)]" aria-hidden="true">
            <Icon className="size-4" />
          </span>
          <div className="grid min-w-0 gap-0.5">
            <DialogTitle className="text-[16px] font-semibold">{words.title}</DialogTitle>
            <p className="m-0 text-[13px] text-muted-foreground">Every app on this factory</p>
          </div>
          <DialogClose className="ml-auto grid size-[30px] shrink-0 cursor-pointer place-items-center rounded-[9px] bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close">
            <XIcon className="size-4" aria-hidden="true" />
          </DialogClose>
        </div>
        <DialogDescription asChild>
          <ul className="m-0 mt-3.5 grid gap-1 pl-5 text-[14px]" data-factory-run-points>
            {words.points.map(p => <li key={p}>{p}</li>)}
          </ul>
        </DialogDescription>
        {lost.held && <p role="status" className="m-0 mt-3.5 text-[13px] text-muted-foreground" data-factory-run-held>{`${LOST} It can be sent again once the factory has been read again.`}</p>}
        {failed && (
          <div role="alert" className="mt-3.5 grid gap-1.5" data-factory-run-error>
            <p className="m-0 text-[13px] text-bad">{failed.text}</p>
            {failed.command && <Cmd text={FACTORY_RUN_COMMAND[action]} />}
          </div>
        )}
        <div className="mt-4 border-0 border-t border-solid border-border pt-4">
          {w
            ? <WhyLine why={w} command={FACTORY_RUN_COMMAND[action]} label={words.button} />
            : <div className="flex flex-wrap items-center gap-2">
              <span className="mr-auto flex min-w-0 items-center gap-2 text-xs text-muted-foreground" data-factory-run-cli>
                <code className="rounded-md bg-muted px-1.5 py-0.5">{FACTORY_RUN_COMMAND[action]}</code>same in the CLI
              </span>
              <DialogClose asChild><Button size="sm" variant="outline" disabled={busy}>Cancel</Button></DialogClose>
              <Button size="sm" className="text-primary-foreground!" onClick={() => void send()} disabled={busy || lost.held} data-factory-run-send={action}>
                {busy && <LoaderCircleIcon className="bui-spin" aria-hidden="true" />}{words.yes}
              </Button>
            </div>}
        </div>
      </DialogContent>
    </Dialog>
    {done}
  </>
}
