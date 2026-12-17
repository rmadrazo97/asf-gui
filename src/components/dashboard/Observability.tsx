// The export card at the bottom of Overview (PRD §4.5), reduced to the mock's card shape: the Langfuse export health
// check, the OTLP host (origin only), and the recent runs that carry a trace: a link only when the factory sends one.
// Runs without a trace are left out (the mock has no per-run table). The runs have no app, so with an app picked the
// card says "all apps" (AC 5).
import type { ReactNode } from 'react'
import type { Observability, Tone } from '../../data.ts'
import { exportSummary } from '../../metrics.ts'
import { AllAppsChip, SourceChip } from './chips.tsx'

const TONE: Record<Tone, string> = { ok: 'p-ok', warn: 'p-warn', bad: 'p-bad', acc: 'p-acc', mute: 'p-mute' }

function Card({ sub, allApps, chip = true, children }: { sub: string; allApps?: boolean; chip?: boolean; children: ReactNode }) {
  return (
    <section className="relative rounded-[18px] border border-solid border-border bg-card px-5 pt-[18px] pb-4" data-obs>
      <header className="mb-2 flex items-start justify-between gap-2.5">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold leading-[22px] text-foreground">Observability{allApps && <AllAppsChip />}</h2>
          <p className="mt-[3px] text-[12.5px] leading-[18px] text-muted-foreground">{sub}</p>
        </div>
        {chip && <SourceChip source="Factory status" detail="/v1/status · health.export" />}
      </header>
      {children}
    </section>
  )
}

const ROW = 'grid grid-cols-[150px_minmax(0,1fr)] items-center gap-3.5 text-[13.5px] leading-5'

/** `allApps`: one app is picked, and these runs and this export are the whole factory's. */
export function ObsCard({ o, sample, allApps = false }: { o: Observability | undefined; sample: boolean; allApps?: boolean }) {
  if (sample) {
    return <Card sub="Langfuse · Sample data" chip={false}><p className="text-[13px] text-muted-foreground">export off · Langfuse not configured</p></Card>
  }
  if (!o) return <Card sub="Langfuse export" allApps={allApps}><p className="text-[13px] text-muted-foreground">Observability unavailable: /v1/status did not answer.</p></Card>
  const x = exportSummary(o)
  const traced = o.runs.filter(r => r.traceUrl || r.traceId)
  return (
    <Card sub="Langfuse export, from the factory's health check" allApps={allApps}>
      <div className="mt-1.5 grid gap-3">
        <div className={ROW}><span className="text-foreground">Export</span>
          <span className="flex flex-wrap items-center gap-2 text-muted-foreground">
            <span className={`pill ${TONE[x.onTone]}`} data-export={x.value}>{x.value}</span>
            {x.backlog ?? 'backlog not reported'}
            {x.oldest && <> · <span className={x.oldestWarn ? 'pill p-warn' : undefined} data-oldest-warn={x.oldestWarn || undefined}>{x.oldest}</span></>}
          </span>
        </div>
        <div className={ROW}><span className="text-foreground">OTLP host</span><span className="mono truncate text-muted-foreground">{o.host ?? 'not reported'}</span></div>
        {traced.length > 0 && <ul aria-label="Recent traces" className="grid gap-2 border-0 border-t border-solid border-border pt-3">
          {traced.map(r => (
            <li key={r.key} className={ROW} data-run={r.key}>
              <span className="mono truncate text-muted-foreground">{r.key}</span>
              <span className="flex min-w-0 items-center justify-between gap-3">
                <span className="truncate text-foreground">{r.title}</span>
                {r.traceUrl
                  ? <a href={r.traceUrl} target="_blank" rel="noreferrer" className="shrink-0 text-[12.5px]">Langfuse trace</a>
                  : <span className="shrink-0 text-[12.5px] text-muted-foreground">trace <span className="mono">{r.traceId}</span> · no Langfuse link reported</span>}
              </span>
            </li>
          ))}
        </ul>}
      </div>
    </Card>
  )
}
