// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ItemStatusResponse } from '../api.ts'
import type { Item } from '../data.ts'
import { ItemDetailPanel } from './ItemDetailPanel.tsx'

afterEach(cleanup)
const NOW = Date.parse('2026-12-04T14:00:00Z')

const item: Item = {
  key: 'GH-92', title: 'Inbox home', state: 'running', run: 'waiting', route: null, agent: null, pr: null, tier: 'full-review',
  wait: 'answer', updated: '2 min ago', steps: null, app: 'asf-gui', updatedAt: '2026-12-04T13:58:00Z', facts: [['origin', 'request']],
}
const data: ItemStatusResponse = {
  kind: 'item',
  item: { key: 'GH-92', app: 'asf-gui' },
  brief: { title: 'Replace the Overview with an Inbox', intent: 'People see at a glance what needs them.' },
  run: { state: 'waiting', waitKind: 'answer', questions: [{ n: 1, text: 'Which chip order?', recommended: 'Waiting first' }] },
  step: { kind: 'spec', state: 'done' },
  events: [{ event: 'step.ended', kind: 'triage', wallMs: 40_000 }, { event: 'step.ended', kind: 'spec', wallMs: 240_000 }],
}

describe('ItemDetailPanel', () => {
  it('shows title, description, collapsed details, diagram state, timeline and questions', () => {
    const { container } = render(<ItemDetailPanel item={item} detail={{ state: 'ok', data }} explain={{ state: 'none' }} paused={false} now={NOW} onClose={() => {}} />)
    expect(container.querySelector('h2')?.textContent).toBe('Replace the Overview with an Inbox')
    expect(container.querySelector('[data-description]')?.textContent).toBe('People see at a glance what needs them.')
    expect(container.querySelector('[data-description]')?.className).toContain('line-clamp-2')
    // Details are collapsed by default and open on click, as named fields.
    expect(container.querySelector('[data-details-toggle]')?.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelectorAll('[data-field]')).toHaveLength(0)
    fireEvent.click(container.querySelector('[data-details-toggle]')!)
    expect(container.querySelector('[data-details-toggle]')?.getAttribute('aria-expanded')).toBe('true')
    const fields = [...container.querySelectorAll('[data-field]')].map(f => f.getAttribute('data-field'))
    expect(fields).toEqual(['Key', 'App', 'Status', 'Review tier', 'Pull request', 'Reason', 'Updated'])
    expect(container.querySelector('[data-field="Review tier"]')?.textContent).toContain('full-review')
    expect(container.querySelector('[data-diagram-empty]')?.textContent).toBe('No design diagram yet')
    expect([...container.querySelectorAll('[data-phase]')].map(p => p.getAttribute('data-mark'))).toEqual(['done', 'done', 'pending', 'pending'])
    expect(container.querySelector('[data-question="1"]')?.textContent).toContain('Which chip order?')
    expect(container.textContent).toContain("factory answer GH-92 1 'Waiting first'")
    // No raw dump of facts.
    expect(container.querySelector('dl')).toBeNull()
    expect(container.textContent).not.toContain('origin')
  })

  it('shows the accept command when the wait kind is accept, and "No open questions"', () => {
    const accept = { ...data, run: { state: 'waiting', waitKind: 'accept' } }
    const { container } = render(<ItemDetailPanel item={{ ...item, wait: 'accept' }} detail={{ state: 'ok', data: accept }} explain={{ state: 'none' }} paused={false} now={NOW} onClose={() => {}} />)
    expect([...container.querySelectorAll('code')].map(c => c.textContent)).toContain('factory accept GH-92')
    expect(container.textContent).toContain('No open questions')
  })

  it('per-item status unreadable: keeps the row data and says unavailable', () => {
    const { container } = render(<ItemDetailPanel item={item} detail={{ state: 'unavailable' }} explain={{ state: 'unavailable' }} paused={false} now={NOW} onClose={() => {}} />)
    expect(container.querySelector('h2')?.textContent).toBe('Inbox home')
    expect(container.querySelector('[data-description]')?.textContent).toBe('Description unavailable')
    expect(container.querySelector('[data-timeline-unavailable]')?.textContent).toBe('Timeline unavailable')
    expect(container.querySelector('[data-questions-unavailable]')?.textContent).toBe('Questions unavailable')
    expect(container.querySelector('[data-diagram-empty]')?.textContent).toBe('Design diagram unavailable')
  })

  it('closes with the close button and with Escape', () => {
    const onClose = vi.fn()
    render(<ItemDetailPanel item={item} detail={{ state: 'loading' }} explain={{ state: 'loading' }} paused={false} now={NOW} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})
