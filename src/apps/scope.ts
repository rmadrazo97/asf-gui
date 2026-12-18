// One app's share of what the console reads: its requests, runs and needs-you rows. Pure, so the app
// sections and their tests filter the same way.
import type { ConfigApp, ConfigResponse } from '../api.ts'
import type { ContextReads } from '../components/Context.tsx'
import type { MachinesReads } from '../components/Machines.tsx'
import type { ConsoleData } from '../data.ts'

/** The console data with only `app`'s items, runs, merged requests and needs-you rows; everything else as read. */
export function scopeTo(d: ConsoleData, app: string): ConsoleData {
  return {
    ...d, app,
    items: d.items.filter(i => i.app === app),
    merged: d.merged?.filter(i => i.app === app) ?? null,
    runList: d.runList?.filter(r => r.app === app) ?? null,
    needs: d.needs.filter(n => n.app === app),
  }
}

/** The /v1/config answer with only `app` in its apps; null stays null. */
export function configFor(config: ConfigResponse | null, app: string): ConfigResponse | null {
  if (!config) return null
  return { ...config, apps: Array.isArray(config.apps) ? config.apps.filter(a => a?.name === app) : config.apps }
}

/** `app`'s entry in /v1/config; null when the config was not read or does not list it. */
export function configApp(config: ConfigResponse | null | undefined, app: string): ConfigApp | null {
  return Array.isArray(config?.apps) ? config.apps.find(a => a?.name === app) ?? null : null
}

/** The Machines reads with only `app`'s declared toolchains; the slots are shared by every app, so they stay. */
export function machinesFor(reads: MachinesReads, app: string): MachinesReads {
  const t = reads.toolchains
  if (t.state !== 'ok' || !Array.isArray(t.data.apps)) return reads
  return { ...reads, toolchains: { ...t, data: { ...t.data, apps: t.data.apps.filter(a => a?.name === app) } } }
}

/** The Context reads with only `app`'s accept-rule suggestions. */
export function contextFor(reads: ContextReads, app: string): ContextReads {
  const s = reads.suggestions
  if (s.state !== 'ok' || !Array.isArray(s.data.suggestions)) return reads
  return { ...reads, suggestions: { ...s, data: { ...s.data, suggestions: s.data.suggestions.filter(x => x?.app === app) } } }
}
