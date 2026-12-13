import type { RequestLine } from '../inbox.ts'
import { ago } from '../live.ts'
import { cn } from '../lib/utils.ts'
import { StatePill } from './StatePill.tsx'
import { TakenBackText } from './TakenBackText.tsx'

/**
 * One request: its step or what it asks, title, the factory's sentence and percentage, and when it last changed. A button: click or
 * Enter opens it. A request that was taken back has a link in its sentence, and a button cannot hold one: there the button lies
 * over the row and the link over the button. The columns follow the width of the list (a container), so it also fits beside an open panel.
 */
export function RequestRow({ line, tone, now, selected, onOpen }: {
  line: RequestLine; tone: 'p-warn' | 'p-mute' | 'p-ok'; now: number; selected: boolean; onOpen: () => void
}) {
  const { key, title, app, label, ask, sentence, back, percent, takenBackBy, need, item } = line
  const when = line.updatedAt ? ago(line.updatedAt, now) : line.updated
  const button = { type: 'button', 'data-row': key, 'data-need': need?.kind, 'aria-current': selected ? 'true' : undefined, onClick: onOpen } as const
  const Row = takenBackBy ? 'div' : 'button'
  return (
    <Row
      {...(takenBackBy ? {} : button)}
      className={cn(
        takenBackBy && 'relative',
        'grid w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1 px-4 py-3 text-left cursor-pointer border-0 border-solid border-b border-border last:border-b-0 [font:inherit] text-inherit transition-colors',
        '@xl:grid-cols-[9.5rem_minmax(0,1fr)_3rem_8rem]',
        selected ? 'bg-accent' : 'bg-card hover:bg-muted',
      )}
    >
      {takenBackBy && <button {...button} aria-label={[`${label}: ${title}`, sentence, key].filter(Boolean).join(', ')} className="absolute inset-0 cursor-pointer border-0 bg-transparent p-0" />}
      <span className="col-start-1 row-start-1" data-label><StatePill label={label} cls={need?.sev === 'bad' ? 'p-bad' : takenBackBy ? 'p-mute' : tone} /></span>
      <span className="col-span-2 row-start-2 min-w-0 @xl:col-span-1 @xl:col-start-2 @xl:row-start-1">
        <span className="block font-medium text-foreground break-words" data-title>{title}</span>
        {ask && <span className="block text-[13px] text-foreground break-words" data-ask>{ask}</span>}
        {sentence
          ? <span className="block text-[13px] text-muted-foreground" data-sentence>{takenBackBy ? <TakenBackText text={sentence} by={takenBackBy} className="relative" /> : sentence}</span>
          : item && <span className="block text-[13px] text-faint" data-unavailable>No sentence from the factory</span>}
        {back && <span className="block text-[13px] text-muted-foreground" data-back>{back}</span>}
      </span>
      <span className="num col-start-2 row-start-1 text-right font-medium text-foreground @xl:col-start-3" data-percent title="Steps finished, out of six">{percent === null ? '' : `${percent}%`}</span>
      <span className="col-span-2 flex min-w-0 gap-x-2 text-xs text-faint @xl:col-span-1 @xl:col-start-4 @xl:row-start-1 @xl:block @xl:text-right">
        {when && <span className="num block shrink-0" data-time>{when}</span>}
        <span className="block min-w-0 break-words">{key !== '—' && <span data-request-key>{key}</span>}{key !== '—' && app && ' · '}{app && <span data-app>{app}</span>}</span>
      </span>
    </Row>
  )
}
