// The Skills & tools screen's pure rules: the answer of POST /v1/skills read defensively (the contract is new, so a
// missing or odd field shows as nothing, never as sample data), the tabs (All, This factory, one per pack in the
// data), the search, the tree and the sorted list, the viewer's meta, used-by and status lines, and the tools in two
// groups. Every link comes from the factory's own `usedBy`, `url` and `pin`: nothing is guessed from names or paths.
import type { SkillRow, ToolRow } from './skillsApi.ts'

/* ---------- fixed texts ---------- */

export const READ_ONLY_TEXT = "Read-only here. Edit them in the factory's code."
export const READ_ONLY_TITLE = "The console only shows skills and tools. Change them with a pull request to the factory's code."
export const FOOTER_TEXT = 'Add or change a skill with a pull request to'
export const FOOTER_PATH = '.factory/skills/'
export const NOT_LOADED_LOCAL = 'Not loaded: no app lists it'
export const NOT_ATTACHED = 'Available, not attached'
export const NOT_ALLOWED = 'Not allowed by ceilings.tools'
export const NOT_PINNED = 'not pinned'
/** The note when the factory cut the skills list at its cap; `n` is how many it sent. */
export const listCutText = (n: number): string => `Only the first ${n} ${n === 1 ? 'skill is' : 'skills are'} listed.`

/* ---------- the answer, read defensively ---------- */

export interface Skill extends SkillRow {
  /** Unique on the page: ids repeat across packs and worker kits, so source, pack and path. */
  key: string
  /** id, description and body in lower case, once, for the search. */
  hay: string
}
export interface Catalogue {
  skills: Skill[]
  tools: ToolRow[]
  /** Pack alias → the commit it is pinned at. */
  pins: ReadonlyMap<string, string>
  control: { repo: string | null; ref: string | null }
  mode: 'legacy' | 'ofs' | null
  /** The factory cut the skills list at its cap: only the first ones are here. */
  skillsTruncated: boolean
}

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : null)
const str = (x: unknown): string => (typeof x === 'string' ? x : '')
const strOrNull = (x: unknown): string | null => (typeof x === 'string' && x ? x : null)
const strs = (x: unknown): string[] => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string' && v !== '') : [])
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : [])

/** The folder a SKILL.md sits in, for a row that came without an id. */
const folderOf = (path: string): string => path.split('/').filter(Boolean).at(-2) ?? path

function toSkill(x: unknown): SkillRow | null {
  const o = obj(x)
  if (!o) return null
  const path = str(o.path)
  const id = str(o.id) || folderOf(path)
  if (!id) return null
  const source = o.source === 'local' ? 'local' : 'pack'
  const u = obj(o.usedBy)
  // Null when the factory does not know the size (its pack could not be read), or sends something odd: never "0.0 KB".
  const bytes = typeof o.bytes === 'number' && Number.isFinite(o.bytes) && o.bytes >= 0 ? o.bytes : null
  return {
    id, ref: str(o.ref) || id, source, pack: source === 'pack' ? strOrNull(o.pack) : null, kind: o.kind === 'kit' ? 'kit' : 'skill',
    path, url: strOrNull(o.url), description: str(o.description), body: str(o.body), truncated: o.truncated === true, bytes,
    loaded: o.loaded !== false, usedBy: { stages: strs(u?.stages), workers: strs(u?.workers), apps: strs(u?.apps) }, problem: strOrNull(o.problem),
  }
}

function toTool(x: unknown): ToolRow | null {
  const o = obj(x)
  if (!o || !str(o.name)) return null
  return {
    name: str(o.name), group: o.group === 'mcp' ? 'mcp' : 'run', description: str(o.description), workers: strs(o.workers), path: strOrNull(o.path),
    allowed: typeof o.allowed === 'boolean' ? o.allowed : null,
  }
}

