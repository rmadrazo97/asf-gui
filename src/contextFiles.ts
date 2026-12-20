// The Context screen's pure rules: the rows of /v1/context/files as a tree (Short, Medium, Long, with the control
// repo's files in a Shared folder last) or as a sorted list, the dates and the "Where" words, the meta line of an
// open file, and a small Markdown reader that only ever yields text (no HTML). Every value comes from a field of
// docs/api/v1-schemas.json; a missing one shows "—" or nothing.
import type { ContextFileInput, ContextFileResponse, ContextFileRow, ContextKind, ContextLeftOut } from './api.ts'

export type Tab = 'all' | ContextKind
export type ViewMode = 'tree' | 'list'
export type SortKey = 'mod' | 'add' | 'name'
export interface Sort { key: SortKey; dir: 1 | -1 }

export const TABS: readonly Tab[] = ['all', 'short', 'medium', 'long']
export const KIND_LABEL: Readonly<Record<ContextKind, string>> = { short: 'Short', medium: 'Medium', long: 'Long' }
/** What each memory is, for the tab and folder tooltips. */
export const KIND_HINT: Readonly<Record<ContextKind, string>> = {
  short: 'What one run tells its next step: build and fix reports, not in git, kept for a limited time (each file says until when)',
  medium: 'What recent runs learned: context/recent/, handed to agents for a limited time (each file says until when)',
  long: 'What stays true: AGENTS.md and context/ on the protected branch',
}
/** A new sort starts newest first for dates and A to Z for names. */
export const DEFAULT_SORT: Sort = { key: 'mod', dir: -1 }

/** One row's identity: a short row by its step, a git file by scope and path (AGENTS.md is in both scopes). */
export const rowId = (r: Pick<ContextFileRow, 'scope' | 'path' | 'step'>): string => (r.step ? `step:${r.step}` : `${r.scope}:${r.path}`)

/** The contextFile input for a row: exactly the schema's fields, the path sent back as the factory listed it. */
export const fileInput = (app: string, r: ContextFileRow): ContextFileInput =>
  (r.step ? { app, step: r.step } : { app, scope: r.scope, path: r.path })

export const baseName = (path: string): string => path.split('/').at(-1) ?? path

/** The path without the app's root (`apps/web/context/x.md` → `context/x.md`), for display only. */
export function withoutRoot(path: string, root: string | null | undefined): string {
  const r = (root ?? '').replace(/^\/+|\/+$/g, '')
  return r && path.startsWith(`${r}/`) ? path.slice(r.length + 1) : path
}

/** The folders and file name a row shows under its memory: Short by run, Medium flat, Long by path, Shared last. */
export function treePath(r: ContextFileRow, root: string | null | undefined): string[] {
  if (r.kind === 'medium') return [baseName(r.path)]
  if (r.kind === 'short') return r.path.split('/').filter(Boolean)
  const parts = (r.scope === 'shared' ? r.path : withoutRoot(r.path, root)).split('/').filter(Boolean)
  return r.scope === 'shared' ? [SHARED, ...parts] : parts
}

/** The Shared folder's name in the tree. A real folder of that name can only sit under it, never beside it. */
export const SHARED = 'Shared'

export type TreeNode =
  | { type: 'dir'; id: string; name: string; kind?: ContextKind; shared?: boolean; count: number; children: TreeNode[] }
  | { type: 'file'; id: string; name: string; row: ContextFileRow }

interface Dir { dirs: Map<string, Dir>; files: { name: string; row: ContextFileRow }[] }
const emptyDir = (): Dir => ({ dirs: new Map(), files: [] })

function toNodes(d: Dir, at: string, top: boolean): TreeNode[] {
  const dirs = [...d.dirs].map(([name, sub]): TreeNode => {
    const id = `${at}/${name}`
    const children = toNodes(sub, id, false)
    return { type: 'dir', id, name, ...(top && name === SHARED ? { shared: true } : {}), count: countFiles(children), children }
  })
  // Folders before files, each by name; the Shared folder after the app's files, last at its level.
  dirs.sort((a, b) => cmpName(a.name, b.name))
  const files = [...d.files].sort((a, b) => cmpName(a.name, b.name))
    .map((f): TreeNode => ({ type: 'file', id: `${at}/#${rowId(f.row)}`, name: f.name, row: f.row }))
  const isShared = (n: TreeNode) => n.type === 'dir' && !!n.shared
  return [...dirs.filter(n => !isShared(n)), ...files, ...dirs.filter(isShared)]
}

