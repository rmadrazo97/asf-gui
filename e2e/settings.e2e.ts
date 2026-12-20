// Factory settings (#settings) and App settings (#app/shop/settings) through the real console server and the stub
// factory: at 1280 and 390 px in light and dark, every row, its file link at the applied commit, no console error, no
// horizontal overflow; a factory without the operations read (404, a legacy tree) says "Not reported"; the Read-only
// note by keyboard (focus opens it, Escape closes it) and by tap inside the viewport; the prompt is copied.
// SETTINGS_SHOTS=<folder> saves a screenshot of each.
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { SETTINGS_CONFIG } from '../src/fixtures/v1-operations.ts'
import { THEME_KEY } from '../src/theme.ts'
import { overflowing } from './overflowing.ts'

const NOW = new Date('2026-12-20T12:00:00.000Z')
const AREAS = ['main.page', '.st', '.st-card', '.st-row', '.st-head']
const APPLIED = 'a'.repeat(40)
const BLOB = `https://github.com/example/factory-control/blob/${APPLIED}/.factory/`

async function shot(page: Page, name: string) {
  const dir = process.env.SETTINGS_SHOTS
  if (dir) await page.screenshot({ path: join(dir, `settings-${name}.png`), fullPage: true })
}

function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', e => errors.push(String(e)))
  return errors
}

const notServed = (page: Page) => page.route('**/v1/operations', r => r.fulfill({
  status: 404, contentType: 'application/json', body: JSON.stringify({ error: { code: 'not-found', message: 'no such action' } }),
}))

for (const theme of ['light', 'dark'] as const) {
  for (const width of [1280, 390] as const) {
    test.describe(`Settings at ${width} px, ${theme}`, () => {
      test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' })
      test.beforeEach(async ({ page }) => {
        await page.clock.setFixedTime(NOW)
        await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [THEME_KEY, theme])
      })

      test('Factory settings: every row from the reads, each linked to its file; nothing overflows', async ({ page }) => {
        const errors = watchErrors(page)
        await page.goto('/#settings')
        await expect(page.locator('.st h1')).toHaveText('Factory settings')
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
        await expect(page.locator('[data-st-row="paused"] .st-v')).toContainText('Paused “Waiting for the release window”')
        await expect(page.locator('[data-st-row="cap"] .st-v')).toContainText('3 of 40 runs today')
        await expect(page.locator('[data-st-row="restart"] .st-v')).toContainText('Yes liveSteps')
        await expect(page.locator('[data-st-row="drift"] li')).toHaveCount(2)
        await expect(page.locator('[data-st-row="budget"] .st-v')).toHaveText('Not reported')
        // The stub's code holds the pause: the chip is factory.yaml, and resuming opens a pull request.
        await expect(page.locator('[data-st-row="paused"] .st-s a')).toHaveAttribute('href', `${BLOB}factory.yaml`)
        await expect(page.locator('[data-st-row="paused"] .st-v')).toContainText('resume opens a pull request')
        // An OFS tree (the operations read answers): the budget is set in factory.yaml.
        await expect(page.locator('[data-st-row="budget"] .st-s a')).toHaveAttribute('href', `${BLOB}factory.yaml`)
        await expect(page.locator('[data-st-row="cap"] .st-s a')).toHaveAttribute('href', `${BLOB}factory.yaml`)
        await expect(page.locator('[data-st-row="applied"] .st-s a')).toHaveAttribute('href', `https://github.com/example/factory-control/tree/${APPLIED}/.factory`)
        await expect(page.locator('[data-setting]')).toHaveCount(5)
        await expect(page.locator('[data-st-app="shop"]')).toHaveAttribute('href', '#app/shop/settings')
        expect(await overflowing(page, AREAS)).toEqual([])
        await shot(page, `factory-${width}-${theme}`)
        await expect(page.locator('[data-screen-error]')).toHaveCount(0)
        expect(errors).toEqual([])
      })

      test('App settings: the app\'s entry, each linked to its file; nothing overflows', async ({ page }) => {
        const errors = watchErrors(page)
        await page.goto('/#app/shop/settings')
        await expect(page.locator('.st h1')).toHaveText('App settings')
        await expect(page.locator('[data-st-row="repo"] .st-v')).toContainText('example/shop')
        await expect(page.locator('[data-st-row="path"] .st-v')).toContainText('Repo root')
        await expect(page.locator('[data-st-row="triggers"] .st-v')).toContainText('request')
        await expect(page.locator('[data-st-row="triggers"] .st-s a')).toHaveCount(0)
        await expect(page.locator('[data-st-row="display"] .st-s a')).toHaveAttribute('href', `${BLOB}factory.yaml`)
        expect(await overflowing(page, AREAS)).toEqual([])
        await shot(page, `app-${width}-${theme}`)
        expect(errors).toEqual([])
      })

      test('a legacy tree (operations 404): restart and drift are Not reported; nothing overflows', async ({ page }) => {
        const errors = watchErrors(page)
        await notServed(page)
        await page.goto('/#settings')
        await expect(page.locator('[data-st-row="restart"] .st-s')).toHaveText('needs an OFS tree')
        await expect(page.locator('[data-st-row="drift"] .st-v')).toContainText('Not reported')
        await expect(page.locator('[data-st-row="cap"] .st-s a')).toHaveCount(0)
        await expect(page.locator('[data-st-row="budget"] .st-s a')).toHaveAttribute('href', `${BLOB}models.yaml`)
        await expect(page.locator('[data-st-row="paused"] .st-s')).toHaveText('set with factory pause / resume')
        // Pause and the cap come from status and config.
        await expect(page.locator('[data-st-row="paused"] .st-v')).toContainText('Running')
        await expect(page.locator('[data-st-row="cap"] .st-v')).toContainText('3 of 100 runs today')
        expect(await overflowing(page, AREAS)).toEqual([])
        await shot(page, `legacy-${width}-${theme}`)
        expect(errors.filter(e => !/status of 404/.test(e))).toEqual([])
      })

      test('every optional field set and a refused commit: shown, nothing overflows', async ({ page }) => {
        await page.route('**/v1/config', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SETTINGS_CONFIG) }))
        await page.goto('/#settings')
        await expect(page.locator('[data-refused]')).toBeVisible()
        await expect(page.locator('[data-st-row="failed"] .st-prob')).toContainText('.factory/factory.yaml:12')
        await expect(page.locator('[data-st-row="budget"] .st-v')).toContainText('$184 of $400 this month')
        expect(await overflowing(page, AREAS)).toEqual([])
        await shot(page, `refused-${width}-${theme}`)
        await page.goto('/#app/shop/settings')
        await expect(page.locator('[data-st-row="display"] .st-v')).toContainText('Shop front · teal')
        await expect(page.locator('[data-st-row="related"] .st-v a')).toHaveAttribute('href', '#app/admin/settings')
        expect(await overflowing(page, AREAS)).toEqual([])
        await shot(page, `app-full-${width}-${theme}`)
      })
    })
  }
}

