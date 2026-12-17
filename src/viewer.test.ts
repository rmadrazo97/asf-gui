import { describe, expect, it } from 'vitest'
import type { WhoamiView } from './api.ts'
import type { ConsoleSession, ConsoleWhoami } from './decide.ts'
import { WHOAMI_OWNER, WHOAMI_SIGNED_OUT } from './fixtures/v1-inbox.ts'
import { decidesHere, toViewer, why, type Action, type Viewer } from './viewer.ts'

const NOW = Date.parse('2026-12-17T12:00:00.000Z')
const DECIDE: Action[] = ['accept', 'adjust', 'cancel', 'answer']
const ACT: Action[] = ['retry', 'close', 'kill']
const ON: ConsoleSession = { decide: 'signed-in', decisions: 'on', expiresAt: '2026-12-17T20:00:00.000Z' }
const OFF_DOOR: ConsoleSession = { ...ON, decisions: 'off' }
const signedIn = (w: Partial<WhoamiView>): ConsoleWhoami => ({ viewer: 'signed-in', whoami: { ...WHOAMI_OWNER, ...w } })
const BUILD = signedIn({ login: 'example-builder', level: 'build', owner: false, canDecide: false })
const PROPOSE = signedIn({ login: 'example-proposer', level: 'propose', owner: false, canDecide: false, canAct: false })

/** What each action shows for a viewer: null for a button, else the reason line. */
const table = (v: Viewer) => Object.fromEntries([...DECIDE, ...ACT].map(a => [a, why(a, v, NOW)?.text ?? null]))
const same = (decide: string | null, act: string | null) => Object.fromEntries([...DECIDE.map(a => [a, decide]), ...ACT.map(a => [a, act])])

// PRD §4.6, one test per row of the viewer × action table (AC 6).
describe('why: the viewer × action table', () => {
  it('owner, decisions door on: buttons for both', () => {
    expect(table(toViewer(ON, signedIn({}), false))).toEqual(same(null, null))
  })

  it('owner, console door off in decisionDoors: the decisions say so (with the command), run control stays buttons', () => {
    const v = toViewer(OFF_DOOR, signedIn({ canDecide: false, decisionDoors: ['cli'] }), false)
    expect(table(v)).toEqual(same('Decisions are off on the console', null))
  })

  it('Build person: "Only the owner decides this", run control buttons', () => {
    expect(table(toViewer(ON, BUILD, false))).toEqual(same('Only the owner decides this', null))
  })

  it('Propose person: "Only the owner decides this", and "Needs Build level" for run control', () => {
    expect(table(toViewer(ON, PROPOSE, false))).toEqual(same('Only the owner decides this', 'Needs Build level'))
  })

  it('signed in, not on the people list (whoami refused): the factory message for both', () => {
    const v = toViewer(ON, { viewer: 'no-access', message: 'you hold no level in this factory' }, false)
    expect(table(v)).toEqual(same('you hold no level in this factory', 'you hold no level in this factory'))
  })

  it('signed out: "Sign in to act" with Sign in, for both; whoami\'s level is ignored', () => {
    const v = toViewer({ decide: 'signed-out', decisions: 'on' }, { viewer: 'signed-out', whoami: { ...WHOAMI_SIGNED_OUT, canAct: true, canDecide: true } }, false)
    expect(table(v)).toEqual(same('Sign in to act', 'Sign in to act'))
    for (const a of [...DECIDE, ...ACT]) expect(why(a, v, NOW)?.signIn).toBe(true)
  })

  it('remote: "View only on the remote address" for both, whatever the session and whoami say', () => {
    expect(table(toViewer(ON, signedIn({}), true))).toEqual(same('View only on the remote address', 'View only on the remote address'))
    expect(toViewer({ decide: 'off', code: 'remote', reason: 'x' }, null, false)).toEqual({ kind: 'remote' })
  })

  it('whoami failed or unavailable: "Could not check your access" for both', () => {
    expect(table(toViewer(ON, { viewer: 'unknown' }, false))).toEqual(same('Could not check your access', 'Could not check your access'))
  })

  it('older factory (whoami 404 or door refused): decisions are buttons (the factory decides), run control commands only', () => {
    expect(table(toViewer(ON, { viewer: 'old-factory' }, false))).toEqual(same(null, 'Needs a newer factory'))
  })

  it('older factory with the console door closed: the decisions say so (with the command), run control commands only', () => {
    expect(table(toViewer(OFF_DOOR, { viewer: 'old-factory' }, false))).toEqual(same('Decisions are off on the console', 'Needs a newer factory'))
  })
})

