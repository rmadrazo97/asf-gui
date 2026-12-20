// POST /v1/machines (`machines`): the Machines screen's types, hand-written from the factory's contract
// (core/packages/api/src/machines.ts, being built in parallel). docs/api/v1-schemas.json does not carry the action yet:
// regenerate it once the factory's contract merges, and check src/fixtures/v1-machines.ts against it in src/api.test.ts.
// Every field is read defensively (src/machines.ts): a missing or malformed one shows as "not reported".

/** Where a machine runs. Only Lima VMs on this machine today; the contract keeps `kind` and `host` for more kinds. */
export type MachineKind = 'lima-vm' | (string & {})
export type MachineHost = 'this-machine' | (string & {})

/** `workspace`: a sandbox slot's VM, where agents work. `ci-runner`: one ci-local clone, one CI job. `ci-template`: the base each job clones. */
export type MachineRole = 'workspace' | 'ci-runner' | 'ci-template'

/** limactl's state: Running, Stopped, or anything else. */
export type MachineState = 'running' | 'stopped' | 'other'

/** What limactl says about a VM's isolation from this machine. null: not reported. */
export interface MachineIsolation {
  /** Lima's `plain` mode (no mounts, no port forwards, no guest agent extras). */
  plain: boolean | null
  /** How many host folders the VM mounts (a count only, never the paths). */
  hostMounts: number | null
  /** Lima's `networkOpts.hostLoopback`: the VM can reach this machine's loopback services. */
  hostLoopback: boolean | null
  /** No guest port is forwarded to this machine (plain mode, or one ignore-all rule). */
  portForwardsBlocked: boolean | null
}

export interface MachineRow {
  id: string
  role: MachineRole
  /** The workspace slot, 1 to 4; null for CI VMs. */
  slot: number | null
  /** The ci-local slot of a CI clone; null otherwise. */
  ciSlot: number | null
  kind: MachineKind
  host: MachineHost
  state: MachineState
  arch: string | null
  vmType: string | null
  limaVersion: string | null
  cpus: number | null
  memoryBytes: number | null
  diskBytes: number | null
  /** Workspaces only, from the runner's `stats` verb. */
  os: string | null
  memoryUsedBytes: number | null
  diskUsedBytes: number | null
  /** Workspaces only: seconds since the VM booted. */
  uptimeSeconds: number | null
  /** CI clones only: when ci-local made the clone (ISO time). */
  createdAt: string | null
  isolation: MachineIsolation
}

/**
 * Why `machines` is empty or partial. `not-local`: the sandbox adapter is not the PoC VM. `no-lima`: limactl is not
 * on this machine. `failed`: limactl did not answer, or its answer could not be read.
 */
export type MachinesReason = 'not-local' | 'no-lima' | 'failed'

export interface MachinesResponse {
  /** When the factory read limactl (ISO time). */
  at: string
  source: 'lima' | null
  reason: MachinesReason | null
  machines: MachineRow[]
}
