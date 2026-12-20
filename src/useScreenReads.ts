import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { readSuggestions, type SuggestionsRead } from './components/inbox/useSuggestions.ts'
import type { LearnSuggestionsResponse, SlotsResponse, VmToolchainsResponse } from './api.ts'
import type { MachinesResponse } from './machinesApi.ts'
import type { ContextReads } from './components/Context.tsx'
import type { MachinesReads } from './components/Machines.tsx'
import type { Item } from './data.ts'
import { fetchExplain, readOptional, readScreen, REFRESH_MS, timed, type ExplainState, type Link, type ScreenAction } from './live.ts'
import { explainCandidates, keepLast, offlineRead, type Read } from './machines.ts'
import type { View } from './nav.ts'

export const LOADING = { state: 'loading' } as const
/** How often the sidebar's slot count is read off the Machines screen. */
export const SLOTS_MS = 60_000

/**
 * Reads of the Machines and Context screens, only while that screen is shown and the factory is live or only out of date:
 * POST /v1/machines, /v1/slots and /v1/vm/toolchains (Machines; a 404 of machines or slots is kept as `data: null`, not
 * served), POST /v1/learn/suggestions (Context) every REFRESH_MS,
 * and GET explain.json once per checked item (Context). A factory that answers learn/suggestions with 404 (or the door
 * refusing it) does not have suggestions turned on: Context says so, and it is not asked again while Context stays shown; on every other screen, /v1/slots every SLOTS_MS (after a failure, every REFRESH_MS) for the sidebar's
 * slot count. Nothing else; all of them are read-only.
 * A read with no answer within READ_TIMEOUT_MS is aborted and counts as failed. A failed read keeps the last good
 * one, marked out of date. While offline nothing is read, and what was never read says the factory can't be reached.
 */
export function useScreenReads(view: View, link: Link, items: Item[]): { machines: MachinesReads; context: ContextReads } {
  const [machines, setMachines] = useState<Read<MachinesResponse | null>>(LOADING)
  const [slots, setSlots] = useState<Read<SlotsResponse | null>>(LOADING)
  const [toolchains, setToolchains] = useState<Read<VmToolchainsResponse>>(LOADING)
  const [suggestions, setSuggestions] = useState<Read<LearnSuggestionsResponse>>(LOADING)
  const [suggestionsOff, setSuggestionsOff] = useState(false)
  const [explains, setExplains] = useState<Record<string, ExplainState>>({})
  const on = link === 'live' || link === 'stale' ? view : null
  useEffect(() => {
    if (on !== 'machines' && on !== 'context') return
    const ctl = new AbortController()
    const read = <T,>(action: ScreenAction, set: Dispatch<SetStateAction<Read<T>>>, reader: typeof readScreen<T> = readScreen<T>) => {
      void timed<Awaited<ReturnType<typeof readScreen<T>>>>(signal => reader(action, fetch, signal), ctl.signal, { state: 'failed' })
        .then(r => { if (!ctl.signal.aborted) { const now = Date.now(); set(prev => keepLast(prev, r, now)) } })
    }
    // Set once the factory says it has no suggestions; asked again only on the next visit.
    let off = false
    const run = () => {
      if (on === 'machines') {
        read<MachinesResponse | null>('machines', setMachines, readOptional<MachinesResponse>)
        read<SlotsResponse | null>('slots', setSlots, readOptional<SlotsResponse>)
        read('vm/toolchains', setToolchains)
      } else if (!off) {
        void timed<SuggestionsRead>(signal => readSuggestions(fetch, signal), ctl.signal, { state: 'failed' }).then(r => {
          if (ctl.signal.aborted) return
          off = r.state === 'absent'
          setSuggestionsOff(off)
          if (r.state !== 'absent') { const now = Date.now(); setSuggestions(prev => keepLast(prev, r, now)) }
        })
      }
    }
    run()
    const id = setInterval(run, REFRESH_MS)
    return () => { clearInterval(id); ctl.abort() }
  }, [on])
  // The sidebar's This factory panel counts the slots on every screen: off the Machines screen, /v1/slots is read
  // once and then every SLOTS_MS (a failed read sooner), so the count is there without the Machines screen's 15 s reads.
  const elsewhere = on !== null && on !== 'machines'
  useEffect(() => {
    if (!elsewhere) return
    const ctl = new AbortController()
    // A good read holds for SLOTS_MS; a failed one is tried again on the next REFRESH_MS tick.
    let good = -Infinity
    let busy = false
    const run = () => {
      if (busy || Date.now() - good < SLOTS_MS) return
      busy = true
      void timed<Awaited<ReturnType<typeof readOptional<SlotsResponse>>>>(signal => readOptional<SlotsResponse>('slots', fetch, signal), ctl.signal, { state: 'failed' })
        .then(r => {
          busy = false
          if (ctl.signal.aborted) return
          const now = Date.now()
          if (r.state === 'ok') good = now
          setSlots(prev => keepLast(prev, r, now))
        })
    }
    run()
    const id = setInterval(run, REFRESH_MS)
    return () => { clearInterval(id); ctl.abort() }
  }, [elsewhere])
  const keys = on === 'context' ? explainCandidates(items).map(i => i.key).join(' ') : ''
  // Keys read (or being read); a key whose read failed is read again on the next visit, and a key whose
  // read was aborted is released at once, so the next run of this effect (same commit) reads it again.
  const askedRef = useRef(new Set<string>())
  useEffect(() => {
    if (!keys) return
    const asked = askedRef.current
    const ctl = new AbortController()
    const pending = new Set<string>()
    for (const key of keys.split(' ')) {
      if (asked.has(key)) continue
      asked.add(key)
      pending.add(key)
      void timed<ExplainState>(signal => fetchExplain(key, fetch, signal), ctl.signal, { state: 'unavailable' }).then(r => {
        if (ctl.signal.aborted) return
        pending.delete(key)
        if (r.state === 'unavailable') asked.delete(key)
        setExplains(x => ({ ...x, [key]: r }))
      })
    }
    return () => {
      ctl.abort()
      for (const key of pending) asked.delete(key)
    }
  }, [keys])
  if (link === 'offline') return {
    machines: { machines: offlineRead(machines), slots: offlineRead(slots), toolchains: offlineRead(toolchains) },
    context: { suggestions: offlineRead(suggestions), explains, offline: true, ...(suggestionsOff ? { suggestionsOff } : {}) },
  }
  return { machines: { machines, slots, toolchains }, context: { suggestions, explains, ...(suggestionsOff ? { suggestionsOff } : {}) } }
}
