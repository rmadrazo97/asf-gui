import { CheckIcon, MinusIcon, XIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Phase, PhaseMark } from '../inbox.ts'
import { cn } from '../lib/utils.ts'

const MARK: Record<PhaseMark, { label: string; icon: ReactNode; cls: string }> = {
  done: { label: 'done', icon: <CheckIcon className="size-3.5" aria-hidden="true" />, cls: 'bg-ok-soft text-ok' },
  running: { label: 'running', icon: <span className="block size-2 rounded-full bg-primary animate-pulse" aria-hidden="true" />, cls: 'bg-accent text-primary' },
  failed: { label: 'failed', icon: <XIcon className="size-3.5" aria-hidden="true" />, cls: 'bg-bad-soft text-bad' },
  skipped: { label: 'skipped', icon: <MinusIcon className="size-3.5" aria-hidden="true" />, cls: 'bg-muted text-faint' },
  pending: { label: 'pending', icon: <span className="block size-2 rounded-full border border-border" aria-hidden="true" />, cls: 'bg-muted text-faint' },
}

/** Triage, Plan, Build and Review with a mark and a duration each; "unavailable" when there is no timeline. */
export function StepTimeline({ phases, unavailableText = 'Timeline unavailable' }: { phases: Phase[] | null; unavailableText?: string }) {
  if (!phases) return <p className="text-[13px] text-muted-foreground" data-timeline-unavailable>{unavailableText}</p>
  return (
    <ol className="grid grid-cols-4 gap-2" aria-label="Steps">
      {phases.map(p => {
        const m = MARK[p.mark]
        return (
          <li key={p.name} data-phase={p.name} data-mark={p.mark} className="flex items-center gap-2 rounded-md border border-border px-2 py-1.5">
            <span className={cn('grid size-5 shrink-0 place-items-center rounded-full', m.cls)} role="img" aria-label={m.label} title={m.label}>{m.icon}</span>
            <span className="min-w-0">
              <span className="block text-[13px] font-medium leading-tight">{p.name}</span>
              <span className="block text-xs text-muted-foreground num leading-tight">{p.duration || (p.mark === 'skipped' ? 'skipped' : '—')}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}
