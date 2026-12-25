import { CheckIcon, ExternalLinkIcon } from 'lucide-react'
import { useContext, useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import type { HistoryRow } from '../../api.ts'
import { cancelCommand, mergeCommand, retryCommand, safeCommand, statusCommand } from '../../commands.ts'
import { ItemRepoContext, useItemRepo } from '../../access.ts'
import { useAppRepo } from '../../apps/label.ts'
import { DecideContext } from '../../decide.ts'
import type { Item, Need } from '../../data.ts'
import { ACTIVE_RUN, expiryTag, needIdentity, needLabel, runQuestions, standInTitle } from '../../inbox.ts'
import { cn } from '../../lib/utils.ts'
import { EXTERNAL_REL, githubHref } from '../../links.ts'
import type { ItemDetail } from '../../live.ts'
import { ITEM_KEY } from '../../nav.ts'
import { readAt } from '../../useLostAnswer.ts'
import { why, type DecideAct, type Viewer } from '../../viewer.ts'
import { AgentAsk } from '../bui/agent-ask.tsx'
import { ApprovalCard, type CardStrip } from '../bui/approval-card.tsx'
import { ApprovalExpired, type Lapse } from '../bui/approval-expired.tsx'
import { ShimmerBar } from '../bui/shimmer.tsx'
import { ThinkingState } from '../bui/thinking-state.tsx'
import { Cmd } from '../CopyCommand.tsx'
import { DecisionPanel } from '../DecisionPanel.tsx'
import { SignIn } from '../SignIn.tsx'
import { TakenBackText } from '../TakenBackText.tsx'
import { cardOrder, cardsRepo, decideCommand, decision } from './cards.ts'
import { CancelControl, RunControl, WhyLine } from './RunControl.tsx'
import { ReviewHistory, ReviewRunPr } from './ReviewCard.tsx'
import { fetchOf, useReviewCard, useSentReviews } from './useReviewCard.ts'
import { historyRows } from '../../review.ts'

/** What every card needs besides its own row: who is looking, the open item's read, and what to do after an action. */
export interface CardEnv {
  viewer: Viewer
  now: number
  /** The open request's `status {key}` read. */
  detail: ItemDetail
  /** After an action went through: reads status, needs-you, history page 1, the item and whoami again; resolves when they land. */
  onSent: () => Promise<void>
  /** Reads the open item again (Reload). */
  onReload: () => Promise<void>
  /** An action went through: says so above the cards, where it stays when the card it was sent from goes (ActionCards sets it). */
  onDone?: (text: string | null) => void
  /** The Inbox's app scope: links stay in it. */
  app?: string | null
}

/** A GitHub link, or the same words as text when the address is not GitHub's (PRD §9). */
function GitHubLink({ url, children, ...data }: { url: string | null | undefined; children: ReactNode } & Record<`data-${string}`, string>) {
  const href = githubHref(url)
  if (!href) return url ? <span className="text-[13px] text-muted-foreground" {...data}>{children}</span> : null
  return (
    <a href={href} target="_blank" rel={EXTERNAL_REL} className="inline-flex items-center gap-1 text-[13px] text-primary underline underline-offset-4" {...data}>
      {children}<ExternalLinkIcon className="size-3" aria-hidden="true" />
    </a>
  )
}

/** A card's heading: the row's title, else what names it (a session's branch, else the key; PRD 4.7), else "Untitled". */
function headingOf(need: Need): ReactNode {
  return need.title ?? standInTitle(need.key, need)?.title ?? <span className="italic text-faint">Untitled</span>
}

/** "expires in 3 h", in red under 24 h. */
function Expiry({ at, now }: { at: string | null | undefined; now: number }) {
  const e = expiryTag(at, now)
  if (!e) return null
  return <span className={cn('rounded-md px-1.5 py-px text-xs', e.soon ? 'bg-bad-soft text-bad' : 'bg-warn-soft text-warn')} data-card-expires={e.soon ? 'soon' : 'later'}>{e.text}</span>
}

/** The button words of a decision, for the disabled button a missing GitHub role shows. */
const DECIDE_WORDS: Record<DecideAct, string> = { accept: 'Accept', adjust: 'Send back', cancel: 'Cancel', answer: 'Answer' }

/**
 * The owner's decisions on one item (accept, adjust, send back, cancel, answer), inside a card. Allowed here: the
 * decision panel on the item's live read (a skeleton until it answers, the command if it fails). Not allowed: why, and
 * the command. Once allowed, a sign-in that ends keeps the panel, locked, so what was typed is not lost.
 */
function Decide({ itemKey, env, action, cancel = true }: { itemKey: string; env: CardEnv; action: DecideAct; cancel?: boolean }) {
  const decide = useContext(DecideContext)
  const w = why(action, env.viewer, env.now, useItemRepo())
  const [was, setWas] = useState(!w)
  if (!w && !was) setWas(true)
  // Once allowed, the panel stays (locked) whatever takes the right away (a sign-in that ended, a whoami that failed),
  // so what was typed is never lost; the reason shows above it.
  const ended = !!w && was
  if (w && !ended) return <WhyLine why={w} command={decideCommand(action, itemKey)} label={DECIDE_WORDS[action]} />
  if (env.detail.state === 'loading') {
    return <div className="grid gap-2" data-decide-loading aria-label="Loading"><ShimmerBar className="w-3/5" /><ShimmerBar className="h-8 w-24 rounded-md" /></div>
  }
  if (env.detail.state !== 'ok' || !decide) {
    return <WhyLine why={{ text: 'Could not read this request now' }} command={decideCommand(action, itemKey)} />
  }
  const d = decision(env.detail.data)
  return (
    <div className="grid gap-2">
      {ended && <WhyLine why={w!} command={decideCommand(action, itemKey)} />}
      <DecisionPanel key={itemKey} itemKey={itemKey} title={d.title} state={d.state} wait={d.wait} brief={d.brief} asked={d.asked}
        adjustShown={d.adjustShown} fetcher={decide.fetcher} locked={ended} onSignedOut={decide.reload} run={d.run}
        onSent={env.onSent} onReload={env.onReload} cancelShown={cancel} onDone={env.onDone} readAt={readAt(env.detail)} />
    </div>
  )
}

/** The brief and agent-raised cards: what the plan asks, then the decisions (and, for a raised item, Close). */
function BriefCard({ need, env }: { need: Need; env: CardEnv }) {
  const raised = need.kind === 'raised'
  const data = env.detail.state === 'ok' ? env.detail.data : null
  // A raised item can be accepted only once triage drafted a plan for it.
  const drafted = data?.brief?.status === 'draft'
  const strip: CardStrip | null = need.acceptable === false ? { tone: 'warn', label: 'Not acceptable yet', text: 'The factory cannot accept this plan yet' }
    : raised ? { tone: 'neutral', label: 'Agent-raised', text: need.text } : null
  return (
    <ApprovalCard label={`${needLabel(need.kind)} ${need.key}`} heading={headingOf(need)}
      aside={<Expiry at={need.expiresAt} now={env.now} />} strip={strip} data-card={need.kind}>
      {raised && env.detail.state === 'ok' && !drafted
        ? <p className="m-0 text-[13px] text-muted-foreground" data-not-drafted>Triage has not drafted a plan yet</p>
        : <Decide itemKey={need.key} env={env} action="accept" cancel={!raised} />}
      {raised && <RunControl action="close" itemKey={need.key} viewer={env.viewer} now={env.now} detail={env.detail} onSent={env.onSent} onDone={env.onDone} />}
    </ApprovalCard>
  )
}

/** The questions parked on a run: the agent-ask shell around the decision panel's answer boxes. */
function QuestionCardShell({ need, env }: { need: Need; env: CardEnv }) {
  const data = env.detail.state === 'ok' ? env.detail.data : null
  const n = data ? runQuestions(data.run).length : 0
  return (
    <div data-card="question">
      <AgentAsk heading={n ? `${n} ${n === 1 ? 'question' : 'questions'} parked on the run` : 'Questions parked on the run'}
        from={need.title ?? undefined} aside={<Expiry at={need.expiresAt} now={env.now} />}>
        <p className="m-0 text-xs text-muted-foreground">Every question needs an answer.</p>
        <Decide itemKey={need.key} env={env} action="answer" cancel={false} />
      </AgentAsk>
    </div>
  )
}

/** A run pull request: the tier and its reasons, why it was handed over, a conflict, the link and the merge command. */
function RunPrCard({ need, env }: { need: Need; env: CardEnv }) {
  const decide = useContext(DecideContext)
  const f = decide?.fetcher ?? fetchOf
  // The factory's review card, read when shown, when the viewer changes, after each review and once a minute (it asks
  // GitHub for a signed-in person, so it stays off the 15 s tick). A conflict keeps the card as it was: the pull
  // request needs a push before anyone reviews it.
  const viewerTick = env.viewer.kind === 'signed-in' ? `in:${env.viewer.login ?? ''}` : env.viewer.kind
  const review = useReviewCard(need.key, f, !need.conflict, `${viewerTick}|${Math.floor(env.now / 60_000)}`)
  const card = review.card
  // With a review App set up, Approve and Request changes are GitHub reviews sent from here (spec SA/RV §5.4).
  if (card?.reviewApp && !need.conflict) {
    return (
      <ApprovalCard label={`Pull request ${need.key}`} heading={headingOf(need)}
        aside={<Expiry at={need.expiresAt} now={env.now} />} data-card="run-pr" data-card-review="">
        <ReviewRunPr need={need} env={env} card={card} reload={review.reload} />
        {need.handOver?.reason && <p className="m-0 min-w-0 text-[13px] text-muted-foreground [overflow-wrap:anywhere]" data-hand-over>{need.handOver.reason}</p>}
        {need.tier && (
          <p className="m-0 text-[13px] text-muted-foreground" data-tier>
            Tier <span className="mono text-foreground">{need.tier}</span>
            {!!need.tierReasons?.length && <> · <span className="mono" data-tier-reasons>{need.tierReasons.join(', ')}</span></>}
          </p>
        )}
      </ApprovalCard>
    )
  }
  const merge = mergeCommand(need.prUrl)
  return (
    <ApprovalCard label={`Pull request ${need.key}`} heading={headingOf(need)}
      aside={<Expiry at={need.expiresAt} now={env.now} />} data-card="run-pr"
      strip={need.conflict ? { tone: 'bad', label: 'Conflict', text: 'Merge the base branch and push' } : null}
      footer={<GitHubLink url={need.prUrl} data-open-pr="">Open pull request</GitHubLink>}>
      {need.handOver?.reason && <p className="m-0 min-w-0 text-[13px] [overflow-wrap:anywhere]" data-hand-over>{need.handOver.reason}</p>}
      {need.tier && (
        <p className="m-0 text-[13px] text-muted-foreground" data-tier>
          Tier <span className="mono text-foreground">{need.tier}</span>
          {!!need.tierReasons?.length && <> · <span className="mono" data-tier-reasons>{need.tierReasons.join(', ')}</span></>}
        </p>
      )}
      <p className="m-0 text-[13px] text-muted-foreground">Merging is yours, on GitHub.</p>
      {merge && <div className="min-w-0" data-merge-command><Cmd text={merge} /></div>}
    </ApprovalCard>
  )
}

/** The reviews this page sent on a request that left the review card (a fix round, a merge): kept above its card. */
function SentHistory({ itemKey, env }: { itemKey: string; env: CardEnv }) {
  const sent = useSentReviews(itemKey)
  if (!sent.length) return null
  return <div data-card="review-history"><ReviewHistory rows={historyRows(null, sent)} now={env.now} /></div>
}

/** A session's pull request or branch: the link, and the command to copy. */
function SessionCard({ need, env }: { need: Need; env: CardEnv }) {
  return (
    <ApprovalCard label={`${needLabel(need.kind)} ${need.key}`} heading={need.title ?? need.text} data-card={need.kind}
      aside={<Expiry at={need.expiresAt} now={env.now} />}
      footer={need.prUrl ? <GitHubLink url={need.prUrl} data-open-pr="">Open pull request</GitHubLink>
        : need.branchUrl ? <GitHubLink url={need.branchUrl} data-open-branch="">Open branch</GitHubLink> : null}>
      <div data-card-command><Cmd text={safeCommand(need.cmd, need.key)} /></div>
    </ApprovalCard>
  )
}

/** A failed run or a failed triage: why, the way on when the factory sends one, Retry and Cancel, and the command. */
function FailedCard({ need, env }: { need: Need; env: CardEnv }) {
  const triage = need.kind === 'failed-triage'
  const repo = useItemRepo()
  const retryWhy = why('retry', env.viewer, env.now, repo), cancelWhy = why('cancel', env.viewer, env.now, repo)
  // Once allowed, the controls stay when the sign-in ends, each with its reason, so a refusal is never lost with them.
  const held = !!retryWhy && !!cancelWhy
  const [was, setWas] = useState(!held)
  if (!held && !was) setWas(true)
  const gate = !was && retryWhy && cancelWhy && retryWhy.text === cancelWhy.text ? retryWhy : null
  return (
    <ApprovalCard label={`${needLabel(need.kind)} ${need.key}`} heading={headingOf(need)} data-card={need.kind}
      aside={need.prMerged ? <span className="rounded-md bg-ok-soft px-1.5 py-px text-xs text-ok" data-card-pr-merged>PR merged</span> : undefined}
      strip={{ tone: 'bad', label: triage ? 'Triage failed' : 'Run failed', text: need.reason ?? undefined }}
      footer={triage ? null : need.prUrl ? <GitHubLink url={need.prUrl} data-open-pr="">Open pull request</GitHubLink>
        : need.branchUrl ? <GitHubLink url={need.branchUrl} data-open-branch="">Open branch</GitHubLink> : null}>
      {need.noChange && (
        <div className="grid gap-0.5 text-[13px]" data-no-change>
          <span>{need.noChange.reason}</span>
          {need.noChange.next && <span className="text-muted-foreground">Next: <span className="mono">{need.noChange.next}</span></span>}
        </div>
      )}
      {triage && <p className="m-0 text-[13px] text-muted-foreground">Retry runs triage again.</p>}
      {/* Its pull request merged anyway: Cancel leads and clears it, Retry follows as a link. Else Retry leads. Both held
          back for the same reason (signed out, view only): one line says why, then both commands. */}
      <div className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-2" data-failed-actions={need.prMerged ? 'cancel-first' : 'retry-first'}>
        {gate ? (
          <>
            <div className="min-w-0 basis-full" data-act-gated>
              <WhyLine why={gate} command={need.prMerged ? [cancelCommand(need.key), retryCommand(need.key)] : [retryCommand(need.key), cancelCommand(need.key)]} />
            </div>
            {need.prMerged && <p className="m-0 text-[13px] text-muted-foreground" data-pr-merged>Its pull request merged anyway: cancel clears it.</p>}
          </>
        ) : need.prMerged ? (
          <>
            <CancelControl itemKey={need.key} viewer={env.viewer} now={env.now} detail={env.detail} onSent={env.onSent} onDone={env.onDone} onReload={env.onReload} primary />
            <RunControl action="retry" itemKey={need.key} viewer={env.viewer} now={env.now} detail={env.detail} onSent={env.onSent} onDone={env.onDone} link />
            <p className="m-0 self-center text-[13px] text-muted-foreground" data-pr-merged>Its pull request merged anyway: cancel clears it.</p>
          </>
        ) : (
          <>
            <RunControl action="retry" itemKey={need.key} viewer={env.viewer} now={env.now} detail={env.detail} onSent={env.onSent} onDone={env.onDone} primary label={triage ? 'Retry triage' : undefined} />
            <CancelControl itemKey={need.key} viewer={env.viewer} now={env.now} detail={env.detail} onSent={env.onSent} onDone={env.onDone} onReload={env.onReload} link />
          </>
        )}
      </div>
      <div data-card-command><Cmd text={safeCommand(need.cmd, need.key)} /></div>
    </ApprovalCard>
  )
}

/** A blocked run, or one waiting for a level its person no longer holds: what holds it, and Stop. */
function BlockedCard({ need, env }: { need: Need; env: CardEnv }) {
  const blocked = need.kind === 'blocked'
  const strip: CardStrip = blocked
    ? { tone: 'warn', label: 'Blocked', text: need.blocker ? <><span className="mono">{need.blocker.kind}</span>{need.blocker.reason ? `: ${need.blocker.reason}` : ''}</> : undefined }
    : { tone: 'warn', label: 'Waiting for a level', text: need.levelNeeded ? `Needs ${need.levelNeeded} level` : undefined }
  return (
    <ApprovalCard label={`${needLabel(need.kind)} ${need.key}`} heading={headingOf(need)} data-card={need.kind}
      aside={<Expiry at={need.expiresAt} now={env.now} />} strip={strip}>
      <p className="m-0 text-[13px] text-muted-foreground" data-ends-by-expiry>
        {blocked ? 'It ends when you stop it, or when it expires.' : 'It goes on once a person with that level accepts it, or ends when it expires.'}
      </p>
      <RunControl action="kill" itemKey={need.key} viewer={env.viewer} now={env.now} detail={env.detail} onSent={env.onSent} onDone={env.onDone} primary={blocked} />
    </ApprovalCard>
  )
}

/** The factory's six steps (PROGRESS_STEPS), in words. */
const STEPS: readonly [string, string][] = [['understand', 'Understand'], ['plan', 'Plan'], ['build', 'Build'], ['check', 'Check'], ['ready', 'Ready'], ['live', 'Live']]

/** A request the factory works on: its step of six and percentage (thinking-state), and Stop while a run is active. */
function WorkingCard({ item, env }: { item: Item; env: CardEnv }) {
  const step = item.progress?.step
  const current = step ? STEPS.findIndex(([id]) => id === step) : -1
  const run = item.run && ACTIVE_RUN.has(item.run)
  // It waits on a person but has no needs-you row (one not read yet, or none): where it stands comes first, so Stop is
  // never the only thing offered; Stop stays for a run that is going (PRD 4.5, working item).
  const onPerson = item.plain?.who === 'owner' || item.plain?.who === 'requester'
  return (
    <ApprovalCard label={`Working ${item.key}`} data-card="working">
      <ThinkingState heading={item.plain?.text ?? (current >= 0 ? `Step ${current + 1} of 6` : 'In progress')} steps={STEPS.map(([, w]) => w)}
        current={current} percent={item.progress?.percent ?? null} active={item.run === 'running'} />
      {onPerson && <div data-card-command><Cmd text={statusCommand(item.key)} /></div>}
      {run ? <RunControl action="kill" itemKey={item.key} viewer={env.viewer} now={env.now} detail={env.detail} onSent={env.onSent} onDone={env.onDone} />
        : !onPerson && <p className="m-0 text-[13px] text-muted-foreground">Nothing needed from you right now.</p>}
    </ApprovalCard>
  )
}

/** The outcomes the lapsed card knows; a state outside them gets the card for an unknown request. */
const LAPSES: readonly string[] = ['merged', 'cancelled', 'expired', 'taken-back', 'failed'] satisfies readonly Lapse[]
const isLapse = (s: unknown): s is Lapse => typeof s === 'string' && LAPSES.includes(s)

/** A finished request from `history`: what became of it, its pull request or the request that took it back. */
function HistoryCard({ row, env }: { row: HistoryRow; env: CardEnv }) {
  if (!isLapse(row.state)) return <UnknownCard need={null} itemKey={row.key} />
  const lapse: Lapse = row.state
  const by = row.takenBackBy && ITEM_KEY.test(row.takenBackBy) ? row.takenBackBy : null
  return (
    <div data-card="history">
      <ApprovalExpired lapse={lapse} why={row.state === 'cancelled' ? row.reason ?? undefined : undefined}
        footer={row.prUrl ? <GitHubLink url={row.prUrl} data-open-pr="">Open pull request</GitHubLink> : null}>
        {row.state === 'taken-back' && by ? <TakenBackText text={`Taken back by ${by}`} by={by} app={env.app ?? null} />
          : row.state === 'expired' ? 'expired' : row.title ?? <span className="italic">Untitled</span>}
      </ApprovalExpired>
    </div>
  )
}

/**
 * A finished request with no `history` row (an older factory's `status.merged`, or a row not loaded): its state, its
 * title and its pull request.
 */
function EndedCard({ item, state, env }: { item: Item; state: Lapse; env: CardEnv }) {
  const by = item.takenBackBy && ITEM_KEY.test(item.takenBackBy) ? item.takenBackBy : null
  const untitled = !item.title?.trim() || item.title === '(no title)'
  return (
    <div data-card="ended">
      <ApprovalExpired lapse={by ? 'taken-back' : state}
        footer={item.prUrl ? <GitHubLink url={item.prUrl} data-open-pr="">Open pull request</GitHubLink> : null}>
        {by ? <TakenBackText text={`Taken back by ${by}`} by={by} app={env.app ?? null} /> : untitled ? <span className="italic">Untitled</span> : item.title}
      </ApprovalExpired>
    </div>
  )
}

/** A kind the console does not know: its text and where it stands. */
function UnknownCard({ need, itemKey }: { need: Need | null; itemKey: string }) {
  return (
    <ApprovalCard label={`Request ${itemKey}`} data-card="unknown">
      {need && <p className="m-0 text-[13px]">{need.text}</p>}
      <div data-card-command><Cmd text={statusCommand(itemKey)} /></div>
    </ApprovalCard>
  )
}

/** The kinds whose card has an action signing in allows (Decide or Act in PRD 4.5). */
const GATED: ReadonlySet<string> = new Set(['brief', 'raised', 'question', 'failed-run', 'failed-triage', 'blocked', 'level-wait'])

/** The item states that end a request (the outcome card's). */
const ENDED: ReadonlySet<string> = new Set<Lapse>(['merged', 'cancelled', 'failed'])

/** One need's card, by its kind. */
export function NeedCard({ need, env }: { need: Need; env: CardEnv }) {
  switch (need.kind) {
    case 'brief': case 'raised': return <BriefCard need={need} env={env} />
    case 'question': return <QuestionCardShell need={need} env={env} />
    case 'run-pr': return <RunPrCard need={need} env={env} />
    case 'session-pr': case 'session-review': case 'session-branch': return <SessionCard need={need} env={env} />
    case 'failed-run': case 'failed-triage': return <FailedCard need={need} env={env} />
    case 'blocked': case 'level-wait': return <BlockedCard need={need} env={env} />
    case 'budget': return null
    default: return <UnknownCard need={need} itemKey={need.key} />
  }
}

/** One line that says an action went through. */
export const Said = ({ text, ref }: { text: string; ref?: Ref<HTMLParagraphElement> }) => (
  <p ref={ref} role="status" className="m-0 flex items-center gap-2 rounded-md bg-ok-soft px-3 py-2.5 text-[14px] font-medium text-ok" data-said>
    <CheckIcon className="size-4 shrink-0" aria-hidden="true" />{text}
  </p>
)

/**
 * The pane's action cards for one request: one card per needs-you row, in the order the list shows them; with none, a
 * working request's progress, a finished request's outcome, or the command to read where it stands. Signed out on this
 * computer, a Sign in button leads.
 */
export function ActionCards({ itemKey, needs, item, history, env: given }: {
  itemKey: string; needs: readonly Need[]; item: Item | null; history: HistoryRow | null; env: CardEnv
}) {
  const decide = useContext(DecideContext)
  const repoOf = useAppRepo()
  const [said, setSaid] = useState<string | null>(null)
  const line = useRef<HTMLParagraphElement>(null)
  // The card it was sent from shrinks or goes, so on a phone the page may be scrolled past this line.
  useEffect(() => { if (said) line.current?.scrollIntoView?.({ block: 'center' }) }, [said])
  const env: CardEnv = { ...given, onDone: text => { setSaid(text); given.onDone?.(text) } }
  const ordered = cardOrder(needs)
  // The item's app repo, for a GitHub role check on its actions (only once the factory sends roles).
  const repo = cardsRepo(needs, item, repoOf)
  let cards: ReactNode
  // Keyed by the row's identity, so a row that goes away never remounts (and empties) the cards after it.
  if (ordered.length) cards = ordered.map(n => <NeedCard key={needIdentity(n)} need={n} env={env} />)
  else if (history) cards = <HistoryCard row={history} env={env} />
  else if (item && ENDED.has(item.state)) cards = <EndedCard item={item} state={item.state as Lapse} env={env} />
  else if (item?.state) cards = <WorkingCard item={item} env={env} />
  else if (ITEM_KEY.test(itemKey)) cards = <UnknownCard need={null} itemKey={itemKey} />
  else cards = null
  if (!cards) return null
  // Signing in unlocks something only on a card with a decision or a run control (PRD 4.5): never on a pull request,
  // a session or a finished request, whose actions are GitHub's or a command.
  const gated = ordered.length ? ordered.some(n => GATED.has(n.kind))
    : !history && !!item && !ENDED.has(item.state) && !!item.run && ACTIVE_RUN.has(item.run)
  return (
    <ItemRepoContext value={repo}><div className="grid gap-3" data-cards>
      {said && <Said ref={line} text={said} />}
      {/* A sign-in waiting for GitHub shows its code in the page's banner only, never in a card. */}
      {gated && env.viewer.kind === 'signed-out' && decide?.session && !decide.flow?.code && (
        <div className="grid gap-1.5" data-sign-in-cta>
          <SignIn session={decide.session} fetcher={decide.fetcher} onChange={decide.reload} flow={decide.flow} buttonOnly again={decide.ended} />
        </div>
      )}
      {/* Below 1024 px the open item hides the list and its banner, so why, and the way on, are said here. */}
      {env.viewer.kind === 'remote' && env.viewer.notOwner && decide?.session && (
        <div className="grid gap-2 text-[13px] lg:hidden" data-not-owner-card>
          <p className="m-0">Only the factory&apos;s owner can decide.</p>
          <SignIn session={decide.session} fetcher={decide.fetcher} onChange={decide.reload} flow={decide.flow} other />
        </div>
      )}
      {!ordered.some(n => n.kind === 'run-pr') && <SentHistory itemKey={itemKey} env={env} />}
      {cards}
      {env.viewer.kind !== 'remote' && decide?.session?.decide === 'signed-in' && (
        <div data-signed-in-line><SignIn session={decide.session} fetcher={decide.fetcher} onChange={decide.reload} flow={decide.flow} /></div>
      )}
    </div></ItemRepoContext>
  )
}
