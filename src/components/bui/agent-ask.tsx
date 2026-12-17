// Adapted from Beautiful UI's `agent-ask`: https://www.beautifului.dev/r/agent-ask.json (MIT licence).
// Kept: one card for what an agent asks outside a conversation, with what it would let the agent do as the heading and
// the evidence that made it ask beside it. Removed: the stacked asks that fan out, the flip, fold and connect motion, the
// tool logos and the sample asks; the console's question inputs (DecisionPanel's) go in its body. Tokens are this repo's.
import { MessageCircleQuestionIcon } from 'lucide-react'
import type { ReactNode } from 'react'

/** The questions an agent parked on its run: a heading with the count, what asked, and the inputs to answer them. */
export function AgentAsk({ heading, from, aside, children }: { heading: ReactNode; from?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label="Questions" className="grid gap-3 rounded-[var(--r)] border border-solid border-border bg-card p-4" data-agent-ask>
      <div className="flex items-start gap-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-[var(--r)] bg-muted text-muted-foreground shadow-[0_0_0_1px_var(--line)]" aria-hidden="true">
          <MessageCircleQuestionIcon className="size-4" />
        </span>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h3 className="m-0 text-[14px] font-medium leading-snug">{heading}</h3>
          {from && <p className="m-0 text-xs text-muted-foreground">{from}</p>}
        </div>
        {aside && <span className="ml-auto shrink-0">{aside}</span>}
      </div>
      {children}
    </section>
  )
}
