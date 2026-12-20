// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { ConfigResponse, SlotsResponse, VmToolchainsResponse } from '../api.ts'
import {
  CLONE_ID, MACHINES, MACHINES_64, MACHINES_HEALTH, MACHINES_LIVE_STEP, MACHINES_NOW, MACHINES_NULLS, machinesWith, SLOTS_TWO, TOOLCHAINS,
} from '../fixtures/v1-machines.ts'
import type { Read } from '../machines.ts'
import type { MachinesReason, MachinesResponse } from '../machinesApi.ts'
import { Machines, type MachinesReads, type MachinesStatus } from './Machines.tsx'

afterEach(() => { cleanup(); location.hash = '' })

const ok = <T,>(data: T) => ({ state: 'ok' as const, data })
const reads = (over: Partial<MachinesReads> = {}): MachinesReads => ({ machines: ok(MACHINES), slots: ok(SLOTS_TWO), toolchains: ok(TOOLCHAINS), ...over })
const config = {
  runner: { harnessType: 'claude-code', harnessVersion: '1.0.0', modelTier: 'tier/coding-mid', modelId: null, maxTurns: 200, timeoutMinutes: 180 },
  sandbox: { adapter: 'poc-vm', delivers: { isolation: 'vm', egress: 'open' }, containment: 'vm', lane: null, mirrors: [], injection: 'env' },
} as unknown as ConfigResponse
const status: MachinesStatus = {
  health: MACHINES_HEALTH, config, liveStep: MACHINES_LIVE_STEP, dailyRuns: { used: 3, cap: 100 },
  items: [{ key: 'SHOP-70', app: 'shop' } as MachinesStatus['items'][number]],
}

function show(over: { reads?: Partial<MachinesReads>; status?: Partial<MachinesStatus>; selected?: string | null; live?: boolean; app?: string | null } = {}) {
  return render(<Machines status={{ ...status, ...over.status }} reads={reads(over.reads)} live={over.live ?? true} now={MACHINES_NOW}
    selected={over.selected ?? null} app={over.app ?? null} />)
}
const cards = (c: HTMLElement, group: string) => [...c.querySelectorAll(`[data-group="${group}"] [data-machine]`)].map(e => e.getAttribute('data-machine'))
const tab = (c: HTMLElement, t: string) => act(() => { fireEvent.click(c.querySelector(`[data-tab="${t}"]`)!) })

