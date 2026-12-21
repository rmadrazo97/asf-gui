// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { AsfLogo } from './AsfLogo.tsx'

afterEach(cleanup)

describe('AsfLogo', () => {
  it('gives each copy its own gradient, used by its own path', () => {
    const { container } = render(<><AsfLogo /><AsfLogo size={20} /></>)
    const ids = [...container.querySelectorAll('linearGradient')].map(g => g.id)
    expect(ids).toHaveLength(2)
    expect(new Set(ids).size).toBe(2)
    container.querySelectorAll('svg').forEach((svg, i) => expect(svg.querySelector('path')?.getAttribute('fill')).toBe(`url(#${ids[i]})`))
  })

  it('is decoration without a title and a named image with one; its dark parts follow the text colour', () => {
    const { container } = render(<><AsfLogo /><AsfLogo title="Factory" /></>)
    const [plain, named] = container.querySelectorAll('svg')
    expect(plain.getAttribute('aria-hidden')).toBe('true')
    expect(plain.getAttribute('role')).toBeNull()
    expect(named.getAttribute('role')).toBe('img')
    expect(named.getAttribute('aria-label')).toBe('Factory')
    expect(named.getAttribute('aria-hidden')).toBeNull()
    expect(plain.querySelector('circle')?.getAttribute('fill')).toBe('currentColor')
    expect([...plain.querySelectorAll('stop')].at(-1)?.getAttribute('stop-color')).toBe('currentColor')
    expect(plain.querySelector('text')).toBeNull()
  })
})
