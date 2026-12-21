import { ChevronsUpDownIcon, ExternalLinkIcon, KeyRoundIcon, LogOutIcon, XIcon } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { roleOn, ROLE_SAYS, type Access } from '../../access.ts'
import type { AppCard } from '../../apps/model.ts'
import { useAppLabel } from '../../apps/label.ts'
import { EXTERNAL_REL, githubHref } from '../../links.ts'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog.tsx'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover.tsx'
import { GitHubMark } from '../GitHubMark.tsx'
import { AppSquare } from './NewRequestDialog.tsx'
import './signin.css'

/** A repo's page on GitHub, or null when the name is not "owner/name". */
const repoUrl = (repo: string | null, path = ''): string | null =>
  repo && /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(repo) ? githubHref(`https://github.com/${repo}${path}`) : null

/**
 * The signed-in person's row in the sidebar's footer, and the menu it opens (the v23 mock): who you are on GitHub,
 * Your access, and Sign out. The same menu opens from the header's avatar on small screens (`variant="top"`).
 */
export function AccountMenu({ login, what, avatar, title, collapsed = false, tip, access, app, apps, controlRepo, today, onSignOut, signOutError = null, variant = 'side' }: {
  login: string
  /** The line under the login ("Owner · Ship level" today; "write on Console" once roles are known). */
  what: string
  avatar: ReactNode
  title?: string
  collapsed?: boolean
  tip?: { props: object; el: ReactNode }
  /** The person's GitHub roles; absent until the factory sends them. */
  access?: Access
  /** The app in scope, for the role the menu names. */
  app: AppCard | null
  apps: readonly AppCard[]
  controlRepo: string | null
  /** What the factory says of this person today (owner flag and level), shown while roles are not known. */
  today: string
  onSignOut: () => void | Promise<void>
  /** Why the last Sign out did not go through (the sign-in flow's error); shown in the menu, which stays open. */
  signOutError?: string | null
  variant?: 'side' | 'top'
}) {
  const [open, setOpen] = useState(false)
  const [access$, setAccess$] = useState(false)
  // Sign out pressed in this menu and not finished: the menu stays open, so a refusal is shown where it was asked.
  const [leaving, setLeaving] = useState(false)
  const [tried, setTried] = useState(false)
  const leave = async () => {
    setTried(true)
    setLeaving(true)
    try { await onSignOut() } finally { setLeaving(false) }
  }
  const failed = tried && !leaving && signOutError ? signOutError : null
  const labelOf = useAppLabel()
  const role = access && app ? roleOn(access, app.repo) : undefined
  const em = access && app ? `${role ?? 'no access'} on ${labelOf(app.id)}` : today

  return <>
    <Popover open={open} onOpenChange={o => { setOpen(o); if (o) setTried(false) }}>
      {variant === 'top'
        ? <PopoverTrigger className="hd-me" aria-label={`Account: @${login}`} data-account-trigger="top">
          <span className="sb-av" aria-hidden="true">{avatar}</span>
        </PopoverTrigger>
        : <PopoverTrigger className="sb-me sb-me-btn" data-person="signed-in" title={title} data-account-trigger="side"
          aria-label={collapsed ? `Account: @${login} · ${what}` : `Account: @${login}`} {...tip?.props}>
          <span className="sb-av" aria-hidden="true">{avatar}</span>
          <span className="sb-lbl"><b>{login}</b><small>{what}</small></span>
          <ChevronsUpDownIcon className="sb-chev" aria-hidden="true" />
          {!open && tip?.el}
        </PopoverTrigger>}
      <PopoverContent side={variant === 'top' ? 'bottom' : collapsed ? 'right' : 'top'} align={variant === 'top' ? 'end' : 'start'}
        className="sb-menu si-menu" aria-label="Account" data-account-menu>
        <div className="si-mh">
          <span className="sb-av" aria-hidden="true">{avatar}</span>
          <div><b>@{login}</b><span>Signed in with GitHub</span></div>
        </div>
        <button type="button" onClick={() => { setOpen(false); setAccess$(true) }} data-your-access>
          <KeyRoundIcon aria-hidden="true" /><span>Your access</span><em>{em}</em>
        </button>
        <hr />
        <button type="button" onClick={() => { void leave() }} disabled={leaving} aria-busy={leaving || undefined} data-account-sign-out>
          <LogOutIcon aria-hidden="true" /><span>{leaving ? 'Signing out…' : 'Sign out'}</span>
        </button>
        {failed && <p role="alert" className="si-merr" data-account-sign-out-error>Sign out did not go through: {failed}</p>}
      </PopoverContent>
    </Popover>
    <YourAccess open={access$} onOpenChange={setAccess$} login={login} access={access} apps={apps} controlRepo={controlRepo} today={today} />
  </>
}

/**
 * Your access: the person's role on each app, which is their role on its GitHub repo (github-signin §5.5), and the link
 * to where the repo's admin changes it. While the factory sends no roles, each row says so, and the top line says what
 * the factory says of the person today.
 */
