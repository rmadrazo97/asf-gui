// The header's Sync button and the add-an-app dialog's Sync now share one sync and one toast.
import { useCallback, useEffect, useRef, useState } from 'react'
import { syncFactory } from './sync.ts'

type Fetch = (input: string, init?: RequestInit) => Promise<Response>

export interface SyncState {
  sync: () => Promise<void>
  syncing: boolean
  /** The last sync's one line, shown for 3.2 s. */
  toast: string | null
}

/** Asks the console server to have the factory read its control repo now, and says what happened. */
export function useSync(fetcher?: Fetch): SyncState {
  const [syncing, setSyncing] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const sync = useCallback(async () => {
    setSyncing(true)
    const r = await syncFactory(fetcher ?? ((input, init) => fetch(input, init)))
    setSyncing(false)
    clearTimeout(timer.current)
    setToast(r.text)
    timer.current = setTimeout(() => setToast(null), 3200)
  }, [fetcher])
  return { sync, syncing, toast }
}
