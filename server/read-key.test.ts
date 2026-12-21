import { describe, expect, it } from 'vitest'
import { createReadKeyCheck, isPersonKeyFile, KEY_NOT_TAKEN, OWNER_KEY_REFUSED, stripRaisedTitles } from './read-key.ts'

const UPSTREAM = 'http://127.0.0.1:7461'
const KEY = ['fake', 'read', 'key', '51c0'].join('-')
const NOBODY = { login: null, level: null, owner: false, canDecide: false, canAct: false, decisionDoors: [] }
const OWNER = { login: 'the-owner', level: null, owner: true, canDecide: true, canAct: true, decisionDoors: ['cli'] }

type Answer = { status: number; body: unknown } | 'throw'
function stub(answers: Answer[]) {
  const calls: { url: string; auth: string | null }[] = []
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), auth: new Headers(init?.headers).get('authorization') })
    const a = answers.length > 1 ? answers.shift() as Answer : answers[0]
    if (a === 'throw') throw new TypeError('fetch failed')
    return new Response(JSON.stringify(a.body), { status: a.status })
  }) as typeof fetch
  return { calls, fetchImpl }
}

describe('person key files', () => {
  it('names the CLI token and the Slack doors\' tokens, by name or by what a link points to', () => {
    for (const p of ['/h/.config/asf/api-token', '/h/.config/asf-b/api-token', '/h/.config/asf/instances/w/api-token',
      '/h/.config/asf/api-token-slack', '/h/.config/asf/api-token-slack-team']) expect(isPersonKeyFile(p)).toBe(true)
    for (const p of ['/h/.config/asf/api-token-console', '/tmp/read-key', '/h/.config/asf/api-token.bak']) expect(isPersonKeyFile(p)).toBe(false)
    expect(isPersonKeyFile('/tmp/read-key', '/h/.config/asf/api-token')).toBe(true)
  })
})

describe('the read key check', () => {
  it('passes a key the factory says names nobody, asks once, and sends the key only to the factory', async () => {
    const s = stub([{ status: 200, body: NOBODY }])
    const check = createReadKeyCheck({ token: KEY, upstream: UPSTREAM, fetch: s.fetchImpl })
    expect(await check()).toEqual({ ok: true })
    expect(await check()).toEqual({ ok: true })
    expect(s.calls).toEqual([{ url: `${UPSTREAM}/v1/whoami`, auth: `Bearer ${KEY}` }])
  })

  it('refuses a key that acts as the owner for good, logging the fix and never the key', async () => {
    const s = stub([{ status: 200, body: OWNER }, { status: 200, body: NOBODY }])
    const logs: string[] = []
    const check = createReadKeyCheck({ token: KEY, upstream: UPSTREAM, fetch: s.fetchImpl, log: l => logs.push(l) })
    expect(await check()).toEqual({ ok: false, status: 403, error: OWNER_KEY_REFUSED })
    expect(await check()).toEqual({ ok: false, status: 403, error: OWNER_KEY_REFUSED })
    expect(s.calls).toHaveLength(1)
    expect(OWNER_KEY_REFUSED).toContain('api-token-console')
    expect(logs).toEqual([`asf-gui: ${OWNER_KEY_REFUSED}`])
    expect(logs.join('\n')).not.toContain(KEY)
  })

  it('a key that names any person is refused, even one not the owner', async () => {
    const s = stub([{ status: 200, body: { ...NOBODY, login: 'someone' } }])
    expect((await createReadKeyCheck({ token: KEY, upstream: UPSTREAM, fetch: s.fetchImpl })()).ok).toBe(false)
  })

  it('an unreachable factory or an answer it cannot read leaves the key unchecked: refused now, asked again next time', async () => {
    const s = stub(['throw', { status: 401, body: { error: 'unauthorized' } }, { status: 200, body: 'not an object' }, { status: 200, body: NOBODY }])
    const check = createReadKeyCheck({ token: KEY, upstream: UPSTREAM, fetch: s.fetchImpl })
    expect(await check()).toEqual({ ok: false, status: 502, error: 'factory unreachable' })
    expect(await check()).toEqual({ ok: false, status: 503, error: KEY_NOT_TAKEN })
    expect(KEY_NOT_TAKEN).toContain('Fix: run factory setup again')
    expect(await check()).toMatchObject({ ok: false, status: 503 })
    expect(await check()).toEqual({ ok: true })
    expect(s.calls).toHaveLength(4)
  })

  it('reads at the same time share one question', async () => {
    const s = stub([{ status: 200, body: NOBODY }])
    const check = createReadKeyCheck({ token: KEY, upstream: UPSTREAM, fetch: s.fetchImpl })
    expect(await Promise.all([check(), check(), check()])).toEqual([{ ok: true }, { ok: true }, { ok: true }])
    expect(s.calls).toHaveLength(1)
  })

  it('no key: nothing to ask (reads answer 503 without one, as before)', async () => {
    const s = stub([{ status: 200, body: OWNER }])
    expect(await createReadKeyCheck({ token: null, upstream: UPSTREAM, fetch: s.fetchImpl })()).toEqual({ ok: true })
    expect(s.calls).toEqual([])
  })
})

describe('raised titles for remote viewers', () => {
  it('drops the title of raised rows only, and leaves other text alone', () => {
    const body = { rows: [{ kind: 'raised', key: 'GH-1', title: 'agent text' }, { kind: 'brief', key: 'GH-2', title: 'kept' }], briefsTotal: 1 }
    expect(JSON.parse(stripRaisedTitles(JSON.stringify(body)))).toEqual({
      rows: [{ kind: 'raised', key: 'GH-1' }, { kind: 'brief', key: 'GH-2', title: 'kept' }], briefsTotal: 1,
    })
    for (const t of ['not json', '{"rows":[{"kind":"brief"}]}', '[]', '{"error":"x"}']) expect(stripRaisedTitles(t)).toBe(t)
  })
})
