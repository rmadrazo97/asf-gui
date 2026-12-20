import { describe, expect, it } from 'vitest'
import type { ContextFileRow } from './api.ts'
import {
  buildTree, dayText, fileDate, fileInput, highlight, leftOutText, metaParts, nextSort, onTab, parseMarkdown, readPrefs, rowId, snippetAround, sortRows, tabCounts,
  treePath, whereText, withoutRoot, writePrefs, PREFS_KEY, type TreeNode,
} from './contextFiles.ts'
import { CONTEXT_ROWS, STEP_BUILD } from './fixtures/v1-context.ts'

const rows: ContextFileRow[] = [...CONTEXT_ROWS]
/** Names of a tree level, folders marked with a slash. */
const names = (nodes: TreeNode[]) => nodes.map(n => (n.type === 'dir' ? `${n.name}/` : n.name))
const dir = (nodes: TreeNode[], name: string) => {
  const d = nodes.find(n => n.type === 'dir' && n.name === name)
  if (d?.type !== 'dir') throw new Error(`no folder ${name}`)
  return d
}

describe('the tree', () => {
  it('on All: Short, Medium, Long with counts; short by run, medium flat, long by path with Shared last', () => {
    const t = buildTree(rows, 'all', null)
    expect(names(t)).toEqual(['Short/', 'Medium/', 'Long/'])
    expect(t.map(n => (n.type === 'dir' ? n.count : 0))).toEqual([3, 2, 10])
    expect(names(dir(t, 'Short').children)).toEqual(['SHOP-28/', 'SHOP-30/'])
    expect(names(dir(dir(t, 'Short').children, 'SHOP-30').children)).toEqual(['build-1.md', 'fix-2.md'])
    expect(names(dir(t, 'Medium').children)).toEqual(['2026-12-16-SHOP-21.md', '2026-12-17-SHOP-28.md'])
    const long = dir(t, 'Long').children
    // Folders before files, by name; the Shared folder last.
    expect(names(long)).toEqual(['context/', 'AGENTS.md', 'Shared/'])
    expect(names(dir(long, 'context').children)).toEqual(['decisions/', 'lessons.md', 'product.md', 'terms.md'])
    const shared = dir(long, 'Shared')
    expect(shared.shared).toBe(true)
    expect(shared.count).toBe(5)
    expect(names(shared.children)).toEqual(['context/', 'AGENTS.md'])
  })

  it('on one tab: that memory\'s contents, with no top folder', () => {
    expect(names(buildTree(rows, 'medium', null))).toEqual(['2026-12-16-SHOP-21.md', '2026-12-17-SHOP-28.md'])
    expect(names(buildTree(rows, 'long', null))).toEqual(['context/', 'AGENTS.md', 'Shared/'])
    expect(buildTree(rows.filter(r => r.kind !== 'short'), 'short', null)).toEqual([])
  })

  it('leaves out a memory with no files on All', () => {
    expect(names(buildTree(rows.filter(r => r.kind === 'long'), 'all', null))).toEqual(['Long/'])
  })

  it('shows an app\'s files without its root, and the Shared ones as the control repo has them', () => {
    const own: ContextFileRow = { kind: 'long', scope: 'app', path: 'apps/web/context/a.md', modifiedAt: null, bytes: 1 }
    expect(treePath(own, 'apps/web')).toEqual(['context', 'a.md'])
    expect(treePath(own, 'apps/web/')).toEqual(['context', 'a.md'])
    expect(treePath({ ...own, scope: 'shared' }, 'apps/web')).toEqual(['Shared', 'apps', 'web', 'context', 'a.md'])
    expect(withoutRoot('apps/webshop/x.md', 'apps/web')).toBe('apps/webshop/x.md')
    // A short row's folder is its path's first segment, so a clashing run keeps its own folder.
    const clash: ContextFileRow = { kind: 'short', scope: 'app', path: 'SHOP-30 (run 0000abcd)/build-1.md', step: STEP_BUILD, modifiedAt: null, bytes: 1 }
    expect(treePath(clash, null)).toEqual(['SHOP-30 (run 0000abcd)', 'build-1.md'])
  })

  it('keeps AGENTS.md of both scopes apart', () => {
    const ids = rows.filter(r => r.path === 'AGENTS.md').map(rowId)
    expect(ids).toEqual(['app:AGENTS.md', 'shared:AGENTS.md'])
    expect(rowId(rows[0]!)).toBe(`step:${STEP_BUILD}`)
  })
})

