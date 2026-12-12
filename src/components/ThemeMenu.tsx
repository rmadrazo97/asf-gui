import { MonitorIcon, MoonIcon, SunIcon, type LucideIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { followTheme, readTheme, saveTheme, THEME_CHOICES, type ThemeChoice } from '../theme.ts'

/* Icon strokes are a token (the console's markup carries no raw colours); CSS then sets them to the label colour. */
const ICON = { 'aria-hidden': true, color: 'var(--muted)' } as const

const OPTIONS: Record<ThemeChoice, { label: string; Icon: LucideIcon }> = {
  light: { label: 'Light', Icon: SunIcon },
  dark: { label: 'Dark', Icon: MoonIcon },
  system: { label: 'System', Icon: MonitorIcon },
}

/** Theme menu in the rail footer: Light, Dark or System, stored and applied at once. */
export function ThemeMenu({ onOpenChange }: { onOpenChange?: (open: boolean) => void } = {}) {
  const [choice, setChoice] = useState<ThemeChoice>(readTheme)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const wrap = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const items = useRef<(HTMLButtonElement | null)[]>([])
  const menuId = useId()

  useEffect(() => followTheme(choice), [choice])
  useEffect(() => { onOpenChange?.(open) }, [open, onOpenChange])

  useEffect(() => {
    if (!open) return
    items.current[active]?.focus()
  }, [open, active])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const openAt = (i: number) => { setActive(i); setOpen(true) }
  const close = () => { setOpen(false); trigger.current?.focus() }
  const pick = (c: ThemeChoice) => {
    setChoice(c)
    saveTheme(c)
    close()
  }

  const onTriggerKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const current = THEME_CHOICES.indexOf(choice)
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); openAt(current) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); openAt(THEME_CHOICES.length - 1) }
  }
  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const n = THEME_CHOICES.length
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => (i + 1) % n) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => (i - 1 + n) % n) }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0) }
    else if (e.key === 'End') { e.preventDefault(); setActive(n - 1) }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(THEME_CHOICES[active]) }
    else if (e.key === 'Escape') { e.preventDefault(); close() }
    else if (e.key === 'Tab') setOpen(false)
  }

  const { label, Icon } = OPTIONS[choice]
  return <div className="theme-menu" ref={wrap} data-theme-menu>
    <button ref={trigger} type="button" className="theme-trigger" aria-label={`Theme: ${label}`}
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
      onClick={() => (open ? setOpen(false) : openAt(THEME_CHOICES.indexOf(choice)))} onKeyDown={onTriggerKey}>
      <Icon {...ICON} /><span className="lbl">{label}</span>
    </button>
    {open && <div id={menuId} className="theme-list" role="menu" aria-label="Theme" onKeyDown={onMenuKey}>
      {THEME_CHOICES.map((c, i) => {
        const o = OPTIONS[c]
        return <button key={c} ref={el => { items.current[i] = el }} type="button" role="menuitemradio"
          aria-checked={c === choice} tabIndex={i === active ? 0 : -1} data-theme-option={c}
          onClick={() => pick(c)} onMouseEnter={() => setActive(i)}>
          <o.Icon {...ICON} /><span>{o.label}</span>
        </button>
      })}
    </div>}
  </div>
}
