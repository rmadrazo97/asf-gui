// The Agents screen's pure rules (the approved Agents mock, the Agents spec v1). `toAgents` reads the `agents` answer
// defensively: an agent without an id is dropped, a repeated id keeps its first row, a field of the wrong type is
// read as missing, and nothing below indexes a plain object by an id (ids such as `__proto__` and `constructor` are
// looked up with `find` or a Map). Every value shown is the factory's; the console adds only fixed copy and the
// "Never" band, which it finds in the charter itself.
import type {
  AgentAutonomy, AgentCharter, AgentGate, AgentKind, AgentLane, AgentLayer, AgentLive, AgentRow, AgentSource, AgentStage,
  AgentStatus, AgentsRunner, AgentTool, AgentTurns, LaneRole, LayerKind,
} from './agentsApi.ts'
import { parseMarkdown, type Block, type Inline } from './contextFiles.ts'
import { githubHref } from './links.ts'
import { duration } from './pipeline.ts'

/* ---------- the answer, read defensively ---------- */

export type Agent = AgentRow
export interface Agents {
  mode: 'legacy' | 'ofs'
  packs: { name: string; pin: string }[]
  unpinnedPacks: string[]
  /** Null when the factory sent no usable runner: the runtime chip and the Runs as bar say "not reported". */
  runner: AgentsRunner | null
  agentsTruncated: boolean
  agents: Agent[]
}

/** The most agents the read sends. */
export const AGENTS_MAX = 64

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
const text = (v: unknown): string => (typeof v === 'string' ? v : '')
const nat = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : [])
const oneOf = <T extends string>(v: unknown, all: readonly T[]): T | null => (all.includes(v as T) ? v as T : null)

const KINDS: readonly AgentKind[] = ['charter', 'composed', 'engine']
const STATUSES: readonly AgentStatus[] = ['active', 'off', 'unknown']
const ROLES: readonly LaneRole[] = ['agent', 'intake', 'session-review', 'scan', 'maintenance']
const LAYER_KINDS: readonly LayerKind[] = ['stage-prompt', 'kit-text', 'charter', 'skill', 'checks-rule', 'raise-skill', 'pack-skill', 'app-skill']

function toSource(v: unknown): AgentSource | null {
  if (!isObj(v) || !str(v.path)) return null
  return { repo: text(v.repo), ref: text(v.ref), path: v.path as string, url: githubHref(v.url) }
}

function toTurns(v: unknown): AgentTurns {
  if (v === 'runner') return 'runner'
  if (!isObj(v)) return null
  const fixed = nat(v.fixed)
  if (fixed !== null) return { fixed }
  const min = nat(v.min), max = nat(v.max)
  return min !== null && max !== null && max >= min ? { min, max } : null
}

function toStage(v: unknown): AgentStage | null {
  if (!isObj(v) || !str(v.id)) return null
  return {
    id: v.id as string, name: str(v.name) ?? (v.id as string),
    steps30d: nat(v.steps30d), medianMs: nat(v.medianMs), countedWith: str(v.countedWith),
    builtinTools: strs(v.builtinTools), mcp: v.mcp === true, turns: toTurns(v.turns), writeScope: str(v.writeScope),
  }
}

function toLayer(v: unknown): AgentLayer | null {
  const kind = isObj(v) ? oneOf(v.kind, LAYER_KINDS) : null
  if (!isObj(v) || !kind || !str(v.ref)) return null
  return {
    kind, ref: v.ref as string, path: str(v.path), url: githubHref(v.url), description: text(v.description),
    condition: str(v.condition), body: typeof v.body === 'string' ? v.body : null, truncated: v.truncated === true, apps: strs(v.apps),
  }
}

function toCharter(v: unknown): AgentCharter | null {
  if (!isObj(v) || typeof v.body !== 'string' || !str(v.path)) return null
  return { path: v.path as string, sourcePath: str(v.sourcePath) ?? (v.path as string), url: githubHref(v.url), body: v.body, truncated: v.truncated === true }
}

function toTool(v: unknown): AgentTool | null {
  if (!isObj(v) || !str(v.name)) return null
  return { name: v.name as string, allowed: typeof v.allowed === 'boolean' ? v.allowed : null, reason: str(v.reason) }
}

