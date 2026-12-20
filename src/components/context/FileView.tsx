import { ExternalLinkIcon } from 'lucide-react'
import { Fragment } from 'react'
import type { ContextFileRow } from '../../api.ts'
import { KIND_LABEL, leftOutText, metaParts, parseMarkdown, treePath, type Block, type Inline } from '../../contextFiles.ts'
import { EXTERNAL_REL } from '../../links.ts'
import type { FileState } from './useContextFiles.ts'
import { Hl } from './Hl.tsx'

function Spans({ parts, q }: { parts: Inline[]; q: string }) {
  return <>{parts.map((p, i) => (p.t === 'code' ? <code key={i}><Hl text={p.v} q={q} /></code>
    : p.t === 'b' ? <b key={i}><Hl text={p.v} q={q} /></b> : <Hl key={i} text={p.v} q={q} />))}</>
}

/** Parsed Markdown blocks as React text nodes, never HTML; links stay plain text. Shared with the Agents screen. */
export function MdBlocks({ blocks, q = '' }: { blocks: readonly Block[]; q?: string }) {
  return <>{blocks.map((b, i) => {
    switch (b.type) {
      case 'fm': return <pre key={i} className="cx-fm" data-frontmatter>{b.text}</pre>
      case 'h': return b.level === 1 ? <h2 key={i} className="cx-h1"><Spans parts={b.inline} q={q} /></h2>
        : <h3 key={i} className={b.level === 2 ? 'cx-h2' : 'cx-h3'}><Spans parts={b.inline} q={q} /></h3>
      case 'ul': return <ul key={i}>{b.items.map((it, j) => <li key={j}><Spans parts={it} q={q} /></li>)}</ul>
      case 'ol': return <ol key={i}>{b.items.map((it, j) => <li key={j}><Spans parts={it} q={q} /></li>)}</ol>
      case 'pre': return <pre key={i} className="cx-pre"><Hl text={b.text} q={q} /></pre>
      default: return <p key={i}><Spans parts={b.inline} q={q} /></p>
    }
  })}</>
}

/** Inline spans (code, bold) of one block, as text nodes. */
export function MdInline({ parts }: { parts: Inline[] }) {
  return <Spans parts={parts} q="" />
}

/** The file's text through the small Markdown reader: text nodes only, never HTML; links stay plain text. */
export function Markdown({ text, q }: { text: string; q: string }) {
  return <div className="cx-md" data-ctx-body><MdBlocks blocks={parseMarkdown(text)} q={q} /></div>
}

/**
 * The open file: a back button (narrow screens), its path, a meta line from served fields only, a GitHub link for a
 * git file, and its text. A file the factory left out opens to one line saying why, never a body.
 */
export function FileView({ row, file, root, href, onBack, q, now }: {
  row: ContextFileRow | null; file: FileState; root: string | null; href: string | null; onBack: () => void; q: string; now: number
}) {
  if (!row) return <div className="cx-view"><div className="cx-empty">Select a file</div></div>
  const crumb = [KIND_LABEL[row.kind], ...treePath(row, root)].join(' / ')
  const why = leftOutText(row)
  const data = file.state === 'ok' ? file.data : null
  const meta = metaParts(row, data, now)
  return <div className="cx-view" data-ctx-view={row.path}>
    <button type="button" className="cx-back" onClick={onBack} data-ctx-back>‹ Back</button>
    <div className="cx-crumb" title={row.path}>{crumb}</div>
    <div className="cx-meta" data-ctx-meta>
      {meta.map((m, i) => <Fragment key={i}>{i > 0 && <span aria-hidden="true">·</span>}
        <span className={m.tone === 'bad' ? 'cx-bad' : undefined}>{m.text}</span></Fragment>)}
      {href && <>{meta.length > 0 && <span aria-hidden="true">·</span>}
        <a href={href} target="_blank" rel={EXTERNAL_REL} data-ctx-github>GitHub<ExternalLinkIcon className="cx-ext" aria-hidden="true" /></a></>}
    </div>
    {why ? <p className="cx-left" data-left-out={row.leftOut}>{why}</p>
      : file.state === 'loading' ? <div className="cx-md" data-loading="context/file" aria-busy="true"><div className="cx-sk w60" /><div className="cx-sk w90" /><div className="cx-sk w75" /></div>
        : file.state === 'not-found' ? <p className="cx-left" data-file-gone>This file is not listed any more, or the factory does not show it. Search again or pick another file.</p>
          : file.state !== 'ok' ? <p className="cx-left" data-read-unavailable="context/file">The file could not be read: the factory did not answer.</p>
            : <Markdown text={file.data.body} q={q} />}
  </div>
}