/** The answer as the screen uses it. Rows that are not objects, or have no id and no path, are left out. */
export function toCatalogue(raw: unknown): Catalogue {
  const o = obj(raw) ?? {}
  const seen = new Set<string>()
  const skills: Skill[] = []
  for (const r of list(o.skills).map(toSkill)) {
    if (!r) continue
    const base = JSON.stringify([r.source, r.pack, r.path || r.id])
    let key = base
    for (let n = 2; seen.has(key); n++) key = `${base}#${n}`
    seen.add(key)
    skills.push({ ...r, key, hay: `${r.id}\n${r.description}\n${r.body}`.toLowerCase() })
  }
  const pins = new Map<string, string>()
  for (const p of list(o.pin)) {
    const q = obj(p)
    if (q && str(q.pack) && !pins.has(str(q.pack))) pins.set(str(q.pack), str(q.ref))
  }
  const c = obj(o.control)
  return {
    skills, tools: list(o.tools).map(toTool).filter((t): t is ToolRow => t !== null), pins,
    control: { repo: strOrNull(c?.repo), ref: strOrNull(c?.ref) }, mode: o.mode === 'legacy' || o.mode === 'ofs' ? o.mode : null,
    skillsTruncated: o.skillsTruncated === true,
  }
}

/* ---------- tabs and search ---------- */

/** `all`, `local` (This factory), or `pack:<alias>` (namespaced, so a pack called `all` is still its own tab). */
export type SkillTab = string
export interface TabDef { value: SkillTab; label: string }

export const packTab = (alias: string): SkillTab => `pack:${alias}`
const PACK_UNKNOWN = '?'
const packOf = (s: SkillRow): string => s.pack ?? PACK_UNKNOWN
const packLabel = (alias: string): string => (alias === PACK_UNKNOWN ? 'Unnamed pack' : `${alias.charAt(0).toUpperCase()}${alias.slice(1)} pack`)

/** All, This factory, then one tab per pack: the pinned packs in the factory's order, then any other pack a skill names. */
export function skillTabs(cat: Catalogue): TabDef[] {
  const packs: string[] = []
  const add = (a: string) => { if (!packs.includes(a)) packs.push(a) }
  for (const a of cat.pins.keys()) if (cat.skills.some(s => s.source === 'pack' && packOf(s) === a)) add(a)
  for (const s of cat.skills) if (s.source === 'pack') add(packOf(s))
  return [{ value: 'all', label: 'All' }, { value: 'local', label: 'This factory' }, ...packs.map(a => ({ value: packTab(a), label: packLabel(a) }))]
}

export const onSkillTab = (s: Skill, tab: SkillTab): boolean =>
  tab === 'all' || (tab === 'local' ? s.source === 'local' : s.source === 'pack' && packTab(packOf(s)) === tab)

/** A skill matches when its name or text holds the search, any case. */
export const matches = (s: Skill, q: string): boolean => { const n = q.trim().toLowerCase(); return !n || s.hay.includes(n) }

export const shownSkills = (cat: Catalogue, tab: SkillTab, q: string): Skill[] => cat.skills.filter(s => onSkillTab(s, tab) && matches(s, q))

/* ---------- words ---------- */

export const shortRef = (ref: string | null | undefined): string | null => (ref ? ref.slice(0, 7) : null)
export const sourceLabel = (s: SkillRow): string => (s.source === 'local' ? 'This factory' : s.pack ? `${s.pack} pack` : 'pack')
export const usedCount = (s: SkillRow): number => s.usedBy.stages.length + s.usedBy.workers.length + s.usedBy.apps.length

/** The commit a pack is pinned at; null for a pack with no pin (or an unnamed one). */
const pinOf = (s: SkillRow, cat: Catalogue): string | null => (s.pack !== null ? cat.pins.get(s.pack) || null : null)

/** The commit the skill's text was read at: its pack's pin, or the control repo's applied commit. Null when not known. */
export const skillRef = (s: SkillRow, cat: Catalogue): string | null => (s.source === 'local' ? cat.control.ref : pinOf(s, cat))

