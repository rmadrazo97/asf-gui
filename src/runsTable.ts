// The Runs table (the approved Runs mock), from what the factory serves. Open runs come from /v1/status (`items` with a
// run), finished requests from /v1/history; a key in both shows once, as status has it, and a key status lists with no
// run is left out. A history row whose `runId` is null never ran (a draft that expired, a request cancelled before its
// run) and is left out: this is a table of runs. An older factory sends no `runId`, so it cannot say which finished
// requests ran: its history rows all show, as before. Pure, so it can be tested. A field the factory does not send for
// a row stays null and shows as "—", never a guess.
import type { HistoryRow, HistoryState } from './api.ts'
import type { Item } from './data.ts'
import { standInTitle } from './inbox.ts'
import { githubHref } from './links.ts'
import type { RunView } from './runs.ts'

/** The state a row shows: the run's, and for a finished request how it ended. */
export type RunStatus = 'running' | 'waiting' | 'queued' | 'blocked' | 'failed' | 'done' | 'merged' | 'taken-back' | 'cancelled' | 'expired'

/** In the order the State filter lists them, which is also the State column's sort order. */
export const RUN_STATUSES: readonly RunStatus[] = ['running', 'waiting', 'queued', 'blocked', 'failed', 'done', 'merged', 'taken-back', 'cancelled', 'expired']
export const STATUS_LABEL: Record<RunStatus, string> = {
  running: 'Running', waiting: 'Waiting', queued: 'Queued', blocked: 'Blocked', failed: 'Failed', done: 'Done',
  merged: 'Merged', 'taken-back': 'Taken back', cancelled: 'Cancelled', expired: 'Expired',
}
/** The quick chips above the table, as the mock has them. */
export const QUICK_STATUSES: readonly RunStatus[] = ['running', 'waiting', 'failed', 'blocked', 'merged', 'cancelled']
/** States in which the run is over: the Step column says how it ended. */
const ENDED: ReadonlySet<RunStatus> = new Set(['done', 'merged', 'taken-back', 'cancelled', 'expired'])
/** Every history state: the table shows failed requests too, not only the Inbox's Done states. */
export const RUN_HISTORY_STATES: readonly HistoryState[] = ['merged', 'taken-back', 'cancelled', 'expired', 'failed']

export interface RunTableRow {
  key: string
  title: string
  /** The factory sent no title: `title` is the key (or "Untitled"). */
  untitled: boolean
  app: string | null
  status: RunStatus
  /** A short tag after the key: what a waiting run waits for, or why it stopped, as the factory says it. */
  note: { text: string; bad: boolean } | null
  /** The factory's step (`progress.step`, else the live step's kind) and percent; null when it sends none. */
  step: string | null
  percent: number | null
  /** The pull request's number, and its GitHub address when it is one. */
  pr: number | null
  prHref: string | null
  /** Who asked: a person or an agent; null when the factory does not say. */
  origin: 'person' | 'agent' | null
  /**
   * `spendUsd`, the run's priced calls, as "$1.84"; with none, the cost the harness reported (`reportedCostUsd`, list
   * price), said the same way with `spendReported` set; null when the factory sends neither.
   */
  spend: string | null
  /** The amount `spend` shows, for sorting; null with it. */
  spendValue: number | null
  /** `spend` is the harness-reported cost at list price, not the run's priced calls. */
  spendReported: boolean
  /** When it last changed (status `updatedAt`) or finished (history `at`). */
  at: string | null
  atMs: number | null
  /** Where the row comes from. */
  source: 'status' | 'history'
  /** The item for the detail panel. */
  item: Item
}

const time = (iso: string | null | undefined): number | null => { if (!iso) return null; const t = Date.parse(iso); return Number.isNaN(t) ? null : t }
const fact = (item: Item, label: string): string | null => item.facts?.find(([l]) => l === label)?.[1] ?? null
const originOf = (x: unknown): RunTableRow['origin'] => (x === 'person' || x === 'agent' ? x : null)
const amount = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null)
/**
 * An item's priced spend. From status (`spendUsd`, as sent): priced only in usage mode or when above 0, since a
 * count-mode run sends `spendUsd: 0` ("$0, unpriced"). An item built otherwise (no `spendUsd`) reads its spend fact.
 */
export function pricedOf(item: Item | null | undefined): number | null {
  if (!item) return null
  if (item.spendUsd !== undefined) return item.meterMode === 'usage' || item.spendUsd > 0 ? amount(item.spendUsd) : null
  const f = fact(item, 'spend')
  return f ? amount(Number(f.replace('$', ''))) : null
}
/**
 * The Spend cell: the priced spend when there is one, else the harness-reported cost (all steps, list price), marked;
 * never a made-up number.
 */