describe('Machines: the grid', () => {
  it('groups workspaces by slot and CI VMs (clones, then the template), with the header counts from the reads', () => {
    const { container } = show()
    expect(container.querySelector('h1')?.textContent).toBe('Machines')
    expect(cards(container, 'workspaces')).toEqual(['asf', 'asf-2'])
    expect(cards(container, 'ci')).toEqual([CLONE_ID, 'asf-ci-base'])
    expect(container.querySelector('[data-summary]')?.textContent).toBe('Where agents and checks run · 2 slots, 1 working · runs today 3 of 100')
    // Every card is a button and holds no link.
    for (const b of container.querySelectorAll('[data-machine]')) {
      expect(b.tagName).toBe('BUTTON')
      expect(b.querySelector('a, button')).toBeNull()
    }
  })

  it('joins each workspace to its slot: the step as text, use bars, uptime; idle on the other', () => {
    const { container } = show()
    const one = container.querySelector('[data-machine="asf"]')!
    expect(one.getAttribute('data-slot')).toBe('1')
    expect(one.textContent).toContain('Slot 1')
    expect(one.textContent).toContain('Debian GNU/Linux 12 · 6 CPU · 6 GB · 40 GB')
    expect(one.querySelector('[data-step]')?.textContent).toBe('SHOP-70 · build step')
    expect(one.querySelector('[data-bar="memory"]')?.textContent).toContain('700 MB of 6 GB')
    expect(one.querySelector('[data-bar="disk"]')?.textContent).toContain('9 GB of 40 GB')
    expect(one.textContent).toContain('up 6 days')
    expect(container.querySelector('[data-machine="asf-2"] [data-step="idle"]')?.textContent).toBe('Idle')
  })

  it('marks a toolchain mismatch on the mismatching slot\'s card only', () => {
    const { container } = show()
    expect(container.querySelector('[data-machine="asf"] [data-mismatch]')).toBeNull()
    expect(container.querySelector('[data-machine="asf"] [data-state="running"]')).toBeTruthy()
    expect(container.querySelector('[data-machine="asf-2"] [data-mismatch]')?.textContent).toBe('Toolchain mismatch')
    expect(container.querySelectorAll('[data-mismatch]')).toHaveLength(1)
  })

  it('shows CI VMs without OS or use bars: "created X ago" for a clone, the template line, stopped muted', () => {
    const { container } = show()
    const clone = container.querySelector(`[data-machine="${CLONE_ID}"]`)!
    expect(clone.querySelector('[data-bar]')).toBeNull()
    expect(clone.textContent).not.toContain('Debian')
    expect(clone.textContent).toContain('2 CPU · 4 GB · 50 GB')
    expect(clone.textContent).toContain('created 22 min ago')
    const tpl = container.querySelector('[data-machine="asf-ci-base"]')!
    expect(tpl.className).toContain('off')
    expect(tpl.textContent).toContain('Stopped')
    expect(tpl.textContent).toContain('Template: each job clones it')
  })

  it('lists each app\'s CI credential check under the CI runners group, failures with file:line, rule and fix', () => {
    const { container } = show()
    const ci = container.querySelector('[data-group="ci"] [data-ci-checks]')!
    expect(ci.querySelector('[data-ci="asf-gui"]')?.textContent).toContain('OK')
    const shop = ci.querySelector('[data-ci="shop"]')!
    expect(shop.textContent).toContain('Failing')
    expect(shop.textContent).toContain('ci-runner-missing')
    expect(shop.querySelector('[data-failure]')?.textContent).toBe('.github/workflows/ci.yml:12 · runs-on · fix: use the self-hosted runner label')
  })

  it('keeps the CI checks visible with no CI VM, and hides an empty CI group', () => {
    const noCi = { ...MACHINES, machines: MACHINES.machines.filter(m => m.role === 'workspace') }
    const { container } = show({ reads: { machines: ok(noCi) } })
    expect(cards(container, 'ci')).toEqual([])
    expect(container.querySelector('[data-group="ci"] [data-ci="shop"]')).toBeTruthy()
    cleanup()
    const bare = show({ reads: { machines: ok(noCi) }, status: { health: { ...MACHINES_HEALTH, ciCheck: [] } } })
    expect(bare.container.querySelector('[data-group="ci"]')).toBeNull()
  })

  it('the protections chip counts protectionsOff and opens the first workspace\'s Security tab', () => {
    const { container, rerender } = show()
    const chip = container.querySelector('[data-protections-chip]')!
    expect(chip.textContent).toBe('3 protections off')
    act(() => { fireEvent.click(chip) })
    expect(location.hash).toBe('#machines/asf')
    rerender(<Machines status={status} reads={reads()} live now={MACHINES_NOW} selected="asf" />)
    expect(container.querySelector('[data-panel]')?.getAttribute('data-panel')).toBe('security')
    expect(container.querySelector('[data-tab="security"]')?.getAttribute('aria-selected')).toBe('true')
  })

  it('the chip has no link with no workspace, and none at all with no protection off', () => {
    const { container } = show({ reads: { machines: ok({ ...MACHINES, machines: [] }), slots: ok({ slots: [] }) }, status: { health: { ...MACHINES_HEALTH, vm: undefined } } })
    // One slot (an empty slots list): a card is still built for slot 1, so the chip opens it.
    expect(container.querySelector('button[data-protections-chip]')).toBeTruthy()
    cleanup()
    const none = show({ reads: { machines: ok({ ...MACHINES, machines: [] }), slots: ok({ slots: [{ slot: 1, vm: 'ok', toolchains: null, login: 'ok', liveStep: null }, { slot: 2 } as never] }) } })
    expect(none.container.querySelector('button[data-protections-chip]')).toBeTruthy()
    cleanup()
    // Slots unread and no machine: slot 1 still gets a card from health, so the chip opens it.
    const unread = show({ reads: { machines: ok({ ...MACHINES, machines: [] }), slots: { state: 'failed' } } })
    expect(unread.container.querySelector('button[data-protections-chip]')).toBeTruthy()
    cleanup()
    // A slots answer with no usable slot number and no machine: nothing to open.
    const nothing = show({ reads: { machines: ok({ ...MACHINES, machines: [] }), slots: ok({ slots: [{ slot: 0 } as never] }) } })
    expect(nothing.container.querySelector('span[data-protections-chip]')?.textContent).toBe('3 protections off')
    cleanup()
    const allOn = show({ status: { health: { ...MACHINES_HEALTH, localMode: undefined } } })
    expect(allOn.container.querySelector('[data-protections-chip]')).toBeNull()
  })

  it('a card opens its detail in the hash, in the app scope too', () => {
    const { container } = show({ app: 'shop' })
    act(() => { fireEvent.click(container.querySelector('[data-machine="asf-2"]')!) })
    expect(location.hash).toBe('#app/shop/machines/asf-2')
  })

  it('reads at most 64 machines', () => {
    const { container } = show({ reads: { machines: ok({ ...MACHINES_64, machines: [...MACHINES_64.machines, { ...MACHINES_64.machines[0], id: 'asf-ci-9-1797770000' }] }) } })
    expect(cards(container, 'ci')).toHaveLength(64)
    expect(container.querySelector('[data-machine="asf-ci-9-1797770000"]')).toBeNull()
  })
})

