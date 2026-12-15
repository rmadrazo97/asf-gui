import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { ItemBrief } from '../api.ts'
import {
  adjustParts, answerParts, answerProblem, CANCEL_REASONS, noteProblem, seenOf, sendDecision,
  type CancelReason, type DecideAction, type Outcome,
} from '../decide.ts'
import { briefAssumptions, briefQuestions, type RunQuestionView } from '../inbox.ts'
import type { Fetch } from '../useItemDetail.ts'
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

/** A failed control's message, shown unchanged next to it. */
const Failure = ({ id, text }: { id: string; text: string | null }) =>
  text ? <p role="alert" className="m-0 text-[13px] text-bad" data-error={id}>{text}</p> : null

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
  /** Called when the console server says the sign-in is gone (401), to read the session again. */
  onSignedOut?: () => void | Promise<void>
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
export function DecisionPanel({ itemKey, title, state, wait, brief, asked, adjustShown, fetcher, locked = false, onSignedOut }: DecisionPanelProps) {
  // A plan sent back with a 409 replaces the one read before, until the next read brings a plan.
  const [fresh, setFresh] = useState<ItemBrief | null>(null)
  const shown = fresh ?? brief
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
  const [errors, setErrors] = useState<Record<string, string | null>>({})
  const [done, setDone] = useState<Record<string, string | null>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [changed, setChanged] = useState<'refused' | 'refresh' | null>(null)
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
  const [wasLocked, setWasLocked] = useState(locked)
  if (wasLocked !== locked) {
    setWasLocked(locked)
    dropConfirmations()
    if (!locked) setErrors({})
  }

  const send = async (id: string, action: DecideAction, input: Record<string, unknown>) => {
    setBusy(id)
    setChanged(null)
    setErrors(e => ({ ...e, [id]: null }))
    setDone(d => ({ ...d, [id]: null }))
    const r: Outcome<Record<string, unknown>> = await sendDecision(fetcher, action, input, seen)
    setBusy(null)
    if (r.ok) {
      setDone(d => ({ ...d, [id]: `Sent. ${itemKey} is ${typeof r.body.state === 'string' ? r.body.state : 'updated'}.` }))
      return
    }
    if (r.status === 409 && r.brief) {
      setChanged('refused')
      setRefusedKey(planKey(seenOf(r.brief)))
      setFresh(r.brief)
    }
    setErrors(e => ({ ...e, [id]: r.message }))
    // The sign-in ended on the server: read the session again, so the panel offers sign-in.
    if (r.status === 401) void onSignedOut?.()
  }

  const sendAnswers = () => {
    const errs = answers.map(answerProblem)
    setAnswerErrs(errs)
    if (errs.some(Boolean)) return
    void send('answer', 'answer', { key: itemKey, answers: answerParts(asked, answers) })
  }

  const acceptable = shown?.acceptable !== false
  const acceptReady = acceptKey === itemKey && acceptable && !!seen && busy === null
  const accept = () => {
    if (!seen) return
    void send('accept', 'accept', { key: itemKey, confirmKey: acceptKey, version: seen.version, sha256: seen.sha256 })
  }

  const adjustReady = adjustKey === itemKey && !!seen && busy === null && inBrief.length > 0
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
  const cancel = () => void send('cancel', 'cancel', reason ? { key: itemKey, reason } : { key: itemKey })

  const ended = state === 'merged' || state === 'cancelled'
  const showPlan = wait === 'accept' && !!shown

  return (
    <fieldset disabled={locked} className="m-0 grid min-w-0 gap-3 border-0 p-0 disabled:opacity-70" data-decision-panel data-locked={locked ? '' : undefined}>
      {changed && (
        <p role="alert" className="m-0 text-[13px] text-warn" data-plan-changed={changed}>
          {changed === 'refused'
            ? 'The plan changed since you read it, so nothing was sent.'
            : 'The plan changed while you were reading it.'}{' '}
          Read the new plan, then confirm again. Your note and your answers to unchanged questions were kept.
        </p>
      )}

      {wait === 'answer' && asked.length > 0 && (
        <Part title="Answer the questions" name="answer">
          {asked.map((q, i) => (
            <AnswerBox key={q.n} id={String(q.n)} label={<><span className="num text-muted-foreground">Q{q.n}.</span> {q.text}</>} value={answers[i]}
              error={answerErrs[i] ?? null} onChange={v => setAnswer(i, v)} />
          ))}
          <div><Button size="sm" onClick={sendAnswers} disabled={busy !== null} data-send="answer">Send answers</Button></div>
          <Failure id="answer" text={errors.answer ?? null} />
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
          <div><Button size="sm" onClick={accept} disabled={!acceptReady} data-send="accept">Accept</Button></div>
          <Failure id="accept" text={errors.accept ?? null} />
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
              <div><Button size="sm" onClick={adjustAccept} disabled={!adjustReady} data-send="adjust">Accept with these answers</Button></div>
              <Failure id="adjust" text={errors.adjust ?? null} />
              <Done id="adjust" text={done.adjust ?? null} />
            </div>
          )}
          {adjustShown && (
            <div className="grid gap-2" data-send-back>
              <label className="grid gap-1 text-[13px]">
                <span>Something wrong? Send the plan back with a note:</span>
                <textarea className={BOX} rows={3} value={note} onChange={e => setNote(e.target.value)} aria-invalid={noteErr ? true : undefined} data-note />
                {noteErr && <span role="alert" className="text-bad" data-error="box-note">{noteErr}</span>}
              </label>
              <div><Button variant="outline" size="sm" onClick={sendBack} disabled={busy !== null || !seen} data-send="note">Send back with a note</Button></div>
              <Failure id="note" text={errors.note ?? null} />
              <Done id="note" text={done.note ?? null} />
            </div>
          )}
        </Part>
      )}

      {!ended && (
        <Part title="Cancel" name="cancel">
          {!cancelOpen ? (
            <div><Button ref={cancelOpenRef} variant="outline" size="sm" onClick={openCancel} data-cancel-open>Cancel {itemKey}…</Button></div>
          ) : (
            <div ref={cancelBoxRef} tabIndex={-1} role="group" aria-label={`Cancel ${itemKey}?`} onKeyDown={cancelKeys}
              className="grid gap-2 text-[13px] outline-none" data-cancel-confirm>
              <p className="m-0">Cancel <span className="tag">{itemKey}</span> {title}?</p>
              <label className="grid gap-1">
                <span>Reason (optional)</span>
                <select className={BOX} value={reason} onChange={e => setReason(e.target.value as CancelReason | '')} data-cancel-reason>
                  <option value="">No reason</option>
                  {CANCEL_REASONS.map(r => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>
              <div className="flex flex-wrap gap-2">
                <Button variant="destructive" size="sm" onClick={cancel} disabled={busy !== null} data-send="cancel">Yes, cancel {itemKey}</Button>
                <Button variant="ghost" size="sm" onClick={closeCancel} data-cancel-keep>Keep it</Button>
              </div>
            </div>
          )}
          <Failure id="cancel" text={errors.cancel ?? null} />
          <Done id="cancel" text={done.cancel ?? null} />
        </Part>
      )}
    </fieldset>
  )
}
