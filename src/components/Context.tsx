import { useState } from 'react'
import type { ConfigResponse, LearnSuggestionsResponse } from '../api.ts'
import type { Item } from '../data.ts'
import { expiryTag } from '../inbox.ts'
import type { ExplainState } from '../live.ts'
import { explainCandidates, shownRead, suggestionsByApp, type Read } from '../machines.ts'
import type { Fetch } from '../useItemDetail.ts'
import { ContextBrowser } from './context/ContextBrowser.tsx'
import { DiagramView } from './DiagramView.tsx'
import { useNow } from '../useNow.ts'
import { Card, NotReported, OutOfDate, Status } from './Panel.tsx'

export interface ContextReads {
  suggestions: Read<LearnSuggestionsResponse>
  /** Explain reads by item key, for the items checked. */
  explains: Record<string, ExplainState>
  /** The console is offline: items not checked yet are not being read. */
  offline?: boolean
  /** The factory answered learn/suggestions with 404 (or the door refused it): suggestions are not turned on there. */
  suggestionsOff?: boolean
}

/** "1 item", "3 items". */
const itemCount = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`

/** "expires in 83 days" when the date can be read; the date as sent otherwise. */
const expiryText = (expires: string, now: number): string => expiryTag(expires, now)?.text ?? `expires ${expires}`

function Suggestions({ read, off, now }: { read: Read<LearnSuggestionsResponse>; off?: boolean; now: number }) {
  const title = 'Accept-rule suggestions'
  if (off) return <Card title={title} data-card="suggestions"><div className="card-b sub" data-suggestions-off>Suggestions are not turned on on this factory.</div></Card>
  if (read.state === 'loading') return <Card title={title}><div className="card-b sub" data-loading="learn/suggestions">Loading suggestions…</div></Card>
  if (read.state !== 'ok') return <Card title={title}><div className="card-b sub" data-read-unavailable="learn/suggestions">
    Suggestions unavailable: {read.state === 'unreachable' ? "the factory can't be reached" : 'the factory did not answer'}.
  </div></Card>
  const by = suggestionsByApp(read.data)
  return <Card title={title} hint="briefs you accepted unchanged; adding the rule is a pull request" data-card="suggestions">
    <OutOfDate action="learn/suggestions" read={read} now={now} className="card-b" />
    {by === null ? <div className="card-b"><NotReported /></div>
      : !by.size ? <div className="card-b sub">No standing suggestions.</div>
        : <div className="list">{[...by].map(([app, list]) => list.map((s, i) => (
          <div className="row" key={`${app}${i}`} data-suggestion={app ?? ''}>
            <div className="grow">
              <div className="t"><span className="mono">{app ?? 'app not reported'}</span> · {s.route ? <>Route <span className="mono">{s.route}</span></> : 'route not reported'}</div>
              <div className="sub">
                {typeof s.accepted === 'number' ? `${s.accepted} ${s.accepted === 1 ? 'brief' : 'briefs'} accepted unchanged` : 'accepted count not reported'}
                {typeof s.days === 'number' && ` in ${s.days} days`}
                {s.rule && typeof s.rule === 'object'
                  ? <> · the rule covers {Array.isArray(s.rule.routes) && s.rule.routes.length ? <><span className="mono">{s.rule.routes.join(', ')}</span> requests</> : 'routes not reported'}
                    {' '}and {typeof s.rule.expires === 'string' && s.rule.expires ? expiryText(s.rule.expires, now) : 'its expiry is not reported'}</>
                  : <> · rule not reported</>}
              </div>
              {typeof s.snippet === 'string' ? <pre className="file">{s.snippet}</pre> : <div className="sub">snippet not reported</div>}
            </div>
          </div>
        )))}</div>}
  </Card>
}

function Diagrams({ items, explains, offline }: { items: Item[]; explains: Record<string, ExplainState>; offline?: boolean }) {
  const [open, setOpen] = useState<string | null>(null)
  const checked = explainCandidates(items)
  const pending = checked.filter(i => !explains[i.key] || explains[i.key].state === 'loading').length
  const found = checked.filter(i => explains[i.key]?.state === 'ok')
  const failed = checked.filter(i => explains[i.key]?.state === 'unavailable').length
  return <Card title="Explain diagrams" hint={checked.length === 1 ? 'checked the most recent item' : `checked the ${checked.length} most recent items`} data-card="diagrams">
    {!checked.length ? <div className="card-b sub">No items to check.</div> : <>
      {pending > 0 && (offline
        ? <div className="card-b sub" data-read-unavailable="explain">{itemCount(pending)} not checked for a diagram: the factory can't be reached.</div>
        : <div className="card-b sub" data-loading="explain">Checking {itemCount(pending)} for a diagram…</div>)}
      {!found.length && !pending && <div className="card-b sub">No item has a design diagram yet.</div>}
      <div className="list">{found.map(i => {
        const e = explains[i.key]
        const title = e.state === 'ok' && typeof e.view?.doc?.title === 'string' ? e.view.doc.title : null
        const href = `/v1/items/${i.key}/explain.json`
        return <div key={i.key} data-explain={i.key}>
          <div className="row">
            <div className="grow">
              <div className="t"><span className="tag">{i.key}</span> {title ?? i.title}</div>
              <div className="sub">{i.app ?? 'app not reported'} · <a href={href} target="_blank" rel="noreferrer">diagram data</a></div>
            </div>
            <button type="button" className="theme-btn" aria-expanded={open === i.key} onClick={() => setOpen(open === i.key ? null : i.key)}>
              {open === i.key ? 'Hide diagram' : 'Show diagram'}
            </button>
          </div>
          {open === i.key && <div className="card-b"><DiagramView explain={e} /></div>}
        </div>
      })}</div>
      {failed > 0 && <div className="card-b sub">{itemCount(failed)} could not be checked: the factory did not answer.</div>}
    </>}
  </Card>
}

/** #context (Factory settings): the cross-app cards, accept-rule suggestions and explain diagrams. Read-only. */
export function Context({ items, reads, live, now: fixed }: { items: Item[]; reads: ContextReads; live: boolean; now?: number }) {
  const now = useNow(fixed, 1_000)
  return <>
    <div className="head"><div><h1>Context</h1><p className="lede">Standing accept-rule suggestions and the design diagrams items carry, across every app.</p></div></div>
    {!live && <p className="note" data-not-live>The factory is not live: Context shows live data only, never sample data.</p>}
    <p className="note" data-open-an-app>Open an app to browse its context files.</p>
    <Suggestions read={shownRead(reads.suggestions, live)} off={live && reads.suggestionsOff} now={now} />
    <Diagrams items={live ? items : []} explains={reads.explains} offline={reads.offline} />
    <p className="note">Change accept rules by pull request to the control repo; the console only shows them. <Status tone="mute" label="read-only" /></p>
  </>
}

/** The accept-rule suggestions read as a count; null while not read. */
const suggestionCount = (read: Read<LearnSuggestionsResponse>): number | null => {
  if (read.state !== 'ok') return null
  const by = suggestionsByApp(read.data)
  return by === null ? null : [...by.values()].reduce((n, l) => n + l.length, 0)
}

/**
 * #app/<name>/context: the app's context files (short, medium and long memory) in one browser. The footer opens the
 * app's accept-rule suggestions in a dialog, unless the factory has none turned on. Live data only.
 */
export function AppContext({ app, config, reads, live, offline, now: fixed, f }: {
  app: string; config: ConfigResponse | null; reads: ContextReads; live: boolean; offline?: boolean; now?: number; f?: Fetch
}) {
  const now = useNow(fixed, 30_000)
  if (!live) return <p className="note" data-not-live>The factory is not live: Context shows live data only, never sample data.</p>
  const read = shownRead(reads.suggestions, live)
  const suggestions = reads.suggestionsOff ? null : { count: suggestionCount(read), card: <Suggestions read={read} now={now} /> }
  return <ContextBrowser app={app} config={config} live={!offline} now={now} suggestions={suggestions} {...(f ? { f } : {})} />
}