describe('tabs, sorts and dates', () => {
  it('counts per tab and filters on one', () => {
    expect(tabCounts(rows)).toEqual({ all: 15, short: 3, medium: 2, long: 10 })
    expect(onTab(rows, 'short').every(r => r.kind === 'short')).toBe(true)
  })

  it('sorts by date modified, date added or name, both ways; a missing date is always last', () => {
    const base = (key: 'mod' | 'add' | 'name', dir: 1 | -1) => sortRows(rows, { key, dir }).map(r => r.path)
    const newest = base('mod', -1)
    expect(newest[0]).toBe('SHOP-30/fix-2.md')
    expect(newest.at(-1)).toBe('context/vendor-table.md')
    const oldest = base('mod', 1)
    expect(oldest[0]).toBe('context/glossary.md')
    expect(oldest.at(-1)).toBe('context/vendor-table.md')
    const added = sortRows(rows, { key: 'add', dir: -1 })
    expect(added[0]?.path).toBe('context/recent/2026-12-17-SHOP-28.md')
    // Short rows and the decision have no addedAt: last both ways.
    for (const dir of [1, -1] as const) expect(sortRows(rows, { key: 'add', dir }).slice(-5).every(r => r.addedAt === undefined)).toBe(true)
    expect(base('name', 1)[0]).toBe('context/decisions/0001-prices-in-cents.md')
    expect(base('name', -1)[0]).toBe('context/vendor-table.md')
  })

  it('a click on the current column flips it; another column starts newest first, or A to Z for names', () => {
    expect(nextSort({ key: 'mod', dir: -1 }, 'mod')).toEqual({ key: 'mod', dir: 1 })
    expect(nextSort({ key: 'mod', dir: -1 }, 'add')).toEqual({ key: 'add', dir: -1 })
    expect(nextSort({ key: 'mod', dir: -1 }, 'name')).toEqual({ key: 'name', dir: 1 })
  })

  it('dates read Today and Yesterday with the time, else the day; no date is a dash', () => {
    const now = new Date(2026, 11, 18, 12, 0).getTime()
    expect(fileDate(new Date(2026, 11, 18, 10, 20).toISOString(), now)).toBe('Today 10:20 AM')
    expect(fileDate(new Date(2026, 11, 17, 23, 5).toISOString(), now)).toBe('Yesterday 11:05 PM')
    expect(fileDate(new Date(2026, 11, 16, 9, 0).toISOString(), now)).toBe('Dec 16')
    expect(fileDate(new Date(2025, 11, 16, 9, 0).toISOString(), now)).toBe('Dec 16, 2025')
    expect(fileDate(null, now)).toBe('—')
    expect(dayText(new Date(2027, 0, 17, 9, 0).toISOString(), now)).toBe('Jan 17, 2027')
  })

  it('says where each row comes from', () => {
    expect(rows.map(whereText).filter((x, i, a) => a.indexOf(x) === i)).toEqual([
      'Short · run SHOP-30', 'Short · run SHOP-28', 'Medium · this app', 'Long · this app', 'Long · Shared',
    ])
  })
})

describe('an open file', () => {
  const now = Date.parse('2026-12-18T12:00:00Z')
  const glossary = rows.find(r => r.scope === 'shared' && r.path === 'context/glossary.md')!
  it('its meta line holds served fields only: commit, behind, the review date, and when it changed', () => {
    const parts = metaParts(glossary, { kind: 'long', scope: 'shared', path: glossary.path, commit: 'c0ffee0123456789abcdef0123456789abcdef01', body: '', behind: 5,
      staleAfter: '2026-12-15T00:00:00.000Z', overdue: true, modifiedAt: glossary.modifiedAt }, now)
    expect(parts.map(p => p.text)).toEqual(['@c0ffee0', '5 commits behind', expect.stringMatching(/^review was due Dec 1[45]$/), expect.stringMatching(/^modified Dec [67]$/)])
    expect(parts[2]?.tone).toBe('bad')
    const up = metaParts(glossary, { kind: 'long', scope: 'shared', path: glossary.path, commit: 'c0ffee0123456789abcdef0123456789abcdef01', body: '', behind: 0, modifiedAt: null }, now)
    expect(up.map(p => p.text)).toEqual(['@c0ffee0', 'up to date', expect.stringContaining('review was due')])
  })

  it('a short row says how long it is kept, a medium row how long agents get it; neither has a commit', () => {
    const short = rows.find(r => r.kind === 'short')!
    expect(metaParts(short, null, now).map(p => p.text)).toEqual([expect.stringMatching(/^kept until Jan 1[67], 2027$/), expect.stringMatching(/^modified Today/)])
    const medium = rows.find(r => r.kind === 'medium')!
    expect(metaParts(medium, null, now).map(p => p.text)[0]).toMatch(/^handed to agents until Jan 1[45], 2027$/)
  })

  it('a left-out file says why; one left out for room only still opens', () => {
    const big = rows.find(r => r.leftOut)!
    expect(leftOutText(big)).toBe('Not shown: it is too large to read.')
    expect(leftOutText({ ...big, leftOut: 'no-room' })).toBeNull()
  })

  it('asks for a file with exactly the schema\'s fields', () => {
    expect(fileInput('shop', rows[0]!)).toEqual({ app: 'shop', step: STEP_BUILD })
    expect(fileInput('shop', glossary)).toEqual({ app: 'shop', scope: 'shared', path: 'context/glossary.md' })
  })
})

