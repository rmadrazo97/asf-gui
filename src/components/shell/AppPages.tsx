// The app scope's pages that have no screen of their own yet: Pipeline, Agents, App settings and Security & access.
// Each shows what the factory sends, or a fixed list that does not depend on the app; never sample data.
import { Fragment } from 'react'
import type { ConfigResponse } from '../../api.ts'
import { useAppLabel } from '../../apps/label.ts'
import { CORE_WORKERS, PIPELINE } from '../../apps/pages.ts'
import { configApp } from '../../apps/scope.ts'
import { Copy } from '../CopyCommand.tsx'
import { Card, NotReported } from '../Panel.tsx'

function Head({ title, lede }: { title: string; lede: string }) {
  return <div className="head"><div><h1>{title}</h1><p className="lede">{lede}</p></div></div>
}

export function Pipeline({ app }: { app: string }) {
  return <>
    <Head title="Pipeline" lede="The stages every request goes through. The same for every app; read-only here." />
    <Card data-pipeline={app}>
      <ol className="pipeline">{PIPELINE.map(([id, what], i) => (
        <li key={id} data-stage={id}><span className="n" aria-hidden="true">{i + 1}</span><b className="mono">{id}</b><span className="sub">{what}</span></li>
      ))}</ol>
    </Card>
  </>
}

export function AppAgents({ app }: { app: string }) {
  const labelOf = useAppLabel()
  return <>
    <Head title="Agents" lede={`The core pack's ${CORE_WORKERS.length} workers. Each run of ${labelOf(app)} uses the ones its stage needs.`} />
    <Card data-agents-list={app}>
      <div className="list">{CORE_WORKERS.map(([id, what]) => (
        <div key={id} className="row" data-worker={id}><div className="grow"><div className="t mono">core:{id}</div><div className="sub">{what}</div></div></div>
      ))}</div>
    </Card>
  </>
}

const show = (v: unknown): string => typeof v === 'string' ? v : JSON.stringify(v)

/** One app's entry in /v1/config, as the factory sent it, and the text that asks a coding agent to change it. */
export function AppSettings({ app, config, why }: { app: string; config: ConfigResponse | null; why?: 'loading' | 'failed' }) {
  const entry = configApp(config, app)
  const ask = `Change the ${app} app in my factory: <what you want>. Edit .factory/ through the factory MCP, open the PR, don't merge.`
  return <>
    <Head title="App settings" lede="This app's configuration, as the factory applied it. Read-only: change it as code, through your coding agent." />
    <Card title="Configuration" hint={config?.appliedCommit ? `applied ${config.appliedCommit.slice(0, 7)}` : undefined} data-app-config={app}>
      {why ? <div className="card-b sub" data-read-unavailable="config">{why === 'loading' ? 'Reading /v1/config…' : 'Configuration unavailable: /v1/config did not answer.'}</div>
        : !entry ? <div className="card-b sub">The factory&apos;s configuration does not list <span className="mono">{app}</span>.</div>
          : <dl className="kv card-b">{Object.entries(entry).map(([k, v]) => <Fragment key={k}><dt className="mono">{k}</dt><dd className="mono">{show(v)}</dd></Fragment>)}</dl>}
    </Card>
    <Card title="Change it">
      <div className="card-b"><div className="cmd"><code>{ask}</code><Copy text={ask} /></div>
        <p className="sub">Paste this into your coding agent, then merge its pull request.</p></div>
    </Card>
  </>
}

const DOOR: Record<string, string> = { cli: 'CLI', console: 'Console', mcp: 'MCP', chat: 'Chat' }

/** Who may decide, and through which doors: /v1/config's decisionDoors and levels, when the factory sends them. */
export function Security({ app, config, why }: { app: string; config: ConfigResponse | null; why?: 'loading' | 'failed' }) {
  const labelOf = useAppLabel()
  const doors = config?.decisionDoors
  // `levels` is not in the /v1/config schema yet: shown only if a factory sends it.
  const levels = (config as Record<string, unknown> | null)?.levels
  const lv = levels && typeof levels === 'object' ? Object.entries(levels as Record<string, unknown>) : null
  return <>
    <Head title="Security & access" lede={`Who may decide on ${labelOf(app)}'s requests, and where. The same for every app of this factory; read-only here.`} />
    {why && <Card><div className="card-b sub" data-read-unavailable="config">{why === 'loading' ? 'Reading /v1/config…' : 'Unavailable: /v1/config did not answer.'}</div></Card>}
    {!why && <>
      <Card title="Decision doors" hint={doors ? `set by ${doors.origin}` : undefined} data-doors>
        <div className="card-b">{doors
          ? doors.doors.length ? <ul className="door-list">{doors.doors.map(d => <li key={d} className="tag" data-door={d}>{DOOR[d] ?? d}</li>)}</ul> : <span className="sub">No door: nobody can decide.</span>
          : <NotReported />}</div>
      </Card>
      <Card title="Levels" hint="ship · build · propose" data-levels>
        {lv ? <dl className="kv card-b">{lv.map(([k, v]) => <Fragment key={k}><dt className="mono">{k}</dt><dd className="mono">{Array.isArray(v) ? v.join(', ') || 'nobody' : show(v)}</dd></Fragment>)}</dl>
          : <div className="card-b"><NotReported /> <span className="sub">Without levels, only the owner decides.</span></div>}
      </Card>
    </>}
  </>
}
