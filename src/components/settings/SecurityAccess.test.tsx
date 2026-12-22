// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ACCESS_CONFIG_ON, CHECKS_OFF, CHECKS_ON, DECISIONS_OFF, DECISIONS_ON, PEOPLE_OFF, PEOPLE_ON, PEOPLE_SHARED_CONTROL } from '../../fixtures/v1-access.ts'
import type { Viewer } from '../../viewer.ts'
import { SecurityAccess } from './SecurityAccess.tsx'

const OFF = { ...ACCESS_CONFIG_ON, access: { fromGitHub: false } }

function fake() {
  const asked: string[] = []
  const f = async (input: RequestInfo | URL) => {
    const path = String(input)
    asked.push(path)
    const body = path.endsWith('/people') ? PEOPLE_OFF : path.endsWith('/checks') ? CHECKS_OFF : path.endsWith('/decisions') ? DECISIONS_OFF
      : path === '/_console.json' ? { signIn: { web: 'off' }, review: { secret: 'missing' } } : { error: { code: 'not-found', message: 'no such action' } }
    return new Response(JSON.stringify(body), { status: path.startsWith('/v1/operations') ? 404 : 200 })
  }
  return { f, asked }
}

describe('SecurityAccess: when it reads', () => {
  afterEach(cleanup)

  it('switch off: reads at once, while the viewer is still being checked (every reader gets the owner-only answer)', async () => {
    const { f, asked } = fake()
    const { container } = render(<SecurityAccess app="shop" config={OFF} cards={[]} viewer={{ kind: 'checking' }} live f={f} fixedNow={Date.parse('2026-12-20T12:00:00.000Z')} />)
    await waitFor(() => expect(container.querySelectorAll('[data-decision]')).toHaveLength(DECISIONS_OFF.rows.length))
    expect(asked).toContain('/v1/access/people')
    expect(container.querySelector('[data-owner="example-owner"]')).not.toBeNull()
  })

  it('switch on: reads nothing until it is known who is looking', async () => {
    const { f, asked } = fake()
    render(<SecurityAccess app="shop" config={ACCESS_CONFIG_ON} cards={[]} viewer={{ kind: 'checking' }} live f={f} />)
    await new Promise(r => setTimeout(r, 30))
    expect(asked.filter(p => p.startsWith('/v1/access/'))).toEqual([])
  })
})

const NOW = Date.parse('2026-12-20T12:00:00.000Z')
const OWNER_IN: Viewer = { kind: 'signed-in', login: 'example-owner', level: 'ship', owner: true, canDecide: true, canAct: true, decisions: 'on', freshUntil: null }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

/** Answers each access read with `reads[path]` (a body, or a [status, body] pair); can be changed between reads. */
function factory(reads: Record<string, unknown>) {
  const f = async (input: RequestInfo | URL) => {
    const path = String(input)
    const r = reads[path.replace('/v1/access/', '')]
    if (path === '/_console.json') return json({ signIn: { web: 'off' }, review: { secret: 'missing' } })
    if (r === undefined) return json({ error: { code: 'not-found', message: 'no such action' } }, 404)
    return Array.isArray(r) ? json(r[1], r[0] as number) : json(r)
  }
  return f
}

