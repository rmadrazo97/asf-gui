// The Pipeline screen draws any blueprint, not only the core pack's: the core pack (through the stub factory), a
// seeded 60-stage one and a malformed one (answered in the browser with page.route), at 1440 and 390 px. Each shows its
// nodes, logs no console error and does not overflow the page. PIPELINE_SHOTS=<folder> saves a screenshot of each.
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { BLUEPRINT_CASES, randomBlueprint } from '../src/fixtures/v1-pipeline-cases.ts'
import { overflowing } from './overflowing.ts'

const MALFORMED = BLUEPRINT_CASES.find(c => c.name === 'malformed stages and edges')!.raw
const SIXTY = randomBlueprint(60)

const CASES: { name: string; answer: unknown | null; stage: string; count: number }[] = [
  { name: 'core', answer: null, stage: 'verify', count: 8 },
  { name: 'sixty', answer: SIXTY, stage: SIXTY.stages[0].id, count: 60 },
  { name: 'malformed', answer: MALFORMED, stage: 'gated', count: 7 },
]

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
        expect(errors).toEqual([])
      })
    }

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
