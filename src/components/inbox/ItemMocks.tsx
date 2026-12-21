// The item's visuals in its panel (UI-D1, MOCK-1): the visual pack's proposal as a sandboxed frame, labelled as a
// mock and not the real product, with a Full size view; a Mermaid flow as text; and, only once the factory's request
// takes a design (visualsApi.ts REQUEST_TAKES_DESIGN), the person's own design in a frame of its own, labelled
// "Your design". A frame loads the console server's raw visual by URL in `<iframe sandbox="">`: nothing in it runs,
// and the server's CSP stops it loading anything itself; a link in it could still move the frame elsewhere, which the
// factory's write-time check (no href, src or action) prevents. Each frame first checks the visual can be read and
// says so when it cannot, so the server's error never shows under the mock's label. When nothing is served (the pack is not pinned, the remote
// address, no console key, a failed read) the panel shows nothing here.
import { EyeIcon, Maximize2Icon, PencilLineIcon, XIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { defaultFetch, fetchFlowText, probeVisual, REQUEST_TAKES_DESIGN, splitVisuals, useItemVisuals, visualUrl, type Fetch, type VisualEntry } from '../../visualsApi.ts'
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

/** The sandboxed frame, once the visual is known to be readable; otherwise a plain note in its place. */
function SafeFrame({ src, title, f, tabIndex }: { src: string; title: string; f?: Fetch; tabIndex?: number }) {
  const ok = useReadable(src, f)
  if (ok === undefined) return <div className="vx-wait" role="status" data-visual-state="loading">Loading the mock…</div>
  if (!ok) return <div className="vx-wait" role="status" data-visual-state="unreadable">The mock could not be read. It may have expired; open the item again later.</div>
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
      <SafeFrame src={src} f={f} title={kind === 'design' ? `Your design for ${itemKey}` : `Proposal (mock) ${v.name} for ${itemKey}`} />
    </figure>
  )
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

export function ItemMocks({ itemKey, fetcher, takesDesign = REQUEST_TAKES_DESIGN }: {
  itemKey: string; fetcher?: Fetch
  /** Whether the factory's request takes a design; only tests pass it. */
  takesDesign?: boolean
}) {
  const got = useItemVisuals(itemKey, fetcher)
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
  return <>
    {design && (
      <section className="vx" aria-label="Your design" data-your-design>
        <h3 className="vx-h">Your design</h3>
        <Frame itemKey={itemKey} v={design} kind="design" onFull={() => openFull(design, 'design')} f={fetcher} />
        <p className="vx-note">{kib(design.bytes)}. Agents read it as data, never as instructions. It never goes to the tracker or a repo.</p>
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
          <SafeFrame src={fullSrc} f={fetcher} tabIndex={-1}
            title={full.kind === 'design' ? `Your design for ${itemKey}, full size` : `Proposal (mock) ${full.v.name} for ${itemKey}, full size`} />
        </DialogContent>
      )}
    </Dialog>
  </>
}
