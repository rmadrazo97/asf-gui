// The shell's pure texts: what the header's health pill and the sidebar's person row say. Pure, so tests check them.
import type { HealthLine } from './data.ts'
import { ageText, type Link } from './live.ts'

/**
 * What the pill says first: how the factory is (paused, a failing check, or healthy), or how the link is when not live.
 * "Healthy" needs at least one check reported and none failing (warnings, such as local mode's, stay Healthy); with
 * no health list from the factory it says just "Live".
 */
export function healthWord(link: Link, health: readonly HealthLine[], ageMs: number | null, loaded: boolean, paused = false): string {
  if (link === 'connecting') return 'Connecting…'
  if (link === 'signed-out') return 'Signed out'
  if (link === 'offline') return `Offline${loaded && ageMs !== null ? ` · Last updated ${ageText(ageMs)} ago` : ''}`
  if (link === 'stale') return `Out of date${ageMs === null ? '' : ` · Last updated ${ageText(ageMs)} ago`}`
  if (paused) return 'Paused'
  if (health.some(h => h.tone === 'bad')) return 'Needs attention'
  return health.length ? 'Healthy' : 'Live'
}

/**
 * The pill's whole text: the health word, then what needs the person, what failed and what runs (live only, and the
 * counts only when known). "· 0 failed" is left out.
 */
export function pillText(word: string, link: Link, counts: { need: number; failed: number } | null, running: number): string {
  if (link !== 'live') return word
  return [word, counts && `${counts.need} need you`, counts?.failed ? `${counts.failed} failed` : null, `${running} running`].filter(Boolean).join(' · ')
}

/** A sign-in's end as local HH:MM; null when the time does not parse. */
export function hhmm(iso: string): string | null {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * When a sign-in ends, in words: "14:30" within a day (the device sign-in's 8 hours), else the date, "21 Jun 2027" (a
 * web sign-in lasts as long as its refresh token, about 6 months). Null when the time is not readable.
 */
export function untilText(iso: string, now: number = Date.now()): string | null {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  if (d.getTime() - now <= 24 * 60 * 60 * 1000) return hhmm(iso)
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

/** What the person row says under the login: "Owner · Ship level" from whoami's owner flag and level. */
export function roleText(owner: boolean, level: string | null): string {
  const lv = level ? `${level[0].toUpperCase()}${level.slice(1)} level` : null
  return [owner ? 'Owner' : 'Signed in', lv].filter(Boolean).join(' · ')
}
