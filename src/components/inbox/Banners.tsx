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
function Line({ id, children, aside }: { id: Banner; children: ReactNode; aside?: ReactNode }) {
  const Icon = ICON[id]
  return (
    <div role="status" data-banner={id} {...(id === 'github-partial' ? { 'data-needs-partial': '' } : {})}
      className="ix-ban">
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
export function Banners({ banners, pauseReason, viewer, onResumed, now }: {
  banners: readonly Banner[]; pauseReason?: string
  viewer?: Viewer
  /** Reads status and needs-you again after a resume. */
  onResumed?: () => Promise<void>
  now?: number
}) {
  const decide = useContext(DecideContext)
  if (!banners.length) return null
  return (
    <div className="ix-bans" data-banners>
      {banners.map(b => {
        switch (b) {
          case 'remote': return <Line key={b} id={b}><b>View only on the remote address.</b> Actions are commands to copy.</Line>
          case 'signed-out': return <Line key={b} id={b} aside={decide?.session && <SignIn session={decide.session} fetcher={decide.fetcher} onChange={decide.reload} flow={decide.flow} />}>
            <b>Sign in to decide and act here.</b> You can read everything now.
          </Line>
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
