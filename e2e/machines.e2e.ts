// The Machines screen through the real console server and the stub factory (src/fixtures/v1-machines.ts), at 1440 and
// 390 px: the grid, every tab of a workspace and a CI VM, the detail route and the way back, and the Read-only note by
// keyboard, hover and (at 390 px, on a touch screen) tap, for both of its buttons. No console error, nothing overflows.
// MACHINES_SHOTS=<folder> saves a screenshot of the grid and each detail.
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { CLONE_ID } from '../src/fixtures/v1-machines.ts'
import { overflowing } from './overflowing.ts'

const NOW = new Date('2026-12-20T10:12:00.000Z')

async function shot(page: Page, name: string) {
  const dir = process.env.MACHINES_SHOTS
  if (dir) await page.screenshot({ path: join(dir, `machines-${name}.png`), fullPage: true })
}

function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', e => errors.push(String(e)))
  return errors
}

/** The open Read-only panel lies inside the viewport. */
async function insideViewport(page: Page) {
  const box = (await page.locator('[data-ro-panel]').boundingBox())!
  const vw = page.viewportSize()!.width
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(vw)
}

for (const width of [1440, 390] as const) {
  test.describe(`Machines at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce', hasTouch: width === 390 })
    test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(NOW) })

    test('the grid: workspaces, CI runners and the CI checks; a card opens its detail and Back returns', async ({ page }) => {
      const errors = watchErrors(page)
      await page.goto('/#app/shop/machines')
      await expect(page.locator('[data-group="workspaces"] [data-machine]')).toHaveCount(2)
      await expect(page.locator('[data-group="ci"] [data-machine]')).toHaveCount(2)
      await expect(page.locator('[data-summary]')).toHaveText('Where agents and checks run · 2 slots, 1 working · runs today 3 of 100')
      await expect(page.locator('[data-machine="asf"] [data-step]')).toHaveText('SHOP-70 · build step')
      await expect(page.locator('[data-machine="asf-2"] [data-mismatch]')).toBeVisible()
      await expect(page.locator('[data-ci="shop"]')).toBeVisible()
      expect(await overflowing(page, ['main.page', '.mx', '.mx-grid', '.mx-card'])).toEqual([])
      await shot(page, `grid-${width}`)

      await page.locator('[data-machine="asf-2"]').click()
      await expect(page).toHaveURL(/#app\/shop\/machines\/asf-2$/)
      await expect(page.locator('#mx-det-title')).toHaveText('asf-2')
      await page.locator('[data-mx-back]').click()
      await expect(page).toHaveURL(/#app\/shop\/machines$/)
      await expect(page.locator('[data-machine="asf"]')).toBeVisible()
      // The browser's Back goes to the detail again, and a fresh load of a detail address opens it.
      await page.goBack()
      await expect(page.locator('#mx-det-title')).toHaveText('asf-2')
      await page.goto('/#machines/asf')
      await expect(page.locator('#mx-det-title')).toHaveText('asf')
      await expect(page.locator('[data-screen-error]')).toHaveCount(0)
      expect(errors).toEqual([])
    })

    test('a workspace\'s every tab, and the chip opening its Security tab', async ({ page }) => {
      const errors = watchErrors(page)
      await page.goto('/#machines')
      await page.locator('[data-protections-chip]').click()
      await expect(page).toHaveURL(/#machines\/asf$/)
      await expect(page.locator('[data-panel="security"]')).toBeVisible()
      await expect(page.locator('[data-row="microvm"]')).toContainText('Recommended')
      for (const t of ['overview', 'toolchains', 'connectivity', 'security']) {
        await page.getByRole('tab', { name: new RegExp(`^${t}`, 'i') }).click()
        await expect(page.locator(`[data-panel="${t}"]`)).toBeVisible()
        expect(await overflowing(page, ['main.page', '.mx', '.mx-det', '.mx-body']), t).toEqual([])
        await shot(page, `asf-${t}-${width}`)
      }
      await page.getByRole('tab', { name: /^overview/i }).click()
      await expect(page.locator('[data-field="now"]')).toContainText('SHOP-70 · build step · shop · started')
      // Arrow keys move between tabs.
      await page.getByRole('tab', { name: /^overview/i }).focus()
      await page.keyboard.press('ArrowRight')
      await expect(page.locator('[data-panel="toolchains"]')).toBeVisible()
      await expect(page.locator('[data-toolchain="shop/rust"]')).toHaveAttribute('data-state', 'match')
      expect(errors).toEqual([])
    })

    test('a CI clone\'s tabs: no OS or use, Security from limactl', async ({ page }) => {
      const errors = watchErrors(page)
      await page.goto(`/#machines/${CLONE_ID}`)
      await expect(page.locator('[data-use="not-measured"]')).toBeVisible()
      await expect(page.locator('[data-bar]')).toHaveCount(0)
      await shot(page, `ci-overview-${width}`)
      await page.getByRole('tab', { name: 'Security' }).click()
      await expect(page.locator('[data-row="fresh"]')).toContainText('Declared by ci-local, not verified')
      await expect(page.locator('[data-row="loopback"]')).toContainText('Blocked')
      expect(await overflowing(page, ['main.page', '.mx', '.mx-det', '.mx-body'])).toEqual([])
      await shot(page, `ci-security-${width}`)
      expect(errors).toEqual([])
    })

    test('an older factory (machines 404): slot cards, the notice, and the chip reaching slot 1\'s Security tab', async ({ page }) => {
      const errors = watchErrors(page)
      await page.route('**/v1/machines', r => r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: { code: 'not-found', message: 'no such action' } }) }))
      await page.goto('/#machines')
      await expect(page.locator('[data-notice="not-served"]')).toBeVisible()
      await expect(page.locator('[data-group="workspaces"] [data-machine]')).toHaveCount(2)
      await expect(page.locator('[data-machine="slot-1"] [data-step]')).toHaveText('SHOP-70 · build step')
      await expect(page.locator('[data-machine="slot-2"] [data-mismatch]')).toBeVisible()
      await expect(page.locator('[data-group="ci"] [data-machine]')).toHaveCount(0)
      await expect(page.locator('[data-ci="shop"]')).toBeVisible()
      expect(await overflowing(page, ['main.page', '.mx', '.mx-grid', '.mx-card'])).toEqual([])
      await shot(page, `fallback-grid-${width}`)
      await page.locator('[data-protections-chip]').click()
      await expect(page).toHaveURL(/#machines\/slot-1$/)
      await expect(page.locator('[data-panel="security"] [data-row="microvm"]')).toBeVisible()
      await page.getByRole('tab', { name: /^toolchains/i }).click()
      await expect(page.locator('[data-toolchain="shop/rust"]')).toHaveAttribute('data-state', 'match')
      expect(await overflowing(page, ['main.page', '.mx', '.mx-det', '.mx-body'])).toEqual([])
      await shot(page, `fallback-toolchains-${width}`)
      // The browser reports the 404 itself; nothing else.
      expect(errors.filter(e => !/status of 404/.test(e))).toEqual([])
    })

    test('today\'s factory with the slots read failing (machines 404, slots 500): slot 1 keeps the toolchains, check and protections', async ({ page }) => {
      const errors = watchErrors(page)
      await page.route('**/v1/machines', r => r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: { code: 'not-found', message: 'no such action' } }) }))
      await page.route('**/v1/slots', r => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'internal', message: 'down' } }) }))
      await page.goto('/#machines')
      await expect(page.locator('[data-group="workspaces"] [data-machine]')).toHaveCount(1)
      await expect(page.locator('[data-machine="slot-1"]')).toBeVisible()
      await expect(page.locator('[data-summary]')).toContainText('slots not reported')
      await expect(page.locator('[data-ci="shop"]')).toBeVisible()
      await page.locator('[data-protections-chip]').click()
      await expect(page).toHaveURL(/#machines\/slot-1$/)
      await expect(page.locator('[data-panel="security"] [data-row="microvm"]')).toBeVisible()
      await page.getByRole('tab', { name: /^toolchains/i }).click()
      await expect(page.locator('[data-toolchain="shop/rust"]')).toHaveAttribute('data-state', 'match')
      await expect(page.locator('[data-check-status]')).toBeVisible()
      expect(await overflowing(page, ['main.page', '.mx', '.mx-det', '.mx-body'])).toEqual([])
      expect(errors.filter(e => !/status of (404|500)/.test(e))).toEqual([])
    })

    test('the Read-only note by keyboard: Tab opens it, Escape closes it, for both buttons', async ({ page }) => {
      const errors = watchErrors(page)
      await page.goto('/#machines')
      await expect(page.locator('[data-machine="asf"]')).toBeVisible()
      // Header: from the chip, Tab reaches the note.
      await page.locator('[data-protections-chip]').focus()
      await page.keyboard.press('Tab')
      await expect(page.locator('[data-ro="head"]')).toBeFocused()
      const panel = page.locator('[data-ro-panel]')
      await expect(panel).toBeVisible()
      await expect(panel).toHaveAttribute('role', 'tooltip')
      await expect(page.locator('[data-ro="head"]')).toHaveAttribute('aria-describedby', (await panel.getAttribute('id'))!)
      await expect(panel).toContainText('View only, for now.')
      await insideViewport(page)
      await page.keyboard.press('Escape')
      await expect(panel).toHaveCount(0)
      // Footer: from the last CI card, Tab reaches the footer's note.
      await page.locator('[data-machine="asf-ci-base"]').focus()
      await page.keyboard.press('Tab')
      await expect(page.locator('[data-ro="foot"]')).toBeFocused()
      await expect(panel).toBeVisible()
      await insideViewport(page)
      await page.keyboard.press('Escape')
      await expect(panel).toHaveCount(0)
      // Blur closes it too.
      await page.locator('[data-ro="head"]').focus()
      await expect(panel).toBeVisible()
      await page.keyboard.press('Tab')
      await expect(panel).toHaveCount(0)
      expect(errors).toEqual([])
    })

    test('the Read-only note on hover stays open over its panel and closes when the pointer leaves', async ({ page }) => {
      test.skip(width === 390, 'a touch screen has no hover: tapped below')
      const errors = watchErrors(page)
      await page.goto('/#machines')
      await expect(page.locator('[data-machine="asf"]')).toBeVisible()
      const panel = page.locator('[data-ro-panel]')
      for (const which of ['head', 'foot']) {
        await page.locator(`[data-ro="${which}"]`).hover()
        await expect(panel, which).toBeVisible()
        await insideViewport(page)
        await panel.hover()
        await page.waitForTimeout(300)
        await expect(panel, which).toBeVisible()
        await page.mouse.move(5, 890)
        await expect(panel, which).toHaveCount(0)
      }
      await shot(page, `ro-hover-${width}`)
      expect(errors).toEqual([])
    })

    test('the Read-only note after a click stays open for a press inside its panel; a click outside closes it', async ({ page }) => {
      test.skip(width === 390, 'tapped below')
      const errors = watchErrors(page)
      await page.goto('/#machines')
      await expect(page.locator('[data-machine="asf"]')).toBeVisible()
      const panel = page.locator('[data-ro-panel]')
      const head = page.locator('[data-ro="head"]')
      await head.click()
      await expect(head).toBeFocused()
      await expect(head).not.toHaveAttribute('aria-haspopup', /.*/)
      await expect(head).not.toHaveAttribute('aria-expanded', /.*/)
      await panel.click()
      await expect(panel).toBeVisible()
      await page.locator('.mx h1').click()
      await expect(panel).toHaveCount(0)
      expect(errors).toEqual([])
    })

    test('the Read-only note by tap opens, stays on a second tap, and closes on a tap outside', async ({ page }) => {
      test.skip(width !== 390, 'tapped on the phone width')
      const errors = watchErrors(page)
      await page.goto('/#machines')
      await expect(page.locator('[data-machine="asf"]')).toBeVisible()
      const panel = page.locator('[data-ro-panel]')
      for (const which of ['head', 'foot']) {
        await page.locator(`[data-ro="${which}"]`).tap()
        await expect(panel, which).toBeVisible()
        await insideViewport(page)
        await shot(page, `ro-tap-${which}-${width}`)
        await page.locator(`[data-ro="${which}"]`).tap()
        await expect(panel, which).toBeVisible()
        // A tap inside the panel (to select its text) keeps it open.
        await panel.tap()
        await expect(panel, which).toBeVisible()
        await page.locator('.mx h1').tap()
        await expect(panel, which).toHaveCount(0)
      }
      expect(errors).toEqual([])
    })
  })
}
