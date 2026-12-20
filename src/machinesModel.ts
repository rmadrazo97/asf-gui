// The Machines screen's pure model: the `machines` read (limactl, src/machinesApi.ts) joined to the slots, the
// toolchain check, status.health, status.liveStep and the config. Every value comes from a factory read; a field the
// factory leaves out is null ("not reported"). The only words of the console's own are the fixed copy marked below,
// never phrased as a measured fact.
import type { ConfigResponse, SlotsResponse, VmToolchainsResponse } from './api.ts'
import { ciChecksOf, checkFound, localModeOf, slotFound, toToolchainRows, type CiCheckLine, type FoundToolchains, type ToolchainRow } from './machines.ts'
import type { MachineIsolation, MachineRole, MachinesReason } from './machinesApi.ts'
import { MACHINE_ID } from './nav.ts'

const str = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x : null)
const int = (x: unknown): number | null => (typeof x === 'number' && Number.isInteger(x) ? x : null)
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null)
const bool = (x: unknown): boolean | null => (typeof x === 'boolean' ? x : null)
const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null)

/** At most this many machine rows are read from one answer (the factory sends at most 64). */
export const MACHINES_MAX = 64

export type CardState = 'running' | 'stopped' | 'other'

/** A step running in a workspace now. */
export interface CardStep { key: string | null; kind: string | null }

/** One card on the grid, and its detail. null: not reported. */
export interface MachineCard {
  /** The id in the hash: the VM name, or `slot-<k>` for a slot the machines read did not list. */
  id: string
  /** The name on the card: the VM name, or "Slot k". */
  name: string
  role: MachineRole
  /** true: built from the slots and health only (the machines read did not list it): allocation and use not reported. */
  fromSlots: boolean
  slot: number | null
  /** limactl's state; null when the machines read did not list this VM. */
  state: CardState | null
  kind: string | null
  host: string | null
  arch: string | null
  cpus: number | null
  memoryBytes: number | null
  diskBytes: number | null
  os: string | null
  memoryUsedBytes: number | null
  diskUsedBytes: number | null
  uptimeSeconds: number | null
  createdAt: string | null
  isolation: MachineIsolation
  /* Workspaces only, joined to /v1/slots (or, with one slot, to status.health.vm and status.liveStep). */
  /** The slot's VM check (`ok`, `fail`, `unknown`) and its rule. */
  vm: string | null
  vmRule: string | null
  /** The seat login as the slot's last step showed it; null with one slot (not reported). */
  login: string | null
  /** undefined: not reported; null: idle. */
  liveStep: CardStep | null | undefined
  /** What this slot's VM was found to hold; null: not reported. */
  found: FoundToolchains | null
  /** This slot's toolchain rows (declared against `found`); null when the declared toolchains were not read. */
  toolchains: ToolchainRow[] | null
  /** Some declared toolchain does not match this slot's VM. */
  mismatch: boolean
}

/** Where the workspace cards come from and why the machines read gave none. */
export type MachinesNotice =
  | { kind: 'reason'; reason: MachinesReason }
  /** The factory does not serve `machines` (404: an older factory). */
  | { kind: 'not-served' }
  | null

export interface MachinesModel {
  workspaces: MachineCard[]
  /** CI runner clones, then the template. */
  ci: MachineCard[]
  /** The workspace count; null when neither the machines read nor the slots read gave any. */
  slotCount: number | null
  /** Workspaces with a live step; null when no workspace reports its step. */
  working: number | null
  notice: MachinesNotice
  /** One slot: no /v1/slots route (404), or the empty list it answers with one slot. */
  oneSlot: boolean
  ciChecks: CiCheckLine[] | null
  /** status.health.localMode.protectionsOff; null when not reported. */
  protectionsOff: string[] | null
}

/** The reads the model joins. `machines`: undefined while not read (loading, failed, offline), null when not served. */
export interface MachinesSources {
  machines: unknown
  /** undefined: not read; null: not served (404, one slot). */
  slots: SlotsResponse | null | undefined
  toolchains: VmToolchainsResponse | null | undefined
  health: unknown
  /** status.liveStep */
  liveStep: unknown
}

