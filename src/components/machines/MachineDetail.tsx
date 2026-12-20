// One machine's detail on the Machines screen: Overview, Toolchains, Connectivity and Security for a workspace;
// Overview and Security for a CI VM. Read-only; every value is the factory's, fixed copy is never a measured fact.
import { TriangleAlertIcon } from 'lucide-react'
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import type { ConfigResponse, VmToolchainsResponse } from '../../api.ts'
import type { Item } from '../../data.ts'
import { toolchainCheck, type Read } from '../../machines.ts'
import {
  agoText, bytesText, ciSecurityRows, connectivityRows, durationText, tabsOf, workspaceSecurityRows, type DetailRow, type MachineCard, type Tab,
} from '../../machinesModel.ts'
import { itemHash } from '../../nav.ts'
import { NotReported, ReadState } from '../Panel.tsx'
import { Dot, StateWord, UseBar } from './MachineCard.tsx'

const KIND: Record<string, string> = { 'lima-vm': 'Lima VM' }
const HOST: Record<string, string> = { 'this-machine': 'This machine' }
const runsOn = (c: MachineCard): string | null => c.kind || c.host
  ? [c.kind ? (Object.hasOwn(KIND, c.kind) ? KIND[c.kind] : c.kind) : null, c.host ? (Object.hasOwn(HOST, c.host) ? HOST[c.host] : c.host) : null].filter(Boolean).join(' · ')
  : null

const Or = ({ v, mono }: { v: ReactNode; mono?: boolean }) => v === null || v === undefined || v === '' ? <NotReported /> : mono ? <span className="mono">{v}</span> : <>{v}</>

export interface DetailSources {
  health: unknown
  config: ConfigResponse | null
  /** status.liveStep, for the elapsed time of the step this slot runs. */
  liveStep: unknown
  items: Item[]
  toolchains: Read<VmToolchainsResponse>
  oneSlot: boolean
  /** The status read answered. */
  answered: boolean
  now: number
}

function Overview({ card, s }: { card: MachineCard; s: DetailSources }) {
  const work = card.role === 'workspace'
  const h = s.health && typeof s.health === 'object' ? s.health as Record<string, unknown> : null
  const pin = h?.harnessPin && typeof h.harnessPin === 'object' ? h.harnessPin as { pinned?: unknown; found?: unknown } : null
  const found = typeof pin?.found === 'string' ? pin.found : null
  const pinned = typeof pin?.pinned === 'string' ? pin.pinned : null
  const runner = s.config?.runner ?? null
  const step = card.liveStep
  const status = s.liveStep && typeof s.liveStep === 'object' ? s.liveStep as { key?: unknown; startedAt?: unknown } : null
  const since = step?.key && status?.key === step.key && typeof status.startedAt === 'string' ? agoText(status.startedAt, s.now) : null
  const app = step?.key ? s.items.find(i => i.key === step.key)?.app ?? null : null
  const created = card.createdAt ? agoText(card.createdAt, s.now) : null
  const running = card.state === 'running'
  return <div className="mx-dgrid">
    <dl className="mx-dl" data-overview={card.id}>
      {work && <><dt>OS</dt><dd data-field="os"><Or v={card.os ? `${card.os}${card.arch ? ` (${card.arch})` : ''}` : null} /></dd></>}
      {!work && <><dt>Arch</dt><dd data-field="arch"><Or v={card.arch} /></dd></>}
      <dt>CPU</dt><dd data-field="cpu"><Or v={card.cpus === null ? null : `${card.cpus} cores`} /></dd>
      <dt>Memory</dt><dd data-field="memory"><Or v={bytesText(card.memoryBytes)} /></dd>
      <dt>Disk</dt><dd data-field="disk"><Or v={bytesText(card.diskBytes)} /></dd>
      <dt>Runs on</dt><dd data-field="runs-on"><Or v={runsOn(card)} /></dd>
      {work ? <>
        <dt>Sandbox</dt><dd data-field="sandbox"><Or v={s.config?.sandbox?.adapter ?? null} mono /></dd>
        <dt>Agent</dt><dd data-field="agent">{found
          ? <>{runner?.harnessType && <>{runner.harnessType} </>}<span className="mono">{found}</span> <span className="mx-sub">· {pinned === null ? 'pin not reported' : pinned === found ? 'matches the pin' : <>pinned <span className="mono">{pinned}</span></>}</span></>
          : <NotReported />}</dd>
        <dt>Model</dt><dd data-field="model"><Or v={runner?.modelTier ?? null} mono /></dd>
        <dt>Run limits</dt><dd data-field="limits"><Or v={runner ? `${runner.maxTurns} turns · ${runner.timeoutMinutes} min` : null} /></dd>
        <dt>Now</dt><dd data-field="now">{step === undefined ? <NotReported /> : step === null ? 'Idle, waiting for a step'
          : <>{step.key ? <a href={itemHash('runs', step.key)}>{step.key}</a> : 'key not reported'} · {step.kind ?? 'kind not reported'} step{app && <> · {app}</>}{since && <> · started {since}</>}</>}</dd>
      </> : <>
        {card.role === 'ci-template'
          ? <><dt>Use</dt><dd data-field="use">Template: each job clones it</dd></>
          : <><dt>Created</dt><dd data-field="created"><Or v={created} /></dd></>}
      </>}
    </dl>
    <div>
      {!work ? <div className="mx-sub" data-use="not-measured">Use not measured: the factory never enters a CI job VM.</div>
        : card.state === 'stopped' || card.state === 'other' ? <div className="mx-sub">Not running.</div>
          : running && (card.memoryUsedBytes !== null || card.diskUsedBytes !== null)
            ? <><UseBar label="Memory" used={card.memoryUsedBytes} total={card.memoryBytes} /><UseBar label="Disk" used={card.diskUsedBytes} total={card.diskBytes} />
              {card.uptimeSeconds !== null && <div className="mx-sub mx-note">Up {durationText(card.uptimeSeconds)}</div>}</>
            : <div className="mx-sub" data-use="not-reported">Use not reported.</div>}
    </div>
  </div>
}

