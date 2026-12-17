// What the Inbox's rows and cards look like, as data: each row's icon square (its mark and tint), the deck card's
// heading, and the header strip's greeting. Kept out of the components so they stay components only (fast refresh).
import {
  CircleDotIcon, CircleDashedIcon, CircleSlashIcon, GaugeIcon, GitBranchIcon, HourglassIcon, LoaderCircleIcon, LockIcon, Undo2Icon, type LucideIcon,
} from 'lucide-react'
import type { ComponentType } from 'react'
import type { GroupId, InboxLine } from '../../inbox.ts'
import { AcceptGlyph, AskGlyph, BlockGlyph, DoneGlyph, FailGlyph, ReviewGlyph } from './icons.tsx'

/** The tint of a row's icon square: q question (blue), a accept or in progress (violet), r review and the rest (grey), f failed (red), b blocked (amber), d done (green). */
export type Tone = 'q' | 'a' | 'r' | 'f' | 'b' | 'd'
export type Mark = { tone: Tone; Icon: ComponentType<{ size?: number; className?: string }> | LucideIcon; spin?: boolean }

const KIND_MARK: Record<string, Mark> = {
  question: { tone: 'q', Icon: AskGlyph }, brief: { tone: 'a', Icon: AcceptGlyph }, raised: { tone: 'a', Icon: AcceptGlyph },
  'run-pr': { tone: 'r', Icon: ReviewGlyph }, 'session-pr': { tone: 'r', Icon: ReviewGlyph }, 'session-review': { tone: 'r', Icon: ReviewGlyph },
  'session-branch': { tone: 'r', Icon: GitBranchIcon }, budget: { tone: 'r', Icon: GaugeIcon },
  'failed-run': { tone: 'f', Icon: FailGlyph }, 'failed-triage': { tone: 'f', Icon: FailGlyph },
  blocked: { tone: 'b', Icon: BlockGlyph }, 'level-wait': { tone: 'b', Icon: LockIcon },
}
const DONE_MARK: Record<string, Mark> = {
  merged: { tone: 'd', Icon: DoneGlyph }, cancelled: { tone: 'r', Icon: CircleSlashIcon }, expired: { tone: 'r', Icon: HourglassIcon },
  'taken-back': { tone: 'r', Icon: Undo2Icon },
}

/** What a row's icon square shows: its kind's mark, the failed or done mark, or a spinner for work in progress. */
export function markOf(line: Pick<InboxLine, 'need' | 'item' | 'history'>, group: GroupId): Mark {
  if (group === 'done') return line.history ? DONE_MARK[line.history.state] ?? { tone: 'r', Icon: CircleDotIcon } : DONE_MARK.merged
  if (line.need) return KIND_MARK[line.need.kind] ?? (group === 'failed' ? KIND_MARK['failed-run'] : { tone: 'r', Icon: CircleDotIcon })
  if (group === 'failed') return KIND_MARK['failed-run']
  if (group === 'needs') return KIND_MARK.question
  const running = line.item?.run === 'running'
  return { tone: 'a', Icon: running ? LoaderCircleIcon : CircleDashedIcon, spin: running }
}

/** What the card asks, in large type, by the kind of its first row (the mock's card headings). */
const ASKS: Record<string, string> = {
  brief: 'The brief is ready. Accept it?', raised: 'An agent found this. Act on it?', question: 'Answer to keep it going',
  'run-pr': 'The pull request is ready for you', 'session-pr': 'A session pull request is ready', 'session-review': 'A session pull request needs a review',
  'session-branch': 'A session branch waits for you', 'failed-run': 'It failed. Retry it?', 'failed-triage': 'Triage did not finish. Retry it?',
}
/** The heading for a card: its kind's, else what a failed or waiting request asks. */
export const deckAsk = (l: Pick<InboxLine, 'need'>, failed: boolean): string =>
  (l.need && ASKS[l.need.kind]) ?? (failed ? 'It failed. Retry it?' : 'It waits for you')

/** The header strip's words: a greeting by the time of day, with the signed-in person's login when whoami gives one. */
export function greeting(now: number, login: string | null | undefined): string | null {
  if (!login) return null
  const h = new Date(now).getHours()
  return `Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}, ${login}`
}