const ROLES: readonly MachineRole[] = ['workspace', 'ci-runner', 'ci-template']
const STATES: readonly CardState[] = ['running', 'stopped', 'other']
const REASONS: readonly MachinesReason[] = ['not-local', 'no-lima', 'failed']

const NO_ISOLATION: MachineIsolation = { plain: null, hostMounts: null, hostLoopback: null, portForwardsBlocked: null }

function isolationOf(x: unknown): MachineIsolation {
  const i = obj(x)
  if (!i) return NO_ISOLATION
  return { plain: bool(i.plain), hostMounts: int(i.hostMounts), hostLoopback: bool(i.hostLoopback), portForwardsBlocked: bool(i.portForwardsBlocked) }
}

const stepOf = (x: unknown): CardStep | null | undefined => {
  if (x === null) return null
  const s = obj(x)
  return s ? { key: str(s.key), kind: str(s.kind) } : undefined
}

/** One machine row of the read, or null when it lacks an id or a known role. */
function rowOf(x: unknown): Omit<MachineCard, 'vm' | 'vmRule' | 'login' | 'liveStep' | 'found' | 'toolchains' | 'mismatch'> | null {
  const m = obj(x)
  const id = str(m?.id)
  const role = m?.role
  if (!m || !id || !MACHINE_ID.test(id) || !ROLES.includes(role as MachineRole)) return null
  const slot = int(m.slot)
  return {
    id, name: id, role: role as MachineRole, fromSlots: false,
    slot: role === 'workspace' && slot !== null && slot >= 1 ? slot : null,
    state: STATES.includes(m.state as CardState) ? m.state as CardState : 'other',
    kind: str(m.kind), host: str(m.host), arch: str(m.arch),
    cpus: num(m.cpus), memoryBytes: num(m.memoryBytes), diskBytes: num(m.diskBytes),
    os: str(m.os), memoryUsedBytes: num(m.memoryUsedBytes), diskUsedBytes: num(m.diskUsedBytes), uptimeSeconds: num(m.uptimeSeconds),
    createdAt: str(m.createdAt), isolation: isolationOf(m.isolation),
  }
}

const slotCard = (slot: number): Omit<MachineCard, 'vm' | 'vmRule' | 'login' | 'liveStep' | 'found' | 'toolchains' | 'mismatch'> => ({
  id: `slot-${slot}`, name: `Slot ${slot}`, role: 'workspace', fromSlots: true, slot, state: null, kind: null, host: null, arch: null,
  cpus: null, memoryBytes: null, diskBytes: null, os: null, memoryUsedBytes: null, diskUsedBytes: null, uptimeSeconds: null,
  createdAt: null, isolation: NO_ISOLATION,
})

