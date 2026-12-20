// #machines and #app/<name>/machines: the same factory-wide screen (the approved Machines mock). A grid of cards in two
// groups, Workspaces (the sandbox slots' VMs, where agents work) and CI runners (ci-local's VMs), the apps' CI checks
// under them, and one machine's detail at #…/machines/<id>. View only: nothing here changes anything.
import { useState, type ReactNode } from 'react'
import type { ConfigResponse, SlotsResponse, VmToolchainsResponse } from '../api.ts'
import type { Item } from '../data.ts'
import { shownRead, type CiCheckLine, type Read } from '../machines.ts'
import type { MachinesResponse } from '../machinesApi.ts'
import { noticeText, toMachines, type MachineCard as Card, type Tab } from '../machinesModel.ts'
import { machineHash } from '../nav.ts'
import { useNow } from '../useNow.ts'
import { MachineCard, Dot } from './machines/MachineCard.tsx'
import { MachineDetail } from './machines/MachineDetail.tsx'
import { ReadOnlyNote } from './ReadOnlyNote.tsx'
import './machines/machines.css'
import { OutOfDate, ReadState } from './Panel.tsx'

/** The screen's own reads. `data: null`: the factory does not serve the action (404). */
export interface MachinesReads {
  machines: Read<MachinesResponse | null>
  slots: Read<SlotsResponse | null>
  toolchains: Read<VmToolchainsResponse>
}

/** What the screen reads from /v1/status and /v1/config (the console's own 15 s reads). */
export interface MachinesStatus {
  health: unknown
  config: ConfigResponse | null
  liveStep: unknown
  dailyRuns: unknown
  items: Item[]
}

const dataOf = <T,>(r: Read<T>): T | undefined => r.state === 'ok' ? r.data : undefined

function CiChecks({ rows }: { rows: CiCheckLine[] }) {
  return <div className="mx-list" data-ci-checks>
    <div className="mx-rows">{rows.map((c, i) => {
      const tone = c.status === 'ok' ? 'ok' : c.status === 'fail' ? 'bad' : 'unk'
      return <div key={`${i}${c.app}`} className="mx-row top" data-ci={c.app ?? ''}>
        <Dot tone={tone} />
        <div className="mx-rt">
          <b className="mono">{c.app ?? 'app not reported'}</b>
          <span className="mx-sub">{c.status === 'ok' ? 'Workflows run only on GitHub\'s runners or a declared label.' : c.rule ? <span className="mono">{c.rule}</span> : 'The CI credential check of this app\'s workflows.'}</span>
          {c.failures.map((f, j) => (
            <span key={j} className="mx-sub" data-failure><span className="mono">{f.file ?? 'file not reported'}{f.line !== null && `:${f.line}`}</span>{f.rule && ` · ${f.rule}`}{f.fix && ` · fix: ${f.fix}`}</span>
          ))}
        </div>
        <span className={`mx-tag ${tone === 'unk' ? '' : tone}`}>{c.status === 'ok' ? 'OK' : c.status === 'fail' ? 'Failing' : c.status ?? 'Not reported'}</span>
      </div>
    })}</div>
  </div>
}

function Group({ title, sub, cards, now, onOpen, children, ...rest }: {
  title: string; sub: string; cards: Card[]; now: number; onOpen: (id: string) => void; children?: ReactNode; [data: `data-${string}`]: string
}) {
  return <section aria-label={title} {...rest}>
    <h2 className="mx-gh">{title} <span className="mx-sub">{cards.length}</span><span className="mx-gs mx-sub">{sub}</span></h2>
    {cards.length > 0 && <div className="mx-grid">{cards.map(c => <MachineCard key={c.id} card={c} now={now} onOpen={onOpen} />)}</div>}
    {children}
  </section>
}

/** Goes to a Machines hash: the browser's history keeps it, so Back returns to the grid. */
const go = (hash: string) => { if (typeof location !== 'undefined' && location.hash !== hash) location.hash = hash }

