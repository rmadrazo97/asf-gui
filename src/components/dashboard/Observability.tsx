// The Observability (export) card, moved from the Results page unchanged (PRD §4.5): the Langfuse export health
// check, the OTLP host (origin only) and the recent runs with a trace link only when the factory sends one.
import type { ReactNode } from 'react'
import type { Observability, Tone } from '../../data.ts'
import { exportSummary } from '../../metrics.ts'

const TONE: Record<Tone, string> = { ok: 'p-ok', warn: 'p-warn', bad: 'p-bad', acc: 'p-acc', mute: 'p-mute' }

function Card({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <div className="card-h"><h2>{title}</h2>{hint && <span className="hint">{hint}</span>}</div>
      {children}
    </section>
  )
}

export function ObsCard({ o, sample }: { o: Observability | undefined; sample: boolean }) {
  if (sample) {
    return <Card title="Observability" hint="Langfuse · Sample data"><div className="card-b sub">export off · Langfuse not configured</div></Card>
  }
  if (!o) return <Card title="Observability" hint="Langfuse"><div className="card-b sub">Observability unavailable: /v1/status did not answer.</div></Card>
  const x = exportSummary(o)
  return (
    <Card title="Observability" hint="Langfuse, via the export health check">
      <div className="hl"><span className="name">export</span><span className={`pill ${TONE[x.onTone]}`} data-export={x.value}>{x.value}</span>
        <span className="detail">
          {x.backlog ?? 'backlog not reported'}
          {x.oldest && <> · <span className={x.oldestWarn ? 'pill p-warn' : undefined} data-oldest-warn={x.oldestWarn || undefined}>{x.oldest}</span></>}
        </span>
      </div>
      <div className="hl"><span className="name">OTLP host</span><span className="mono">{o.host ?? 'not reported'}</span><span /></div>
      <div className="list" aria-label="Recent runs">
        {o.runs.length === 0 && <div className="row sub">No recent runs.</div>}
        {o.runs.map(r => (
          <div className="row" key={r.key}>
            <span className="tag">{r.key}</span>
            <div className="grow"><div className="t">{r.title}</div><div className="sub">{r.state}</div></div>
            {r.traceUrl
              ? <a href={r.traceUrl} target="_blank" rel="noreferrer">Langfuse trace</a>
              : r.traceId
                ? <span className="sub">trace <span className="mono">{r.traceId}</span> · no Langfuse link reported</span>
                : <span className="sub">no trace</span>}
          </div>
        ))}
      </div>
    </Card>
  )
}