function toAutonomy(v: unknown): AgentAutonomy | null {
  if (!isObj(v)) return null
  const a: AgentAutonomy = {
    fixSteps: nat(v.fixSteps), conflictSteps: nat(v.conflictSteps), reviewFixOn: Array.isArray(v.reviewFixOn) ? strs(v.reviewFixOn) : null,
    raisedPerDay: nat(v.raisedPerDay), openRaised: nat(v.openRaised),
  }
  return Object.values(a).every(x => x === null) ? null : a
}

function toLane(v: unknown): AgentLane | null {
  const role = isObj(v) ? oneOf(v.role, ROLES) : null
  if (!isObj(v) || !role || !str(v.name)) return null
  return { name: v.name as string, triggers: strs(v.triggers), role, maxOpenPRs: nat(v.maxOpenPRs) }
}

function toLive(v: unknown): AgentLive | null {
  if (!isObj(v) || !str(v.key)) return null
  const at = str(v.startedAt)
  return { key: v.key as string, stage: str(v.stage), startedAt: at && Number.isFinite(Date.parse(at)) ? at : null }
}

function toGate(v: unknown): AgentGate | null {
  if (!isObj(v) || !str(v.id)) return null
  return { stage: text(v.stage), id: v.id as string, when: str(v.when) }
}

const list = <T>(v: unknown, f: (x: unknown) => T | null): T[] => (Array.isArray(v) ? v.map(f).filter((x): x is T => x !== null) : [])

function toAgent(v: unknown): Agent | null {
  if (!isObj(v) || !str(v.id)) return null
  const id = (v.id as string).trim()
  return {
    id, pack: str(v.pack), agentRef: str(v.agentRef), workerRole: str(v.workerRole),
    kind: oneOf(v.kind, KINDS) ?? 'composed',
    description: text(v.description),
    definedIn: toSource(v.definedIn) ?? { repo: '', ref: '', path: '', url: null },
    status: oneOf(v.status, STATUSES) ?? 'unknown',
    statusReason: str(v.statusReason) ?? 'not reported',
    stages: list(v.stages, toStage),
    from: strs(v.from), next: strs(v.next),
    gates: list(v.gates, toGate),
    layers: list(v.layers, toLayer),
    charter: toCharter(v.charter),
    tools: list(v.tools, toTool),
    autonomy: toAutonomy(v.autonomy),
    lanes: list(v.lanes, toLane),
    startsWith: str(v.startsWith),
    live: toLive(v.live),
  }
}

function toRunner(v: unknown): AgentsRunner | null {
  if (!isObj(v) || !str(v.harness)) return null
  const sb = isObj(v.sandbox) ? v.sandbox : null
  const next = isObj(v.next) && str(v.next.harness) ? { harness: v.next.harness as string, modelTier: text(v.next.modelTier) } : null
  return {
    harness: v.harness as string, harnessVersion: text(v.harnessVersion), modelTier: text(v.modelTier), modelId: str(v.modelId),
    route: str(v.route), plan: str(v.plan), maxTurns: nat(v.maxTurns) ?? 0, timeoutMinutes: nat(v.timeoutMinutes) ?? 0,
    maxBudgetUsd: nat(v.maxBudgetUsd),
    sandbox: sb ? { isolation: text(sb.isolation), egress: text(sb.egress), allowHosts: strs(sb.allowHosts), delivered: sb.delivered === true } : null,
    next,
  }
}

/** The `agents` answer as the screen reads it; null when it is not an answer at all. */
export function toAgents(raw: unknown): Agents | null {
  if (!isObj(raw) || !Array.isArray(raw.agents)) return null
  const seen = new Set<string>()
  const agents = raw.agents.map(toAgent).filter((a): a is Agent => !!a && !seen.has(a.id) && !!seen.add(a.id))
  return {
    mode: raw.mode === 'ofs' ? 'ofs' : 'legacy',
    packs: Array.isArray(raw.packs) ? raw.packs.flatMap(p => (isObj(p) && str(p.name) ? [{ name: p.name as string, pin: text(p.pin) }] : [])) : [],
    unpinnedPacks: strs(raw.unpinnedPacks),
    runner: toRunner(raw.runner),
    agentsTruncated: raw.agentsTruncated === true || agents.length > AGENTS_MAX,
    agents: agents.slice(0, AGENTS_MAX),
  }
}

