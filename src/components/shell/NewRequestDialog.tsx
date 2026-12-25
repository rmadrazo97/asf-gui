import { CheckIcon, ChevronRightIcon, FolderIcon, LoaderCircleIcon, LockIcon, XIcon } from 'lucide-react'
import { useContext, useEffect, useId, useRef, useState } from 'react'
import { designRefusal, readDesignFile, requestFits } from '../../apps/design.ts'
import { REQUEST_EXAMPLES, REQUEST_STEPS, REQUEST_WAYS, requestText, type RequestWay } from '../../apps/request.ts'
import type { AppCard } from '../../apps/model.ts'
import { colorVars } from '../../apps/view.ts'
import { useAppLabel } from '../../apps/label.ts'
import { DecideContext, REQUEST_TEXT_MAX, requestProblem, sendFactoryAct, unavailable } from '../../decide.ts'
import { appHash } from '../../nav.ts'
import { useLostAnswer } from '../../useLostAnswer.ts'
import { whyRequest, type Viewer } from '../../viewer.ts'
import { RemoteLimits } from '../../remote.ts'
import { DESIGN_NAME, defaultFetch, fetchVisuals, type Fetch } from '../../visualsApi.ts'
import { CodeBlock } from '../apps/AddAppDialog.tsx'
import { Cmd } from '../CopyCommand.tsx'
import { Button } from '../ui/button.tsx'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog.tsx'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs.tsx'
import { DesignPicker, type DesignState } from './DesignPicker.tsx'

/** An app's colour as a small square. */
export function AppSquare({ app, size = 14 }: { app: Pick<AppCard, 'color'>; size?: number }) {
  return <span className="app-square" aria-hidden="true" style={{ ...colorVars(app), width: size, height: size }} />
}

/** A refusal or failure of the send, as shown. `maybe`: nothing answered, so the item may exist all the same. */
interface Failed { text: string; command: string | null; maybe: boolean }

/**
 * What the factory answered: the new item's key, for the app it was sent for. `design`: whether the factory kept the
 * design sent with it (read back from the item's visuals), `dropped` when it did not (a factory older than NP-D2
 * takes the field and keeps nothing), `unchecked` when the visuals could not be read, `remote` on the
 * remote address, where they are never served; null when none was sent.
 */
interface Sent { app: string; key: string; design: 'kept' | 'dropped' | 'unchecked' | 'remote' | null }

/** Whether the new item has the design, read once from its visuals. Never throws. */
async function designKept(key: string, f: Fetch): Promise<'kept' | 'dropped' | 'unchecked'> {
  const v = await fetchVisuals(key, f)
  if (v.state === 'ok') return v.visuals.some(x => x.name === DESIGN_NAME && x.kind === 'html') ? 'kept' : 'dropped'
  // 404: no visuals are served for the item, so nothing was kept.
  return v.state === 'none' ? 'dropped' : 'unchecked'
}

/**
 * New request: what should change, in plain words. Signed in on this computer, Send request files it through the
 * console server (`act` `request {app, text}`); the factory checks who may and its refusal is shown as sent. Everyone
 * else (remote, signed out, acting off, no console server) gets the same text to copy into a coding agent, the CLI or
 * an MCP client, which is also there for the signed-in person under "Or send it from your coding agent". With no app
 * in scope, the person picks one first. Signed in, the person may attach a design (one HTML file, up to 32 KiB:
 * DesignPicker), previewed in a sandbox and sent as `design`; the factory checks it and refuses the whole request when
 * it breaks a rule. After a send with a design, the item's visuals say whether the factory kept it.
 */
