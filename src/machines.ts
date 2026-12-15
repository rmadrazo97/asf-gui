// Pure mapping for the Machines and Context screens. A field the factory leaves out maps to null
// ("not reported"); nothing here ever fills in a value of its own.
import type { Item } from './data.ts'
import type {
  CiCheckRow, ConfigResponse, DeclaredToolchains, LearnSuggestion, LearnSuggestionsResponse, LocalModeHealth, SlotsResponse, VmToolchainsResponse,
} from './api.ts'

const str = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x : null)
const int = (x: unknown): number | null => (typeof x === 'number' && Number.isInteger(x) ? x : null)
const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null)
const strings = (x: unknown): string[] | null => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : null)

/**
 * The result of one read of a screen's own action. `stale`: a later read failed or the console is offline, so
 * `data` is the last good read, made at `at` (ms), shown marked out of date. `unreachable`: not read because
 * the console is offline.
 */
export type Read<T> = { state: 'loading' } | { state: 'ok'; data: T; at?: number; stale?: boolean } | { state: 'failed' } | { state: 'unreachable' }

/** `next`, read at `now`; a failed read keeps the last good one, marked out of date. */
export function keepLast<T>(prev: Read<T>, next: { state: 'ok'; data: T } | { state: 'failed' }, now: number): Read<T> {
  if (next.state === 'ok') return { ...next, at: now }
  return prev.state === 'ok' ? { ...prev, stale: true } : next
}

/** While offline nothing is read: the last good read is out of date, and one never made says the factory can't be reached. */
export function offlineRead<T>(read: Read<T>): Read<T> {
  return read.state === 'ok' ? { ...read, stale: true } : read.state === 'loading' ? { state: 'unreachable' } : read
}

/** What a screen shows of a read: nothing read while the factory is not live, except that it can't be reached. */
export const shownRead = <T>(read: Read<T>, live: boolean): Read<T> => (live || read.state === 'unreachable' ? read : { state: 'failed' })

/* ---------- slots ---------- */

/** One sandbox slot card. null: the factory did not report the field. */
export interface SlotCard {
  slot: number | null
  vm: string | null
  rule: string | null
  /** undefined: field missing; null: the factory says it could not tell. */
  toolchains: string[] | null | undefined
  login: string | null
  /** undefined: field missing; null: no step running in the slot. */
  liveStep: { key: string | null; kind: string | null } | null | undefined
}

export function toSlotCards(r: SlotsResponse | null | undefined): SlotCard[] | null {
  if (!r || !Array.isArray(r.slots)) return null
  return r.slots.filter(s => !!obj(s)).map(s => {
    const step = s.liveStep === null ? null : obj(s.liveStep)
    return {
      slot: int(s.slot), vm: str(s.vm), rule: str(s.rule), login: str(s.login),
      toolchains: s.toolchains === null ? null : strings(s.toolchains) ?? undefined,
      liveStep: step === null ? (s.liveStep === null ? null : undefined) : { key: str(step.key), kind: str(step.kind) },
    }
  })
}

/* ---------- declared toolchains against the VM ---------- */

/**
 * match: the VM holds what the app declares; mismatch: it lacks it or holds another version;
 * unreported: the factory does not say what the VM holds, so nothing is compared.
 */
export type ToolchainState = 'match' | 'mismatch' | 'unreported'

export interface ToolchainRow {
  app: string | null
  tool: string
  declared: string
  /** What the VM holds; null when not reported, "missing" when the VM lacks it. */
  vm: string | null
  state: ToolchainState
}

const MISSING = 'missing'
const majorOf = (v: string): number | null => { const m = /(\d+)/.exec(v); return m ? Number(m[1]) : null }
const semverOf = (v: string): string | null => /(\d+\.\d+\.\d+)/.exec(v)?.[1] ?? null