const countFiles = (nodes: TreeNode[]): number => nodes.reduce((n, x) => n + (x.type === 'file' ? 1 : x.count), 0)
const cmpName = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true }) || (a < b ? -1 : a > b ? 1 : 0)

/**
 * The tree of `rows`: on All, one folder per memory that has files (Short, Medium, Long, in that order); on one tab,
 * that memory's contents. Long holds the app's files, then the control repo's in a Shared folder last.
 */
export function buildTree(rows: readonly ContextFileRow[], tab: Tab, root: string | null | undefined): TreeNode[] {
  const kinds: ContextKind[] = tab === 'all' ? ['short', 'medium', 'long'] : [tab]
  const out: TreeNode[] = []
  for (const kind of kinds) {
    const top = emptyDir()
    for (const r of rows) {
      if (r.kind !== kind) continue
      const parts = treePath(r, root)
      let d = top
      for (const p of parts.slice(0, -1)) {
        let next = d.dirs.get(p)
        if (!next) { next = emptyDir(); d.dirs.set(p, next) }
        d = next
      }
      d.files.push({ name: parts.at(-1) ?? r.path, row: r })
    }
    const children = toNodes(top, kind, kind === 'long')
    if (tab !== 'all') return children
    if (children.length) out.push({ type: 'dir', id: kind, name: KIND_LABEL[kind], kind, count: countFiles(children), children })
  }
  return out
}

/** Rows on one tab. */
export const onTab = (rows: readonly ContextFileRow[], tab: Tab): ContextFileRow[] => (tab === 'all' ? [...rows] : rows.filter(r => r.kind === tab))

/** Files per tab. */
export function tabCounts(rows: readonly ContextFileRow[]): Record<Tab, number> {
  const n: Record<Tab, number> = { all: rows.length, short: 0, medium: 0, long: 0 }
  for (const r of rows) n[r.kind] += 1
  return n
}

const time = (iso: string | null | undefined): number | null => {
  if (!iso) return null
  const t = Date.parse(iso)
  return Number.isFinite(t) ? t : null
}

/** The date a list sorted by `key` shows: added for Date added, modified otherwise. */
export const shownDate = (r: ContextFileRow, key: SortKey): string | null => (key === 'add' ? r.addedAt ?? null : r.modifiedAt)

/** Rows sorted by name, date modified or date added; `dir` flips the order, and a row with no such date is always last. */
export function sortRows(rows: readonly ContextFileRow[], sort: Sort): ContextFileRow[] {
  const name = (r: ContextFileRow) => baseName(r.path)
  return [...rows].sort((a, b) => {
    if (sort.key === 'name') return cmpName(name(a), name(b)) * sort.dir || cmpName(a.path, b.path)
    const x = time(shownDate(a, sort.key)), y = time(shownDate(b, sort.key))
    if (x === null || y === null) return x === y ? cmpName(name(a), name(b)) : x === null ? 1 : -1
    return (x - y) * sort.dir || cmpName(name(a), name(b))
  })
}

/** A click on a column: the same column flips its order, another starts at its default order. */
export const nextSort = (cur: Sort, key: SortKey): Sort =>
  (cur.key === key ? { key, dir: cur.dir === 1 ? -1 : 1 } : { key, dir: key === 'name' ? 1 : -1 })

const DAY = 86_400_000
const startOfDay = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }

/** "Today 10:20 AM", "Yesterday 11:00 AM", else "Dec 16" ("Dec 16, 2025" in another year); "—" with no date. Local time. */
export function fileDate(iso: string | null | undefined, now: number): string {
  const t = time(iso)
  if (t === null) return '—'
  const days = Math.round((startOfDay(now) - startOfDay(t)) / DAY)
  const at = new Date(t)
  const clock = at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  if (days === 0) return `Today ${clock}`
  if (days === 1) return `Yesterday ${clock}`
  const sameYear = at.getFullYear() === new Date(now).getFullYear()
  return at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })
}

/** The day alone ("Dec 16", or with the year when it is not this year's): for "kept until" and review dates. */
export function dayText(iso: string | null | undefined, now: number): string {
  const t = time(iso)
  if (t === null) return '—'
  const at = new Date(t)
  return at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(at.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) })
}

/** The list's Where column: "Short · run SHOP-30", "Medium · this app", "Long · this app", "Long · Shared". */
export function whereText(r: ContextFileRow): string {
  if (r.kind === 'short') return `Short · ${r.key ? `run ${r.key}` : 'a run'}`
  return `${KIND_LABEL[r.kind]} · ${r.scope === 'shared' ? 'Shared' : 'this app'}`
}

