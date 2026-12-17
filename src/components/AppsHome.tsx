import { useMemo } from 'react'
import { toApps } from '../apps/model.ts'
import { useSync } from '../apps/useSync.ts'
import type { ConsoleData } from '../data.ts'
import type { Link } from '../live.ts'
import { useNow } from '../useNow.ts'
import { AddAppDialog } from './apps/AddAppDialog.tsx'
import { AppsBoard } from './apps/AppsBoard.tsx'

type Fetch = (input: string, init?: RequestInit) => Promise<Response>

/** Grey stand-ins for the cards while the first read is on its way: never sample data. */
function Skeleton() {
  return (
    <div className="apps-grid" aria-busy="true" aria-label="Loading apps" data-apps-loading>
      {[0, 1, 2].map(i => <div key={i} className="acard skel" aria-hidden="true"><div className="hero" /><div className="body"><div className="stats">{[0, 1, 2, 3].map(j => <div key={j} />)}</div></div></div>)}
    </div>
  )
}

/**
 * The All apps page: every app of this factory as a card, as a grid or a graph of the context they share, and the way
 * to add one. The header's Sync asks the factory to read its control repo now; everything else is a command to copy.
 */
export function AppsHome({ d, loaded, link, now: fixedNow, add = false, onAdd, fetcher, sync: shared }: {
  d: ConsoleData; loaded: boolean; link: Link; now?: number
  /** `#apps/add`: the add-an-app dialog is open. */
  add?: boolean
  /** Opens (true) or closes (false) the add-an-app dialog by its hash. */
  onAdd?: (open: boolean) => void
  fetcher?: Fetch
  /** The console's sync, shared with the header; the page's own when it is shown alone. */
  sync?: { sync: () => void; syncing: boolean }
}) {
  const now = useNow(fixedNow)
  const apps = useMemo(() => toApps(d, now), [d, now])
  const own = useSync(fetcher)
  const { sync, syncing } = shared ?? own

  const count = apps.length
  return <>
    <div className="head">
      <div>
        <h1 className="title-hello">All apps</h1>
        <p className="lede">{!loaded ? 'Live data from the factory.' : `${count} ${count === 1 ? 'app' : 'apps'} on this factory. Open one to work in it.`}</p>
      </div>
    </div>
    {!loaded
      ? link === 'offline' ? <div className="card card-b sub" data-not-loaded="offline">Nothing to show: the factory can&apos;t be reached.</div> : <Skeleton />
      : <AppsBoard apps={apps} now={now} slots={d.dailyRuns !== '—' ? `${d.dailyRuns} runs` : null} onAdd={() => onAdd?.(true)} />}
    <AddAppDialog open={add} onOpenChange={o => onAdd?.(o)} apps={apps} onSync={sync} syncing={syncing} />
    {!shared && own.toast && <div className="toast" role="status" data-toast>{own.toast}</div>}
  </>
}
