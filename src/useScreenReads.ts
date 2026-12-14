import { useEffect, useRef, useState } from 'react'
import type { LearnSuggestionsResponse, SlotsResponse, VmToolchainsResponse } from './api.ts'
import type { ContextReads } from './components/Context.tsx'
import type { MachinesReads } from './components/Machines.tsx'
import type { Item } from './data.ts'
import { fetchExplain, readScreen, REFRESH_MS, type ExplainState, type Link } from './live.ts'
import { explainCandidates, type Read } from './machines.ts'
import type { View } from './nav.ts'

export const LOADING = { state: 'loading' } as const

/**
 * Reads of the Machines and Context screens, only while that screen is shown and the factory is live:
 * POST /v1/slots and /v1/vm/toolchains (Machines), POST /v1/learn/suggestions (Context) every REFRESH_MS,
 * and GET explain.json once per checked item (Context). Nothing else; all of them are read-only.
 */
export function useScreenReads(view: View, link: Link, items: Item[]): { machines: MachinesReads; context: ContextReads } {
  const [slots, setSlots] = useState<Read<SlotsResponse>>(LOADING)
  const [toolchains, setToolchains] = useState<Read<VmToolchainsResponse>>(LOADING)
  const [suggestions, setSuggestions] = useState<Read<LearnSuggestionsResponse>>(LOADING)
  const [explains, setExplains] = useState<Record<string, ExplainState>>({})
  const on = link === 'live' || link === 'stale' ? view : null
  useEffect(() => {
    if (on !== 'machines' && on !== 'context') return
    const ctl = new AbortController()
    const run = () => {
      if (on === 'machines') {
        void readScreen<SlotsResponse>('slots', fetch, ctl.signal).then(r => { if (!ctl.signal.aborted) setSlots(r) })
        void readScreen<VmToolchainsResponse>('vm/toolchains', fetch, ctl.signal).then(r => { if (!ctl.signal.aborted) setToolchains(r) })
      } else {
        void readScreen<LearnSuggestionsResponse>('learn/suggestions', fetch, ctl.signal).then(r => { if (!ctl.signal.aborted) setSuggestions(r) })
      }
    }
    run()
    const id = setInterval(run, REFRESH_MS)
    return () => { clearInterval(id); ctl.abort() }
  }, [on])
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
      void fetchExplain(key, fetch, ctl.signal).then(r => {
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
  return { machines: { slots, toolchains }, context: { suggestions, explains } }
}
