import { FolderIcon, XIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { REQUEST_EXAMPLES, REQUEST_STEPS, REQUEST_WAYS, requestText, type RequestWay } from '../../apps/request.ts'
import type { AppCard } from '../../apps/model.ts'
import { colorVars } from '../../apps/view.ts'
import { useAppLabel } from '../../apps/label.ts'
import { CodeBlock } from '../apps/AddAppDialog.tsx'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog.tsx'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs.tsx'

/** An app's colour as a small square. */
export function AppSquare({ app, size = 14 }: { app: Pick<AppCard, 'color'>; size?: number }) {
  return <span className="app-square" aria-hidden="true" style={{ ...colorVars(app), width: size, height: size }} />
}

/**
 * New request: what should change, in plain words, as a text to copy into a coding agent, the CLI or an MCP client.
 * The console never sends it. With no app in scope, the person picks one first.
 */
export function NewRequestDialog({ open, onOpenChange, apps, app: scoped }: {
  open: boolean; onOpenChange: (open: boolean) => void
  apps: readonly AppCard[]
  /** The app in scope; null in the all-apps scope. */
  app: AppCard | null
}) {
  const [picked, setPicked] = useState<string | null>(null)
  const labelOf = useAppLabel()
  const [text, setText] = useState('')
  const [way, setWay] = useState<RequestWay>('agent')
  const box = useRef<HTMLTextAreaElement>(null)
  // Closing forgets the text and the app picked, so each opening starts from the app in scope and an empty text.
  const change = (o: boolean) => {
    if (!o) { setPicked(null); setText('') }
    onOpenChange(o)
  }
  const app = scoped ?? apps.find(a => a.id === picked) ?? null

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent showClose={false} className="w-[min(560px,94vw)] gap-0 px-6 py-[22px]" data-request-dialog
        onOpenAutoFocus={e => { e.preventDefault(); box.current?.focus() }}
        // The header's New request button opens it without a Radix trigger, so focus is given back to it by hand.
        onCloseAutoFocus={e => { e.preventDefault(); document.querySelector<HTMLElement>('[data-new-request]')?.focus() }}>
        <div className="flex items-center gap-2.5">
          {app && <AppSquare app={app} size={22} />}
          <DialogTitle className="text-[16px] font-semibold">New request{app ? ` · ${labelOf(app.id)}` : ''}</DialogTitle>
          <DialogClose className="ml-auto grid size-[30px] cursor-pointer place-items-center rounded-[9px] bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close">
            <XIcon className="size-4" aria-hidden="true" />
          </DialogClose>
        </div>
        <DialogDescription className="sr-only">Write what should change and copy it into your coding agent, the CLI or an MCP client. The console does not send it.</DialogDescription>
        {!scoped && <div className="mt-3.5 flex flex-wrap gap-2" role="group" aria-label="App" data-request-apps>
          {apps.map(a => (
            <button key={a.id} type="button" aria-pressed={a.id === picked} onClick={() => setPicked(a.id)} data-request-app={a.id}
              className="inline-flex cursor-pointer items-center gap-2 rounded-[10px] border border-solid border-border bg-card px-3 py-1.5 font-medium text-foreground hover:border-faint aria-pressed:border-foreground">
              <FolderIcon className="size-4 shrink-0" style={colorVars(a)} fill="var(--c2)" stroke="var(--c2)" aria-hidden="true" />{labelOf(a.id)}
            </button>
          ))}
          {!apps.length && <p className="m-0 text-[13px] text-muted-foreground">No apps on this factory yet.</p>}
        </div>}
        <textarea ref={box} rows={3} value={text} onChange={e => setText(e.target.value)} placeholder="What should change?" aria-label="What should change?"
          className="req-text mt-3.5 w-full resize-none rounded-xl border border-solid border-border bg-card px-3.5 py-3 [font:inherit] text-foreground outline-none focus:border-faint" data-request-text />
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Examples">
          {REQUEST_EXAMPLES.map(e => (
            <button key={e} type="button" onClick={() => { setText(e); box.current?.focus() }} data-request-example
              className="cursor-pointer rounded-full border-0 bg-muted px-2.5 py-1 text-left text-[12.5px] text-muted-foreground hover:text-foreground">{e}</button>
          ))}
        </div>
        {app
          ? <Tabs value={way} onValueChange={v => setWay(v as RequestWay)} className="mt-4">
            <TabsList aria-label="Ways to ask">
              {REQUEST_WAYS.map(([w, label]) => <TabsTrigger key={w} value={w}>{label}</TabsTrigger>)}
            </TabsList>
            {REQUEST_WAYS.map(([w, label]) => (
              <TabsContent key={w} value={w}><CodeBlock label={`${label} text`} text={requestText(w, app.id, text)} /></TabsContent>
            ))}
          </Tabs>
          : <p className="mt-4 mb-0 text-[13px] text-muted-foreground" data-request-pick>Pick the app this request is for.</p>}
        <ol className="m-0 mt-3.5 flex list-none flex-wrap items-center gap-1.5 p-0 text-xs text-muted-foreground" aria-label="What happens next" data-request-steps>
          {REQUEST_STEPS.map((s, i) => <li key={s} className="flex items-center gap-1.5">
            {i > 0 && <span aria-hidden="true" className="text-faint">→</span>}<span className="rounded-full bg-muted px-2.5 py-0.5">{s}</span>
          </li>)}
        </ol>
      </DialogContent>
    </Dialog>
  )
}
