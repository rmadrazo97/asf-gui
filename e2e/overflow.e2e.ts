// No horizontal overflow (PRD §8.4) on the Inbox list, the Inbox pane of every fixture row, Runs, a run's own page, and an
// app's Context files, Pipeline, Machines, Agents, Factory settings and App settings, at each width the console supports. The Catch up deck is not covered yet: C7 builds it.
// Each test first waits for fixture text, so a page that shows "can't reach the factory" or sample data fails
// instead of passing on an empty screen.
import { expect, test } from '@playwright/test'
import { NEEDS_ROWS, ROW_KINDS, UNTITLED_ROWS } from './fixtures.ts'
import { overflowing } from './overflowing.ts'
import { PIPELINE } from '../src/fixtures/v1-pipeline.ts'

const WIDTHS = [390, 820, 1024, 1280] as const
/** "N h ago" and the expiry tags are measured against this time, so the text, and so its width, does not drift. */
const NOW = new Date('2026-12-18T12:00:00.000Z')

test('the fixtures hold every row kind, titled and title-less', () => {
  expect(new Set(NEEDS_ROWS.map(r => r.kind))).toEqual(new Set(ROW_KINDS))
  for (const r of UNTITLED_ROWS) expect('title' in r ? !r.title : true, r.id).toBe(true)
})

