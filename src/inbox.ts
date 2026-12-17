// Pure rules for the Requests page and the detail panel: which section a request belongs to, search matching,
// the step timeline and the open questions.
import type { ExplainDoc, ItemBrief, ItemEvent, ItemRun, ItemStep } from './api.ts'
import type { ConsoleData, Item, Need } from './data.ts'

type Row = Pick<Item, 'state' | 'wait' | 'pr'> & { run?: Item['run'] }

const TERMINAL = new Set(['merged', 'cancelled', 'failed'])

/**
 * What the item waits on. The run's wait kind when there is one; else a triaged item with no run,
 * or whose brief is still a draft, waits on the owner's accept.
 */
export function waitOf(item: Row, brief?: Pick<ItemBrief, 'status'> | null): string | null {
  if (item.wait) return item.wait
  if (item.state === 'triaged' && (!item.run || brief?.status === 'draft')) return 'accept'
  return null
}

const WAIT: Record<string, string> = {
  ci: 'waiting for CI', review: 'waiting for your review', answer: 'waiting for your answer',
  accept: 'waiting for your accept', level: 'needs a higher level',
}
/** The wait kind in words, as the old Work view showed it. */
export const waitText = (w: string): string => WAIT[w] ?? `waiting: ${w}`

/**
 * The detail panel's own line about where the item stands. The Requests page shows the factory's sentence instead.
 * Goes away once the panel shows `plain` too.
 */
