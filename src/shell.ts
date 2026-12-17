// The shell's pure texts: what the header's health pill and the sidebar's person row say. Pure, so tests check them.
import type { HealthLine } from './data.ts'
import { ageText, type Link } from './live.ts'

/** What the pill says first: how the factory is (paused, a failing check, or healthy), or how the link is when not live. */
export function healthWord(link: Link, health: readonly HealthLine[], ageMs: number | null, loaded: boolean, paused = false): string {
  if (link === 'connecting') return 'Connecting…'
  if (link === 'offline') return `Offline${loaded && ageMs !== null ? ` · Last updated ${ageText(ageMs)} ago` : ''}`
  if (link === 'stale') return `Out of date${ageMs === null ? '' : ` · Last updated ${ageText(ageMs)} ago`}`
  if (paused) return 'Paused'
  return health.some(h => h.tone === 'bad') ? 'Needs attention' : 'Healthy'
}

/** The pill's whole text: the health word, then what needs the person and what runs (live only, and only when known). */
export function pillText(word: string, link: Link, needs: number | null, running: number): string {
  if (link !== 'live') return word
  return [word, needs === null ? null : `${needs} need you`, `${running} running`].filter(Boolean).join(' · ')
}

/** What the person row says under the login: "Owner · Ship level" from whoami's owner flag and level. */
export function roleText(owner: boolean, level: string | null): string {
  const lv = level ? `${level[0].toUpperCase()}${level.slice(1)} level` : null
  return [owner ? 'Owner' : 'Signed in', lv].filter(Boolean).join(' · ')
}
