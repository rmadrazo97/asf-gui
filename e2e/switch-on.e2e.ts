// GitHub roles on (access.fromGitHub), against the console of switch-on-console.ts. A signed-out page names nobody, so the
// console refuses its reads; the page still shows a way to sign in and asks no more often than it polls. When the person
// changes, in this tab or another, the page is loaded again and nothing of the first person stays; when the same person
// signs in again it is not, and what they typed stays.
import { expect, test } from '@playwright/test'
import { button, mark, marked, OPEN, start } from './switch-on-console.ts'

for (const width of [1280, 390] as const) {
  test.describe(`GitHub roles on at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } })

    for (const hash of ['', '#app/shop/inbox', '#dashboard', '#app/shop/security']) {
      test(`signed out at /${hash}: a way to sign in, no unnamed read, no loop`, async ({ page }) => {
        const c = await start([])
        const errors: string[] = []
        page.on('pageerror', e => errors.push(String(e)))
        const asked: Record<string, number> = {}
        page.on('request', r => { const p = new URL(r.url()).pathname; if (p.startsWith('/v1/')) asked[p] = (asked[p] ?? 0) + 1 })
        try {
          await page.clock.install()
          await page.goto(`${c.url}/${hash}`)
          await expect(page.locator('[data-sign-in-button]').first()).toBeAttached()
          // Half a minute of polling: each read at its own pace (every 15 s), refused or not.
          for (let i = 0; i < 6; i++) { await page.clock.runFor(5_000); await page.waitForTimeout(100) }
          // Playwright's own check that it can be clicked (visible, enabled, nothing over it), without the click.
          await (await button(page)).click({ trial: true })
          expect(asked['/v1/status']).toBeGreaterThan(1)
          expect(Math.max(...Object.values(asked))).toBeLessThanOrEqual(4)
          expect(c.sent.filter(s => !OPEN.includes(s.path))).toEqual([])
          expect(errors).toEqual([])
        } finally { await c.close() }
      })
    }

    test('one tab, two people: a device sign-in and a sign-out load the page again', async ({ page }) => {
      const c = await start(['ana-example', 'lee-example'])
      const signIn = async (login: string) => {
        await mark(page)
        await (await button(page)).click()
        await expect(page.getByText(`seen by ${login}`).first()).toBeVisible()
        expect(await marked(page)).toBe(false)
      }
      try {
        await page.goto(`${c.url}/#app/shop/inbox`)
        await signIn('ana-example')
        await mark(page)
        await page.locator(width < 1024 ? '[data-account-trigger="top"]' : '[data-account-trigger="side"]').click()
        await page.locator('[data-account-sign-out]').click()
        await expect(page.locator('[data-sign-in-button]').first()).toBeAttached()
        await expect(page.getByText('seen by ana-example')).toHaveCount(0)
        expect(await marked(page)).toBe(false)
        // The person signed out themselves: the page does not say that the sign-in ended.
        await expect(page.locator('[data-sign-in-ended]')).toHaveCount(0)
        await signIn('lee-example')
        await expect(page.getByText('seen by ana-example')).toHaveCount(0)
        expect(c.sent.filter(s => !OPEN.includes(s.path) && s.user === null)).toEqual([])
      } finally { await c.close() }
    })
  })
}

for (const on of [true, false]) {
  test.describe(`roles ${on ? 'on' : 'off'}, a sign-in that ended`, () => {
    test('the same person signs in again: the page stays, and so does what they typed', async ({ page, context }) => {
      const c = await start(['ana-example', 'ana-example'], { on })
      try {
        await page.clock.install()
        await page.goto(`${c.url}/#app/shop/inbox/SHOP-60`)
        await (await button(page)).click()
        await page.clock.runFor(1_500)
        await expect(page.locator('[data-account-trigger="side"]')).toContainText('ana-example')
        const note = page.locator('[data-send-back] textarea')
        await note.fill('Keep the old totals')
        await mark(page)
        // The sign-in is over without a Sign out: whoami, read every 60 s, says so.
        await context.clearCookies()
        await page.clock.runFor(61_000)
        await expect(page.locator('[data-sign-in-ended]').first()).toBeVisible()
        await (await button(page)).click()
        await expect(page.locator('[data-device-code]').first()).toBeVisible()
        await page.clock.runFor(1_500)
        await expect(page.locator('[data-account-trigger="side"]')).toContainText('ana-example')
        await expect(note).toBeEnabled()
        await expect(note).toHaveValue('Keep the old totals')
        expect(await marked(page)).toBe(true)
      } finally { await c.close() }
    })
  })

  test(`roles ${on ? 'on' : 'off'}, two tabs, two people: the second tab is loaded again, and never shows one under the other's name`, async ({ context }) => {
    const c = await start(['ana-example', 'lee-example'], { on })
    // Every state of the second tab that names one person beside the other's rows.
    const mixed: string[] = []
    try {
      const one = await context.newPage()
      const two = await context.newPage()
      await two.exposeFunction('sawMixed', (t: string) => { mixed.push(t) })
      await two.addInitScript(() => {
        const w = globalThis as unknown as { sawMixed: (t: string) => void }
        new MutationObserver(() => {
          const name = document.querySelector('[data-account-trigger="side"]')?.textContent ?? ''
          const rows = document.body?.innerText ?? ''
          for (const [a, b] of [['ana-example', 'lee-example'], ['lee-example', 'ana-example']]) {
            if (name.includes(a) && rows.includes(`seen by ${b}`)) w.sawMixed(`${b}'s rows under ${a}`)
          }
        }).observe(document, { childList: true, subtree: true, characterData: true })
      })
      await one.goto(`${c.url}/#app/shop/inbox`)
      await (await button(one)).click()
      await expect(one.locator('[data-account-trigger="side"]')).toContainText('ana-example')
      await two.goto(`${c.url}/#app/shop/inbox`)
      await expect(two.locator('[data-account-trigger="side"]')).toContainText('ana-example')
      await mark(two)
      await one.locator('[data-account-trigger="side"]').click()
      await one.locator('[data-account-sign-out]').click()
      // The second tab hears of it at once, and stays as it is: the same person may come back.
      await expect(two.locator('[data-sign-in-ended]').first()).toBeVisible()
      expect(await marked(two)).toBe(true)
      await (await button(one)).click()
      await expect(one.locator('[data-account-trigger="side"]')).toContainText('lee-example')
      await expect(two.locator('[data-account-trigger="side"]')).toContainText('lee-example')
      expect(await marked(two)).toBe(false)
      await expect(two.getByText('ana-example')).toHaveCount(0)
      if (on) await expect(two.getByText('seen by lee-example').first()).toBeVisible()
      expect(mixed).toEqual([])
    } finally { await c.close() }
  })
}