/** Builds the grid: the machines read's rows joined to the slots, or the slots alone when the read gave none. */
export function toMachines(src: MachinesSources): MachinesModel {
  const answer = obj(src.machines)
  const reason = REASONS.includes(answer?.reason as MachinesReason) ? answer?.reason as MachinesReason : null
  const notice: MachinesNotice = src.machines === null ? { kind: 'not-served' } : reason ? { kind: 'reason', reason } : null
  const rows = (Array.isArray(answer?.machines) ? answer.machines : []).slice(0, MACHINES_MAX).map(rowOf).filter(r => r !== null)
  // Ids are unique: a repeated one (never sent) keeps its first row.
  const seen = new Set<string>()
  const unique = rows.filter(r => !seen.has(r.id) && !!seen.add(r.id))

  const slotRows = src.slots && Array.isArray(src.slots.slots) ? src.slots.slots.filter(s => !!obj(s)) : null
  const oneSlot = src.slots === null || (slotRows !== null && slotRows.length === 0)
  const bySlot = new Map<number, Record<string, unknown>>()
  for (const s of slotRows ?? []) { const k = int(s.slot); if (k !== null && k >= 1 && !bySlot.has(k)) bySlot.set(k, s as Record<string, unknown>) }
  const health = obj(src.health)
  const hvm = obj(health?.vm)
  const declared = src.toolchains

  const join = (base: ReturnType<typeof slotCard>): MachineCard => {
    const k = base.slot
    const s = k === null ? undefined : bySlot.get(k)
    let vm: string | null, vmRule: string | null, login: string | null, liveStep: CardStep | null | undefined, found: FoundToolchains | null
    if (s) {
      vm = str(s.vm); vmRule = str(s.rule); login = str(s.login); liveStep = stepOf(s.liveStep)
      found = Array.isArray(s.toolchains) ? slotFound(s.toolchains) : k === 1 ? checkFound(declared) : null
    } else if (oneSlot && (k === 1 || k === null)) {
      vm = str(hvm?.status); vmRule = str(hvm?.rule); login = null; liveStep = stepOf(src.liveStep); found = checkFound(declared)
    } else if (src.slots === undefined && (k === 1 || k === null)) {
      // The slots read has not answered (loading, failed, offline): slot 1's VM check and what it holds still come
      // from status.health.vm and the toolchain check; its login and step stay not reported.
      vm = str(hvm?.status); vmRule = str(hvm?.rule); login = null; liveStep = undefined; found = checkFound(declared)
    } else {
      vm = null; vmRule = null; login = null; liveStep = undefined; found = null
    }
    const toolchains = toToolchainRows(declared, found)
    return { ...base, vm, vmRule, login, liveStep, found, toolchains, mismatch: !!toolchains?.some(r => r.state === 'mismatch') }
  }

  const workspaces = unique.filter(r => r.role === 'workspace').sort((a, b) => (a.slot ?? 99) - (b.slot ?? 99)).map(join)
  // Every slot the factory reports stays visible: a slot no machine row covers gets a card of its own.
  const covered = new Set(workspaces.map(w => w.slot))
  const extra: number[] = slotRows?.length ? [...bySlot.keys()].filter(k => !covered.has(k)).sort((a, b) => a - b)
    : oneSlot && !covered.has(1) && !workspaces.length ? [1] : []
  for (const k of extra) workspaces.push(join(slotCard(k)))
  const counted = workspaces.length
  // No workspace card yet and the slots read has not answered, but health or the toolchains were read: slot 1 (every
  // factory has it) gets a card, so the toolchains, the check, the mode and the protections keep a place on the screen.
  if (!workspaces.length && src.slots === undefined && (health || declared)) workspaces.push(join(slotCard(1)))

  const blank = { vm: null, vmRule: null, login: null, liveStep: undefined, found: null, toolchains: null, mismatch: false }
  const ci = [
    ...unique.filter(r => r.role === 'ci-runner').sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || a.id.localeCompare(b.id)),
    ...unique.filter(r => r.role === 'ci-template'),
  ].map(r => ({ ...r, ...blank }))

  const known = workspaces.filter(w => w.liveStep !== undefined)
  return {
    workspaces, ci, notice, oneSlot,
    slotCount: counted || (slotRows || oneSlot ? counted : null),
    working: known.length ? known.filter(w => w.liveStep).length : null,
    ciChecks: ciChecksOf(src.health),
    protectionsOff: localModeOf(src.health)?.protectionsOff ?? null,
  }
}

/* ---------- the detail's rows ---------- */

export type Tone = 'ok' | 'warn' | 'bad' | 'unk'

/** One row of a Connectivity or Security list: a dot, a title, the value tag and a line under it. */
export interface DetailRow { id: string; tone: Tone; title: string; value: string; line: string; recommended?: string }

const toneOf = (status: string | null): Tone => status === 'ok' ? 'ok' : status === 'fail' || status === 'broken' ? 'bad' : 'unk'
const word = (status: string | null): string => status === 'ok' ? 'OK' : status === 'fail' ? 'Failing' : status === 'broken' ? 'Broken' : status === 'unknown' ? 'Unknown' : 'Not reported'