export function YourAccess({ open, onOpenChange, login, access, apps, controlRepo, today }: {
  open: boolean; onOpenChange: (o: boolean) => void
  login: string; access?: Access; apps: readonly AppCard[]; controlRepo: string | null; today: string
}) {
  const labelOf = useAppLabel()
  const control = (access?.controlRepo ?? controlRepo)?.toLowerCase() ?? null
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showClose={false} className="w-[min(640px,94vw)] gap-0 px-6 py-[22px]" data-your-access-dialog>
        <div className="flex items-start gap-3">
          <span className="si-mi" aria-hidden="true"><KeyRoundIcon /></span>
          <div className="min-w-0">
            <DialogTitle className="text-[16px] font-semibold">Your access</DialogTitle>
            <span className="text-[13px] text-muted-foreground">@{login} · {access ? 'read from GitHub' : today}</span>
          </div>
          <DialogClose className="ml-auto grid size-[30px] shrink-0 cursor-pointer place-items-center rounded-[9px] bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close">
            <XIcon className="size-4" aria-hidden="true" />
          </DialogClose>
        </div>
        <DialogDescription className="m-0 mt-3 text-[14px]">
          Your role on an app is your role on its GitHub repo. There is no other list of people here.
        </DialogDescription>
        {!access && <p className="m-0 mt-2 text-[13px] text-muted-foreground" data-roles-unavailable>
          This factory does not send GitHub roles yet, so each role shows as unavailable. Until it does, it decides who may act as before.
        </p>}
        <div className="si-acc mt-3" data-access-rows>
          {apps.map(a => {
            const role = access ? roleOn(access, a.repo) : undefined
            const href = repoUrl(a.repo, '/settings/access')
            return (
              <div key={a.id} className="si-ar" data-access-row={a.id}>
                <span className="si-an"><AppSquare app={a} size={18} /><b>{labelOf(a.id)}</b>
                  {a.repo && a.repo.toLowerCase() === control && <em>control repo</em>}</span>
                <span className="mono si-arp">{a.repo ?? 'repo unavailable'}</span>
                <span className="si-role" data-role={role === undefined ? 'unknown' : role ?? 'none'}>
                  {role === undefined ? 'unavailable' : role ?? 'no access'}
                </span>
                <span className="si-rs">{role === undefined ? 'not sent by this factory yet' : ROLE_SAYS[role ?? 'none']}</span>
                {href && <a className="si-mg" href={href} target="_blank" rel={EXTERNAL_REL}>Managed on GitHub<ExternalLinkIcon aria-hidden="true" /></a>}
              </div>
            )
          })}
        </div>
        <p className="m-0 mt-3 text-[13px] text-muted-foreground">To change a role, the repo's admin changes it on GitHub.</p>
        <div className="mt-4 flex justify-end border-0 border-t border-solid border-border pt-4">
          <DialogClose className="btn" data-your-access-close>Close</DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * The page an app shows to a signed-in person with no access to it: not a collaborator on its GitHub repo (once roles
 * are known), or not known to the factory at all (its whoami refused them). Reading GitHub's public repo does not count.
 */
export function NoAccess({ app, login, repo, message, onSignOut, signOutError = null }: {
  app: string; login: string | null; repo: string | null
  /** The factory's own words, when it refused this person. */
  message?: string
  onSignOut: () => void | Promise<void>
  /** Why the last Sign out did not go through (the sign-in flow's error). */
  signOutError?: string | null
}) {
  const labelOf = useAppLabel()
  const [tried, setTried] = useState(false)
  const href = repoUrl(repo)
  return (
    <div className="si-nap" data-no-access={app}>
      <span className="si-nai" aria-hidden="true"><LockGlyph /></span>
      <h2>You don't have access to {labelOf(app)}</h2>
      {message !== undefined
        ? <p>You're signed in{login ? <> as <b>@{login}</b></> : null}, and this factory does not let you in yet.{message ? <> The factory says: <span data-no-access-message>{message}</span></> : null}</p>
        : <p>{login ? <>You're signed in as <b>@{login}</b>, and you aren't</> : "You aren't"} a collaborator on this app's GitHub repo.</p>}
      <div className="si-ask">
        <b>Ask the owner to add you on GitHub.</b>
        <span>Read lets you see the work. Write lets you decide. Once they add you, reload this page.</span>
        {href && <a className="si-repo" href={href} target="_blank" rel={EXTERNAL_REL}><GitHubMark /><span className="mono">{repo}</span><ExternalLinkIcon aria-hidden="true" /></a>}
      </div>
      <div className="si-nab">
        <a className="btn" href="#apps">All apps</a>
        <span className="text-[13px] text-muted-foreground">Not you? <button type="button" className="si-lk" onClick={() => { setTried(true); void onSignOut() }} data-no-access-sign-out>Sign out</button></span>
      </div>
      {tried && signOutError && <p role="alert" className="si-merr" data-no-access-sign-out-error>Sign out did not go through: {signOutError}</p>}
    </div>
  )
}

const LockGlyph = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
)
