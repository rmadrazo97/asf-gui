// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { SlotsResponse, VmToolchainsResponse } from '../api.ts'
import { Machines, type MachinesReads } from './Machines.tsx'

afterEach(cleanup)

// Fixtures in the /v1/slots, /v1/vm/toolchains and status.health shapes of docs/api/v1-schemas.json.
const slots: SlotsResponse = {
  slots: [
    { slot: 1, vm: 'ok', toolchains: ['node 24.11.0', 'rust 1.86.0'], login: 'ok', liveStep: { key: 'GH-103', kind: 'build' } },
    { slot: 2, vm: 'fail', rule: 'vm-unreachable', toolchains: null, login: 'broken', liveStep: null },
  ],
}
const toolchains: VmToolchainsResponse = {
  appliedCommit: '4c1e9a07b2d3e5f6a7b84c1e9a07b2d3e5f6a7b8',
  apps: [
    { name: 'asf-gui', toolchains: { node: 24 } },
    { name: 'getrusty', toolchains: { node: 22, rust: '1.86.0', rustComponents: ['clippy'], postgres: 16 } },
  ],
  check: { status: 'fail', rule: 'vm-toolchain-drift', wanted: { node: 24, rust: '1.86.0' }, found: { node: 'v24.11.0', rust: null } },
}
const health = {
  postgres: { status: 'ok' }, vm: { status: 'ok' },
  harnessPin: { status: 'ok', pinned: '2.1.336', found: '2.1.336' },
  config: { status: 'ok', appliedCommit: null, lastFailedCommit: null },
  ciCheck: [
    { status: 'ok', app: 'asf-gui', failures: [] },
    { status: 'fail', rule: 'ci-runner-missing', app: 'getrusty', failures: [{ file: '.github/workflows/ci.yml', line: 12, rule: 'runs-on', fix: 'use the self-hosted runner label' }] },
  ],
  extraUsageOffConfirmedAt: null,
  export: { on: false, backlog: 0, oldestAgeSeconds: null },
  localMode: { mode: 'local', route: 'seat', protectionsOff: ['microvm', 'egress-proxy', 'login-separation'] },
}
const ok = <T,>(data: T) => ({ state: 'ok' as const, data })
const reads: MachinesReads = { slots: ok(slots), toolchains: ok(toolchains) }

const field = (el: Element | null, name: string) => el?.querySelector(`[data-field="${name}"]`)?.textContent

