// An app's context files in one panel (the approved Context mock): All, Short, Medium and Long tabs with counts, a
// search over names and text, a Tree or List view, and the open file beside them. Read-only: the two reads are
// POST /v1/context/files and /v1/context/file, through the console's proxy.
import { ListIcon, ListTreeIcon, SearchIcon } from 'lucide-react'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import type { ConfigResponse, ContextFileRow } from '../../api.ts'
import {
  autoMergeSnippet, buildTree, KIND_LABEL, nextSort, onTab, readPrefs, rowId, TABS, tabCounts, writePrefs, type Prefs, type SortKey, type TreeNode,
} from '../../contextFiles.ts'
import { configApp } from '../../apps/scope.ts'
import { githubBlobHref } from '../../links.ts'
import type { Fetch } from '../../useItemDetail.ts'
import { SegmentedControl } from '../bui/segmented-control.tsx'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog.tsx'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover.tsx'
import { FileList } from './FileList.tsx'
import { FileTree } from './FileTree.tsx'
import { FileView } from './FileView.tsx'
import { useContextFile, useContextFiles } from './useContextFiles.ts'
import './context.css'

const globalFetch: Fetch = (input, init) => fetch(input, init)

/** The accept-rule suggestions behind the footer's link: their count and the card the dialog shows; null when off. */
export interface SuggestionsLink { count: number | null; card: ReactNode }

