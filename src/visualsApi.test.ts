import { describe, expect, it } from 'vitest'
import schemas from '../docs/api/v1-schemas.json'
import { DESIGN_NAME, fetchFlowText, fetchVisuals, parseVisuals, REQUEST_TAKES_DESIGN, splitVisuals, visualUrl, type VisualEntry } from './visualsApi.ts'

const at = '2026-12-20T12:00:00.000Z'
const mock: VisualEntry = { name: 'mock', kind: 'html', stepKind: 'triage', bytes: 2048, createdAt: at }
const flow: VisualEntry = { name: 'flow', kind: 'mermaid', stepKind: 'spec', bytes: 300, createdAt: at }
const design: VisualEntry = { name: DESIGN_NAME, kind: 'html', stepKind: 'triage', bytes: 1700, createdAt: at }
const answer = (visuals: unknown[]) => ({ key: 'SHOP-7', visuals })

describe('REQUEST_TAKES_DESIGN follows the vendored schemas', () => {
  it('is true only when the request input the console may send has a design field', () => {
    const groups = schemas as unknown as Record<string, Record<string, { input?: { properties?: Record<string, unknown> } }> | string>
    const request = Object.values(groups).flatMap(g => (typeof g === 'object' ? [g['/v1/request']] : [])).find(Boolean)
    expect(REQUEST_TAKES_DESIGN).toBe(!!request?.input?.properties && 'design' in request.input.properties)
  })
})

describe('the list', () => {
  it('reads the list the console server passes on (server/visuals.ts visualsList: no body)', () => {
    expect(parseVisuals(answer([mock, flow]), 'SHOP-7')).toEqual([mock, flow])
  })

  it('refuses another item, and skips entries of an unknown kind or name', () => {
    expect(parseVisuals(answer([mock]), 'SHOP-8')).toBeNull()
    expect(parseVisuals({ key: 'SHOP-7' }, 'SHOP-7')).toBeNull()
    expect(parseVisuals(answer([{ ...mock, name: 'explain' }, { ...mock, kind: 'png' }, { ...mock, name: 'Bad Name' }, null, mock]), 'SHOP-7')).toEqual([mock])
  })

  it('builds raw URLs only from the patterns the server forwards', () => {
    expect(visualUrl('SHOP-7', 'mock')).toBe('/v1/items/SHOP-7/visuals/mock')
    for (const [k, n] of [['shop-7', 'mock'], ['SHOP-7', '../x'], ['SHOP-7', 'explain'], ['SHOP-7', ''], ['SHOP-0', 'mock']] as const) {
      expect(visualUrl(k, n)).toBeNull()
    }
  })
})

describe('splitVisuals', () => {
  it('until the request takes a design, an entry named design is an agent proposal', () => {
    expect(splitVisuals([design, mock, flow], false)).toEqual({ design: null, mocks: [design, mock], flows: [flow] })
  })
  it('once it does, the design entry is the person’s and the rest are proposals', () => {
    expect(splitVisuals([mock, design, flow], true)).toEqual({ design, mocks: [mock], flows: [flow] })
    // Only an HTML entry is a design.
    expect(splitVisuals([{ ...design, kind: 'mermaid' }], true).design).toBeNull()
  })
})

const res = (status: number, body: unknown, type = 'application/json') =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': type } })

describe('fetchVisuals', () => {
  it.each([
    [200, answer([mock]), { state: 'ok', visuals: [mock] }],
    [200, answer([]), { state: 'ok', visuals: [] }],
    [404, { error: { code: 'not-found', message: 'no such action' } }, { state: 'none' }],
    [403, { error: 'mocks are only shown on this computer' }, { state: 'local-only' }],
    [503, { error: 'no console API key on this machine' }, { state: 'off' }],
    [502, { error: 'factory unreachable' }, { state: 'unavailable' }],
    [200, { key: 'OTHER-1', visuals: [] }, { state: 'unavailable' }],
  ])('%i gives the right state', async (status, body, want) => {
    const urls: string[] = []
    const got = await fetchVisuals('SHOP-7', async u => { urls.push(u); return res(status, body) })
    expect(got).toEqual(want)
    expect(urls).toEqual(['/v1/items/SHOP-7/visuals'])
  })

  it('never throws, and never reads a key that is not one', async () => {
    expect(await fetchVisuals('SHOP-7', async () => { throw new TypeError('offline') })).toEqual({ state: 'unavailable' })
    expect(await fetchVisuals('../x', async () => { throw new Error('read') })).toEqual({ state: 'unavailable' })
  })

  it('reads a flow as text only', async () => {
    expect(await fetchFlowText('SHOP-7', 'flow', async () => res(200, 'graph TD; A-->B', 'text/plain; charset=utf-8'))).toBe('graph TD; A-->B')
    expect(await fetchFlowText('SHOP-7', 'flow', async () => res(200, '<p>x</p>', 'text/html'))).toBeNull()
    expect(await fetchFlowText('SHOP-7', 'flow', async () => res(404, {}))).toBeNull()
  })
})
