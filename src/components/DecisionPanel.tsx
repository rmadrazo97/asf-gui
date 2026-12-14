import { useState, type ReactNode } from 'react'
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
}

/**
 * The owner's four decisions on one item, for a person signed in on this computer: answer the run's
 * questions, accept the plan, adjust it (answers with an accept, or a note when it has not started)
 * and cancel. Each sends the version and sha256 of the plan shown. When the factory's plan changed
 * meanwhile, the new plan replaces the old one here and nothing is sent. Typed text is always kept.
 */
export function DecisionPanel({ itemKey, title, state, wait, brief, asked, adjustShown, fetcher }: DecisionPanelProps) {
  // A plan sent back with a 409 replaces the one read before, until the next read catches up.
  const [fresh, setFresh] = useState<ItemBrief | null>(null)
  const shown = fresh ?? brief
  const seen = seenOf(shown)
  const inBrief = briefQuestions(shown)
  const assumed = briefAssumptions(shown)

  const [answers, setAnswers] = useState<string[]>(() => asked.map(q => q.recommended))
  const [answerErrs, setAnswerErrs] = useState<(string | null)[]>([])
  const [acceptKey, setAcceptKey] = useState('')
  const [adjusted, setAdjusted] = useState<string[]>(() => briefQuestions(brief).map(q => q.suggested ?? ''))
  const [adjustErrs, setAdjustErrs] = useState<(string | null)[]>([])
  const [adjustKey, setAdjustKey] = useState('')
  const [note, setNote] = useState('')
  const [noteErr, setNoteErr] = useState<string | null>(null)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [reason, setReason] = useState<CancelReason | ''>('')
  const [errors, setErrors] = useState<Record<string, string | null>>({})
  const [done, setDone] = useState<Record<string, string | null>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [changed, setChanged] = useState(false)

  const send = async (id: string, action: DecideAction, input: Record<string, unknown>) => {
    setBusy(id)
    setErrors(e => ({ ...e, [id]: null }))
    setDone(d => ({ ...d, [id]: null }))
    const r: Outcome<Record<string, unknown>> = await sendDecision(fetcher, action, input, seen)
    setBusy(null)
    if (r.ok) {
      setDone(d => ({ ...d, [id]: `Sent. ${itemKey} is ${typeof r.body.state === 'string' ? r.body.state : 'updated'}.` }))
      return
    }
    if (r.status === 409 && r.brief) {
      setFresh(r.brief)
      setChanged(true)
    }
    setErrors(e => ({ ...e, [id]: r.message }))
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
    const typed = inBrief.map((_, i) => adjusted[i] ?? '')
    const errs = typed.map(answerProblem)
    setAdjustErrs(errs)
    if (errs.some(Boolean)) return
    void send('adjust', 'adjust', { key: itemKey, mode: 'accept', confirmKey: adjustKey, version: seen.version, sha256: seen.sha256, answers: adjustParts(typed) })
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
    <div className="grid gap-3" data-decision-panel>
      {changed && (
        <p role="alert" className="m-0 text-[13px] text-warn" data-plan-changed>
          The plan changed since you read it. Read the new plan below and check your answers again; nothing was sent.
        </p>
      )}

      {wait === 'answer' && asked.length > 0 && (
        <Part title="Answer the questions" name="answer">
          {asked.map((q, i) => (
            <AnswerBox key={q.n} id={String(q.n)} label={<><span className="num text-muted-foreground">Q{q.n}.</span> {q.text}</>} value={answers[i] ?? ''}
              error={answerErrs[i] ?? null} onChange={v => setAnswers(a => a.map((x, j) => (j === i ? v : x)))} />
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
                <AnswerBox key={i} id={`a${i + 1}`} label={<><span className="num text-muted-foreground">{i + 1}.</span> {q.text}</>} value={adjusted[i] ?? ''}
                  error={adjustErrs[i] ?? null} onChange={v => setAdjusted(a => { const next = [...a]; next[i] = v; return next })} />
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
            <div><Button variant="outline" size="sm" onClick={() => setCancelOpen(true)} data-cancel-open>Cancel {itemKey}…</Button></div>
          ) : (
            <div className="grid gap-2 text-[13px]" data-cancel-confirm>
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
                <Button variant="ghost" size="sm" onClick={() => setCancelOpen(false)}>Keep it</Button>
              </div>
            </div>
          )}
          <Failure id="cancel" text={errors.cancel ?? null} />
          <Done id="cancel" text={done.cancel ?? null} />
        </Part>
      )}
    </div>
  )
}
