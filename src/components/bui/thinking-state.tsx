// Adapted from Beautiful UI's `thinking-state`: https://www.beautifului.dev/r/thinking-state.json (MIT licence).
// Kept: the Steps variant (a list of steps, a spinner on the current one and muted checks on the finished ones, under a
// shimmering heading). Removed: the self-running sequence, the expand toggle and the Reasoning, Search and Coding
// variants. The steps are the factory's six (understand to live); icons are lucide; tokens are this repo's.
import { CheckIcon, LoaderCircleIcon } from 'lucide-react'
import { cn } from '../../lib/utils.ts'
import { Shimmer } from './shimmer.tsx'

/** Work in progress: the heading (shimmering while it runs), the steps with the current one marked, and a bar. */
export function ThinkingState({ heading, steps, current, percent, active }: {
  heading: string
  steps: readonly string[]
  /** The step it is on, by index; -1 for none known. */
  current: number
  /** The factory's percentage, or null when it sends none. */
  percent: number | null
  /** It is running now: the heading shimmers and the current step spins. */
  active: boolean
}) {
  return (
    <div className="grid gap-2" data-thinking>
      <p className="m-0 flex items-center gap-2 text-[13px] font-medium">
        {active ? <Shimmer>{heading}</Shimmer> : <span>{heading}</span>}
        {percent !== null && <span className="num ml-auto text-xs text-muted-foreground" data-thinking-percent>{percent}%</span>}
      </p>
      {percent !== null && (
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Steps finished" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <i className="block h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${percent}%` }} />
        </div>
      )}
      <ol className="m-0 grid list-none gap-1 p-0 text-[13px]">
        {steps.map((s, i) => (
          <li key={s} className={cn('flex items-center gap-2', i > current ? 'text-faint' : i === current ? 'text-foreground' : 'text-muted-foreground')} data-step-state={i < current ? 'done' : i === current ? 'now' : 'todo'}>
            <span className="flex size-4 items-center justify-center" aria-hidden="true">
              {i < current ? <CheckIcon className="size-3.5" /> : i === current ? <LoaderCircleIcon className={cn('size-3.5', active && 'bui-spin')} /> : <span className="size-1.5 rounded-full bg-current" />}
            </span>
            {s}
          </li>
        ))}
      </ol>
    </div>
  )
}
