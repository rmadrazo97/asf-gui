// The small marks of a Dashboard card: where its number comes from, "all apps", "new field" and the '?' tooltip.
// Colours are token pairs src/contrast.test.ts checks: --muted on --sunk and on --panel, --info on --info-soft.
import { CircleHelpIcon } from 'lucide-react'

/** Where the card's number comes from; the field behind it is the tooltip. */
export function SourceChip({ source, detail }: { source: string; detail?: string }) {
  return (
    <span data-source={source} title={detail ? `${source}: ${detail}` : source}
      className="inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
      <span aria-hidden="true" className="size-1.5 rounded-full bg-foreground" />{source}
    </span>
  )
}

/** A factory-wide number shown while one app is picked: the source has no per-app split. */
export function AllAppsChip() {
  return (
    <span data-all-apps title="This number has no per-app split in the factory"
      className="whitespace-nowrap rounded-full border border-border bg-card px-1.5 text-[10px] font-medium text-muted-foreground">
      all apps
    </span>
  )
}

/** A number that needs the new digest fields (PRD §8.1). */
export function NewFieldChip() {
  return (
    <span data-new-field title="Needs the new digest fields"
      className="whitespace-nowrap rounded-full bg-info-soft px-1.5 py-px text-[10px] font-semibold text-info">
      new field
    </span>
  )
}

/** The '?' after a label: its text is the native tooltip and the accessible name. */
export function Help({ text }: { text: string }) {
  return (
    <span data-help title={text} aria-label={text} role="img" className="inline-flex cursor-help text-faint">
      <CircleHelpIcon aria-hidden="true" className="size-3.5" />
    </span>
  )
}
