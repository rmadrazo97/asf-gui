// The console served on the URLs the factory lists in its host config (`signIn.urls`, github-signin.md §5.7, plan
// item 20). GitHub's web sign-in is the gate there: GitHub sends the browser back to one fixed path on the URL the
// person is using, so each listed URL is a whole origin, and its callback is `<origin>/_console/signin/callback`.
//
// The HTTPS rule: a URL that is not on loopback must be https, because the session cookie is Secure and a person's
// GitHub sign-in crosses the network. `http://127.0.0.1:<port>` is the console on this computer, already served as
// before, so it adds nothing here. Every other http URL, `localhost` and `[::1]` (GitHub's any-port loopback rule is
// 127.0.0.1 only), a URL with a user, a path, a query or a fragment, and an IP address over https are left out, each
// with one line saying why. The list is the factory's; nothing here comes from a request.
import { CALLBACK_PATH } from './signin-web.ts'

/** One URL the console is served on, other than this computer. */
export interface ServedUrl {
  /** `https://host` or `https://host:port`, lower-cased, no trailing slash. */
  origin: string
  /** The Host headers a browser sends for it: `host` and `host:443` for the default port, else `host:port`. */
  hosts: readonly string[]
  /** Where GitHub sends the browser back to: `<origin>/_console/signin/callback`. */
  callback: string
}

export interface ServedUrls {
  readonly urls: readonly ServedUrl[]
  /** The listed URL a Host header names (exact, any letter case), or null. */
  byHost(host: string | undefined): ServedUrl | null
}

/** At most this many URLs are read: GitHub keeps up to 10 callback URLs per App. */
export const MAX_SERVED_URLS = 10

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/
const HOSTNAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/

/** Why one listed URL is left out, or the URL to serve. */
export function servedUrl(raw: unknown): ServedUrl | { problem: string } {
  if (typeof raw !== 'string' || !raw || raw.length > 2048) return { problem: 'a listed URL is not a URL' }
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return { problem: `${JSON.stringify(raw.slice(0, 200))} is not a URL` }
  }
  const shown = `${u.protocol}//${u.host}`
  if (u.username || u.password) return { problem: `${shown}: a URL with a user or password is not served` }
  if (u.search || u.hash || (u.pathname !== '/' && u.pathname !== '')) return { problem: `${shown}: list the origin only (no path, query or fragment)` }
  const name = u.hostname.toLowerCase()
  if (u.protocol === 'http:') {
    // The console on this computer: served as before, through 127.0.0.1's any-port rule.
    if (name === '127.0.0.1') return { problem: `${shown} is this computer, served as before` }
    return { problem: `${shown}: a URL off 127.0.0.1 must be https` }
  }
  if (u.protocol !== 'https:') return { problem: `${shown}: only https URLs are served` }
  if (name.startsWith('[') || IPV4.test(name) || !HOSTNAME.test(name)) return { problem: `${shown}: an https URL needs a host name` }
  if (name === 'localhost' || name.endsWith('.localhost')) return { problem: `${shown}: localhost is not served; use http://127.0.0.1:<port>` }
  const port = u.port
  const origin = port ? `https://${name}:${port}` : `https://${name}`
  return { origin, hosts: port ? [`${name}:${port}`] : [name, `${name}:443`], callback: `${origin}${CALLBACK_PATH}` }
}

/**
 * The URLs to serve from the factory's list, and a line for each one left out. Anything that is not a list serves
 * nothing. Duplicates are served once; past MAX_SERVED_URLS the rest are left out.
 */
export function parseServedUrls(list: unknown): { served: ServedUrls; problems: string[] } {
  const problems: string[] = []
  const urls: ServedUrl[] = []
  if (Array.isArray(list)) {
    for (const raw of list) {
      const s = servedUrl(raw)
      if ('problem' in s) { problems.push(s.problem); continue }
      if (urls.some(x => x.origin === s.origin)) continue
      if (urls.length >= MAX_SERVED_URLS) { problems.push(`${s.origin}: more than ${MAX_SERVED_URLS} URLs are listed`); continue }
      urls.push(s)
    }
  }
  return { served: servedUrls(urls), problems }
}

export function servedUrls(urls: readonly ServedUrl[]): ServedUrls {
  const byHost = new Map<string, ServedUrl>()
  for (const u of urls) for (const h of u.hosts) byHost.set(h, u)
  return {
    urls,
    byHost: host => (host ? byHost.get(host.toLowerCase()) ?? null : null),
  }
}

export const NO_SERVED_URLS: ServedUrls = servedUrls([])
