import { describe, expect, it } from 'vitest'
import type { ConsoleSession } from '../../decide.ts'
import { inboxBanners } from './banners.ts'

const none = { viewOnly: false, session: null, paused: false, needsPartial: false }
const s = (decide: ConsoleSession['decide'], code?: string): ConsoleSession => ({ decide, ...(code ? { code } : {}) })

describe('inboxBanners (PRD §4.7)', () => {
  it('shows none when nothing limits the page', () => {
    expect(inboxBanners(none)).toEqual([])
    expect(inboxBanners({ ...none, session: s('signed-in') })).toEqual([])
  })

  it('remote: "View only", from the remote address or the console server\'s off code', () => {
    expect(inboxBanners({ ...none, viewOnly: true })).toEqual(['remote'])
    expect(inboxBanners({ ...none, session: s('off', 'remote') })).toEqual(['remote'])
  })

  it('signed out: sign in to decide and act here', () => {
    expect(inboxBanners({ ...none, session: s('signed-out') })).toEqual(['signed-out'])
  })

  it('paused: from status.paused', () => {
    expect(inboxBanners({ ...none, paused: true })).toEqual(['paused'])
  })

  it('decisions off: the console server says the factory takes no decisions from the console', () => {
    expect(inboxBanners({ ...none, session: s('off', 'door-closed') })).toEqual(['decisions-off'])
    for (const code of ['no-console-key', 'no-sign-in', 'unavailable']) expect(inboxBanners({ ...none, session: s('off', code) })).toEqual([])
  })

  it('GitHub partial: from needs-you forgeUnavailable', () => {
    expect(inboxBanners({ ...none, needsPartial: true })).toEqual(['github-partial'])
  })

  it('keeps the order remote, signed out, paused, decisions off, GitHub partial', () => {
    expect(inboxBanners({ viewOnly: false, session: s('signed-out'), paused: true, needsPartial: true })).toEqual(['signed-out', 'paused', 'github-partial'])
    expect(inboxBanners({ viewOnly: false, session: s('off', 'door-closed'), paused: true, needsPartial: true })).toEqual(['paused', 'decisions-off', 'github-partial'])
  })

  it('on the remote address never asks to sign in or mentions the decisions door: it is read-only for everyone', () => {
    expect(inboxBanners({ viewOnly: true, session: s('signed-out'), paused: true, needsPartial: true })).toEqual(['remote', 'paused', 'github-partial'])
    expect(inboxBanners({ viewOnly: true, session: s('off', 'door-closed'), paused: false, needsPartial: false })).toEqual(['remote'])
  })
})
