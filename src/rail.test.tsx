// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Console } from './App.tsx'
import { SAMPLE } from './data.ts'
import { RAIL_KEY } from './rail.ts'

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); localStorage.clear() })

const mount = () => render(<Console view="home" d={SAMPLE} link="offline" ageMs={null} />)
const shell = (c: HTMLElement) => c.querySelector('.shell')!
const toggle = (c: HTMLElement) => c.querySelector<HTMLButtonElement>('button.rail-toggle')!

describe('collapsible rail', () => {
  it('defaults to expanded', () => {
    const { container } = mount()
    expect(shell(container).getAttribute('data-rail')).toBe('expanded')
    expect(toggle(container).getAttribute('aria-label')).toBe('Collapse sidebar')
    expect(toggle(container).getAttribute('aria-expanded')).toBe('true')
    expect(localStorage.getItem(RAIL_KEY)).toBeNull()
  })

  it('the toggle flips data-rail and aria-label, and writes asf-console.rail', () => {
    const { container } = mount()
    fireEvent.click(toggle(container))
    expect(shell(container).getAttribute('data-rail')).toBe('collapsed')
    expect(toggle(container).getAttribute('aria-label')).toBe('Expand sidebar')
    expect(toggle(container).getAttribute('aria-expanded')).toBe('false')
    expect(localStorage.getItem(RAIL_KEY)).toBe('collapsed')
    fireEvent.click(toggle(container))
    expect(shell(container).getAttribute('data-rail')).toBe('expanded')
    expect(toggle(container).getAttribute('aria-label')).toBe('Collapse sidebar')
    expect(localStorage.getItem(RAIL_KEY)).toBe('expanded')
  })

  it('a remount reads the saved state back', () => {
    const first = mount()
    fireEvent.click(toggle(first.container))
    first.unmount()
    const { container } = mount()
    expect(shell(container).getAttribute('data-rail')).toBe('collapsed')
    expect(toggle(container).getAttribute('aria-label')).toBe('Expand sidebar')
  })

  it('Ctrl+B and Meta+B toggle the rail', () => {
    const { container } = mount()
    let ev = new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true, cancelable: true })
    act(() => { window.dispatchEvent(ev) })
    expect(ev.defaultPrevented).toBe(true)
    expect(shell(container).getAttribute('data-rail')).toBe('collapsed')
    expect(localStorage.getItem(RAIL_KEY)).toBe('collapsed')
    ev = new KeyboardEvent('keydown', { key: 'b', metaKey: true, bubbles: true, cancelable: true })
    act(() => { window.dispatchEvent(ev) })
    expect(ev.defaultPrevented).toBe(true)
    expect(shell(container).getAttribute('data-rail')).toBe('expanded')
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true })) })
    expect(shell(container).getAttribute('data-rail')).toBe('expanded')
  })

  it('holding the shortcut toggles once: repeated keydowns are ignored', () => {
    const { container } = mount()
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true, cancelable: true })) })
    expect(shell(container).getAttribute('data-rail')).toBe('collapsed')
    for (let i = 0; i < 5; i++) {
      const ev = new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, repeat: true, bubbles: true, cancelable: true })
      act(() => { window.dispatchEvent(ev) })
      expect(ev.defaultPrevented).toBe(true)
    }
    expect(shell(container).getAttribute('data-rail')).toBe('collapsed')
    expect(localStorage.getItem(RAIL_KEY)).toBe('collapsed')
  })

  it('B pressed while an input has focus does not toggle it', () => {
    const { container } = mount()
    const input = container.querySelector('input')!
    expect(input).toBeTruthy()
    input.focus()
    const ev = new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true, cancelable: true })
    act(() => { input.dispatchEvent(ev) })
    expect(ev.defaultPrevented).toBe(false)
    expect(shell(container).getAttribute('data-rail')).toBe('expanded')
    expect(localStorage.getItem(RAIL_KEY)).toBeNull()
  })
})
