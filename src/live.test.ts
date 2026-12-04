import { describe, expect, it } from 'vitest'
import type { ConfigResponse, DigestResponse, NeedsYouResponse, StatusResponse } from './api.ts'
import { ago, duration, fetchApiPort, fetchLive, heartValue, REFRESH_MS, repoName, toConsoleData, toHeart, toItem, toNeed, toRun } from './live.ts'

const NOW = Date.parse('2026-12-04T14:00:00Z')
const minAgo = (m: number) => new Date(NOW - m * 60_000).toISOString()

const status: StatusResponse = {
  owner: 'owner', app: 'asf-gui', mode: 'local', harness: 'claude 2.1.336', pack: 'v0.8.0',
  dailyRuns: { used: 4, limit: 10 },
  lines: [
    { name: 'postgres', level: 'ok', value: 'ok', detail: 'unix socket' },
    { name: 'vm', level: 'fail', value: 'down', detail: null },
    { name: 'export', level: 'off', value: 'off' },
  ],
  items: [
    {
      key: 'GH-14', app: 'asf-gui', title: 'Overview reads /v1/status', state: 'running', route: 'spec', runState: 'running',
      waitKind: null, agent: 'core:build', prNumber: null, reviewTier: null, updatedAt: minAgo(2),
      steps: [
        { step: 'triage', state: 'done', startedAt: minAgo(30), endedAt: new Date(NOW - 30 * 60_000 + 38_000).toISOString(), note: 'route spec' },
        { step: 'build', state: 'running', startedAt: minAgo(11), endedAt: null },
        { step: 'verify', state: 'pending' },
      ],
    },
    {
      key: 'GH-8', app: 'asf-gui', title: null, state: 'failed', route: null, runState: 'failed', waitKind: null,
      agent: null, prNumber: 29, reviewTier: null, failReason: 'checks', updatedAt: minAgo(300),
    },
  ],
  runs: [
    { runId: 'r-1', itemKey: 'GH-14', agent: 'core:build', step: 'build', state: 'running', startedAt: minAgo(11), endedAt: null, costUsd: null, isolation: 'poc-vm', egress: 'open' },
    { runId: 'r-0', itemKey: null, agent: 'core:context-review', step: 'schedule', state: 'done', startedAt: minAgo(60), endedAt: new Date(NOW - 60 * 60_000 + 40_000).toISOString(), costUsd: 0.412, isolation: 'poc-vm', egress: 'open' },
  ],
  agents: [{ name: 'core:build', description: 'Builds on factory/** branches', state: 'running' }],
}

const needs: NeedsYouResponse = {
  rows: [
    { kind: 'accept', itemKey: 'GH-12', title: 'Work board', command: 'factory accept GH-12' },
    { kind: 'review', itemKey: 'GH-13', command: 'gh pr review 31 --approve', prNumber: 31, reviewTier: 'approve-merge' },
    { kind: 'raised', itemKey: 'GH-15', title: 'must not show', detail: 'by security:scanner', command: 'factory accept GH-15' },
  ],
}

const digest: DigestResponse = {
  heartbeat: [
    { metric: 'lead time, median', value: 3.42, unit: 'hours', events: 9, trend: [6, 5, 3.4] },
    { metric: 'merge rate', value: 75, unit: 'percent', note: '8 events', trend: [75] },
    { metric: 'health-gate trips', value: null, unit: 'count', trend: null },
  ],
  events: [{ at: '2026-12-04T13:51:00Z', kind: 'brief.accepted', text: 'GH-14 accepted' }],
}

const config: ConfigResponse = {
  appliedSha: '4c1e9a07b2d3e5f6a7b8',
  controlRepo: { owner: 'owner', name: 'factory-control' },
  files: [{ path: '.factory/factory.yaml', text: 'spec: {}' }, { path: '~/.config/asf/service.yaml · deploy', text: 'deploy: {}' }],
  modules: [{ id: 'TRG', what: 'Schedules', on: true, switch: 'deploy.schedules' }],
}

