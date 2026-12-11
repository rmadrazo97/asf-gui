// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StatusChip } from './StatusChip.tsx'

afterEach(cleanup)

describe('StatusChip', () => {
  it('shows label and count as a toggle button and calls onSelect on click', () => {
    const onSelect = vi.fn()
    const { rerender } = render(<StatusChip label="Waiting on you" count={3} selected={false} onSelect={onSelect} />)
    const b = screen.getByRole('button', { name: /Waiting on you/ })
    expect(b.textContent).toBe('Waiting on you3')
    expect(b.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(b)
    expect(onSelect).toHaveBeenCalledTimes(1)
    rerender(<StatusChip label="Waiting on you" count={3} selected onSelect={onSelect} />)
    expect(screen.getByRole('button').getAttribute('aria-pressed')).toBe('true')
  })
})
