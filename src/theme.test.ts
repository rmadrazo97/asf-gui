// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyTheme, DARK_QUERY, followTheme, readTheme, resolveTheme, saveTheme, THEME_KEY, type ThemeChoice } from './theme.ts'

/** A stubbed matchMedia whose dark preference can be flipped, firing `change`. */
function stubDarkQuery(dark: boolean) {
  const listeners = new Set<() => void>()
  const mq = {
    media: DARK_QUERY,
    get matches() { return dark },
    addEventListener: (_: string, f: () => void) => { listeners.add(f) },
    removeEventListener: (_: string, f: () => void) => { listeners.delete(f) },
  }
  vi.stubGlobal('matchMedia', (q: string) => {
    expect(q).toBe(DARK_QUERY)
    return mq
  })
  return {
    listeners,
    set(next: boolean) { dark = next; for (const f of [...listeners]) f() },
  }
}

const html = document.documentElement

beforeEach(() => { localStorage.clear(); delete html.dataset.theme; delete html.dataset.themeChoice })
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('readTheme and saveTheme', () => {
  it('defaults to system and ignores unknown values', () => {
    expect(readTheme()).toBe('system')
    localStorage.setItem(THEME_KEY, 'sepia')
    expect(readTheme()).toBe('system')
    localStorage.setItem(THEME_KEY, '')
    expect(readTheme()).toBe('system')
  })

  it('round-trips every choice under the asf-console.theme key', () => {
    expect(THEME_KEY).toBe('asf-console.theme')
    for (const c of ['light', 'dark', 'system'] as const) {
      saveTheme(c)
      expect(localStorage.getItem('asf-console.theme')).toBe(c)
      expect(readTheme()).toBe(c)
    }
  })

  it('blocked storage reads as system and a failed write does not throw', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    expect(readTheme()).toBe('system')
    expect(() => saveTheme('dark')).not.toThrow()
  })
})

describe('resolveTheme', () => {
  it.each([
    ['light', false, 'light'], ['light', true, 'light'],
    ['dark', false, 'dark'], ['dark', true, 'dark'],
    ['system', false, 'light'], ['system', true, 'dark'],
  ] as const)('%s with prefersDark=%s is %s', (choice, dark, want) => {
    expect(resolveTheme(choice, dark)).toBe(want)
  })
})

describe('applyTheme and System mode', () => {
  it('sets data-theme to the resolved theme and data-theme-choice to the choice', () => {
    stubDarkQuery(true)
    applyTheme('system')
    expect(html.dataset.theme).toBe('dark')
    expect(html.dataset.themeChoice).toBe('system')
    applyTheme('light')
    expect(html.dataset.theme).toBe('light')
    expect(html.dataset.themeChoice).toBe('light')
  })

  it('with System chosen, an OS change flips data-theme; cleanup removes the listener', () => {
    const os = stubDarkQuery(false)
    const stop = followTheme('system')
    expect(html.dataset.theme).toBe('light')
    os.set(true)
    expect(html.dataset.theme).toBe('dark')
    os.set(false)
    expect(html.dataset.theme).toBe('light')
    stop()
    expect(os.listeners.size).toBe(0)
  })

  it('with Light chosen, an OS change does nothing', () => {
    const os = stubDarkQuery(false)
    const stop = followTheme('light')
    expect(os.listeners.size).toBe(0)
    os.set(true)
    expect(html.dataset.theme).toBe('light')
    stop()
  })
})

describe('pre-paint script in index.html', () => {
  const load = async () => {
    const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync(p: string, enc: 'utf8'): string }
    // Vitest runs from the app root; jsdom gives import.meta.url a non-file scheme.
    return fs.readFileSync('index.html', 'utf8')
  }

  it('is an inline script in <head>, before any stylesheet or module script', async () => {
    const page = await load()
    const head = page.slice(page.indexOf('<head>'), page.indexOf('</head>'))
    const inline = head.search(/<script>/)
    expect(inline).toBeGreaterThan(-1)
    const firstStyle = page.search(/<link[^>]*rel="stylesheet"/)
    const firstModule = page.search(/<script[^>]*type="module"/)
    expect(firstStyle).toBeGreaterThan(-1)
    expect(firstModule).toBeGreaterThan(-1)
    const at = page.indexOf('<head>') + inline
    expect(at).toBeLessThan(firstStyle)
    expect(at).toBeLessThan(firstModule)
  })

  it('uses the same key and rules as src/theme.ts for every stored value', async () => {
    const page = await load()
    const src = /<head>[\s\S]*?<script>([\s\S]*?)<\/script>/.exec(page)?.[1]
    expect(src).toBeTruthy()
    expect(src).toContain(`'${THEME_KEY}'`)
    expect(src).toContain(`'${DARK_QUERY}'`)
    const stored: (string | null)[] = ['light', 'dark', 'system', null, 'bogus']
    for (const value of stored) {
      for (const dark of [false, true]) {
        const el = { dataset: {} as Record<string, string> }
        const storage = { getItem: (k: string) => (k === THEME_KEY ? value : null) }
        const mm = (q: string) => ({ matches: q === DARK_QUERY && dark })
        new Function('localStorage', 'matchMedia', 'document', src!)(storage, mm, { documentElement: el })
        const choice: ThemeChoice = value === 'light' || value === 'dark' ? value : 'system'
        expect(el.dataset).toEqual({ theme: resolveTheme(choice, dark), themeChoice: choice })
      }
    }
  })

  it('falls back to System when storage is blocked', async () => {
    const page = await load()
    const src = /<head>[\s\S]*?<script>([\s\S]*?)<\/script>/.exec(page)![1]
    const el = { dataset: {} as Record<string, string> }
    const storage = { getItem: () => { throw new Error('blocked') } }
    new Function('localStorage', 'matchMedia', 'document', src)(storage, () => ({ matches: true }), { documentElement: el })
    expect(el.dataset).toEqual({ theme: 'dark', themeChoice: 'system' })
  })
})
