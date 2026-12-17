import { EyeIcon, PauseIcon, TriangleAlertIcon, UserRoundIcon, type LucideIcon } from 'lucide-react'
import { useContext, type ReactNode } from 'react'
import { DecideContext } from '../../decide.ts'
import { cn } from '../../lib/utils.ts'
import { Cmd } from '../CopyCommand.tsx'
import { SignIn } from '../SignIn.tsx'
import type { Banner } from './banners.ts'

const TONE: Record<Banner, string> = {
  remote: 'bg-muted text-foreground', 'signed-out': 'bg-accent text-foreground', paused: 'bg-warn-soft text-warn',
  'decisions-off': 'bg-muted text-foreground', 'github-partial': 'bg-bad-soft text-bad',
}
const ICON: Record<Banner, LucideIcon> = {
  remote: EyeIcon, 'signed-out': UserRoundIcon, paused: PauseIcon, 'decisions-off': UserRoundIcon, 'github-partial': TriangleAlertIcon,
}

/** One line above the list: what limits this page now, and what to do about it. Agent text shows as text only. */
function Line({ id, children, aside }: { id: Banner; children: ReactNode; aside?: ReactNode }) {
  const Icon = ICON[id]
  return (
    <div role="status" data-banner={id} {...(id === 'github-partial' ? { 'data-needs-partial': '' } : {})}
      className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--r)] px-3 py-2 text-[13px]', TONE[id])}>
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">{children}</span>
      {aside}
    </div>
  )
}

/** The banners, in order; `pauseReason` is the factory's, shown as sent. */
export function Banners({ banners, pauseReason }: { banners: readonly Banner[]; pauseReason?: string }) {
  const decide = useContext(DecideContext)
  if (!banners.length) return null
  return (
    <div className="grid gap-2" data-banners>
      {banners.map(b => {
        switch (b) {
          case 'remote': return <Line key={b} id={b}><b>View only on the remote address.</b> Actions are commands to copy.</Line>
          case 'signed-out': return <Line key={b} id={b} aside={decide?.session && <SignIn session={decide.session} fetcher={decide.fetcher} onChange={decide.reload} flow={decide.flow} />}>
            <b>Sign in to decide and act here.</b> You can read everything now.
          </Line>
          case 'paused': return <Line key={b} id={b} aside={<Cmd text="factory resume" />}>
            <b>The factory is paused</b>{pauseReason ? <>: <span data-pause-reason>{pauseReason}</span>.</> : '.'} Nothing new starts.
          </Line>
          case 'decisions-off': return <Line key={b} id={b}><b>Decisions are off on the console.</b> Accept, adjust, cancel and answer are commands to copy.</Line>
          case 'github-partial': return <Line key={b} id={b}><b>GitHub could not be read:</b> some rows may be missing.</Line>
        }
      })}
    </div>
  )
}
