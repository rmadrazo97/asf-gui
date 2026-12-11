import { ChevronDownIcon, XIcon } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { acceptCommand } from '../commands.ts'
import type { Item } from '../data.ts'
import { openQuestions, stateSentence, toTimeline } from '../inbox.ts'
import { ago, type ExplainState, type ItemDetail } from '../live.ts'
import { Cmd } from './CopyCommand.tsx'
import { DiagramView } from './DiagramView.tsx'
import { QuestionCard } from './QuestionCard.tsx'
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
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const data = detail.state === 'ok' ? detail.data : null
  const run = data?.run ?? null
  const brief = data?.brief ?? null
  const wait = s(run?.waitKind) ?? item.wait
  const pr = n(run?.prNumber) ?? item.pr
  const prUrl = s(run?.prUrl) ?? item.prUrl ?? null
  const reason = s(run?.reason) ?? item.reason ?? null
  const title = s(brief?.title) ?? (item.title && item.title !== '(no title)' ? item.title : item.key)
  const intent = s(brief?.intent)
  const phases = data ? toTimeline(data.events, data.step, run, now) : null
  const questions = data ? openQuestions(run, brief) : []
  const pending = detail.state === 'loading'

  return (
    <aside className="inbox-panel grid content-start gap-4 rounded-[var(--r)] border border-border bg-card p-4" aria-label={`${item.key} details`} data-panel={item.key}>
      <header className="grid gap-1.5">
        <div className="flex items-center gap-2">
          <span className="tag">{item.key}</span>
          <span className="text-xs text-muted-foreground">{stateSentence({ state: item.state, wait, pr }, paused)}</span>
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
          <Field label="Status"><span className="mono">{item.state.replaceAll('_', ' ')}{(s(run?.state) ?? item.run) ? ` · run ${s(run?.state) ?? item.run}` : ''}</span></Field>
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
      <Section title="Questions">
        {pending ? <p className="text-[13px] text-muted-foreground">Loading…</p>
          : !data ? <p className="text-[13px] text-muted-foreground" data-questions-unavailable>Questions unavailable</p>
            : questions.length ? questions.map(q => <QuestionCard key={q.n} itemKey={item.key} n={q.n} text={q.text} answers={q.answers} />)
              : <p className="text-[13px] text-muted-foreground">No open questions</p>}
      </Section>
      {wait === 'accept' && (
        <Section title="Accept">
          <p className="text-[13px] text-muted-foreground">Read the brief, then accept it in your terminal.</p>
          <Cmd text={acceptCommand(item.key)} />
        </Section>
      )}
      <p className="note">The console is read-only: copy a command and run it in your own terminal.</p>
    </aside>
  )
}
