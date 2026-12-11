// Pure rules for the Inbox home: which chip an item belongs to, its one-line state sentence,
// its day group, search matching, chip counts, the step timeline and the open questions.
import type { ExplainDoc, ItemBrief, ItemEvent, ItemRun, ItemStep } from './api.ts'
import type { Item } from './data.ts'

export type Chip = 'waiting' | 'active' | 'blocked' | 'failed' | 'complete'
export const CHIPS: readonly (readonly [Chip, string])[] = [
  ['waiting', 'Waiting on you'], ['active', 'Active'], ['blocked', 'Blocked'], ['failed', 'Failed'], ['complete', 'Complete'],
]

type Row = Pick<Item, 'state' | 'wait' | 'pr'>

const TERMINAL = new Set(['merged', 'cancelled', 'failed'])
const WAITING_ON_YOU = new Set(['answer', 'accept', 'review', 'level'])

/** Exactly one chip per item, first match wins: failed, complete, waiting on you, blocked, active. */
export function chipOf(item: Row, paused: boolean): Chip {
  if (item.state === 'failed') return 'failed'
  if (item.state === 'merged' || item.state === 'cancelled') return 'complete'
  if (item.wait && WAITING_ON_YOU.has(item.wait)) return 'waiting'
  if (paused || item.wait === 'ci') return 'blocked'
  return 'active'
}

/** One plain line about where the item stands. */
export function stateSentence(item: Row, paused: boolean): string {
  const pr = item.pr ? `PR #${item.pr}` : null
  if (!TERMINAL.has(item.state)) {
    switch (item.wait) {
      case 'answer': return 'A question needs your answer'
      case 'accept': return 'A brief is waiting for your accept'
      case 'review': return pr ? `In review: ${pr}` : 'Waiting for your review'
      case 'level': return 'Needs a higher level'
      case 'ci': return pr ? `Waiting for CI on ${pr}` : 'Waiting for CI'
    }
  }
  switch (item.state) {
    case 'failed': return 'Run failed and needs your attention'
    case 'merged': return pr ? `Merged: ${pr}` : 'Merged'
    case 'cancelled': return 'Cancelled'
  }
  if (paused) return 'Factory paused'
  switch (item.state) {
    case 'in_review': return pr ? `In review: ${pr}` : 'In review'
    case 'running': return 'Running'
    case 'queued': return 'Queued'
    case 'triaged': return 'Triaged'
    case 'created': return 'Created'
    default: return item.state.replaceAll('_', ' ')
  }
}

export type DayGroup = 'Today' | 'This week' | 'Older'
export const DAY_GROUPS: readonly DayGroup[] = ['Today', 'This week', 'Older']

/** Today: same local calendar day as now. This week: earlier, within the last 7 days. Older: the rest. */
export function dayGroup(updatedAt: string | null | undefined, now: number): DayGroup {
  const t = updatedAt ? Date.parse(updatedAt) : Number.NaN
  if (Number.isNaN(t)) return 'Older'
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  if (t >= start.getTime()) return 'Today'
  if (t >= now - 7 * 86_400_000) return 'This week'
  return 'Older'
}

/** Case-insensitive substring match on key, title, app and state sentence; an empty query matches all. */
export function matches(item: Pick<Item, 'key' | 'title' | 'app' | 'state' | 'wait' | 'pr'>, query: string, paused = false): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [item.key, item.title, item.app ?? '', stateSentence(item, paused)].some(f => f.toLowerCase().includes(q))
}

/** Counts per chip over the given (search-filtered) list; they add up to its length. */
export function chipCounts(items: Row[], paused: boolean): Record<Chip, number> {
  const out: Record<Chip, number> = { waiting: 0, active: 0, blocked: 0, failed: 0, complete: 0 }
  for (const i of items) out[chipOf(i, paused)]++
  return out
}

/* ---------- step timeline ---------- */

export type PhaseName = 'Triage' | 'Plan' | 'Build' | 'Review'
export type PhaseMark = 'done' | 'running' | 'failed' | 'skipped' | 'pending'
export interface Phase { name: PhaseName; mark: PhaseMark; duration: string }

/** The factory's step kinds grouped into the four phases the console shows. */
export const PHASES: readonly (readonly [PhaseName, readonly string[]])[] = [
  ['Triage', ['triage']], ['Plan', ['spec']], ['Build', ['build']], ['Review', ['verify', 'review']],
]
const phaseOf = (kind: string | null | undefined): number => PHASES.findIndex(([, kinds]) => !!kind && kinds.includes(kind))