export function stateSentence(item: Row, paused: boolean, brief?: Pick<ItemBrief, 'status'> | null): string {
  const pr = item.pr ? `PR #${item.pr}` : null
  if (!TERMINAL.has(item.state)) {
    switch (waitOf(item, brief)) {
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

/**
 * A needs-you row's stable identity: kind, key and exact command, and the text of a row with no key (budget lines). Live refreshes reorder and drop rows,
 * so an open row is never tracked by its position in the needs list.
 */
export function needIdentity(n: Need): string {
  return JSON.stringify([n.kind, n.key, n.cmd, ...(n.key === '—' ? [n.text] : [])])
}

/* ---------- needs-you rows ---------- */

/** Needs-you kinds in the order the Requests page lists them; kinds the console does not know come last. */
export const NEED_KINDS: readonly (readonly [string, string])[] = [
  ['brief', 'Brief to accept'], ['question', 'Questions'], ['run-pr', 'Pull request to review'],
  ['failed-run', 'Failed run'], ['failed-triage', 'Failed triage'], ['blocked', 'Blocked'], ['level-wait', 'Waiting for a level'],
  ['session-pr', 'Session'], ['session-review', 'Session'], ['session-branch', 'Session'],
  ['raised', 'Agent-raised'], ['budget', 'Budget'],
]
/** Run PRs are grouped by review tier: full review first, then approve-merge, then no tier. */
export const TIER_ORDER: readonly string[] = ['full-review', 'approve-merge']

const kindIndex = (kind: string) => { const i = NEED_KINDS.findIndex(([k]) => k === kind); return i < 0 ? NEED_KINDS.length : i }
const tierIndex = (tier: string | null | undefined) => { const i = tier ? TIER_ORDER.indexOf(tier) : -1; return i < 0 ? TIER_ORDER.length : i }

/** A plain label for a needs-you kind; unknown kinds show as they are. */
export function needLabel(kind: string): string {
  return NEED_KINDS.find(([k]) => k === kind)?.[1] ?? kind
}

/** A needs-you row's kind in words, and the review tier for a pull request. */
export function needSentence(n: Pick<Need, 'kind' | 'tier'>): string {
  return n.tier ? `${needLabel(n.kind)} · tier ${n.tier}` : needLabel(n.kind)
}

/** The kinds whose title the Requests page has shown since before the Inbox's typed fields. */
const TITLE_SHOWN = new Set(['run-pr', 'failed-run'])

/**
 * What the Requests page calls a needs-you row with no listed request: its title on a run pull request or a failed
 * run, else its text (a session's text names its pull request). The Inbox screen (B1) shows `title` on every kind.
 */
export function needHeading(n: Pick<Need, 'kind' | 'title' | 'text'>): string {
  return (TITLE_SHOWN.has(n.kind) ? n.title : null) ?? n.text
}

/** Needs-you rows in the order the page lists them; the sort is stable. */
export function orderNeeds(needs: readonly Need[]): Need[] {
  return [...needs].sort((a, b) => kindIndex(a.kind) - kindIndex(b.kind) || tierIndex(a.tier) - tierIndex(b.tier))
}

/* ---------- the Requests page ---------- */

/** One row of the Requests page. The sentence and the percentage are the factory's, word for word. */
export interface RequestLine {
  /** The request's key, or the needs-you row's when that is all there is. */
  key: string
  title: string
  app: string | null
  /** What a needs-you row is, else the step the request is in. */
  label: string
  /** What a row asks when that is not the request's own next step (a session, an agent's request); else null. */
  ask: string | null
  /** What the factory says about it; null when it says nothing. */
  sentence: string | null
  /** Why the percentage went down. */
  back: string | null
  /** Null when the factory sends none, and for a request that was taken back: how far it got says nothing then. */
  percent: number | null
  /** The key of the request that took this one back. */
  takenBackBy: string | null
  updatedAt: string | null
  updated: string | null
  /** The listed request, and the needs-you row with its exact command; a line has at least one of them. */
  item: Item | null
  need: Need | null
}

/** The factory's step names (PROGRESS_STEPS) and hand-over states, as words. */
const STEP_LABEL: Record<string, string> = { understand: 'Understand', plan: 'Plan', build: 'Build', check: 'Check', ready: 'Ready', live: 'Live' }
const HAND_OVER_LABEL: Record<string, string> = { ready: 'Ready for you', decision: 'Needs your decision' }

/** Needs-you kinds that are beside the request's own steps: their row keeps its own text too. */
const ASIDE = new Set(['raised', 'session-pr', 'session-review', 'session-branch'])

function toLine(item: Item | null, need: Need | null): RequestLine {
  const step = item?.progress?.step
  const given = need?.handOver
  const takenBackBy = item?.takenBackBy ?? null
  return {
    key: item?.key ?? need?.key ?? '—', app: item?.app ?? need?.app ?? null, item, need,
    title: item ? (item.title && item.title !== '(no title)' ? item.title : item.key) : (need ? needHeading(need) : '—'),
    label: takenBackBy ? 'Taken back' : (given && HAND_OVER_LABEL[given.state]) ?? (need ? needLabel(need.kind) : step ? STEP_LABEL[step] ?? step : item?.state ? item.state.replaceAll('_', ' ') : '—'),
    ask: item && need && ASIDE.has(need.kind) ? need.text : null,
    sentence: item?.plain?.text ?? given?.reason ?? null,
    back: item?.progress?.back ?? null, percent: takenBackBy ? null : item?.progress?.percent ?? null, takenBackBy,
    updatedAt: item?.updatedAt ?? null, updated: item?.updated ?? null,
  }
}

/** A person acts next, says the factory. */
const onPerson = (i: Item) => i.plain?.who === 'owner' || i.plain?.who === 'requester'

export interface Requests { needs: RequestLine[]; working: RequestLine[]; live: RequestLine[] | null }

/**
 * Every request in one section. Needs you: the needs-you rows (a request has one for each thing it asks), then the requests that wait on a person and have no row. Working:
 * the other open ones. Live: the last merged ones, null when the factory does not list them.
 */
export function toRequests(d: Pick<ConsoleData, 'items' | 'needs' | 'merged' | 'unavailable'>): Requests {
  const needs = d.unavailable?.['needs-you'] ? [] : orderNeeds(d.needs)
  const asked = new Set(needs.map(n => n.key))
  const rest = d.items.filter(i => !asked.has(i.key))
  return {
    needs: [...needs.map(n => toLine(d.items.find(i => i.key === n.key) ?? null, n)), ...rest.filter(onPerson).map(i => toLine(i, null))],
    working: rest.filter(i => !onPerson(i)).map(i => toLine(i, null)),
    live: d.merged?.map(i => toLine(i, null)) ?? null,
  }
}

/** Case-insensitive substring match on what the row shows and on the needs-you row's own facts; an empty query matches all. */
export function lineMatches(l: RequestLine, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [l.key, l.title, l.app, l.label, l.sentence, l.back, l.need?.text, l.need?.kind, ...(l.need?.facts ?? [])].some(f => f?.toLowerCase().includes(q))
}

/* ---------- step timeline ---------- */

export type PhaseMark = 'done' | 'running' | 'failed' | 'notrun'
export interface Phase { name: string; mark: PhaseMark; duration: string }

/** The factory's step kinds (RUN_STEP_KINDS) grouped into the four phases the console shows; an undo's step takes the place of the build. */
export const PHASES: readonly (readonly [string, readonly string[]])[] = [
  ['Triage', ['triage']], ['Plan', ['spec']], ['Build', ['build', 'fix', 'undo']], ['Review', ['verify']],
]
const kindOf = (kind: unknown): string | null => (typeof kind === 'string' && kind.trim() ? kind : null)
/** A step kind as words: "context-review" is "Context review". */
const kindWords = (kind: string): string => { const w = kind.replace(/[-_\s]+/g, ' ').trim() || kind; return w[0].toUpperCase() + w.slice(1) }

/** "40 s", "11 min", "1.5 h", like `duration` in live.ts. */
export function formatMs(msValue: number): string {
  const s = Math.max(0, Math.round(msValue / 1000))
  if (s < 60) return `${s} s`
  if (s < 3600) return `${Math.round(s / 60)} min`
  return `${(s / 3600).toFixed(1)} h`
}

type StepRow = { kind: string; at: number } & ({ name: 'step.started' } | { name: 'step.ended'; wallMs: number; state: string | null })

/** The step rows of the event log (kind, wallMs and state under `data`); anything else is ignored. */
function stepRows(events: ItemEvent[]): StepRow[] {
  const rows: StepRow[] = []
  for (const e of events) {
    if (!e || typeof e !== 'object' || !e.data || typeof e.data !== 'object') continue
    if (e.event !== 'step.started' && e.event !== 'step.ended') continue
    const kind = kindOf(e.data.kind)
    if (!kind) continue
    const at = typeof e.at === 'string' ? Date.parse(e.at) : Number.NaN
    if (e.event === 'step.started') { rows.push({ name: 'step.started', kind, at }); continue }
    const w = e.data.wallMs
    const wallMs = typeof w === 'number' && Number.isFinite(w) && w > 0 ? w : 0
    rows.push({ name: 'step.ended', kind, at, wallMs, state: typeof e.data.state === 'string' ? e.data.state : null })
  }
  return rows
}

const FAILED_STEP = new Set(['failed', 'killed'])

/**
 * Triage, Plan, Build (Undo, when that ran) and Review from the item's step events, then a phase of its own for
 * each step kind the console does not know. Repeated steps (a second build,
 * a fix, a re-verify) add up; a phase is failed when its latest step ended failed or killed,
 * running while the current step of that phase runs, and "not run" when no step of it ran.
 * Null when the log is missing or empty: the timeline is unavailable.
 */
export function toTimeline(
  events: ItemEvent[] | null | undefined, step: ItemStep | null | undefined, _run: ItemRun | null | undefined, now: number,
): Phase[] | null {
  if (!Array.isArray(events) || events.length === 0) return null
  const rows = stepRows(events)
  const currentKind = step && typeof step === 'object' && step.state === 'running' ? kindOf(step.kind) : null
  const kinds = new Set(rows.map(r => r.kind))
  if (currentKind) kinds.add(currentKind)
  const unknown = [...kinds].filter(k => !PHASES.some(([, known]) => known.includes(k)))
  const phases = [...PHASES, ...unknown.map(k => [kindWords(k), [k]] as const)]
  const phaseOf = (kind: string): number => phases.findIndex(([, known]) => known.includes(kind))
  const total = phases.map(() => 0)
  const ran = phases.map(() => false)
  const lastEnd = phases.map((): string | null => null)
  const openSince = phases.map((): number | null => null)
  for (const r of rows) {
    const phase = phaseOf(r.kind)
    ran[phase] = true
    if (r.name === 'step.started') { openSince[phase] = r.at; continue }
    total[phase] += r.wallMs
    lastEnd[phase] = r.state
    openSince[phase] = null
  }
  const current = currentKind ? phaseOf(currentKind) : -1
  if (current >= 0) {
    ran[current] = true
    const start = step?.startedAt ? Date.parse(step.startedAt) : openSince[current] ?? Number.NaN
    if (!Number.isNaN(start)) total[current] += Math.max(0, now - start)
  }
  return phases.map(([name, known], i): Phase => {
    const mark: PhaseMark = i === current ? 'running'
      : !ran[i] ? 'notrun'
        : lastEnd[i] !== null && FAILED_STEP.has(lastEnd[i]!) ? 'failed'
          : 'done'
    return { name: known.includes('undo') && kinds.has('undo') ? 'Undo' : name, mark, duration: mark === 'notrun' ? '' : formatMs(total[i]) }
  })
}

/* ---------- questions ---------- */

/** A question parked on the run, with the step's recommended answer (may be empty). */
export interface RunQuestionView { n: number; text: string; recommended: string }

/** The run's open questions, only while it waits on `answer`. */
export function runQuestions(run: ItemRun | null | undefined): RunQuestionView[] {
  if (!run || run.waitKind !== 'answer' || !Array.isArray(run.questions)) return []
  const out: RunQuestionView[] = []
  for (const q of run.questions) {
    if (!q || typeof q !== 'object' || typeof q.text !== 'string' || !q.text.trim()) continue
    if (typeof q.n !== 'number' || !Number.isInteger(q.n) || q.n < 1) continue
    out.push({ n: q.n, text: q.text, recommended: typeof q.recommended === 'string' ? q.recommended : '' })
  }
  return out
}

/** A question in the brief: its text and the suggested answer from its trailing `[…]`, if any. */
export interface BriefQuestionView { text: string; suggested: string | null }

/** Splits "Question? [Suggested answer]" into its text and suggestion; no trailing bracket: no suggestion. */
export function parseBriefQuestion(raw: string): BriefQuestionView {
  const m = /^([\s\S]*?)\s*\[([^[\]]*)\]\s*$/.exec(raw)
  if (m && m[1].trim() && m[2].trim()) return { text: m[1].trim(), suggested: m[2].trim() }
  return { text: raw.trim(), suggested: null }
}

/** The brief's questions, parsed; non-strings and blanks are dropped. */
export function briefQuestions(brief: ItemBrief | null | undefined): BriefQuestionView[] {
  if (!brief || !Array.isArray(brief.questions)) return []
  return brief.questions.filter((q): q is string => typeof q === 'string' && !!q.trim()).map(parseBriefQuestion)
}

/** What the brief took for granted, as sent; non-strings and blanks are dropped. */
export function briefAssumptions(brief: ItemBrief | null | undefined): string[] {
  if (!brief || !Array.isArray(brief.assumptions)) return []
  return brief.assumptions.filter((a): a is string => typeof a === 'string' && !!a.trim())
}

/* ---------- design diagram ---------- */

/** A usable diagram document, or null: missing root, version not 1, or not an object. */
export function validDoc(x: unknown): ExplainDoc | null {
  if (!x || typeof x !== 'object') return null
  const d = x as Partial<ExplainDoc>
  if (d.version !== 1 || !d.root || typeof d.root !== 'object') return null
  return d as ExplainDoc
}
