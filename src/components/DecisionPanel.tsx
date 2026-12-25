import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { LoaderCircleIcon, RefreshCwIcon } from 'lucide-react'
import type { ItemBrief, ItemRun } from '../api.ts'
import { acceptCommand, adjustAnswerCommand, adjustNoteCommand, cancelCommand, CMD_KEY, statusCommand } from '../commands.ts'
import {
  adjustParts, answerParts, answerProblem, CANCEL_REASONS, noteProblem, questionsDigest, seenOf, sendDecision, unavailable,
  type CancelReason, type DecideAction, type Outcome, type Seen,
} from '../decide.ts'
import { briefAssumptions, briefQuestions, runQuestions, type RunQuestionView } from '../inbox.ts'
import { ChatComposer } from './bui/chat-composer.tsx'
import { MocksNotShown } from './inbox/ItemMocks.tsx'
import { Cmd } from './CopyCommand.tsx'
import type { Fetch } from '../useItemDetail.ts'
import { useLostAnswer } from '../useLostAnswer.ts'
import { Button } from './ui/button.tsx'
import { Input } from './ui/input.tsx'

const BOX = 'w-full min-w-0 rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40'

function Part({ title, name, children }: { title: string; name: string; children: ReactNode }) {
  return (
    <section className="grid gap-2 rounded-md border border-border p-3" aria-label={title} data-decide={name}>
      <h4 className="m-0 text-[13.5px] font-medium">{title}</h4>
      {children}
    </section>
  )
}

/** A failed control's message, shown unchanged next to it; when the factory could not do it now, with the command too. */
type Failed = { text: string; command: string | null }
const Failure = ({ id, failed }: { id: string; failed: Failed | null | undefined }) =>
  failed ? (
    <div role="alert" className="grid gap-1.5" data-error={id}>
      <p className="m-0 text-[13px] text-bad" data-error-text>{failed.text}</p>
      {failed.command && <div data-error-command><Cmd text={failed.command} /></div>}
    </div>
  ) : null

/** The button's spinner while its decision is sent and the page reads the factory again. */
const Spin = ({ on }: { on: boolean }) => (on ? <LoaderCircleIcon className="bui-spin" aria-hidden="true" /> : null)

/** What to say once each control went through; never more than the factory's answer says (it may be paused, or busy). */
const DONE_WORDS: Record<string, string> = {
  accept: 'Accepted. The factory takes it from here.', adjust: 'Accepted with your answers. The factory takes it from here.',
  answer: 'Answers sent. The factory goes on with them.', note: 'Sent back. Triage writes the plan again with your note.', cancel: 'Cancelled.',
}
const Done = ({ id, text }: { id: string; text: string | null }) =>
  text ? <p role="status" className="m-0 text-[13px] text-ok" data-done={id}>{text}</p> : null

/** One typed answer: a text box with its own error beside it. */
function AnswerBox({ id, label, value, error, onChange }: { id: string; label: ReactNode; value: string; error: string | null; onChange: (v: string) => void }) {
  return (
    <label className="grid gap-1 text-[13px]" data-answer-box={id}>
      <span>{label}</span>
      <textarea className={BOX} rows={2} value={value} onChange={e => onChange(e.target.value)} aria-invalid={error ? true : undefined} />
      {error && <span role="alert" className="text-bad" data-error={`box-${id}`}>{error}</span>}
    </label>
  )
}

/** The item key typed again to confirm, as the CLI asks. */
function KeyCheck({ id, itemKey, value, onChange }: { id: string; itemKey: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="grid gap-1 text-[13px]">
      <span>Type <code className="mono">{itemKey}</code> to confirm</span>
      <Input value={value} onChange={e => onChange(e.target.value)} autoComplete="off" spellCheck={false} data-confirm={id} />
    </label>
  )
}

