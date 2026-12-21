// The browser's Inbox calls to the console server: the session's `decisions`, whoami, act and the questions digest.
import { describe, expect, it } from 'vitest'
import type { WhoamiView } from '../src/api.ts'
import { fetchSession, fetchWhoami, questionsDigest, sendAct, sendDecision } from '../src/decide.ts'
import type { Fetch } from '../src/useItemDetail.ts'

interface Sent { url: string; init?: RequestInit }
const answering = (status: number, body: unknown, sent: Sent[] = []): Fetch => async (url, init) => {
  sent.push({ url, init })
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

const WHOAMI = { login: 'octo-builder', level: 'build', owner: false, canDecide: false, canAct: true, decisionDoors: ['cli', 'console'] } satisfies WhoamiView

describe('fetchSession', () => {
  it('keeps decisions on or off, and drops any other value', async () => {
    expect(await fetchSession(answering(200, { decide: 'signed-in', decisions: 'off', expiresAt: '2026-12-14T17:00:05.000Z' })))
      .toEqual({ decide: 'signed-in', decisions: 'off', expiresAt: '2026-12-14T17:00:05.000Z' })
    expect(await fetchSession(answering(200, { decide: 'signed-out', decisions: 'yes' }))).toEqual({ decide: 'signed-out' })
  })
})

describe('fetchWhoami', () => {
  it('POSTs {} to /_console/whoami', async () => {
    const sent: Sent[] = []
    await fetchWhoami(answering(200, { viewer: 'remote' }, sent))
    expect(sent[0].url).toBe('/_console/whoami')
    expect(sent[0].init?.method).toBe('POST')
    expect(sent[0].init?.body).toBe('{}')
  })

  it.each([
    [{ viewer: 'signed-in', whoami: WHOAMI }, { viewer: 'signed-in', whoami: WHOAMI }],
    [{ viewer: 'signed-out', whoami: WHOAMI }, { viewer: 'signed-out', whoami: WHOAMI }],
    [{ viewer: 'signed-out' }, { viewer: 'signed-out' }],
    [{ viewer: 'remote' }, { viewer: 'remote' }],
    [{ viewer: 'no-access', message: 'not on the people list' }, { viewer: 'no-access', message: 'not on the people list' }],
    [{ viewer: 'old-factory' }, { viewer: 'old-factory' }],
    [{ viewer: 'unknown' }, { viewer: 'unknown' }],
    [{ viewer: 'signed-in', whoami: { login: 'x' } }, { viewer: 'unknown' }],
    [{ viewer: 'owner' }, { viewer: 'unknown' }],
    ['not json', { viewer: 'unknown' }],
  ])('%j reads as %j', async (body, want) => {
    expect(await fetchWhoami(answering(200, body))).toEqual(want)
  })

  it('a refused or failed call is unknown', async () => {
    expect(await fetchWhoami(answering(403, { error: 'no console API key' }))).toEqual({ viewer: 'unknown' })
    expect(await fetchWhoami(async () => { throw new TypeError('offline') })).toEqual({ viewer: 'unknown' })
  })
})

describe('sendAct', () => {
  it('POSTs {action, input} to /_console/act and passes a refusal message on unchanged', async () => {
    const sent: Sent[] = []
    const r = await sendAct(answering(422, { error: { code: 'refused', message: 'your level does not allow this action', rule: 'level-too-low' } }, sent), 'close', { key: 'GH-98', reason: 'duplicate' })
    expect(sent[0].url).toBe('/_console/act')
    expect(JSON.parse(String(sent[0].init?.body))).toEqual({ action: 'close', input: { key: 'GH-98', reason: 'duplicate' } })
    expect(r).toEqual({ ok: false, status: 422, message: 'your level does not allow this action', rule: 'level-too-low' })
  })
})

describe('questions changed', () => {
  it('a 409 carries the live run and questions', async () => {
    const questions = [{ n: 1, text: 'Which port?', recommended: '7461' }]
    const runId = '11111111-2222-4333-8444-555555555555'
    const seen = { runId, questionsSha256: await questionsDigest([{ text: 'Which port, 7461 or 7471?' }]) }
    const r = await sendDecision(answering(409, { error: 'questions changed', runId, questions }), 'answer', { key: 'GH-98', answers: [] }, seen)
    expect(r).toEqual({ ok: false, status: 409, message: 'questions changed', runId, questions })
  })

  it('the digest is the sha256 of the JSON array of the texts, in order', async () => {
    // sha256 of the UTF-8 bytes of '["a","b"]'.
    expect(await questionsDigest([{ text: 'a' }, { text: 'b' }])).toBe('0473ef2dc0d324ab659d3580c1134e9d812035905c4781fdd6d529b0c6860e13')
  })
})
