// Pure rules for the Requests page and the detail panel: which section a request belongs to, search matching,
// the step timeline and the open questions.
import type { ExplainDoc, HistoryRow, HistoryState, ItemBrief, ItemEvent, ItemRun, ItemStep } from './api.ts'
import { CMD_KEY } from './commands.ts'
import type { ConsoleData, Item, Need } from './data.ts'
import { why, type RunAct, type Viewer, type Why } from './viewer.ts'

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
  ['context-pr', 'Context to review'], ['raised', 'Agent-raised'], ['budget', 'Budget'],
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

/** The factory's step names (PROGRESS_STEPS), as words. */
const STEP_LABEL: Record<string, string> = { understand: 'Understand', plan: 'Plan', build: 'Build', check: 'Check', ready: 'Ready', live: 'Live' }

/** Needs-you kinds that are beside the request's own steps: their row keeps its own text too. */
const ASIDE = new Set(['raised', 'session-pr', 'session-review', 'session-branch'])

function toLine(item: Item | null, need: Need | null): RequestLine {
  const step = item?.progress?.step
  const given = need?.handOver
  const takenBackBy = item?.takenBackBy ?? null
  return {
    key: item?.key ?? need?.key ?? '—', app: item?.app ?? need?.app ?? null, item, need,
    title: item ? (item.title && item.title !== '(no title)' ? item.title : item.key) : (need ? needHeading(need) : '—'),
    // A needs-you row says what it is (as the pane and the deck do); its hand-over reason is the sentence, which already
    // starts "Needs the owner's decision" or "Ready", so the label never repeats it.
    label: takenBackBy ? 'Taken back' : (need ? needLabel(need.kind) : step ? STEP_LABEL[step] ?? step : item?.state ? item.state.replaceAll('_', ' ') : '—'),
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

/* ---------- the Inbox screen: groups ---------- */

export type GroupId = 'needs' | 'failed' | 'blocked' | 'working' | 'done'
/** The Inbox's groups, in the order the All filter lists them. */
export const GROUPS: readonly (readonly [GroupId, string])[] = [
  ['needs', 'Needs you'], ['failed', 'Failed'], ['blocked', 'Blocked'], ['working', 'Working'], ['done', 'Done'],
]
/** Needs-you kinds that go under Failed and Blocked; every other kind is under Needs you. */
export const FAILED_KINDS: ReadonlySet<string> = new Set(['failed-run', 'failed-triage'])
export const BLOCKED_KINDS: ReadonlySet<string> = new Set(['blocked', 'level-wait'])
/** The history states Done reads. Failed items stay in the Failed group, so no key shows twice. */
export const DONE_STATES = ['merged', 'taken-back', 'cancelled', 'expired'] as const satisfies readonly HistoryState[]
const DONE_LABEL: Record<string, string> = { merged: 'Merged', 'taken-back': 'Taken back', cancelled: 'Cancelled', expired: 'Expired' }

/** One Inbox row: a request line, plus what the Inbox shows beyond the Requests page. */
export interface InboxLine extends RequestLine {
  /**
   * The factory sent no title for this row. It is then named by a field it does send, never a guess: a session's
   * branch, else the request's key (`keyTitle`); "Untitled" only when it has neither.
   */
  untitled: boolean
  /** The title shown is the request's key (no title, no branch): the key chip is left out, so it shows once. */
  keyTitle?: boolean
  /** When the wait ends by itself (the needs-you row's `expiresAt`). */
  expiresAt: string | null
  /** A budget line: an info row with no key, never selected. */
  info: boolean
  /** The finished request this Done row comes from (`history`). */
  history: HistoryRow | null
}

const realTitle = (t: string | null | undefined): string | null => (t && t.trim() && t !== '(no title)' ? t : null)

/** Session kinds, whose rows name a branch. */
const SESSION_KINDS: ReadonlySet<string> = new Set(['session-pr', 'session-review', 'session-branch'])

/**
 * What names a row the factory sent no title for, from its own fields: a session row's branch (its key when it has no
 * request key, or its `branch` fact), else the request's key; null when it has neither.
 */
export function standInTitle(key: string, need: Pick<Need, 'kind' | 'facts'> | null): { title: string; keyTitle: boolean } | null {
  if (need && SESSION_KINDS.has(need.kind)) {
    const fact = need.facts?.find(f => f.startsWith('branch '))?.slice(7)
    const branch = fact || (key !== '—' && !CMD_KEY.test(key) ? key : null)
    if (branch) return { title: branch, keyTitle: !fact }
  }
  return key !== '—' && CMD_KEY.test(key) ? { title: key, keyTitle: true } : null
}

function inboxLine(item: Item | null, need: Need | null): InboxLine {
  const l = toLine(item, need)
  const info = need?.kind === 'budget'
  // The request's own title first: a session or a raised row about a listed request is still that request.
  const title = info ? need!.text : realTitle(item?.title) ?? realTitle(need?.title)
  // With no sentence of its own, the row says the need's text once, as its sentence, not again as the ask.
  const sentence = l.sentence ?? (need && !info ? need.text : null)
  const named = title ? null : standInTitle(l.key, need)
  return {
    ...l, title: title ?? named?.title ?? 'Untitled', untitled: !title, ...(named?.keyTitle ? { keyTitle: true } : {}), info, history: null, expiresAt: need?.expiresAt ?? null,
    sentence, ask: l.sentence ? l.ask : null,
  }
}

/** A Done row from `history`: the state in words, and the reason of a cancelled one or "expired", as sent. */
export function historyLine(h: HistoryRow): InboxLine {
  const title = realTitle(h.title)
  const named = title ? null : standInTitle(h.key, null)
  return {
    key: h.key, title: title ?? named?.title ?? 'Untitled', untitled: !title, ...(named?.keyTitle ? { keyTitle: true } : {}), app: h.app, label: DONE_LABEL[h.state] ?? h.state, ask: null,
    sentence: h.state === 'cancelled' ? h.reason : h.state === 'expired' ? 'expired' : h.state === 'taken-back' && h.takenBackBy ? `Taken back by ${h.takenBackBy}` : null,
    back: null, percent: null, takenBackBy: h.state === 'taken-back' ? h.takenBackBy ?? null : null,
    updatedAt: h.at, updated: null, item: null, need: null, info: false, expiresAt: null, history: h,
  }
}

/** The Inbox's rows by group. `done` is null when the factory lists no finished requests at all. */
export interface InboxGroups { needs: InboxLine[]; failed: InboxLine[]; blocked: InboxLine[]; working: InboxLine[]; done: InboxLine[] | null }

/**
 * Every row in one group. Needs you: the budget lines first (info rows), then the needs-you rows of every kind but the
 * failed and blocked ones (unknown kinds too), then the requests that wait on a person and have no row. Failed and
 * Blocked: their needs-you kinds, and a failed request with no row. Working: the other requests. Done: the finished
 * requests `history` lists (null: not read, so `status.merged` stands in, as on an older factory), never a key shown above.
 */
export function toInboxGroups(d: Pick<ConsoleData, 'items' | 'needs' | 'merged' | 'unavailable'>, history: readonly HistoryRow[] | null): InboxGroups {
  const needs = d.unavailable?.['needs-you'] ? [] : orderNeeds(d.needs)
  const asked = new Set(needs.map(n => n.key))
  const rest = d.items.filter(i => !asked.has(i.key))
  const line = (n: Need) => inboxLine(d.items.find(i => i.key === n.key) ?? null, n)
  const open = {
    needs: [
      ...needs.filter(n => n.kind === 'budget').map(line),
      ...needs.filter(n => n.kind !== 'budget' && !FAILED_KINDS.has(n.kind) && !BLOCKED_KINDS.has(n.kind)).map(line),
      ...rest.filter(i => i.state !== 'failed' && onPerson(i)).map(i => inboxLine(i, null)),
    ],
    failed: [...needs.filter(n => FAILED_KINDS.has(n.kind)).map(line), ...rest.filter(i => i.state === 'failed').map(i => inboxLine(i, null))],
    blocked: needs.filter(n => BLOCKED_KINDS.has(n.kind)).map(line),
    working: rest.filter(i => i.state !== 'failed' && !onPerson(i)).map(i => inboxLine(i, null)),
  }
  const shown = new Set([...open.needs, ...open.failed, ...open.blocked, ...open.working].map(l => l.key))
  const done = history
    ? history.filter(h => (DONE_STATES as readonly string[]).includes(h.state) && !shown.has(h.key)).map(historyLine)
    : d.merged?.filter(i => !shown.has(i.key)).map(i => inboxLine(i, null)) ?? null
  return { ...open, done }
}

/** The Needs you, Failed and Blocked rows, without the budget lines. */
export function inboxCount(g: Pick<InboxGroups, 'needs' | 'failed' | 'blocked'>): number {
  return g.needs.filter(l => !l.info).length + g.failed.length + g.blocked.length
}

/**
 * The same rows split the way the header pill says them: `need` is what waits on the person (the Needs you rows
 * without the budget lines, and Blocked), `failed` the Failed rows (failed runs and triage, and failed requests with
 * no row). The two add up to `inboxCount`.
 */
export function inboxSplit(g: Pick<InboxGroups, 'needs' | 'failed' | 'blocked'>): { need: number; failed: number } {
  return { need: g.needs.filter(l => !l.info).length + g.blocked.length, failed: g.failed.length }
}

/**
 * What needs the person and what failed, of every app or of one (`app`): the one count the header pill, the sidebar's
 * Inbox badges, the scope switcher and the app cards all say. `need` never counts failed rows (failed runs and
 * triage); those are `failed`. Null while needs-you is not known (loading or failed), so no count is shown.
 */
export function needSplit(d: Pick<ConsoleData, 'items' | 'needs' | 'merged' | 'unavailable'>, app: string | null = null): { need: number; failed: number } | null {
  return d.unavailable?.['needs-you'] ? null : appSplit(toInboxGroups(d, null), app)
}

/** `inboxSplit` of the groups' rows of one app (`app`), or of every app (null); `needSplit` reads it. */
export function appSplit(g: Pick<InboxGroups, 'needs' | 'failed' | 'blocked'>, app: string | null): { need: number; failed: number } {
  const mine = (ls: InboxLine[]) => (app === null ? ls : ls.filter(l => l.app === app))
  return inboxSplit({ needs: mine(g.needs), failed: mine(g.failed), blocked: mine(g.blocked) })
}

/** "expires in 3 h", soon (shown in red) under 24 h; null when there is no `expiresAt` or it can't be read. */
export function expiryTag(expiresAt: string | null | undefined, now: number): { text: string; soon: boolean } | null {
  const t = expiresAt ? Date.parse(expiresAt) : Number.NaN
  if (Number.isNaN(t)) return null
  const left = t - now
  const soon = left < 86_400_000
  if (left <= 0) return { text: 'expires now', soon }
  if (left < 3_600_000) return { text: `expires in ${Math.max(1, Math.floor(left / 60_000))} min`, soon }
  if (left < 2 * 86_400_000) return { text: `expires in ${Math.floor(left / 3_600_000)} h`, soon }
  return { text: `expires in ${Math.floor(left / 86_400_000)} days`, soon }
}

/** The expiry chip's short words ("8 days", "3 h", "now"); the full sentence stays in `expiryTag(...).text`. */
export const expiryShort = (text: string): string => text.replace(/^expires (in )?/, '')

/** Search on an Inbox row: what `lineMatches` checks, and a Done row's state and reason. */
export function inboxMatches(l: InboxLine, query: string): boolean {
  if (lineMatches(l, query)) return true
  const q = query.trim().toLowerCase()
  return !!l.history && [l.history.state, l.history.reason].some(f => f?.toLowerCase().includes(q))
}

/* ---------- the Inbox screen: primary action, bulk run control and the Catch up deck ---------- */

/** Run states with a run still going: Stop (kill) applies. */
export const ACTIVE_RUN: ReadonlySet<string> = new Set(['queued', 'running', 'waiting'])

/** What a row's card leads with (PRD §4.5); null when it has no primary action. */
export type Primary = 'accept' | 'answer' | 'close' | 'cancel' | 'retry' | 'kill' | 'open-pr' | null

/**
 * The primary action of a row's card. A raised item is accepted only once triage drafted a plan (`drafted`, from its
 * `status {key}`); until then, and while that read is not in, its primary is Close. A brief the factory says it cannot
 * accept, a level wait, a session branch and an unknown kind have none.
 */
export function primaryAction(row: Pick<InboxLine, 'need' | 'item'>, drafted = false): Primary {
  const n = row.need
  if (!n) return row.item?.run && ACTIVE_RUN.has(row.item.run) ? 'kill' : null
  switch (n.kind) {
    case 'brief': return n.acceptable === false ? null : 'accept'
    case 'question': return 'answer'
    case 'raised': return drafted ? 'accept' : 'close'
    case 'run-pr': case 'session-pr': case 'session-review': return n.prUrl ? 'open-pr' : null
    // A failed run whose pull request merged anyway leads with Cancel, which clears it.
    case 'failed-run': return n.prMerged ? 'cancel' : 'retry'
    case 'failed-triage': return 'retry'
    case 'blocked': return 'kill'
    default: return null
  }
}

type BulkRow = Pick<InboxLine, 'need' | 'item'>

/**
 * The run control one request takes in bulk: Retry a failed one, Close an agent-raised one, Stop one with a run. A
 * request with several rows takes what any of them takes.
 */
function runControlOf(rows: BulkRow | readonly BulkRow[]): ReadonlySet<RunAct> {
  const out = new Set<RunAct>()
  for (const l of Array.isArray(rows) ? rows : [rows as BulkRow]) {
    const kind = l.need?.kind
    if (kind && FAILED_KINDS.has(kind)) out.add('retry')
    if (kind === 'raised') out.add('close')
    if ((kind && BLOCKED_KINDS.has(kind)) || (l.item?.run && ACTIVE_RUN.has(l.item.run) && l.item.state !== 'failed')) out.add('kill')
  }
  return out
}

/** The most rows one bulk action takes. */
export const BULK_CAP = 20

/** A row may be selected for bulk run control: a live row (not Done, not a budget line) with a request key. */
export const selectable = (l: Pick<InboxLine, 'key' | 'info' | 'history'>): boolean => !l.info && !l.history && CMD_KEY.test(l.key)

/** What the selection bar offers: the run control valid for every selected row, else why there is none. */
export interface BulkOffer {
  /** Retry, Close and Stop, in that order, as far as every row takes them and the viewer may send them. */
  actions: RunAct[]
  /** Why nothing is offered: the viewer may not (with `signIn` when signing in helps), or no action fits every row. */
  why: Why | null
}

const BULK_ORDER: readonly RunAct[] = ['retry', 'close', 'kill']

/** One selected request's app repo: the first of its rows that names an app (its needs-you row's, else its item's). */
function bulkRepo(rows: BulkRow | readonly BulkRow[], repoOf: (app: string) => string | null): string | null {
  const app = (Array.isArray(rows) ? rows as readonly BulkRow[] : [rows as BulkRow]).map(l => l.need?.app ?? l.item?.app).find(a => !!a)
  return app ? repoOf(app) : null
}

/**
 * The selection bar's actions for these requests (each one row, or all its rows) (PRD §4.2): only retry, close and kill, never a decision; only those valid
 * for every row; none past the cap. Gated by `why` (sign-in, `canAct`, session, remote), never by level. Once roles are
 * known, every selected request is checked on its own app's repo (`repoOf`): one the person lacks the role on holds the
 * whole action back, with that repo named.
 */
export function bulkActions(rows: readonly (BulkRow | readonly BulkRow[])[], viewer: Viewer, now: number = Date.now(), repoOf: (app: string) => string | null = () => null): BulkOffer {
  if (!rows.length) return { actions: [], why: null }
  if (rows.length > BULK_CAP) return { actions: [], why: { text: `Select ${BULK_CAP} at most` } }
  const each = rows.map(runControlOf)
  const fit = BULK_ORDER.filter(a => each.every(s => s.has(a)))
  if (!fit.length) return { actions: [], why: { text: 'No one action fits every selected row: Retry is for failed rows, Close for agent-raised ones, Stop for rows with a run' } }
  for (const repo of new Set(rows.map(r => bulkRepo(r, repoOf)))) {
    const gate = why(fit[0], viewer, now, repo)
    if (gate) return { actions: [], why: gate }
  }
  return { actions: fit, why: null }
}

/**
 * What a bulk action did: the keys it went through for, the message for each one refused, what to say for each one whose
 * answer was lost, and the keys not sent, as it stopped before them (`why`, when the first of those has a reason of its own).
 */
export interface BulkResult { done: string[]; refused: Record<string, string>; unknown: Record<string, string>; left: string[]; why?: string }

/** How a bulk action ended: "4 done, 1 refused", "1 done, 1 unknown, 3 not sent", or "5 done". */
export function bulkNote(r: BulkResult): string {
  const rest: [number, string][] = [[Object.keys(r.refused).length, 'refused'], [Object.keys(r.unknown).length, 'unknown'], [r.left.length, 'not sent']]
  return [`${r.done.length} done`, ...rest.filter(([n]) => n).map(([n, word]) => `${n} ${word}`)].join(', ')
}

/** The rows the Catch up deck takes: Needs you (not the budget lines) and Failed, one entry per request. */
export function deckEntries(g: Pick<InboxGroups, 'needs' | 'failed'>): string[] {
  const out: string[] = []
  for (const l of [...g.needs.filter(l => !l.info), ...g.failed]) {
    const id = deckId(l)
    if (!out.includes(id)) out.push(id)
  }
  return out
}

/** A deck entry's identity: the request key, or the needs-you row's own identity when it has no key. */
export function deckId(l: Pick<InboxLine, 'key' | 'need'>): string {
  return CMD_KEY.test(l.key) || !l.need ? l.key : `need ${needIdentity(l.need)}`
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

/** A parked question's words where the person can answer on this page: src/live.ts names the terminal. */
export const answerHere = (text: string): string => text.replace('answer in your terminal', 'answer here')

/* ---------- design diagram ---------- */

/** A usable diagram document, or null: missing root, version not 1, or not an object. */
export function validDoc(x: unknown): ExplainDoc | null {
  if (!x || typeof x !== 'object') return null
  const d = x as Partial<ExplainDoc>
  if (d.version !== 1 || !d.root || typeof d.root !== 'object') return null
  return d as ExplainDoc
}

/* ---------- the pane's event timeline ---------- */

/** One line of the pane's timeline: when, what (the factory's event, in words when the console knows it), and who. */
export interface EventRow { at: string | null; label: string; actor: string | null }

/** The factory's event names the console puts in words; any other shows its name as sent. */
const EVENT_LABEL: Record<string, string> = {
  'item.created': 'Request created', 'brief.drafted': 'Brief drafted', 'brief.classified': 'Brief classified',
  'brief.accepted': 'Brief accepted', 'run.created': 'Run created', 'run.claimed': 'Run claimed', 'tier.chosen': 'Review tier chosen',
  'publish.done': 'Pull request published', 'verify.done': 'Verify done', 'checks.finished': 'Checks finished',
  'review.received': 'Review received', 'review.agent': 'Agent review', 'automerge.report': 'Auto-merge checked',
}
const word = (x: unknown): string | null => (typeof x === 'string' && /^[a-z][a-z_-]{0,39}$/.test(x) ? x.replaceAll('_', ' ') : null)

/** What an event did, from its name and the few `data` fields the console reads (step kind and state, from and to). */
function eventLabel(e: ItemEvent): string | null {
  const name = typeof e.event === 'string' && e.event.trim() ? e.event : null
  if (!name) return null
  const d = e.data && typeof e.data === 'object' ? e.data : {}
  if (name === 'step.started' || name === 'step.ended') {
    const kind = kindOf(d.kind)
    if (!kind) return name
    const state = name === 'step.ended' ? word(d.state) : null
    return `${kindWords(kind)} ${name === 'step.started' ? 'started' : `ended${state ? ` · ${state}` : ''}`}`
  }
  if (name === 'item.transition' || name === 'run.transition') {
    const to = word(d.to)
    if (!to) return name
    const from = word(d.from)
    return `${name === 'item.transition' ? 'Request' : 'Run'}: ${from ? `${from} → ` : ''}${to}`
  }
  return EVENT_LABEL[name] ?? name
}

/**
 * Who acted: `service` is the factory, `owner:<id>@<door>` the owner and `person:<id>@<door>` a person, each on that door.
 * An id is never shown; anything else (a person with no door, an unknown actor) shows no actor.
 */
export function eventActor(actor: unknown): string | null {
  if (actor === 'service') return 'factory'
  if (typeof actor !== 'string') return null
  const m = /^(owner|person):[^@\s]+@([a-z][a-z0-9-]{0,19})$/.exec(actor)
  if (!m) return null
  return `${m[1] === 'owner' ? 'owner' : 'a person'} · ${m[2]}`
}

/** The `status {key}` events as timeline rows, oldest first, as the factory lists them; rows with no event name are skipped. */
export function toEventRows(events: readonly ItemEvent[] | null | undefined): EventRow[] {
  if (!Array.isArray(events)) return []
  const rows: EventRow[] = []
  for (const e of events) {
    if (!e || typeof e !== 'object') continue
    const label = eventLabel(e)
    if (!label) continue
    rows.push({ at: typeof e.at === 'string' && !Number.isNaN(Date.parse(e.at)) ? e.at : null, label, actor: eventActor(e.actor) })
  }
  return rows
}