/** Why a listed file has no text here. Every reason the schema lists. */
export const LEFT_OUT_TEXT: Readonly<Record<ContextLeftOut, string>> = {
  'hidden-text': 'it holds hidden text',
  link: 'it is a link, not a file',
  'too-large': 'it is too large to read',
  'not-text': 'it is not UTF-8 text',
  'no-room': 'it did not fit in the batch read',
  expired: 'it has expired',
  denied: 'the factory denies this path to agents',
  other: 'the factory could not read it',
  'unsafe-path': 'its path is not safe to read',
  'hidden-code-point': 'its name holds a hidden character',
  'not-context': 'it is not a context file',
  'not-markdown': 'it is not a Markdown file',
  forbidden: 'the factory forbids this path',
  'folded-denied': 'its name folds onto a denied path',
}
/** A left-out row that still opens: it was left out of the batch read for room only. */
export const opensAnyway = (r: ContextFileRow): boolean => r.leftOut === undefined || r.leftOut === 'no-room'
export const leftOutText = (r: ContextFileRow): string | null =>
  (r.leftOut && !opensAnyway(r) ? `Not shown: ${LEFT_OUT_TEXT[r.leftOut] ?? 'the factory left it out'}.` : null)

/** The open file's meta line, from served fields only. Red: the review date has passed. */
export interface MetaPart { text: string; tone?: 'bad' }
export function metaParts(row: ContextFileRow, file: ContextFileResponse | null, now: number): MetaPart[] {
  const out: MetaPart[] = []
  const commit = file?.commit
  if (row.kind !== 'short' && commit) out.push({ text: `@${commit.slice(0, 7)}` })
  if (row.kind !== 'short' && typeof file?.behind === 'number')
    out.push({ text: file.behind === 0 ? 'up to date' : `${file.behind} ${file.behind === 1 ? 'commit' : 'commits'} behind` })
  const overdue = file?.overdue ?? row.overdue
  const stale = file && 'staleAfter' in file ? file.staleAfter : row.staleAfter
  if (row.kind === 'long' && overdue)
    out.push({ text: stale ? `review was due ${dayText(stale, now)}` : 'review date could not be read', tone: 'bad' })
  const expires = file?.expiresAt ?? row.expiresAt
  if (expires && row.kind === 'short') out.push({ text: `kept until ${dayText(expires, now)}` })
  if (expires && row.kind === 'medium') out.push({ text: `handed to agents until ${dayText(expires, now)}` })
  const modified = file ? file.modifiedAt : row.modifiedAt
  if (modified) out.push({ text: `modified ${fileDate(modified, now)}` })
  return out
}

/** A case-insensitive RegExp for `q`, or null for an empty search. It matches on the original text, so offsets stay right. */
const hitRe = (q: string): RegExp | null => {
  const needle = q.trim()
  return needle ? new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu') : null
}

/** Parts of `text` with each case-insensitive hit of `q` marked. */
export function highlight(text: string, q: string): { text: string; hit: boolean }[] {
  const re = hitRe(q)
  if (!re) return [{ text, hit: false }]
  const out: { text: string; hit: boolean }[] = []
  let i = 0
  for (const m of text.matchAll(re)) {
    if (!m[0]) continue
    if (m.index > i) out.push({ text: text.slice(i, m.index), hit: false })
    out.push({ text: m[0], hit: true })
    i = m.index + m[0].length
  }
  if (i < text.length || !out.length) out.push({ text: text.slice(i), hit: false })
  return out
}

/**
 * The snippet as the list shows it: when the first hit of `q` sits further in than `lead` characters, the text
 * before it is cut at a space and replaced by "…", so the hit is in the first line the row shows.
 */
export function snippetAround(text: string, q: string, lead = 24): string {
  const re = hitRe(q)
  const at = re ? text.search(re) : -1
  if (at <= lead) return text
  const space = text.lastIndexOf(' ', at - lead)
  const from = space > 0 && at - space <= lead * 2 ? space + 1 : at - lead
  return `…${text.slice(from)}`
}

/* ---------- a small, safe Markdown reader: text only ---------- */

export type Inline = { t: 'text' | 'code' | 'b'; v: string }
export type Block =
  | { type: 'fm'; text: string }
  | { type: 'h'; level: 1 | 2 | 3; inline: Inline[] }
  | { type: 'ul' | 'ol'; items: Inline[][] }
  | { type: 'p'; inline: Inline[] }
  | { type: 'pre'; text: string }