function Toolchains({ card, s }: { card: MachineCard; s: DetailSources }) {
  if (s.toolchains.state !== 'ok') return <ReadState what="Toolchains" action="vm/toolchains" read={s.toolchains} />
  const rows = card.toolchains
  const check = toolchainCheck(s.toolchains.data)
  return <>
    {rows === null ? <NotReported /> : !rows.length ? <div className="mx-sub">No app declares a toolchain.</div>
      : <div className="mx-tbl" role="table" aria-label="Toolchains: declared and in this VM">
        <div className="mx-th" role="row"><span role="columnheader">App</span><span role="columnheader">Toolchain</span><span role="columnheader">Declared</span><span role="columnheader">In this VM</span><span role="columnheader"><span className="sr-only">State</span></span></div>
        {rows.map((r, i) => (
          <div key={`${i}${r.app}${r.tool}`} role="row" className={`mx-tr${r.state === 'mismatch' ? ' bad' : ''}`} data-toolchain={`${r.app ?? ''}/${r.tool}`} data-state={r.state}>
            <span role="cell" className="mono">{r.app ?? <NotReported />}</span><span role="cell" className="mono">{r.tool}</span>
            <span role="cell" className="mono">{r.declared}</span>
            <span role="cell" className="mono">{r.state === 'unreported' ? <span className="mx-sub">not compared</span> : r.vm}</span>
            <span role="cell" title={r.state === 'mismatch' ? (r.vm === 'missing' ? 'mismatch: VM lacks it' : 'mismatch: other version') : r.state === 'match' ? 'match' : 'not compared'}>
              <Dot tone={r.state === 'mismatch' ? 'bad' : r.state === 'match' ? 'ok' : 'unk'} />
              <span className="sr-only">{r.state === 'mismatch' ? (r.vm === 'missing' ? 'mismatch: VM lacks it' : 'mismatch: other version') : r.state === 'match' ? 'match' : 'not compared'}</span>
            </span>
          </div>
        ))}
      </div>}
    <div className="mx-sub mx-note" data-check="">
      {card.found === null ? <>This slot does not report what its VM holds. </>
        : <span data-held>In this VM: {[card.found.node === undefined ? null : `node ${card.found.node ?? 'missing'}`, card.found.rust === undefined ? null : `rust ${card.found.rust ?? 'missing'}`].filter(Boolean).join(', ') || 'nothing reported'}. </span>}
      Toolchain check {check.ran ? <b data-check-status>{check.status ?? 'not reported'}</b> : 'not run'}{check.rule && <> · <span className="mono">{check.rule}</span></>}.
      {' '}Declared per app in <span className="mono">apps.&lt;app&gt;.toolchains</span>.
    </div>
  </>
}