export interface DecisionPanelProps {
  itemKey: string
  title: string
  state: string | null
  wait: string | null
  brief: ItemBrief | null
  /** The questions parked on the run, when it waits on answers. */
  asked: RunQuestionView[]
  /** The plan has not started: a triaged item with a draft brief. */
  adjustShown: boolean
  fetcher: Fetch
  /** The sign-in ended: what was typed stays on screen, but nothing can be changed or sent until the next one. */
  locked?: boolean
  /** Called when the console server says the sign-in is gone (`ended`), to read the session again. */
  onSignedOut?: () => void | Promise<void>
  /**
   * The run the questions are on, and its questions as the factory sent them: an answer carries their digest, so a
   * question set that changed while the person read it is refused (409 `questions changed`) and nothing is sent.
   */
  run?: Pick<ItemRun, 'id' | 'questions'> | null
  /** After a decision went through: reads the factory again; the button stays pending until it resolves. */
  onSent?: () => Promise<void>
  /** An action went through, in words that stay when this panel goes. */
  onDone?: (text: string | null) => void
  /** When the item was last read well (`readAt` in src/useLostAnswer.ts): after a lost answer nothing can be sent before the next one. */
  readAt?: number | null
  /** Reads the item again (the Reload of "This changed while you looked"). */
  onReload?: () => void | Promise<void>
  /** Offer Cancel (an agent-raised item is closed with a reason instead). */
  cancelShown?: boolean
}

/** The network sources a plan names (BriefSchema `network.sources`: url and pin), as sent. */
function networkSources(brief: ItemBrief | null): { url: string; pin: string }[] {
  const n = brief?.network
  if (!n || typeof n !== 'object' || !Array.isArray((n as { sources?: unknown }).sources)) return []
  return ((n as { sources: unknown[] }).sources).filter((x): x is { url: string; pin: string } =>
    !!x && typeof x === 'object' && typeof (x as { url?: unknown }).url === 'string' && typeof (x as { pin?: unknown }).pin === 'string')
}

/**
 * What the person typed over the suggested answers, kept by question text (and, for a text asked
 * twice, its turn), so an answer never moves to another question. Any other box shows the suggestion.
 */
function useTyped(questions: { text: string; suggested: string }[]) {
  const [typed, setTyped] = useState<Record<string, string>>({})
  const ids = questions.map((q, i) => `${questions.slice(0, i).filter(x => x.text === q.text).length}:${q.text}`)
  const values = questions.map((q, i) => typed[ids[i]] ?? q.suggested)
  const set = (i: number, v: string) => setTyped(t => {
    const next = { ...t }
    if (v === questions[i].suggested) delete next[ids[i]]
    else next[ids[i]] = v
    return next
  })
  return [values, set] as const
}

const planKey = (p: { version: number; sha256: string } | null) => (p ? `${p.version}:${p.sha256}` : '')

/**
 * The owner's four decisions on one item, for a person signed in on this computer: answer the run's
 * questions, accept the plan, adjust it (answers with an accept, or a note when it has not started)
 * and cancel. Each sends the version and sha256 of the plan shown. When the factory's plan changed
 * (a refused decision, or the regular refresh), the new plan replaces the old one here, a notice says
 * so, and every confirmation is asked again; the note stays, and so do the answers to questions whose
 * text is the same. Any other failed decision keeps what was typed.
 */