describe('Machines', () => {
  it('shows one card per slot with its VM, toolchains, login and live step', () => {
    const { container } = render(<Machines health={health} reads={reads} live />)
    const cards = container.querySelectorAll('[data-slot]')
    expect(cards).toHaveLength(2)
    const one = container.querySelector('[data-slot="1"]')
    expect(one?.querySelector('h2')?.textContent).toBe('slot 1')
    expect(field(one, 'vm')).toBe('ok')
    expect(field(one, 'toolchains')).toBe('node 24.11.0, rust 1.86.0')
    expect(field(one, 'login')).toBe('ok')
    expect(field(one, 'liveStep')).toBe('GH-103 build')
    const two = container.querySelector('[data-slot="2"]')
    expect(field(two, 'vm')).toBe('fail')
    expect(two?.querySelector('[data-field="vm"] .p-bad')).toBeTruthy()
    expect(field(two, 'toolchains')).toBe('unknown')
    expect(field(two, 'login')).toBe('broken')
    expect(two?.querySelector('[data-field="login"] .p-bad')).toBeTruthy()
    expect(field(two, 'liveStep')).toBe('idle')
    expect(two?.textContent).toContain('vm-unreachable')
  })

  it('marks a toolchain the VM lacks or holds at another version, and only those', () => {
    const { container } = render(<Machines health={health} reads={reads} live />)
    const row = (k: string) => container.querySelector(`[data-toolchain="${k}"]`)
    expect(row('asf-gui/node')?.getAttribute('data-state')).toBe('match')
    expect(row('asf-gui/node')?.className).not.toContain('tc-mismatch')
    expect(row('asf-gui/node')?.textContent).toContain('match')

    expect(row('getrusty/node')?.getAttribute('data-state')).toBe('mismatch')
    expect(row('getrusty/node')?.className).toBe('tc-mismatch')
    expect(row('getrusty/node')?.textContent).toContain('mismatch: other version')

    expect(row('getrusty/rust')?.getAttribute('data-state')).toBe('mismatch')
    expect(row('getrusty/rust')?.textContent).toContain('missing')
    expect(row('getrusty/rust')?.textContent).toContain('mismatch: VM lacks it')

    // The factory does not report the VM's components or postgres: shown, not compared, not marked.
    for (const k of ['getrusty/rust components', 'getrusty/postgres']) {
      expect(row(k)?.getAttribute('data-state')).toBe('unreported')
      expect(row(k)?.className).not.toContain('tc-mismatch')
      expect(row(k)?.querySelector('[data-not-reported]')).toBeTruthy()
    }
    expect(container.querySelectorAll('.tc-mismatch')).toHaveLength(2)
    expect(container.textContent).toContain('vm-toolchain-drift')
  })

  it('shows the factory mode from status.health.localMode and each app\'s CI runner check', () => {
    const { container } = render(<Machines health={health} reads={reads} live />)
    const mode = container.querySelector('[data-card="mode"]')
    expect(field(mode, 'mode')).toContain('local')
    expect(field(mode, 'route')).toContain('seat')
    expect(field(mode, 'protectionsOff')).toContain('microvm, egress-proxy, login-separation')
    const ci = (app: string) => container.querySelector(`[data-ci="${app}"]`)
    expect(ci('asf-gui')?.querySelector('.p-ok')?.textContent).toBe('ok')
    expect(ci('getrusty')?.querySelector('.p-bad')?.textContent).toBe('fail')
    expect(ci('getrusty')?.textContent).toContain('.github/workflows/ci.yml:12')
    expect(ci('getrusty')?.textContent).toContain('use the self-hosted runner label')
  })

  it('shows a field the factory leaves out as not reported and makes up no value', () => {
    const bare = {
      slots: [{ slot: 3, vm: 'ok' } as unknown as NonNullable<SlotsResponse['slots']>[number]],
    } satisfies SlotsResponse
    const noCheck = { appliedCommit: null, apps: [{ name: 'asf-gui', toolchains: { node: 24 } }] } as VmToolchainsResponse
    const noModeNoCi = { postgres: { status: 'ok' } }
    const { container } = render(<Machines health={noModeNoCi} reads={{ slots: ok(bare), toolchains: ok(noCheck) }} live />)
    const three = container.querySelector('[data-slot="3"]')
    for (const f of ['toolchains', 'login', 'liveStep']) {
      expect(three?.querySelector(`[data-field="${f}"] [data-not-reported]`), f).toBeTruthy()
      expect(field(three, f)).toBe('not reported')
    }
    expect(container.querySelector('[data-toolchain="asf-gui/node"]')?.getAttribute('data-state')).toBe('unreported')
    expect(container.querySelectorAll('.tc-mismatch')).toHaveLength(0)
    const mode = container.querySelector('[data-card="mode"]')
    for (const f of ['mode', 'route', 'protectionsOff']) expect(mode?.querySelector(`[data-field="${f}"] [data-not-reported]`), f).toBeTruthy()
    expect(container.querySelector('[data-card="ci"]')?.textContent).toContain('not reported')
    // No sample or default value appears.
    expect(container.textContent).not.toMatch(/\bseat\b|\blocal\b|Sample data|idle/)
  })

  it('without a live factory reads nothing into the screen and shows no sample data', () => {
    const { container } = render(<Machines health={health} reads={reads} live={false} />)
    expect(container.querySelector('[data-not-live]')).toBeTruthy()
    expect(container.querySelectorAll('[data-slot]')).toHaveLength(0)
    expect(container.querySelector('[data-read-unavailable="slots"]')).toBeTruthy()
    expect(container.querySelector('[data-card="mode"] [data-field="mode"] [data-not-reported]')).toBeTruthy()
  })

  it('says when a read is loading or failed', () => {
    const { container } = render(<Machines health={health} reads={{ slots: { state: 'loading' }, toolchains: { state: 'failed' } }} live />)
    expect(container.querySelector('[data-loading="slots"]')).toBeTruthy()
    expect(container.querySelector('[data-read-unavailable="vm/toolchains"]')?.textContent).toContain('/v1/vm/toolchains did not answer')
  })
})