export function Machines({ status, reads, live, answered = live, now: fixed, app = null, selected = null }: {
  status: MachinesStatus; reads: MachinesReads; live: boolean; now?: number
  /** The status read answered on its last try (the console's link is live); default: `live`. */
  answered?: boolean
  /** The app scope the screen is shown in (the hash keeps it); the screen itself is factory-wide. */
  app?: string | null
  /** The machine whose detail is open (from the hash). */
  selected?: string | null
}) {
  const now = useNow(fixed, 1_000)
  const [tab, setTab] = useState<Tab>('overview')
  const machines = shownRead(reads.machines, live)
  const slots = shownRead(reads.slots, live)
  const toolchains = shownRead(reads.toolchains, live)
  const health = live ? status.health : undefined
  const model = toMachines({
    machines: dataOf(machines), slots: dataOf(slots), toolchains: dataOf(toolchains),
    health, liveStep: live ? status.liveStep : undefined,
  })
  const open = (id: string, t: Tab = 'overview') => { setTab(t); go(machineHash(app, id)) }
  const all = [...model.workspaces, ...model.ci]
  const card = selected ? all.find(c => c.id === selected) ?? null : null
  const off = model.protectionsOff
  const first = model.workspaces[0] ?? null
  const runs = live && status.dailyRuns && typeof status.dailyRuns === 'object' ? status.dailyRuns as { used?: unknown; cap?: unknown } : null
  const runsText = typeof runs?.used === 'number' && typeof runs.cap === 'number' ? `runs today ${runs.used} of ${runs.cap}` : 'runs today not reported'
  const slotsText = model.slotCount === null ? 'slots not reported'
    : `${model.slotCount} ${model.slotCount === 1 ? 'slot' : 'slots'}, ${model.working === null ? 'working not reported' : `${model.working} working`}`
  const notice = noticeText(model.notice)
  const showCi = model.ci.length > 0 || (model.ciChecks?.length ?? 0) > 0

  return <div className="mx" data-view-machines>
    <div className="mx-head">
      <div>
        <h1>Machines</h1>
        <div className="mx-sub" data-summary>Where agents and checks run · {slotsText} · {runsText}</div>
      </div>
      {off && off.length > 0 && (first
        ? <button type="button" className="mx-chip warn" data-protections-chip onClick={() => open(first.id, 'security')}>{off.length} {off.length === 1 ? 'protection' : 'protections'} off</button>
        : <span className="mx-chip warn" data-protections-chip>{off.length} {off.length === 1 ? 'protection' : 'protections'} off</span>)}
      <ReadOnlyNote label="Read-only" variant="pill" data-ro="head"><ReadOnlyText /></ReadOnlyNote>
    </div>
    {!live && <p className="note" data-not-live>The factory is not live: Machines shows live data only, never sample data.</p>}
    <div className="mx-notes">
      {machines.state === 'ok' ? <OutOfDate action="machines" read={machines} now={now} /> : <ReadState what="Machines" action="machines" read={machines} />}
      {slots.state === 'ok' ? <OutOfDate action="slots" read={slots} now={now} /> : <ReadState what="Slots" action="slots" read={slots} />}
      {toolchains.state === 'ok' ? <OutOfDate action="vm/toolchains" read={toolchains} now={now} /> : <ReadState what="Toolchains" action="vm/toolchains" read={toolchains} />}
      {notice && <div className="mx-sub" data-notice={model.notice?.kind === 'reason' ? model.notice.reason : 'not-served'}>{notice}</div>}
    </div>
    {selected ? (card
      ? <MachineDetail card={card} tab={tab} onTab={setTab} onBack={() => go(machineHash(app, null))} protectionsOff={off}
        s={{ health, config: live ? status.config : null, liveStep: live ? status.liveStep : undefined, items: status.items, toolchains, oneSlot: model.oneSlot, answered: live && answered, now }} />
      : <>
        <button type="button" className="mx-back" onClick={() => go(machineHash(app, null))} data-mx-back>‹ Machines</button>
        {/* Only both reads answering can say a machine is not there; otherwise the read lines above say why. */}
        {machines.state === 'ok' && slots.state === 'ok' && <div className="card card-b sub" data-machine-missing>No machine named <span className="mono">{selected}</span> is reported now.</div>}
      </>)
      : <>
        {model.workspaces.length > 0
          ? <Group title="Workspaces" sub="agents work here, one step per slot" cards={model.workspaces} now={now} onOpen={id => open(id)} data-group="workspaces" />
          : model.slotCount === 0 && <div className="mx-sub" data-group="workspaces">No workspace is reported.</div>}
        {showCi && <Group title="CI runners" sub="the VMs ci-local runs this repo's check jobs in" cards={model.ci} now={now} onOpen={id => open(id)} data-group="ci">
          {model.ciChecks && model.ciChecks.length > 0 && <>
            <h3 className="mx-gh">CI checks <span className="mx-gs mx-sub">the CI credential check of each app's workflows, not results from these VMs</span></h3>
            <CiChecks rows={model.ciChecks} />
          </>}
        </Group>}
        <div className="mx-foot mx-sub"><ReadOnlyNote label="View only in this version: managed as code in the factory" variant="line" data-ro="foot"><ReadOnlyText /></ReadOnlyNote></div>
      </>}
  </div>
}

/** The Read-only note's fixed copy: what this version does and where machines are managed. */
function ReadOnlyText() {
  return <><b>View only, for now.</b> This first version shows machines; it changes nothing. They are managed as code:
    policy, toolchains and runners in <span className="mono">.factory/factory.yaml</span> by pull request; workspace slots
    at setup (<span className="mono">--slots</span>, 1 to 4) and the VMs with <span className="mono">factory up</span>; CI
    runners in <span className="mono">core/scripts/ci-local/runners.yaml</span> with <span className="mono">ci-local.sh apply</span>,
    their label in policy <span className="mono">ciRunners</span>.</>
}