export function spendOf(priced: number | null, reported: number | null | undefined): Pick<RunTableRow, 'spend' | 'spendValue' | 'spendReported'> {
  if (priced !== null) return { spend: `$${priced.toFixed(2)}`, spendValue: priced, spendReported: false }
  const r = amount(reported)
  return r !== null ? { spend: `$${r.toFixed(2)}`, spendValue: r, spendReported: true } : { spend: null, spendValue: null, spendReported: false }
}
const realTitle = (t: string | null | undefined): string | null => (t && t.trim() && t !== '(no title)' ? t : null)
/** The number at the end of a GitHub pull request address, the only way history names one. */
const prNumberOf = (href: string | null): number | null => {
  const m = href ? /\/pull\/([1-9][0-9]*)\/?$/.exec(new URL(href).pathname) : null
  return m ? Number(m[1]) : null
}

/** The state a status run shows. A finished run of a merged request reads Merged (Taken back once undone). */
export function statusOf(run: RunView): RunStatus {
  if (run.group === 'live' || run.state === 'running') return 'running'
  if (run.state === 'queued') return 'queued'
  if (run.state === 'waiting') return run.wait === 'blocked' ? 'blocked' : 'waiting'
  if (run.state === 'failed') return 'failed'
  if (run.state === 'cancelled') return 'cancelled'
  if (run.item.state === 'merged') return run.item.takenBackBy ? 'taken-back' : 'merged'
  if (run.item.state === 'failed') return 'failed'
  if (run.item.state === 'cancelled') return 'cancelled'
  return run.state === 'done' ? 'done' : 'waiting'
}

function fromRun(run: RunView): RunTableRow {
  const status = statusOf(run)
  const title = realTitle(run.item.title)
  const named = title ? null : standInTitle(run.key, null)
  const reason = run.item.reason ?? null
  const prHref = githubHref(run.prUrl)
  return {
    key: run.key, title: title ?? named?.title ?? 'Untitled', untitled: !title, app: run.app, status,
    note: status === 'waiting' && run.wait ? { text: `waiting · ${run.wait}`, bad: false }
      : (status === 'failed' || status === 'blocked') && reason ? { text: reason, bad: true } : null,
    // The factory's progress step; with none, the step running now (status.liveStep) when this is its run.
    step: run.item.progress?.step ?? run.step, percent: run.item.progress?.percent ?? null,
    pr: run.pr, prHref, origin: run.origin, ...spendOf(pricedOf(run.item), run.item.reportedCostUsd),
    at: run.item.updatedAt, atMs: run.updatedMs, source: 'status', item: run.item,
  }
}

/** The detail panel's item for a finished request only history lists (as the Inbox's Done rows build it). */
export function itemForHistory(h: HistoryRow): Item {
  return {
    key: h.key, title: realTitle(h.title) ?? standInTitle(h.key, null)?.title ?? 'Untitled', state: h.state, run: null, route: null, agent: null,
    pr: null, prUrl: h.prUrl, tier: null, wait: null, ...(h.reason ? { reason: h.reason } : {}),
    updated: '—', steps: null, app: h.app, updatedAt: h.at, ...(h.takenBackBy ? { takenBackBy: h.takenBackBy } : {}),
  }
}

/**
 * A finished request from history. `merged` (status's last merged items) fills what history does not carry for the
 * same key: the step, the pull request number, and who asked and the spend when history does not say. Who asked is
 * history's `origin` when sent; the spend is status's priced spend, else history's `reportedCostUsd`. Anything else
 * stays null.
 */
function fromHistory(h: HistoryRow, merged: Item | undefined): RunTableRow {
  const title = realTitle(h.title) ?? realTitle(merged?.title)
  const named = title ? null : standInTitle(h.key, null)
  const prHref = githubHref(h.prUrl ?? merged?.prUrl)
  const status: RunStatus = h.state
  return {
    key: h.key, title: title ?? named?.title ?? 'Untitled', untitled: !title, app: h.app, status,
    note: status === 'failed' && h.reason ? { text: h.reason, bad: true }
      : status === 'taken-back' && h.takenBackBy ? { text: `by ${h.takenBackBy}`, bad: false } : null,
    step: merged?.progress?.step ?? null, percent: merged?.progress?.percent ?? null,
    pr: merged?.pr ?? prNumberOf(prHref), prHref,
    origin: originOf(h.origin) ?? (merged ? originOf(fact(merged, 'origin')) : null),
    ...spendOf(pricedOf(merged), h.reportedCostUsd ?? merged?.reportedCostUsd),
    at: h.at, atMs: time(h.at), source: 'history', item: merged ? { ...merged, ...(h.takenBackBy ? { takenBackBy: h.takenBackBy } : {}) } : itemForHistory(h),
  }
}