test.describe('Settings: keyboard, the Read-only note and the prompt', () => {
  test.use({ viewport: { width: 1280, height: 900 } })
  test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(NOW) })

  for (const hash of ['#settings', '#app/shop/settings']) {
    test(`${hash}: Tab from the prompt reaches the note, focus opens it, Escape closes it`, async ({ page }) => {
      await page.goto(`/${hash}`)
      const ask = page.locator('[data-copy-prompt]')
      await ask.focus()
      await page.keyboard.press('Tab')
      const note = page.locator('[data-settings-readonly]')
      await expect(note).toBeFocused()
      const panel = page.locator('[data-ro-panel]')
      await expect(panel).toContainText('One way to change a setting: a pull request to .factory/ in example/factory-control.')
      await expect(note).toHaveAttribute('aria-describedby', (await panel.getAttribute('id'))!)
      await page.keyboard.press('Escape')
      await expect(panel).toHaveCount(0)
      await expect(note).toBeFocused()
      const box = (await note.boundingBox())!
      expect(box.x + box.width).toBeLessThanOrEqual(1280)
    })
  }

  test('the prompt is copied and the button says so', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.goto('/#app/shop/settings')
    await page.locator('[data-copy-prompt]').click()
    await expect(page.locator('[data-copy-prompt]')).toHaveText('Prompt copied')
    expect(await page.evaluate(() => navigator.clipboard.readText()))
      .toBe("Change <what you want> for the shop app in .factory/ of example/factory-control and open a PR. Don't merge it.")
  })
})

test.describe('Settings on a touch screen', () => {
  test.use({ viewport: { width: 390, height: 900 }, hasTouch: true })
  test('a tap opens the Read-only note inside the viewport', async ({ page }) => {
    await page.clock.setFixedTime(NOW)
    await page.goto('/#settings')
    await page.locator('[data-settings-readonly]').tap()
    await expect(page.locator('[data-ro-panel]')).toBeVisible()
    const box = (await page.locator('[data-ro-panel]').boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(390)
  })
})
