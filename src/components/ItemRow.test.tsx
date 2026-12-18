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

  it('owns its button reset and uses the surface, hover and selected tokens', () => {
    const { rerender } = render(<ItemRow itemKey="GH-17" title="Map the API layer" sentence="In review" app="asf-gui"
      updatedAt={null} now={NOW} selected={false} onOpen={() => {}} />)
    const rest = screen.getByRole('button')
    const cls = rest.className.split(/\s+/)
    for (const c of ['bg-card', 'hover:bg-muted', 'border-0', 'border-b', 'border-border', 'text-inherit', '[font:inherit]']) expect(cls).toContain(c)
    expect(cls).not.toContain('bg-accent')
    expect(rest.getAttribute('aria-current')).toBeNull()
    expect(rest.querySelector('[data-time]')?.classList.contains('text-faint')).toBe(true)
    rerender(<ItemRow itemKey="GH-17" title="Map the API layer" sentence="In review" app="asf-gui"
      updatedAt={null} now={NOW} selected onOpen={() => {}} />)
    const sel = screen.getByRole('button')
    expect(sel.className.split(/\s+/)).toContain('bg-accent')
    expect(sel.className.split(/\s+/)).not.toContain('bg-card')
    expect(sel.getAttribute('aria-current')).toBe('true')
  })

  it('wraps its tags, app and time under the title when the row is narrow, so the title keeps the full width', () => {
    render(<ItemRow itemKey="GH-17" title="Map the API layer" sentence="In review" app="asf-gui"
      updatedAt={null} now={NOW} selected={false} onOpen={() => {}} tags={<span className="tag">GH-17</span>} />)
    const b = screen.getByRole('button')
    const cls = b.className.split(/\s+/)
    for (const c of ['@container', 'flex-wrap']) expect(cls).toContain(c)
    // Below the container's 36rem the title line is a full row of its own; the time moves to the right of the second.
    expect(b.querySelector('[data-head]')?.classList.contains('@max-xl:basis-full')).toBe(true)
    expect(b.querySelector('[data-time]')?.classList.contains('@max-xl:ml-auto')).toBe(true)
  })
})