/* ---------- kinds and groups ---------- */

/** Each kind's group title and caption, in the list's order. */
export const KIND_META: Readonly<Record<AgentKind, { label: string; caption: string }>> = {
  charter: { label: 'With a charter', caption: 'Their own written rules, on top of the stage prompt' },
  composed: { label: 'Composed', caption: 'Built from a stage prompt and skills' },
  engine: { label: 'No model', caption: 'Deterministic: nothing is sent to a model' },
}
/** A kind's short name on the detail's chips. */
export const KIND_CHIP: Readonly<Record<AgentKind, string>> = { charter: 'With a charter', composed: 'Composed', engine: 'No model' }

/** The groups the list draws, in order; a kind with no agent is left out. */
export function groupByKind(agents: readonly Agent[]): { kind: AgentKind; agents: Agent[] }[] {
  return KINDS.map(kind => ({ kind, agents: agents.filter(a => a.kind === kind) })).filter(g => g.agents.length > 0)
}

export const agentById = (agents: readonly Agent[], id: string | null): Agent | null => (id === null ? null : agents.find(a => a.id === id) ?? null)

/* ---------- status ---------- */

export const STATUS_WORD: Readonly<Record<AgentStatus, string>> = { active: 'Active', off: 'Off', unknown: 'Not reported' }

/** "8 active · 2 off", with "· N not reported" when the factory could not tell. */
export function countLine(agents: readonly Agent[]): string {
  const n = (s: AgentStatus) => agents.filter(a => a.status === s).length
  const parts = [`${n('active')} active`, `${n('off')} off`]
  if (n('unknown') > 0) parts.push(`${n('unknown')} not reported`)
  return parts.join(' · ')
}

/** "<pack> pack not pinned" for each known add-on pack that is not pinned. */
export const unpinnedLines = (a: Agents): string[] => a.unpinnedPacks.map(p => `${p} pack not pinned`)

/* ---------- the charter: sections and the Never band ---------- */

/** The heading of the one emphasised section, matched exactly (case aside). */
export const NEVER_HEADING = 'what you never do'

export interface Section {
  /** The level-2 heading's text, null for what comes before the first. */
  title: string | null
  /** The heading's spans (code, bold), for rendering. */
  heading: Inline[] | null
  blocks: Block[]
  never: boolean
}

const plain = (parts: Inline[]): string => parts.map(p => p.v).join('')

/** The charter's blocks grouped by level-2 heading (a leading frontmatter block and level-1 title are dropped). */
export function charterSections(body: string): Section[] {
  const out: Section[] = []
  let cur: Section = { title: null, heading: null, blocks: [], never: false }
  for (const b of parseMarkdown(body)) {
    // The frontmatter, and a title before the first section (the hero already names the agent), are left out.
    if (b.type === 'fm' || (b.type === 'h' && b.level === 1 && cur.title === null)) continue
    if (b.type === 'h' && b.level === 2) {
      if (cur.title !== null || cur.blocks.length) out.push(cur)
      const t = plain(b.inline).trim()
      cur = { title: t, heading: b.inline, blocks: [], never: t.toLowerCase() === NEVER_HEADING }
      continue
    }
    cur.blocks.push(b)
  }
  if (cur.title !== null || cur.blocks.length) out.push(cur)
  return out
}

/** The bullet items of the "What you never do" section; null when the charter has no such section. */
export function neverCount(body: string | null | undefined): number | null {
  if (!body) return null
  const s = charterSections(body).find(x => x.never)
  return s ? s.blocks.reduce((n, b) => n + (b.type === 'ul' ? b.items.length : 0), 0) : null
}

export const neversText = (n: number): string => `${n} ${n === 1 ? 'never' : 'nevers'}`

/* ---------- handoffs and gates ---------- */

/** How a handoff end is written: `start` is "a request" for an intake agent, else "starts here"; `end` is "done". */
export function nodeLabel(id: string, a: Agent): string {
  if (id === 'end') return 'done'
  if (id === 'start') return startLabel(a)
  return id
}
export const startLabel = (a: Agent): string => (a.lanes.some(l => l.role === 'intake') ? 'a request' : 'starts here')
export const isTerminal = (id: string): boolean => id === 'start' || id === 'end'