for (const width of WIDTHS) {
  test.describe(`at ${width} px`, () => {
    // Reduced motion turns off the pane's slide-in, whose transform would be measured as overflow mid-animation.
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' })
    test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(NOW) })

    test('Inbox: every row kind shows, nothing overflows', async ({ page }) => {
      await page.goto('/#inbox')
      await page.locator('[data-filter="all"]').click()
      for (const kind of ROW_KINDS) await expect(page.locator(`li[data-need="${kind}"]`).first()).toBeVisible()
      // A title-less row leads with its key (PRD §11, 25); a session row leads with its branch (standInTitle in
      // src/inbox.ts), and a key-less row has only that.
      for (const r of UNTITLED_ROWS) {
        const branch = 'branch' in r && r.kind.startsWith('session-') ? r.branch : null
        const lead = branch ?? r.key ?? ''
        const row = page.locator(`li[data-need="${r.kind}"][data-row="${r.key ?? branch}"]`)
        await expect(row.locator('[data-title]'), r.id).toHaveText(lead)
      }
      expect(await overflowing(page, ['.ix-listcol', '.ix-body', 'li[data-need]'])).toEqual([])
    })

    test('Inbox pane: each fixture row opens its pane, nothing overflows', async ({ page }) => {
      // The pane header's buttons do not fit at 390 px (Back, kind, Run details, expand, close in one row): C7, the
      // Inbox redesign per §8, owns the pane header. Remove this line when it fits.
      test.fail(width === 390, 'the pane header overflows at 390 px until C7')
      test.setTimeout(60_000)
      const found: string[] = []
      for (let i = 0; i < NEEDS_ROWS.length; i++) {
        // A fresh load each time: going from #inbox/{key} to #inbox is only a hash change, and under 1100 px the open
        // pane hides the list.
        await page.goto('about:blank')
        await page.goto('/#inbox')
        await page.locator('[data-filter="all"]').click()
        const row = page.locator('li[data-need]').nth(i)
        const kind = await row.getAttribute('data-need')
        await row.locator('[data-title]').click()
        const pane = page.locator(`aside.inbox-panel[data-panel-need="${kind}"]`)
        await expect(pane).toBeVisible()
        await expect(pane.locator('[data-description]')).not.toHaveText('Loading…')
        for (const o of await overflowing(page, ['aside.inbox-panel'])) found.push(`${kind} #${i}: ${o}`)
      }
      expect(found).toEqual([])
    })

    test('Runs: the table shows, nothing overflows', async ({ page }) => {
      await page.goto('/#runs')
      await expect(page.getByRole('heading', { name: 'Runs' })).toBeVisible()
      await expect(page.getByText('Make the cart total round half up').first()).toBeVisible()
      expect(await overflowing(page, ['main.page', '.rt'])).toEqual([])
    })

    test('Context: the tree, an open file and a search in the list; nothing overflows', async ({ page }) => {
      await page.goto('/#app/shop/context')
      await expect(page.locator('[data-ctx-dir="long/Shared"]')).toBeVisible()
      expect(await overflowing(page, ['main.page', '.cx', '.cx-bar', '.cx-pane'])).toEqual([])
      await page.locator('[data-ctx-file="shared:context/glossary.md"]').click()
      await expect(page.locator('[data-ctx-body] h2')).toHaveText('Glossary')
      expect(await overflowing(page, ['main.page', '.cx', '.cx-view', '.cx-meta'])).toEqual([])
      if (width <= 760) await page.locator('[data-ctx-back]').click()
      await page.locator('[data-view="list"]').click()
      await page.locator('[data-ctx-search]').fill('banker')
      await expect(page.locator('[data-snippet] mark')).toHaveText('banker')
      // The mark must be inside the snippet's clamped box, not only in the DOM.
      const mark = await page.locator('[data-snippet] mark').boundingBox()
      const box = await page.locator('[data-snippet]').boundingBox()
      expect(mark && box).toBeTruthy()
      if (mark && box) {
        expect(mark.x).toBeGreaterThanOrEqual(box.x - 1)
        expect(mark.x + mark.width).toBeLessThanOrEqual(box.x + box.width + 1)
        expect(mark.y).toBeGreaterThanOrEqual(box.y - 1)
        expect(mark.y + mark.height).toBeLessThanOrEqual(box.y + box.height + 1)
      }
      expect(await overflowing(page, ['main.page', '.cx', '.cx-pane', '.cx-li'])).toEqual([])
    })

    test('Pipeline: the diagram, a stage panel and the YAML; nothing overflows', async ({ page }) => {
      await page.goto('/#app/shop/pipeline')
      await expect(page.locator('[data-stage="verify"]')).toBeVisible()
      expect(await overflowing(page, ['main.page', '.pl', '.pl-bar', '.pl-main'])).toEqual([])
      await page.locator('[data-stage="verify"]').click()
      await expect(page.locator('[data-panel="verify"] h2')).toHaveText('Verify')
      expect(await overflowing(page, ['main.page', '.pl', '.pl-side'])).toEqual([])
      await page.locator('[data-filter="split"]').click()
      // At 900 px of screen and below the YAML is hidden (the screen is narrower than the window: the sidebar).
      if (width >= 1280) await expect(page.locator(`[data-yaml] [data-l="${PIPELINE.stages.find(s => s.id === 'verify')!.lines[0]}"]`)).toBeInViewport()
      expect(await overflowing(page, ['main.page', '.pl', '.pl-main'])).toEqual([])
    })

    test('Machines: the grid and a workspace\'s every tab; nothing overflows', async ({ page }) => {
      await page.goto('/#app/shop/machines')
      await expect(page.locator('[data-machine="asf"]')).toBeVisible()
      expect(await overflowing(page, ['main.page', '.mx', '.mx-grid', '.mx-card', '.mx-list'])).toEqual([])
      await page.locator('[data-machine="asf"]').click()
      for (const t of ['overview', 'toolchains', 'connectivity', 'security']) {
        await page.locator(`[data-tab="${t}"]`).click()
        await expect(page.locator(`[data-panel="${t}"]`)).toBeVisible()
        expect(await overflowing(page, ['main.page', '.mx', '.mx-det', '.mx-body']), t).toEqual([])
      }
    })

    test('Agents: the list and an agent; nothing overflows', async ({ page }) => {
      await page.goto('/#app/shop/agents')
      await expect(page.locator('[data-agent-card="builder"]')).toBeVisible()
      expect(await overflowing(page, ['main.page', '.ag', '.ag-card'])).toEqual([])
      await page.goto('/#app/shop/agents/builder')
      await expect(page.locator('[data-agent-heading]')).toContainText('builder')
      expect(await overflowing(page, ['main.page', '.ag', '.ag-detail', '.ag-stack'])).toEqual([])
    })

    test('Factory settings and App settings: nothing overflows', async ({ page }) => {
      await page.goto('/#settings')
      await expect(page.locator('[data-st-row="drift"] li')).toHaveCount(2)
      expect(await overflowing(page, ['main.page', '.st', '.st-card', '.st-row'])).toEqual([])
      await page.goto('/#app/shop/settings')
      await expect(page.locator('[data-st-row="triggers"]')).toContainText('request')
      expect(await overflowing(page, ['main.page', '.st', '.st-card', '.st-row'])).toEqual([])
    })

    test('run detail: SHOP-40 shows, nothing overflows', async ({ page }) => {
      await page.goto('/#runs/SHOP-40')
      await expect(page.locator('h1[data-f="title"]')).toHaveText('Make the cart total round half up')
      expect(await overflowing(page, ['main.page', '.rd'])).toEqual([])
    })
  })
}
