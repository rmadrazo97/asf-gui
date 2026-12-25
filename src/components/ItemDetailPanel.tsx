import { ArrowLeftIcon, ArrowUpRightIcon, ChevronDownIcon, Maximize2Icon, Minimize2Icon, XIcon } from 'lucide-react'
import { useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { acceptCommand, adjustAnswerCommand, adjustNoteCommand, answerAllCommand, itemCommand, safeCommand } from '../commands.ts'
import { useAppLabel } from '../apps/label.ts'
import type { Item, Need, StepMark } from '../data.ts'
import { briefAssumptions, briefQuestions, expiryTag, needLabel, waitText, needSentence, runQuestions, stateSentence, toTimeline, waitOf } from '../inbox.ts'
import { ageText, ago, type ExplainState, type ItemDetail } from '../live.ts'
import { DecideContext } from '../decide.ts'
import { Cmd } from './CopyCommand.tsx'
import { DecisionPanel } from './DecisionPanel.tsx'
import { DiagramView } from './DiagramView.tsx'
import { EventTimeline } from './inbox/EventTimeline.tsx'
import { DeployLine } from './inbox/DeployLine.tsx'
import { readAt } from '../useLostAnswer.ts'
import { ItemMocks } from './inbox/ItemMocks.tsx'
import { markOf } from './inbox/look.ts'
import { BriefQuestionCard, QuestionCard } from './QuestionCard.tsx'
import { SignIn } from './SignIn.tsx'
import { StepTimeline } from './StepTimeline.tsx'
import { TakenBackText } from './TakenBackText.tsx'
import { Button } from './ui/button.tsx'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible.tsx'
import { Separator } from './ui/separator.tsx'

const s = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x : null)
const n = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="grid grid-cols-1 gap-2" aria-label={title}><h3 className="text-xs font-semibold uppercase tracking-wide text-faint">{title}</h3>{children}</section>
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-2 text-[13px]" data-field={label}>
      <span className="text-muted-foreground">{label}</span><span className="min-w-0 break-words">{children}</span>
    </div>
  )
}

const DOT: Record<StepMark, string> = { ok: 'ok', run: 'run', bad: 'bad', todo: '' }
/** A needs-you fact as words: "expires <time>" as the cards say it ("expires in 12 days"); any other fact as sent. */
function readableFact(f: string, now: number): string {
  const m = /^expires (\S+)$/.exec(f)
  return (m && expiryTag(m[1], now)?.text) || f
}
/** A request longer than this shows its first lines and a Show all in the Inbox pane. */
const LONG_INTENT = 280

export interface ItemDetailPanelProps {
  item: Item
  /** The needs-you row this panel was opened from, if any; its command is the one shown. */
  need?: Need | null
  detail: ItemDetail
  explain: ExplainState
  paused: boolean
  now: number
  onClose: () => void
  /** The panel spans the full content area (the split owner keeps this state). */
  expanded?: boolean
  /** Toggles `expanded`; without it the panel has no Expand button. */
  onExpand?: () => void
  /**
   * The Inbox's pane: its action cards after the steps and the request's events after them, and a Run details link.
   * `deciding`: a card shows the decision panel itself, so the read-only questions and accept sections are left out.
   * The cards hold the sign-in, so the panel's own "Decide here" section is left out too.
   */
  inbox?: { cards: ReactNode; runHref: string | null; deciding: boolean; done?: { label: string; tone: string } | null }
}

/** The pane's badge once nothing waits for a person. */
const GOING: Record<string, string> = { queued: 'Queued', running: 'Running' }

