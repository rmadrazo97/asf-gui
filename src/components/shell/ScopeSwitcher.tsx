import { CheckIcon, ChevronDownIcon, LayoutGridIcon, PlusIcon } from 'lucide-react'
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { AppCard } from '../../apps/model.ts'
import { useAppLabel } from '../../apps/label.ts'
import { appHash } from '../../nav.ts'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover.tsx'
import { AppSquare } from './NewRequestDialog.tsx'

/**
 * The sidebar's scope: All apps, or one app. The menu lists this factory and its apps, with a search and the way to
 * add one. It is portalled over the page, so the sidebar never clips it; arrow keys move between its entries.
 */
export function ScopeSwitcher({ apps, app, collapsed, tip, onPick }: {
  apps: readonly AppCard[]
  /** The app in scope; null: All apps. */
  app: AppCard | null
  collapsed: boolean
  /** The collapsed sidebar's tooltip for the trigger. */
  tip?: { props: object; el: ReactNode }
  /** Called when an entry is picked: the drawer closes with the menu. */
  onPick?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const labelOf = useAppLabel()
  const q = query.trim().toLowerCase()
  const shown = q ? apps.filter(a => a.id.toLowerCase().includes(q) || labelOf(a.id).toLowerCase().includes(q)) : apps
  const name = app ? labelOf(app.id) : 'All apps'

  const onOpenChange = (o: boolean) => { setOpen(o); if (!o) setQuery('') }
  /** ArrowDown and ArrowUp move between the search box and the menu's entries; Home and End go to the ends. */
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = [...(list.current?.querySelectorAll<HTMLElement>('input, a[href]') ?? [])]
    const at = all.indexOf(document.activeElement as HTMLElement)
    const go = (i: number) => { e.preventDefault(); all[(i + all.length) % all.length]?.focus() }
    if (e.key === 'ArrowDown') go(at + 1)
    else if (e.key === 'ArrowUp') go(at - 1)
    else if (e.key === 'Home' && at > 0) go(1)
    else if (e.key === 'End' && at > 0) go(all.length - 1)
  }
  const close = () => { onOpenChange(false); onPick?.() }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger className="sb-scope" aria-label={collapsed ? `Scope: ${name}. Switch app` : undefined} data-scope-trigger {...tip?.props}>
        {app ? <AppSquare app={app} size={26} /> : <span className="sb-ws" aria-hidden="true"><LayoutGridIcon /></span>}
        <span className="sb-lbl">{name}</span>
        <ChevronDownIcon className="sb-chev" aria-hidden="true" />
        {!open && tip?.el}
      </PopoverTrigger>
      <PopoverContent side={collapsed ? 'right' : 'bottom'} className="sb-menu" aria-label="Switch scope" data-scope-menu onKeyDown={onKey}>
        <div ref={list}>
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search apps…" aria-label="Search apps" data-scope-search />
          {!q && <>
            <div className="sb-menu-h">This factory</div>
            <a href="#apps" onClick={close} aria-current={app ? undefined : 'true'} data-scope="all">
              <span className="sb-ws" aria-hidden="true"><LayoutGridIcon /></span>All apps
              {!app && <CheckIcon className="sb-ck" aria-label="current" />}
            </a>
          </>}
          <div className="sb-menu-h">Apps</div>
          {shown.map(a => (
            <a key={a.id} href={appHash(a.id)} onClick={close} aria-current={a.id === app?.id ? 'true' : undefined} data-scope={a.id}>
              <AppSquare app={a} size={22} />{labelOf(a.id)}
              {a.id === app?.id ? <CheckIcon className="sb-ck" aria-label="current" />
                : a.counts.forYou ? <span className="sb-cnt" data-scope-needs>{a.counts.forYou} need you</span> : null}
            </a>
          ))}
          {!shown.length && <p className="sb-none">{apps.length ? 'No app matches.' : 'No apps yet.'}</p>}
          <hr />
          <a href="#apps/add" onClick={close} data-scope-add><PlusIcon aria-hidden="true" />Add app</a>
        </div>
      </PopoverContent>
    </Popover>
  )
}
