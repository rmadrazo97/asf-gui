// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { BLUEPRINT_CASES, PROTO_BLUEPRINT, PROTO_IDS } from '../../fixtures/v1-pipeline-cases.ts'
import { BLUEPRINT_YAML, PIPELINE, PIPELINE_FIRST_LINE } from '../../fixtures/v1-pipeline.ts'
import type { Fetch } from '../../useItemDetail.ts'
import { AppPipeline } from './PipelineScreen.tsx'

afterEach(cleanup)

// jsdom has no ResizeObserver or DOMMatrixReadOnly, which React Flow uses.
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
  globalThis.DOMMatrixReadOnly ??= class { m22 = 1; constructor() {} } as unknown as typeof DOMMatrixReadOnly
})

/** A stage's lines in the fixture, file numbering. */
const linesOf = (id: string) => PIPELINE.stages.find(s => s.id === id)!.lines
const lineEl = (c: HTMLElement, id: string) => c.querySelector(`[data-yaml] [data-l="${linesOf(id)[0]}"]`)!
const nodeEl = (c: HTMLElement, id: string) => [...c.querySelectorAll<HTMLElement>('.react-flow__node')].find(n => n.getAttribute('data-id') === `s:${id}`)

const json = (status: number, b: unknown) => new Response(JSON.stringify(b), { status })
const answering = (body: unknown, status = 200): { f: Fetch; calls: { path: string; body: unknown }[] } => {
  const calls: { path: string; body: unknown }[] = []
  const f: Fetch = async (path, init) => { calls.push({ path, body: JSON.parse(String(init?.body)) }); return json(status, body) }
  return { f, calls }
}

