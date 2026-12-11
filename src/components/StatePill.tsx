import { NA, PILL } from '../chips.ts'

/** A run or item state word as a coloured pill; a missing state reads "unavailable". Not a filter: see StatusChip. */
export function StatePill({ state, label, cls }: { state?: string | null; label?: string; cls?: string }) {
  const text = label ?? state?.replace('_', ' ') ?? NA
  return <span className={`pill ${cls ?? PILL[state ?? ''] ?? 'p-mute'}`} {...(!label && !state ? { 'data-unavailable': '' } : {})}>{text}</span>
}
