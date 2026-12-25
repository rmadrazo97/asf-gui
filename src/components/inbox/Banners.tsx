import { EyeIcon, PauseIcon, TriangleAlertIcon, UserRoundIcon, type LucideIcon } from 'lucide-react'
import { useContext, type ReactNode } from 'react'
import { DecideContext } from '../../decide.ts'
import { Cmd } from '../CopyCommand.tsx'
import { SignIn } from '../SignIn.tsx'
import { whyPause, type Viewer } from '../../viewer.ts'
import { PauseControl } from '../shell/PauseControl.tsx'
import type { Banner } from './banners.ts'

const ICON: Record<Banner, LucideIcon> = {
  remote: EyeIcon, 'signed-out': UserRoundIcon, paused: PauseIcon, 'decisions-off': UserRoundIcon, 'github-partial': TriangleAlertIcon,
}

/** One line above the list (a tinted, bordered strip, as in the mock): what limits this page now, and what to do about it. Agent text shows as text only. */
function Line({ id, children, aside, ended = false }: { id: Banner; children: ReactNode; aside?: ReactNode; ended?: boolean }) {
  const Icon = ICON[id]
  return (
    <div role="status" data-banner={id} {...(id === 'github-partial' ? { 'data-needs-partial': '' } : {})} {...(ended ? { 'data-sign-in-ended': '' } : {})}
      className={ended ? 'ix-ban si-end' : 'ix-ban'}>
      <Icon aria-hidden="true" />
      <span className="ix-ban-text">{children}</span>
      {aside}
    </div>
  )
}

/**
 * The banners, in order; `pauseReason` is the factory's, shown as sent. Paused, for a person who may resume here, the
 * banner has the Resume button and its confirm; for everyone else, the command to copy.
 */
export function Banners({ banners, pauseReason, viewer, onResumed, now, unread = false }: {
  banners: readonly Banner[]; pauseReason?: string
  viewer?: Viewer
  /** Reads status and needs-you again after a resume. */
  onResumed?: () => Promise<void>
  now?: number
  /** The factory shows nothing before a sign-in (roles from GitHub are on). */
  unread?: boolean
}) {
  const decide = useContext(DecideContext)
  if (!banners.length) return null
  return (
    <div className="ix-bans" data-banners>
      {banners.map(b => {
        switch (b) {
          case 'remote': {
            // Signed in to GitHub as someone else: why, and the one way on.
            if (decide?.session?.code === 'not-owner') {
              return <Line key={b} id={b} aside={<SignIn session={decide.session} fetcher={decide.fetcher} onChange={decide.reload} flow={decide.flow} other />}>
                <b>View only on the remote address.</b> Actions are commands to copy. <span data-not-owner>Only the factory&apos;s owner can decide.</span>
              </Line>
            }
            return <Line key={b} id={b}><b>View only on the remote address.</b> Actions are commands to copy.</Line>
          }
          case 'signed-out': {
            const aside = decide?.session && <SignIn session={decide.session} fetcher={decide.fetcher} onChange={decide.reload} flow={decide.flow} again={decide.ended} />
            // A sign-in here ended without Sign out (its time ran out, or GitHub no longer takes it): say so, once.
            if (decide?.ended) return <Line key={b} id={b} ended aside={aside}><b>Your GitHub sign-in ended.</b> {unread ? 'Sign in again to see the factory.' : 'Sign in again to decide and act here.'}</Line>
            if (unread) return <Line key={b} id={b} aside={aside}><b>Sign in to see this factory.</b> It shows its data only to people signed in with GitHub.</Line>
            return <Line key={b} id={b} aside={aside}><b>Sign in to decide and act here.</b> You can read everything now.</Line>
          }
          case 'paused': return <Line key={b} id={b} aside={decide && viewer && !whyPause(viewer, now)
            ? <PauseControl paused only="resume" viewer={viewer} onSent={onResumed} now={now} />
            : <Cmd text="factory resume" />}>
            <b>The factory is paused</b>{pauseReason ? <>: <span data-pause-reason>{pauseReason}</span>.</> : '.'} Nothing new starts; running steps finish.
          </Line>
          case 'decisions-off': return <Line key={b} id={b}><b>Decisions are off on the console.</b> Accept, adjust, cancel and answer are commands to copy.</Line>
          case 'github-partial': return <Line key={b} id={b}><b>GitHub could not be read:</b> some rows may be missing.</Line>
        }
      })}
    </div>
  )
}
