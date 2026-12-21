// "Set up deploy" for one app (UI-C, ship spec §3.3), from the app card's menu. Three steps, each a link to GitHub:
// save the host's secret in the environment `production`, add the kit's workflow with GitHub's editor, merge it. The
// console never asks for, sees or stores the secret, and starts nothing, so the remote address shows the same.
import { ArrowUpRightIcon, KeyRoundIcon, RocketIcon } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { DEFAULT_BRANCH, DEPLOY_DOCS_HREF, DEPLOY_HOSTS, deployLinks, templateHref, WORKFLOW_PATH, type DeployHost } from '../../deploy/link.ts'
import { EXTERNAL_REL } from '../../links.ts'
import { CodeBlock } from './AddAppDialog.tsx'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog.tsx'
import './deploySetup.css'

function Ext({ href, dark = false, children, ...rest }: { href: string; dark?: boolean; children: ReactNode; [data: `data-${string}`]: string }) {
  return (
    <a href={href} target="_blank" rel={EXTERNAL_REL} className={dark ? 'dp-btn dp-dark' : 'dp-btn'} {...rest}>
      {children}<ArrowUpRightIcon className="size-3.5" aria-hidden="true" /><span className="sr-only"> (opens GitHub in a new tab)</span>
    </a>
  )
}

function CopyName({ name }: { name: string }) {
  const [said, setSaid] = useState<'Copy name' | 'Copied' | 'Select the name'>('Copy name')
  const copy = () => {
    const done = navigator.clipboard?.writeText(name)
    if (!done) { setSaid('Select the name'); return }
    done.then(() => { setSaid('Copied'); setTimeout(() => setSaid('Copy name'), 1400) }, () => setSaid('Select the name'))
  }
  return <button type="button" className="dp-cp" onClick={copy} aria-label={`Copy the secret name ${name}`}>{said}</button>
}

export function DeploySetup({ app, name, repo, open, onOpenChange, returnFocus }: {
  /** The app's id, and its name as the console shows it. */
  app: string; name: string
  /** "owner/name" from the applied config, or null. */
  repo: string | null
  open: boolean; onOpenChange: (open: boolean) => void
  /** Where focus goes when the dialog closes (the menu that opened it is gone by then). */
  returnFocus?: () => void
}) {
  const [host, setHost] = useState<DeployHost>('cloudflare-workers')
  const [shown, setShown] = useState(false)
  const h = DEPLOY_HOSTS.find(x => x.host === host) ?? DEPLOY_HOSTS[0]
  const links = deployLinks(repo, h)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="dp" showClose={false} data-deploy-setup={app}
        onCloseAutoFocus={e => { if (returnFocus) { e.preventDefault(); returnFocus() } }}>
        <DialogHeader className="dp-head">
          <span className="dp-ic" aria-hidden="true"><RocketIcon className="size-4" /></span>
          <div className="min-w-0">
            <DialogTitle>Set up deploy · {name}</DialogTitle>
            {repo && <p className="dp-repo mono">{repo}</p>}
          </div>
        </DialogHeader>
        <DialogDescription className="dp-lead">
          After this, every merge to <span className="mono">{DEFAULT_BRANCH}</span> deploys on GitHub. The factory only reads the check
          named <span className="mono">deploy</span> on the merge commit. There is no deploy button, and the console never sees your secret.
        </DialogDescription>
        {!links ? (
          <p className="dp-none" role="status" data-deploy-no-repo>
            The factory’s config names no GitHub repo for this app, so there is nothing to link to. Follow the{' '}
            <a href={DEPLOY_DOCS_HREF} target="_blank" rel={EXTERNAL_REL}>deploy guide</a> by hand.
          </p>
        ) : <>
          <div className="dp-host">
            <span id={`dp-host-${app}`} className="dp-lbl">Where it deploys</span>
            <div className="dp-seg" role="group" aria-labelledby={`dp-host-${app}`}>
              {DEPLOY_HOSTS.map(x => (
                <button key={x.host} type="button" aria-pressed={x.host === host} onClick={() => setHost(x.host)} data-deploy-host={x.host}>{x.label}</button>
              ))}
            </div>
            <p className="dp-small">Deploy hook: Render, Vercel or Netlify. Firebase, Fly and other hosts: write your own workflow and name its job <span className="mono">deploy</span>.</p>
          </div>
          <ol className="dp-steps">
            <li>
              <h3>Add the secret</h3>
              <p>Create the environment <span className="mono">production</span>, limited to the default branch, and save this secret in it. {h.secretIs} The console never asks for its value.</p>
              <div className="dp-secret" data-deploy-secret><KeyRoundIcon className="size-3.5" aria-hidden="true" /><span className="mono">{h.secret}</span><CopyName name={h.secret} /></div>
              <div className="dp-row"><Ext href={links.environments} data-deploy-link="environments">Open environments on GitHub</Ext></div>
            </li>
            <li>
              <h3>Add the workflow</h3>
              <p>
                GitHub’s editor opens with <span className="mono">{WORKFLOW_PATH}</span> filled in. Choose “Create a new branch and start a pull
                request”, then merge it. Set the secret first, and the first run is green. If your default branch is not <span className="mono">{DEFAULT_BRANCH}</span>,
                change it in the editor and in the file.
              </p>
              <div className="dp-row">
                <Ext href={links.addWorkflow ?? links.addWorkflowEmpty} dark data-deploy-link="workflow">Add the workflow on GitHub</Ext>
                <button type="button" className="dp-btn" aria-expanded={shown} aria-controls={`dp-file-${app}`} onClick={() => setShown(s => !s)} data-deploy-show>
                  {shown ? 'Hide the file' : 'Show the file'}
                </button>
              </div>
              {shown && <div id={`dp-file-${app}`} className="dp-file">
                <CodeBlock label="workflow file" text={h.template} />
                <p className="dp-small">If GitHub opens an empty file, paste this text. It names the secret and holds none.
                  From the factory kit: <a href={templateHref(h)} target="_blank" rel={EXTERNAL_REL}>{h.file}</a>.</p>
              </div>}
            </li>
            <li>
              <h3>Merge, and watch the item</h3>
              <p>Its own merge is the first deploy: open <b>Actions</b>, <b>deploy</b> on GitHub and check the run is green. A missing secret fails red; it never passes by skipping.</p>
              <div className="dp-row"><Ext href={links.runs} data-deploy-link="runs">Open the deploy runs</Ext></div>
            </li>
          </ol>
        </>}
        <div className="dp-foot">
          <a href={DEPLOY_DOCS_HREF} target="_blank" rel={EXTERNAL_REL} className="dp-small" data-deploy-link="docs">Read the deploy guide<ArrowUpRightIcon className="inline size-3" aria-hidden="true" /></a>
          <span className="flex-1" />
          <DialogClose asChild><button type="button" className="dp-btn" data-deploy-done>Done</button></DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  )
}
