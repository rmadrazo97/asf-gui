// The Pipeline screen draws any blueprint, not only the core pack's: the core pack (through the stub factory), a
// seeded 60-stage one, a malformed one and one whose stage ids are Object.prototype members (answered in the browser
// with page.route), at 1440 and 390 px. Each shows its nodes, logs no console error and does not overflow the page.
// ELK runs in a web worker. PIPELINE_SHOTS=<folder> saves a screenshot of each.
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { BLUEPRINT_CASES, PROTO_BLUEPRINT, randomBlueprint } from '../src/fixtures/v1-pipeline-cases.ts'
import { PIPELINE } from '../src/fixtures/v1-pipeline.ts'
import { overflowing } from './overflowing.ts'

const MALFORMED = BLUEPRINT_CASES.find(c => c.name === 'malformed stages and edges')!.raw
const SIXTY = randomBlueprint(60)

const CASES: { name: string; answer: unknown | null; stage: string; count: number }[] = [
  { name: 'core', answer: null, stage: 'verify', count: 8 },
  { name: 'sixty', answer: SIXTY, stage: SIXTY.stages[0].id, count: 60 },
  { name: 'malformed', answer: MALFORMED, stage: 'gated', count: 7 },
  { name: 'proto-ids', answer: PROTO_BLUEPRINT, stage: 'toString', count: 5 },
]
const VERIFY_LINE = PIPELINE.stages.find(s => s.id === 'verify')!.lines[0]

async function shot(page: Page, name: string) {
  const dir = process.env.PIPELINE_SHOTS
  if (dir) await page.screenshot({ path: join(dir, `pipe-build-${name}.png`) })
}

for (const width of [1440, 390] as const) {
  test.describe(`Pipeline at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' })

    for (const c of CASES) {
      test(`${c.name}: nodes render, no console error, no overflow`, async ({ page }) => {
        const errors: string[] = []
        page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
        page.on('pageerror', e => errors.push(String(e)))
        const workers: string[] = []
        page.on('worker', w => workers.push(w.url()))
        if (c.answer) await page.route('**/v1/pipeline', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(c.answer) }))
        await page.goto('/#app/shop/pipeline')
        await expect(page.locator(`[data-stage="${c.stage}"]`)).toBeVisible()
        await expect(page.locator('.react-flow__node-stage')).toHaveCount(c.count)
        // Every drawn edge has a path.
        const paths = await page.locator('.react-flow__edge-path').evaluateAll(els => els.map(e => e.getAttribute('d') ?? ''))
        expect(paths.length).toBeGreaterThan(0)
        expect(paths.filter(d => !d || d.includes('NaN'))).toEqual([])
        await page.waitForTimeout(400)
        expect(await overflowing(page, ['main.page', '.pl', '.pl-bar', '.pl-main'])).toEqual([])
        await shot(page, `${c.name}-${width}`)
        await page.locator(`[data-stage="${c.stage}"]`).click()
        await expect(page.locator(`[data-panel="${c.stage}"]`)).toBeVisible()
        await page.waitForTimeout(500)
        expect(await overflowing(page, ['main.page', '.pl', '.pl-side'])).toEqual([])
        await shot(page, `${c.name}-${width}-panel`)
        if (c.name === 'malformed') await expect(page.locator('[data-pipeline-note]').first()).toBeVisible()
        await expect(page.locator('[data-screen-error]')).toHaveCount(0)
        expect(workers.filter(u => u.includes('elk-worker'))).toHaveLength(1)
        expect(errors).toEqual([])
      })
    }

    test('core: the selected stage sits beside the panel, and the view fits again when the YAML opens', async ({ page }) => {
      test.skip(width < 1280, 'the panel is a sheet over the canvas on narrow screens')
      const box = async (sel: string) => (await page.locator(sel).boundingBox())!
      const apart = (a: { x: number; width: number }, b: { x: number }) => a.x + a.width <= b.x + 1
      const inside = async () => {
        const c = await box('.pl-canvas')
        const nodes = await page.locator('.react-flow__node-stage').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height] }))
        return nodes.filter(([x, y, w, h]) => x < c.x - 1 || y < c.y - 1 || x + w > c.x + c.width + 1 || y + h > c.y + c.height + 1)
      }
      await page.goto('/#app/shop/pipeline')
      await expect(page.locator('[data-stage="verify"]')).toBeVisible()
      await page.waitForTimeout(500)
      expect(await inside()).toEqual([])
      for (const id of ['verify', 'merge']) {
        await page.locator(`[data-stage="${id}"]`).click()
        await page.waitForTimeout(600)
        expect(apart(await box(`[data-stage="${id}"]`), await box('.pl-side')), id).toBe(true)
      }
      await page.locator('[data-close]').click()
      await page.locator('[data-filter="split"]').click()
      await page.waitForTimeout(600)
      expect(await inside()).toEqual([])
      await page.locator(`[data-l="${VERIFY_LINE}"]`).click()
      await page.waitForTimeout(600)
      expect(apart(await box('[data-stage="verify"]'), await box('.pl-side'))).toBe(true)
      await shot(page, `core-${width}-split-selected`)
    })

    test('core: a stage node opens with Enter, Escape closes the panel and returns to the node', async ({ page }) => {
      await page.goto('/#app/shop/pipeline')
      const node = page.locator('.react-flow__node[data-id="s:verify"]')
      await expect(node).toBeVisible()
      await expect(node).toHaveAttribute('aria-label', 'Verify')
      await node.focus()
      await page.keyboard.press('Enter')
      await expect(page.locator('[data-panel="verify"] h2')).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(page.locator('[data-panel]')).toHaveCount(0)
      await expect(node).toBeFocused()
    })

    test('core: Event runs and One-step runs on', async ({ page }) => {
      await page.goto('/#app/shop/pipeline')
      await expect(page.locator('[data-stage="verify"]')).toBeVisible()
      await page.locator('[data-group="g-evt"]').click()
      await page.locator('[data-group="g-oth"]').click()
      await expect(page.locator('.react-flow__node-stage')).toHaveCount(15)
      await page.waitForTimeout(600)
      expect(await overflowing(page, ['main.page', '.pl', '.pl-main'])).toEqual([])
      await shot(page, `core-${width}-all-groups`)
    })

    test('core: Diagram + YAML, dark', async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'dark' })
      await page.goto('/#app/shop/pipeline')
      await expect(page.locator('[data-stage="verify"]')).toBeVisible()
      await page.locator('[data-filter="split"]').click()
      await page.locator('[data-stage="verify"]').click()
      await expect(page.locator('[data-panel="verify"]')).toBeVisible()
      await page.waitForTimeout(600)
      expect(await overflowing(page, ['main.page', '.pl', '.pl-main'])).toEqual([])
      await shot(page, `core-${width}-split-dark`)
    })
  })
}
