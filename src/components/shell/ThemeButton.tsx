import { MoonIcon, SunIcon } from 'lucide-react'
import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { DARK_QUERY, followTheme, readTheme, saveTheme, type Theme, type ThemeChoice } from '../../theme.ts'

function darkQuery(): MediaQueryList | null {
  try { return typeof matchMedia === 'function' ? matchMedia(DARK_QUERY) : null } catch { return null }
}

/**
 * One button that switches between light and dark. Until it is pressed the console follows the system setting
 * (a stored System choice, or none); a press stores the other theme.
 */
export function ThemeButton({ tip, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { tip?: ReactNode }) {
  const [choice, setChoice] = useState<ThemeChoice>(readTheme)
  const [systemDark, setSystemDark] = useState(() => darkQuery()?.matches ?? false)
  useEffect(() => followTheme(choice), [choice])
  // The icon follows the system setting too while the choice does.
  useEffect(() => {
    const mq = darkQuery()
    if (!mq) return
    const on = () => setSystemDark(mq.matches)
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])
  const shown: Theme = choice === 'system' ? (systemDark ? 'dark' : 'light') : choice
  const next: Theme = shown === 'dark' ? 'light' : 'dark'
  const toggle = () => { saveTheme(next); setChoice(next) }
  return (
    <button type="button" className="sb-icon sb-theme" onClick={toggle} aria-label={`Switch to ${next} theme`} data-theme-button={shown} {...props}>
      {shown === 'dark' ? <MoonIcon aria-hidden="true" /> : <SunIcon aria-hidden="true" />}
      {tip}
    </button>
  )
}
