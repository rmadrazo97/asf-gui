// The Results page: the three numbers of /v1/digest `results`. Folded below them, the former Metrics view:
// KPI tiles, weekly charts from /v1/digest over 7, 30 or 90 days, and the Observability card for Langfuse export. Renders only whitelisted, sanitised fields.
import type { ReactNode } from 'react'
import type { ConsoleData, Observability, Tile, Tone } from './data.ts'
import { axisShown, digestTiles, exportSummary, RANGE_DAYS, resultsView, toCharts, type Chart, type RangeDays, type RangeView, type SeriesId } from './metrics.ts'

const TONE: Record<Tone, string> = { ok: 'p-ok', warn: 'p-warn', bad: 'p-bad', acc: 'p-acc', mute: 'p-mute' }
const COLOR: Record<SeriesId, string> = { merged: 'var(--ok)', leadTime: 'var(--info)', mergeRate: 'var(--accent)', cost: 'var(--warn)', refusals: 'var(--bad)' }

function Card({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <div className="card-h"><h2>{title}</h2>{hint && <span className="hint">{hint}</span>}</div>
      {children}
    </section>
  )
}

function TileBox({ t }: { t: Tile }) {
  return (
    <div className="kpi mtile" data-tile={t.label}>
      <span className="l">{t.label}</span>
      <span className="v">{t.value}</span>
      <span className="n">{t.note}</span>
      {t.bar && <span className={`mbar ${t.bar.tone}`} role="presentation"><span style={{ width: `${Math.round(t.bar.ratio * 100)}%` }} /></span>}
      {t.lines && t.lines.length > 0 && <span className="mlines">{t.lines.map(([st, n]) => <span key={st} className="mono">{st} {n}</span>)}</span>}
    </div>
  )
}

const fmt = (v: number, unit: Chart['unit']) =>
  unit === 'hours' ? `${v.toFixed(1)} h` : unit === 'usd' ? `$${v.toFixed(2)}` : unit === 'ratio' ? `${Math.round(v * 100)}%` : String(v)

function BarChart({ c, labels }: { c: Chart; labels: string[] }) {
  const n = Math.max(1, c.points.length)
  const max = Math.max(0, ...c.points.filter((p): p is number => p !== null))
  const w = 100 / n
  // The latest reported week; named when it is not the last week of the range.
  let li = c.points.length - 1
  while (li >= 0 && c.points[li] === null) li--
  const head = li < 0 ? '—' : `${fmt(c.points[li]!, c.unit)}${li === c.points.length - 1 ? '' : ` · ${labels[li]}`}`
  return (
    <div className="mchart" data-chart={c.id}>
      <div className="mchart-h"><span>{c.label}</span><span className="num">{head}</span></div>
      {c.reported ? <>
        <svg viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label={`${c.label} per week`}>
          <line x1="0" y1="39.5" x2="100" y2="39.5" stroke="var(--line)" vectorEffect="non-scaling-stroke" />
          {c.points.map((p, i) => {
            if (p === null) return null
            const h = max > 0 ? (p / max) * 36 : 0
            return <rect key={i} x={i * w + w * 0.2} y={39.5 - h} width={w * 0.6} height={h} fill={COLOR[c.id] ?? 'var(--accent)'}><title>{`${labels[i]}: ${fmt(p, c.unit)}`}</title></rect>
          })}
        </svg>
        <div className="maxis">{labels.map((l, i) => <span key={l}>{axisShown(i, labels.length) ? (c.points[i] === null ? `${l} –` : l) : ''}</span>)}</div>
      </> : <div className="sub" data-not-reported={c.id}>not reported by /v1/digest</div>}
    </div>
  )
}

function ObsCard({ o, sample }: { o: Observability | undefined; sample: boolean }) {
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

export function Metrics({ d, sample, range, onRange }: { d: ConsoleData; sample: boolean; range: RangeView; onRange?: (days: RangeDays) => void }) {
  const m = d.metrics
  const current = range.results[range.weeks[range.weeks.length - 1]]
  const tiles = [...(m?.tiles ?? []), ...digestTiles(current)]
  const ch = toCharts(range)
  const res = resultsView(current)
  return <div className="metrics" data-view="metrics">
    <div><h1>Results</h1><p className="lede">{res.lede}.{sample && ' Sample data.'}</p></div>
    <section className="results" aria-label="Results">
      {res.tiles.map(t => <div className="card result" key={t.label} data-result={t.label}>
        <span className="l">{t.label}</span><span className="v">{t.value}</span><span className="n">{t.note}</span>
      </div>)}
    </section>
    <details className="more">
      <summary>More numbers</summary>
      <div className="metrics">
        <div className="head">
          <p className="lede">The factory right now, and week by week.</p>
          <div className="seg" role="group" aria-label="Range">
            {RANGE_DAYS.map(days => <button key={days} type="button" aria-pressed={days === range.days} onClick={() => onRange?.(days)}>{days} days</button>)}
          </div>
        </div>
        {m ? <section className="kpis mkpis" aria-label="Key figures">{tiles.map(t => <TileBox key={t.label} t={t} />)}</section>
          : <Card title="Key figures"><div className="card-b sub">Tiles unavailable: /v1/status did not answer.</div></Card>}
        <Card title="Per week" hint={sample ? 'Sample data' : `last ${range.weeks.length} ISO week${range.weeks.length > 1 ? 's' : ''}`}>
          <div className="mcharts">{ch.charts.map(c => <BarChart key={c.id} c={c} labels={ch.labels} />)}</div>
          <div className="mcaption" data-caption>{ch.caption}</div>
        </Card>
        <ObsCard o={m?.obs} sample={sample} />
      </div>
    </details>
  </div>
}
