import { ChevronLeftIcon, RefreshCwIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toApps, type AppCard } from '../apps/model.ts'
import { syncFactory } from '../apps/sync.ts'
import { colorVars } from '../apps/view.ts'
import type { ConsoleData } from '../data.ts'
import type { Link } from '../live.ts'
import { useNow } from '../useNow.ts'
import { AddAppDialog } from './apps/AddAppDialog.tsx'
import { AppsBoard } from './apps/AppsBoard.tsx'
import { Home } from './Inbox.tsx'

type Fetch = (input: string, init?: RequestInit) => Promise<Response>

/** A short line at the bottom of the page that goes away by itself. */
function useToast(): [string | null, (text: string) => void] {
  const [text, setText] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  return [text, (t: string) => {
    clearTimeout(timer.current)
    setText(t)
    timer.current = setTimeout(() => setText(null), 3200)
  }]
}

/** Grey stand-ins for the cards while the first read is on its way: never sample data. */
function Skeleton() {
  return (
    <div className="apps-grid" aria-busy="true" aria-label="Loading apps" data-apps-loading>
      {[0, 1, 2].map(i => <div key={i} className="acard skel" aria-hidden="true"><div className="hero" /><div className="body"><div className="stats">{[0, 1, 2, 3].map(j => <div key={j} />)}</div></div></div>)}
    </div>
  )
}

/** One app, until it has its own pages: its requests, as on the Requests page, and the way back. */
function AppPage({ d, app, now }: { d: ConsoleData; app: AppCard; now?: number }) {
  const id = app.id
  const scoped = useMemo<ConsoleData>(() => ({
    ...d, app: id,
    items: d.items.filter(i => i.app === id),
    merged: d.merged?.filter(i => i.app === id) ?? null,
    needs: d.needs.filter(n => n.app === id),
  }), [d, id])
  return <>
    <div className="app-crumb" style={colorVars(app)} data-app-page={id}>
      <a href="#apps"><ChevronLeftIcon className="size-3.5" aria-hidden="true" />All apps</a>
      <span className="sep" aria-hidden="true">/</span>
      <span className="mini" aria-hidden="true" /><b>{id}</b>
      {app.repo && <span className="mono">{app.repo}</span>}
    </div>
    <Home d={scoped} now={now} loaded />
  </>
}

/**
 * The All apps page: every app of this factory as a card, as a grid or a graph of the context they share, and the way
 * to add one. Sync asks the factory to read its control repo now; everything else is a command to copy.
 */
export function AppsHome({ d, loaded, link, now: fixedNow, add = false, app = null, onAdd, fetcher }: {
  d: ConsoleData; loaded: boolean; link: Link; now?: number
  /** `#apps/add`: the add-an-app dialog is open. */
  add?: boolean
  /** `#apps/<name>`: one app. */
  app?: string | null
  /** Opens (true) or closes (false) the add-an-app dialog by its hash. */
  onAdd?: (open: boolean) => void
  fetcher?: Fetch
}) {
  const now = useNow(fixedNow)
  const apps = useMemo(() => toApps(d, now), [d, now])
  const [toast, say] = useToast()
  const [syncing, setSyncing] = useState(false)
  const sync = async () => {
    setSyncing(true)
    const r = await syncFactory(fetcher ?? ((input, init) => fetch(input, init)))
    setSyncing(false)
    say(r.text)
  }

  const opened = app && loaded ? apps.find(a => a.id === app) ?? null : null
  if (opened) return <AppPage d={d} app={opened} now={fixedNow} />

  const count = apps.length
  return <>
    <div className="head">
      <div>
        <h1>All apps</h1>
        <p className="lede">{!loaded ? 'Live data from the factory.' : `${count} ${count === 1 ? 'app' : 'apps'} on this factory. Open one to work in it.`}</p>
      </div>
      <button type="button" className="btn btn-sync" onClick={sync} disabled={syncing} data-sync="page"
        title="Ask the factory to read its control repo now (factory config --refresh)">
        <RefreshCwIcon className="size-3.5" aria-hidden="true" />{syncing ? 'Syncing…' : 'Sync'}
      </button>
    </div>
    {app && loaded && <div className="card card-b sub" data-no-app={app}>No app named <span className="mono">{app}</span> on this factory. <a href="#apps">See all apps</a>.</div>}
    {!loaded
      ? link === 'offline' ? <div className="card card-b sub" data-not-loaded="offline">Nothing to show: the factory can&apos;t be reached.</div> : <Skeleton />
      : <AppsBoard apps={apps} now={now} slots={d.dailyRuns !== '—' ? `${d.dailyRuns} runs` : null} onAdd={() => onAdd?.(true)} />}
    <AddAppDialog open={add} onOpenChange={o => onAdd?.(o)} apps={apps} onSync={sync} syncing={syncing} />
    {toast && <div className="toast" role="status" data-toast>{toast}</div>}
  </>
}
