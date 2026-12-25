import type { ConsoleSession } from '../../decide.ts'

/** The Inbox's banners, in the order they show (PRD §4.7). */
export const BANNERS = ['remote', 'signed-out', 'paused', 'decisions-off', 'github-partial'] as const
export type Banner = (typeof BANNERS)[number]

/** In place of a screen while the factory shows nothing before a sign-in (roles from GitHub are on). */
export const SIGN_IN_FIRST = 'Nothing to show: this factory shows its data only to people signed in with GitHub.'

/**
 * Which banners show. Remote: the page is view only there (deciding is off, or the last sign-in was not the owner), so
 * neither sign-in nor the decisions door is mentioned. Signed out: sign-in is possible here. Paused: `status.paused`.
 * Decisions off: the console server says the factory takes no decisions from the console. GitHub partial: needs-you's
 * `forgeUnavailable`.
 */
export function inboxBanners({ viewOnly, session, paused, needsPartial }: {
  viewOnly: boolean; session: ConsoleSession | null | undefined; paused: boolean; needsPartial: boolean
}): Banner[] {
  const away = viewOnly || session?.code === 'remote' || session?.code === 'not-owner'
  const on: Record<Banner, boolean> = {
    remote: away,
    'signed-out': !away && session?.decide === 'signed-out',
    paused,
    'decisions-off': !away && session?.decide === 'off' && session.code === 'door-closed',
    'github-partial': needsPartial,
  }
  return BANNERS.filter(b => on[b])
}