describe('Pipeline screen', () => {
  it('reads POST /v1/pipeline {app} and shows the bar, the groups and the source', async () => {
    const { f, calls } = answering(PIPELINE)
    const { container } = render(<AppPipeline app="shop" live f={f} />)
    expect(container.querySelector('[data-loading="pipeline"]')).toBeTruthy()
    await waitFor(() => expect(container.querySelector('[data-group="g-req"]')).toBeTruthy())
    expect(calls).toEqual([{ path: '/v1/pipeline', body: { app: 'shop' } }])
    expect([...container.querySelectorAll('[data-group]')].map(b => [b.textContent, b.getAttribute('aria-pressed')]))
      .toEqual([['Request runs', 'true'], ['Event runs', 'false'], ['One-step runs', 'false']])
    expect(container.querySelector('.pl-src')?.textContent).toBe('Source .factory/factory.yaml')
    expect(container.querySelector('[data-edit-github]')?.getAttribute('href')).toBe(PIPELINE.source.url)
    expect(container.querySelector('h1')?.textContent).toBe('shop · Pipeline')
    // The nodes come once ELK has laid them out.
    await waitFor(() => expect(container.querySelector('[data-stage="verify"]')).toBeTruthy())
    expect(container.querySelector('[data-stage="verify"] [data-count]')?.textContent).toBe('1 now')
    expect(container.querySelector('[data-stage="conflict-fix"] [data-not-counted]')?.textContent).toBe('counted with Fix')
    expect(container.querySelector('[data-stage="review"] [data-not-counted]')?.textContent).toBe('counted with Verify')
    expect(container.querySelector('[data-stage="merge"] [data-count]')?.textContent).toBe('3 waiting')
    expect(container.querySelector('[data-stage="conflict-fix"] [data-count]')).toBeNull()
    expect(container.querySelector('[data-stage="event-fix"]')).toBeNull()
  })

  it('Diagram + YAML: a stage line selects it, the panel shows it, and a next stage in the panel selects that one', async () => {
    const { f } = answering(PIPELINE)
    const { container, getByLabelText } = render(<AppPipeline app="shop" live f={f} />)
    await waitFor(() => expect(container.querySelector('[data-filter="split"]')).toBeTruthy())
    expect(container.querySelector('[data-yaml]')).toBeNull()
    fireEvent.click(container.querySelector('[data-filter="split"]')!)
    const rows = container.querySelectorAll('[data-yaml] [data-l]')
    expect(rows).toHaveLength(BLUEPRINT_YAML.trimEnd().split('\n').length)
    // The YAML pane numbers the file's lines: the blueprint block starts at firstLine.
    expect(rows[0].getAttribute('data-l')).toBe(String(PIPELINE_FIRST_LINE))
    fireEvent.click(lineEl(container, 'verify'))
    const panel = () => container.querySelector('[data-panel]')
    expect(panel()?.getAttribute('data-panel')).toBe('verify')
    expect(panel()?.querySelector('h2')?.textContent).toBe('Verify')
    expect([...panel()!.querySelectorAll('.pl-stat b')].map(b => b.textContent)).toEqual(['58', '1', '6 min'])
    expect(panel()!.querySelector('h3')?.textContent).toBe('Last 30 days · shop')
    expect([...panel()!.querySelectorAll('[data-sec="next"] li')].map(li => li.textContent)).toEqual([
      '1End · PR merged or closed', '2Conflict fix (event run) · Conflict (event run)', '3Conflict fix · Conflict with base',
      '4Fix (event run) · Checks failed (event run)', '5Fix · Checks failed', '6End · Checks failed, no fixes left', '7Merge · Checks passed',
    ])
    const [a, b] = linesOf('verify')
    expect(panel()!.querySelector('[data-sec="source"]')?.textContent).toContain('.factory/factory.yaml · blueprint.stages.verify')
    expect(panel()!.querySelector('[data-sec="source"]')?.textContent).toContain(`Lines ${a}–${b}, at 5e1f0c2.`)
    expect(panel()!.querySelector('[data-includes]')?.textContent).toBe('Includes Review agent steps: the factory counts them here.')
    expect(panel()!.querySelector('.pl-sq')?.getAttribute('role')).toBe('img')
    // The stage's lines are highlighted, and marked current.
    const hl = [...container.querySelectorAll('[data-yaml] [data-hl]')].map(l => Number(l.getAttribute('data-l')))
    expect([hl[0], hl.at(-1), hl.length]).toEqual([a, b, b - a + 1])
    expect(container.querySelectorAll('[data-yaml] [aria-current="true"]')).toHaveLength(b - a + 1)

    // A hidden stage picked in the panel turns its group on.
    fireEvent.click(panel()!.querySelector('[data-go="event-fix"]')!)
    expect(panel()?.getAttribute('data-panel')).toBe('event-fix')
    expect(container.querySelector('[data-group="g-evt"]')?.getAttribute('aria-pressed')).toBe('true')
    expect(panel()!.querySelector('[data-includes]')?.textContent).toBe('Includes Conflict fix (event run) steps: the factory counts them here.')
    fireEvent.click(lineEl(container, 'session'))
    expect(panel()!.querySelector('[data-sec="stats"] [data-not-counted]')?.textContent).toContain('Not counted separately')
    expect(panel()!.querySelector('.pl-stat')).toBeNull()
    fireEvent.click(lineEl(container, 'conflict-fix'))
    expect(panel()!.querySelector('[data-not-counted]')?.textContent).toBe('Not counted separately: its steps are counted with Fix.')
    fireEvent.click(lineEl(container, 'merge'))
    expect(panel()?.getAttribute('data-panel')).toBe('merge')
    expect(panel()!.querySelector('.pl-stat')?.textContent).toBe('3waiting now')
    expect(panel()!.querySelector('[data-wait]')?.textContent).toContain('A wait, not a step')

    fireEvent.click(getByLabelText('Close'))
    expect(panel()).toBeNull()
  })

  it.each([
    ['the factory does not serve the action', 404, { error: { code: 'not-found', message: 'no such action' } }, '[data-pipeline-off]', "This factory doesn't serve its pipeline yet."],
    ['the app is unknown', 404, { error: { code: 'not-found', message: 'no such app' } }, '[data-read-unavailable="pipeline"]', 'The factory does not know this app.'],
    ['the blueprint cannot be read', 503, { error: { code: 'unavailable', message: 'the blueprint could not be read' } }, '[data-pipeline-unavailable]', 'The factory could not read its blueprint, so there is no pipeline to show.'],
    ['the step counts cannot be read', 503, { error: { code: 'unavailable', message: 'the step stats could not be read' } }, '[data-pipeline-unavailable]', "The factory could not read this app's step counts. Try again in a moment."],
    ['the factory fails', 500, { error: { code: 'internal' } }, '[data-read-unavailable="pipeline"]', 'Pipeline unavailable: the factory did not answer.'],
  ])('%s', async (_n, status, body, sel, text) => {
    const { f } = answering(body, status)
    const { container } = render(<AppPipeline app="shop" live f={f} />)
    await waitFor(() => expect(container.querySelector(sel)?.textContent).toBe(text))
  })

  it('not live: no read, no sample data', () => {
    const f = vi.fn<Fetch>()
    const { container } = render(<AppPipeline app="shop" live={false} f={f} />)
    expect(container.querySelector('[data-not-live]')?.textContent).toContain('never sample data')
    expect(f).not.toHaveBeenCalled()
  })

  it('offline: unreachable, nothing read', () => {
    const f = vi.fn<Fetch>()
    const { container } = render(<AppPipeline app="shop" live offline f={f} />)
    expect(container.querySelector('[data-read-unavailable="pipeline"]')?.textContent).toBe("Pipeline unavailable: the factory can't be reached.")
    expect(f).not.toHaveBeenCalled()
  })

  it('a malformed blueprint draws what it can and says what it could not', async () => {
    const bad = BLUEPRINT_CASES.find(c => c.name === 'malformed stages and edges')!.raw
    const { f } = answering(bad)
    const { container } = render(<AppPipeline app="shop" live f={f} />)
    await waitFor(() => expect(container.querySelector('[data-stage="ghosted"]')).toBeTruthy())
    expect([...container.querySelectorAll('[data-pipeline-note]')].map(n => n.textContent)).toContain('Ghosted goes to ghost, which is not a stage of this blueprint.')
    expect(container.querySelector('[data-group="g-more"]')?.getAttribute('aria-pressed')).toBe('true')
    expect(container.querySelector('.pl-term[data-kind="unknown"]')?.textContent).toMatch(/unknown: (ghost|phantom)/)
    expect(container.querySelector('[data-edit-github]')).toBeNull()
  })

  it('the legend has "waiting on a person" only when an outcome is waiting', async () => {
    const { f } = answering(PIPELINE)
    const { container } = render(<AppPipeline app="shop" live f={f} />)
    await waitFor(() => expect(container.querySelector('.pl-legend')).toBeTruthy())
    expect(container.querySelector('.pl-legend')?.textContent).not.toContain('waiting on a person')
    cleanup()
    const waiting = { ...PIPELINE, stats: { ...PIPELINE.stats, triage: { ...PIPELINE.stats.triage, recent: ['passed', 'waiting'] } } }
    const again = render(<AppPipeline app="shop" live f={answering(waiting).f} />)
    await waitFor(() => expect(again.container.querySelector('.pl-legend')?.textContent).toContain('waiting on a person'))
  })

  it('keyboard: Enter on a stage node opens its panel with focus on the heading; Escape closes it and returns to the node', async () => {
    const { f } = answering(PIPELINE)
    const { container } = render(<AppPipeline app="shop" live f={f} />)
    await waitFor(() => expect(nodeEl(container, 'verify')).toBeTruthy())
    const node = nodeEl(container, 'verify')!
    expect(node.getAttribute('aria-label')).toBe('Verify')
    expect(node.getAttribute('role')).toBe('button')
    expect(node.getAttribute('aria-expanded')).toBe('false')
    expect(node.tabIndex).toBe(0)
    // Request and End are not tab stops.
    for (const t of container.querySelectorAll<HTMLElement>('.react-flow__node-term')) expect(t.tabIndex).toBe(-1)
    node.focus()
    fireEvent.keyDown(node, { key: 'Enter' })
    const panel = () => container.querySelector('[data-panel]')
    expect(panel()?.getAttribute('data-panel')).toBe('verify')
    expect(document.activeElement).toBe(panel()!.querySelector('h2'))
    expect(nodeEl(container, 'verify')!.getAttribute('aria-expanded')).toBe('true')
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(panel()).toBeNull()
    await waitFor(() => expect(document.activeElement?.getAttribute('data-id')).toBe('s:verify'))
    fireEvent.keyDown(nodeEl(container, 'spec')!, { key: ' ' })
    expect(panel()?.getAttribute('data-panel')).toBe('spec')
  })

  it('the legend is a labelled list, read by screen readers', async () => {
    const { f } = answering(PIPELINE)
    const { container } = render(<AppPipeline app="shop" live f={f} />)
    await waitFor(() => expect(container.querySelector('.pl-legend')).toBeTruthy())
    const legend = container.querySelector('.pl-legend')!
    expect([legend.getAttribute('role'), legend.getAttribute('aria-label'), legend.getAttribute('aria-hidden')]).toEqual(['list', 'Legend', null])
    expect(legend.querySelectorAll('[role="listitem"]')).toHaveLength(4)
  })

  it('stage ids named like Object.prototype members draw and open like any other', async () => {
    const { f } = answering(PROTO_BLUEPRINT)
    const { container } = render(<AppPipeline app="shop" live f={f} />)
    await waitFor(() => expect(container.querySelectorAll('[data-stage]')).toHaveLength(PROTO_IDS.length))
    expect(container.querySelector('[data-stage="toString"] [data-count]')?.textContent).toBe('1 now')
    expect(container.querySelector('[data-stage="__proto__"] [data-count]')?.textContent).toBe('2 in 30d')
    expect(container.querySelector('[data-stage="constructor"] [data-not-counted]')?.textContent).toBe('not counted separately')
    for (const id of PROTO_IDS) {
      fireEvent.click(container.querySelector(`[data-stage="${id}"]`)!)
      expect(container.querySelector('[data-panel]')?.getAttribute('data-panel')).toBe(id)
    }
  })

  it('a stage list cut by the factory says so', async () => {
    const { f } = answering({ ...PIPELINE, stagesTruncated: true })
    const { container } = render(<AppPipeline app="shop" live f={f} />)
    await waitFor(() => expect([...container.querySelectorAll('[data-pipeline-note]')].map(n => n.textContent)).toContain('Only the first 200 stages are drawn.'))
  })

  it('no stages: an empty state', async () => {
    const { f } = answering({ ...PIPELINE, stages: [], stats: {} })
    const { container } = render(<AppPipeline app="shop" live f={f} />)
    await waitFor(() => expect(container.querySelector('[data-pipeline-empty]')?.textContent).toBe('This blueprint has no stages.'))
  })
})
