import { ChevronRightIcon, ExternalLinkIcon, FileTextIcon, FolderIcon } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
import { EXTERNAL_REL, githubHref } from '../../links.ts'
import {
  NOT_PINNED, shortRef, sizeText, skillRef, sortSkills, sourceLabel, statusLines, usedChips, usedCount,
  type Catalogue, type Skill, type SkSort, type SkSortKey, type SkTree,
} from '../../skills.ts'
import { Markdown } from '../context/FileView.tsx'
import { Hl } from '../context/Hl.tsx'

const INDENT = 14
const uses = (n: number) => (n ? `${n} ${n === 1 ? 'use' : 'uses'}` : '')

/** The tree: This factory, then Packs → pack → Worker kits and skills. With a search every folder is open. */
export function SkillTree({ nodes, selected, onOpen, closed, onToggle, q }: {
  nodes: SkTree[]; selected: string | null; onOpen: (s: Skill) => void; closed: ReadonlySet<string>; onToggle: (id: string) => void; q: string
}) {
  const rows: ReactNode[] = []
  const walk = (list: SkTree[], depth: number) => {
    for (const n of list) {
      const pad = { paddingLeft: 10 + depth * INDENT }
      if (n.type === 'file') {
        const s = n.skill
        rows.push(<button key={n.id} type="button" className="cx-r" style={pad} aria-current={selected === s.key ? 'true' : undefined}
          onClick={() => onOpen(s)} data-sk-skill={s.id} title={s.path}>
          <span className="cx-ch" aria-hidden="true" /><FileTextIcon className="cx-ic" aria-hidden="true" />
          <span className="cx-nm"><Hl text={n.name} q={q} /></span>
          {!s.loaded && <i className="sk-off" title={s.source === 'local' ? 'Not loaded' : 'Not attached'} aria-label={s.source === 'local' ? 'Not loaded' : 'Not attached'} role="img" data-sk-unloaded />}
          {s.problem && <i className="cx-dot" title="Has a problem" aria-label="Has a problem" role="img" data-sk-problem />}
          <span className="cx-mt">{uses(usedCount(s))}</span>
        </button>)
        continue
      }
      const open = !!q || !closed.has(n.id)
      rows.push(<button key={n.id} type="button" className="cx-r cx-dir" style={pad} aria-expanded={open} onClick={() => onToggle(n.id)} data-sk-dir={n.id}>
        <ChevronRightIcon className="cx-ch" data-open={open} aria-hidden="true" /><FolderIcon className="cx-ic" aria-hidden="true" />
        <span className="cx-nm">{n.name}{n.hint && <> <span className="cx-faint">{n.hint}</span></>}</span>
        <span className="cx-mt">{n.count}</span>
      </button>)
      if (open) walk(n.children, depth + 1)
    }
  }
  walk(nodes, 0)
  return <div className="cx-tree" role="group" aria-label="Skills" data-sk-tree>{rows}</div>
}

const arrow = (s: SkSort, key: SkSortKey) => (s.key === key ? (s.dir === -1 ? ' ↓' : ' ↑') : '')

/** The list: Name (with the description under it), Source and Used by, each sortable; a click on the sorted one flips it. */
export function SkillList({ skills, selected, onOpen, sort, onSort, q }: {
  skills: readonly Skill[]; selected: string | null; onOpen: (s: Skill) => void; sort: SkSort; onSort: (k: SkSortKey) => void; q: string
}) {
  const col = (k: SkSortKey, label: string, className?: string) => <span className={className}>
    <button type="button" className="cx-sortb" data-on={sort.key === k} onClick={() => onSort(k)} data-sort={k}>{label}{arrow(sort, k)}</button>
  </span>
  return <div className="cx-list sk-list" aria-label="Skills" data-sk-list>
    <div className="cx-lh">{col('name', 'Name')}{col('source', 'Source', 'cx-wc')}{col('used', 'Used by')}</div>
    {sortSkills(skills, sort).map(s => <button key={s.key} type="button" className="cx-li" aria-current={selected === s.key ? 'true' : undefined}
      onClick={() => onOpen(s)} data-sk-skill={s.id} title={s.path}>
      <span className="cx-a">
        <FileTextIcon className="cx-ic" aria-hidden="true" />
        <span className="cx-a-t"><span className="cx-nm"><Hl text={s.id} q={q} /></span></span>
      </span>
      <span className="cx-where">{sourceLabel(s)}</span>
      <span className="cx-d" data-sk-used>{usedCount(s) || '—'}</span>
      {s.description && <span className="cx-sn"><Hl text={s.description} q={q} /></span>}
    </button>)}
  </div>
}

const CHIP_WORD = { stage: 'stage', worker: 'worker', app: 'app' } as const

/**
 * The open skill: its path, a meta line (source, the commit it was read at, size, GitHub), the description, why it is
 * not loaded or what is wrong with it, who uses it, and its text through the Context screen's Markdown reader.
 */
export function SkillView({ skill: s, cat, q, onBack }: { skill: Skill | null; cat: Catalogue; q: string; onBack: () => void }) {
  if (!s) return <div className="cx-view"><div className="cx-empty">Select a skill</div></div>
  const ref = shortRef(skillRef(s, cat))
  const href = githubHref(s.url)
  // A pack skill whose pack has no pin says so, as its folder in the tree does; an unknown size is left out.
  const pin = s.source === 'local' ? (ref ? `@${ref}` : null) : ref ? `pinned @${ref}` : s.pack !== null ? NOT_PINNED : null
  const meta = [s.source === 'local' ? 'Control repo' : sourceLabel(s), pin, sizeText(s.bytes)].filter((m): m is string => m !== null)
  const chips = usedChips(s)
  return <div className="cx-view" data-sk-view={s.key}>
    <button type="button" className="cx-back" onClick={onBack} data-sk-back>‹ Back</button>
    <div className="cx-crumb" title={s.path}>{s.path || s.ref}</div>
    <div className="cx-meta" data-sk-meta>
      {meta.map((m, i) => <Fragment key={i}>{i > 0 && <span aria-hidden="true">·</span>}<span>{m}</span></Fragment>)}
      {href && <><span aria-hidden="true">·</span>
        <a href={href} target="_blank" rel={EXTERNAL_REL} data-sk-github>Open in GitHub<ExternalLinkIcon className="cx-ext" aria-hidden="true" /></a></>}
    </div>
    <div className="cx-md"><h2 className="cx-h1"><Hl text={s.id} q={q} /></h2></div>
    {s.description && <p className="sk-lead"><Hl text={s.description} q={q} /></p>}
    {statusLines(s).map((l, i) => <p key={i} className={l.tone === 'bad' ? 'sk-status cx-bad' : 'sk-status'} data-sk-status={l.tone}>{l.text}</p>)}
    {chips.length > 0 && <>
      <div className="sk-h">{s.kind === 'kit' ? 'Part of a worker’s kit' : 'Used by'}</div>
      <div className="sk-chips" data-sk-used-by>{chips.map((c, i) => <span key={i} className="sk-chip" data-chip={c.kind}><i>{CHIP_WORD[c.kind]}</i>{c.value}</span>)}</div>
    </>}
    {s.loaded && !chips.length && <p className="sk-status" data-sk-status="mute">No stage, worker or app names it.</p>}
    {s.body && <Markdown text={s.body} q={q} />}
    {s.truncated && <p className="sk-status" data-sk-truncated>Not all of the text is shown{href ? ': open it in GitHub for the rest.' : '.'}</p>}
  </div>
}
