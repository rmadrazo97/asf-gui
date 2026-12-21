import { describe, expect, it } from 'vitest'
import { CONSOLE_KEY_REFUSED, createReadKeyCheck, gateKeys, isPersonKeyFile, KEY_NOT_TAKEN, OWNER_KEY_REFUSED, stripRaisedTitles, whoamiMissing } from './read-key.ts'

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

  it('compares names case-insensitively: on APFS keys/API-TOKEN opens api-token', () => {
    for (const p of ['/h/keys/API-TOKEN', '/h/keys/Api-Token-Slack']) expect(isPersonKeyFile(p)).toBe(true)
    expect(isPersonKeyFile('/tmp/read-key', '/h/.config/asf/API-TOKEN')).toBe(true)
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

  it('a factory without whoami on the key\'s door (404 or 403) names the fix: update the factory', async () => {
    for (const status of [404, 403]) {
      const s = stub([{ status, body: { error: 'x' } }])
      expect(await createReadKeyCheck({ token: KEY, upstream: UPSTREAM, fetch: s.fetchImpl })()).toEqual({ ok: false, status: 503, error: whoamiMissing(status) })
    }
    expect(whoamiMissing(404)).toContain('Fix: update the factory')
  })

  it('names the console key\'s fix when told to', async () => {
    const s = stub([{ status: 200, body: OWNER }])
    const check = createReadKeyCheck({ token: KEY, upstream: UPSTREAM, fetch: s.fetchImpl, ownerRefused: CONSOLE_KEY_REFUSED })
    expect(await check()).toEqual({ ok: false, status: 403, error: CONSOLE_KEY_REFUSED })
    expect(CONSOLE_KEY_REFUSED).toContain('--console-token-file')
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

describe('gating every request on its key\'s check', () => {
  const OWNER_KEY = ['fake', 'owner', 'key', '9a1e'].join('-')
  // The factory stub: whoami says who each key is; anything else is recorded with its key.
  function factory() {
    const sent: { url: string; auth: string | null }[] = []
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      const auth = new Headers(init?.headers).get('authorization')
      if (String(url).endsWith('/v1/whoami')) return new Response(JSON.stringify(auth === `Bearer ${OWNER_KEY}` ? OWNER : NOBODY), { status: 200 })
      sent.push({ url: String(url), auth })
      return new Response('{}', { status: 200 })
    }) as typeof fetch
    return { sent, fetchImpl }
  }

  it('run A: a console-door read key and an owner key as the console key: nothing goes with the owner key', async () => {
    const f = factory()
    const read = createReadKeyCheck({ token: KEY, upstream: UPSTREAM, fetch: f.fetchImpl })
    const cons = createReadKeyCheck({ token: OWNER_KEY, upstream: UPSTREAM, fetch: f.fetchImpl, ownerRefused: CONSOLE_KEY_REFUSED })
    const gated = gateKeys(f.fetchImpl, [{ token: KEY, check: read }, { token: OWNER_KEY, check: cons }])
    const withOwner = await gated(`${UPSTREAM}/v1/needs-you`, { method: 'POST', headers: { authorization: `Bearer ${OWNER_KEY}` } })
    expect(withOwner.status).toBe(403)
    expect(await withOwner.json()).toEqual({ error: CONSOLE_KEY_REFUSED })
    await gated(`${UPSTREAM}/v1/items/GH-1/visuals`, { method: 'GET', headers: { authorization: `Bearer ${OWNER_KEY}` } })
    expect((await gated(`${UPSTREAM}/v1/config`, { method: 'POST', headers: { authorization: `Bearer ${KEY}` } })).status).toBe(200)
    expect(f.sent).toEqual([{ url: `${UPSTREAM}/v1/config`, auth: `Bearer ${KEY}` }])
  })

  it('run B: the owner key as both keys: nothing at all is sent with it', async () => {
    const f = factory()
    const check = createReadKeyCheck({ token: OWNER_KEY, upstream: UPSTREAM, fetch: f.fetchImpl, ownerRefused: CONSOLE_KEY_REFUSED })
    const gated = gateKeys(f.fetchImpl, [{ token: OWNER_KEY, check }, { token: OWNER_KEY, check }])
    for (const path of ['/v1/config', '/v1/items/GH-1/visuals', '/v1/decide']) {
      expect((await gated(`${UPSTREAM}${path}`, { method: 'POST', headers: { authorization: `Bearer ${OWNER_KEY}` } })).status).toBe(403)
    }
    expect(f.sent).toEqual([])
  })

  it('an unchecked key waits; a request with no key or another bearer passes unchanged', async () => {
    const f = factory()
    let answer: { ok: true } | { ok: false; status: number; error: string } = { ok: false, status: 502, error: 'factory unreachable' }
    const gated = gateKeys(f.fetchImpl, [{ token: KEY, check: async () => answer }, { token: null, check: async () => ({ ok: false, status: 403, error: 'no' }) }])
    expect((await gated(`${UPSTREAM}/v1/status`, { headers: { authorization: `Bearer ${KEY}` } })).status).toBe(502)
    answer = { ok: true }
    expect((await gated(`${UPSTREAM}/v1/status`, { headers: { authorization: `Bearer ${KEY}` } })).status).toBe(200)
    expect((await gated('https://github.com/login/device/code', { headers: { accept: 'application/json' } })).status).toBe(200)
    expect((await gated(`${UPSTREAM}/v1/status`, { headers: { authorization: 'Bearer gh-person' } })).status).toBe(200)
    expect(f.sent).toHaveLength(3)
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
