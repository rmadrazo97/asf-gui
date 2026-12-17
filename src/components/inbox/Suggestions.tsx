import { SparklesIcon } from 'lucide-react'
import type { CSSProperties } from 'react'
import { Copy } from '../CopyCommand.tsx'
import { AppTag, RowIcon } from './InboxRow.tsx'
import type { Mark } from './look.ts'
import type { Suggestion } from './useSuggestions.ts'

const SPARKLE: Mark = { tone: 'a', Icon: SparklesIcon }

/**
 * The factory's suggestions, under Needs you, drawn like the rows (the mock's Suggestions group): a violet sparkle
 * square, the route as the title, how many briefs were accepted unchanged and in how many days, the app chip, and the
 * snippet to copy. Read-only: not counted, never selected, nothing opens.
 */
export function Suggestions({ list, showApp, styleOf }: { list: readonly Suggestion[]; showApp: boolean; styleOf: (app: string) => CSSProperties }) {
  return (
    <section aria-label="Suggestions" data-group="Suggestions">
      <div className="ix-div">
        <span style={{ color: 'var(--ix-violet)', display: 'inline-flex' }} aria-hidden="true"><SparklesIcon size={15} /></span><h2>Suggestions</h2>
        <span className="ix-n">{list.length}</span><i />
      </div>
      <ul className="ix-rows">
        {list.map((s, i) => (
          <li key={`${s.app} ${s.route} ${i}`} className="ix-row static" data-suggestion>
            <span className="ix-lead"><RowIcon mark={SPARKLE} /></span>
            <span className="ix-m">
              <span className="ix-tt">
                <span className="ix-t">{s.route ? <>Route <span className="mono">{s.route}</span></> : 'Suggestion'}</span>
              </span>
              {s.accepted !== null && (
                <span className="ix-d">{s.accepted} {s.accepted === 1 ? 'brief' : 'briefs'} accepted unchanged{s.days !== null ? ` in ${s.days} days` : ''}</span>
              )}
              {showApp && s.app && <span className="ix-tags"><AppTag app={s.app} style={styleOf(s.app)} /></span>}
              <span className="ix-cmdc">
                <pre className="ix-snip" data-snippet>{s.snippet}</pre>
                <Copy text={s.snippet ?? ''} />
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
