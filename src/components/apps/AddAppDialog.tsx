import { LockIcon, RefreshCwIcon } from 'lucide-react'
import { useContext, useState, type ReactNode } from 'react'
import { addAppTexts, PALETTE, type AppCard } from '../../apps/model.ts'
import { RemoteLimits } from '../../remote.ts'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog.tsx'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs.tsx'

/** A dark block of text with a Copy button that copies exactly the text shown. */
export function CodeBlock({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState<'Copy' | 'Copied' | 'Select the text'>('Copy')
  const copy = () => {
    const done = navigator.clipboard?.writeText(text)
    if (!done) { setCopied('Select the text'); return }
    done.then(() => { setCopied('Copied'); setTimeout(() => setCopied('Copy'), 1400) }, () => setCopied('Select the text'))
  }
  return (
    <div className="code" data-code={label}>
      <button type="button" className="cp" onClick={copy} aria-label={`Copy the ${label}`}>{copied}</button>
      <pre>{text}</pre>
    </div>
  )
}

function Step({ n, title, lede, children }: { n: number; title: string; lede: string; children: ReactNode }) {
  return (
    <section className="add-step" aria-label={title}>
      <span className="sk" aria-hidden="true">{n}</span>
      <h3>{title}</h3>
      <p>{lede}</p>
      {children}
    </section>
  )
}

/**
 * How to add an app: the console never changes the factory's config. A coding agent does, through the CLI or the MCP
 * tool, and the owner merges its pull request; then Sync. The repo and id are placeholders to replace.
 */
export function AddAppDialog({ open, onOpenChange, apps, onSync, syncing = false }: {
  open: boolean; onOpenChange: (open: boolean) => void
  /** The apps there are, so the example links to the first. */
  apps: readonly Pick<AppCard, 'id'>[]
  onSync: () => void; syncing?: boolean
}) {
  const remote = useContext(RemoteLimits)
  // The example links to the first app there is, never to itself.
  const related = apps.find(a => a.id !== 'billing-api')?.id ?? null
  const t = addAppTexts({ repo: 'acme/billing-api', id: 'billing-api', color: PALETTE[apps.length % PALETTE.length], related })
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-add-dialog>
        <DialogHeader>
          <DialogTitle>Add an app to this factory</DialogTitle>
          <DialogDescription>
            Apps are configured as code in <span className="mono">.factory/</span>. The console never changes them. Your coding agent
            does, through the CLI or MCP, and you merge its pull request.
          </DialogDescription>
        </DialogHeader>
        <div className="add-steps">
          <Step n={1} title="Paste this into your coding agent" lede="Claude Code, Codex or OpenCode, with the factory MCP connected. Replace acme/billing-api with your repo.">
            <Tabs defaultValue="prompt">
              <TabsList aria-label="Ways to ask">
                <TabsTrigger value="prompt">Prompt</TabsTrigger>
                <TabsTrigger value="cli">CLI</TabsTrigger>
                <TabsTrigger value="mcp">MCP tool</TabsTrigger>
              </TabsList>
              <TabsContent value="prompt"><CodeBlock label="prompt" text={t.prompt} /></TabsContent>
              <TabsContent value="cli"><CodeBlock label="CLI command" text={t.cli} /></TabsContent>
              <TabsContent value="mcp"><p className="tool-name">tool: <span className="mono">onboard</span></p><CodeBlock label="MCP input" text={t.mcp} /></TabsContent>
            </Tabs>
          </Step>
          <Step n={2} title="Accept, then review and merge the PR" lede="The agent proposes the onboarding. You accept its estimate (factory accept <KEY>), and the factory opens a pull request on the control repo. It adds the app, its colour, and any links to other apps.">
            <CodeBlock label="YAML" text={t.yaml} />
          </Step>
          <Step n={3} title="Sync" lede="Once it is merged, sync, and the new app appears here. The factory also picks it up on its own within a minute.">
            {remote
              ? <p className="m-0" data-sync-remote>Sync is not available on the remote address. Run this where the factory runs, or wait.</p>
              : <button type="button" className="btn-dark" onClick={onSync} disabled={syncing} data-sync="dialog">
                <RefreshCwIcon className="size-3.5" aria-hidden="true" />{syncing ? 'Syncing…' : 'Sync now'}
              </button>}
            <CodeBlock label="refresh command" text={t.refresh} />
          </Step>
        </div>
        <p className="add-note"><LockIcon className="size-3.5 shrink-0" aria-hidden="true" />
          Colour and links are changed the same way: ask your agent, then merge its PR.</p>
      </DialogContent>
    </Dialog>
  )
}