/** A workspace's Connectivity tab. `answered`: the status read answered (the factory service). */
export function connectivityRows(card: MachineCard, health: unknown, config: ConfigResponse | null, oneSlot: boolean, answered: boolean): DetailRow[] {
  const h = obj(health)
  const pg = str(obj(h?.postgres)?.status)
  const off = localModeOf(health)?.protectionsOff ?? null
  const egress = str(obj(obj(config?.sandbox)?.delivers)?.egress)
  const internet: DetailRow = off?.includes('egress-proxy')
    ? { id: 'internet', tone: 'warn', title: 'Internet from runs', value: 'Open', line: 'No run proxy: agent commands can reach any host.' }
    : egress ? { id: 'internet', tone: 'unk', title: 'Internet from runs', value: egress, line: 'As the sandbox delivers it.' }
      : { id: 'internet', tone: 'unk', title: 'Internet from runs', value: 'Not reported', line: 'The factory does not say.' }
  return [
    answered
      ? { id: 'service', tone: 'ok', title: 'Factory service', value: 'OK', line: 'Answering the console.' }
      : { id: 'service', tone: 'unk', title: 'Factory service', value: 'Not reported', line: 'The status read has not answered.' },
    { id: 'database', tone: toneOf(pg), title: 'Database', value: word(pg), line: pg ? `Postgres check: ${pg}` : 'The factory does not say.' },
    { id: 'vm', tone: toneOf(card.vm), title: 'VM', value: word(card.vm), line: card.vm ? `The factory's check of this slot's VM${card.vmRule ? ` · ${card.vmRule}` : ''}` : 'The factory does not say.' },
    oneSlot || !card.login
      ? { id: 'login', tone: 'unk', title: 'Agent login', value: 'Not reported', line: 'Not reported by this slot.' }
      : { id: 'login', tone: toneOf(card.login), title: 'Agent login', value: word(card.login), line: 'As this slot\'s last step showed it.' },
    internet,
  ]
}

/** Fixed copy for each protection local mode turns off (the factory's LOCAL_MODE_PROTECTIONS_OFF). */
const PROTECTION: Record<string, { title: string; value: string; line: string; recommended: string }> = {
  microvm: { title: 'Isolation', value: 'Off', line: 'Runs in this slot share the VM with earlier runs.', recommended: 'A microVM per run' },
  'egress-proxy': { title: 'Network egress', value: 'Open', line: 'No run proxy: agent commands can reach any host.', recommended: 'Package mirrors only' },
  'login-separation': { title: 'Credentials', value: 'Shared', line: 'The agent login sits in the same VM as agent commands.', recommended: 'Login outside the run' },
}

/** A workspace's Security tab: one row per protection that is off, then the repos the route lets runs touch. */
export function workspaceSecurityRows(health: unknown): { mode: string | null; route: string | null; off: string[] | null; rows: DetailRow[] } {
  const lm = localModeOf(health)
  const off = lm?.protectionsOff ?? null
  const rows: DetailRow[] = (off ?? []).map(p => {
    const known = Object.hasOwn(PROTECTION, p) ? PROTECTION[p] : null
    return known
      ? { id: p, tone: 'warn', title: known.title, value: known.value, line: known.line, recommended: known.recommended }
      : { id: p, tone: 'warn', title: p, value: 'Off', line: 'A protection the factory reports as off.' }
  })
  const route = lm?.route ?? null
  rows.push(route === 'seat'
    ? { id: 'repos', tone: 'ok', title: 'Repos', value: 'Owner only', line: 'Seat route: runs touch only your own repos.' }
    : { id: 'repos', tone: 'unk', title: 'Repos', value: route ?? 'Not reported', line: route ? `Route: ${route}` : 'The factory does not say.' })
  return { mode: lm?.mode ?? null, route, off, rows }
}

