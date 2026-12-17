import type { ConsoleSession } from '../../decide.ts'

/** The Inbox's banners, in the order they show (PRD §4.7). */
export const BANNERS = ['remote', 'signed-out', 'paused', 'decisions-off', 'github-partial'] as const
export type Banner = (typeof BANNERS)[number]

/**
 * Which banners show. Remote: the remote address (or the console server says so), read-only for everyone, so neither
 * sign-in nor the decisions door is mentioned there. Signed out: sign-in is possible here. Paused: `status.paused`.
 * Decisions off: the console server says the factory takes no decisions from the console. GitHub partial: needs-you's
 * `forgeUnavailable`.
 */
export function inboxBanners({ remote, session, paused, needsPartial }: {
  remote: boolean; session: ConsoleSession | null | undefined; paused: boolean; needsPartial: boolean
}): Banner[] {
  const away = remote || session?.code === 'remote'
  const on: Record<Banner, boolean> = {
    remote: away,
    'signed-out': !away && session?.decide === 'signed-out',
    paused,
    'decisions-off': !away && session?.decide === 'off' && session.code === 'door-closed',
    'github-partial': needsPartial,
  }
  return BANNERS.filter(b => on[b])
}
