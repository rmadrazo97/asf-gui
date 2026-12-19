// @vitest-environment jsdom
// The run-detail page, rendered from fabricated `status {key}` answers (src/fixtures/run-detail.ts).
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { ItemStatusResponse } from '../../api.ts'
import { SHOP40, SHOP40_SEAT } from '../../fixtures/run-detail.ts'
import { RunDetail } from './RunDetail.tsx'

afterEach(cleanup)

const NOW = Date.parse('2026-12-18T11:00:00.000Z')
const page = (data: ItemStatusResponse, app: string | null = null) =>
  render(<RunDetail runKey={data.item?.key ?? 'SHOP-40'} detail={{ state: 'ok', data }} app={app} now={NOW} />).container
const kv = (c: HTMLElement, f: string) => c.querySelector(`[data-kv="${f}"] > span:last-child`)?.textContent ?? null
const tab = async (c: HTMLElement, name: 'artifacts' | 'metadata') => {
  // Radix tabs switch on mouse down (and on focus with the keyboard).
  await act(async () => { fireEvent.mouseDown(c.querySelector(`[data-tab="${name}"]`)!, { button: 0 }) })
}

describe('RunDetail', () => {
  it('shows the breadcrumb, the request, Done when, the timeline and the footer', () => {
    const c = page(SHOP40)
    const crumb = c.querySelector('[data-crumb]')!
    expect([...crumb.querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href')])).toEqual([['All apps', '#apps'], ['Runs', '#runs']])
    expect(crumb.querySelector('[data-f="title"]')?.textContent).toBe('Make the cart total round half up')
    expect(crumb.querySelector('[data-f="key"]')?.textContent).toBe('SHOP-40')
    expect(crumb.querySelector('[data-f="state"]')?.textContent).toContain('Waiting · review')
    expect(c.querySelector('[data-f="intent"] p')?.textContent).toBe('The cart total rounds down; round half up instead.')
    expect(c.querySelector('[data-f="intent-meta"]')?.textContent).toMatch(/^direct · .+ · via cli$/)
    expect([...c.querySelectorAll('[data-f="acceptance"] li')].map(l => l.textContent)).toEqual(['A total of 10.005 shows 10.01', 'No other screen changes'])
    const steps = [...c.querySelectorAll('[data-step]')]
    expect(steps.map(s => s.querySelector('summary')!.textContent)).toEqual([
      expect.stringContaining('TriageCompleted in 3 min'), expect.stringContaining('BuildCompleted in 31 min'), expect.stringContaining('VerifyCompleted in 9 min'),
    ])
    // Steps are collapsible: native <details>, opened by their summary (keyboard too).
    expect(steps[0].tagName).toBe('DETAILS')
    expect(c.querySelector('[data-event="pr"] a')?.getAttribute('href')).toBe('https://github.com/example-org/shop/pull/12')
    expect(c.querySelector('[data-event="handover"]')?.textContent).toContain('Handed over · approve-merge')
    expect(c.querySelector('[data-command]')?.textContent).toBe('factory status SHOP-40')
    expect(c.querySelector('[data-open-inbox]')?.getAttribute('href')).toBe('#inbox/SHOP-40')
  })

  it('in one app, the breadcrumb and links stay in that app', () => {
    const c = page(SHOP40, 'shop')
    expect([...c.querySelectorAll('[data-crumb] a')].map(a => a.getAttribute('href'))).toEqual(['#app/shop/inbox', '#app/shop/runs'])
    expect(c.querySelector('[data-open-inbox]')?.getAttribute('href')).toBe('#app/shop/inbox/SHOP-40')
  })

  it('Artifacts: pull request, plan; Metadata: the run\'s served fields', async () => {
    const c = page(SHOP40)
    expect(kv(c, 'pr')).toBe('#12')
    expect(kv(c, 'tier')).toBe('approve-merge')
    expect(kv(c, 'auto-merge')).toBe('no')
    expect(kv(c, 'blockers')).toBe('not-approve-mergecoverage-unknown')
    expect(kv(c, 'route')).toBe('direct')
    expect(kv(c, 'acceptance')).toBe('2 checks')
    // No trace section: the factory serves no trace link.
    expect(c.textContent).not.toMatch(/trace/i)
    await tab(c, 'metadata')
    expect(kv(c, 'key')).toBe('SHOP-40')
    expect(kv(c, 'app')).toBe('shop')
    expect(kv(c, 'run-id')).toBe('00000000-0000-4000-8000-000000000001')
    expect(kv(c, 'origin')).toBe('a person')
    expect(kv(c, 'door')).toBe('cli')
    expect(kv(c, 'model-route')).toBe('anthropic-api')
    expect(kv(c, 'model')).toBe('example-model-1')
    expect([kv(c, 'isolation'), kv(c, 'egress'), kv(c, 'containment'), kv(c, 'denied-egress')]).toEqual(['poc-vm', 'allowlist', 'in-sandbox', '0'])
    expect(kv(c, 'run-time')).toBe('31 min')
    expect(kv(c, 'updated')).toBe('20 min ago')
    expect(kv(c, 'spend')).toBe('$1.50 of $15.00')
    expect(kv(c, 'calls')).toBe('41 of 400')
  })

  it('spend from reportedCostUsd says list price', async () => {
    const c = page({ ...SHOP40_SEAT, item: { ...SHOP40_SEAT.item, reportedCostUsd: 0.42 } })
    await tab(c, 'metadata')
    expect(kv(c, 'spend')).toBe('$0.42 list price')
  })

  it('a field the answer lacks shows nothing: no label, no placeholder', async () => {
    const c = page({ kind: 'item', item: { key: 'SHOP-41' } })
    expect(c.querySelector('[data-f="title"]')).toBeNull()
    expect(c.querySelector('[data-f="state"]')).toBeNull()
    expect(c.querySelector('[data-f="intent"]')).toBeNull()
    expect(c.querySelector('[data-f="acceptance"]')).toBeNull()
    expect(c.querySelector('[data-events-empty]')).toBeTruthy()
    expect(c.querySelector('[data-art="no-pr"]')?.textContent).toBe('No pull request yet.')
    expect(c.querySelector('[data-art="plan"]')).toBeNull()
    expect(c.querySelector('[data-art="stop"]')).toBeNull()
    expect(c.querySelector('[data-open-inbox]')).toBeNull()
    await tab(c, 'metadata')
    expect([...c.querySelectorAll('[data-kv]')].map(k => k.getAttribute('data-kv'))).toEqual(['key'])
    expect(c.textContent).not.toMatch(/unavailable|undefined|null|NaN|\$0\.00/)
  })

  it('a failed run: retry, the reason in the timeline and the stop reason', () => {
    const failed: ItemStatusResponse = {
      ...SHOP40,
      item: { ...SHOP40.item, state: 'failed', reason: 'harness', prNumber: null, prUrl: null },
      run: { ...SHOP40.run, state: 'failed', waitKind: null, reason: 'harness', prNumber: null, prUrl: null },
      events: [...SHOP40.events!.slice(0, 7), { id: 20, at: '2026-12-18T10:50:00.000Z', event: 'item.transition', reason: 'harness', actor: 'service', data: { from: 'running', to: 'failed' } }],
    }
    const c = page(failed)
    expect(c.querySelector('[data-f="state"]')?.textContent).toContain('Failed')
    expect(c.querySelector('[data-event="failed"]')?.textContent).toContain('harness')
    expect(c.querySelector('[data-command]')?.textContent).toBe('factory retry SHOP-40')
    expect(c.querySelector('[data-footer]')?.textContent).toContain('Retry from the Inbox, or:')
    expect(c.querySelector('[data-open-inbox]')).toBeTruthy()
    expect(kv(c, 'reason')).toBe('harness')
  })

  it('finished runs: merged, taken back, cancelled and expired say so, with status only and no Inbox link', () => {
    const done = (item: object, run: object | null) => page({ ...SHOP40, item: { ...SHOP40.item, waitKind: null, ...item }, run: run && { ...SHOP40.run, waitKind: null, ...run } })
    const cases: [object, object | null, string, string][] = [
      [{ state: 'merged', runState: 'done' }, { state: 'done' }, 'Merged', 'No'],
      [{ state: 'merged', runState: 'done', takenBackBy: 'SHOP-44' }, { state: 'done' }, 'Taken back', 'No'],
      [{ state: 'cancelled', runState: 'cancelled', reason: 'closed' }, { state: 'cancelled', reason: 'closed' }, 'Cancelled', 'No'],
      [{ state: 'cancelled', runState: null, reason: 'expired', prNumber: null, prUrl: null }, null, 'Expired', 'No pull request.'],
    ]
    for (const [item, run, label, pr] of cases) {
      const c = done(item, run)
      expect(c.querySelector('[data-f="state"]')?.textContent?.endsWith(label)).toBe(true)
      expect(c.querySelector('[data-f="state"] [aria-hidden="true"]')).toBeTruthy()
      expect(c.querySelector('[data-footer]')?.textContent).toContain('This run has finished.')
      expect(c.querySelector('[data-command]')?.textContent).toBe('factory status SHOP-40')
      expect(c.querySelector('[data-open-inbox]')).toBeNull()
      if (pr !== 'No') expect(c.querySelector('[data-art="no-pr"]')?.textContent).toBe(pr)
      cleanup()
    }
    const back = done({ state: 'merged', runState: 'done', takenBackBy: 'SHOP-44' }, { state: 'done' })
    expect(back.querySelector('[data-kv="taken-back"] a')?.getAttribute('href')).toBe('#runs/SHOP-44')
  })

  it('says when the log was cut short, with how many events it shows', () => {
    const c = render(<RunDetail runKey="SHOP-40" detail={{ state: 'ok', data: SHOP40, moreEvents: true }} app={null} now={NOW} />).container
    expect(c.querySelector('[data-events-more]')?.textContent).toBe(`Showing the first ${SHOP40.events!.length} events.`)
    cleanup()
    expect(page(SHOP40).querySelector('[data-events-more]')).toBeNull()
  })

  it('loading and unavailable reads say so, and never show a run', () => {
    const loading = render(<RunDetail runKey="SHOP-40" detail={{ state: 'loading' }} app={null} now={NOW} />).container
    expect(loading.querySelector('[data-loading]')?.textContent).toContain('Reading SHOP-40 from /v1/status')
    cleanup()
    const gone = render(<RunDetail runKey="SHOP-40" detail={{ state: 'unavailable' }} app={null} now={NOW} />).container
    expect(gone.querySelector('[data-unavailable]')?.textContent).toContain('Run SHOP-40 unavailable')
    expect(gone.querySelector('[data-timeline], [data-footer]')).toBeNull()
  })

  it('is read-only: no form, no write action, only commands to copy', () => {
    const html = page(SHOP40).innerHTML
    for (const verb of ['<form', 'method="post"', 'factory kill', 'gh pr merge']) expect(html).not.toContain(verb)
  })

  it('the page files call no fetch themselves (the Runs screen reads through useItemDetail)', async () => {
    const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(p: URL, enc: 'utf8'): string }
    for (const f of ['./RunDetail.tsx', '../../runDetail.ts']) {
      expect(fs.readFileSync(new URL(f, import.meta.url), 'utf8')).not.toMatch(/\bfetch\(|XMLHttpRequest|method: 'POST'/)
    }
  })
})
