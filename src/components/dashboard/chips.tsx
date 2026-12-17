// The small marks of a Dashboard card: where its number comes from, "all apps", "new field" and the '?' tooltip.
// Their shapes are the approved mock's (.dsrc, .dfw, .dnew, .dq). The source chip's colours are token pairs
// src/contrast.test.ts checks: --muted on --sunk; "new field" takes the page's own violet pair (./dashboard.css).
import { CircleHelpIcon } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover.tsx'

/** Where the card's number comes from; the field behind it is the tooltip. */
export function SourceChip({ source, detail }: { source: string; detail?: string }) {
  return (
    <span data-source={source} title={detail ? `${source}: ${detail}` : source}
      className="inline-flex w-fit shrink-0 items-center gap-[5px] whitespace-nowrap rounded-full bg-muted px-2 py-0.5 text-[11px] leading-4 text-muted-foreground">
      <span aria-hidden="true" className="size-[7px] rounded-full bg-[var(--d-ink,var(--fg))]" />{source}
    </span>
  )
}

/** A factory-wide number shown while one app is picked: the source has no per-app split. */
export function AllAppsChip() {
  return (
    <span data-all-apps title="This number has no per-app split in the factory"
      className="whitespace-nowrap rounded-full border border-solid border-border px-[7px] py-px text-[10px] font-medium leading-[14px] text-muted-foreground">
      all apps
    </span>
  )
}

/** A number that needs the new digest fields (PRD §8.1). */
export function NewFieldChip() {
  return (
    <span data-new-field title="Needs the new digest fields"
      className="whitespace-nowrap rounded-full bg-[var(--d-new-bg,var(--info-soft))] px-[7px] py-0.5 text-[10px] font-semibold leading-[14px] tracking-[.01em] text-[var(--d-new,var(--info))]">
      new field
    </span>
  )
}

/**
 * The '?' after a label: a button, so focus and a tap open its text in a popover; the text is also the hover tooltip
 * and the accessible description. The colour sits on the icon: the console's unlayered `button` rules beat utilities.
 */
export function Help({ text }: { text: string }) {
  return (
    <Popover>
      <PopoverTrigger data-help title={text} aria-label={text}
        className="inline-flex cursor-help rounded-full border-0 bg-transparent p-0 leading-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--d-ink,var(--fg))]">
        <CircleHelpIcon aria-hidden="true" className="size-[15px] text-faint" strokeWidth={1.75} />
      </PopoverTrigger>
      <PopoverContent side="top" data-help-text
        className="max-w-72 rounded-lg border border-solid border-border bg-card px-3 py-2 text-[12.5px] leading-[18px] text-foreground shadow-lg">
        {text}
      </PopoverContent>
    </Popover>
  )
}