export function DecisionPanel({ itemKey, title, state, wait, brief, asked: read, adjustShown, fetcher, locked = false, onSignedOut, run = null, onSent, onReload, cancelShown = true, onDone, readAt }: DecisionPanelProps) {
  const lost = useLostAnswer(itemKey, 'decide', readAt)
  // A plan sent back with a 409 replaces the one read before, until the next read brings a plan.
  const [fresh, setFresh] = useState<ItemBrief | null>(null)
  const shown = fresh ?? brief
  // The same for the run's questions: a 409 `questions changed` brings the live set, until the next read brings one.
  const [freshRun, setFreshRun] = useState<{ id: string | null; questions: unknown[] } | null>(null)
  const runKey = JSON.stringify([run?.id ?? null, Array.isArray(run?.questions) ? run.questions.map(x => (x as { text?: unknown })?.text) : null])
  const [lastRun, setLastRun] = useState(runKey)
  if (lastRun !== runKey) {
    setLastRun(runKey)
    setFreshRun(null)
  }
  const shownRun = freshRun ?? (run ? { id: typeof run.id === 'string' ? run.id : null, questions: Array.isArray(run.questions) ? run.questions : [] } : null)
  const asked = freshRun ? runQuestions({ waitKind: 'answer', questions: freshRun.questions } as ItemRun) : read
  const seen = seenOf(shown)
  const inBrief = briefQuestions(shown)
  const assumed = briefAssumptions(shown)
  const sources = networkSources(shown)

  const [answers, setAnswer] = useTyped(asked.map(q => ({ text: q.text, suggested: q.recommended })))
  const [answerErrs, setAnswerErrs] = useState<(string | null)[]>([])
  const [acceptKey, setAcceptKey] = useState('')
  const [adjusted, setAdjusted] = useTyped(inBrief.map(q => ({ text: q.text, suggested: q.suggested ?? '' })))
  const [adjustErrs, setAdjustErrs] = useState<(string | null)[]>([])
  const [adjustKey, setAdjustKey] = useState('')
  const [note, setNote] = useState('')
  const [noteErr, setNoteErr] = useState<string | null>(null)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [reason, setReason] = useState<CancelReason | ''>('')
  const [errors, setErrors] = useState<Record<string, Failed | null>>({})
  const [done, setDone] = useState<Record<string, string | null>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [changed, setChanged] = useState<'refused' | 'refresh' | 'questions' | 'questions-refresh' | null>(null)
  // The run's questions changed in the regular refresh: Send answers waits until the person says they read them.
  const [reread, setReread] = useState(false)
  const noteLabel = useId()
  const cancelOpenRef = useRef<HTMLButtonElement>(null)
  const cancelBoxRef = useRef<HTMLDivElement>(null)
  // Where focus goes when the cancel question opens or closes; null leaves it where it is.
  const cancelFocus = useRef<'question' | 'button' | null>(null)
  useEffect(() => {
    const to = cancelFocus.current
    cancelFocus.current = null
    if (to === 'question') cancelBoxRef.current?.focus()
    if (to === 'button') cancelOpenRef.current?.focus()
  }, [cancelOpen])
  const openCancel = () => { cancelFocus.current = 'question'; setCancelOpen(true) }
  const closeCancel = () => { cancelFocus.current = 'button'; setCancelOpen(false) }
  const cancelKeys = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    // Escape closes only the question, not the item around it.
    e.preventDefault()
    e.stopPropagation()
    closeCancel()
  }

  // A confirmation holds for one plan and one sign-in: the typed keys and the open cancel question go.
  const dropConfirmations = () => {
    setAcceptKey('')
    setAdjustKey('')
    setCancelOpen(false)
  }

  // A plan from the regular refresh that differs from the last one replaces one kept from a 409.
  const briefKey = planKey(seenOf(brief))
  const [lastBrief, setLastBrief] = useState(briefKey)
  if (lastBrief !== briefKey) {
    setLastBrief(briefKey)
    setFresh(null)
  }
  // The plan on screen changed under the person, by a refusal or the refresh: ask for every confirmation
  // again and say so. A read without a plan is not a change; the next plan is compared with the last one.
  const shownKey = planKey(seen)
  const [lastShown, setLastShown] = useState(shownKey)
  const [refusedKey, setRefusedKey] = useState<string | null>(null)
  if (shownKey && lastShown !== shownKey) {
    setLastShown(shownKey)
    if (lastShown) {
      dropConfirmations()
      setAdjustErrs([])
      setAnswerErrs([])
      setNoteErr(null)
      // `send` already said that a refusal brought this plan.
      if (shownKey !== refusedKey) setChanged('refresh')
    }
  }
  // The questions on screen changed under the person in the regular refresh (not the set a 409 brought): say so, and
  // send nothing until they say they read them. The first set, and a read without questions, are not a change.
  const askedKey = asked.length ? JSON.stringify(asked.map(q => q.text)) : ''
  const [lastAsked, setLastAsked] = useState(askedKey)
  const [refusedAsked, setRefusedAsked] = useState<string | null>(null)
  if (askedKey && lastAsked !== askedKey) {
    setLastAsked(askedKey)
    if (lastAsked && askedKey !== refusedAsked) {
      setAnswerErrs([])
      setChanged('questions-refresh')
      setReread(true)
    }
  }
  const [wasLocked, setWasLocked] = useState(locked)
  if (wasLocked !== locked) {
    setWasLocked(locked)
    dropConfirmations()
    if (!locked) setErrors({})
  }

  /** The command that does the same in a terminal, shown when the factory could not do it now. */
  const commandOf = (id: string): string => {
    if (!CMD_KEY.test(itemKey)) return statusCommand(itemKey)
    switch (id) {
      case 'accept': return acceptCommand(itemKey)
      case 'adjust': return adjustAnswerCommand(itemKey, inBrief.length)
      case 'note': return adjustNoteCommand(itemKey)
      case 'cancel': return cancelCommand(itemKey, reason || null)
      default: return `factory answer ${itemKey}`
    }
  }

  const off = busy !== null || lost.held
  const send = async (id: string, action: DecideAction, input: Record<string, unknown>) => {
    setBusy(id)
    lost.clear()
    onDone?.(null)
    setChanged(null)
    setErrors(e => ({ ...e, [id]: null }))
    setDone(d => ({ ...d, [id]: null }))
    // An answer carries the questions it was made on, with the plan when there is one.
    let made: Seen | null = seen
    if (action === 'answer' && shownRun?.id) {
      const questionsSha256 = await questionsDigest(shownRun.questions.map(x => ({ text: typeof (x as { text?: unknown })?.text === 'string' ? (x as { text: string }).text : '' })))
      made = seen ? { ...seen, runId: shownRun.id, questionsSha256 } : { runId: shownRun.id, questionsSha256 }
    }
    const r: Outcome<Record<string, unknown>> = await sendDecision(fetcher, action, input, made)
    if (r.ok) {
      setDone(d => ({ ...d, [id]: `Sent. ${itemKey} is ${typeof r.body.state === 'string' ? r.body.state : 'updated'}.` }))
      onDone?.(DONE_WORDS[id] ?? 'Sent.')
      // Pending until the page has read the factory again.
      if (onSent) await onSent().catch(() => {})
      setBusy(null)
      return
    }
    setBusy(null)
    if (r.maybe) {
      // It may have been taken: every confirmation is asked again, once the item has been read again.
      dropConfirmations()
      void lost.lose(onSent)
      return
    }
    if (r.status === 409 && r.brief) {
      setChanged('refused')
      setRefusedKey(planKey(seenOf(r.brief)))
      setFresh(r.brief)
    }
    if (r.status === 409 && r.questions) {
      setChanged('questions')
      setReread(false)
      setRefusedAsked(JSON.stringify(runQuestions({ waitKind: 'answer', questions: r.questions } as ItemRun).map(q => q.text)))
      setAnswerErrs([])
      setFreshRun({ id: r.runId ?? null, questions: r.questions })
    }
    setErrors(e => ({ ...e, [id]: { text: r.message, command: unavailable(r) ? commandOf(id) : null } }))
    // The sign-in ended on the server: read the session again, so the panel offers sign-in.
    if (r.ended) void onSignedOut?.()
  }

  const sendAnswers = () => {
    if (reread) return
    const errs = answers.map(answerProblem)
    setAnswerErrs(errs)
    if (errs.some(Boolean)) return
    void send('answer', 'answer', { key: itemKey, answers: answerParts(asked, answers) })
  }

  const acceptable = shown?.acceptable !== false
  const acceptReady = acceptKey === itemKey && acceptable && !!seen && !off
  const accept = () => {
    if (!seen) return
    void send('accept', 'accept', { key: itemKey, confirmKey: acceptKey, version: seen.version, sha256: seen.sha256 })
  }

  const adjustReady = adjustKey === itemKey && !!seen && !off && inBrief.length > 0
  const adjustAccept = () => {
    if (!seen) return
    const errs = adjusted.map(answerProblem)
    setAdjustErrs(errs)
    if (errs.some(Boolean)) return
    void send('adjust', 'adjust', { key: itemKey, mode: 'accept', confirmKey: adjustKey, version: seen.version, sha256: seen.sha256, answers: adjustParts(adjusted) })
  }
  const sendBack = () => {
    if (!seen) return
    const err = noteProblem(note)
    setNoteErr(err)
    if (err) return
    void send('note', 'adjust', { key: itemKey, mode: 'triage', version: seen.version, note })
  }
  // Cancel needs a reason (PRD §4.5): the button waits for one.
  const cancel = () => { if (reason) void send('cancel', 'cancel', { key: itemKey, reason }) }

  const ended = state === 'merged' || state === 'cancelled'
  const showPlan = wait === 'accept' && !!shown

  return (
    <fieldset disabled={locked} className="wrap-anywhere m-0 grid min-w-0 gap-3 border-0 p-0 disabled:opacity-70" data-decision-panel data-locked={locked ? '' : undefined}>
      {lost.text && <p role="alert" className="m-0 rounded-md border border-solid border-warn bg-warn-soft p-3 text-[13px] text-warn" data-answer-lost={lost.held ? 'reading' : 'read'}>{lost.text}</p>}
      {changed && (
        <div role="alert" className="grid gap-2 rounded-md border border-solid border-warn bg-warn-soft p-3 text-[13px]" data-plan-changed={changed}>
          <p className="m-0 font-medium text-warn">This changed while you looked</p>
          <p className="m-0">
            {changed === 'questions' ? 'The questions changed since you read them, so nothing was sent. Read them again, then send.'
              : changed === 'questions-refresh' ? 'The questions changed while you were reading them. Read them again, then send.'
              : changed === 'refused' ? 'The plan changed since you read it, so nothing was sent. Read the new plan, then confirm again.'
                : 'The plan changed while you were reading it. Read the new plan, then confirm again.'}{' '}
            Your note and your answers to unchanged questions were kept.
          </p>
          {onReload && <div><Button variant="outline" size="sm" onClick={() => void onReload()} data-reload><RefreshCwIcon aria-hidden="true" />Reload</Button></div>}
        </div>
      )}

      {wait === 'answer' && asked.length > 0 && (
        <Part title="Answer the questions" name="answer">
          {asked.map((q, i) => (
            <AnswerBox key={q.n} id={String(q.n)} label={<><span className="num text-muted-foreground">Q{q.n}.</span> {q.text}</>} value={answers[i]}
              error={answerErrs[i] ?? null} onChange={v => setAnswer(i, v)} />
          ))}
          {reread && <p className="m-0 text-[13px] text-warn" data-questions-changed>The questions changed. Read them again before you send.</p>}
          <div className="flex flex-wrap gap-2">
            {reread && <Button variant="outline" size="sm" onClick={() => setReread(false)} data-questions-read>I read them</Button>}
            <Button size="sm" onClick={sendAnswers} disabled={off || reread} data-send="answer"><Spin on={busy === 'answer'} />Send answers</Button>
          </div>
          <Failure id="answer" failed={errors.answer} />
          <Done id="answer" text={done.answer ?? null} />
        </Part>
      )}

      {showPlan && (
        <Part title="Accept the plan" name="accept">
          <div className="grid gap-2 text-[13px]" data-plan={shown.version ?? ''}>
            <p className="m-0 font-medium" data-plan-title>{typeof shown.title === 'string' ? shown.title : title}</p>
            {typeof shown.intent === 'string' && <p className="m-0 whitespace-pre-wrap" data-plan-intent>{shown.intent}</p>}
            {Array.isArray(shown.acceptance) && shown.acceptance.length > 0 && (
              <div><p className="m-0 text-muted-foreground">Done when</p>
                <ul className="m-0 grid list-disc gap-1 pl-5" data-plan-acceptance>{shown.acceptance.map((a, i) => <li key={i}>{a}</li>)}</ul></div>
            )}
            {inBrief.length > 0 && (
              <div><p className="m-0 text-muted-foreground">Questions</p>
                <ol className="m-0 grid gap-1 pl-5" data-plan-questions>{inBrief.map((q, i) => <li key={i}>{q.text}{q.suggested ? ` (suggested: ${q.suggested})` : ''}</li>)}</ol></div>
            )}
            {assumed.length > 0 && (
              <div><p className="m-0 text-muted-foreground">What we assumed</p>
                <ul className="m-0 grid list-disc gap-1 pl-5" data-plan-assumptions>{assumed.map((a, i) => <li key={i}>{a}</li>)}</ul></div>
            )}
            {sources.length > 0 && (
              <div><p className="m-0 text-muted-foreground">Network sources it reads</p>
                <ul className="m-0 grid list-disc gap-1 pl-5" data-plan-network>{sources.map((x, i) => (
                  <li key={i}><span className="mono break-all">{x.url}</span> <span className="text-muted-foreground">at</span> <span className="mono break-all">{x.pin}</span></li>
                ))}</ul></div>
            )}
          </div>
          {!acceptable && <p className="m-0 text-[13px] text-muted-foreground" data-not-acceptable>The factory cannot accept this plan yet.</p>}
          <KeyCheck id="accept" itemKey={itemKey} value={acceptKey} onChange={setAcceptKey} />
          <MocksNotShown at="accept" />
          <div><Button size="sm" onClick={accept} disabled={!acceptReady} data-send="accept"><Spin on={busy === 'accept'} />Accept</Button></div>
          <Failure id="accept" failed={errors.accept} />
          <Done id="accept" text={done.accept ?? null} />
        </Part>
      )}

      {wait === 'accept' && !!shown && (inBrief.length > 0 || adjustShown) && (
        <Part title="Adjust the plan" name="adjust">
          {inBrief.length > 0 && (
            <div className="grid gap-2" data-adjust-answers>
              <p className="m-0 text-[13px] text-muted-foreground">Change the answers, then accept the plan with them.</p>
              {inBrief.map((q, i) => (
                <AnswerBox key={i} id={`a${i + 1}`} label={<><span className="num text-muted-foreground">{i + 1}.</span> {q.text}</>} value={adjusted[i]}
                  error={adjustErrs[i] ?? null} onChange={v => setAdjusted(i, v)} />
              ))}
              <KeyCheck id="adjust" itemKey={itemKey} value={adjustKey} onChange={setAdjustKey} />
              <MocksNotShown at="adjust" />
              <div><Button size="sm" onClick={adjustAccept} disabled={!adjustReady} data-send="adjust"><Spin on={busy === 'adjust'} />Accept with these answers</Button></div>
              <Failure id="adjust" failed={errors.adjust} />
              <Done id="adjust" text={done.adjust ?? null} />
            </div>
          )}
          {adjustShown && (
            <div className="grid gap-2" data-send-back>
              <p className="m-0 text-[13px]" id={noteLabel}>Something wrong? Send the plan back with a note:</p>
              <ChatComposer labelledBy={noteLabel} value={note} onChange={setNote} onSend={sendBack} placeholder="Send it back to triage with a note…" hint="Triage writes the brief again with your note"
                sendLabel="Send back with a note" max={2000} disabled={!seen} busy={off} invalid={!!noteErr} boxData={{ 'data-note': '' }} sendData={{ 'data-send': 'note' }} />
              {noteErr && <span role="alert" className="text-[13px] text-bad" data-error="box-note">{noteErr}</span>}
              <Failure id="note" failed={errors.note} />
              <Done id="note" text={done.note ?? null} />
            </div>
          )}
        </Part>
      )}

      {!ended && cancelShown && (
        <Part title="Cancel" name="cancel">
          {!cancelOpen ? (
            <div><Button ref={cancelOpenRef} variant="outline" size="sm" onClick={openCancel} data-cancel-open>Cancel {itemKey}…</Button></div>
          ) : (
            <div ref={cancelBoxRef} tabIndex={-1} role="group" aria-label={`Cancel ${itemKey}?`} onKeyDown={cancelKeys}
              className="grid gap-2 text-[13px] outline-none" data-cancel-confirm>
              <p className="m-0">Cancel <span className="tag">{itemKey}</span> {title}?</p>
              <label className="grid gap-1">
                <span>Reason</span>
                <select className={BOX} value={reason} onChange={e => setReason(e.target.value as CancelReason | '')} data-cancel-reason required>
                  <option value="" disabled>Pick a reason</option>
                  {CANCEL_REASONS.map(r => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>
              <div className="flex flex-wrap gap-2">
                <Button variant="destructive" size="sm" onClick={cancel} disabled={off || !reason} data-send="cancel"><Spin on={busy === 'cancel'} />Yes, cancel {itemKey}</Button>
                <Button variant="ghost" size="sm" onClick={closeCancel} data-cancel-keep>Keep it</Button>
              </div>
            </div>
          )}
          <Failure id="cancel" failed={errors.cancel} />
          <Done id="cancel" text={done.cancel ?? null} />
        </Part>
      )}
    </fieldset>
  )
}