/** A merged request from status's `merged` list, shown when history has not been read (or this factory has none). */
function fromMerged(m: Item): RunTableRow {
  const title = realTitle(m.title)
  const named = title ? null : standInTitle(m.key, null)
  const prHref = githubHref(m.prUrl)
  return {
    key: m.key, title: title ?? named?.title ?? 'Untitled', untitled: !title, app: m.app, status: m.takenBackBy ? 'taken-back' : 'merged',
    note: m.takenBackBy ? { text: `by ${m.takenBackBy}`, bad: false } : null,
    step: m.progress?.step ?? null, percent: m.progress?.percent ?? null, pr: m.pr, prHref,
    origin: originOf(fact(m, 'origin')), ...spendOf(pricedOf(m), m.reportedCostUsd), at: m.updatedAt, atMs: time(m.updatedAt), source: 'status', item: m,
  }
}

/**
 * The table's rows: every status run, then each history row whose key status does not list. A history row whose key
 * status lists with no run (`items`, an open item whose `run` is null, such as a failed triage) is left out, and so is
 * one in a state this console does not know and one whose `runId` is null (it never ran; absent: an older factory). With no history (`null`: not read yet, failed, or an older factory),
 * status's last merged requests stand in for the finished ones.
 */
export function toRunTable(runs: readonly RunView[], history: readonly HistoryRow[] | null, merged: readonly Item[] | null,
  items: readonly Item[] = []): RunTableRow[] {
  const rows = runs.map(fromRun)
  const seen = new Set(rows.map(r => r.key))
  for (const i of items) if (i.run === null) seen.add(i.key)
  const add = (r: RunTableRow) => { if (!seen.has(r.key)) { seen.add(r.key); rows.push(r) } }
  if (history) {
    for (const h of history) if (RUN_HISTORY_STATES.includes(h.state) && h.runId !== null) add(fromHistory(h, merged?.find(m => m.key === h.key)))
  }
  else for (const m of merged ?? []) if (m.state === 'merged') add(fromMerged(m))
  return rows
}

/** True when the run is over: the Step column then says how it ended. */
export const ended = (s: RunStatus): boolean => ENDED.has(s)

export type SortKey = 'status' | 'title' | 'app' | 'step' | 'pr' | 'origin' | 'spend' | 'at'
export interface RunQuery {
  status: ReadonlySet<RunStatus>
  app: ReadonlySet<string>
  origin: ReadonlySet<'person' | 'agent'>
  q: string
  sort: SortKey
  /** 1: the column's natural order (newest first for Updated); -1: reversed. */
  dir: 1 | -1
}
export const EMPTY_QUERY: RunQuery = { status: new Set(), app: new Set(), origin: new Set(), q: '', sort: 'at', dir: 1 }

/** A row's value in a column, for sorting; nulls sort last in the natural order. */
function sortValue(r: RunTableRow, k: SortKey): number | string {
  switch (k) {
    case 'status': return RUN_STATUSES.indexOf(r.status)
    case 'title': return r.title.toLowerCase()
    case 'app': return r.app ?? '￿'
    case 'step': return ended(r.status) ? 101 : r.percent ?? -1
    case 'pr': return r.pr ?? -1
    case 'origin': return r.origin ?? '￿'
    case 'spend': return -(r.spendValue ?? -1)
    case 'at': return -(r.atMs ?? Number.NEGATIVE_INFINITY)
  }
}

/** The rows the filters, the search and the sort leave, in order. */
export function queryRuns(rows: readonly RunTableRow[], f: RunQuery): RunTableRow[] {
  const q = f.q.trim().toLowerCase()
  return rows
    .filter(r => (!f.status.size || f.status.has(r.status)) && (!f.app.size || (r.app !== null && f.app.has(r.app)))
      && (!f.origin.size || (r.origin !== null && f.origin.has(r.origin))) && (!q || `${r.title} ${r.key}`.toLowerCase().includes(q)))
    .map((r, i) => [r, i] as const)
    .sort(([a, i], [b, j]) => {
      const x = sortValue(a, f.sort), y = sortValue(b, f.sort)
      return (x > y ? 1 : x < y ? -1 : 0) * f.dir || i - j
    })
    .map(([r]) => r)
}
