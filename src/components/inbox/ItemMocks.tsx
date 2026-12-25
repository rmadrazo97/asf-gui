// The item's visuals in its panel (UI-D1, UI-D3, MOCK-1): the visual pack's proposal as a sandboxed frame, labelled as
// a mock and not the real product, with a Full size view; a Mermaid flow as text; and the person's own design (the
// factory's request takes one from NP-D1: visualsApi.ts REQUEST_TAKES_DESIGN) in a frame of its own, first, labelled
// "Your design". A design listed past its 30 days that the factory no longer serves says it expired, with no frame. A frame loads the console server's raw visual by URL in `<iframe sandbox="">`: nothing in it runs,
// and the server's CSP stops it loading anything itself; a link in it could still move the frame elsewhere, which the
// factory's write-time check (no href, src or action) prevents. Each frame first checks the visual can be read and
// says so when it cannot, so the server's error never shows under the mock's label. When nothing is served (the pack is not pinned, the remote
// address, no console key, a failed read) the panel shows nothing here.
import { EyeIcon, Maximize2Icon, PencilLineIcon, XIcon } from 'lucide-react'
import { useContext, useEffect, useRef, useState } from 'react'
import { DESIGN_KEPT_DAYS, defaultFetch, designExpired, fetchFlowText, probeVisual, probeVisualState, REQUEST_TAKES_DESIGN, splitVisuals, useItemVisuals, visualUrl, type Fetch, type VisualEntry } from '../../visualsApi.ts'
import { MOCKS_BEFORE_ACCEPT, MOCKS_NOT_SHOWN, MOCKS_WHERE, RemoteLimits } from '../../remote.ts'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog.tsx'
import './itemMocks.css'

const kib = (n: number) => `${(n / 1024).toFixed(1)} KiB`

type FrameKind = 'mock' | 'design'
const LABEL: Record<FrameKind, string> = { mock: 'Proposal (mock), not the real product', design: 'Your design, as sent with the request' }

/** Whether the visual at `src` can be read: undefined while checking. Checked again on each mount (Full size too). */
function useReadable(src: string, f?: Fetch): boolean | undefined {
  const [got, setGot] = useState<{ src: string; ok: boolean } | null>(null)
  useEffect(() => {
    const ctl = new AbortController()
    void probeVisual(src, f ?? defaultFetch, ctl.signal).then(ok => { if (!ctl.signal.aborted) setGot({ src, ok }) })
    return () => ctl.abort()
  }, [src, f])
  return got?.src === src ? got.ok : undefined
}

/** For a design listed past its 30 days only: whether the factory still serves it ('gone' on 404). Never probes otherwise. */
function useDesignState(src: string, on: boolean, f?: Fetch): 'ok' | 'gone' | 'error' | undefined {
  const [got, setGot] = useState<{ src: string; st: 'ok' | 'gone' | 'error' } | null>(null)
  useEffect(() => {
    if (!on) return
    const ctl = new AbortController()
    void probeVisualState(src, f ?? defaultFetch, ctl.signal).then(st => { if (!ctl.signal.aborted) setGot({ src, st }) })
    return () => ctl.abort()
  }, [src, on, f])
  return got?.src === src ? got.st : undefined
}

const DESIGN_EXPIRED = `Your design expired. Designs are kept ${DESIGN_KEPT_DAYS} days with the run text, then removed.`
const UNREADABLE: Record<FrameKind, string> = {
  mock: 'The mock could not be read. It may have expired; open the item again later.',
  design: `Your design could not be read. Designs are kept ${DESIGN_KEPT_DAYS} days with the run text; open the item again later.`,
}

/** The sandboxed frame, once the visual is known to be readable; otherwise a plain note in its place. */
function SafeFrame({ src, title, f, tabIndex, kind = 'mock' }: { src: string; title: string; f?: Fetch; tabIndex?: number; kind?: FrameKind }) {
  const ok = useReadable(src, f)
  if (ok === undefined) return <div className="vx-wait" role="status" data-visual-state="loading">{kind === 'design' ? 'Loading your design…' : 'Loading the mock…'}</div>
  if (!ok) return <div className="vx-wait" role="status" data-visual-state="unreadable">{UNREADABLE[kind]}</div>
  return <iframe sandbox="" src={src} loading="lazy" referrerPolicy="no-referrer" title={title} tabIndex={tabIndex} />
}