/** `code` and **bold** spans; everything else is text (links stay as their text). */
export function inline(s: string): Inline[] {
  const out: Inline[] = []
  const re = /`([^`]+)`|\*\*([^*]+)\*\*/g
  let i = 0
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m.index > i) out.push({ t: 'text', v: s.slice(i, m.index) })
    out.push(m[1] !== undefined ? { t: 'code', v: m[1] } : { t: 'b', v: m[2] ?? '' })
    i = m.index + m[0].length
  }
  if (i < s.length) out.push({ t: 'text', v: s.slice(i) })
  return out
}

/**
 * Headings, bullet and numbered lists, fenced code, paragraphs, and a leading frontmatter block. A list item's
 * wrapped lines (indented, or a plain line right after it) join that item; a blank line inside a list keeps it open
 * when the next line is another item or indented.
 */
export function parseMarkdown(text: string): Block[] {
  const blocks: Block[] = []
  let body = text.replace(/\r\n?/g, '\n')
  const fm = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(body)
  if (fm) { blocks.push({ type: 'fm', text: fm[1] ?? '' }); body = body.slice(fm[0].length) }
  const lines = body.split('\n')
  let para: string[] = []
  let list: { type: 'ul' | 'ol'; items: string[] } | null = null
  let gap = false
  const endPara = () => { if (para.length) { blocks.push({ type: 'p', inline: inline(para.join(' ')) }); para = [] } }
  const endList = () => { if (list) { blocks.push({ type: list.type, items: list.items.map(inline) }); list = null }; gap = false }
  const flush = () => { endPara(); endList() }
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i] ?? ''
    if (/^\s*```/.test(l)) {
      flush()
      const code: string[] = []
      for (i++; i < lines.length && !/^\s*```/.test(lines[i] ?? ''); i++) code.push(lines[i] ?? '')
      blocks.push({ type: 'pre', text: code.join('\n') })
      continue
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(l)
    if (h) { flush(); blocks.push({ type: 'h', level: Math.min(3, h[1]?.length ?? 1) as 1 | 2 | 3, inline: inline(h[2] ?? '') }); continue }
    const li = /^\s*[-*+]\s+(.*)$/.exec(l), ol = /^\s*\d+[.)]\s+(.*)$/.exec(l)
    if (li || ol) {
      const type = li ? 'ul' : 'ol'
      endPara()
      if (list && list.type !== type) endList()
      list ??= { type, items: [] }
      list.items.push(((li ?? ol)?.[1] ?? '').trim())
      gap = false
      continue
    }
    if (!l.trim()) { endPara(); if (list) gap = true; continue }
    if (list && (!gap || /^\s/.test(l))) {
      const last = list.items.length - 1
      list.items[last] = `${list.items[last] ?? ''} ${l.trim()}`.trim()
      gap = false
      continue
    }
    endList()
    para.push(l.trim())
  }
  flush()
  return blocks
}

/** The policy lines to copy for context auto-merge; the file under .factory/policies/ is the control repo's own (the factory does not say which). */
export const autoMergeSnippet = (on: boolean): string => `spec:\n  context:\n    autoMerge: ${on}`

/* ---------- what the screen keeps between visits ---------- */

export const PREFS_KEY = 'asf-console.context'
export interface Prefs { tab: Tab; view: ViewMode; sort: Sort }
export const DEFAULT_PREFS: Prefs = { tab: 'all', view: 'tree', sort: DEFAULT_SORT }

/** The tab, view and sort kept in localStorage; the defaults for anything missing or unknown. The open file is not kept. */
export function readPrefs(): Prefs {
  try {
    const raw: unknown = JSON.parse(globalThis.localStorage?.getItem(PREFS_KEY) ?? 'null')
    if (!raw || typeof raw !== 'object') return DEFAULT_PREFS
    const p = raw as Record<string, unknown>
    const s = p.sort && typeof p.sort === 'object' ? p.sort as Record<string, unknown> : {}
    return {
      tab: TABS.includes(p.tab as Tab) ? p.tab as Tab : DEFAULT_PREFS.tab,
      view: p.view === 'list' || p.view === 'tree' ? p.view : DEFAULT_PREFS.view,
      sort: (s.key === 'mod' || s.key === 'add' || s.key === 'name') && (s.dir === 1 || s.dir === -1) ? { key: s.key, dir: s.dir } : DEFAULT_SORT,
    }
  } catch {
    return DEFAULT_PREFS
  }
}

export function writePrefs(p: Prefs): void {
  try { globalThis.localStorage?.setItem(PREFS_KEY, JSON.stringify(p)) } catch { /* storage off: keep them for this page only */ }
}
