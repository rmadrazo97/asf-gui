import { customAnswerPattern, recommendedPart } from '../commands.ts'
import { Badge } from './ui/badge.tsx'

/**
 * One question parked on the run: its text, the recommended answer and the `N --recommended` part
 * of the combined command; and the pattern for an own answer (it goes in the same one command).
 */
export function QuestionCard({ itemKey, n, text, recommended }: { itemKey: string; n: number; text: string; recommended: string }) {
  return (
    <section className="wrap-anywhere grid gap-2 rounded-md border border-border p-3" data-question={n}>
      <h3 className="text-[13.5px] font-medium"><span className="num text-muted-foreground">Q{n}.</span> {text}</h3>
      {recommended.trim() ? (
        <div className="flex items-start gap-2 text-[13px]" data-recommended-answer>
          <Badge variant="secondary" className="bg-ok-soft text-ok" data-recommended>Recommended</Badge>
          <span className="flex-1">{recommended}</span>
          <code className="mono text-xs text-muted-foreground" data-part>{recommendedPart(n)}</code>
        </div>
      ) : <p className="text-[13px] text-muted-foreground">No recommended answer.</p>}
      <p className="text-xs text-muted-foreground" data-custom>
        Your own answer: <code className="mono">{customAnswerPattern(itemKey, n)}</code>. All questions go in one command.
      </p>
    </section>
  )
}

/** A question in the brief with its suggested answer. Accepting the brief records no answer. */
export function BriefQuestionCard({ n, text, suggested }: { n: number; text: string; suggested: string | null }) {
  return (
    <section className="wrap-anywhere grid gap-2 rounded-md border border-border p-3" data-brief-question={n}>
      <h3 className="text-[13.5px] font-medium"><span className="num text-muted-foreground">{n}.</span> {text}</h3>
      {suggested
        ? <p className="flex items-start gap-2 text-[13px]" data-suggested><Badge variant="secondary" className="bg-ok-soft text-ok">Suggested</Badge><span className="flex-1">{suggested}</span></p>
        : <p className="text-[13px] text-muted-foreground">No suggested answer.</p>}
    </section>
  )
}