/** The right-hand panel for one item: description, details, diagram, step timeline, questions and the accept command. */
export function ItemDetailPanel({ item, need = null, detail, explain, paused, now, onClose, expanded = false, onExpand, inbox }: ItemDetailPanelProps) {
  const labelOf = useAppLabel()
  const ref = useRef<HTMLElement>(null)
  const id = useId()
  // Escape closes the panel only while focus is in it or on the page body, never while typing elsewhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A control inside the panel that used Escape itself (the cancel question) keeps the panel open.
      if (e.key !== 'Escape' || e.defaultPrevented) return
      const el = document.activeElement
      if (el instanceof HTMLElement && (el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return
      if (!el || el === document.body || el === document.documentElement || ref.current?.contains(el)) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  // A newly opened item takes focus into the panel, so Escape works right after a row click.
  useEffect(() => { ref.current?.focus({ preventScroll: true }) }, [item.key])
  // Deciding here: only inside the console's provider, and only when its server says so. Without it,
  // or when the session is off, the panel is the read-only one.
  const decide = useContext(DecideContext)
  useEffect(() => { decide?.load() }, [decide])
  const session = decide?.session ?? null
  const canSignIn = session?.decide === 'signed-out' || session?.decide === 'signed-in'
  const signedIn = session?.decide === 'signed-in'
  // Once signed in, the decision panel stays after the sign-in ends, locked, so what was typed is not lost.
  const [wasSignedIn, setWasSignedIn] = useState(signedIn)
  if (signedIn && !wasSignedIn) setWasSignedIn(true)
  const ended = wasSignedIn && !signedIn

  const data = detail.state === 'ok' ? detail.data : null
  const run = data?.run ?? null
  const brief = data?.brief ?? null
  const state = s(data?.item?.state) ?? item.state
  const wait = waitOf({ state, wait: data ? s(run?.waitKind) : item.wait, pr: null, run: data ? s(run?.state) : item.run }, brief)
  const pr = n(run?.prNumber) ?? item.pr
  const prUrl = s(run?.prUrl) ?? item.prUrl ?? null
  const reason = s(run?.reason) ?? item.reason ?? null
  const title = s(brief?.title) ?? (item.title && item.title !== '(no title)' ? item.title : item.key)
  const intent = s(brief?.intent)
  const phases = data ? toTimeline(data.events, data.step, run, now) : null
  const asked = data && wait === 'answer' ? runQuestions(run) : []
  const inBrief = data && wait === 'accept' ? briefQuestions(brief) : []
  const assumed = briefAssumptions(brief)
  // The service takes answers with a first accept only, and a note on a draft only.
  const adjustShown = state === 'triaged' && brief?.status === 'draft'
  const pending = detail.state === 'loading'
  // The plan's "Done when" list, shown read-only beside the assumptions while the brief waits for an accept.
  const acceptance = wait === 'accept' && Array.isArray(brief?.acceptance) ? brief.acceptance.filter((a): a is string => typeof a === 'string' && !!a.trim()) : []
  // The pane's request: in full, or its first lines with a Show all when it is long.
  const [whole, setWhole] = useState(false)
  const long = (intent?.length ?? 0) > LONG_INTENT
  // A failed triage never ran: the line says so, not "Run failed".
  const sentence = need?.kind === 'failed-triage' ? 'Triage failed and needs your attention' : state ? stateSentence({ state, wait, pr }, paused) : need ? needSentence(need) : ''
  // The last good read stays on screen after a failed one, marked out of date with its age.
  const stale = detail.state === 'ok' && detail.stale === true
  const staleAt = detail.state === 'ok' ? detail.at : undefined
  // The exact command for this row: the needs-you row's own, else the item's next step.
  const answerAll = asked.length ? answerAllCommand(item.key, asked.map(q => q.n)) : null
  const command = need ? safeCommand(need.cmd, need.key) : answerAll ?? itemCommand(item.key, wait)
  // Already on screen with a Copy button: the accept command, or the one command that answers every question.
  const acceptShown = wait === 'accept' && command === acceptCommand(item.key)
  const answerShown = answerAll !== null && command === answerAll
  // In the Inbox, a card that decides here replaces the read-only questions and accept sections; the command stays.
  const readOnly = !inbox?.deciding
  const commandShown = readOnly && (acceptShown || answerShown)
  // An agent-raised item whose title and plan are not on this page; a card that decides here shows the plan, or that there is none.
  const hidden = need?.kind === 'raised' && !need.title && !brief && readOnly
  // The item's own read can land before needs-you drops the row: an accepted brief no longer says "Brief to accept".
  const moved = need?.kind === 'brief' && !!data && !!state && state !== 'triaged' && wait !== 'accept'
  const runState = s(run?.state) ?? item.run

  const header = (
        <header className="grid gap-1.5">
          <div className="flex items-center gap-2">
            {inbox && (
              <Button variant="ghost" size="sm" className="inbox-back -ml-2" onClick={onClose} data-pane-back>
                <ArrowLeftIcon aria-hidden="true" />Back
              </Button>
            )}
            <span className="tag">{item.key}</span>
            {inbox && item.app && <span className="text-xs text-muted-foreground" data-pane-app>{labelOf(item.app)}</span>}
            <span className="text-xs text-muted-foreground">{item.takenBackBy && item.plain ? <TakenBackText text={item.plain.text} by={item.takenBackBy} /> : state ? stateSentence({ state, wait, pr }, paused) : need ? needSentence(need) : ''}</span>
            {inbox?.runHref && (
              <a href={inbox.runHref} className={`ml-auto inline-flex items-center gap-1 text-xs text-primary underline-offset-4 hover:underline`} data-run-details>
                Run details<ArrowUpRightIcon className="size-3" aria-hidden="true" />
              </a>
            )}
            {onExpand && (
              <Button variant="ghost" size="icon" className={inbox?.runHref ? undefined : 'ml-auto'} onClick={onExpand} aria-label={expanded ? 'Collapse panel' : 'Expand panel'}
                aria-expanded={expanded} aria-controls={id} title={expanded ? 'Collapse panel' : 'Expand panel'} data-panel-expand>
                {expanded ? <Minimize2Icon aria-hidden="true" /> : <Maximize2Icon aria-hidden="true" />}
              </Button>
            )}
            <Button variant="ghost" size="icon" className={onExpand || inbox?.runHref ? undefined : 'ml-auto'} onClick={onClose} aria-label="Close"><XIcon /></Button>
          </div>
          <h2 className="text-base font-semibold leading-snug">{title}</h2>
          {stale && <p className="text-xs text-muted-foreground" data-detail-stale>
            <span className="stale">{`Out of date${staleAt === undefined ? '' : ` · Last updated ${ageText(Math.max(0, now - staleAt))} ago`}`}</span>
          </p>}
          <p className="line-clamp-2 text-[13px] text-muted-foreground" data-description>
            {pending ? 'Loading…' : intent ?? 'Description unavailable'}
          </p>
        </header>
  )

  return (
    <aside ref={ref} id={id} tabIndex={-1} className="inbox-panel wrap-anywhere outline-none grid grid-cols-1 content-start gap-4 rounded-[var(--r)] border border-border bg-card p-4" aria-label={`${item.key} details`} data-panel={item.key} data-panel-need={need?.kind} data-expanded={onExpand ? String(expanded) : undefined}>
      {inbox ? (
        // The Inbox's pane (the mock): a bar with the title, what it is, Run details and close; then the key, app and state.
        <header className="ix-ph grid gap-1.5" data-pane-head>
          <div className="flex min-w-0 items-center gap-2.5">
            <Button variant="ghost" size="sm" className="inbox-back -ml-2" onClick={onClose} data-pane-back>
              <ArrowLeftIcon aria-hidden="true" />Back
            </Button>
            <span className="ix-sq" aria-hidden="true" />
            <h2 className="min-w-0 truncate text-[15px] font-semibold leading-snug" title={title}>{title}</h2>
            {need && !moved ? <span className="ix-kd shrink-0" data-tone={markOf({ need, item: null, history: null }, 'needs').tone} data-pane-kind>{needLabel(need.kind)}</span>
              : inbox.done ? <span className="ix-kd shrink-0" data-tone={inbox.done.tone} data-pane-kind>{inbox.done.label}</span>
                : state && GOING[state] && <span className="ix-kd shrink-0" data-tone="q" data-pane-kind>{GOING[state]}</span>}
            <span className="flex-1" />
            {inbox.runHref && (
              <a href={inbox.runHref} className="ix-btn ix-btn-sm" data-run-details>Run details<ArrowUpRightIcon aria-hidden="true" /></a>
            )}
            {onExpand && (
              <Button variant="ghost" size="icon" onClick={onExpand} aria-label={expanded ? 'Collapse panel' : 'Expand panel'}
                aria-expanded={expanded} aria-controls={id} title={expanded ? 'Collapse panel' : 'Expand panel'} data-panel-expand>
                {expanded ? <Minimize2Icon aria-hidden="true" /> : <Maximize2Icon aria-hidden="true" />}
              </Button>
            )}
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close"><XIcon /></Button>
          </div>
        </header>
      ) : header}
      {inbox && (
        <div className="ix-pask grid gap-1.5">
          <div className="ix-ask-bubble">
            <p className={`m-0 whitespace-pre-wrap text-[14px] ${long && !whole ? 'line-clamp-4' : ''}`} data-description>{pending ? 'Loading…' : intent ?? 'Description unavailable'}</p>
            {!pending && long && (
              <button type="button" className="ix-more-link" onClick={() => setWhole(w => !w)} aria-expanded={whole} data-description-toggle>{whole ? 'Show less' : 'Show all'}</button>
            )}
          </div>
          <p className="ix-asktime text-xs text-faint" data-pane-line>
            <span className="mono">{item.key}</span>
            {item.app && <> · <span data-pane-app>{labelOf(item.app)}</span></>}
            {' · '}{item.takenBackBy && item.plain ? <TakenBackText text={item.plain.text} by={item.takenBackBy} /> : sentence}
          </p>
          {stale && <p className="text-xs text-muted-foreground" data-detail-stale>
            <span className="stale">{`Out of date${staleAt === undefined ? '' : ` · Last updated ${ageText(Math.max(0, now - staleAt))} ago`}`}</span>
          </p>}
        </div>
      )}

      {/* A merged item: the factory's read of the check named `deploy` on its merge commit; nothing when not sent. */}
      <DeployLine deploy={data?.deploy} app={s(data?.item?.app) ?? item.app ?? null} />

      <Collapsible>
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" className="group -ml-2" data-details-toggle>
            <span className="text-[13px] text-muted-foreground">Details</span> <ChevronDownIcon className="transition-transform group-data-[state=open]:rotate-180" />
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-2 grid gap-1.5" data-details>
          <Field label="Key"><span className="mono">{item.key}</span></Field>
          <Field label="App"><span className="mono">{s(data?.item?.app) ?? item.app ?? '—'}</span></Field>
          <Field label="Status"><span className="mono">{state ? state.replaceAll('_', ' ') : '—'}{runState ? ` · run ${runState}` : ''}</span></Field>
          <Field label="Waiting"><span className="mono">{wait ? waitText(wait) : '—'}</span></Field>
          <Field label="Route"><span className="mono">{item.route ?? 'unavailable'}</span></Field>
          <Field label="Agent"><span className="mono">{item.agent ?? 'unavailable'}</span></Field>
          <Field label="Review tier"><span className="mono">{item.tier ?? need?.tier ?? '—'}{item.tierReason ? ` · ${item.tierReason}` : ''}</span></Field>
          <Field label="Pull request">{pr ? (prUrl ? <a href={prUrl} target="_blank" rel="noreferrer">#{pr}</a> : `#${pr} on factory/${item.key.toLowerCase()}`) : '—'}</Field>
          <Field label="Reason"><span className="mono">{reason ?? '—'}</span></Field>
          <Field label="Updated">{item.updatedAt ? ago(item.updatedAt, now) : item.updated}</Field>
          {item.facts?.map(([k, v]) => <Field key={k} label={k}><span className="mono">{v}</span></Field>)}
          {/* On the Inbox the needs-you row's own words and its exact command sit here, out of the pane's way (the card
              above already carries what to do). */}
          {inbox && need && <>
            <Field label="Needs you"><span data-need-detail={need.kind}>{need.text}</span></Field>
            <Field label="Kind">{needLabel(need.kind)}{need.tier ? ` · tier ${need.tier}` : ''}</Field>
            {!!need.facts?.length && <Field label="Facts"><span data-need-facts>{need.facts.map(f => readableFact(f, now)).join(' · ')}</span></Field>}
          </>}
          {inbox && <Field label="Command"><div className="min-w-0" data-row-command><Cmd text={command} /></div></Field>}
        </CollapsibleContent>
      </Collapsible>

      {need && !inbox && (
        <Section title="Needs you">
          <div className="grid gap-1 text-[13px]" data-need-detail={need.kind}>
            <span className="flex items-center gap-2"><span className="sev self-stretch" style={{ background: `var(--${need.sev})` }} aria-hidden="true" /><span>{need.text}</span></span>
            <span className="text-muted-foreground"><span className="tag">{need.key}</span> {needLabel(need.kind)}{need.tier ? ` · tier ${need.tier}` : ''}</span>
            {!!need.facts?.length && <span className="text-muted-foreground" data-need-facts>{need.facts.map(f => readableFact(f, now)).join(' · ')}</span>}
          </div>
          {hidden && <p className="note">Agent-raised items show no title here by design. Read the brief in your terminal (or on the accept page, if you switch it on) before accepting.</p>}
        </Section>
      )}

      <Separator />
      <Section title="Design"><DiagramView explain={explain} /></Section>
      {/* The person's design and the visual pack's mocks; nothing when none are served. */}
      <ItemMocks key={item.key} itemKey={item.key} now={now} />
      <Section title="Steps">
        {pending ? <p className="text-[13px] text-muted-foreground">Loading…</p>
          : !phases && item.steps ? (
            <ol className="steps" data-sample-steps>
              {item.steps.map((st, i) => <li key={`${i}${st.name}`}><span className={`dot ${DOT[st.mark]}`} /><div><div>{st.name}</div>{st.note && <div className="sub">{st.note}</div>}</div><span className="sub num">{st.took}</span></li>)}
            </ol>
          ) : <StepTimeline phases={phases} />}
      </Section>
      {inbox?.cards && <Section title="Act">{inbox.cards}</Section>}
      {inbox && hidden && <p className="note">Agent-raised items show no title here by design. Read the brief in your terminal (or on the accept page, if you switch it on) before accepting.</p>}
      {inbox && readOnly && acceptance.length > 0 && (
        <Section title="Done when">
          <ul className="m-0 grid list-disc gap-1 pl-5 text-[13px]" data-acceptance>
            {acceptance.map((a, i) => <li key={i} className="min-w-0 break-words">{a}</li>)}
          </ul>
        </Section>
      )}
      {!data && readOnly && !!need?.assumptionCount && (
        <Section title="What we assumed">
          <p className="text-[13px] text-muted-foreground" data-assumptions-unavailable={pending ? undefined : ''}>
            {pending ? 'Loading…' : 'Assumptions unavailable: reload to read them before accepting.'}
          </p>
        </Section>
      )}
      {readOnly && assumed.length > 0 && (
        <Section title="What we assumed">
          <ul className="m-0 grid list-disc gap-1 pl-5 text-[13px]" data-assumptions>
            {assumed.map((a, i) => <li key={i} className="min-w-0 break-words">{a}</li>)}
          </ul>
          {adjustShown && (
            <div data-note-command className="grid grid-cols-1 gap-2">
              <p className="text-[13px] text-muted-foreground">Something wrong? Write it between the quotes to get a new brief:</p>
              <Cmd text={adjustNoteCommand(item.key)} />
            </div>
          )}
        </Section>
      )}
      {!readOnly || (inbox && !asked.length && !inBrief.length) ? null : pending ? <Section title="Questions"><p className="text-[13px] text-muted-foreground">Loading…</p></Section>
        : !data ? <Section title="Questions"><p className="text-[13px] text-muted-foreground" data-questions-unavailable>Questions unavailable</p></Section>
          : asked.length ? (
            <Section title="Questions">
              <p className="text-[13px] text-muted-foreground">Answer every question in one command. This one takes all the recommended answers:</p>
              <div data-row-command={answerShown ? '' : undefined}><Cmd text={answerAll!} /></div>
              {asked.map(q => <QuestionCard key={q.n} itemKey={item.key} n={q.n} text={q.text} recommended={q.recommended} />)}
            </Section>
          ) : inBrief.length ? (
            <Section title="Questions in the brief">
              <p className="text-[13px] text-muted-foreground">Accepting the brief as it is records no answers.{adjustShown && ' To answer, use the command below.'}</p>
              {inBrief.map((q, i) => <BriefQuestionCard key={i} n={i + 1} text={q.text} suggested={q.suggested} />)}
              {adjustShown && (
                <div data-adjust-command className="space-y-2">
                  <p className="text-[13px] text-muted-foreground">Write each answer between the quotes. The command also accepts the brief:</p>
                  <Cmd text={adjustAnswerCommand(item.key, brief?.questions?.length ?? inBrief.length)} />
                </div>
              )}
            </Section>
          ) : <Section title="Questions"><p className="text-[13px] text-muted-foreground">No open questions</p></Section>}
      {readOnly && !inbox && wait === 'accept' && (
        <Section title="Accept">
          <p className="text-[13px] text-muted-foreground">A brief is waiting for your accept. Read it, then accept it in your terminal.</p>
          <div data-row-command={acceptShown ? '' : undefined}><Cmd text={acceptCommand(item.key)} /></div>
        </Section>
      )}
      {/* On the Inbox the cards carry every command (PRD 4.5); this section would repeat one. */}
      {!commandShown && !inbox && (
        <Section title="Command">
          <p className="text-[13px] text-muted-foreground">The exact command for this row. Copy it and run it in your terminal.</p>
          <div data-row-command><Cmd text={command} /></div>
        </Section>
      )}
      {inbox && <Section title="Events"><EventTimeline events={data?.events} now={now} loading={pending} /></Section>}
      {!inbox && decide && session && (canSignIn || ended) && (
        <Section title="Decide here">
          {ended && (
            <p role="alert" className="m-0 text-[13px] text-warn" data-sign-in-ended>
              {session.decide === 'signed-out'
                ? 'Your sign-in ended. Sign in again to decide.'
                : `Deciding here is off for now: ${session.reason ?? 'the console server did not answer'}.`}{' '}
              Your answers and note are kept; confirm again after you sign in.
            </p>
          )}
          <SignIn session={session} fetcher={decide.fetcher} onChange={decide.reload} flow={decide.flow} />
          {(signedIn || ended) && data && (
            <DecisionPanel key={item.key} itemKey={item.key} title={title} state={state} wait={wait} brief={brief} asked={asked}
              adjustShown={adjustShown} fetcher={decide.fetcher} locked={ended} onSignedOut={decide.reload} run={run} readAt={readAt(detail)} />
          )}
        </Section>
      )}
      {!inbox && session?.decide === 'off' && session.code === 'no-console-key' && session.reason && (
        <p className="note" data-decide-off>Deciding here is off: {session.reason}.</p>
      )}
      <p className="note">{inbox
        ? (signedIn
          ? 'Actions above go to the factory with your GitHub sign-in. Undo, replay and takeover are commands to copy.'
          : 'Copy a command and run it in your own terminal.')
        : signedIn
          ? 'Decisions above go to the factory with your GitHub sign-in. Everything else is a command to copy and run in your own terminal.'
          : 'The console is read-only: copy a command and run it in your own terminal.'}</p>
    </aside>
  )
}
