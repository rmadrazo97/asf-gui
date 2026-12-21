// An app's Skills & tools (the approved Skills & tools mock): every skill and tool the factory gives its agents, where
// each one is defined and who uses it. Read-only: the one read is POST /v1/skills through the console's proxy; a
// skill or tool changes with a pull request to the factory's code. It reuses the Context screen's panel, classes and
// Markdown reader.
import { InfoIcon, ListIcon, ListTreeIcon, SearchIcon } from 'lucide-react'
import { useDeferredValue, useMemo, useState } from 'react'
import {
  buildSkillTree, DEFAULT_SK_SORT, FOOTER_PATH, FOOTER_TEXT, listCutText, nextSkSort, READ_ONLY_TEXT, READ_ONLY_TITLE, shownSkills, skillTabs, onSkillTab, matches,
  type Catalogue, type SkillTab, type SkSort,
} from '../../skills.ts'
import type { Fetch } from '../../useItemDetail.ts'
import { SegmentedControl } from '../bui/segmented-control.tsx'
import { SkillList, SkillTree, SkillView } from './SkillParts.tsx'
import { ToolsView } from './ToolsView.tsx'
import { useSkills } from './useSkills.ts'
import '../context/context.css'
import './skills.css'

const globalFetch: Fetch = (input, init) => fetch(input, init)

/** #app/<name>/skills: live data only, never sample data. */
export function AppSkills({ app, live, offline, f = globalFetch }: { app: string; live: boolean; offline?: boolean; f?: Fetch }) {
  const read = useSkills(app, live && !offline, f)
  if (!live) return <p className="note" data-not-live>The factory is not live: Skills & tools shows live data only, never sample data.</p>
  return read.state === 'ok' ? <SkillsView key={app} app={app} cat={read.data} stale={read.stale} />
    : <section className="cx sk" aria-labelledby="sk-title" data-skills={app}>
      <h1 className="sr-only" id="sk-title">{app} · Skills & tools</h1>
      <div className="cx-w">
        {read.state === 'off' ? <div className="cx-empty" data-skills-off>This factory doesn't serve its skills and tools yet.</div>
          : read.state === 'loading' ? <div className="cx-empty" data-loading="skills" aria-busy="true">Reading the skills and tools…</div>
            : read.state === 'unavailable' ? <div className="cx-empty" data-skills-unavailable>The factory could not read its skills and tools. Try again in a moment.</div>
              : <div className="cx-empty" data-read-unavailable="skills">{UNAVAILABLE[read.state]}</div>}
      </div>
    </section>
}

const UNAVAILABLE: Record<'failed' | 'unreachable' | 'not-found', string> = {
  failed: 'Skills and tools unavailable: the factory did not answer.',
  unreachable: "Skills and tools unavailable: the factory can't be reached.",
  'not-found': 'The factory does not know this app.',
}

type Top = 'skills' | 'tools'
type View = 'tree' | 'list'

/** The screen for one answer (tests render it with a fixture). */
export function SkillsView({ app, cat, stale }: { app: string; cat: Catalogue; stale?: boolean }) {
  const [top, setTop] = useState<Top>('skills')
  const [tab, setTab] = useState<SkillTab>('all')
  const [view, setView] = useState<View>('tree')
  const [sort, setSort] = useState<SkSort>(DEFAULT_SK_SORT)
  const [search, setSearch] = useState('')
  const q = useDeferredValue(search).trim()
  const [sel, setSel] = useState<string | null>(null)
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set())

  const tabs = useMemo(() => skillTabs(cat), [cat])
  // A tab whose pack is gone after a read falls back to All.
  const onTab = tabs.some(t => t.value === tab) ? tab : 'all'
  const shown = useMemo(() => shownSkills(cat, onTab, q), [cat, onTab, q])
  const tree = useMemo(() => buildSkillTree(shown, cat), [shown, cat])
  const open = sel ? cat.skills.find(s => s.key === sel) ?? null : null
  const toggle = (id: string) => setClosed(c => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const nTools = cat.tools.length

  return <section className="cx sk" aria-labelledby="sk-title" data-skills={app}>
    <h1 className="sr-only" id="sk-title">{app} · Skills & tools</h1>
    <div className="sk-top">
      <SegmentedControl label="Show" value={top} onChange={setTop} className="sk-seg"
        options={[{ value: 'skills', label: 'Skills', count: String(cat.skills.length) }, { value: 'tools', label: 'Tools', count: String(nTools) }]} />
      <span className="sk-ro" title={READ_ONLY_TITLE} data-read-only><InfoIcon className="size-3.5" aria-hidden="true" />{READ_ONLY_TEXT}</span>
    </div>
    {stale && <div className="cx-stale" data-out-of-date="skills">Out of date: the last read failed.</div>}
    {top === 'tools' ? <ToolsView tools={cat.tools} mode={cat.mode} /> : <div className="cx-w">
      <div className="cx-bar">
        <div className="sk-tabs">
          <SegmentedControl label="Source" value={onTab} onChange={v => { setTab(v); setSel(null) }} className="cx-seg"
            options={tabs.map(t => ({ value: t.value, label: t.label, count: String(cat.skills.filter(s => onSkillTab(s, t.value) && matches(s, q)).length) }))} />
        </div>
        <label className="cx-s" title="Search skill names and text">
          <SearchIcon className="size-3.5" aria-hidden="true" />
          <input type="search" placeholder="Search names and text" aria-label="Search names and text" value={search} maxLength={400}
            onChange={e => setSearch(e.target.value)} data-sk-search />
        </label>
        <div className="cx-vt" role="group" aria-label="View">
          <button type="button" aria-pressed={view === 'tree'} title="Tree" aria-label="Tree" onClick={() => setView('tree')} data-view="tree">
            <ListTreeIcon className="size-4" aria-hidden="true" /></button>
          <button type="button" aria-pressed={view === 'list'} title="List" aria-label="List" onClick={() => setView('list')} data-view="list">
            <ListIcon className="size-4" aria-hidden="true" /></button>
        </div>
      </div>
      <div className="cx-body" data-view={view} data-file={open ? 'open' : undefined}>
        <div className="cx-pane">
          {!shown.length ? <div className="cx-empty" data-sk-none>{q ? 'Nothing matches.' : cat.skills.length ? 'No skills here.' : 'The factory lists no skills.'}</div>
            : view === 'tree' ? <SkillTree nodes={tree} selected={sel} onOpen={s => setSel(s.key)} closed={closed} onToggle={toggle} q={q} />
              : <SkillList skills={shown} selected={sel} onOpen={s => setSel(s.key)} sort={sort} onSort={k => setSort(cur => nextSkSort(cur, k))} q={q} />}
        </div>
        <SkillView skill={open} cat={cat} q={q} onBack={() => setSel(null)} />
      </div>
      <div className="cx-foot">
        <span data-sk-count>{`${shown.length} ${shown.length === 1 ? 'skill' : 'skills'}`}</span>
        {cat.skillsTruncated && <span className="sk-cut" data-skills-truncated>{listCutText(cat.skills.length)}</span>}
        <span className="cx-sp" />
        <span data-sk-foot>{FOOTER_TEXT} <code className="sk-mono">{FOOTER_PATH}</code></span>
      </div>
    </div>}
  </section>
}