describe('response mapping', () => {
  it('maps the four responses onto the six views', () => {
    const d = toConsoleData({ status, needs, digest, config }, NOW)
    expect(d).toMatchObject({ owner: 'owner', app: 'asf-gui', pack: 'v0.8.0', harness: 'claude 2.1.336', dailyRuns: '4/10', applied: '4c1e9a07b2d3', controlRepo: 'owner/factory-control' })
    expect(d.items).toHaveLength(2)
    expect(d.needs.map(n => n.key)).toEqual(['GH-12', 'GH-13', 'GH-15'])
    expect(d.runs.map(r => r.id)).toEqual(['r-1', 'r-0'])
    expect(d.agents).toEqual([{ name: 'core:build', does: 'Builds on factory/** branches', state: 'running', note: '' }])
    expect(d.health).toEqual([
      { name: 'postgres', tone: 'ok', value: 'ok', detail: 'unix socket' },
      { name: 'vm', tone: 'bad', value: 'down', detail: '' },
      { name: 'export', tone: 'mute', value: 'off', detail: '' },
    ])
    expect(Object.keys(d.files)).toEqual(['.factory/factory.yaml', '~/.config/asf/service.yaml · deploy'])
    expect(d.modules).toEqual(config.modules)
    expect(d.events).toHaveLength(1)
    expect(d.events[0][1]).toBe('brief.accepted')
    expect(d.events[0][0]).toMatch(/^\d\d:\d\d$/)
  })

  it('maps an open item with its steps', () => {
    const i = toItem(status.items[0], NOW)
    expect(i).toMatchObject({ key: 'GH-14', state: 'running', run: 'running', route: 'spec', agent: 'core:build', pr: null, wait: null, updated: '2 min ago' })
    expect(i.steps).toEqual([
      { name: 'triage', mark: 'ok', took: '38 s', note: 'route spec' },
      { name: 'build', mark: 'run', took: '11 min so far', note: '' },
      { name: 'verify', mark: 'todo', took: '', note: '' },
    ])
  })

  it('degrades missing item fields instead of inventing them', () => {
    const i = toItem(status.items[1], NOW)
    expect(i).toMatchObject({ title: '(no title)', route: null, agent: '—', pr: 29, reason: 'checks', updated: '5 h ago', steps: [] })
  })

  it('maps needs-you rows and never shows a title for agent-raised items', () => {
    expect(toNeed(needs.rows[0])).toEqual({ kind: 'accept', key: 'GH-12', text: 'Accept the brief for "Work board"', cmd: 'factory accept GH-12', sev: 'warn' })
    expect(toNeed(needs.rows[1]).text).toBe('Approve and merge pull request #31 (tier approve-merge)')
    const raised = toNeed(needs.rows[2])
    expect(raised).toMatchObject({ sev: 'bad', cmd: 'factory accept GH-15' })
    expect(raised.text).not.toContain('must not show')
  })

  it('maps runs with duration and cost', () => {
    expect(toRun(status.runs[0], NOW)).toMatchObject({ key: 'GH-14', took: '11 min', cost: '—' })
    expect(toRun(status.runs[1], NOW)).toMatchObject({ key: '—', took: '40 s', cost: '$0.41', state: 'done' })
  })

  it('formats heartbeat rows by unit', () => {
    expect(toHeart(digest.heartbeat[0])).toEqual({ label: 'lead time, median', value: '3.4 h', note: '9 events', trend: [6, 5, 3.4] })
    // A one-point trend can't draw a line.
    expect(toHeart(digest.heartbeat[1])).toEqual({ label: 'merge rate', value: '75%', note: '8 events', trend: null })
    expect(toHeart(digest.heartbeat[2])).toEqual({ label: 'health-gate trips', value: '—', note: 'not measured', trend: null })
    expect(heartValue({ metric: 'cost', value: 1.375, unit: 'usd' })).toBe('$1.38')
  })

  it('formats times', () => {
    expect(ago(minAgo(0.5), NOW)).toBe('just now')
    expect(ago(minAgo(60 * 30), NOW)).toBe('yesterday')
    expect(ago(minAgo(60 * 24 * 3), NOW)).toBe('3 days ago')
    expect(ago('nonsense', NOW)).toBe('—')
    expect(duration(minAgo(90), minAgo(0), NOW)).toBe('1.5 h')
    expect(duration(null, null, NOW)).toBe('')
  })

  it('tolerates missing lists', () => {
    const d = toConsoleData({
      status: { owner: 'o', app: 'a', mode: 'local' } as unknown as StatusResponse,
      needs: {} as NeedsYouResponse, digest: {} as DigestResponse, config: { appliedSha: null } as ConfigResponse,
    }, NOW)
    expect(d).toMatchObject({ items: [], needs: [], runs: [], agents: [], heart: [], health: [], events: [], modules: [], files: {}, applied: '—', dailyRuns: '—', controlRepo: '—' })
  })
})

describe('fetchLive', () => {
  it('POSTs the four read-only actions to the same-origin proxy', async () => {
    const calls: [string, RequestInit | undefined][] = []
    const bodies: Record<string, unknown> = { '/v1/status': status, '/v1/needs-you': needs, '/v1/digest': digest, '/v1/config': config }
    const f = async (url: string, init?: RequestInit) => {
      calls.push([url, init])
      return new Response(JSON.stringify(bodies[url]), { status: 200 })
    }
    const d = await fetchLive(f, NOW)
    expect(calls.map(c => c[0]).sort()).toEqual(['/v1/config', '/v1/digest', '/v1/needs-you', '/v1/status'])
    expect(calls.every(c => c[1]?.method === 'POST')).toBe(true)
    expect(d.items).toHaveLength(2)
    expect(REFRESH_MS).toBe(15_000)
  })

  it('rejects when the factory is unreachable or answers with an error', async () => {
    await expect(fetchLive(async () => { throw new TypeError('fetch failed') }, NOW)).rejects.toThrow()
    await expect(fetchLive(async () => new Response('{"error":"factory unreachable"}', { status: 502 }), NOW)).rejects.toThrow(/502/)
  })
})

describe('which factory', () => {
  it('names the control repo as owner/name, or a dash when missing', () => {
    expect(repoName({ owner: 'o', name: 'n' })).toBe('o/n')
    expect(repoName(null)).toBe('—')
    expect(repoName(undefined)).toBe('—')
    expect(repoName({ owner: '', name: 'n' })).toBe('—')
  })

  it('reads the API port from the proxy, or null when it is unknown', async () => {
    const seen: string[] = []
    const ok = async (url: string) => { seen.push(url); return new Response('{"apiPort":7471}', { status: 200 }) }
    expect(await fetchApiPort(ok)).toBe(7471)
    expect(seen).toEqual(['/_console.json'])
    expect(await fetchApiPort(async () => new Response('{"apiPort":"x"}', { status: 200 }))).toBeNull()
    expect(await fetchApiPort(async () => new Response('nope', { status: 404 }))).toBeNull()
    expect(await fetchApiPort(async () => { throw new TypeError('fetch failed') })).toBeNull()
  })
})
