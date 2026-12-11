// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { QuestionCard } from './QuestionCard.tsx'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('QuestionCard', () => {
  it('numbers the answers, marks the recommended one and shows each exact command', () => {
    const { container } = render(<QuestionCard itemKey="GH-92" n={2} text="Which port?" answers={[
      { text: "Use 7461, it's the default", recommended: true }, { text: 'Pick a free one', recommended: false },
    ]} />)
    expect(container.textContent).toContain('Q2.')
    const answers = [...container.querySelectorAll('[data-answer]')]
    expect(answers.map(a => a.getAttribute('data-answer'))).toEqual(['1', '2'])
    expect(answers[0].textContent).toContain('1.')
    expect(answers[1].textContent).toContain('2.')
    expect(container.querySelectorAll('[data-recommended]')).toHaveLength(1)
    expect(answers[0].querySelector('[data-recommended]')?.textContent).toBe('Recommended')
    const codes = [...container.querySelectorAll('code')].map(c => c.textContent)
    expect(codes).toEqual(["factory answer GH-92 2 'Use 7461, it'\\''s the default'", "factory answer GH-92 2 'Pick a free one'"])
  })

  it('Copy copies the exact command', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    render(<QuestionCard itemKey="GH-92" n={1} text="Ship it?" answers={[{ text: 'yes', recommended: true }]} />)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Copy/ })) })
    expect(writeText).toHaveBeenCalledWith("factory answer GH-92 1 'yes'")
    expect(screen.getByRole('button', { name: /^Copy/ }).textContent).toBe('Copied')
  })
})
