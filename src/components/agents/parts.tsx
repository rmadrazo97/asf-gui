// Small parts of the Agents screen: the kind glyph, the status mark, the breathing dot and the read-only copy.
import { CircleDashedIcon, DiamondIcon, SquareIcon } from 'lucide-react'
import { STATUS_WORD, type Agent, type KindGroup } from '../../agents.ts'

/** ◆ with a charter, ◇ composed, ▫ no model, a dashed circle when not reported. Decorative: the kind is always said in words too. */
export function Glyph({ kind, size = 14 }: { kind: KindGroup; size?: number }) {
  const props = { width: size, height: size, strokeWidth: 2, 'aria-hidden': true as const }
  return <span className={`ag-g ag-g-${kind}`} data-glyph={kind}>
    {kind === 'engine' ? <SquareIcon {...props} width={size * 0.8} height={size * 0.8} />
      : kind === 'unknown' ? <CircleDashedIcon {...props} />
        : <DiamondIcon {...props} fill={kind === 'charter' ? 'currentColor' : 'none'} />}
  </span>
}

/** The status dot and its word. */
export function StatusMark({ a }: { a: Agent }) {
  return <span className="ag-stat" data-status={a.status}><i aria-hidden="true" />{STATUS_WORD[a.status]}</span>
}

/** The breathing dot of an agent at work (still under reduced motion). */
export const Pulse = () => <span className="ag-pulse" aria-hidden="true" data-pulse />

/** The Read-only panel's copy, by where the agents are defined. `pin`: the core pack's, left out when not pinned. A mode
 * the factory did not report names no place to change them. */
export function ReadOnlyCopy({ mode, pin }: { mode: 'legacy' | 'ofs' | null; pin: string | null }) {
  if (mode === null) return <><b>View only, for now.</b> The factory did not report where its agents are defined.</>
  if (mode === 'ofs') {
    return <><b>View only, for now.</b> Workers are files in <span className="mono">.factory/workers/</span>, lanes in{' '}
      <span className="mono">.factory/automations/</span>, runners in <span className="mono">workerDefaults</span> and{' '}
      <span className="mono">.factory/runners/</span>. Change them with a pull request to the control repo.</>
  }
  return <><b>View only, for now.</b> Agents are defined in code. Charters and tools are markdown files in the pinned
    packs{pin && <> (<span className="mono">@{pin}</span>)</>}; stages and handoffs are in the blueprint; lanes and runners are
    in <span className="mono">.factory/factory.yaml</span>. Change a pack with a pull request to it, then move the pin.</>
}