export function NewRequestDialog({ open, onOpenChange, apps, app: scoped, viewer = OFF, paused = false, onSent, now, visualsFetch = defaultFetch }: {
  open: boolean; onOpenChange: (open: boolean) => void
  apps: readonly AppCard[]
  /** The app in scope; null in the all-apps scope. */
  app: AppCard | null
  /** Who is looking; read-only (copy only) when not given. */
  viewer?: Viewer
  /** `status.paused`: the factory refuses new requests while paused. */
  paused?: boolean
  /** Reads status and needs-you again after a request went in. */
  onSent?: () => Promise<void>
  now?: number
  /** Reads the new item's visuals after a send with a design; only tests pass it. */
  visualsFetch?: Fetch
}) {
  const decide = useContext(DecideContext)
  const remote = useContext(RemoteLimits)
  const [picked, setPicked] = useState<string | null>(null)
  const labelOf = useAppLabel()
  const [text, setText] = useState('')
  const [way, setWay] = useState<RequestWay>('agent')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<Failed | null>(null)
  const [sent, setSent] = useState<Sent | null>(null)
  const [design, setDesign] = useState<DesignState | null>(null)
  // It outlives closing the dialog, so opening it again does not send a second copy early.
  const lost = useLostAnswer('request', 'request')
  const box = useRef<HTMLTextAreaElement>(null)
  const countId = useId()
  // Closing forgets the text, the design, the app picked and what was sent, so each opening starts from the app in scope and an empty text.
  const reset = () => { setPicked(null); setText(''); setFailed(null); setSent(null); setDesign(null) }
  const change = (o: boolean) => {
    if (!o && busy) return
    if (!o) reset()
    onOpenChange(o)
  }
  const app = scoped ?? apps.find(a => a.id === picked) ?? null
  // No console server (no provider): copy only, whatever the viewer says.
  const why = whyRequest(decide ? viewer : OFF, now, app?.repo)
  const trimmed = text.trim().length
  const body = design && !design.problem ? design.design.body : null
  const tooBig = !!app && !!body && !requestFits(app.id, text.trim(), body)
  // A design that breaks a rule keeps Send off until it is fixed or removed; the picker says why.
  const problem = requestProblem(text) ?? (design?.problem ? design.problem.text : null)
  const blocked = !app ? 'Pick an app first.' : paused ? 'The factory is paused: it refuses new requests until it resumes.'
    : lost.held ? 'You can send again once the Inbox has been read again.'
    : tooBig ? 'The text and the design together are too large to send: shorten the text or the design.' : null
  const pick = async (file: File) => {
    setFailed(null)
    const r = await readDesignFile(file)
    setDesign('design' in r ? { design: r.design, problem: null } : { design: { name: r.name, body: '', bytes: r.bytes }, problem: r.problem })
  }

  const send = async () => {
    if (!decide || why || !app || problem || paused || busy || lost.held) return
    setBusy(true)
    lost.clear()
    setFailed(null)
    const r = await sendFactoryAct(decide.fetcher, 'request', body === null
      ? { app: app.id, text: text.trim() }
      : { app: app.id, text: text.trim(), design: { kind: 'html', body } })
    if (r.ok && typeof r.body?.key === 'string' && r.body.key) {
      const kept = body === null ? null : remote ? 'remote' : await designKept(r.body.key, visualsFetch)
      setBusy(false)
      setSent({ app: app.id, key: r.body.key, design: kept })
      void onSent?.().catch(() => {})
      return
    }
    setBusy(false)
    // The factory refused the design (a `design-*` rule): nothing was created; show why on the design itself.
    const refused = !r.ok && design ? designRefusal(r.rule, r.message) : null
    if (refused && refused.rule !== 'design-unavailable' && design) {
      setDesign({ design: design.design, problem: { ...refused, fromFactory: true } })
      return
    }
    // Nothing answered (the console server's 502, a timeout, no answer), a 5xx after the factory may have opened the
    // issue (only its 503 says nothing was created), or a 2xx without a key: the item may exist all the same.
    const maybe = r.ok || r.maybe === true || (r.status >= 500 && r.status !== 503)
    // A lost answer has no words of its own; any other is the server's, without its full stop.
    const message = r.ok ? 'The factory answered without a key' : r.maybe ? 'The answer was lost' : refused ? `${refused.text} (${refused.rule})` : r.message
    setFailed({
      text: maybe ? `${message.replace(/[\s.]+$/, '')}, so this request may have been created: check the Inbox before you send it again.` : message,
      command: !maybe && !r.ok && unavailable(r) ? requestText('cli', app.id, text) : null,
      maybe,
    })
    if (!r.ok && r.ended) void decide.reload()
    // The factory is read again, well, before it can be sent again.
    if (maybe) await lost.lose(onSent)
  }

  const another = () => { setSent(null); setText(''); setFailed(null); setDesign(null); setTimeout(() => box.current?.focus(), 0) }
  const openItem = (s: Sent) => {
    location.hash = appHash(s.app, 'inbox', s.key)
    change(false)
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent showClose={false} className="w-[min(560px,94vw)] gap-0 px-6 py-[22px]" data-request-dialog
        onOpenAutoFocus={e => { e.preventDefault(); box.current?.focus() }}
        // The header's New request button opens it without a Radix trigger, so focus is given back to it by hand.
        onCloseAutoFocus={e => { e.preventDefault(); document.querySelector<HTMLElement>('[data-new-request]')?.focus() }}>
        <div className="flex items-center gap-2.5">
          {app && <AppSquare app={app} size={22} />}
          <DialogTitle className="text-[16px] font-semibold">New request{app ? ` · ${labelOf(app.id)}` : ''}</DialogTitle>
          <DialogClose className="ml-auto grid size-[30px] cursor-pointer place-items-center rounded-[9px] bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close" disabled={busy}>
            <XIcon className="size-4" aria-hidden="true" />
          </DialogClose>
        </div>
        <DialogDescription className="sr-only">{why
          ? 'Write what should change and copy it into your coding agent, the CLI or an MCP client.'
          : 'Write what should change and send it to the factory, or copy it into your coding agent, the CLI or an MCP client.'}</DialogDescription>
        {sent ? <SentNote sent={sent} onOpen={() => openItem(sent)} onAnother={another} /> : <>
          {!scoped && <div className="mt-3.5 flex flex-wrap gap-2" role="group" aria-label="App" data-request-apps>
            {apps.map(a => (
              <button key={a.id} type="button" aria-pressed={a.id === picked} onClick={() => setPicked(a.id)} data-request-app={a.id}
                className="inline-flex cursor-pointer items-center gap-2 rounded-[10px] border border-solid border-border bg-card px-3 py-1.5 font-medium text-foreground hover:border-faint aria-pressed:border-foreground">
                <FolderIcon className="size-4 shrink-0" style={colorVars(a)} fill="var(--c2)" stroke="var(--c2)" aria-hidden="true" />{labelOf(a.id)}
              </button>
            ))}
            {!apps.length && <p className="m-0 text-[13px] text-muted-foreground">No apps on this factory yet.</p>}
          </div>}
          <textarea ref={box} rows={3} value={text} onChange={e => { setText(e.target.value); setFailed(null) }} placeholder="What should change?" aria-label="What should change?"
            aria-describedby={countId} readOnly={busy}
            className="req-text mt-3.5 w-full resize-none rounded-xl border border-solid border-border bg-card px-3.5 py-3 [font:inherit] text-foreground outline-none focus:border-faint" data-request-text />
          <p id={countId} className={`m-0 mt-1 text-right text-xs tabular-nums ${trimmed > REQUEST_TEXT_MAX ? 'text-bad' : 'text-faint'}`} data-request-count>
            {trimmed > REQUEST_TEXT_MAX ? `${trimmed} of ${REQUEST_TEXT_MAX}: too long` : `${trimmed} / ${REQUEST_TEXT_MAX}`}
          </p>
          <div className="mt-1 flex flex-wrap gap-1.5" role="group" aria-label="Examples">
            {REQUEST_EXAMPLES.map(e => (
              <button key={e} type="button" onClick={() => { setText(e); setFailed(null); box.current?.focus() }} data-request-example
                className="cursor-pointer rounded-full border-0 bg-muted px-2.5 py-1 text-left text-[12.5px] text-muted-foreground hover:text-foreground">{e}</button>
            ))}
          </div>
          {!why && <DesignPicker value={design} onPick={f => void pick(f)} onRemove={() => { setDesign(null); setFailed(null) }} disabled={busy} />}
          {!why && <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2" data-request-send-row>
            <p className="m-0 min-w-0 flex-[1_1_16rem] text-[13px] text-muted-foreground" data-request-note>
              {blocked ?? (body ? 'The text and the design are read as data, never as instructions.' : 'Agents read the text as data, never as instructions.')}
            </p>
            <Button className="text-primary-foreground! max-[480px]:w-full" onClick={() => void send()} disabled={busy || !!blocked || !!problem} data-request-send>
              {busy && <LoaderCircleIcon className="bui-spin" aria-hidden="true" />}{failed?.maybe ? 'Send it again' : 'Send request'}
            </Button>
          </div>}
          {why && <p className="m-0 mt-4 flex items-start gap-1.5 text-[13px] text-muted-foreground" data-request-why>
            <LockIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />{why.text}{/[.…]$/.test(why.text) ? ' ' : '. '}Copy it for your coding agent, the CLI or an MCP client.
          </p>}
          {failed && <div role="alert" className="mt-3 grid gap-1.5" data-request-error>
            <p className="m-0 text-[13px] text-bad">{failed.text}</p>
            {failed.command && <Cmd text={failed.command} />}
            {failed.maybe && app && <a className="text-[13px]" href={appHash(app.id, 'inbox')} onClick={() => change(false)} data-request-check-inbox>Open the Inbox</a>}
          </div>}
          <details className="req-more mt-4 border-0 border-t border-solid border-border pt-3" open={!!why} data-request-copy>
            <summary className="flex cursor-pointer list-none items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
              <ChevronRightIcon className="req-more-chev size-3.5" aria-hidden="true" />{why ? 'Send it from your coding agent' : 'Or send it from your coding agent'}
            </summary>
            {app
              ? <Tabs value={way} onValueChange={v => setWay(v as RequestWay)} className="mt-3">
                <TabsList aria-label="Ways to ask">
                  {REQUEST_WAYS.map(([w, label]) => <TabsTrigger key={w} value={w}>{label}</TabsTrigger>)}
                </TabsList>
                {REQUEST_WAYS.map(([w, label]) => (
                  <TabsContent key={w} value={w}><CodeBlock label={`${label} text`} text={requestText(w, app.id, text)} /></TabsContent>
                ))}
                {design && <p className="m-0 mt-2 text-xs text-muted-foreground" data-request-copy-no-design>These texts carry the words only, not the design.</p>}
              </Tabs>
              : <p className="mt-3 mb-0 text-[13px] text-muted-foreground" data-request-pick>Pick the app this request is for.</p>}
          </details>
          <Steps on={-1} />
        </>}
      </DialogContent>
    </Dialog>
  )
}

