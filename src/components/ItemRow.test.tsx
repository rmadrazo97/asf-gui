// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ItemRow } from './ItemRow.tsx'

afterEach(cleanup)
const NOW = Date.parse('2026-12-04T14:00:00Z')

describe('ItemRow', () => {
  it('shows title, state sentence, app badge and relative time, and opens on click', () => {
    const onOpen = vi.fn()
    render(<ItemRow itemKey="GH-17" title="Map the API layer" sentence="In review: PR #42" app="asf-gui"
      updatedAt="2026-12-04T13:40:00Z" now={NOW} selected={false} onOpen={onOpen} />)
    const b = screen.getByRole('button')
    expect(b.querySelector('[data-sentence]')?.textContent).toBe('In review: PR #42')
    expect(b.querySelector('[data-app]')?.textContent).toBe('asf-gui')
    expect(b.querySelector('[data-time]')?.textContent).toBe('20 min ago')
    expect(b.textContent).toContain('Map the API layer')
    fireEvent.click(b)
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('falls back to the key without a title, and is a native button (Enter opens it)', () => {
    render(<ItemRow itemKey="GH-8" title="(no title)" sentence="Run failed and needs your attention" app={null}
      updatedAt={null} now={NOW} fallbackTime="5 h ago" selected onOpen={() => {}} />)
    const b = screen.getByRole('button')
    expect(b.tagName).toBe('BUTTON')
    expect(b.getAttribute('type')).toBe('button')
    expect(b.textContent).toContain('GH-8')
    expect(b.querySelector('[data-time]')?.textContent).toBe('5 h ago')
    expect(b.getAttribute('aria-current')).toBe('true')
  })
})
