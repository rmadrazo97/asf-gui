// The ELK worker's failures: a worker that errors (a script that fails to load) or sends a message that cannot be read
// settles every pending layout through the page's ELK at once, not after the 20 s timeout, and later layouts stay in
// the page. A fake Worker that never answers stands in for the browser's.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

class FakeWorker extends EventTarget {
  static made: FakeWorker[] = []
  posted: unknown[] = []
  terminated = false
  onmessage: ((e: MessageEvent) => void) | null = null
  url: string
  constructor(url: string) { super(); this.url = url; FakeWorker.made.push(this) }
  postMessage(m: unknown) { this.posted.push(m) }
  terminate() { this.terminated = true }
}

const blueprint = (n: number) => ({ start: 's0', stages: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, to: i + 1 < n ? `s${i + 1}` : 'end' })) })

async function load() {
  vi.resetModules()
  const layout = await import('./pipelineLayout.ts')
  const pipeline = await import('./pipeline.ts')
  const draw = (n: number) => {
    const p = pipeline.toPipeline(blueprint(n))
    const groups = pipeline.groupsFor(p.stages)
    return layout.layoutPipeline(p, groups, Object.fromEntries(groups.map(g => [g.id, true])))
  }
  return { layout, draw }
}

/** Node's setImmediate, which fake timers leave alone. */
const tick = (globalThis as unknown as { setImmediate: (f: () => void) => void }).setImmediate

/** Polls without timers (they may be fake). */
async function until(ok: () => boolean) {
  for (let i = 0; i < 500 && !ok(); i++) await new Promise<void>(r => tick(r))
  expect(ok()).toBe(true)
}

const layoutsPosted = (w: FakeWorker) => w.posted.filter(m => (m as { cmd?: string }).cmd === 'layout').length

beforeEach(() => { FakeWorker.made = []; vi.stubGlobal('Worker', FakeWorker) })
afterEach(() => { vi.unstubAllGlobals() })

describe.each(['error', 'messageerror'])('the ELK worker fires %s', type => {
  it('every pending layout settles in the page at once, and later ones never touch the worker', async () => {
    const { layout, draw } = await load()
    const t0 = performance.now()
    const a = draw(3)
    const b = draw(5)
    await vi.waitFor(() => expect(FakeWorker.made[0] && layoutsPosted(FakeWorker.made[0])).toBe(2))
    const w = FakeWorker.made[0]
    w.dispatchEvent(new Event(type))
    const [la, lb] = await Promise.all([a, b])
    expect(performance.now() - t0).toBeLessThan(layout.WORKER_TIMEOUT_MS / 4)
    expect(la.nodes.filter(n => n.node.kind === 'stage')).toHaveLength(3)
    expect(lb.nodes.filter(n => n.node.kind === 'stage')).toHaveLength(5)
    expect(w.terminated).toBe(true)
    const c = await draw(2)
    expect(c.nodes.filter(n => n.node.kind === 'stage')).toHaveLength(2)
    expect(layoutsPosted(w)).toBe(2)
    expect(FakeWorker.made).toHaveLength(1)
  })
})

it('a timed-out layout drops the worker and settles the other pending layouts at once', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    const { layout, draw } = await load()
    const a = draw(3)
    await until(() => !!FakeWorker.made[0] && layoutsPosted(FakeWorker.made[0]) === 1)
    vi.advanceTimersByTime(layout.WORKER_TIMEOUT_MS / 2)
    const b = draw(4)
    await until(() => layoutsPosted(FakeWorker.made[0]) === 2)
    // Only the first layout's timer runs out; the second settles with it, not 10 s later (its timer never fires).
    vi.advanceTimersByTime(layout.WORKER_TIMEOUT_MS / 2)
    vi.useRealTimers()
    const [la, lb] = await Promise.all([a, b])
    expect([la.nodes.length, lb.nodes.length]).toEqual([5, 6])
    expect(FakeWorker.made[0].terminated).toBe(true)
  } finally { vi.useRealTimers() }
})