describe('toViewer: precedence', () => {
  it('remote first, then the session off with its OffCode reason, then signed out, then whoami', () => {
    expect(toViewer({ decide: 'off', code: 'no-console-key', reason: 'no console API key at /x' }, signedIn({}), false))
      .toEqual({ kind: 'off', reason: 'Acting here is off: the console has no console key' })
    expect(toViewer({ decide: 'off', code: 'no-sign-in' }, null, false)).toEqual({ kind: 'off', reason: 'Acting here is off: the factory has no console sign-in' })
    expect(toViewer({ decide: 'off', code: 'something-new', reason: 'the server says so' }, null, false)).toEqual({ kind: 'off', reason: 'Acting here is off: the server says so' })
    expect(toViewer({ decide: 'off' }, null, false)).toEqual({ kind: 'off', reason: 'Acting here is off' })
    expect(toViewer({ decide: 'signed-out' }, signedIn({}), false)).toEqual({ kind: 'signed-out' })
    expect(toViewer(ON, { viewer: 'signed-out' }, false)).toEqual({ kind: 'signed-out' })
  })

  it('before the session or whoami answers: checking, and every action says so', () => {
    expect(toViewer(null, null, false)).toEqual({ kind: 'checking' })
    expect(toViewer(ON, null, false)).toEqual({ kind: 'checking' })
    expect(table({ kind: 'checking' })).toEqual(same('Checking your access…', 'Checking your access…'))
  })

  it('the session off: its reason for both', () => {
    const v = toViewer({ decide: 'off', code: 'unavailable' }, null, false)
    expect(table(v)).toEqual(same('Acting here is off: the factory config could not be read', 'Acting here is off: the factory config could not be read'))
  })
})

describe('why: wording only from level and owner, gating from the flags', () => {
  it('a decision needs a fresh sign-in: past signInFreshUntil the owner is asked to sign in again', () => {
    const v = toViewer(ON, signedIn({ signInFreshUntil: '2026-12-17T11:00:00.000Z' }), false)
    expect(why('accept', v, NOW)).toEqual({ text: 'Sign out, then sign in again to decide', signIn: true })
    expect(why('retry', v, NOW)).toBeNull()
  })

  it('a Build person whose canAct is false is told their level does not allow it', () => {
    const v = toViewer(ON, signedIn({ level: 'build', owner: false, canDecide: false, canAct: false }), false)
    expect(why('kill', v, NOW)?.text).toBe('Your Build level does not allow this')
  })

  it('the owner with canDecide false on an open door: the factory leaves the console out of its doors', () => {
    expect(why('accept', toViewer(ON, signedIn({ canDecide: false }), false), NOW)?.text).toBe('Decisions are off on the console')
  })
})

describe('decidesHere', () => {
  it('is true when a brief, raised or question card shows the decision panel', () => {
    const owner = toViewer(ON, signedIn({}), false)
    expect(decidesHere([{ kind: 'brief' }], owner, NOW)).toBe(true)
    expect(decidesHere([{ kind: 'question' }], owner, NOW)).toBe(true)
    expect(decidesHere([{ kind: 'failed-run' }], owner, NOW)).toBe(false)
    expect(decidesHere([{ kind: 'brief' }], toViewer(ON, BUILD, false), NOW)).toBe(false)
  })
})