export function ContextBrowser({ app, config, live, now, suggestions, f = globalFetch }: {
  app: string; config: ConfigResponse | null
  /** The factory answers (live or only out of date); offline, nothing is read. */
  live: boolean
  now: number; suggestions: SuggestionsLink | null; f?: Fetch
}) {
  const [prefs, setPrefs] = useState<Prefs>(readPrefs)
  const save = useCallback((p: Partial<Prefs>) => setPrefs(cur => { const next = { ...cur, ...p }; writePrefs(next); return next }), [])
  const [search, setSearch] = useState('')
  const [sel, setSel] = useState<ContextFileRow | null>(null)
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set())
  const files = useContextFiles(app, search, live, f)
  const data = files.state === 'ok' ? files.data : null
  // The search the rows on screen were found with: marks and snippets follow the answer, not the box.
  const q = files.state === 'ok' ? files.q ?? '' : ''
  // The open row as the latest list has it (its dates and marks), else as it was opened.
  const row = useMemo(() => (sel && data?.files.find(r => rowId(r) === rowId(sel))) ?? sel, [sel, data])
  const commit = row ? (row.kind === 'short' ? null : row.scope === 'shared' ? data?.commits.shared ?? null : data?.commits.app ?? null) : null
  const file = useContextFile(app, row, commit, live, f)
  const cfgApp = configApp(config, app)
  const root = typeof cfgApp?.path === 'string' ? cfgApp.path : null
  const href = row && row.kind !== 'short' && file.state === 'ok'
    ? githubBlobHref(row.scope === 'shared' ? config?.controlRepo : cfgApp?.repo, file.data.commit, file.data.path) : null

  const all = useMemo(() => data?.files ?? [], [data])
  const counts = tabCounts(all)
  const shown = onTab(all, prefs.tab)
  const tree = useMemo(() => buildTree(all, prefs.tab, root), [all, prefs.tab, root])
  const toggle = (id: string) => setClosed(c => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const open = (r: ContextFileRow) => setSel(r)
  const sharedUnread = data?.commits.shared === null && (prefs.tab === 'all' || prefs.tab === 'long')
  const autoMerge = config?.context?.autoMerge

  return <section className="cx" aria-labelledby="cx-title" data-context-browser={app}>
    <h1 className="sr-only" id="cx-title">{app} · Context</h1>
    <div className="cx-w">
      <div className="cx-bar">
        <SegmentedControl label="Memory" value={prefs.tab} onChange={tab => save({ tab })} className="cx-seg"
          options={TABS.map(t => ({ value: t, label: t === 'all' ? 'All' : KIND_LABEL[t], count: data ? String(counts[t]) : null }))} />
        <label className="cx-s" title="Search file names and text">
          <SearchIcon className="size-3.5" aria-hidden="true" />
          <input type="search" placeholder="Search names and text" aria-label="Search names and text" value={search} maxLength={400}
            onChange={e => setSearch(e.target.value)} data-ctx-search />
        </label>
        <div className="cx-vt" role="group" aria-label="View">
          <button type="button" aria-pressed={prefs.view === 'tree'} title="Tree" aria-label="Tree" onClick={() => save({ view: 'tree' })} data-view="tree">
            <ListTreeIcon className="size-4" aria-hidden="true" /></button>
          <button type="button" aria-pressed={prefs.view === 'list'} title="List, sorted by date or name" aria-label="List" onClick={() => save({ view: 'list' })} data-view="list">
            <ListIcon className="size-4" aria-hidden="true" /></button>
        </div>
      </div>
      {files.state === 'off' ? <div className="cx-empty" data-ctx-off>This factory doesn't serve context files yet.</div>
        : files.state === 'loading' ? <Skeleton />
          : files.state !== 'ok' ? <div className="cx-empty" data-read-unavailable="context/files">{UNAVAILABLE[files.state]}</div>
            : <div className="cx-body" data-view={prefs.view} data-file={row ? 'open' : undefined}>
              <div className="cx-pane">
                {files.stale && <div className="cx-stale" data-out-of-date="context/files">Out of date: the last read failed.</div>}
                {data?.commits.app === null && <div className="cx-stale" data-app-unread>This app's repo could not be read: its files are not listed.</div>}
                {!shown.length && !sharedUnread ? <div className="cx-empty" data-ctx-none>{q ? 'Nothing matches.' : prefs.tab === 'all' ? 'No context files yet.' : `No ${KIND_LABEL[prefs.tab].toLowerCase()} memory yet.`}</div>
                  : prefs.view === 'tree'
                    ? <FileTree nodes={tree} selected={row ? rowId(row) : null} onOpen={(n: Extract<TreeNode, { type: 'file' }>) => open(n.row)} closed={closed} onToggle={toggle} q={q} now={now} sharedUnread={sharedUnread} />
                    : <FileList rows={shown} selected={row ? rowId(row) : null} onOpen={open} sort={prefs.sort} onSort={(k: SortKey) => save({ sort: nextSort(prefs.sort, k) })} q={q} now={now} />}
              </div>
              <FileView row={row} file={file} root={root} href={href} onBack={() => setSel(null)} q={q} now={now} />
            </div>}
      <div className="cx-foot">
        <span data-ctx-count>{data ? `${shown.length} ${shown.length === 1 ? 'file' : 'files'}` : ''}</span>
        {data?.truncated && <span className="cx-trunc" data-ctx-truncated title="A list cap was hit, or a date could not be found within the log cap">Some files are not listed</span>}
        <span className="cx-sp" />
        {suggestions && <SuggestionsDialog s={suggestions} />}
        {typeof autoMerge === 'boolean' && <AutoMerge on={autoMerge} />}
      </div>
    </div>
  </section>
}

const UNAVAILABLE: Record<'failed' | 'unreachable' | 'not-found', string> = {
  failed: 'Context files unavailable: the factory did not answer.',
  unreachable: "Context files unavailable: the factory can't be reached.",
  'not-found': 'The factory does not list context files for this app.',
}

function Skeleton() {
  return <div className="cx-body" data-loading="context/files" aria-busy="true">
    <div className="cx-pane">{[70, 55, 80, 45, 65, 50].map((w, i) => <div key={i} className="cx-sk" style={{ width: `${w}%`, margin: '10px 12px' }} />)}</div>
    <div className="cx-view" />
  </div>
}

function SuggestionsDialog({ s }: { s: SuggestionsLink }) {
  const [open, setOpen] = useState(false)
  return <Dialog open={open} onOpenChange={setOpen}>
    <button type="button" className="cx-link" onClick={() => setOpen(true)} data-ctx-suggestions>
      Accept-rule suggestions{s.count !== null ? ` (${s.count})` : ''}
    </button>
    <DialogContent className="w-[min(640px,94vw)] gap-3 px-5 pt-10 pb-5" data-suggestions-dialog>
      <DialogTitle className="sr-only">Accept-rule suggestions</DialogTitle>
      <DialogDescription className="sr-only">Briefs you accepted unchanged; adding the rule is a pull request.</DialogDescription>
      <div className="cx-dlg">{s.card}</div>
    </DialogContent>
  </Dialog>
}

function AutoMerge({ on }: { on: boolean }) {
  return <Popover>
    <PopoverTrigger asChild>
      <button type="button" className="cx-link" data-ctx-automerge={on ? 'on' : 'off'}>{on ? 'Agents may merge context changes' : 'People merge context changes'}</button>
    </PopoverTrigger>
    <PopoverContent align="end" side="top" className="cx-pop" data-ctx-automerge-pop>
      <p><b>Set in code.</b> {on
        ? 'The factory merges its own context-only pull requests (AGENTS.md and context/) once every check passes.'
        : 'Each context change waits for a person to merge it.'}</p>
      <p className="cx-faint">In the control repo's policy file under <code>.factory/policies/</code>, by pull request:</p>
      <pre data-ctx-automerge-snippet>{autoMergeSnippet(on)}</pre>
    </PopoverContent>
  </Popover>
}