/** "1.2 KB"; null when the size is not known. */
export const sizeText = (bytes: number | null): string | null => (bytes === null ? null : `${(bytes / 1024).toFixed(1)} KB`)

export interface Chip { kind: 'stage' | 'worker' | 'app'; value: string }
export const usedChips = (s: SkillRow): Chip[] => [
  ...s.usedBy.stages.map(value => ({ kind: 'stage' as const, value })),
  ...s.usedBy.workers.map(value => ({ kind: 'worker' as const, value })),
  ...s.usedBy.apps.map(value => ({ kind: 'app' as const, value })),
]

/** The lines under a skill's title: why it is not loaded, and the factory's problem, if any. */
export interface StatusLine { text: string; tone: 'mute' | 'bad' }
export function statusLines(s: SkillRow): StatusLine[] {
  const out: StatusLine[] = []
  if (!s.loaded) out.push({ text: s.source === 'local' ? NOT_LOADED_LOCAL : NOT_ATTACHED, tone: 'mute' })
  if (s.problem) out.push({ text: `Problem: ${s.problem}`, tone: 'bad' })
  return out
}

/* ---------- the tree ---------- */

export type SkTree =
  | { type: 'dir'; id: string; name: string; hint?: string; count: number; children: SkTree[] }
  | { type: 'file'; id: string; name: string; skill: Skill }

interface Dir { dirs: Map<string, Dir>; hints: Map<string, string>; files: Skill[] }
const emptyDir = (): Dir => ({ dirs: new Map(), hints: new Map(), files: [] })
const cmp = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true }) || (a < b ? -1 : a > b ? 1 : 0)

export const LOCAL_DIR = 'This factory'
export const PACKS_DIR = 'Packs'
export const KITS_DIR = 'Worker kits'

/**
 * This factory (`.factory/skills`) first, then Packs → each pack → Worker kits and its general skills. Folders before
 * skills, each by name; empty folders are not shown. The Packs folder says the pin when every pack in the catalogue
 * has the same one, else each pack folder says its own, or "not pinned" (so a pack with no pin never sits under a
 * Packs folder that says pinned).
 */
export function buildSkillTree(skills: readonly Skill[], cat: Catalogue): SkTree[] {
  const top = emptyDir()
  const into = (d: Dir, name: string): Dir => { let n = d.dirs.get(name); if (!n) { n = emptyDir(); d.dirs.set(name, n) } return n }
  // Over the whole catalogue, not the shown skills, so the hints do not move with a tab or a search.
  const refs = new Set(cat.skills.filter(s => s.source === 'pack').map(s => pinOf(s, cat)))
  const oneRef = refs.size === 1 ? [...refs][0] ?? null : null
  for (const s of skills) {
    if (s.source === 'local') { into(top, LOCAL_DIR).files.push(s); continue }
    const packs = into(top, PACKS_DIR)
    const alias = packOf(s)
    const pack = into(packs, alias)
    const ref = pinOf(s, cat)
    if (!oneRef) packs.hints.set(alias, ref ? `pinned @${shortRef(ref)}` : NOT_PINNED)
    ;(s.kind === 'kit' ? into(pack, KITS_DIR) : pack).files.push(s)
  }
  top.hints.set(LOCAL_DIR, '.factory/skills')
  if (oneRef) top.hints.set(PACKS_DIR, `pinned @${shortRef(oneRef)}`)
  const nodes = (d: Dir, at: string, root: boolean): SkTree[] => {
    const dirs = [...d.dirs].map(([name, sub]): SkTree => {
      const id = `${at}/${name}`
      const children = nodes(sub, id, false)
      const hint = d.hints.get(name)
      return { type: 'dir', id, name: alias(name, root), ...(hint ? { hint } : {}), count: count(children), children }
    })
    if (root) dirs.sort((a, b) => (a.name === LOCAL_DIR ? -1 : b.name === LOCAL_DIR ? 1 : 0))
    else dirs.sort((a, b) => cmp(a.name, b.name))
    const files = [...d.files].sort((a, b) => cmp(a.id, b.id) || cmp(a.path, b.path)).map((s): SkTree => ({ type: 'file', id: `${at}/#${s.key}`, name: s.id, skill: s }))
    return [...dirs, ...files]
  }
  return nodes(top, '', true)
}
const alias = (name: string, root: boolean) => (!root && name === PACK_UNKNOWN ? 'unnamed pack' : name)
const count = (n: SkTree[]): number => n.reduce((c, x) => c + (x.type === 'file' ? 1 : x.count), 0)