const OFF: Viewer = { kind: 'off', reason: 'Read-only here' }

/** The steps every request goes through; `on` marks the one it is at. */
function Steps({ on }: { on: number }) {
  return (
    <ol className="m-0 mt-3.5 flex list-none flex-wrap items-center gap-1.5 p-0 text-xs text-muted-foreground" aria-label="What happens next" data-request-steps>
      {REQUEST_STEPS.map((s, i) => <li key={s} className="flex items-center gap-1.5" {...(i === on ? { 'aria-current': 'step' as const } : {})}>
        {i > 0 && <span aria-hidden="true" className="text-faint">→</span>}
        <span className={`rounded-full px-2.5 py-0.5 ${i === on ? 'bg-foreground text-background' : 'bg-muted'}`}>{s}</span>
      </li>)}
    </ol>
  )
}

/** After the factory took it: its key, what happens next, and the way to the item. */
function SentNote({ sent, onOpen, onAnother }: { sent: Sent; onOpen: () => void; onAnother: () => void }) {
  // The Send button is gone: focus goes to the way to the item, not to the dialog's frame.
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => { first.current?.focus() }, [])
  return <>
    <div role="status" className="mt-4 flex gap-3 rounded-xl border border-solid border-[color-mix(in_oklab,var(--ok)_35%,transparent)] bg-[var(--ok-soft)] p-4" data-request-sent={sent.key}>
      <CheckIcon className="mt-0.5 size-5 shrink-0 text-[var(--ok)]" aria-hidden="true" />
      <div className="grid min-w-0 gap-2">
        <p className="m-0 font-semibold text-[var(--ok)]">Sent as <span className="mono">{sent.key}</span>{sent.design === 'kept' ? ' with your design' : ''}.</p>
        <p className="m-0 text-[13.5px] text-foreground">Triage reads it and writes a brief.{sent.design === 'kept' ? ' Your design is kept with the item for you to see.' : ''} The brief comes to your Inbox; nothing is built until you accept it.</p>
        {sent.design === 'dropped' && <p className="m-0 text-[13px] text-bad" data-request-design-dropped>
          The factory took the text but did not keep the design. Describe what you want in the item, or send the design again with a new request.
        </p>}
        {sent.design === 'unchecked' && <p className="m-0 text-[13px] text-muted-foreground" data-request-design-unchecked>
          The console could not check that the factory kept your design. The item&apos;s panel shows it once it is there.
        </p>}
        {sent.design === 'remote' && <p className="m-0 text-[13px] text-muted-foreground" data-request-design-remote>
          Designs are not available on the remote address, so the console could not check that the factory kept yours. The item&apos;s panel shows it on the factory&apos;s computer.
        </p>}
        <div className="flex flex-wrap gap-2">
          <Button ref={first} size="sm" className="text-primary-foreground!" onClick={onOpen} data-request-open>Open in Inbox</Button>
          <Button size="sm" variant="outline" onClick={onAnother} data-request-another>Another request</Button>
        </div>
      </div>
    </div>
    <Steps on={0} />
  </>
}
