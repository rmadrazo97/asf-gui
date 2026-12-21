// The "…" menu on an app card (MOCK-1): Set up deploy, when the config names the app's GitHub repo, and App settings.
// It sits beside the card's link, never inside it, and shows in the grid only. The menu is a Radix popover with menu
// roles: it takes focus on open, the arrow keys, Home and End move between items, and Escape or Tab closes it and
// focus returns to the button.
import { EllipsisIcon, RocketIcon, SettingsIcon } from 'lucide-react'
import { useRef, useState, type KeyboardEvent } from 'react'
import { repoParts } from '../../deploy/link.ts'
import { appHash } from '../../nav.ts'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover.tsx'
import './appMenu.css'

export function AppMenu({ app, name, repo, onDeploy }: {
  app: string; name: string; repo: string | null
  onDeploy: (app: string) => void
}) {
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  const items = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = items()
    const at = all.indexOf(document.activeElement as HTMLElement)
    const go = (i: number) => { e.preventDefault(); all[(i + all.length) % all.length]?.focus() }
    if (e.key === 'ArrowDown') go(at + 1)
    else if (e.key === 'ArrowUp') go(at - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(all.length - 1)
    else if (e.key === 'Tab') setOpen(false)
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className="acard-more" aria-label={`More for ${name}`} aria-haspopup="menu" data-app-menu={app}>
          <EllipsisIcon className="size-4" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="acard-menu" ref={menu} role="menu" aria-label={`${name} menu`} onKeyDown={onKey}
        onOpenAutoFocus={e => { e.preventDefault(); items()[0]?.focus() }}>
        {repoParts(repo) && (
          <button type="button" role="menuitem" tabIndex={-1} onClick={() => { setOpen(false); onDeploy(app) }} data-menu-item="deploy">
            <RocketIcon aria-hidden="true" />Set up deploy
          </button>
        )}
        <a role="menuitem" tabIndex={-1} href={appHash(app, 'settings')} onClick={() => setOpen(false)} data-menu-item="settings"
          onKeyDown={e => { if (e.key === ' ') { e.preventDefault(); e.currentTarget.click() } }}>
          <SettingsIcon aria-hidden="true" />App settings
        </a>
      </PopoverContent>
    </Popover>
  )
}
