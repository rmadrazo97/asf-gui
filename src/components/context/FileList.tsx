import { FileTextIcon } from 'lucide-react'
import type { ContextFileRow } from '../../api.ts'
import { baseName, fileDate, rowId, shownDate, snippetAround, sortRows, whereText, type Sort, type SortKey } from '../../contextFiles.ts'
import { DueDot } from './FileTree.tsx'
import { Hl } from './Hl.tsx'

const arrow = (s: Sort, key: SortKey) => (s.key === key ? (s.dir === -1 ? ' ↓' : ' ↑') : '')

/**
 * The list: Name (with the search's snippet under it), Where and one date column, sorted by name, date modified or
 * date added. A click on the sorted column flips it; the date column's picker chooses which date it shows.
 */
export function FileList({ rows, selected, onOpen, sort, onSort, q, now }: {
  rows: readonly ContextFileRow[]; selected: string | null; onOpen: (r: ContextFileRow) => void
  sort: Sort; onSort: (key: SortKey) => void; q: string; now: number
}) {
  const dateKey: SortKey = sort.key === 'add' ? 'add' : 'mod'
  return <div className="cx-list" aria-label="Context files" data-ctx-list>
    <div className="cx-lh">
      <span>
        <button type="button" className="cx-sortb" data-on={sort.key === 'name'} onClick={() => onSort('name')} data-sort="name">Name{arrow(sort, 'name')}</button>
      </span>
      <span className="cx-wc">Where</span>
      <span className="cx-dc">
        <select aria-label="Date shown" value={dateKey} onChange={e => onSort(e.target.value as SortKey)} data-date-pick>
          <option value="mod">Date modified</option>
          <option value="add">Date added</option>
        </select>
        <button type="button" className="cx-sortb" data-on={sort.key !== 'name'} onClick={() => onSort(dateKey)} data-sort={dateKey}
          aria-label={sort.key === dateKey ? 'Reverse the order' : `Sort by ${dateKey === 'add' ? 'date added' : 'date modified'}`}>
          {sort.key === dateKey ? (sort.dir === -1 ? '↓' : '↑') : '↕'}
        </button>
      </span>
    </div>
    {sortRows(rows, sort).map(r => {
      const id = rowId(r)
      return <button key={id} type="button" className="cx-li" aria-current={selected === id ? 'true' : undefined} onClick={() => onOpen(r)} data-ctx-file={id} title={r.path}>
        <span className="cx-a">
          <FileTextIcon className="cx-ic" aria-hidden="true" />
          <span className="cx-a-t">
            <span className="cx-nm"><Hl text={baseName(r.path)} q={q} /> <DueDot overdue={r.overdue} /></span>
          </span>
        </span>
        <span className="cx-where">{whereText(r)}</span>
        <span className="cx-d">{fileDate(shownDate(r, dateKey), now)}</span>
        {/* The snippet spans the whole row, cut to start near its first hit, so the mark shows at every width. */}
        {r.match === 'text' && r.snippet && <span className="cx-sn" data-snippet><Hl text={snippetAround(r.snippet, q)} q={q} /></span>}
      </button>
    })}
  </div>
}
