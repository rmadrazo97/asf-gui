import { describe, expect, it } from 'vitest'
import { needSplit } from '../inbox.ts'
import { toConsoleData } from '../live.ts'
import { CONFIG, CONFIG_PLAIN, item, NEEDS, NOW, STATUS } from './fixtures.ts'
import { addAppTexts, appLabel, contextPairs, edgePath, graphLayout, litWith, PALETTE, setColors, toApps } from './model.ts'

const apps = (over: Parameters<typeof toConsoleData>[0] = { status: STATUS, needs: NEEDS, config: CONFIG }, why = {}) =>
  toApps(toConsoleData(over, NOW, why), NOW)
const byId = (list: ReturnType<typeof toApps>, id: string) => list.find(a => a.id === id)!

describe('appLabel', () => {
  it('is apps.<app>.display.name when set, else the id; a blank or non-string name and an unknown app give the id', () => {
    const config = { ...CONFIG, apps: [
      { name: 'web-shop', display: { color: 'teal', name: 'Web Shop' } },
      { name: 'docs-site', display: { name: '   ' } },
      { name: 'billing-api', display: { name: 42 } },
    ] }
    expect(appLabel('web-shop', config)).toBe('Web Shop')
    expect(appLabel('docs-site', config)).toBe('docs-site')
    expect(appLabel('billing-api', config)).toBe('billing-api')
    expect(appLabel('other', config)).toBe('other')
    expect(appLabel('web-shop', null)).toBe('web-shop')
    expect(appLabel('web-shop', CONFIG)).toBe('web-shop')
  })
})

describe('setColors', () => {
  it('holds only the colours the config sets, never a picked one', () => {
    expect([...setColors(CONFIG)]).toEqual([['billing-api', 'teal'], ['docs-site', 'rose']])
    expect(setColors(CONFIG_PLAIN).size).toBe(0)
    expect(setColors(null).size).toBe(0)
    // A colour the console does not know is no colour.
    expect(setColors({ ...CONFIG, apps: [{ name: 'web-shop', display: { color: 'purple' } }] }).size).toBe(0)
  })
})

describe('toApps', () => {
  it('has one card per app of the config, in its order, with its repo', () => {
    const list = apps()
    expect(list.map(a => [a.id, a.repo])).toEqual([
      ['billing-api', 'acme/billing-api'], ['web-shop', 'acme/web-shop'], ['docs-site', 'acme/docs-site'],
    ])
  })

  it('takes the colour and links from the config, both ways round, and drops unknown or self links', () => {
    const list = apps()
    expect(list.map(a => a.color)).toEqual(['teal', PALETTE[1], 'rose'])
    expect(byId(list, 'billing-api').related).toEqual(['web-shop'])
    expect(byId(list, 'web-shop').related).toEqual(['billing-api'])
    expect(byId(list, 'docs-site').related).toEqual([])
    expect(contextPairs(list)).toEqual([['billing-api', 'web-shop']])
  })

  it('without display or related (an older factory) gives the palette by order and no links', () => {
    const list = apps({ status: STATUS, needs: NEEDS, config: CONFIG_PLAIN })
    expect(list.map(a => a.color)).toEqual(PALETTE.slice(0, 3))
    expect(list.every(a => a.related.length === 0)).toBe(true)
    // An unknown colour name is ignored too.
    const odd = { ...CONFIG_PLAIN, apps: [{ ...CONFIG_PLAIN.apps[0], display: { color: 'chartreuse' } }] }
    expect(apps({ status: STATUS, needs: NEEDS, config: odd })[0].color).toBe(PALETTE[0])
  })

  it('counts what is for you, running, done in the last 7 days (not taken back) and failed', () => {
    const list = apps()
    expect(byId(list, 'billing-api').counts).toEqual({ forYou: 1, running: 1, done7d: 1, failed: 0 })
    // web-shop's one row is a failed run: it counts as failed, never as for you (the pill's and the badge's split).
    expect(byId(list, 'web-shop').counts).toEqual({ forYou: 0, running: 0, done7d: 1, failed: 1 })
    expect(byId(list, 'docs-site').counts).toEqual({ forYou: 1, running: 0, done7d: 0, failed: 0 })
  })

  it('says running, failed run, needs you or idle, in that order of weight', () => {
    const list = apps()
    expect(list.map(a => a.state)).toEqual(['running', 'failed', 'needs-you'])
    const quiet = apps({ status: { ...STATUS, items: [], merged: [], liveStep: null }, needs: { ...NEEDS, rows: [] }, config: CONFIG })
    expect(quiet.map(a => a.state)).toEqual(['idle', 'idle', 'idle'])
  })

  it('the live line: the step running now with step k of n and the factory\'s percentage; else the failure; else what waits', () => {
    const list = apps()
    expect(byId(list, 'billing-api').live).toEqual({ kind: 'step', live: true, text: 'Building · Invoice totals in cents', step: { k: 3, n: 6 }, percent: 33 })
    expect(byId(list, 'web-shop').live).toEqual({ kind: 'failed', text: 'CI still red after 2 fix rounds' })
    expect(byId(list, 'docs-site').live).toEqual({ kind: 'quiet', text: 'Nothing running · 1 waiting on you' })
  })

  it('a running request that is not the live step still shows, without the spinner', () => {
    const list = apps({ status: { ...STATUS, liveStep: null }, needs: NEEDS, config: CONFIG })
    expect(byId(list, 'billing-api').live).toMatchObject({ kind: 'step', live: false, text: 'Building · Invoice totals in cents' })
  })

  it('the last change is the newest updatedAt of its requests', () => {
    const list = apps()
    expect(byId(list, 'billing-api').changedAt).toBe(STATUS.items[0].updatedAt)
    expect(byId(list, 'docs-site').changedAt).toBeNull()
  })

  it('a read that did not answer gives unknown counts, never 0', () => {
    const list = apps({ status: { ...STATUS, merged: undefined }, needs: null, config: CONFIG }, { 'needs-you': 'failed' })
    expect(byId(list, 'web-shop').counts).toEqual({ forYou: null, running: 0, done7d: null, failed: null })
    expect(byId(list, 'docs-site').live).toEqual({ kind: 'quiet', text: 'Nothing running' })
  })

  it('running follows the run and the live step, not the item state; for-you counts add up', () => {
    const status = {
      ...STATUS,
      items: [
        // The live step, whose run waits on CI: running. An item state of running with a waiting run: not running.
        { ...STATUS.items[0], runState: 'waiting' },
        item({ key: 'SHOP-4', app: 'web-shop', state: 'running', runState: 'running', title: 'Sizes', updatedAt: STATUS.items[0].updatedAt }),
        item({ key: 'DOCS-2', app: 'docs-site', state: 'running', runState: 'waiting', title: 'Index', updatedAt: STATUS.items[0].updatedAt }),
      ],
    }
    const data = toConsoleData({ status, needs: NEEDS, config: CONFIG }, NOW)
    const list = toApps(data, NOW)
    expect(Object.fromEntries(list.map(a => [a.id, a.counts.running]))).toEqual({ 'billing-api': 1, 'web-shop': 1, 'docs-site': 0 })
    expect(byId(list, 'billing-api').live).toMatchObject({ kind: 'step', live: true })
    expect(byId(list, 'docs-site').state).not.toBe('running')
    const sum = list.reduce((n, a) => n + (a.counts.forYou ?? 0), 0)
    expect(sum).toBe(needSplit(data)!.need)
  })

  it('done 7d is a floor when the factory\'s merged list is full and all of it is in the week', () => {
    expect(apps().every(a => !a.doneFloor)).toBe(true)
    const row = STATUS.merged!.find(i => i.app === 'web-shop')!
    const full = Array.from({ length: 20 }, (_, n) => ({ ...row, key: `GH-${500 + n}` }))
    const capped = apps({ status: { ...STATUS, merged: full }, needs: NEEDS, config: CONFIG })
    expect(byId(capped, 'web-shop')).toMatchObject({ counts: { done7d: 20 }, doneFloor: true })
    // One row older than the week: the list reaches past it, so the count is whole.
    const old = full.map((r, n) => n === 19 ? { ...r, updatedAt: new Date(NOW - 8 * 24 * 3600_000).toISOString() } : r)
    expect(byId(apps({ status: { ...STATUS, merged: old }, needs: NEEDS, config: CONFIG }), 'web-shop')).toMatchObject({ counts: { done7d: 19 }, doneFloor: false })
  })

  it('without the config, the apps its requests name still show', () => {
    const list = apps({ status: STATUS, needs: NEEDS, config: null })
    expect(list.map(a => [a.id, a.repo])).toEqual([['billing-api', null], ['web-shop', null], ['docs-site', null]])
  })
})