describe('SecurityAccess: what it shows', () => {
  afterEach(() => { cleanup(); vi.useRealTimers() })

  it('a control repo that is also the app\'s repo is one People column, with no duplicate key', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const f = factory({ people: PEOPLE_SHARED_CONTROL, checks: CHECKS_ON, decisions: DECISIONS_ON })
    const { container } = render(<SecurityAccess app="studio" config={ACCESS_CONFIG_ON} cards={[]} viewer={OWNER_IN} live f={f} fixedNow={NOW} />)
    await waitFor(() => expect(container.querySelectorAll('.sa-pt [data-person]')).toHaveLength(2))
    const cols = container.querySelectorAll('.sa-pt-h [data-sa-app]')
    expect(cols).toHaveLength(1)
    expect(cols[0].getAttribute('data-sa-app')).toBe('studio')
    expect(cols[0].textContent).toContain('control repo')
    expect(container.querySelector('[data-person="ana-example"] [data-app="studio"] [data-role="write"]')).not.toBeNull()
    expect(err.mock.calls.flat().join(' ')).not.toMatch(/same key/)
    err.mockRestore()
  })

  it('/v1/config with no switch and a people read asking for a sign-in: the switch is not known, never off', async () => {
    const { access: _, ...noSwitch } = ACCESS_CONFIG_ON
    const refused = [422, { error: { code: 'refused', message: 'sign in', rule: 'sign-in-again' } }]
    const f = factory({ people: refused, checks: refused, decisions: refused })
    const { container } = render(<SecurityAccess app="shop" config={noSwitch} cards={[]} viewer={{ kind: 'signed-out' }} live f={f} fixedNow={NOW} />)
    await waitFor(() => expect(container.querySelector('[data-switch]')?.getAttribute('data-switch')).toBe('unknown'))
    expect(container.querySelector('[data-sa-state]')?.getAttribute('data-sa-state')).toBe('unknown')
    expect(container.querySelector('[data-switch]')?.textContent).not.toContain('Only the owner decides')
  })

  it('/v1/config with no switch and an owner-only people answer: off', async () => {
    const { access: _, ...noSwitch } = ACCESS_CONFIG_ON
    const f = factory({ people: PEOPLE_OFF, checks: CHECKS_OFF, decisions: DECISIONS_OFF })
    const { container } = render(<SecurityAccess app="shop" config={noSwitch} cards={[]} viewer={OWNER_IN} live f={f} fixedNow={NOW} />)
    await waitFor(() => expect(container.querySelector('[data-owner="example-owner"]')).not.toBeNull())
    expect(container.querySelector('[data-switch]')?.getAttribute('data-switch')).toBe('off')
  })

  it('switch off: a reader who is not the owner is not offered to revoke the door\'s App', async () => {
    const f = factory({ people: PEOPLE_OFF, checks: CHECKS_ON, decisions: DECISIONS_OFF })
    const ana: Viewer = { ...OWNER_IN, login: 'ana-example', owner: false } as Viewer
    const { container } = render(<SecurityAccess app="shop" config={OFF} cards={[]} viewer={ana} live f={f} fixedNow={NOW} />)
    await waitFor(() => expect(container.querySelector('[data-sa-row="stop"]')).not.toBeNull())
    expect(container.querySelector('[data-sa-row="stop"]')?.textContent).toContain('The owner revokes it on GitHub')
  })

  it('GitHub fully down (whoami unknown, reads 503): the banner, and the lists last read for that person stay', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const reads: Record<string, unknown> = { people: PEOPLE_ON, checks: CHECKS_ON, decisions: DECISIONS_ON }
    const f = factory(reads)
    const { container, rerender } = render(<SecurityAccess app="shop" config={ACCESS_CONFIG_ON} cards={[]} viewer={OWNER_IN} live f={f} fixedNow={NOW} />)
    await waitFor(() => expect(container.querySelectorAll('.sa-pt [data-person]')).toHaveLength(3))
    const outage = [503, { error: { code: 'unavailable', message: 'the forge could not verify the user token; nothing was done' } }]
    reads.people = outage; reads.checks = outage; reads.decisions = outage
    // whoami cannot say either: the person is kept, so the reads are not started over for nobody.
    rerender(<SecurityAccess app="shop" config={ACCESS_CONFIG_ON} cards={[]} viewer={{ kind: 'unknown' }} live f={f} fixedNow={NOW} />)
    expect(container.querySelectorAll('.sa-pt [data-person]')).toHaveLength(3)
    await act(async () => { await vi.advanceTimersByTimeAsync(61_000) })
    await waitFor(() => expect(container.querySelector('[data-sa-banner="down"]')).not.toBeNull())
    expect(container.querySelectorAll('.sa-pt [data-person]')).toHaveLength(3)
    expect(container.querySelector('[data-person="example-owner"]')?.textContent).toContain('· you')
    // Signed out: nobody's lists are kept.
    rerender(<SecurityAccess app="shop" config={ACCESS_CONFIG_ON} cards={[]} viewer={{ kind: 'signed-out' }} live f={f} fixedNow={NOW} />)
    await waitFor(() => expect(container.querySelectorAll('.sa-pt [data-person]')).toHaveLength(0))
  })
})