function Frame({ itemKey, v, kind, onFull, f }: { itemKey: string; v: VisualEntry; kind: FrameKind; onFull: () => void; f?: Fetch }) {
  const src = visualUrl(itemKey, v.name)
  if (!src) return null
  const Icon = kind === 'design' ? PencilLineIcon : EyeIcon
  return (
    <figure className="vx-frame" data-kind={kind} data-visual={v.name}>
      <figcaption className="vx-lab">
        <Icon aria-hidden="true" /><span className="min-w-0">{LABEL[kind]}</span>
        <button type="button" className="vx-full" onClick={onFull} aria-label={`${kind === 'design' ? 'Your design' : `Proposal ${v.name}`}: full size`} data-visual-full={v.name}>
          Full size<Maximize2Icon aria-hidden="true" />
        </button>
      </figcaption>
      <SafeFrame src={src} f={f} kind={kind} title={kind === 'design' ? `Your design for ${itemKey}` : `Proposal (mock) ${v.name} for ${itemKey}`} />
    </figure>
  )
}

/**
 * The person's design: its frame and note. One listed past its 30 days is checked first: when the factory no longer
 * serves it (404), it says it expired, with no frame; when it still does (a clock that is off), it shows as any other,
 * and any other failed read (signed out, 502) says it could not be read. A design not yet past its days is not probed here.
 */
function YourDesign({ itemKey, v, old, onFull, f }: { itemKey: string; v: VisualEntry; old: boolean; onFull: () => void; f?: Fetch }) {
  const src = visualUrl(itemKey, v.name) ?? ''
  const st = useDesignState(src, old, f)
  if (old && st === undefined) return <div className="vx-wait" role="status" data-visual-state="loading">Loading your design…</div>
  if (old && st === 'gone') return <div className="vx-wait vx-gone" role="status" data-visual-state="expired"><PencilLineIcon aria-hidden="true" />{DESIGN_EXPIRED}</div>
  return <>
    <Frame itemKey={itemKey} v={v} kind="design" onFull={onFull} f={f} />
    <p className="vx-note">{kib(v.bytes)}. Agents read it as data, never as instructions. It never goes to the tracker or a repo.</p>
  </>
}

function Flow({ itemKey, v, f }: { itemKey: string; v: VisualEntry; f?: Fetch }) {
  const [text, setText] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    const ctl = new AbortController()
    void fetchFlowText(itemKey, v.name, f ?? defaultFetch, ctl.signal).then(t => { if (!ctl.signal.aborted) setText(t) })
    return () => ctl.abort()
  }, [itemKey, v.name, f])
  return (
    <details className="vx-flow" data-flow={v.name}>
      <summary>Flow <span className="mono">{v.name}</span> · Mermaid text, from the {v.stepKind} step</summary>
      {text === undefined ? <p className="vx-note">Loading…</p> : text === null ? <p className="vx-note">The flow could not be read.</p> : <pre>{text}</pre>}
    </details>
  )
}

/** On the remote address with deciding on: that no mock (nor the person's own design) is shown there, and where to see them. Else nothing. */
export function MocksNotShown({ at }: { at: 'panel' | 'accept' | 'adjust' }) {
  if (!useContext(RemoteLimits)) return null
  return <p className="m-0 text-[13px] text-muted-foreground" data-mocks-not-shown={at}>{MOCKS_NOT_SHOWN} {at === 'panel' ? MOCKS_WHERE : MOCKS_BEFORE_ACCEPT}</p>
}

/** The item's visuals; on the remote address, where the console server never serves them, the line that says so. */
export function ItemMocks(props: ItemMocksProps) {
  return useContext(RemoteLimits) ? <MocksNotShown at="panel" /> : <ServedMocks {...props} />
}

