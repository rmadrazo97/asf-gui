import { useState } from 'react'
import type { ConfigResponse, LearnSuggestionsResponse } from '../api.ts'
import { appLabel } from '../apps/model.ts'
import type { Item } from '../data.ts'
import { expiryTag } from '../inbox.ts'
import type { ExplainState } from '../live.ts'
import { appContexts, explainCandidates, pinnedPack, shownRead, suggestionsByApp, type Read } from '../machines.ts'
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

function Skills({ config }: { config: ConfigResponse | null }) {
  const apps = appContexts(config)
  const pack = pinnedPack(config)
  return <Card title="Skills and packs" hint="as the control repo sets them" data-card="skills">
    <dl className="kv card-b" data-field="pack">
      <dt>Pinned pack</dt>
      <dd>{pack === undefined ? <NotReported /> : pack === null ? <span className="sub">none pinned</span>
        : <><span className="mono">{pack.ref ?? 'ref not reported'}</span>{pack.commit && <span className="sub mono"> · {pack.commit.slice(0, 12)}</span>}</>}</dd>
    </dl>
    {apps === null ? <div className="card-b"><NotReported /></div>
      : !apps.length ? <div className="card-b sub">No apps configured.</div>
        : <div className="tbl-wrap"><table>
          <thead><tr><th>App</th><th>Skills</th></tr></thead>
          <tbody>{apps.map(a => (
            <tr key={a.app} data-app-skills={a.app}>
              <td className="mono">{appLabel(a.app, config)}</td>
              <td>{a.skills === null ? <NotReported /> : a.skills.length
                ? <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{a.skills.map(s => <span className="tag" key={s}>{s}</span>)}</span>
                : <span className="sub">none</span>}</td>
            </tr>
          ))}</tbody>
        </table></div>}
  </Card>
}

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

/** #context: what agents get as context per app. Read-only. */
export function Context({ config, items, reads, live, now: fixed }: { config: ConfigResponse | null; items: Item[]; reads: ContextReads; live: boolean; now?: number }) {
  const now = useNow(fixed, 1_000)
  return <>
    <div className="head"><div><h1>Context</h1><p className="lede">What agents get as context for each app: skills and the pinned pack, standing accept-rule suggestions, and the design diagrams items carry.</p></div></div>
    {!live && <p className="note" data-not-live>The factory is not live: Context shows live data only, never sample data.</p>}
    <Skills config={live ? config : null} />
    <Suggestions read={shownRead(reads.suggestions, live)} off={live && reads.suggestionsOff} now={now} />
    <Diagrams items={live ? items : []} explains={reads.explains} offline={reads.offline} />
    <p className="note">Change skills, packs or accept rules by pull request to the control repo; the console only shows them. <Status tone="mute" label="read-only" /></p>
  </>
}