const tagTone = (t: DetailRow['tone']) => t === 'unk' ? '' : t

function Rows({ rows, top }: { rows: DetailRow[]; top?: boolean }) {
  return <div className="mx-rows">{rows.map(r => (
    <div key={r.id} className={`mx-row${top ? ' top' : ''}`} data-row={r.id} data-tone={r.tone}>
      <Dot tone={r.tone} />
      <div className="mx-rt">
        <b>{r.title}{top && <span className={`mx-val ${tagTone(r.tone)}`}>{r.value}</span>}</b>
        <span className="mx-sub">{r.line}</span>
        {r.recommended && <span className="mx-target">Recommended: {r.recommended}</span>}
      </div>
      {!top && <span className={`mx-tag ${tagTone(r.tone)}`}>{r.value}</span>}
    </div>
  ))}</div>
}

function Security({ card, s }: { card: MachineCard; s: DetailSources }) {
  if (card.role !== 'workspace') return <Rows rows={ciSecurityRows(card, s.now)} top />
  const sec = workspaceSecurityRows(s.health)
  return <>
    {sec.off === null ? <div className="mx-sub mx-note" data-mode="not-reported">Local mode not reported.</div>
      : sec.off.length > 0 && <div className="mx-warnbox" data-protections-off={sec.off.length}><TriangleAlertIcon aria-hidden="true" />
        <div><b>{sec.mode === 'local' ? 'Local mode' : `Mode ${sec.mode ?? 'not reported'}`}: {sec.off.length} {sec.off.length === 1 ? 'protection is' : 'protections are'} off.</b> Fine for your own repos on your own machine. Turn them on before running other people's code.</div>
      </div>}
    <Rows rows={sec.rows} top />
  </>
}

export function MachineDetail({ card, tab, onTab, onBack, protectionsOff, s }: {
  card: MachineCard; tab: Tab; onTab: (t: Tab) => void; onBack: () => void; protectionsOff: string[] | null; s: DetailSources
}) {
  const tabs = tabsOf(card, protectionsOff)
  const shown = tabs.some(([t]) => t === tab) ? tab : 'overview'
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [card.id])
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const key = (e: KeyboardEvent, i: number) => {
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : null
    if (next === null) return
    e.preventDefault()
    const j = (next + tabs.length) % tabs.length
    onTab(tabs[j][0])
    refs.current[j]?.focus()
  }
  const work = card.role === 'workspace'
  return <>
    <button type="button" className="mx-back" onClick={onBack} data-mx-back>‹ Machines</button>
    <section className="mx-det" data-detail={card.id} aria-labelledby="mx-det-title">
      <div className="mx-c1">
        <h2 className="mx-big" id="mx-det-title" tabIndex={-1} ref={heading}>{card.name}</h2>
        <span className="mx-slot">{work ? card.slot !== null && !card.fromSlots ? `Slot ${card.slot}` : 'Workspace' : card.role === 'ci-template' ? 'CI template' : 'CI runner'}</span>
        <span className="mx-sp" /><StateWord card={card} />
      </div>
      <div className="mx-tabs" role="tablist" aria-label={`${card.name} details`}>
        {tabs.map(([t, label, n], i) => (
          <button key={t} type="button" role="tab" id={`mx-tab-${t}`} aria-selected={t === shown} aria-controls="mx-panel" tabIndex={t === shown ? 0 : -1}
            ref={el => { refs.current[i] = el }} onClick={() => onTab(t)} onKeyDown={e => key(e, i)} data-tab={t}>
            {label}{n > 0 && <span className="n" aria-label={`${n} to look at`}>{n}</span>}
          </button>
        ))}
      </div>
      <div className="mx-body" role="tabpanel" id="mx-panel" aria-labelledby={`mx-tab-${shown}`} data-panel={shown}>
        {shown === 'overview' && <Overview card={card} s={s} />}
        {shown === 'toolchains' && <Toolchains card={card} s={s} />}
        {shown === 'connectivity' && <Rows rows={connectivityRows(card, s.health, s.config, s.oneSlot, s.answered)} />}
        {shown === 'security' && <Security card={card} s={s} />}
      </div>
    </section>
  </>
}
