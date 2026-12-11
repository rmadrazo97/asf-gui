import { ChevronDownIcon, XIcon } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { acceptCommand, answerAllCommand } from '../commands.ts'
import type { Item } from '../data.ts'
import { briefQuestions, runQuestions, stateSentence, toTimeline, waitOf } from '../inbox.ts'
import { ago, type ExplainState, type ItemDetail } from '../live.ts'
import { Cmd } from './CopyCommand.tsx'
import { DiagramView } from './DiagramView.tsx'
import { BriefQuestionCard, QuestionCard } from './QuestionCard.tsx'
import { StepTimeline } from './StepTimeline.tsx'
import { Button } from './ui/button.tsx'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible.tsx'
import { Separator } from './ui/separator.tsx'

const s = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x : null)
const n = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null)

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="grid gap-2" aria-label={title}><h3 className="text-xs font-semibold uppercase tracking-wide text-faint">{title}</h3>{children}</section>
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-2 text-[13px]" data-field={label}>
      <span className="text-muted-foreground">{label}</span><span className="min-w-0 break-words">{children}</span>
    </div>
  )
}

export interface ItemDetailPanelProps {
  item: Item
  detail: ItemDetail
  explain: ExplainState
  paused: boolean
  now: number
  onClose: () => void
}

/** The right-hand panel for one item: description, details, diagram, step timeline, questions and the accept command. */
export function ItemDetailPanel({ item, detail, explain, paused, now, onClose }: ItemDetailPanelProps) {
  const ref = useRef<HTMLElement>(null)
  // Escape closes the panel only while focus is in it or on the page body, never while typing elsewhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      const el = document.activeElement
      if (el instanceof HTMLElement && (el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return
      if (!el || el === document.body || el === document.documentElement || ref.current?.contains(el)) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  // A newly opened item takes focus into the panel, so Escape works right after a row click.
  useEffect(() => { ref.current?.focus({ preventScroll: true }) }, [item.key])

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
  const pending = detail.state === 'loading'

  return (
    <aside ref={ref} tabIndex={-1} className="inbox-panel outline-none grid content-start gap-4 rounded-[var(--r)] border border-border bg-card p-4" aria-label={`${item.key} details`} data-panel={item.key}>
      <header className="grid gap-1.5">
        <div className="flex items-center gap-2">
          <span className="tag">{item.key}</span>
          <span className="text-xs text-muted-foreground">{stateSentence({ state, wait, pr }, paused)}</span>
          <Button variant="ghost" size="icon" className="ml-auto" onClick={onClose} aria-label="Close"><XIcon /></Button>
        </div>
        <h2 className="text-base font-semibold leading-snug">{title}</h2>
        <p className="line-clamp-2 text-[13px] text-muted-foreground" data-description>
          {pending ? 'Loading…' : intent ?? 'Description unavailable'}
        </p>
      </header>

      <Collapsible>
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" className="group -ml-2" data-details-toggle>
            <span className="text-[13px] text-muted-foreground">Details</span> <ChevronDownIcon className="transition-transform group-data-[state=open]:rotate-180" />
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-2 grid gap-1.5" data-details>
          <Field label="Key"><span className="mono">{item.key}</span></Field>
          <Field label="App"><span className="mono">{s(data?.item?.app) ?? item.app ?? '—'}</span></Field>
          <Field label="Status"><span className="mono">{state.replaceAll('_', ' ')}{(s(run?.state) ?? item.run) ? ` · run ${s(run?.state) ?? item.run}` : ''}</span></Field>
          <Field label="Review tier"><span className="mono">{item.tier ?? '—'}</span></Field>
          <Field label="Pull request">{pr ? (prUrl ? <a href={prUrl} target="_blank" rel="noreferrer">#{pr}</a> : `#${pr}`) : '—'}</Field>
          <Field label="Reason"><span className="mono">{reason ?? '—'}</span></Field>
          <Field label="Updated">{item.updatedAt ? ago(item.updatedAt, now) : item.updated}</Field>
        </CollapsibleContent>
      </Collapsible>

      <Separator />
      <Section title="Design"><DiagramView explain={explain} /></Section>
      <Section title="Steps">
        {pending ? <p className="text-[13px] text-muted-foreground">Loading…</p> : <StepTimeline phases={phases} />}
      </Section>
      {pending ? <Section title="Questions"><p className="text-[13px] text-muted-foreground">Loading…</p></Section>
        : !data ? <Section title="Questions"><p className="text-[13px] text-muted-foreground" data-questions-unavailable>Questions unavailable</p></Section>
          : asked.length ? (
            <Section title="Questions">
              <p className="text-[13px] text-muted-foreground">Answer every question in one command. This one takes all the recommended answers:</p>
              <Cmd text={answerAllCommand(item.key, asked.map(q => q.n))} />
              {asked.map(q => <QuestionCard key={q.n} itemKey={item.key} n={q.n} text={q.text} recommended={q.recommended} />)}
            </Section>
          ) : inBrief.length ? (
            <Section title="Questions in the brief">
              <p className="text-[13px] text-muted-foreground">Accepting the brief takes these suggested answers.</p>
              {inBrief.map((q, i) => <BriefQuestionCard key={i} n={i + 1} text={q.text} suggested={q.suggested} />)}
            </Section>
          ) : <Section title="Questions"><p className="text-[13px] text-muted-foreground">No open questions</p></Section>}
      {wait === 'accept' && (
        <Section title="Accept">
          <p className="text-[13px] text-muted-foreground">A brief is waiting for your accept. Read it, then accept it in your terminal.</p>
          <Cmd text={acceptCommand(item.key)} />
        </Section>
      )}
      <p className="note">The console is read-only: copy a command and run it in your own terminal.</p>
    </aside>
  )
}
