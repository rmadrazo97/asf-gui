import { answerCommand } from '../commands.ts'
import type { Answer } from '../inbox.ts'
import { Cmd } from './CopyCommand.tsx'
import { Badge } from './ui/badge.tsx'

/** One open question with its numbered answers, the recommended one marked, each with its exact CLI command. */
export function QuestionCard({ itemKey, n, text, answers }: { itemKey: string; n: number; text: string; answers: Answer[] }) {
  return (
    <section className="grid gap-2 rounded-md border border-border p-3" data-question={n}>
      <h3 className="text-[13.5px] font-medium"><span className="num text-muted-foreground">Q{n}.</span> {text}</h3>
      {answers.length ? (
        <ol className="grid gap-2">
          {answers.map((a, i) => (
            <li key={i} className="grid gap-1.5" data-answer={i + 1}>
              <div className="flex items-start gap-2 text-[13px]">
                <span className="num font-semibold text-muted-foreground">{i + 1}.</span>
                <span className="flex-1">{a.text}</span>
                {a.recommended && <Badge variant="secondary" className="bg-ok-soft text-ok" data-recommended>Recommended</Badge>}
              </div>
              <Cmd text={answerCommand(itemKey, n, a.text)} />
            </li>
          ))}
        </ol>
      ) : <p className="text-[13px] text-muted-foreground">No suggested answer.</p>}
    </section>
  )
}
