import type { ToolRow } from '../../skillsApi.ts'
import { allowedText, toolGroups, toolUsers } from '../../skills.ts'

/**
 * The Tools tab: "In runs" (what an agent gets during a step, with the workers that get each) and "For your agents"
 * (the factory's MCP door). Each says whether the ceilings allow it, when the factory says so.
 */
export function ToolsView({ tools }: { tools: readonly ToolRow[] }) {
  return <div className="cx-w" data-sk-tools>
    <div className="sk-tl">
      {!tools.length && <div className="cx-empty" data-sk-no-tools>The factory lists no tools.</div>}
      {toolGroups(tools).filter(g => g.tools.length).map(g => <section key={g.group} className="sk-tg" data-tool-group={g.group} aria-label={g.title}>
        <div className="sk-h">{g.title} · {g.tools.length}</div>
        <p className="sk-tlhd">{g.lede}</p>
        <div className="sk-tgl">{g.tools.map(t => {
          const ok = allowedText(t)
          return <div key={`${t.group}:${t.name}`} className="sk-tr" data-tool={t.name} title={t.path ?? undefined}>
            <span className="sk-tn">{t.name}</span>
            <span className="sk-td">{t.description}</span>
            <span className="sk-tu">{toolUsers(t)}{ok && <span className={t.allowed ? 'sk-ok' : 'sk-no'} data-allowed={String(t.allowed)}>{ok}</span>}</span>
          </div>
        })}</div>
      </section>)}
      <p className="sk-tlhd" data-tools-code>Set in code: worker tools in <code className="sk-mono">workers/&lt;id&gt;/worker.md</code> (<code className="sk-mono">x-asf.tools</code>).</p>
    </div>
    <div className="cx-foot"><span data-tools-count>{tools.length} {tools.length === 1 ? 'tool' : 'tools'}</span></div>
  </div>
}
