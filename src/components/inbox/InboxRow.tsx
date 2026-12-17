import {
  BotIcon, CircleDotIcon, LoaderCircleIcon, CircleSlashIcon, FileCheckIcon, GaugeIcon, GitBranchIcon, GitPullRequestIcon, HourglassIcon, LockIcon,
  MessageCircleQuestionIcon, OctagonPauseIcon, Undo2Icon, type LucideIcon,
} from 'lucide-react'
import type { CSSProperties, MouseEvent } from 'react'
import { expiryTag, type GroupId, type InboxLine } from '../../inbox.ts'
import { cn } from '../../lib/utils.ts'
import { EXTERNAL_REL, githubHref } from '../../links.ts'
import { ago } from '../../live.ts'
import { EntityChip } from '../bui/entity-chip.tsx'
import { SpinnerRing, TaskBadge, TaskRow } from '../bui/task-rows.tsx'
import { TakenBackText } from '../TakenBackText.tsx'

const KIND_ICON: Record<string, LucideIcon> = {
  brief: FileCheckIcon, question: MessageCircleQuestionIcon, 'run-pr': GitPullRequestIcon, 'session-pr': GitPullRequestIcon,
  'session-review': GitPullRequestIcon, 'session-branch': GitBranchIcon, raised: BotIcon, budget: GaugeIcon,
  blocked: OctagonPauseIcon, 'level-wait': LockIcon,
}
const DONE_ICON: Record<string, LucideIcon> = { cancelled: CircleSlashIcon, expired: HourglassIcon, 'taken-back': Undo2Icon }

/** What stands in front of the row: the kind's icon, a failed or done badge, or a ring for work in progress. */
function Lead({ line, group }: { line: InboxLine; group: GroupId }) {
  const h = line.history
  if (group === 'failed') return <TaskBadge tone="failed" />
  if (group === 'done') {
    if (!h || h.state === 'merged') return <TaskBadge tone="done" />
    const Icon = DONE_ICON[h.state] ?? CircleDotIcon
    return <span className="flex size-5.5 items-center justify-center text-faint"><Icon className="size-4" aria-hidden="true" /></span>
  }
  if (group === 'working' || !line.need) return <SpinnerRing active={line.item?.run === 'running'} />
  const Icon = KIND_ICON[line.need.kind] ?? CircleDotIcon
  return (
    <span data-sev={line.need.sev} className={cn('flex size-5.5 items-center justify-center rounded-[7px]', line.need.sev === 'bad' ? 'bg-bad-soft text-bad' : 'bg-muted text-muted-foreground')}>
      <Icon className="size-3.5" aria-hidden="true" />
    </span>
  )
}

/**
 * One Inbox row (`<li>`): the app, key and title, the kind and one sentence (the factory's, as sent), the age and when the
 * wait expires. The title is the one button that opens it; a click anywhere else on the row (not on a link) does too.
 * There is no action on the row.
 */
export function InboxRow({ line, group, now, selected, onOpen, showApp, appStyle, app: scope = null, pending = false, check, refused }: {
  line: InboxLine; group: GroupId; now: number; selected: boolean; onOpen: () => void
  /** The bulk checkbox, beside the title (never for remote or signed-out viewers); `disabled` once the cap is reached. */
  check?: { checked: boolean; disabled: boolean; onToggle: () => void }
  /** The factory's message when a bulk action refused this row. */
  refused?: string | null
  /** An action on it was sent from here and the reads after it have not landed yet. */
  pending?: boolean
  /** The app chip shows on the all-apps scope only; `appStyle` gives it the app's colour. */
  showApp: boolean; appStyle?: CSSProperties
  /** The Inbox's app scope, if any: links on the row stay in it. */
  app?: string | null
}) {
  const { key, title, untitled, app, label, ask, sentence, back, percent, takenBackBy, need, item, history } = line
  const when = line.updatedAt ? ago(line.updatedAt, now) : line.updated
  const expiry = expiryTag(line.expiresAt, now)
  const pr = history?.prUrl ? githubHref(history.prUrl) : null
  const click = (e: MouseEvent) => { if (!(e.target as Element).closest('a, input')) onOpen() }
  return (
    // Closing the panel hands focus back to this row's title button (usePanelClose).
    <TaskRow selected={selected} onClick={click} data-row={key} data-row-app={app ?? undefined} data-need={need?.kind} data-done={history?.state} aria-current={selected ? 'true' : undefined}
      data-pending={pending || undefined} aria-busy={pending || undefined} data-checked={check?.checked || undefined}
      className="grid cursor-pointer grid-cols-[1.5rem_minmax(0,1fr)_auto] items-start gap-x-3 px-4 py-3">
      <span className="flex flex-col items-center gap-1.5 pt-px" data-lead>
        <Lead line={line} group={group} />
        {check && <input type="checkbox" className="size-4 cursor-pointer accent-[var(--accent)]" checked={check.checked} disabled={check.disabled && !check.checked}
          onChange={check.onToggle} aria-label={`Select ${key}`} data-select={key} />}
      </span>
      <span className="grid min-w-0 gap-0.5">
        <button type="button" data-title data-untitled={untitled || undefined} aria-label={untitled ? `Untitled ${key}` : undefined}
          className="w-fit max-w-full cursor-pointer text-left break-words [font:inherit]">
          {/* Weight, style and colour sit on a span: the unlayered `button { font: inherit; color: inherit }` beats utilities on the button. */}
          <span className={cn('font-medium', untitled ? 'text-faint italic' : 'text-foreground')}>{title}</span>
        </button>
        <span className="text-[13px] text-muted-foreground break-words">
          <span className="font-medium text-foreground" data-label>{label}</span>
          {sentence && <> · <span data-sentence>{takenBackBy ? <TakenBackText text={sentence} by={takenBackBy} app={scope} /> : sentence}</span></>}
          {!sentence && item && !history && <> · <span className="text-faint" data-unavailable>No sentence from the factory</span></>}
        </span>
        {ask && <span className="text-[13px] text-foreground break-words" data-ask>{ask}</span>}
        {back && <span className="text-[13px] text-muted-foreground" data-back>{back}</span>}
        {refused && <span role="alert" className="text-[13px] text-bad break-words" data-row-refused>{refused}</span>}
        <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
          {showApp && app && <span data-app><EntityChip name={app} style={appStyle} /></span>}
          {key !== '—' && <span className="mono rounded-md bg-muted px-1.5 py-px text-muted-foreground" data-request-key>{key}</span>}
          {expiry && <span className={cn('rounded-md px-1.5 py-px', expiry.soon ? 'bg-bad-soft text-bad' : 'bg-warn-soft text-warn')} data-expires={expiry.soon ? 'soon' : 'later'}>{expiry.text}</span>}
          {history?.prUrl && (pr
            ? <a href={pr} target="_blank" rel={EXTERNAL_REL} className="text-primary underline underline-offset-4" data-pr-link>Pull request</a>
            : <span className="text-muted-foreground" data-pr-text>Pull request</span>)}
        </span>
      </span>
      <span className="grid justify-items-end gap-0.5 text-right text-xs text-faint">
        {when && <span className="num" data-time>{when}</span>}
        {pending && <span className="inline-flex items-center gap-1 text-muted-foreground" data-row-pending><LoaderCircleIcon className="bui-spin size-3" aria-hidden="true" />Updating…</span>}
        <span className="num font-medium text-foreground" data-percent title="Steps finished, out of six">{percent === null ? '' : `${percent}%`}</span>
      </span>
    </TaskRow>
  )
}
