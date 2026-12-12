// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { THEME_KEY } from '../theme.ts'
import { ThemeMenu } from './ThemeMenu.tsx'

const html = document.documentElement
let dark = false
let listeners: Set<() => void>

beforeEach(() => {
  localStorage.clear()
  delete html.dataset.theme
  delete html.dataset.themeChoice
  dark = false
  listeners = new Set()
  vi.stubGlobal('matchMedia', () => ({
    get matches() { return dark },
    addEventListener: (_: string, f: () => void) => { listeners.add(f) },
    removeEventListener: (_: string, f: () => void) => { listeners.delete(f) },
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const trigger = () => screen.getByRole('button', { name: /^Theme: / })
const items = () => screen.getAllByRole('menuitemradio')

describe('ThemeMenu', () => {
  it('the trigger names the current theme and shows an icon and a visible label', () => {
    render(<ThemeMenu />)
    const t = trigger()
    expect(t.getAttribute('aria-label')).toBe('Theme: System')
    expect(t.getAttribute('aria-haspopup')).toBe('menu')
    expect(t.getAttribute('aria-expanded')).toBe('false')
    expect(t.textContent).toBe('System')
    expect(t.querySelector('svg')).toBeTruthy()
    expect(html.dataset.theme).toBe('light')
    expect(html.dataset.themeChoice).toBe('system')
  })

  it('opens a menu of Light, Dark and System, each with an icon and a label', () => {
    render(<ThemeMenu />)
    fireEvent.click(trigger())
    expect(screen.getByRole('menu', { name: 'Theme' })).toBeTruthy()
    expect(items().map(i => i.textContent)).toEqual(['Light', 'Dark', 'System'])
    for (const i of items()) expect(i.querySelector('svg[aria-hidden="true"]')).toBeTruthy()
    expect(items().map(i => i.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true'])
  })

  it('picking a theme applies it at once, stores it and moves aria-checked', () => {
    render(<ThemeMenu />)
    fireEvent.click(trigger())
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Dark' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
    expect(html.dataset.theme).toBe('dark')
    expect(trigger().getAttribute('aria-label')).toBe('Theme: Dark')
    fireEvent.click(trigger())
    expect(items().map(i => i.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false'])
  })

  it('reads the stored choice on load (persists across reloads)', () => {
    localStorage.setItem(THEME_KEY, 'light')
    dark = true
    render(<ThemeMenu />)
    expect(trigger().getAttribute('aria-label')).toBe('Theme: Light')
    expect(html.dataset.theme).toBe('light')
  })

  it('keyboard: Enter opens on the checked item, arrows move, Enter picks, focus returns', () => {
    render(<ThemeMenu />)
    const t = trigger()
    t.focus()
    fireEvent.keyDown(t, { key: 'Enter' })
    expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'System' }))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Light' }))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Dark' }))
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')
    expect(document.activeElement).toBe(trigger())
  })

  it('keyboard: Space opens, ArrowUp wraps, Escape closes without picking and returns focus', () => {
    render(<ThemeMenu />)
    fireEvent.keyDown(trigger(), { key: ' ' })
    expect(screen.getByRole('menu')).toBeTruthy()
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Dark' }))
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(trigger())
    expect(localStorage.getItem(THEME_KEY)).toBeNull()
  })

  it('a click outside closes the menu', () => {
    render(<><ThemeMenu /><p>outside</p></>)
    fireEvent.click(trigger())
    fireEvent.mouseDown(screen.getByText('outside'))
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('System follows OS changes; Light stops following', () => {
    render(<ThemeMenu />)
    expect(html.dataset.theme).toBe('light')
    act(() => { dark = true; for (const f of [...listeners]) f() })
    expect(html.dataset.theme).toBe('dark')
    fireEvent.click(trigger())
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Light' }))
    expect(listeners.size).toBe(0)
    expect(html.dataset.theme).toBe('light')
  })
})
