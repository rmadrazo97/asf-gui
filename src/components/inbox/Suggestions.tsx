import { SparklesIcon } from 'lucide-react'
import type { CSSProperties } from 'react'
import { Copy } from '../CopyCommand.tsx'
import { EntityChip } from '../bui/entity-chip.tsx'
import { TaskRow, TaskRows } from '../bui/task-rows.tsx'
import type { Suggestion } from './useSuggestions.ts'

/**
 * The factory's suggestions, under Needs you: read-only rows with the app, the route, how many briefs were accepted
 * unchanged and in how many days, and the snippet to copy. Not counted, never selected.
 */
export function Suggestions({ list, showApp, styleOf }: { list: readonly Suggestion[]; showApp: boolean; styleOf: (app: string) => CSSProperties }) {
  return (
    <section aria-label="Suggestions" data-group="Suggestions">
      <div className="inbox-divider">
        <SparklesIcon className="size-3.5 text-info" aria-hidden="true" /><h2>Suggestions</h2><span className="num text-xs text-faint">{list.length}</span><i />
      </div>
      <TaskRows className="inbox-list">
        {list.map((s, i) => (
          <TaskRow key={`${s.app} ${s.route} ${i}`} className="grid gap-1.5 px-4 py-3 hover:bg-transparent" data-suggestion>
            <span className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">
              {showApp && s.app && <EntityChip name={s.app} style={styleOf(s.app)} />}
              {s.route && <span>route <span className="mono text-foreground">{s.route}</span></span>}
              {s.accepted !== null && <span>· {s.accepted} {s.accepted === 1 ? 'brief' : 'briefs'} accepted unchanged{s.days !== null ? ` in ${s.days} days` : ''}</span>}
            </span>
            <span className="flex min-w-0 items-start gap-2">
              <pre className="mono m-0 min-w-0 flex-1 overflow-x-auto rounded-md bg-muted px-2 py-1.5 text-xs text-foreground" data-snippet>{s.snippet}</pre>
              <Copy text={s.snippet ?? ''} />
            </span>
          </TaskRow>
        ))}
      </TaskRows>
    </section>
  )
}
