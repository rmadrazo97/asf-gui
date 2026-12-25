// The Inbox's review card (spec SA/RV §5.4, the approved rv mock): on a run's pull request, Approve and Request changes
// are real GitHub reviews by the signed-in person. The factory's `reviewCard {key}` drives the two buttons, the line
// under the verb, the reason a button is held back, the history and four panels: `signin` (allow reviews from the
// console, once: one trip to GitHub and back per review), `confirm` (approve this head), `note` (request changes, never
// cut) and `moved` (the head moved, nothing sent). The browser never holds a token: the console server asks GitHub,
// keeps the review token for this one review and revokes it after the send. Pure rules: src/review.ts.
import { CheckIcon, CircleHelpIcon, ExternalLinkIcon, LoaderCircleIcon, LockIcon, PencilIcon, RefreshCwIcon } from 'lucide-react'
import { useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useItemRepo } from '../../access.ts'
import { DecideContext } from '../../decide.ts'
import type { Need } from '../../data.ts'
import { cn } from '../../lib/utils.ts'
import { EXTERNAL_REL, githubHref } from '../../links.ts'
import { ago } from '../../live.ts'
import {
  afterApprove, afterChanges, afterSent, consumeAsk, dropAsk, failureWords, headMoved, historyRows, NOTE_MAX, peekAsk, recordSent,
  REMOTE_REVIEW, REMOTE_WORDS, reviewLine, reviewReturn, ruleWords, saveAsk, shortSha, startReview, submitReview,
  type HistoryRow, type ReviewAct, type ReviewFailure,
} from '../../review.ts'
import type { ReviewCard } from '../../reviewApi.ts'
import type { Fetch } from '../../useItemDetail.ts'
import { GitHubMark } from '../GitHubMark.tsx'
import { Button } from '../ui/button.tsx'
import type { CardEnv } from './ActionCard.tsx'
import { RemoteLimits } from '../../remote.ts'
import { fetchOf, useSentReviews } from './useReviewCard.ts'

/** How the browser goes to GitHub (a test replaces it). */
export interface ReviewNav { go: (url: string) => void }
const BROWSER_NAV: ReviewNav = { go: url => { (globalThis as { location?: { assign: (u: string) => void } }).location?.assign(url) } }

const TAG: Record<'ok' | 'warn' | 'mute', string> = {
  ok: 'bg-ok text-card', warn: 'bg-warn text-card', mute: 'bg-muted text-muted-foreground',
}
/** A filled dark button (the mock's), its ink named with `!` past the page's button reset. */
const DARK = 'border-0 bg-foreground text-background! hover:bg-foreground/90'
const LINK = 'text-[13px] text-muted-foreground underline underline-offset-4 hover:text-foreground cursor-pointer bg-transparent border-0 p-0'

/** "Open PR #12 ↗", or the words as text when the address is not GitHub's. */
function OpenPr({ card }: { card: ReviewCard }) {
  const href = githubHref(card.pr.url)
  const words = `Open PR #${card.pr.number}`
  if (!href) return <span className="text-[13px] text-muted-foreground">{words}</span>
  return (
    <a href={href} target="_blank" rel={EXTERNAL_REL} className="inline-flex items-center gap-1 text-[13px] text-muted-foreground underline underline-offset-4 hover:text-foreground" data-open-pr="">
      {words}<ExternalLinkIcon className="size-3" aria-hidden="true" />
    </a>
  )
}