/** Compares each app's declared toolchains with check.found. Only node and rust are reported for the VM. */
export function toToolchainRows(r: VmToolchainsResponse | null | undefined): ToolchainRow[] | null {
  if (!r || !Array.isArray(r.apps)) return null
  const found = obj(r.check) ? obj(r.check?.found) : null
  const vmSide = (key: 'node' | 'rust'): string | null | undefined => {
    if (!found || !(key in found)) return undefined
    return found[key] === null ? null : str(found[key]) ?? undefined
  }
  const rows: ToolchainRow[] = []
  for (const a of r.apps) {
    if (!obj(a)) continue
    const app = str(a.name)
    const t: DeclaredToolchains = obj(a.toolchains) ?? {}
    const compare = (tool: 'node' | 'rust', declared: string, same: (held: string) => boolean) => {
      const held = vmSide(tool)
      if (held === undefined) rows.push({ app, tool, declared, vm: null, state: 'unreported' })
      else if (held === null) rows.push({ app, tool, declared, vm: MISSING, state: 'mismatch' })
      else rows.push({ app, tool, declared, vm: held, state: same(held) ? 'match' : 'mismatch' })
    }
    const node = int(t.node)
    if (node !== null) compare('node', String(node), held => majorOf(held) === node)
    const rust = str(t.rust)
    if (rust !== null) compare('rust', rust, held => semverOf(held) === rust)
    const comps = strings(t.rustComponents)
    if (comps?.length) rows.push({ app, tool: 'rust components', declared: comps.join(', '), vm: null, state: 'unreported' })
    const pkgs = strings(t.packages)
    if (pkgs?.length) rows.push({ app, tool: 'packages', declared: pkgs.join(', '), vm: null, state: 'unreported' })
    const pg = int(t.postgres)
    if (pg !== null) rows.push({ app, tool: 'postgres', declared: String(pg), vm: null, state: 'unreported' })
  }
  return rows
}

/** The VM toolchain check itself: its status and rule; null fields were not reported. */
export function toolchainCheck(r: VmToolchainsResponse | null | undefined): { status: string | null; rule: string | null; ran: boolean } {
  const c = obj(r?.check)
  return { status: str(c?.status), rule: str(c?.rule), ran: !!c }
}

/* ---------- status.health: factory mode and CI runner checks ---------- */

/** status.health.localMode; undefined when the health block or the field is missing. */
export function localModeOf(health: unknown): { mode: string | null; route: string | null; protectionsOff: string[] | null } | undefined {
  const lm = obj(obj(health)?.localMode) as Partial<LocalModeHealth> | null
  if (!lm) return undefined
  return { mode: str(lm.mode), route: str(lm.route), protectionsOff: strings(lm.protectionsOff) }
}

export interface CiCheckLine { app: string | null; status: string | null; rule: string | null; failures: { file: string | null; line: number | null; rule: string | null; fix: string | null }[] }

/** status.health.ciCheck rows, one per app; null when the field is missing or not a list. */
export function ciChecksOf(health: unknown): CiCheckLine[] | null {
  const rows = obj(health)?.ciCheck
  if (!Array.isArray(rows)) return null
  return (rows as CiCheckRow[]).filter(r => !!obj(r)).map(r => ({
    app: str(r.app), status: str(r.status), rule: str(r.rule),
    failures: (Array.isArray(r.failures) ? r.failures : []).filter(f => !!obj(f))
      .map(f => ({ file: str(f.file), line: int(f.line), rule: str(f.rule), fix: str(f.fix) })),
  }))
}

/* ---------- Context: skills, packs, suggestions ---------- */

export interface AppContext {
  app: string
  /** apps.<app>.skills as the factory serves it; null when it does not report the field. */
  skills: string[] | null
}

/** One entry per configured app; null when config has no app list. */
export function appContexts(config: ConfigResponse | null | undefined): AppContext[] | null {
  if (!config || !Array.isArray(config.apps)) return null
  return config.apps.filter(a => !!obj(a) && !!str(a.name)).map(a => {
    const raw = (a as Record<string, unknown>).skills
    const skills = Array.isArray(raw)
      ? raw.map(s => str(s) ?? str(obj(s)?.name)).filter((s): s is string => s !== null)
      : null
    return { app: a.name, skills }
  })
}

/** The pinned core pack; undefined when config does not report it, null when none is pinned. */
export function pinnedPack(config: ConfigResponse | null | undefined): { ref: string | null; commit: string | null } | null | undefined {
  if (!config || !('pack' in config)) return undefined
  if (config.pack === null) return null
  const p = obj(config.pack)
  return p ? { ref: str(p.ref), commit: str(p.commit) } : undefined
}

/** Suggestions grouped by app, in the order the factory sent them; null when the list is missing. */
export function suggestionsByApp(r: LearnSuggestionsResponse | null | undefined): Map<string | null, LearnSuggestion[]> | null {
  if (!r || !Array.isArray(r.suggestions)) return null
  const by = new Map<string | null, LearnSuggestion[]>()
  for (const s of r.suggestions) {
    if (!obj(s)) continue
    const app = str(s.app)
    by.set(app, [...(by.get(app) ?? []), s])
  }
  return by
}

/** At most this many items are checked for an explain diagram, most recently updated first. */
export const EXPLAIN_PROBES = 20

/** The items whose explain diagram is checked: most recently updated first, at most EXPLAIN_PROBES. */
export function explainCandidates(items: Item[]): Item[] {
  return [...items].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')).slice(0, EXPLAIN_PROBES)
}