/** A card's handoff side: at most `max` names, then "…". An empty side is the start or done line. */
export function handoffSide(ids: readonly string[], a: Agent, side: 'from' | 'next', max = 2): { names: string[]; more: boolean } {
  const xs = ids.length ? ids : [side === 'from' ? 'start' : 'end']
  return { names: xs.slice(0, max).map(id => nodeLabel(id, a)), more: xs.length > max }
}

/** Gate ids of the core pack, in words; any other id waits on a person too. */
const GATE_WORDS: ReadonlyMap<string, string> = new Map([
  ['accept', 'You accept the brief'], ['accept-spec', 'You accept the spec'], ['approve-merge', 'You approve the merge'],
])
/** A gate's label; prefixed "may" when the gate holds only when its `when` does. */
export function gateLabel(g: AgentGate): string {
  const words = GATE_WORDS.get(g.id) ?? 'Waits on you'
  return g.when ? `May: ${words[0]?.toLowerCase()}${words.slice(1)}` : words
}
export const waitsText = (a: Agent): string | null => (!a.gates.length ? null : a.gates.every(g => g.when) ? 'may wait on you' : 'waits on you')

/* ---------- stages, tools, runner ---------- */

const stageName = (a: Agent, id: string): string => a.stages.find(s => s.id === id)?.name ?? id

/** A stage's 30-day line: "21 · 17 min", or why it has no count of its own. */
export function statText(a: Agent, s: AgentStage): string {
  if (s.steps30d === null) return s.countedWith ? `counted with ${stageName(a, s.countedWith)}` : 'not counted separately'
  return s.medianMs === null ? String(s.steps30d) : `${s.steps30d} · ${duration(s.medianMs)}`
}

/** The agent's steps in 30 days: the sum of its counted stages; null when none is counted. */
export function stepsTotal(a: Agent): number | null {
  const xs = a.stages.map(s => s.steps30d).filter((n): n is number => n !== null)
  return xs.length ? xs.reduce((x, y) => x + y, 0) : null
}

export function turnsText(t: AgentTurns, runner: AgentsRunner | null): string {
  if (t === null) return 'not reported'
  if (t === 'runner') return runner?.maxTurns ? `runner limit (${runner.maxTurns})` : 'runner limit'
  return 'fixed' in t ? String(t.fixed) : `${t.min} to ${t.max}`
}

export const writeText = (s: AgentStage): string => s.writeScope ?? 'nothing'
export const toolsText = (s: AgentStage): string => (s.builtinTools.length ? s.builtinTools.join(', ') : 'none')

/** A tool's state in words: Allowed, Not allowed, or not reported. */
export const toolWord = (t: AgentTool): string => (t.allowed === null ? 'not reported' : t.allowed ? 'Allowed' : 'Not allowed')

/** The runtime chip: "<harness> <version> · <model id, else tier>". */
export function runtimeText(r: AgentsRunner | null): string {
  if (!r) return 'Runner not reported'
  return `${[r.harness, r.harnessVersion].filter(Boolean).join(' ')} · ${r.modelId ?? r.modelTier}`
}

/** The Runs as bar's first line: harness, model (tier), route and plan, turns, minutes, budget, next runner. */
export function runnerParts(r: AgentsRunner | null): string[] {
  if (!r) return ['Runner not reported']
  const model = r.modelId ? `${r.modelId} (${r.modelTier})` : r.modelTier
  const route = [r.route, r.plan].filter(Boolean).join(', ')
  return [
    [r.harness, r.harnessVersion].filter(Boolean).join(' '), model, ...(route ? [route] : []),
    `${r.maxTurns} turns (build, fix, onboard)`, `${r.timeoutMinutes} min`,
    ...(r.maxBudgetUsd !== null ? [`budget $${r.maxBudgetUsd}`] : []),
    ...(r.next ? [`then ${r.next.harness} ${r.next.modelTier}`.trim()] : []),
  ]
}

export function sandboxText(r: AgentsRunner | null): string | null {
  const s = r?.sandbox
  if (!s) return null
  const hosts = s.allowHosts.length ? ` (${s.allowHosts.join(', ')})` : ''
  return `Sandbox: ${s.isolation}, egress ${s.egress}${hosts}${s.delivered ? '' : ', not delivered yet'}`
}

