// The app scope's page that has no screen of its own yet: Security & access (App settings is src/components/settings/).
// Each shows what the factory sends, or a fixed list that does not depend on the app; never sample data.
import { Fragment } from 'react'
import type { ConfigResponse } from '../../api.ts'
import { useAppLabel } from '../../apps/label.ts'
import { Card, NotReported } from '../Panel.tsx'

function Head({ title, lede }: { title: string; lede: string }) {
  return <div className="head"><div><h1>{title}</h1><p className="lede">{lede}</p></div></div>
}

const show = (v: unknown): string => typeof v === 'string' ? v : JSON.stringify(v)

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