/** The reviews on the pull request, oldest first, each with its note and, for one sent from here, what became of it. */
export function ReviewHistory({ rows, now }: { rows: readonly HistoryRow[]; now: number }) {
  if (!rows.length) return null
  return (
    <div className="grid gap-2" data-review-history>
      {rows.map(r => {
        const approved = r.state === 'approved'
        const href = githubHref(r.url)
        return (
          <div key={r.reviewId} className={cn('flex min-w-0 items-start gap-2.5 rounded-[10px] border border-solid px-3 py-2 text-[13px]',
            approved ? 'border-ok/30 bg-ok-soft text-ok' : 'border-warn/30 bg-warn-soft text-warn')} data-review-row={approved ? 'approved' : 'changes'}>
            <span className={cn('mt-px grid size-5 shrink-0 place-items-center rounded-full text-card', approved ? 'bg-ok' : 'bg-warn')} aria-hidden="true">
              {approved ? <CheckIcon className="size-3" strokeWidth={3} /> : <PencilIcon className="size-3" strokeWidth={2.4} />}
            </span>
            <div className="grid min-w-0 flex-1 gap-1 leading-[1.45]">
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <b className="font-semibold">{approved ? 'Approved' : 'Changes requested'} by <span className="mono">@{r.login ?? 'someone'}</span> on GitHub</b>
                <span className="opacity-75"> · {ago(r.at, now)} · head <span className="mono">{shortSha(r.headSha)}</span>{r.onHead ? '' : ', an older one'}</span>{' '}
                {href && <a href={href} target="_blank" rel={EXTERNAL_REL} className="inline-flex items-center gap-0.5 text-[12.5px] text-inherit underline underline-offset-4" data-review-link>View review<ExternalLinkIcon className="size-3" aria-hidden="true" /></a>}
              </div>
              {r.note && (
                <blockquote className="m-0 mt-0.5 whitespace-pre-wrap rounded-r-md border-0 border-l-[3px] border-solid border-warn bg-card px-2.5 py-1.5 text-[12.5px] text-foreground [overflow-wrap:anywhere]" data-review-note>
                  {r.note}
                </blockquote>
              )}
              {r.after && <div className="text-[12.5px] opacity-90" data-review-after>{r.after}</div>}
            </div>
          </div>
        )
      })}
    </div>
  )
}

type Step = 'signin' | 'confirm' | 'note' | 'moved' | null

/** A panel under the buttons (the mock's rv17): a title, the words and its actions. */
function Panel({ tone = 'plain', title, children, actions, ...data }: {
  tone?: 'plain' | 'sign' | 'err'; title: ReactNode; children?: ReactNode; actions: ReactNode
} & Record<`data-${string}`, string>) {
  return (
    <div className={cn('grid gap-1.5 rounded-xl border border-solid px-3.5 py-3 text-[13px]',
      tone === 'sign' ? 'border-accent-foreground/10 bg-accent' : tone === 'err' ? 'border-bad/30 bg-bad-soft' : 'border-border bg-muted/50')} {...data}>
      <b className={cn('flex items-center gap-2 text-[14px] font-semibold', tone === 'err' && 'text-bad')}>{title}</b>
      {children}
      <div className="mt-1.5 flex flex-wrap items-center gap-3 max-[760px]:[&>button]:min-h-11 max-[760px]:[&>button]:flex-[1_1_auto]">{actions}</div>
    </div>
  )
}

/**
 * The run pull request's card with reviews from the console: the line, Approve and Request changes with the pull request
 * link, why one is held back (or as whom it is sent), a refusal, the open panel and the history.
 */
