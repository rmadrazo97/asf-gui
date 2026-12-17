// Adapted from Beautiful UI's `loading-state`: https://www.beautifului.dev/r/loading-state.json (MIT licence).
// Kept: the Drive and Dots pixel grids and the shimmering label. Removed: the Orbit and Surfer variants (Surfer played a
// video from an outside address; the console is loopback only) and the elapsed timer. The animations are rules in
// src/styles.css, so reduced motion freezes the grid.
import { Shimmer } from './shimmer.tsx'

/** Each cell's delay: a chevron wavefront driving right. */
const CHEVRON = Array.from({ length: 9 }, (_, i) => (i % 3 + Math.abs(Math.floor(i / 3) - 1)) * 90)

function LoaderGrid({ round }: { round: boolean }) {
  return (
    <span aria-hidden="true" className="grid shrink-0 grid-cols-[repeat(3,4px)] gap-[1.5px]">
      {CHEVRON.map((delay, i) => (
        <span key={i} className={`bui-pixel size-[4px] bg-foreground ${round ? 'rounded-full' : 'rounded-[1px]'}`} style={{ animationDelay: `${delay}ms` }} />
      ))}
    </span>
  )
}

/** A pixel-grid loader with a shimmering label, as a status line. */
export function LoadingState({ label, variant = 'Drive' }: { label: string; variant?: 'Drive' | 'Dots' }) {
  return (
    <div role="status" className="flex w-fit items-center gap-2.5" data-loading-state>
      <LoaderGrid round={variant === 'Dots'} />
      <Shimmer className="text-[13px] font-medium">{label}</Shimmer>
    </div>
  )
}