describe('hover and graph', () => {
  it('keeps the hovered app and its links lit', () => {
    const list = apps()
    expect(litWith(list, null)).toBeNull()
    expect([...litWith(list, 'billing-api')!]).toEqual(['billing-api', 'web-shop'])
    expect([...litWith(list, 'docs-site')!]).toEqual(['docs-site'])
  })

  it('lays nodes on an ellipse round the centre and bows edges away from it', () => {
    const { hub, nodes } = graphLayout(['a', 'b', 'c', 'd'], 1000, 560)
    expect(hub).toEqual({ x: 500, y: 280 })
    for (const p of Object.values(nodes)) expect(((p.x - 500) / 360) ** 2 + ((p.y - 280) / 179.2) ** 2).toBeCloseTo(1)
    const e = edgePath(nodes.a, nodes.b, hub)
    expect(e.d).toMatch(/^M[\d.]+,[\d.]+ Q[\d.-]+,[\d.-]+ [\d.]+,[\d.]+$/)
    expect(Math.hypot(e.mid.x - hub.x, e.mid.y - hub.y)).toBeGreaterThan(Math.hypot((nodes.a.x + nodes.b.x) / 2 - hub.x, (nodes.a.y + nodes.b.y) / 2 - hub.y))
    expect(edgePath({ x: 1, y: 1 }, { x: 1, y: 1 }, hub).length).toBe(0)
    expect(graphLayout([], 0, 0).nodes).toEqual({})
  })
})

describe('add an app', () => {
  it('the CLI and MCP texts name the repo, colour and link; the YAML is what the pull request adds', () => {
    const t = addAppTexts({ repo: 'acme/billing-api', id: 'billing-api', color: 'teal', related: 'web-shop' })
    expect(t.cli).toBe('factory onboard https://github.com/acme/billing-api --name billing-api --color teal --related web-shop')
    expect(JSON.parse(t.mcp)).toEqual({ repo: 'https://github.com/acme/billing-api', name: 'billing-api', display: { color: 'teal' }, related: ['web-shop'] })
    expect(t.prompt).toContain('with the name billing-api')
    expect(t.prompt).toContain("I accept the estimate; don't accept it for me.")
    expect(t.yaml).toContain('  billing-api:\n    repo: github.com/acme/billing-api\n    display: { color: teal }\n    related: [web-shop]')
    expect(t.refresh).toBe('factory config --refresh')
    const plain = addAppTexts({ repo: 'a/b', id: 'b', color: 'blue', related: null })
    expect(plain.cli).toBe('factory onboard https://github.com/a/b --name b --color blue')
    expect(JSON.parse(plain.mcp)).toEqual({ repo: 'https://github.com/a/b', name: 'b', display: { color: 'blue' } })
  })
})