export function ReviewRunPr({ need, env, card, reload, nav = BROWSER_NAV }: {
  need: Need; env: CardEnv; card: ReviewCard; reload: () => Promise<void>; nav?: ReviewNav
}) {
  const decide = useContext(DecideContext)
  const f: Fetch = decide?.fetcher ?? fetchOf
  const repo = useItemRepo()
  const v = env.viewer
  const login = v.kind === 'signed-in' ? v.login : null
  // Back from GitHub, the ask kept before the trip goes on: approve asks once more (confirm); a request for changes was
  // already confirmed with its note, so it is sent (below). A head that moved meanwhile: nothing is sent.
  const [ask] = useState(() => peekAsk(need.key))
  const askMoved = !!ask && ask.headSha !== card.headSha
  const [step, setStep] = useState<Step>(() => !ask ? null : askMoved ? 'moved' : ask.act === 'approve' ? 'confirm' : 'note')
  const [act, setAct] = useState<ReviewAct>(ask?.act ?? 'approve')
  const [note, setNote] = useState(ask?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [moved, setMoved] = useState<string | null>(askMoved ? card.headSha : null)
  // The head a panel was opened on (or the trip to GitHub asked about): what is shown and sent while it is open. A card
  // read meanwhile with another head means the pull request moved: the moved panel, nothing sent.
  const [pin, setPin] = useState<string | null>(ask?.headSha ?? null)
  const head = pin ?? card.headSha
  // The kept ask is taken out and acted on once per card, even when an effect runs twice.
  const taken = useRef(false)
  const mine = useSentReviews(need.key)
  const noteId = useId()

  // The console server takes no review on the remote address, whoever is signed in there: the pull request link only.
  const remote = useContext(RemoteLimits)
  // In front of whatever the factory says: a view-only remote page, then acting off here, then the factory's rule.
  const held = (a: ReviewAct): string | null => {
    if (v.kind === 'remote') return REMOTE_WORDS
    if (v.kind === 'off') return v.reason
    if (v.kind === 'signed-out') return ruleWords('sign-in-again', repo)
    const rule = card.can[a]
    return rule ? ruleWords(rule, repo) : null
  }
  const approveWhy = held('approve'), changesWhy = held('requestChanges')
  const doorOff = v.kind !== 'remote' && card.can.approve === 'door-off' && card.can.requestChanges === 'door-off'

  const fail = useCallback((r: ReviewFailure, a: ReviewAct) => {
    if (headMoved(r)) {
      setStep('moved')
      setMoved(r.headSha ?? null)
      setError(null)
      void reload()
      return
    }
    if (r.code === 'review-sign-in') { setAct(a); setStep('signin') }
    setError(failureWords(r, repo))
    if (r.code === 'review-timeout') void reload()
  }, [reload, repo])

  const submit = useCallback(async (a: ReviewAct, head: string, text: string | null) => {
    setBusy(true)
    setError(null)
    const r = await submitReview(f, { key: need.key, act: a, headSha: head, ...(a === 'requestChanges' && text !== null ? { note: text.trim() } : {}) })
    setBusy(false)
    if (!r.ok) {
      fail(r, a)
      return
    }
    recordSent({
      key: need.key, reviewId: r.sent.reviewId, state: r.sent.state, login, headSha: r.sent.headSha, url: r.sent.url,
      at: new Date(env.now).toISOString(), after: afterSent(r.sent, card.ifChanges.thenNeedsPerson),
      ...(a === 'requestChanges' && text ? { note: text.trim() } : {}),
    })
    setStep(null)
    setPin(null)
    setNote('')
    await Promise.all([env.onSent(), reload()])
  }, [f, need.key, fail, login, env, card.ifChanges.thenNeedsPerson, reload])

  // It waits for the viewer (so the history names who sent it); not signed in by then, the note stays to send again.
  const viewerKnown = v.kind !== 'checking'
  const signedIn = v.kind === 'signed-in'
  useEffect(() => {
    if (!ask || taken.current || !viewerKnown) return
    taken.current = true
    consumeAsk()
    if (ask.act !== 'requestChanges' || askMoved) return
    // Sent once the card is painted (the send shows its spinner then), never from inside this effect's run.
    void Promise.resolve().then(() => signedIn ? submit('requestChanges', ask.headSha, ask.note ?? '') : undefined)
  }, [ask, askMoved, submit, viewerKnown, signedIn])

  const open = (a: ReviewAct) => {
    if (held(a)) return
    setError(null)
    setAct(a)
    setPin(card.headSha)
    setStep(a === 'approve' ? 'signin' : 'note')
  }
  const cancel = () => { setStep(null); setPin(null); setError(null) }
  // Back from GitHub by the browser's Back button restores this page from its cache, mid-trip: the buttons are usable
  // again and the ask kept for the trip goes (the panel stays as it was, to continue or cancel).
  useEffect(() => {
    type Shown = (e: { persisted?: boolean }) => void
    const w = globalThis as { addEventListener?: (t: string, f: Shown) => void; removeEventListener?: (t: string, f: Shown) => void }
    if (!w.addEventListener) return
    const shown: Shown = e => { if (e.persisted) { setBusy(false); dropAsk() } }
    w.addEventListener('pageshow', shown)
    return () => w.removeEventListener?.('pageshow', shown)
  }, [])
  const toGitHub = async () => {
    setBusy(true)
    setError(null)
    const t = act === 'requestChanges' ? note : undefined
    saveAsk({ key: need.key, act, headSha: head, ...(t !== undefined ? { note: t } : {}) })
    const r = await startReview(f, { key: need.key, act, headSha: head, returnTo: reviewReturn() })
    if (r.ok) {
      nav.go(r.url)
      return
    }
    // Not going to GitHub: the kept ask goes too.
    dropAsk()
    setBusy(false)
    fail(r, act)
  }

  const line = reviewLine(card)
  const spin = busy ? <LoaderCircleIcon className="size-3.5 animate-spin" aria-hidden="true" /> : null
  const as = login ? ` as @${login}` : ''
  const trimmed = note.trim().length
  const n = note.length
  const long = trimmed > NOTE_MAX
  const rows = historyRows(card, mine)

  const shown: Step = step && step !== 'moved' && pin !== null && card.headSha !== pin ? 'moved' : step
  let panel: ReactNode = null
  if (shown === 'signin') {
    panel = (
      <Panel tone="sign" key="signin" data-review-panel="signin" title={<><GitHubMark size={16} /> Allow reviews from the console, once</>}
        actions={<>
          <Button size="sm" className={DARK} onClick={() => void toGitHub()} disabled={busy} data-review-continue>{spin ?? <GitHubMark size={14} />} Continue on GitHub</Button>
          <button type="button" className={LINK} onClick={cancel} data-review-cancel>Cancel</button>
        </>}>
        <p className="m-0 leading-normal">A review is your act on GitHub, so it is sent as <b className="mono">@{login ?? 'you'}</b>. GitHub opens, asks you once to allow <b>Factory reviews</b>, and sends you straight back.</p>
        <ul className="m-0 grid list-disc gap-0.5 pl-[18px] text-[12.5px] text-muted-foreground">
          <li>It can only review pull requests on the app repos it is installed on.</li>
          <li>The console uses it for this one review, then revokes it.</li>
          <li>Nothing is typed and nothing is stored.</li>
        </ul>
      </Panel>
    )
  } else if (shown === 'confirm') {
    panel = (
      <Panel key="confirm" data-review-panel="confirm" title={<>Approve head <span className="mono">{shortSha(head)}</span> on GitHub?</>}
        actions={<>
          <Button size="sm" className={DARK} onClick={() => void submit('approve', head, null)} disabled={busy} data-review-send="approve">
            {spin ?? <CheckIcon className="size-3.5" aria-hidden="true" />} Approve{as}
          </Button>
          <button type="button" className={LINK} onClick={cancel} disabled={busy} data-review-cancel>Cancel</button>
        </>}>
        <p className="m-0 leading-normal text-muted-foreground">{afterApprove(card.ifApprove)}</p>
      </Panel>
    )
  } else if (shown === 'note') {
    panel = (
      <Panel key="note" data-review-panel="note" title={<>Request changes on head <span className="mono">{shortSha(head)}</span></>}
        actions={<>
          <Button size="sm" className={DARK} onClick={() => { setError(null); setStep('signin') }} disabled={!trimmed || long || busy} data-review-send="requestChanges">
            {spin}Request changes{as}
          </Button>
          <button type="button" className={LINK} onClick={cancel} disabled={busy} data-review-cancel>Cancel</button>
        </>}>
        <label htmlFor={noteId} className="mt-1 block text-[12.5px] font-semibold">What should change?</label>
        <textarea id={noteId} rows={4} value={note} onChange={e => setNote(e.target.value)} placeholder="Say what to change. The fix agent reads this note."
          className="box-border min-h-[92px] w-full resize-y rounded-[10px] border border-solid border-border bg-card px-[11px] py-[9px] font-[inherit] text-[13.5px] text-foreground focus:border-transparent focus:outline-2 focus:outline-ring"
          aria-describedby={`${noteId}-n`} data-review-note-input />
        <div className="flex justify-between gap-2.5 text-xs max-[760px]:flex-col max-[760px]:gap-0.5">
          <span className="text-muted-foreground">Goes on the pull request as your review comment.</span>
          <span id={`${noteId}-n`} className={cn('whitespace-nowrap', long ? 'font-semibold text-bad' : 'text-faint')} data-review-count>
            {long ? `${n} of ${NOTE_MAX}: too long. Shorten it; it is not cut.` : `${n} / ${NOTE_MAX}`}
          </span>
        </div>
        <p className="m-0 mt-1.5 flex items-start gap-[7px] text-[13px] text-foreground" data-review-next>
          <RefreshCwIcon className="mt-[3px] size-3.5 shrink-0" aria-hidden="true" />
          <span>{afterChanges(card.ifChanges)}</span>
        </p>
      </Panel>
    )
  } else if (shown === 'moved') {
    // The newer head when it is known: the refusal's, else the card's once read again (never the one looked at).
    const looked = pin ?? ask?.headSha ?? null
    const newer = [moved, card.headSha].find(h => h && h !== looked) ?? null
    panel = (
      <Panel tone="err" key="moved" data-review-panel="moved" title={<><CircleHelpIcon className="size-4" aria-hidden="true" /> Not sent: the pull request moved</>}
        actions={<Button size="sm" variant="outline" onClick={() => { setStep(null); setMoved(null); setPin(null); void reload(); void env.onReload() }} data-review-new-head>Show the new head</Button>}>
        <p className="m-0 leading-normal text-bad">
          {newer ? <>GitHub has a newer head, <span className="mono">{shortSha(newer)}</span>, than the one you looked at.</> : 'GitHub has a newer head than the one you looked at.'}
          {' '}Nothing was sent. Check the new head, then review again.
        </p>
      </Panel>
    )
  }

  return (
    <div className="grid min-w-0 gap-3" data-review-card={card.key}>
      <p className="m-0 min-w-0 text-[14px] leading-snug [overflow-wrap:anywhere]" data-review-line={line.tone}>
        <span className={cn('mr-2 inline-block rounded-md px-2 py-0.5 align-[1px] text-xs font-semibold', TAG[line.tone])} data-review-tag>{line.tag}</span>
        {line.lead}<span className="mono">{line.sha}</span>{line.tail}
      </p>
      {remote || doorOff ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2" data-review-acts={remote ? 'remote' : 'door-off'}>
          <span className="text-[13px] text-muted-foreground">{remote ? REMOTE_REVIEW : 'Decisions are off on the console. Review on GitHub.'}</span>
          <span className="flex-1" /><OpenPr card={card} />
        </div>
      ) : (
        <div className="flex min-w-0 flex-wrap items-center gap-2" data-review-acts>
          {card.mine !== 'approved-on-head' && <>
            <Button size="default" className={DARK} disabled={!!approveWhy || busy} aria-pressed={step && act === 'approve' ? true : undefined}
              aria-description={approveWhy ?? undefined} onClick={() => open('approve')} data-review-open="approve">
              <CheckIcon className="size-4" aria-hidden="true" /> Approve
            </Button>
            <Button size="default" variant="outline" disabled={!!changesWhy || busy} aria-pressed={step && act === 'requestChanges' ? true : undefined}
              aria-description={changesWhy ?? undefined} onClick={() => open('requestChanges')} data-review-open="requestChanges">
              Request changes
            </Button>
          </>}
          <span className="flex-1" /><OpenPr card={card} />
          {card.mine !== 'approved-on-head' && (approveWhy ?? changesWhy ? (
            <p className="m-0 flex basis-full items-center gap-1.5 text-[12.5px] font-medium text-warn" data-review-why>
              <LockIcon className="size-3.5 shrink-0" aria-hidden="true" /><span>{approveWhy ?? changesWhy}</span>
            </p>
          ) : (
            <p className="m-0 flex basis-full items-center gap-1.5 text-[12.5px] text-muted-foreground" data-review-as>
              <GitHubMark size={13} /><span>Sent to GitHub as a review{login ? <> by <b className="mono">@{login}</b></> : ''}.</span>
            </p>
          ))}
        </div>
      )}
      {error && <p className="m-0 text-[13px] text-bad [overflow-wrap:anywhere]" role="alert" data-review-error>{error}</p>}
      <ReviewHistory rows={rows} now={env.now} />
      {panel}
    </div>
  )
}
