// The Agents screen through the real console server and the stub factory (src/fixtures/v1-agents.ts): the list and the
// three kinds of detail (with a charter, composed, no model) at 390, 820, 1024, 1280 and 1440 px in light and dark; the
// keyboard path (Tab to a card, Enter opens, the heading has focus, a flow node opens the next agent, Back returns to
// the card); the Read-only note by keyboard, hover and tap; reduced motion. No console error, nothing overflows.
// AGENTS_SHOTS=<folder> saves a screenshot of each.
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { THEME_KEY } from '../src/theme.ts'
import { overflowing } from './overflowing.ts'

const NOW = new Date('2026-12-20T12:00:00.000Z')
const WIDTHS = [390, 820, 1024, 1280, 1440] as const
const AREAS = ['main.page', '.ag', '.ag-card, .ag-detail']

async function shot(page: Page, name: string) {
  const dir = process.env.AGENTS_SHOTS
  if (dir) await page.screenshot({ path: join(dir, `agents-${name}.png`), fullPage: true })
}

function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', e => errors.push(String(e)))
  return errors
}

for (const theme of ['light', 'dark'] as const) {
  for (const width of WIDTHS) {
    test.describe(`Agents at ${width} px, ${theme}`, () => {
      test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' })
      test.beforeEach(async ({ page }) => {
        await page.clock.setFixedTime(NOW)
        await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [THEME_KEY, theme])
      })

      test('the list and three kinds of detail; no console error, nothing overflows', async ({ page }) => {
        const errors = watchErrors(page)
        await page.goto('/#app/shop/agents')
        await expect(page.locator('h1#ag-title')).toHaveText('Agents 11')
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
        await expect(page.locator('[data-counts]')).toHaveText('7 active · 3 off · 1 not reported')
        await expect(page.locator('[data-unpinned]')).toHaveText('· security pack not pinned')
        await expect(page.locator('[data-group="charter"] + .ag-grid [data-agent-card]')).toHaveCount(4)
        await expect(page.locator('[data-group="engine"] [data-agent-card]')).toHaveCount(2)
        await expect(page.locator('[data-agent-card="mender"] [data-reason]')).toHaveText('Event triggers are off in every app')
        expect(await overflowing(page, AREAS)).toEqual([])
        await shot(page, `list-${width}-${theme}`)
        for (const id of ['builder', 'planner', 'foreman']) {
          await page.goto(`/#app/shop/agents/${id}`)
          await expect(page.locator('[data-agent-heading]')).toContainText(id)
          expect(await overflowing(page, AREAS), id).toEqual([])
          await shot(page, `${id}-${width}-${theme}`)
        }
        // The Source view scrolls on its own; the page does not.
        await page.goto('/#app/shop/agents/builder')
        await page.getByRole('button', { name: 'Source' }).click()
        await expect(page.locator('[data-source]')).toBeVisible()
        expect(await overflowing(page, ['main.page', '.ag', '.ag-detail'])).toEqual([])
        await expect(page.locator('[data-screen-error]')).toHaveCount(0)
        expect(errors).toEqual([])
      })
    })
  }
}

test.describe('Agents: keyboard, the Read-only note, motion', () => {
  test.use({ viewport: { width: 1280, height: 900 } })
  test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(NOW) })

  test('Tab to a card, Enter opens it, the heading has focus, a flow node opens the next agent, Back returns', async ({ page }) => {
    const errors = watchErrors(page)
    await page.goto('/#app/shop/agents')
    await expect(page.locator('[data-agent-card="builder"]')).toBeVisible()
    await page.locator('[data-agents-readonly]').focus()
    await page.keyboard.press('Tab')
    await expect(page.locator('[data-agent-card="builder"]')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/#app\/shop\/agents\/builder$/)
    await expect(page.locator('[data-agent-heading]')).toBeFocused()
    await page.locator('[data-next] [data-node="checker"]').focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/#app\/shop\/agents\/checker$/)
    await expect(page.locator('[data-agent-heading]')).toBeFocused()
    await page.locator('[data-agents-back]').focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/#app\/shop\/agents$/)
    await expect(page.locator('[data-agent-card="checker"]')).toBeFocused()
    // Start, done and gate nodes are not focusable.
    await page.goto('/#app/shop/agents/planner')
    await expect(page.locator('[data-from] [data-node="start"]')).toHaveText('a request')
    expect(await page.locator('[data-flow] span[data-node], [data-gate]').evaluateAll(els => els.filter(e => (e as HTMLElement).tabIndex >= 0).length)).toBe(0)
    expect(errors).toEqual([])
  })

  test('the Read-only note opens on focus and hover, closes on Escape, stays in the viewport', async ({ page }) => {
    await page.goto('/#app/shop/agents')
    const pill = page.locator('[data-agents-readonly]')
    await pill.focus()
    await expect(page.locator('[data-ro-panel]')).toContainText('View only, for now.')
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-ro-panel]')).toHaveCount(0)
    await page.locator('h1#ag-title').hover()
    await pill.hover()
    await expect(page.locator('[data-ro-panel]')).toContainText('@0a1b2c3')
    const box = (await page.locator('[data-ro-panel]').boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(1280)
  })

  test('reduced motion: no breathing dot, no hover lift', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/#app/shop/agents')
    await expect(page.locator('[data-agent-card="builder"] [data-pulse]')).toBeVisible()
    expect(await page.locator('[data-agent-card="builder"] [data-pulse]').evaluate(e => getComputedStyle(e).animationName)).toBe('none')
    await page.locator('[data-agent-card="planner"]').hover()
    expect(await page.locator('[data-agent-card="planner"]').evaluate(e => getComputedStyle(e).transform)).toBe('none')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    expect(await page.locator('[data-agent-card="builder"] [data-pulse]').evaluate(e => getComputedStyle(e).animationName)).toBe('ag-breathe')
  })
})

test.describe('Agents on a touch screen', () => {
  test.use({ viewport: { width: 390, height: 900 }, hasTouch: true })
  test('a tap opens the Read-only note inside the viewport', async ({ page }) => {
    await page.clock.setFixedTime(NOW)
    await page.goto('/#app/shop/agents')
    await page.locator('[data-agents-readonly]').tap()
    await expect(page.locator('[data-ro-panel]')).toBeVisible()
    const box = (await page.locator('[data-ro-panel]').boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(390)
  })
})