/** "40 s", "11 min", "1.5 h", like `duration` in live.ts. */
export function formatMs(msValue: number): string {
  const s = Math.max(0, Math.round(msValue / 1000))
  if (s < 60) return `${s} s`
  if (s < 3600) return `${Math.round(s / 60)} min`
  return `${(s / 3600).toFixed(1)} h`
}

interface StepRow { name: 'step.started' | 'step.ended'; phase: number; wallMs: number }

/** Reads the step rows of the event log; anything with another shape is ignored. */
function stepRows(events: ItemEvent[] | null | undefined): StepRow[] {
  const rows: StepRow[] = []
  for (const e of Array.isArray(events) ? events : []) {
    if (!e || typeof e !== 'object') continue
    const name = [e.event, e.type, e.name].find(n => n === 'step.started' || n === 'step.ended')
    if (!name) continue
    const phase = phaseOf(typeof e.kind === 'string' ? e.kind : null)
    if (phase < 0) continue
    const wallMs = typeof e.wallMs === 'number' && Number.isFinite(e.wallMs) && e.wallMs > 0 ? e.wallMs : 0
    rows.push({ name, phase, wallMs })
  }
  return rows
}

/**
 * Builds Triage, Plan, Build and Review from the step events and the current step.
 * Null when there are no usable step events and no current step: the timeline is unavailable.
 */
export function toTimeline(
  events: ItemEvent[] | null | undefined, step: ItemStep | null | undefined, run: ItemRun | null | undefined, now: number,
): Phase[] | null {
  const rows = stepRows(events)
  const current = step && typeof step === 'object' ? phaseOf(step.kind) : -1
  if (!rows.length && current < 0) return null
  const running = current >= 0 && step?.state === 'running'
  const total = PHASES.map(() => 0)
  const ended = PHASES.map(() => false)
  const ran = PHASES.map(() => false)
  for (const r of rows) {
    ran[r.phase] = true
    if (r.name === 'step.ended') { ended[r.phase] = true; total[r.phase] += r.wallMs }
  }
  if (current >= 0) {
    ran[current] = true
    const start = step?.startedAt ? Date.parse(step.startedAt) : Number.NaN
    const end = step?.endedAt ? Date.parse(step.endedAt) : Number.NaN
    if (running && !Number.isNaN(start)) total[current] += Math.max(0, now - start)
    // A finished current step whose end row is not in the log still counts once.
    if (!running && !ended[current] && !Number.isNaN(start) && !Number.isNaN(end)) { ended[current] = true; total[current] += Math.max(0, end - start) }
  }
  const last = current >= 0 ? current : rows[rows.length - 1].phase
  const failed = run?.state === 'failed' ? last : -1
  const latest = Math.max(...ran.map((r, i) => (r ? i : -1)))
  return PHASES.map(([name], i): Phase => {
    const mark: PhaseMark = i === failed ? 'failed'
      : running && i === current ? 'running'
        : ended[i] ? 'done'
          : !ran[i] && i < latest ? 'skipped'
            : 'pending'
    return { name, mark, duration: total[i] > 0 || mark === 'done' || mark === 'running' ? formatMs(total[i]) : '' }
  })
}

/* ---------- open questions ---------- */

export interface Answer { text: string; recommended: boolean }
export interface Question { n: number; text: string; answers: Answer[] }

/** Questions parked on the run, else the brief's questions with their default as the recommended answer. */
export function openQuestions(run: ItemRun | null | undefined, brief: ItemBrief | null | undefined): Question[] {
  const fromRun = Array.isArray(run?.questions) ? run.questions : null
  const src = fromRun ?? (Array.isArray(brief?.questions) ? brief.questions.map(q => ({ n: q?.n, text: q?.text, recommended: q?.default })) : [])
  const out: Question[] = []
  src.forEach((q, i) => {
    if (!q || typeof q !== 'object' || typeof q.text !== 'string' || !q.text.trim()) return
    const n = typeof q.n === 'number' && Number.isInteger(q.n) && q.n > 0 ? q.n : i + 1
    const rec = typeof q.recommended === 'string' && q.recommended.trim() ? q.recommended : null
    out.push({ n, text: q.text, answers: rec ? [{ text: rec, recommended: true }] : [] })
  })
  return out
}

/* ---------- design diagram ---------- */

/** A usable diagram document, or null: missing root, version not 1, or not an object. */
export function validDoc(x: unknown): ExplainDoc | null {
  if (!x || typeof x !== 'object') return null
  const d = x as Partial<ExplainDoc>
  if (d.version !== 1 || !d.root || typeof d.root !== 'object') return null
  return d as ExplainDoc
}
