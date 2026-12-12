/* Theme choice: Light, Dark or System, kept in localStorage.
   The inline pre-paint script in index.html applies the same key and rules before the first paint;
   src/theme.test.ts checks that the two agree. */

export type ThemeChoice = 'light' | 'dark' | 'system'
export type Theme = 'light' | 'dark'

export const THEME_KEY = 'asf-console.theme'
export const DARK_QUERY = '(prefers-color-scheme: dark)'
export const THEME_CHOICES: readonly ThemeChoice[] = ['light', 'dark', 'system']

const isChoice = (v: unknown): v is ThemeChoice => v === 'light' || v === 'dark' || v === 'system'

/** The stored choice; missing, unknown or blocked storage reads as System. */
export function readTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_KEY)
    return isChoice(v) ? v : 'system'
  } catch {
    return 'system'
  }
}

/** Stores the choice; a failed write is ignored, so the in-memory choice stays. */
export function saveTheme(choice: ThemeChoice): void {
  try {
    localStorage.setItem(THEME_KEY, choice)
  } catch {
    // Blocked storage: keep the choice for this page only.
  }
}

export function resolveTheme(choice: ThemeChoice, prefersDark: boolean): Theme {
  return choice === 'system' ? (prefersDark ? 'dark' : 'light') : choice
}

function darkQuery(): MediaQueryList | null {
  try {
    return typeof matchMedia === 'function' ? matchMedia(DARK_QUERY) : null
  } catch {
    return null
  }
}

/** Sets data-theme (resolved) and data-theme-choice on <html>. */
export function applyTheme(choice: ThemeChoice): Theme {
  const theme = resolveTheme(choice, darkQuery()?.matches ?? false)
  const r = document.documentElement
  r.dataset.theme = theme
  r.dataset.themeChoice = choice
  return theme
}

/** Applies the choice and, while it is System, re-applies it when the OS setting changes.
    Returns the cleanup that removes the listener. */
export function followTheme(choice: ThemeChoice): () => void {
  applyTheme(choice)
  const mq = choice === 'system' ? darkQuery() : null
  if (!mq) return () => {}
  const onChange = () => { applyTheme('system') }
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}
