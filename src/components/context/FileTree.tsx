import { ChevronRightIcon, FileTextIcon, FolderIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import type { ContextKind } from '../../api.ts'
import { fileDate, KIND_HINT, rowId, type TreeNode } from '../../contextFiles.ts'
import { Hl } from './Hl.tsx'

const INDENT = 14

/** A red dot: the file's review date has passed. The factory sends no other mark (no draft or agent-merged flag). */
export function DueDot({ overdue }: { overdue?: boolean }) {
  return overdue ? <i className="cx-dot" title="Past its review date" aria-label="Past its review date" role="img" data-overdue /> : null
}

/**
 * The tree: folders before files by name, Shared last, a count on each folder and the date on each file. `closed` holds
 * the folders the person closed; with a search every folder is open.
 */
export function FileTree({ nodes, selected, onOpen, closed, onToggle, q, now, sharedUnread }: {
  nodes: TreeNode[]; selected: string | null; onOpen: (n: Extract<TreeNode, { type: 'file' }>) => void
  closed: ReadonlySet<string>; onToggle: (id: string) => void; q: string; now: number
  /** The control repo could not be read: a faint row says so where Shared would be. */
  sharedUnread?: boolean
}) {
  const rows: ReactNode[] = []
  const walk = (list: TreeNode[], depth: number, inLong: boolean) => {
    for (const n of list) {
      const pad = { paddingLeft: 10 + depth * INDENT }
      if (n.type === 'file') {
        const id = rowId(n.row)
        rows.push(<button key={n.id} type="button" className="cx-r" style={pad} aria-current={selected === id ? 'true' : undefined}
          onClick={() => onOpen(n)} data-ctx-file={id} title={n.row.path}>
          <span className="cx-ch" aria-hidden="true" /><FileTextIcon className="cx-ic" aria-hidden="true" />
          <span className="cx-nm"><Hl text={n.name} q={q} /></span><DueDot overdue={n.row.overdue} />
          <span className="cx-mt">{fileDate(n.row.modifiedAt, now)}</span>
        </button>)
        continue
      }
      const open = !!q || !closed.has(n.id)
      const hint = n.kind ? KIND_HINT[n.kind as ContextKind] : n.shared ? "The control repo's files: every app gets them" : undefined
      rows.push(<button key={n.id} type="button" className="cx-r cx-dir" style={pad} aria-expanded={open} onClick={() => onToggle(n.id)}
        data-ctx-dir={n.id} title={hint}>
        <ChevronRightIcon className="cx-ch" data-open={open} aria-hidden="true" /><FolderIcon className="cx-ic" aria-hidden="true" />
        <span className="cx-nm">{n.shared ? <>Shared <span className="cx-faint">factory-wide</span></> : <Hl text={n.name} q={q} />}</span>
        <span className="cx-mt">{n.count}</span>
      </button>)
      if (open) walk(n.children, depth + 1, inLong || n.kind === 'long')
      if (sharedUnread && n.kind === 'long' && open) rows.push(<Unread key="shared-unread" depth={depth + 1} />)
    }
    if (sharedUnread && depth === 0 && !inLong && !list.some(n => n.type === 'dir' && n.kind === 'long')) rows.push(<Unread key="shared-unread" depth={0} />)
  }
  walk(nodes, 0, false)
  return <div className="cx-tree" role="group" aria-label="Context files" data-ctx-tree>{rows}</div>
}

function Unread({ depth }: { depth: number }) {
  return <div className="cx-r cx-unread" style={{ paddingLeft: 10 + depth * INDENT }} data-shared-unread>
    <span className="cx-ch" aria-hidden="true" /><FolderIcon className="cx-ic" aria-hidden="true" />
    <span className="cx-nm">Shared <span className="cx-faint">could not be read</span></span>
  </div>
}
