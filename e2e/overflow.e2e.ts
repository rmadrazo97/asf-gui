// No horizontal overflow (PRD §8.4) on the Inbox, Runs and a run's own page, at each width the console supports.
// Each test first waits for fixture text, so a page that shows "can't reach the factory" or sample data fails
// instead of passing on an empty screen.
import { expect, test, type Page } from '@playwright/test'
import { NEEDS_ROWS, ROW_KINDS, UNTITLED_ROWS } from './fixtures.ts'

const WIDTHS = [390, 820, 1024, 1280] as const
/** "N h ago" and the expiry tags are measured against this time, so the text, and so its width, does not drift. */
const NOW = new Date('2026-12-18T12:00:00.000Z')

/** Elements whose content is wider than their own box, by a short description; the document first. */
async function overflowing(page: Page, selectors: string[]): Promise<string[]> {
  return page.evaluate((sels: string[]) => {
    const out: string[] = []
    const doc = document.documentElement
    if (doc.scrollWidth > doc.clientWidth) out.push(`document ${doc.scrollWidth} > ${doc.clientWidth}`)
    for (const sel of sels) {
      const found = Array.from(document.querySelectorAll<HTMLElement>(sel))
      // A selector that matches nothing would check nothing: say so instead.
      if (found.length === 0) out.push(`${sel} matches no element`)
      for (const el of found) {
        if (el.scrollWidth > el.clientWidth) {
          const name = el.getAttribute('data-row') ?? el.getAttribute('data-need') ?? el.className
          // Name the innermost element that sticks out past the box's right edge, to say what to fix.
          const right = el.getBoundingClientRect().right
          const past = Array.from(el.querySelectorAll<HTMLElement>('*')).filter(c => c.getBoundingClientRect().right > right + 1)
          const culprit = past.at(-1)
          const what = culprit ? ` by ${culprit.tagName.toLowerCase()}.${culprit.className || '?'}` : ''
          out.push(`${sel} (${name}) ${el.scrollWidth} > ${el.clientWidth}${what}`)
        }
      }
    }
    return out
  }, selectors)
}

test('the fixtures hold every row kind, titled and title-less', () => {
  expect(new Set(NEEDS_ROWS.map(r => r.kind))).toEqual(new Set(ROW_KINDS))
  for (const r of UNTITLED_ROWS) expect('title' in r ? !r.title : true, r.id).toBe(true)
})

for (const width of WIDTHS) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } })
    test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(NOW) })

    test('Inbox: every row kind shows, nothing overflows', async ({ page }) => {
      await page.goto('/#inbox')
      await page.locator('[data-filter="all"]').click()
      for (const kind of ROW_KINDS) await expect(page.locator(`li[data-need="${kind}"]`).first()).toBeVisible()
      // A title-less row leads with its key (PRD §11, 25).
      await expect(page.locator('li[data-row="SHOP-63"] [data-title]')).toContainText('SHOP-63')
      expect(await overflowing(page, ['.ix-listcol', '.ix-body', 'li[data-need]'])).toEqual([])
    })

    test('Runs: the table shows, nothing overflows', async ({ page }) => {
      await page.goto('/#runs')
      await expect(page.getByRole('heading', { name: 'Runs' })).toBeVisible()
      await expect(page.getByText('Make the cart total round half up').first()).toBeVisible()
      expect(await overflowing(page, ['main.page', '.rt'])).toEqual([])
    })

    test('run detail: SHOP-40 shows, nothing overflows', async ({ page }) => {
      await page.goto('/#runs/SHOP-40')
      await expect(page.locator('h1[data-f="title"]')).toHaveText('Make the cart total round half up')
      expect(await overflowing(page, ['main.page', '.rd'])).toEqual([])
    })
  })
}
