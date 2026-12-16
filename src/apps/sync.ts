// The All apps page's Sync button: the console server asks the factory to read its control repo now
// (POST /_console/sync, local only; see server/decide.ts). The browser never sends refresh to /v1/config itself.
import { SYNC_REFUSED } from './model.ts'

type Fetch = (input: string, init?: RequestInit) => Promise<Response>

/** What the page says after a sync: one short line for the toast. Never throws. */
export async function syncFactory(f: Fetch): Promise<{ ok: boolean; text: string }> {
  let res: Response
  try {
    res = await f('/_console/sync', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', credentials: 'same-origin' })
  } catch {
    return { ok: false, text: "Sync failed: the console server did not answer" }
  }
  let b: Record<string, unknown> = {}
  try {
    const j: unknown = await res.json()
    if (j && typeof j === 'object' && !Array.isArray(j)) b = j as Record<string, unknown>
  } catch { /* not JSON */ }
  if (res.status === 403) return { ok: false, text: 'Sync works only on this computer; run factory config --refresh' }
  if (res.status === 502) return { ok: false, text: "Sync failed: the factory can't be reached" }
  if (!res.ok || b.synced !== true) return { ok: false, text: SYNC_REFUSED }
  const commit = typeof b.appliedCommit === 'string' ? b.appliedCommit.slice(0, 7) : null
  const apps = typeof b.apps === 'number' ? b.apps : null
  return { ok: true, text: ['Synced', commit && `applied .factory @ ${commit}`, apps !== null && `${apps} ${apps === 1 ? 'app' : 'apps'}`].filter(Boolean).join(' · ') }
}