/* ---------- the list ---------- */

export type SkSortKey = 'name' | 'source' | 'used'
export interface SkSort { key: SkSortKey; dir: 1 | -1 }
export const DEFAULT_SK_SORT: SkSort = { key: 'name', dir: 1 }

/** Name and Source A to Z first, Used by most first; ties by name, then path. */
export function sortSkills(skills: readonly Skill[], sort: SkSort): Skill[] {
  return [...skills].sort((a, b) => {
    const by = sort.key === 'name' ? cmp(a.id, b.id) : sort.key === 'source' ? cmp(sourceLabel(a), sourceLabel(b)) : usedCount(a) - usedCount(b)
    return by * sort.dir || cmp(a.id, b.id) || cmp(a.path, b.path)
  })
}
export const nextSkSort = (cur: SkSort, key: SkSortKey): SkSort =>
  (cur.key === key ? { key, dir: cur.dir === 1 ? -1 : 1 } : { key, dir: key === 'used' ? -1 : 1 })

/* ---------- tools ---------- */

export type ToolsMode = 'legacy' | 'ofs' | null
export interface ToolGroup { group: 'run' | 'mcp'; title: string; lede: string; tools: ToolRow[] }
const RUN_LEDE = 'Tools the factory gives an agent during a step.'
/** Where run tools are set, by the factory's config mode; nothing when the factory does not say. */
const RUN_SOURCE: Record<'legacy' | 'ofs', string> = {
  legacy: "Set per agent in the pack agent's spec.tools.",
  ofs: "Set per worker in the worker's x-asf.tools.",
}
export const TOOL_GROUPS: readonly Omit<ToolGroup, 'tools'>[] = [
  { group: 'run', title: 'In runs', lede: RUN_LEDE },
  { group: 'mcp', title: 'For your agents', lede: "The factory's MCP door: what your own agents can call." },
]
export const toolGroups = (tools: readonly ToolRow[], mode: ToolsMode = null): ToolGroup[] =>
  TOOL_GROUPS.map(g => ({
    ...g,
    lede: g.group === 'run' && mode ? `${g.lede} ${RUN_SOURCE[mode]}` : g.lede,
    tools: tools.filter(t => t.group === g.group),
  }))
/** The file that sets run tools, by mode: the pack agent's (legacy) or the worker's (OFS); null when unknown. */
export const toolsSourceFile = (mode: ToolsMode): { file: string; key: string } | null =>
  mode === 'legacy' ? { file: 'agents/<name>.md', key: 'spec.tools' } : mode === 'ofs' ? { file: 'workers/<id>/worker.md', key: 'x-asf.tools' } : null

/** Who gets a run tool: "every step" for `*`, else the workers; an MCP tool says the door. */
export function toolUsers(t: ToolRow): string {
  if (t.group === 'mcp') return 'factory MCP'
  if (t.workers.includes('*')) return 'every step'
  return t.workers.length ? t.workers.join(' · ') : 'no worker lists it'
}
/** Allowed, not allowed, or nothing when the factory does not say. */
export const allowedText = (t: ToolRow): string | null => (t.allowed === true ? 'Allowed' : t.allowed === false ? NOT_ALLOWED : null)
