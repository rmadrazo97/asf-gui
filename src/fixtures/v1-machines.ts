// The factory's `machines` answer, and the reads the Machines screen joins it to, for the screen's tests and the
// Playwright stub factory. Example values in the contract's shape (src/machinesApi.ts): the VM names follow the
// factory's naming (`asf`, `asf-2`, `asf-ci-base`, `asf-ci-<slot>-<epoch>`), the apps are example apps, and every size,
// version and time is made up. Not a copy of any install's machines.
import type { SlotsResponse, VmToolchainsResponse } from '../api.ts'
import type { MachineRow, MachinesReason, MachinesResponse } from '../machinesApi.ts'

const GB = 1024 ** 3
const MB = 1024 ** 2

/** The time the example was read at, and the "now" the tests render at (12 minutes later). */
export const MACHINES_AT = '2026-12-20T10:00:00.000Z'
export const MACHINES_NOW = Date.parse('2026-12-20T10:12:00.000Z')

/** The CI clone's epoch (its name's suffix) and the time it gives. */
const CLONE_EPOCH = 1797760200
export const CLONE_ID = `asf-ci-1-${CLONE_EPOCH}`

const PLAIN_ISOLATION = { plain: true, hostMounts: 0, hostLoopback: true, portForwardsBlocked: true }
const CI_ISOLATION = { plain: false, hostMounts: 0, hostLoopback: false, portForwardsBlocked: true }

const base = {
  kind: 'lima-vm', host: 'this-machine', arch: 'aarch64', vmType: 'vz', limaVersion: '1.0.0',
  os: null, memoryUsedBytes: null, diskUsedBytes: null, uptimeSeconds: null, createdAt: null, ciSlot: null,
} as const

export const WORKSPACE_1: MachineRow = {
  ...base, id: 'asf', role: 'workspace', slot: 1, state: 'running', cpus: 6, memoryBytes: 6 * GB, diskBytes: 40 * GB,
  os: 'Debian GNU/Linux 12', memoryUsedBytes: 700 * MB, diskUsedBytes: 9 * GB, uptimeSeconds: 6 * 86_400 + 3_600, isolation: PLAIN_ISOLATION,
}
export const WORKSPACE_2: MachineRow = {
  ...base, id: 'asf-2', role: 'workspace', slot: 2, state: 'running', cpus: 6, memoryBytes: 6 * GB, diskBytes: 40 * GB,
  os: 'Debian GNU/Linux 12', memoryUsedBytes: 500 * MB, diskUsedBytes: 5 * GB, uptimeSeconds: 2 * 86_400, isolation: PLAIN_ISOLATION,
}
export const CI_RUNNER: MachineRow = {
  ...base, id: CLONE_ID, role: 'ci-runner', slot: null, ciSlot: 1, state: 'running', cpus: 2, memoryBytes: 4 * GB, diskBytes: 50 * GB,
  createdAt: new Date(CLONE_EPOCH * 1000).toISOString(), isolation: CI_ISOLATION,
}
export const CI_TEMPLATE: MachineRow = {
  ...base, id: 'asf-ci-base', role: 'ci-template', slot: null, state: 'stopped', cpus: 2, memoryBytes: 4 * GB, diskBytes: 50 * GB,
  isolation: CI_ISOLATION,
}

export const MACHINES: MachinesResponse = { at: MACHINES_AT, source: 'lima', reason: null, machines: [WORKSPACE_1, WORKSPACE_2, CI_RUNNER, CI_TEMPLATE] }

/** The answer when the factory lists no machines, for each reason. */
export const machinesWith = (reason: MachinesReason): MachinesResponse => ({ at: MACHINES_AT, source: reason === 'failed' ? 'lima' : null, reason, machines: [] })

/** 64 CI clones, the most one answer holds. */
export const MACHINES_64: MachinesResponse = {
  at: MACHINES_AT, source: 'lima', reason: null,
  machines: Array.from({ length: 64 }, (_, i) => ({ ...CI_RUNNER, id: `asf-ci-${(i % 4) + 1}-${CLONE_EPOCH + i}`, ciSlot: (i % 4) + 1, createdAt: new Date((CLONE_EPOCH + i) * 1000).toISOString() })),
}

/** Every value the contract allows to be null, null. */
export const MACHINES_NULLS: MachinesResponse = {
  at: MACHINES_AT, source: 'lima', reason: null,
  machines: [{
    id: 'asf', role: 'workspace', slot: 1, ciSlot: null, kind: 'lima-vm', host: 'this-machine', state: 'other', arch: null, vmType: null,
    limaVersion: null, cpus: null, memoryBytes: null, diskBytes: null, os: null, memoryUsedBytes: null, diskUsedBytes: null,
    uptimeSeconds: null, createdAt: null, isolation: { plain: null, hostMounts: null, hostLoopback: null, portForwardsBlocked: null },
  }],
}

/** /v1/slots with two slots: slot 1 runs a step, slot 2 is idle and its VM lacks rust. */
export const SLOTS_TWO: SlotsResponse = {
  slots: [
    { slot: 1, vm: 'ok', toolchains: ['node 24.2.0', 'rust 1.80.0'], login: 'ok', liveStep: { key: 'SHOP-70', kind: 'build' } },
    { slot: 2, vm: 'ok', toolchains: ['node 24.2.0'], login: 'ok', liveStep: null },
  ],
}

/** /v1/vm/toolchains: shop declares node and rust, asf-gui node; the check (slot 1's VM) holds both. */
export const TOOLCHAINS: VmToolchainsResponse = {
  appliedCommit: 'a'.repeat(40),
  apps: [
    { name: 'asf-gui', toolchains: { node: 24 } },
    { name: 'shop', toolchains: { node: 24, rust: '1.80.0', postgres: 16 } },
  ],
  check: { status: 'ok', wanted: { node: 24, rust: '1.80.0' }, found: { node: 'v24.2.0', rust: '1.80.0' } },
}

/** The status.health the screen reads: local mode with every protection off, and each app's CI check. */
export const MACHINES_HEALTH = {
  postgres: { status: 'ok' }, vm: { status: 'ok' },
  harnessPin: { status: 'ok', pinned: '1.0.0', found: '1.0.0' },
  config: { status: 'ok', appliedCommit: 'a'.repeat(40), lastFailedCommit: null },
  ciCheck: [
    { status: 'ok', app: 'asf-gui', failures: [] },
    { status: 'fail', rule: 'ci-runner-missing', app: 'shop', failures: [{ file: '.github/workflows/ci.yml', line: 12, rule: 'runs-on', fix: 'use the self-hosted runner label' }] },
  ],
  extraUsageOffConfirmedAt: null,
  export: { on: false, backlog: 0, oldestAgeSeconds: null },
  localMode: { mode: 'local', route: 'seat', protectionsOff: ['microvm', 'egress-proxy', 'login-separation'] },
}

/** status.liveStep for slot 1's step. */
export const MACHINES_LIVE_STEP = { key: 'SHOP-70', kind: 'build', startedAt: '2026-12-20T10:00:00.000Z' }
