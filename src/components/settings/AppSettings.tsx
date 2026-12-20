// App settings (#app/<name>/settings), the approved Settings mock: how the factory runs one app, read-only. The app's
// entry of /v1/config (repository, path, triggers, display name, related apps), each value linked to its `.factory/`
// file at the applied commit. A field the entry does not carry is "Not set" in code.
import type { ConfigResponse } from '../../api.ts'
import { configApp } from '../../apps/scope.ts'
import { appHash } from '../../nav.ts'
import { appFactsOf, appPrompt, linksOf, short } from '../../settings.ts'
import { Applied, ConfigUnavailable, FileSrc, NoSrc, NotSent, Out, Refused, Row, SCard, SHead, Tag } from './parts.tsx'
import './settings.css'

/** What one trigger means; a trigger the console does not know is shown as sent, with no line. */
const TRIGGER: Record<string, string> = {
  request: 'someone asks through the CLI, MCP or console',
}

export function AppSettings({ app, config, why }: { app: string; config: ConfigResponse | null; why?: 'loading' | 'failed' }) {
  const entry = configApp(config, app)
  const links = linksOf(config)
  const sub = <><span className="mono">{app}</span> · how the factory runs this app</>
  if (why || !config) {
    return <div className="st" data-settings="app">
      <SHead title="App settings" sub={sub} config={config} prompt={appPrompt(config, app, true)} />
      <ConfigUnavailable why={why ?? 'loading'} />
    </div>
  }
  if (!entry) {
    return <div className="st" data-settings="app">
      <SHead title="App settings" sub={sub} config={config} prompt={appPrompt(config, app, false)} />
      <section className="st-card"><div className="st-empty" data-app-unlisted={app}>The factory&apos;s configuration does not list <span className="mono">{app}</span>.</div></section>
    </div>
  }
  const a = appFactsOf(entry)
  const known = a.triggers?.filter(t => Object.hasOwn(TRIGGER, t)) ?? []
  return <div className="st" data-settings="app" data-app-config={app}>
    <SHead title="App settings" sub={sub} config={config} prompt={appPrompt(config, app, true)} />
    <Refused config={config} links={links} problemsHere={false} />
    <Applied links={links} />
    <SCard title="This app" hint={<>from <span className="mono">apps.{app}</span></>} data-st-card="app">
      <Row label="Repository" data-st-row="repo" src={<FileSrc file="factory.yaml" links={links} />}>
        {a.repo ? <Out href={a.repoHref}>{a.repo}{a.repoHref ? ' ↗' : ''}</Out> : <NotSent />}
      </Row>
      <Row label="Path" data-st-row="path" src={<FileSrc file="factory.yaml" links={links} note={a.path ? undefined : 'not set'} />}
        sub={a.path ? 'The folder runs work in.' : 'The folder runs work in. Not set: the whole repo.'}>
        {a.path ? <span className="mono">{a.path}</span> : <span className="st-none">Repo root</span>}
      </Row>
      <Row label="Triggers" data-st-row="triggers" src={<NoSrc>in <span className="mono">.factory/</span>; the file depends on the tree</NoSrc>}
        sub={a.triggers === null ? undefined : a.triggers.length
          ? <>What starts a run.{known.map(t => <span key={t}> {t}: {TRIGGER[t]}.</span>)}</>
          : 'Nothing starts a run for this app.'}>
        {a.triggers === null ? <NotSent />
          : a.triggers.length ? <span className="st-tags">{a.triggers.map(t => <Tag key={t}>{t}</Tag>)}</span>
            : <span className="st-none">None</span>}
      </Row>
      <Row label="Display name" data-st-row="display" src={<FileSrc file="factory.yaml" links={links} note={a.displayName || a.color ? undefined : 'not set'} />}
        sub="The name and colour on cards and in the app menu.">
        {a.displayName ? <span>{a.displayName}</span> : <span className="st-none">Not set</span>}
        {a.color ? <span className="st-mut"> · {a.color}</span> : !a.displayName ? <span className="st-mut"> · shows <span className="mono">{app}</span></span> : null}
      </Row>
      <Row label="Related apps" data-st-row="related" src={<FileSrc file="factory.yaml" links={links} note={a.related?.length ? undefined : 'not set'} />}
        sub="Links between apps on the All apps graph.">
        {a.related?.length
          ? <span className="st-tags">{a.related.map((r, i) => <span key={r}>{i > 0 && ', '}<a className="mono" href={appHash(r, 'settings')}>{r}</a></span>)}</span>
          : <span className="st-none">None</span>}
      </Row>
      <div className="st-foot"><FileSrc file="factory.yaml" links={links} />
        <span className="st-mut">The whole app entry{links.commit ? `, at ${short(links.commit)}` : ''}</span></div>
    </SCard>
  </div>
}
