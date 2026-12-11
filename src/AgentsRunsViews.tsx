// The Agents (#agents) and Runs (#runs) screens. Read-only; missing fields read "unavailable".
import { useState, type ReactNode } from 'react'
import { NA } from './chips.ts'
import { ItemDetailPanel, ItemRow, StatusChip, StepTimeline } from './components.tsx'
import type { ConsoleData, Step } from './data.ts'
import { chipValues, filterRuns, RUN_GROUPS, type AgentCard, type RunFilter, type RunView } from './runs.ts'

const show = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? NA : String(v))

function Head({ title, lede }: { title: string; lede: ReactNode }) {
  return <div className="head"><div><h1>{title}</h1><p className="lede">{lede}</p></div></div>
}

function Why({ what, d }: { what: string; d: ConsoleData }) {
  const why = d.unavailable?.config
  return why === 'loading'
    ? <div className="card-b sub" data-loading="config">{what} loading from /v1/config…</div>
    : <div className="card-b sub" data-unavailable>{what} {NA}: {why ? '/v1/config did not answer' : 'the factory API does not provide it'}.</div>
}

/* ---------- Agents ---------- */

function AgentCardView({ a, open }: { a: AgentCard; open: (key: string) => void }) {
  const steps: Step[] | null = a.now && a.now.map(s => ({ name: `${show(s.key)} · ${show(s.kind)}`, mark: 'run', took: s.elapsed ?? '', note: '' }))
  const busy = a.now === null ? null : a.now.length > 0
  return (
    <section className="card agent" data-agent={a.agent} data-lane={a.lane}>
      <div className="card-h"><h2 className="mono">{a.agent}</h2>
        <span className="hint">lane {a.lane} · {busy === null ? <StatusChip /> : <StatusChip state={busy ? 'running' : 'idle'} />}</span></div>
      <div className="card-b">
        <dl className="kv">
          <dt>Agent kit</dt><dd className="mono" data-f="agent">{a.agent}</dd>
          <dt>Intake kit</dt><dd className="mono" data-f="intake">{show(a.intake)}</dd>
          <dt>Review agent</dt><dd className="mono" data-f="review">{show(a.review)}</dd>
          <dt>Harness</dt><dd className="mono" data-f="harness">{show(a.harnessType)} {show(a.harnessVersion)}</dd>
          <dt>Model tier</dt><dd className="mono" data-f="model">{show(a.modelTier)}</dd>
          <dt>maxTurns</dt><dd className="num" data-f="maxTurns">{show(a.maxTurns)}</dd>
          <dt>timeoutMinutes</dt><dd className="num" data-f="timeoutMinutes">{show(a.timeoutMinutes)}</dd>
          <dt>Slots</dt><dd className="num" data-f="slots">{show(a.slots)}</dd>
        </dl>
      </div>
      <div className="card-b" data-f="now">
        <h3>Now</h3>
        {steps === null ? <p className="sub" data-unavailable>Live step {NA}.</p>
          : steps.length ? <StepTimeline steps={steps} /> : <p className="sub">Idle: no live step.</p>}
      </div>
      <div data-f="outcomes">
        <div className="card-b"><h3>Recent outcomes</h3>{a.outcomes === null && <p className="sub" data-unavailable>Recent outcomes {NA}.</p>}
          {a.outcomes?.length === 0 && <p className="sub">No finished runs yet.</p>}</div>
        {a.outcomes && a.outcomes.length > 0 && <div className="list">{a.outcomes.map(r => <ItemRow key={r.key} run={r} onOpen={open} />)}</div>}
      </div>
    </section>
  )
}

export function Agents({ d, initialOpen = null }: { d: ConsoleData; initialOpen?: string | null }) {
  const [openKey, setOpen] = useState<string | null>(initialOpen)
  const cards = d.agentCards ?? null
  const run = openKey ? cards?.flatMap(c => c.outcomes ?? []).find(r => r.key === openKey) : undefined
  return <>
    <Head title="Agents" lede="Each lane's agent, the runner it uses, what it is doing now and how its latest runs ended." />
    {cards === null
      ? <section className="card"><Why what="Agents" d={d} /></section>
      : cards.length === 0
        ? <section className="card"><div className="card-b sub">No lane names an agent in /v1/config.</div></section>
        : <div className="agents">{cards.map(a => <AgentCardView key={a.lane} a={a} open={setOpen} />)}</div>}
    {run && <ItemDetailPanel run={run} close={() => setOpen(null)} />}
  </>
}

/* ---------- Runs ---------- */

function Chips({ label, values, value, set }: { label: string; values: string[]; value: string | null; set: (v: string | null) => void }) {
  return (
    <div className="chips" role="group" aria-label={label} data-chips={label}>
      <span className="sub">{label}</span>
      <button type="button" aria-pressed={value === null} onClick={() => set(null)}>all</button>
      {values.map(v => <button key={v} type="button" data-chip={v} aria-pressed={value === v} onClick={() => set(value === v ? null : v)}>{v.replace('_', ' ')}</button>)}
    </div>
  )
}

const GROUP_TITLE: Record<RunView['group'], string> = { live: 'Live', waiting: 'Waiting', finished: 'Finished' }

/** The Runs screen body, controlled: filter and open run come from props, so tests can drive it. */
export function RunsBody({ runs, filter, openKey, onFilter, onOpen }: {
  runs: RunView[]; filter: RunFilter; openKey: string | null
  onFilter: (f: RunFilter) => void; onOpen: (key: string | null) => void
}) {
  const shown = filterRuns(runs, filter)
  const run = openKey ? runs.find(r => r.key === openKey) : undefined
  return <>
    <section className="card">
      <div className="card-b filters">
        <Chips label="State" values={chipValues(runs, 'state')} value={filter.state} set={state => onFilter({ ...filter, state })} />
        <Chips label="App" values={chipValues(runs, 'app')} value={filter.app} set={app => onFilter({ ...filter, app })} />
      </div>
    </section>
    {RUN_GROUPS.map(g => {
      const rows = shown.filter(r => r.group === g)
      return <section className="card" key={g} data-runs-group={g}>
        <div className="card-h"><h2>{GROUP_TITLE[g]}</h2><span className="hint">{rows.length}</span></div>
        {rows.length ? <div className="list">{rows.map(r => <ItemRow key={r.key} run={r} onOpen={onOpen} />)}</div>
          : <div className="card-b sub">None.</div>}
      </section>
    })}
    {run && <ItemDetailPanel run={run} close={() => onOpen(null)} />}
  </>
}

export function Runs({ d, initial }: { d: ConsoleData; initial?: Partial<RunFilter> & { open?: string } }) {
  const [filter, setFilter] = useState<RunFilter>({ state: initial?.state ?? null, app: initial?.app ?? null })
  const [openKey, setOpen] = useState<string | null>(initial?.open ?? null)
  const runs = d.runList ?? null
  return <>
    <Head title="Runs" lede="Every run: live first, then waiting, then finished. Cost is what the harness reports at list price, not a bill." />
    {runs === null
      ? <section className="card"><div className="card-b sub" data-unavailable>Run list {NA}: /v1/status gave no items.</div></section>
      : <RunsBody runs={runs} filter={filter} openKey={openKey} onFilter={setFilter} onOpen={setOpen} />}
  </>
}

/** Machines and Context: placeholders until their screens land (console nav v2, part B). */
export function Placeholder({ title }: { title: string }) {
  return <>
    <Head title={title} lede={`The ${title} screen is coming in a later update.`} />
    <section className="card" data-placeholder={title.toLowerCase()}><div className="card-b sub">Nothing to show here yet.</div></section>
  </>
}