describe('Machines: every fact stays visible whatever the machines read says', () => {
  const facts = (c: HTMLElement) => {
    // Slots (with their step), mode and protections, CI checks; the toolchains in a slot's detail.
    expect(c.querySelector('[data-slot="1"] [data-step]')?.textContent).toBe('SHOP-70 · build step')
    expect(c.querySelector('[data-slot="2"] [data-mismatch]')).toBeTruthy()
    expect(c.querySelector('[data-protections-chip]')?.textContent).toBe('3 protections off')
    expect(c.querySelector('[data-ci="shop"]')).toBeTruthy()
  }
  it.each(['not-local', 'no-lima', 'failed'] as MachinesReason[])('reason %s: workspace cards from the slots, with a quiet line', reason => {
    const { container } = show({ reads: { machines: ok(machinesWith(reason)) } })
    expect(container.querySelector(`[data-notice="${reason}"]`)?.textContent).toMatch(/not reported/)
    expect(cards(container, 'workspaces')).toEqual(['slot-1', 'slot-2'])
    expect(container.querySelector('[data-slot="1"]')?.textContent).toContain('CPU, memory and disk not reported')
    expect(container.querySelector('[data-slot="1"] [data-use="not-reported"]')).toBeTruthy()
    expect(cards(container, 'ci')).toEqual([])
    facts(container)
  })

  it('an older factory (machines 404): the same, with its own line', () => {
    const { container } = show({ reads: { machines: ok<MachinesResponse | null>(null) } })
    expect(container.querySelector('[data-notice="not-served"]')?.textContent).toContain('does not list its machines yet')
    expect(cards(container, 'workspaces')).toEqual(['slot-1', 'slot-2'])
    facts(container)
  })

  it.each([['loading', { state: 'loading' }], ['failed', { state: 'failed' }]] as [string, Read<MachinesResponse | null>][])('machines %s: the read says so and the slot cards stay', (_s, read) => {
    const { container } = show({ reads: { machines: read } })
    expect(container.querySelector('[data-loading="machines"], [data-read-unavailable="machines"]')).toBeTruthy()
    facts(container)
  })

  it.each([['not served (404)', null], ['not-local', machinesWith('not-local')], ['no-lima', machinesWith('no-lima')], ['failed', machinesWith('failed')]] as [string, MachinesResponse | null][])(
    '%s: a slot card\'s detail keeps its toolchains, check, connectivity and security', (_n, answer) => {
      const { container } = show({ reads: { machines: ok(answer) }, selected: 'slot-2' })
      expect(container.querySelector('#mx-det-title')?.textContent).toBe('Slot 2')
      expect(container.querySelector('[data-field="cpu"] [data-not-reported]')).toBeTruthy()
      expect(container.querySelector('[data-field="now"]')?.textContent).toBe('Idle, waiting for a step')
      tab(container, 'toolchains')
      expect(container.querySelector('[data-toolchain="shop/rust"]')?.getAttribute('data-state')).toBe('mismatch')
      expect(container.querySelector('[data-held]')?.textContent).toBe('In this VM: node 24.2.0, rust missing. ')
      expect(container.querySelector('[data-check-status]')?.textContent).toBe('ok')
      tab(container, 'connectivity')
      expect(container.querySelector('[data-row="vm"] .mx-tag')?.textContent).toBe('OK')
      expect(container.querySelector('[data-row="login"] .mx-tag')?.textContent).toBe('OK')
      tab(container, 'security')
      expect([...container.querySelectorAll('[data-row]')].map(r => r.getAttribute('data-row'))).toEqual(['microvm', 'egress-proxy', 'login-separation', 'repos'])
    })

  // The slots read not answering (loading or failed) against each machines state: slot 1 keeps the toolchain check's
  // rows and status.health.vm, the mode, route and protections keep their place, and the CI checks stay.
  const unread: [string, Read<SlotsResponse | null>][] = [['loading', { state: 'loading' }], ['failed', { state: 'failed' }]]
  const machinesStates: [string, Read<MachinesResponse | null>][] = [
    ['404', ok<MachinesResponse | null>(null)], ['not-local', ok(machinesWith('not-local'))], ['no-lima', ok(machinesWith('no-lima'))],
    ['reason failed', ok(machinesWith('failed'))], ['read failed', { state: 'failed' }], ['ok', ok(MACHINES)],
  ]
  it.each(unread.flatMap(([sn, sr]) => machinesStates.map(([mn, mr]) => [sn, mn, sr, mr] as const)))(
    'slots %s, machines %s: slot 1 keeps its toolchains, check, VM check, mode, route and protections; the CI checks stay', (_sn, mn, sr, mr) => {
      const id = mn === 'ok' ? 'asf' : 'slot-1'
      const { container, rerender } = show({ reads: { machines: mr, slots: sr } })
      expect(cards(container, 'workspaces')[0]).toBe(id)
      if (mn !== 'ok') expect(container.querySelector('[data-summary]')?.textContent).toContain('slots not reported')
      expect(container.querySelector(`[data-machine="${id}"] [data-step="unknown"]`)).toBeTruthy()
      expect(container.querySelector('[data-ci="shop"]')).toBeTruthy()
      const chip = container.querySelector('button[data-protections-chip]')!
      expect(chip.textContent).toBe('3 protections off')
      act(() => { fireEvent.click(chip) })
      expect(location.hash).toBe(`#machines/${id}`)
      rerender(<Machines status={status} reads={reads({ machines: mr, slots: sr })} live now={MACHINES_NOW} selected={id} />)
      expect(container.querySelector('[data-panel]')?.getAttribute('data-panel')).toBe('security')
      expect(container.querySelector('[data-protections-off]')?.textContent).toContain('Local mode: 3 protections are off')
      expect([...container.querySelectorAll('[data-row]')].map(r => r.getAttribute('data-row'))).toEqual(['microvm', 'egress-proxy', 'login-separation', 'repos'])
      expect(container.querySelector('[data-row="repos"]')?.textContent).toContain('Seat route')
      tab(container, 'toolchains')
      expect([...container.querySelectorAll('[data-toolchain]')].map(r => `${r.getAttribute('data-toolchain')}=${r.getAttribute('data-state')}`))
        .toEqual(['asf-gui/node=match', 'shop/node=match', 'shop/rust=match', 'shop/postgres=unreported'])
      expect(container.querySelector('[data-toolchain="shop/rust"]')?.textContent).toContain('1.80.0')
      expect(container.querySelector('[data-held]')?.textContent).toBe('In this VM: node v24.2.0, rust 1.80.0. ')
      expect(container.querySelector('[data-check-status]')?.textContent).toBe('ok')
      tab(container, 'connectivity')
      expect(container.querySelector('[data-row="vm"] .mx-tag')?.textContent).toBe('OK')
      expect(container.querySelector('[data-row="login"] .mx-tag')?.textContent).toBe('Not reported')
    })

  it('slots failed: slot 1 shows a real mismatch the toolchain check found', () => {
    const drift: VmToolchainsResponse = { ...TOOLCHAINS, check: { status: 'fail', rule: 'vm-toolchain-drift', wanted: { node: 24, rust: '1.80.0' }, found: { node: 'v24.2.0', rust: null } } }
    const { container } = show({ reads: { slots: { state: 'failed' }, toolchains: ok(drift) } })
    expect(container.querySelector('[data-machine="asf"] [data-mismatch]')).toBeTruthy()
    expect(container.querySelector('[data-machine="asf-2"] [data-mismatch]')).toBeNull()
  })

  it('one slot (no slots route): slot 1 joins status.health.vm and status.liveStep; login not reported', () => {
    const one = { ...MACHINES, machines: MACHINES.machines.filter(m => m.id !== 'asf-2') }
    const { container, rerender } = show({ reads: { machines: ok(one), slots: ok<SlotsResponse | null>(null) } })
    expect(cards(container, 'workspaces')).toEqual(['asf'])
    expect(container.querySelector('[data-summary]')?.textContent).toContain('1 slot, 1 working')
    expect(container.querySelector('[data-machine="asf"] [data-step]')?.textContent).toBe('SHOP-70 · build step')
    rerender(<Machines status={status} reads={reads({ machines: ok(one), slots: ok(null) })} live now={MACHINES_NOW} selected="asf" />)
    tab(container, 'connectivity')
    expect(container.querySelector('[data-row="login"]')?.textContent).toContain('Not reported')
    expect(container.querySelector('[data-row="vm"]')?.textContent).toContain('OK')
    tab(container, 'toolchains')
    // Slot 1's VM is the toolchain check's: both declared tools match.
    expect([...container.querySelectorAll('[data-toolchain]')].map(r => `${r.getAttribute('data-toolchain')}=${r.getAttribute('data-state')}`))
      .toEqual(['asf-gui/node=match', 'shop/node=match', 'shop/rust=match', 'shop/postgres=unreported'])
  })

  it('one slot with an older factory: one card from health', () => {
    const { container } = show({ reads: { machines: ok<MachinesResponse | null>(null), slots: ok<SlotsResponse | null>(null) } })
    expect(cards(container, 'workspaces')).toEqual(['slot-1'])
    expect(container.querySelector('[data-slot="1"] [data-state="vm-check"]')?.textContent).toBe('VM ok')
    expect(container.querySelector('[data-slot="1"] [data-step]')?.textContent).toBe('SHOP-70 · build step')
  })

  it('nulls everywhere: "not reported", no bars, no made-up value', () => {
    const { container, rerender } = show({
      reads: { machines: ok(MACHINES_NULLS), slots: ok({ slots: [{ slot: 1 } as never, { slot: 2 } as never] }), toolchains: ok({ appliedCommit: null, apps: [{ name: 'asf-gui', toolchains: { node: 24 } }] } as VmToolchainsResponse) },
      status: { health: { postgres: {} }, liveStep: null, dailyRuns: null, config: null },
    })
    const one = container.querySelector('[data-machine="asf"]')!
    expect(one.textContent).toContain('Not reported')
    expect(one.querySelector('[data-bar]')).toBeNull()
    expect(one.querySelector('[data-step="unknown"]')).toBeTruthy()
    expect(container.querySelector('[data-summary]')?.textContent).toBe('Where agents and checks run · 2 slots, working not reported · runs today not reported')
    expect(container.querySelector('[data-protections-chip]')).toBeNull()
    rerender(<Machines status={{ ...status, health: { postgres: {} }, liveStep: null, dailyRuns: null, config: null }} reads={reads({ machines: ok(MACHINES_NULLS), slots: ok({ slots: [{ slot: 1 } as never] }) })} live now={MACHINES_NOW} selected="asf" />)
    const dl = container.querySelector('[data-overview="asf"]')!
    for (const f of ['os', 'cpu', 'memory', 'disk', 'sandbox', 'agent', 'model', 'limits', 'now']) expect(dl.querySelector(`[data-field="${f}"] [data-not-reported]`), f).toBeTruthy()
    expect(container.textContent).not.toMatch(/Sample data|Debian|claude|tier\//)
  })

  it('without a live factory reads nothing into the screen and shows no sample data', () => {
    const { container } = show({ live: false })
    expect(container.querySelector('[data-not-live]')).toBeTruthy()
    expect(container.querySelectorAll('[data-machine]')).toHaveLength(0)
    expect(container.querySelector('[data-read-unavailable="machines"]')).toBeTruthy()
    expect(container.querySelector('[data-read-unavailable="slots"]')).toBeTruthy()
    expect(container.querySelector('[data-protections-chip]')).toBeNull()
  })

  it('marks a kept read out of date', () => {
    const { container } = show({ reads: { machines: { state: 'ok', data: MACHINES, stale: true, at: MACHINES_NOW - 120_000 } } })
    expect(container.querySelector('[data-read-stale="machines"]')?.textContent).toContain('Last updated 2 min ago')
  })
})

describe('Machines: one machine\'s detail', () => {
  it('a workspace: Overview from the reads, its tabs and warning counts', () => {
    const { container } = show({ selected: 'asf' })
    expect(container.querySelector('[data-machine]')).toBeNull()
    expect(container.querySelector('h2#mx-det-title')?.textContent).toBe('asf')
    expect([...container.querySelectorAll('[role="tab"]')].map(t => t.textContent)).toEqual(['Overview', 'Toolchains', 'Connectivity', 'Security3'])
    const f = (n: string) => container.querySelector(`[data-overview="asf"] [data-field="${n}"]`)?.textContent
    expect(f('os')).toBe('Debian GNU/Linux 12 (aarch64)')
    expect(f('runs-on')).toBe('Lima VM · This machine')
    expect(f('sandbox')).toBe('poc-vm')
    expect(f('agent')).toBe('claude-code 1.0.0 · matches the pin')
    expect(f('model')).toBe('tier/coding-mid')
    expect(f('limits')).toBe('200 turns · 180 min')
    expect(f('now')).toBe('SHOP-70 · build step · shop · started 12 min ago')
    expect(container.querySelector('[data-field="now"] a')?.getAttribute('href')).toBe('#runs/SHOP-70')
  })

  it('a workspace\'s Toolchains compare with that slot\'s VM, with the check\'s status', () => {
    const { container } = show({ selected: 'asf-2' })
    expect(container.querySelector('[data-tab="toolchains"]')?.textContent).toBe('Toolchains1')
    tab(container, 'toolchains')
    const state = (k: string) => container.querySelector(`[data-toolchain="${k}"]`)?.getAttribute('data-state')
    expect(state('asf-gui/node')).toBe('match')
    expect(state('shop/rust')).toBe('mismatch')
    expect(container.querySelector('[data-toolchain="shop/rust"]')?.textContent).toContain('missing')
    expect(state('shop/postgres')).toBe('unreported')
    expect(container.querySelector('[data-toolchain="shop/postgres"]')?.textContent).toContain('not compared')
    expect(container.querySelector('[data-check-status]')?.textContent).toBe('ok')
  })

  it('compares other versions and lists what is not compared (rust components, packages, postgres), with the check\'s rule', () => {
    const declared: VmToolchainsResponse = {
      appliedCommit: null,
      apps: [{ name: 'shop', toolchains: { node: 22, rust: '1.80.0', rustComponents: ['clippy'], packages: ['libssl-dev'], postgres: 16 } }],
      check: { status: 'fail', rule: 'vm-toolchain-drift', wanted: { node: 22, rust: '1.80.0' }, found: { node: 'v24.2.0', rust: '1.80.0' } },
    }
    const { container } = show({ reads: { toolchains: ok(declared), slots: ok<SlotsResponse | null>(null) }, selected: 'asf' })
    tab(container, 'toolchains')
    const row = (k: string) => container.querySelector(`[data-toolchain="${k}"]`)
    expect(row('shop/node')?.getAttribute('data-state')).toBe('mismatch')
    expect(row('shop/node')?.textContent).toContain('mismatch: other version')
    expect(row('shop/rust')?.getAttribute('data-state')).toBe('match')
    for (const k of ['shop/rust components', 'shop/packages', 'shop/postgres']) {
      expect(row(k)?.getAttribute('data-state'), k).toBe('unreported')
      expect(row(k)?.textContent, k).toContain('not compared')
    }
    expect(row('shop/packages')?.textContent).toContain('libssl-dev')
    expect(container.querySelectorAll('.mx-tr.bad')).toHaveLength(1)
    expect(container.querySelector('[data-check]')?.textContent).toContain('vm-toolchain-drift')
    expect(container.querySelector('[data-check-status]')?.textContent).toBe('fail')
  })

  it('the factory service row says OK only while the status read answers', () => {
    const { container } = render(<Machines status={status} reads={reads()} live answered={false} now={MACHINES_NOW} selected="asf" />)
    tab(container, 'connectivity')
    expect(container.querySelector('[data-row="service"] .mx-tag')?.textContent).toBe('Not reported')
  })

  it('a workspace\'s Connectivity: service, database, VM, login, internet from runs; no GitHub row', () => {
    const { container } = show({ selected: 'asf' })
    tab(container, 'connectivity')
    expect([...container.querySelectorAll('[data-row]')].map(r => `${r.getAttribute('data-row')}:${r.querySelector('.mx-tag')?.textContent}`))
      .toEqual(['service:OK', 'database:OK', 'vm:OK', 'login:OK', 'internet:Open'])
    expect(container.textContent).not.toContain('GitHub')
  })

  it('a workspace\'s Security: one row per protection off, recommended targets, repos from the route', () => {
    const { container } = show({ selected: 'asf', status: { health: { ...MACHINES_HEALTH, localMode: { mode: 'local', route: 'seat', protectionsOff: ['microvm', 'something-new'] } } } })
    tab(container, 'security')
    expect(container.querySelector('[data-protections-off]')?.textContent).toContain('Local mode: 2 protections are off.')
    expect([...container.querySelectorAll('[data-row]')].map(r => r.getAttribute('data-row'))).toEqual(['microvm', 'something-new', 'repos'])
    expect(container.querySelector('[data-row="microvm"]')?.textContent).toContain('Recommended: A microVM per run')
    expect(container.querySelector('[data-row="something-new"] .mx-target')).toBeNull()
    expect(container.querySelector('[data-row="repos"]')?.textContent).toContain('Owner only')
  })

  it('a CI clone: Overview without OS or use, Security from limactl, fresh VM declared not verified', () => {
    const { container } = show({ selected: CLONE_ID })
    expect([...container.querySelectorAll('[role="tab"]')].map(t => t.textContent)).toEqual(['Overview', 'Security'])
    expect(container.querySelector('[data-field="os"]')).toBeNull()
    expect(container.querySelector('[data-bar]')).toBeNull()
    expect(container.querySelector('[data-use="not-measured"]')?.textContent).toBe('Use not measured: the factory never enters a CI job VM.')
    expect(container.querySelector('[data-field="created"]')?.textContent).toBe('22 min ago')
    tab(container, 'security')
    const row = (id: string) => container.querySelector(`[data-row="${id}"]`)
    expect(row('fresh')?.textContent).toContain('Declared by ci-local, not verified')
    expect(row('fresh')?.textContent).toContain(`clone ${CLONE_ID}, created 22 min ago`)
    expect(row('mounts')?.textContent).toContain('None')
    expect(row('loopback')?.textContent).toContain('Blocked')
    expect(row('ports')?.textContent).toContain('None')
  })

  it('the CI template says what it is for and has no created time', () => {
    const { container } = show({ selected: 'asf-ci-base' })
    expect(container.querySelector('[data-field="use"]')?.textContent).toBe('Template: each job clones it')
    expect(container.querySelector('[data-field="created"]')).toBeNull()
    expect(container.querySelector('.mx-det .mx-slot')?.textContent).toBe('CI template')
  })

  it('tabs move with the arrow keys; Back returns to the grid', () => {
    const { container } = show({ selected: 'asf', app: 'shop' })
    const first = container.querySelector<HTMLElement>('[data-tab="overview"]')!
    act(() => { fireEvent.keyDown(first, { key: 'ArrowRight' }) })
    expect(container.querySelector('[data-panel]')?.getAttribute('data-panel')).toBe('toolchains')
    act(() => { fireEvent.keyDown(first, { key: 'ArrowLeft' }) })
    expect(container.querySelector('[data-panel]')?.getAttribute('data-panel')).toBe('security')
    location.hash = '#app/shop/machines/asf'
    act(() => { fireEvent.click(container.querySelector('[data-mx-back]')!) })
    expect(location.hash).toBe('#app/shop/machines')
  })

  it('a machine no longer reported says so, with the way back', () => {
    const { container } = show({ selected: 'asf-9' })
    expect(container.querySelector('[data-machine-missing]')?.textContent).toContain('asf-9')
    expect(container.querySelector('[data-mx-back]')).toBeTruthy()
  })

  it.each([['loading', { state: 'loading' }], ['failed', { state: 'failed' }]] as [string, Read<MachinesResponse | null>][])(
    'a deep link while the reads are %s claims nothing about the machine', (_n, read) => {
      const { container } = show({ reads: { machines: read, slots: read as Read<SlotsResponse | null>, toolchains: read as Read<VmToolchainsResponse> }, selected: 'asf' })
      expect(container.querySelector('[data-machine-missing]')).toBeNull()
      expect(container.querySelector('[data-mx-back]')).toBeTruthy()
      cleanup()
      const offline = show({ live: false, selected: 'asf' })
      expect(offline.container.querySelector('[data-machine-missing]')).toBeNull()
    })

  it('a VM limactl reports as neither running nor stopped: muted, use not reported, never "Not running"', () => {
    const other = { ...MACHINES, machines: MACHINES.machines.map(m => m.id === 'asf' ? { ...m, state: 'other' as const } : m) }
    const { container, rerender } = show({ reads: { machines: ok(other) } })
    const one = container.querySelector('[data-machine="asf"]')!
    expect(one.className).toContain('off')
    expect(one.querySelector('[data-state="other"]')?.textContent).toBe('Not reported')
    expect(one.querySelector('[data-use]')?.textContent).toBe('Use not reported')
    expect(one.textContent).not.toContain('Not running')
    rerender(<Machines status={status} reads={reads({ machines: ok(other) })} live now={MACHINES_NOW} selected="asf" />)
    expect(container.querySelector('[data-overview]')?.parentElement?.textContent).not.toContain('Not running')
    expect(container.querySelector('[data-use="not-reported"]')).toBeTruthy()
  })
})

describe('Machines: the Read-only note', () => {
  it('is a button in the header and the footer, opening its panel on focus, closing on Escape and blur', () => {
    const { container } = show()
    const head = container.querySelector<HTMLButtonElement>('[data-ro="head"]')!
    expect(head.tagName).toBe('BUTTON')
    expect(head.textContent).toBe('Read-only')
    expect(container.querySelector('[data-ro="foot"]')?.textContent).toBe('View only in this version: managed as code in the factory')
    act(() => { head.focus() })
    const panel = document.querySelector('[data-ro-panel]')!
    expect(panel.getAttribute('role')).toBe('tooltip')
    expect(head.getAttribute('aria-describedby')).toBe(panel.id)
    expect(panel.textContent).toContain('View only, for now.')
    expect(panel.textContent).toContain('core/scripts/ci-local/runners.yaml')
    act(() => { fireEvent.keyDown(head, { key: 'Escape' }) })
    expect(document.querySelector('[data-ro-panel]')).toBeNull()
    act(() => { fireEvent.click(head) })
    expect(document.querySelector('[data-ro-panel]')).toBeTruthy()
    // A second click does not toggle it shut.
    act(() => { fireEvent.click(head) })
    expect(document.querySelector('[data-ro-panel]')).toBeTruthy()
    act(() => { head.blur() })
    expect(document.querySelector('[data-ro-panel]')).toBeNull()
  })

  it('stays open while focus moves into its panel (to select its text); a note, not a dialog', () => {
    const { container } = show()
    const head = container.querySelector<HTMLButtonElement>('[data-ro="head"]')!
    act(() => { fireEvent.click(head); head.focus() })
    expect(head.getAttribute('aria-haspopup')).toBeNull()
    expect(head.getAttribute('aria-expanded')).toBeNull()
    const panel = document.querySelector<HTMLElement>('[data-ro-panel]')!
    act(() => { fireEvent.blur(head, { relatedTarget: panel }) })
    expect(document.querySelector('[data-ro-panel]')).toBeTruthy()
    act(() => { fireEvent.blur(head, { relatedTarget: document.body }) })
    expect(document.querySelector('[data-ro-panel]')).toBeNull()
  })
})