interface ItemMocksProps {
  itemKey: string; fetcher?: Fetch
  /** Whether the factory's request takes a design; only tests pass it. */
  takesDesign?: boolean
  /** The time to judge a design's age by; the clock when not given. */
  now?: number
}

function ServedMocks({ itemKey, fetcher, takesDesign = REQUEST_TAKES_DESIGN, now }: ItemMocksProps) {
  const got = useItemVisuals(itemKey, fetcher)
  // With no `now` given, a design's age is judged by when the panel opened.
  const [opened] = useState(() => Date.now())
  const [full, setFull] = useState<{ v: VisualEntry; kind: FrameKind } | null>(null)
  const close = useRef<HTMLButtonElement>(null)
  // The Full size button that opened the dialog, to take focus back when it closes.
  const opener = useRef<HTMLElement | null>(null)
  const openFull = (v: VisualEntry, kind: FrameKind) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setFull({ v, kind })
  }
  if (got.state !== 'ok') return null
  const { design, mocks, flows } = splitVisuals(got.visuals, takesDesign)
  if (!design && !mocks.length && !flows.length) return null
  const fullSrc = full ? visualUrl(itemKey, full.v.name) : null
  const old = !!design && designExpired(design.createdAt, now ?? opened)
  return <>
    {design && (
      <section className="vx" aria-label="Your design" data-your-design>
        <h3 className="vx-h">Your design</h3>
        <YourDesign itemKey={itemKey} v={design} old={old} onFull={() => openFull(design, 'design')} f={fetcher} />
      </section>
    )}
    {(mocks.length > 0 || flows.length > 0) && (
      <section className="vx" aria-label="Mock" data-mocks>
        <h3 className="vx-h">Mock</h3>
        {mocks.map(v => (
          <div key={v.name} className="grid gap-1.5">
            <Frame itemKey={itemKey} v={v} kind="mock" onFull={() => openFull(v, 'mock')} f={fetcher} />
            <p className="vx-note"><span className="mono">{v.name}</span> · from the {v.stepKind} step · {kib(v.bytes)}. Made by an agent with sample data; nothing in it runs.</p>
          </div>
        ))}
        {flows.map(v => <Flow key={v.name} itemKey={itemKey} v={v} f={fetcher} />)}
      </section>
    )}
    <Dialog open={!!full && !!fullSrc} onOpenChange={o => { if (!o) setFull(null) }}>
      {full && fullSrc && (
        // Focus starts on Close, and the frame takes no focus by Tab: keys pressed inside a sandboxed frame never reach
        // the page, so Escape would not close it. A click in the frame still takes focus there; Tab back to Close.
        <DialogContent className="vx-dialog" showClose={false} data-visual-dialog={full.v.name}
          onOpenAutoFocus={e => { e.preventDefault(); close.current?.focus() }}
          onCloseAutoFocus={e => { if (opener.current?.isConnected) { e.preventDefault(); opener.current.focus() } }}>
          <div className="vx-dh" data-kind={full.kind}>
            {full.kind === 'design' ? <PencilLineIcon aria-hidden="true" /> : <EyeIcon aria-hidden="true" />}
            <DialogTitle className="vx-dt">{full.kind === 'design' ? 'Your design' : 'Proposal (mock), not the real product'}</DialogTitle>
            <span className="mono vx-key">{itemKey}</span>
            <DialogClose ref={close} className="vx-close" data-visual-close><XIcon aria-hidden="true" />Close</DialogClose>
          </div>
          <DialogDescription className="sr-only">
            {full.kind === 'design' ? 'The design sent with the request, full size.' : `The agent's mock ${full.v.name}, full size. Sample data; nothing in it runs.`}
          </DialogDescription>
          <SafeFrame src={fullSrc} f={fetcher} tabIndex={-1} kind={full.kind}
            title={full.kind === 'design' ? `Your design for ${itemKey}, full size` : `Proposal (mock) ${full.v.name} for ${itemKey}, full size`} />
        </DialogContent>
      )}
    </Dialog>
  </>
}