describe('the Markdown reader', () => {
  it('reads frontmatter, headings, lists, code and bold, and keeps everything else as text', () => {
    const b = parseMarkdown('---\nstale_after: 2026-12-15\n---\n# Title\n\nOne `code` and **bold**.\nSame paragraph.\n\n- a\n- b\n1. one\n\n```\n<b>x</b>\n```\n<script>alert(1)</script>\n[link](https://x.example)')
    expect(b.map(x => x.type)).toEqual(['fm', 'h', 'p', 'ul', 'ol', 'pre', 'p'])
    expect(b[0]).toEqual({ type: 'fm', text: 'stale_after: 2026-12-15' })
    expect(b[2]).toEqual({ type: 'p', inline: [{ t: 'text', v: 'One ' }, { t: 'code', v: 'code' }, { t: 'text', v: ' and ' }, { t: 'b', v: 'bold' }, { t: 'text', v: '. Same paragraph.' }] })
    expect(b[5]).toEqual({ type: 'pre', text: '<b>x</b>' })
    expect(b[6]).toEqual({ type: 'p', inline: [{ t: 'text', v: '<script>alert(1)</script> [link](https://x.example)' }] })
  })

  it('joins a list item\'s wrapped lines to that item', () => {
    const ol = parseMarkdown('1. First step that is long\n   and wraps here\n2. Second step\nwraps lazily\n3. Third')
    expect(ol).toEqual([{ type: 'ol', items: [
      [{ t: 'text', v: 'First step that is long and wraps here' }], [{ t: 'text', v: 'Second step wraps lazily' }], [{ t: 'text', v: 'Third' }],
    ] }])
    const ul = parseMarkdown('- `core/`: the workspace, with scripts in\n  `core/scripts`.\n- next\n\n  more of next\n\nA paragraph.')
    expect(ul.map(b => b.type)).toEqual(['ul', 'p'])
    expect(ul[0]).toEqual({ type: 'ul', items: [
      [{ t: 'code', v: 'core/' }, { t: 'text', v: ': the workspace, with scripts in ' }, { t: 'code', v: 'core/scripts' }, { t: 'text', v: '.' }],
      [{ t: 'text', v: 'next more of next' }],
    ] })
    expect(parseMarkdown('1. one\n\n2. two').map(b => b.type)).toEqual(['ol'])
  })

  it('marks each hit of the search, whatever its case', () => {
    expect(highlight('Tax and TAX', 'tax')).toEqual([{ text: 'Tax', hit: true }, { text: ' and ', hit: false }, { text: 'TAX', hit: true }])
    expect(highlight('none', '')).toEqual([{ text: 'none', hit: false }])
    expect(highlight('a.b axb', '.')).toEqual([{ text: 'a', hit: false }, { text: '.', hit: true }, { text: 'b axb', hit: false }])
  })

  it('marks the right characters when a letter before the hit lower-cases to more code units', () => {
    expect(highlight('İstanbul tax rate', 'TAX')).toEqual([{ text: 'İstanbul ', hit: false }, { text: 'tax', hit: true }, { text: ' rate', hit: false }])
  })

  it('cuts a snippet to start near its first hit', () => {
    const line = "- Learned: totals round once, at the end, with the **banker's** rule."
    expect(snippetAround(line, 'banker')).toBe("…at the end, with the **banker's** rule.")
    expect(snippetAround('Short line with tax', 'tax')).toBe('Short line with tax')
    expect(snippetAround(line, '')).toBe(line)
    expect(snippetAround(`${'x'.repeat(80)}tax`, 'tax')).toBe(`…${'x'.repeat(24)}tax`)
  })
})

describe('what the screen keeps', () => {
  it('keeps the tab, view and sort, and falls back to the defaults for anything unknown', () => {
    const store = new Map<string, string>()
    const ls = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
    const g = globalThis as { localStorage?: unknown }
    const before = g.localStorage
    g.localStorage = ls
    try {
      expect(readPrefs()).toEqual({ tab: 'all', view: 'tree', sort: { key: 'mod', dir: -1 } })
      writePrefs({ tab: 'long', view: 'list', sort: { key: 'name', dir: 1 } })
      expect(readPrefs()).toEqual({ tab: 'long', view: 'list', sort: { key: 'name', dir: 1 } })
      store.set(PREFS_KEY, JSON.stringify({ tab: 'x', view: 'grid', sort: { key: 'size', dir: 2 }, open: 'AGENTS.md' }))
      expect(readPrefs()).toEqual({ tab: 'all', view: 'tree', sort: { key: 'mod', dir: -1 } })
    } finally {
      g.localStorage = before
    }
  })
})
