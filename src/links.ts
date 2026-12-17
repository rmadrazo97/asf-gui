// External links (PRD §9): the console links out only to GitHub. Every external href goes through `githubHref`;
// anything else is shown as text, never as a link.

/** The rel every external link carries. */
export const EXTERNAL_REL = 'noopener noreferrer'

/**
 * The URL as an href when it is an `https://github.com/...` address, parsed with `URL`; else null. No user, password
 * or port, and the host must be exactly github.com, so `https://github.com.evil.example` and
 * `https://github.com@evil.example` are refused.
 */
export function githubHref(url: unknown): string | null {
  if (typeof url !== 'string' || !url.trim()) return null
  let u: URL
  try { u = new URL(url) } catch { return null }
  if (u.protocol !== 'https:' || u.hostname !== 'github.com' || u.username || u.password || u.port) return null
  return u.href
}
