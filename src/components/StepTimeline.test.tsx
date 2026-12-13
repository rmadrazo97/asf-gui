// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { StepTimeline } from './StepTimeline.tsx'

afterEach(cleanup)

describe('StepTimeline', () => {
  it('renders the four phases in order with marks and durations', () => {
    const { container } = render(<StepTimeline phases={[
      { name: 'Triage', mark: 'done', duration: '40 s' }, { name: 'Plan', mark: 'notrun', duration: '' },
      { name: 'Build', mark: 'running', duration: '11 min' }, { name: 'Review', mark: 'notrun', duration: '' },
    ]} />)
    const items = [...container.querySelectorAll('[data-phase]')]
    expect(items.map(li => li.getAttribute('data-phase'))).toEqual(['Triage', 'Plan', 'Build', 'Review'])
    expect(items.map(li => li.getAttribute('data-mark'))).toEqual(['done', 'notrun', 'running', 'notrun'])
    expect(items[0].textContent).toContain('40 s')
    expect(items[1].textContent).toContain('not run')
    expect(items[2].textContent).toContain('11 min')
    expect(screen.getByRole('img', { name: 'done' })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'running' })).toBeTruthy()
  })

  it('puts two phases in a row, and four only where the timeline itself is wide enough', () => {
    render(<StepTimeline phases={[{ name: 'Triage', mark: 'done', duration: '40 s' }]} />)
    const list = screen.getByRole('list', { name: 'Steps' })
    expect([...list.classList].filter(c => c.includes('grid-cols'))).toEqual(['grid-cols-2', '@min-[400px]:grid-cols-4'])
    expect(list.parentElement?.className).toBe('@container')
  })

  it('shows a failed mark, and an unavailable line without a timeline', () => {
    render(<StepTimeline phases={[{ name: 'Triage', mark: 'failed', duration: '1 min' }]} />)
    expect(screen.getByRole('img', { name: 'failed' })).toBeTruthy()
    cleanup()
    const { container } = render(<StepTimeline phases={null} />)
    expect(container.textContent).toBe('Timeline unavailable')
  })
})
