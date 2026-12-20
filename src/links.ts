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

const REPO_PART = /^[A-Za-z0-9._-]{1,100}$/
const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

/**
 * A file at one commit on GitHub (`https://github.com/<owner>/<name>/blob/<commit>/<path>`), or null when the repo,
 * commit or path is not one a link can be built from. `path` is repo-relative, as the factory serves it (it already
 * holds an app's root); each segment is encoded.
 */
export function githubBlobHref(repo: unknown, commit: unknown, path: unknown): string | null {
  const r = repo && typeof repo === 'object' ? repo as { owner?: unknown; name?: unknown } : null
  if (!r || typeof r.owner !== 'string' || typeof r.name !== 'string' || !REPO_PART.test(r.owner) || !REPO_PART.test(r.name)) return null
  if (typeof commit !== 'string' || !COMMIT.test(commit) || typeof path !== 'string' || !path) return null
  const parts = path.split('/')
  if (parts.some(p => !p || p === '.' || p === '..')) return null
  return githubHref(`https://github.com/${r.owner}/${r.name}/blob/${commit}/${parts.map(encodeURIComponent).join('/')}`)
}
