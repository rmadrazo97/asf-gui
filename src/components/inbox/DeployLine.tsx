// The deploy line on a merged item's panel (UI-D2, MOCK-1 v22): the factory's read of the check named `deploy` on the
// merge commit, in six states, with GitHub links (the commit's checks; on passed and failed, "Run again" opens the
// workflow's page, where GitHub's own Run workflow is). On `none`, "Set up deploy" opens the same dialog as the app
// card's menu. Display only and links only, so the remote address shows the same. Nothing shows when the factory sends
// no `deploy` (src/deploy/line.ts).
import { ArrowUpRightIcon, CheckIcon, CircleHelpIcon, MinusCircleIcon, RocketIcon, SkipForwardIcon, XIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { useAppLabel, useAppRepo } from '../../apps/label.ts'
import { DEPLOY_SUB, deployLine, type DeployTone } from '../../deploy/line.ts'
import { EXTERNAL_REL } from '../../links.ts'
import { DeploySetup } from '../apps/DeploySetup.tsx'
import './deployLine.css'

const ICON: Record<DeployTone, typeof CheckIcon | null> = { ok: CheckIcon, bad: XIcon, pend: null, mute: MinusCircleIcon, unk: CircleHelpIcon }

function Ext({ href, children, ...rest }: { href: string; children: string; [data: `data-${string}`]: string }) {
  return <a href={href} target="_blank" rel={EXTERNAL_REL} className="dl-a" {...rest}>
    {children}<ArrowUpRightIcon aria-hidden="true" /><span className="sr-only"> (opens GitHub in a new tab)</span>
  </a>
}

export function DeployLine({ deploy, app }: {
  /** status {key}.deploy as sent; anything else shows nothing. */
  deploy: unknown
  /** The item's app, for its repo (from /v1/config) and the setup dialog. */
  app: string | null
}) {
  const repoOf = useAppRepo()
  const labelOf = useAppLabel()
  const repo = app ? repoOf(app) : null
  const [setting, setSetting] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const v = deployLine(deploy, repo)
  if (!v) return null
  const Icon = v.state === 'skipped' ? SkipForwardIcon : ICON[v.tone]
  return (
    <div className={`dl dl-${v.tone}`} role="status" data-deploy={v.state}>
      <span className="dl-ic" aria-hidden="true">{Icon ? <Icon /> : <span className="dl-spin" />}</span>
      <div className="min-w-0">
        <b className="dl-label">{v.label}</b>
        <p className="dl-sub">{DEPLOY_SUB[v.state](v.short).map((p, i) => typeof p === 'string' ? p : <code key={i} className="mono">{p.code}</code>)}</p>
        {(v.checks || v.runAgain || v.setUp) && <div className="dl-row">
          {v.checks && <Ext href={v.checks} data-deploy-checks="">Checks on GitHub</Ext>}
          {v.runAgain && <Ext href={v.runAgain} data-deploy-run-again="">Run again</Ext>}
          {v.setUp && app && <button ref={button} type="button" className="dl-btn" onClick={() => setSetting(true)} data-deploy-set-up>
            <RocketIcon aria-hidden="true" />Set up deploy
          </button>}
        </div>}
      </div>
      {setting && app && <DeploySetup app={app} name={labelOf(app)} repo={repo} open onOpenChange={setSetting} returnFocus={() => button.current?.focus()} />}
    </div>
  )
}
