import type { SlotsResponse, VmToolchainsResponse } from '../api.ts'
import { ciChecksOf, localModeOf, toolchainCheck, toSlotCards, toToolchainRows, type Read } from '../machines.ts'
import { Card, NotReported, Status, StatusRow, StatusWord } from './Panel.tsx'

export interface MachinesReads { slots: Read<SlotsResponse>; toolchains: Read<VmToolchainsResponse> }

function ReadState({ what, action, read }: { what: string; action: string; read: Read<unknown> }) {
  return read.state === 'loading'
    ? <div className="card-b sub" data-loading={action}>{what} loading from /v1/{action}…</div>
    : <div className="card-b sub" data-read-unavailable={action}>{what} unavailable: /v1/{action} did not answer.</div>
}

function Slots({ read }: { read: Read<SlotsResponse> }) {
  if (read.state !== 'ok') return <Card title="Sandbox slots"><ReadState what="Slots" action="slots" read={read} /></Card>
  const cards = toSlotCards(read.data)
  if (!cards) return <Card title="Sandbox slots"><div className="card-b"><NotReported /></div></Card>
  if (!cards.length) return <Card title="Sandbox slots"><div className="card-b sub">No sandbox slots.</div></Card>
  return <div className="slots">{cards.map((s, i) => (
    <Card key={`${i}-${s.slot}`} title={s.slot === null ? 'slot' : `slot ${s.slot}`} hint={s.rule ?? undefined} data-slot={s.slot === null ? 'unknown' : String(s.slot)}>
      <dl className="kv card-b">
        <dt>VM</dt><dd data-field="vm"><StatusWord status={s.vm} /></dd>
        <dt>Toolchains</dt><dd data-field="toolchains" className="mono">
          {s.toolchains === undefined ? <NotReported /> : s.toolchains === null ? <span className="sub">unknown</span>
            : s.toolchains.length ? s.toolchains.join(', ') : <span className="sub">none</span>}
        </dd>
        <dt>Login</dt><dd data-field="login"><StatusWord status={s.login} /></dd>
        <dt>Live step</dt><dd data-field="liveStep">
          {s.liveStep === undefined ? <NotReported /> : s.liveStep === null ? <span className="sub">idle</span>
            : <><span className="tag">{s.liveStep.key ?? 'key not reported'}</span> <span className="mono">{s.liveStep.kind ?? 'kind not reported'}</span></>}
        </dd>
      </dl>
    </Card>
  ))}</div>
}

function Toolchains({ read }: { read: Read<VmToolchainsResponse> }) {
  if (read.state !== 'ok') return <Card title="Toolchains: declared and in the VM"><ReadState what="Toolchains" action="vm/toolchains" read={read} /></Card>
  const rows = toToolchainRows(read.data)
  const check = toolchainCheck(read.data)
  const hint = <>check {check.ran ? <StatusWord status={check.status} /> : <span>not run</span>}{check.rule && <> · <span className="mono">{check.rule}</span></>}</>
  return <Card title="Toolchains: declared and in the VM" hint={hint}>
    {rows === null ? <div className="card-b"><NotReported /></div>
      : !rows.length ? <div className="card-b sub">No app declares a toolchain.</div>
        : <div className="tbl-wrap"><table>
          <thead><tr><th>App</th><th>Toolchain</th><th>Declared</th><th>In the VM</th><th>State</th></tr></thead>
          <tbody>{rows.map((r, i) => (
            <tr key={`${i}${r.app}${r.tool}`} className={r.state === 'mismatch' ? 'tc-mismatch' : undefined} data-toolchain={`${r.app ?? ''}/${r.tool}`} data-state={r.state}>
              <td className="mono">{r.app ?? <NotReported />}</td><td className="mono">{r.tool}</td><td className="mono">{r.declared}</td>
              <td className="mono">{r.vm ?? <NotReported />}</td>
              <td>{r.state === 'mismatch'
                ? <Status tone="bad" label={r.vm === 'missing' ? 'mismatch: VM lacks it' : 'mismatch: other version'} />
                : r.state === 'match' ? <Status tone="ok" label="match" /> : <span className="sub">not compared</span>}</td>
            </tr>
          ))}</tbody>
        </table></div>}
  </Card>
}

/** #machines: sandbox slots, toolchains declared against the VM, factory mode and CI runner checks. Read-only. */
export function Machines({ health, reads, live }: { health: unknown; reads: MachinesReads; live: boolean }) {
  const mode = live ? localModeOf(health) : undefined
  const ci = live ? ciChecksOf(health) : null
  return <>
    <div className="head"><div><h1>Machines</h1><p className="lede">The sandbox setup: each slot's VM, the toolchains apps declare against what the VM holds, the factory's mode and each app's CI runner check.</p></div></div>
    {!live && <p className="note" data-not-live>The factory is not live: Machines shows live data only, never sample data.</p>}
    <Slots read={live ? reads.slots : { state: 'failed' }} />
    <Toolchains read={live ? reads.toolchains : { state: 'failed' }} />
    <Card title="Factory mode" hint="status.health.localMode" data-card="mode">
      <div className="health">
        <StatusRow name="mode" data-field="mode">{mode?.mode ? <Status tone="warn" label={mode.mode} /> : <NotReported />}</StatusRow>
        <StatusRow name="route" data-field="route">{mode?.route ? <span className="mono">{mode.route}</span> : <NotReported />}</StatusRow>
        <StatusRow name="protections off" data-field="protectionsOff">{mode?.protectionsOff ? <span className="mono">{mode.protectionsOff.join(', ') || 'none'}</span> : <NotReported />}</StatusRow>
      </div>
    </Card>
    <Card title="CI runner checks" hint="status.health.ciCheck" data-card="ci">
      {ci === null ? <div className="card-b"><NotReported /></div>
        : !ci.length ? <div className="card-b sub">No app has a CI runner check.</div>
          : <div className="health">{ci.map((c, i) => (
            <StatusRow key={`${i}${c.app}`} name={c.app ?? 'app not reported'} data-ci={c.app ?? ''}
              detail={<>{c.rule && <span className="mono">{c.rule}</span>}{c.failures.map((f, j) => (
                <div key={j} className="sub"><span className="mono">{f.file ?? 'file not reported'}{f.line !== null && `:${f.line}`}</span>{f.rule && ` · ${f.rule}`}{f.fix && ` · fix: ${f.fix}`}</div>
              ))}</>}>
              <StatusWord status={c.status} />
            </StatusRow>
          ))}</div>}
    </Card>
  </>
}
