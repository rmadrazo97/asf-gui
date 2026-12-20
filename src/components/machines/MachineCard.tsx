// One machine on the Machines grid: a button that opens its detail. Every value is the factory's; what it does not
// report says so.
import { CircleDotIcon } from 'lucide-react'
import { agoText, bytesText, durationText, percentOf, specText, type MachineCard as Card } from '../../machinesModel.ts'

export const Dot = ({ tone }: { tone: 'ok' | 'warn' | 'bad' | 'unk' | 'busy' }) => <span className={`mx-dot ${tone}`} aria-hidden="true" />

/** The VM's state as limactl says it, or the slot's VM check when the machines read did not list it. */
export function StateWord({ card }: { card: Card }) {
  if (card.state === 'running') return <span className="mx-st" data-state="running"><Dot tone="ok" />Running</span>
  if (card.state === 'stopped') return <span className="mx-st" data-state="stopped"><Dot tone="unk" />Stopped</span>
  if (card.state === 'other') return <span className="mx-st" data-state="other"><Dot tone="unk" />Not reported</span>
  return <span className="mx-st" data-state="vm-check"><Dot tone={card.vm === 'ok' ? 'ok' : card.vm === 'fail' ? 'bad' : 'unk'} />{card.vm ? `VM ${card.vm}` : 'Not reported'}</span>
}

/** A use bar: "512 MB of 5.8 GB"; nothing when either is not reported. */
export function UseBar({ label, used, total }: { label: string; used: number | null; total: number | null }) {
  const p = percentOf(used, total)
  if (p === null) return null
  return <div className="mx-bar" data-bar={label.toLowerCase()}>
    <div className="mx-bl"><span>{label}</span><span className="mx-sub">{bytesText(used)} of {bytesText(total)}</span></div>
    <div className="mx-bt" role="img" aria-label={`${label}: ${p}% used`}><i style={{ width: `${Math.max(p, used ? 2 : 0)}%` }} /></div>
  </div>
}

/** The workspace's step, as text only: "Idle", "GH-12 · build step", or not reported. */
export function StepText({ card }: { card: Card }) {
  if (card.liveStep === undefined) return <span className="mx-sub" data-step="unknown">Step not reported</span>
  if (card.liveStep === null) return <span className="mx-sub" data-step="idle">Idle</span>
  return <span className="mx-work" data-step={card.liveStep.key ?? ''}><Dot tone="busy" />{card.liveStep.key ?? 'key not reported'} · {card.liveStep.kind ?? 'kind not reported'} step</span>
}

export function MachineCard({ card, now, onOpen }: { card: Card; now: number; onOpen: (id: string) => void }) {
  const work = card.role === 'workspace'
  const running = card.state === 'running'
  const off = card.state === 'stopped' || card.state === 'other'
  const created = card.createdAt ? agoText(card.createdAt, now) : null
  return <button type="button" className={`mx-card${off ? ' off' : ''}`} onClick={() => onOpen(card.id)} data-machine={card.id} data-role={card.role}
    {...(card.slot !== null ? { 'data-slot': String(card.slot) } : {})} aria-label={`${card.name}${work && card.slot !== null && !card.fromSlots ? `, slot ${card.slot}` : ''}: open its detail`}>
    <div className="mx-c1">
      <span className="mx-name" title={card.name}>{card.name}</span>
      {work && card.slot !== null && !card.fromSlots && <span className="mx-slot">Slot {card.slot}</span>}
      <span className="mx-sp" />
      {card.mismatch ? <span className="mx-tag bad" data-mismatch>Toolchain mismatch</span> : <StateWord card={card} />}
    </div>
    <div className="mx-spec">{work && <CircleDotIcon aria-hidden="true" />}<span>{specText(card, work)}</span></div>
    {work && (running
      ? (percentOf(card.memoryUsedBytes, card.memoryBytes) === null && percentOf(card.diskUsedBytes, card.diskBytes) === null
        ? <div className="mx-sub" data-use="not-reported">Use not reported</div>
        : <><UseBar label="Memory" used={card.memoryUsedBytes} total={card.memoryBytes} /><UseBar label="Disk" used={card.diskUsedBytes} total={card.diskBytes} /></>)
      : <div className="mx-sub" data-use={card.state === 'stopped' ? 'not-running' : 'not-reported'}>{card.state === 'stopped' ? 'Not running' : 'Use not reported'}</div>)}
    <div className="mx-c3">
      {work ? <StepText card={card} />
        : <span className="mx-sub">{card.role === 'ci-template' ? 'Template: each job clones it' : created ? `created ${created}` : 'Created not reported'}</span>}
      <span className="mx-sp" />
      {work && card.uptimeSeconds !== null && running && <span className="mx-sub">up {durationText(card.uptimeSeconds)}</span>}
    </div>
  </button>
}