/** The autonomy line: fix and conflict-fix steps, review fixes, raise caps; null when nothing applies. */
export function autonomyParts(x: AgentAutonomy | null): string[] {
  if (!x) return []
  return [
    ...(x.fixSteps !== null ? [`${x.fixSteps} fix steps`] : []),
    ...(x.conflictSteps !== null ? [`${x.conflictSteps} conflict-fix steps`] : []),
    ...(x.reviewFixOn ? [x.reviewFixOn.length ? `fixes on ${x.reviewFixOn.join(', ')}` : 'fixes on nothing'] : []),
    ...(x.raisedPerDay !== null ? [`raises ${x.raisedPerDay} a day at most`] : []),
    ...(x.openRaised !== null ? [`${x.openRaised} raised open at most`] : []),
  ]
}

/** A lane in two parts: "<name> · <role>" and "<triggers> · N open PRs" (a scan lane has no PR count). */
export function laneParts(l: AgentLane): [string, string] {
  const trig = l.triggers.length ? l.triggers.join(', ') : 'no triggers'
  return [`${l.name} · ${l.role}`, l.maxOpenPRs === null || l.role === 'scan' ? trig : `${trig} · ${l.maxOpenPRs} open PRs`]
}

/* ---------- layers ---------- */

export const LAYER_LABEL: Readonly<Record<LayerKind, string>> = {
  'stage-prompt': 'Stage prompt', 'kit-text': 'Kit text', charter: 'Charter', skill: 'Skill',
  'checks-rule': 'Checks rule', 'raise-skill': 'Raise skill', 'pack-skill': 'Pack skill', 'app-skill': 'App skill',
}

/** The fixed copy of a layer with no description of its own. */
export function layerText(l: AgentLayer, a: Agent): string {
  switch (l.kind) {
    case 'stage-prompt': case 'kit-text': return 'Shared by every step of this stage: input, limits, output.'
    case 'charter': {
      const n = neverCount(a.charter?.body)
      return n === null ? 'Who it is, what it delivers, when it stops.' : `Who it is, what it delivers, ${neversText(n)}, when it stops.`
    }
    case 'app-skill': return l.description || `Attached by ${l.apps.join(', ') || 'an app'}; joins those apps' steps only.`
    case 'checks-rule': case 'raise-skill': case 'pack-skill': return l.description || 'Added at launch.'
    default: return l.description
  }
}

const LAYER_ORDER: readonly LayerKind[] = ['stage-prompt', 'kit-text', 'charter', 'skill', 'checks-rule', 'raise-skill', 'pack-skill', 'app-skill']
/** The Made of stack in order: first layer, charter, skills, launch-added layers, app skills. */
export const stackOf = (a: Agent): AgentLayer[] =>
  [...a.layers].sort((x, y) => LAYER_ORDER.indexOf(x.kind) - LAYER_ORDER.indexOf(y.kind))

/** The text the Definition shows for a worker without a charter: its stage prompt (or kit text) body. */
export const firstLayer = (a: Agent): AgentLayer | null => a.layers.find(l => (l.kind === 'stage-prompt' || l.kind === 'kit-text') && l.body !== null) ?? null

/* ---------- live ---------- */

/** "SHOP-8 · Fix · 12 min"; the elapsed part only when the factory sent when it started, and `now` is given (a card shows key and stage only). */
export function liveText(a: Agent, now: number | null): string | null {
  const l = a.live
  if (!l) return null
  const at = l.startedAt && now !== null ? Date.parse(l.startedAt) : NaN
  return [l.key, ...(l.stage ? [stageName(a, l.stage)] : []), ...(Number.isFinite(at) ? [duration(Math.max(0, (now ?? 0) - at))] : [])].join(' · ')
}

/** An engine's line on the rail: its description up to the first `.`, `(` or `:`. */
export const engineLine = (description: string): string => description.split(/[.(:]/)[0]?.trim() ?? ''

/* ---------- the read-only note ---------- */

/** The core pack's pin, short; null when the core pack is not pinned. */
export function corePin(a: Agents): string | null {
  const pin = a.packs.find(p => p.name === 'core')?.pin
  return pin ? pin.slice(0, 7) : null
}
