// The remote address (Cloudflare Access) as two separate facts, never one: being there (`away`: the console server let
// this request in by its verified email), and being able to decide there (`decides`: the host setting is on, so the
// factory's owner may sign in with GitHub). Away and not deciding is view only, as every remote page was before. With
// the setting on, the session says the rest, as on the local address (src/viewer.ts).
import { createContext } from 'react'
import type { ConsoleInfo } from './live.ts'

export interface RemotePlace {
  /** On the remote address. Only for words, and for what is never served there. */
  away: boolean
  /** On the remote address with the setting off (or a console server older than it): view only for everyone. */
  viewOnly: boolean
  /** On the remote address with the setting on: the owner may sign in and decide. */
  decides: boolean
  /** Review, Sync and mocks are not offered: `decides`, or the console server has not said yet and this is not a local address. */
  limited: boolean
}

const LOCAL = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/

/** `host`: the page's own host, asked only until the console info is read, so nothing refused shows for a moment first. */
export function remotePlace(info: ConsoleInfo, host: string): RemotePlace {
  const away = !!info.email
  const decides = away && info.remoteDecisions === 'on'
  const unread = info.email === null && info.apiPort === null
  return { away, viewOnly: away && !decides, decides, limited: decides || (unread && host !== '' && !LOCAL.test(host)) }
}

/**
 * `limited` above: a page with buttons that still has no pull request review, Sync or mocks (the console server refuses
 * them there), so each says so in place of its button. False on the local address, and on a view-only remote page, which
 * stays as it was.
 */
export const RemoteLimits = createContext(false)

/**
 * Where the mocks would be on the remote address, and beside each Accept there. On every item: neither the item's status
 * nor its events say whether it has a mock or a design, and the console server refuses the list of them there.
 */
export const MOCKS_NOT_SHOWN = 'Mocks are not shown here.'
export const MOCKS_BEFORE_ACCEPT = "Check for them on the factory's computer before you accept."
export const MOCKS_WHERE = "See them on the factory's computer."