/** A CI VM's Security tab: what limactl says about its isolation, and the fresh-VM rule ci-local declares. */
export function ciSecurityRows(card: MachineCard, now: number): DetailRow[] {
  const i = card.isolation
  const age = card.createdAt ? agoText(card.createdAt, now) : null
  const fresh: DetailRow = card.role === 'ci-template'
    ? { id: 'fresh', tone: 'unk', title: 'Fresh VM per job', value: 'Declared by ci-local, not verified', line: 'This is the template each job clones; it runs no job itself.' }
    : { id: 'fresh', tone: 'unk', title: 'Fresh VM per job', value: 'Declared by ci-local, not verified', line: `Seen: clone ${card.id}${age ? `, created ${age}` : ''}.` }
  return [
    fresh,
    i.hostMounts === null ? { id: 'mounts', tone: 'unk', title: 'Host folders', value: 'Not reported', line: 'limactl did not say.' }
      : i.hostMounts === 0 ? { id: 'mounts', tone: 'ok', title: 'Host folders', value: 'None', line: 'No folder of this machine is mounted.' }
        : { id: 'mounts', tone: 'warn', title: 'Host folders', value: `${i.hostMounts} mounted`, line: 'Folders of this machine are mounted into the VM.' },
    i.hostLoopback === null ? { id: 'loopback', tone: 'unk', title: 'This machine\'s services', value: 'Not reported', line: 'limactl did not say.' }
      : i.hostLoopback ? { id: 'loopback', tone: 'warn', title: 'This machine\'s services', value: 'Reachable', line: 'Lima\'s host loopback is on: the VM can reach services on this machine.' }
        : { id: 'loopback', tone: 'ok', title: 'This machine\'s services', value: 'Blocked', line: 'Lima\'s host loopback is off.' },
    i.portForwardsBlocked === null ? { id: 'ports', tone: 'unk', title: 'Port forwards', value: 'Not reported', line: 'limactl did not say.' }
      : i.portForwardsBlocked ? { id: 'ports', tone: 'ok', title: 'Port forwards', value: 'None', line: 'Nothing the VM listens on appears on this machine.' }
        : { id: 'ports', tone: 'warn', title: 'Port forwards', value: 'Some', line: 'Ports the VM listens on may appear on this machine.' },
  ]
}

/* ---------- words and numbers ---------- */

export type Tab = 'overview' | 'toolchains' | 'connectivity' | 'security'

/** The tabs a machine has, each with its warning count (0: none). */
export function tabsOf(card: MachineCard, protectionsOff: string[] | null): [Tab, string, number][] {
  return card.role === 'workspace'
    ? [['overview', 'Overview', 0], ['toolchains', 'Toolchains', card.toolchains?.filter(r => r.state === 'mismatch').length ?? 0],
      ['connectivity', 'Connectivity', 0], ['security', 'Security', protectionsOff?.length ?? 0]]
    : [['overview', 'Overview', 0], ['security', 'Security', 0]]
}

/** "Ubuntu 24.04 · 4 CPU · 5.8 GB · 38 GB": only the parts the factory reported. */
export function specText(card: MachineCard, withOs: boolean): string {
  const parts = [
    withOs ? card.os : null,
    card.cpus === null ? null : `${card.cpus} CPU`,
    bytesText(card.memoryBytes), bytesText(card.diskBytes),
  ].filter(p => p !== null)
  return parts.length ? parts.join(' · ') : card.fromSlots ? 'CPU, memory and disk not reported' : 'Not reported'
}



/** "5.8 GB", "512 MB"; null when not reported. Binary units, as limactl counts. */
export function bytesText(n: number | null): string | null {
  if (n === null) return null
  const gb = n / 1024 ** 3
  if (gb >= 1) return `${Math.round(gb * 10) / 10} GB`
  return `${Math.round(n / 1024 ** 2)} MB`
}

/** How much of `total` is used, 0 to 100; null when either is not reported. */
export function percentOf(used: number | null, total: number | null): number | null {
  if (used === null || total === null || total <= 0) return null
  return Math.min(100, Math.max(0, Math.round((used / total) * 100)))
}

/** "16 days", "3 h", "12 min". */
export function durationText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  if (s >= 2 * 86_400) return `${Math.floor(s / 86_400)} days`
  if (s >= 86_400) return '1 day'
  if (s >= 3_600) return `${Math.floor(s / 3_600)} h`
  return `${Math.floor(s / 60)} min`
}

/** "13 min ago" from an ISO time; null when it does not parse. */
export function agoText(iso: string, now: number): string | null {
  const t = Date.parse(iso)
  return Number.isFinite(t) ? `${durationText(Math.max(0, now - t) / 1000)} ago` : null
}

/** The reason line when the machines read gave no machines. */
export function noticeText(n: MachinesNotice): string | null {
  if (!n) return null
  if (n.kind === 'not-served') return 'This factory does not list its machines yet: CPU, memory, disk and use are not reported.'
  return n.reason === 'not-local' ? 'The sandbox is not the local VM, so the factory lists no machines: CPU, memory, disk and use are not reported.'
    : n.reason === 'no-lima' ? 'limactl is not on this machine, so the factory lists no machines: CPU, memory, disk and use are not reported.'
      : 'The factory could not read limactl: CPU, memory, disk and use are not reported.'
}
