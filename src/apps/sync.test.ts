import { describe, expect, it } from 'vitest'
import { SYNC_REFUSED } from './model.ts'
import { syncFactory } from './sync.ts'

const answer = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status })

describe('syncFactory', () => {
  it('says what the factory applied', async () => {
    expect(await syncFactory(answer({ synced: true, appliedCommit: 'e89d48f37caa080845a0efb82595c6c17c0f242f', apps: 1 })))
      .toEqual({ ok: true, text: 'Synced · applied .factory @ e89d48f · 1 app' })
    expect(await syncFactory(answer({ synced: true, appliedCommit: null, apps: null }))).toEqual({ ok: true, text: 'Synced' })
  })

  it('a factory that refuses, or a console server without the route, gives the command to run', async () => {
    expect(await syncFactory(answer({ synced: false, refused: true, status: 403 }))).toEqual({ ok: false, text: SYNC_REFUSED })
    expect(await syncFactory(answer({ synced: false, refused: true, status: 404 }))).toEqual({ ok: false, text: SYNC_REFUSED })
    expect(await syncFactory(answer({ error: 'not found' }, 404))).toEqual({ ok: false, text: SYNC_REFUSED })
  })

  it('a missing console key, a rejected key or a factory error each say so, not "newer factory"', async () => {
    expect((await syncFactory(answer({ synced: false, refused: true, reason: 'no console API key at /x/api-token-console' }))).text)
      .toBe('Sync failed: no console API key at /x/api-token-console')
    expect((await syncFactory(answer({ synced: false, refused: true, status: 401 }))).text).toBe('Sync failed (status 401); run factory config --refresh')
    expect((await syncFactory(answer({ synced: false, refused: true, status: 500 }))).text).toBe('Sync failed (status 500); run factory config --refresh')
    expect((await syncFactory(answer({ error: 'bad' }, 500))).text).toBe('Sync failed (status 500); run factory config --refresh')
  })

  it('a sign-in that ended says to sign in again; a sync the page held back says why', async () => {
    expect(await syncFactory(answer({ error: { code: 'unauthorized', message: 'your sign-in ended; sign in again', rule: 'sign-in-again' } }, 401)))
      .toEqual({ ok: false, text: 'Your sign-in ended; sign in again' })
    expect(await syncFactory(answer({ error: 'held' }, 409))).toEqual({ ok: false, text: 'held' })
  })

  it('remote, unreachable and no answer each say so; it never throws', async () => {
    expect((await syncFactory(answer({ error: 'sync is only possible on this computer' }, 403))).text).toBe('Sync works only on this computer; run factory config --refresh')
    expect((await syncFactory(answer({ error: 'factory unreachable' }, 502))).text).toBe("Sync failed: the factory can't be reached")
    expect((await syncFactory(async () => { throw new Error('down') })).text).toBe('Sync failed: the console server did not answer')
  })
})
