// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { BriefQuestionCard, QuestionCard } from './QuestionCard.tsx'

afterEach(cleanup)

describe('QuestionCard', () => {
  it('shows the recommended answer, its `N --recommended` part and the own-answer pattern, never the text in a command', () => {
    const { container } = render(<QuestionCard itemKey="GH-92" n={2} text="Which port?" recommended="Use 7461, it's the default" />)
    expect(container.textContent).toContain('Q2.')
    expect(container.querySelector('[data-recommended]')?.textContent).toBe('Recommended')
    expect(container.querySelector('[data-recommended-answer]')?.textContent).toContain("Use 7461, it's the default")
    expect([...container.querySelectorAll('code')].map(c => c.textContent)).toEqual(['2 --recommended', 'factory answer GH-92 2 "<your answer>"'])
    expect(container.querySelector('[data-custom]')?.textContent).toContain('All questions go in one command')
  })

  it('says when there is no recommended answer', () => {
    const { container } = render(<QuestionCard itemKey="GH-92" n={1} text="Ship it?" recommended="" />)
    expect(container.textContent).toContain('No recommended answer.')
  })
})

describe('BriefQuestionCard', () => {
  it('shows the question and its suggested answer', () => {
    const { container } = render(<BriefQuestionCard n={1} text="Wait for GH-92?" suggested="Yes" />)
    expect(container.querySelector('[data-suggested]')?.textContent).toContain('Yes')
    cleanup()
    expect(render(<BriefQuestionCard n={1} text="Name?" suggested={null} />).container.textContent).toContain('No suggested answer.')
  })
})
