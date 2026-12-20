// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ScreenBoundary } from './ScreenBoundary.tsx'

afterEach(cleanup)

function Boom(): never { throw new Error('boom') }

it('a screen that throws shows a contained error state, not a blank console', () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  const { container } = render(<div><nav>nav</nav><ScreenBoundary what="The pipeline"><Boom /></ScreenBoundary></div>)
  expect(container.querySelector('nav')?.textContent).toBe('nav')
  expect(container.querySelector('[data-screen-error="The pipeline"]')?.textContent).toContain('The pipeline could not be shown')
  quiet.mockRestore()
})

it('a screen that renders is left alone', () => {
  const { container } = render(<ScreenBoundary what="The pipeline"><p>fine</p></ScreenBoundary>)
  expect(container.textContent).toBe('fine')
})
