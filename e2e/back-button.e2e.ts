// The browser's Back button after a web sign-in by someone else: the page the browser kept in its page cache must not come
// back with the first person's rows. Playwright turns that cache off, and its headless shell has none, so this file starts
// the full Chromium with it on. Where only the shell is installed (CI) it is skipped; src/signin-ui.test.tsx has the same
// cases with a made-up pageshow.
import { existsSync } from 'node:fs'
import { chromium, expect, test } from '@playwright/test'
import { button, mark, marked, start } from './switch-on-console.ts'

test.use({ channel: 'chromium', launchOptions: { ignoreDefaultArgs: ['--disable-back-forward-cache'] } })
test.skip(!existsSync(chromium.executablePath()), 'needs the full Chromium: pnpm exec playwright install chromium')

for (const [who, next, then] of [
  ['someone else', 'lee-example', 'stays'], ['someone else, who signed out', 'lee-example', 'signs out'], ['the same person', 'ana-example', 'stays'],
] as const) {
  test(`Back after a web sign-in by ${who}`, async ({ page, context }) => {
    const c = await start(['ana-example', next], { web: true })
    try {
      // GitHub's page: it sends the browser straight back with a code.
      await context.route('https://github.com/**', route => {
        const q = new URL(route.request().url()).searchParams
        const back = `${q.get('redirect_uri')}?code=e2e-code&state=${q.get('state')}`
        return route.fulfill({ contentType: 'text/html', body: `<a id="go" href="${back}">Authorize</a>` })
      })
      const restored: boolean[] = []
      const shownFirst: string[] = []
      await page.exposeFunction('sawRestored', () => { restored.push(true) })
      await page.exposeFunction('sawFirst', (t: string) => { shownFirst.push(t) })
      // After a restore, each frame drawn is checked for the first person's rows until the page goes.
      await page.addInitScript(() => {
        const w = globalThis as unknown as { sawRestored: () => void; sawFirst: (t: string) => void }
        addEventListener('pageshow', e => {
          if (!e.persisted || location.hostname !== '127.0.0.1') return
          w.sawRestored()
          const look = () => {
            // innerText leaves out what is not drawn (visibility: hidden).
            if (document.body.innerText.includes('seen by ana-example')) w.sawFirst('drawn')
            requestAnimationFrame(look)
          }
          requestAnimationFrame(look)
        })
      })
      const signIn = async () => {
        await (await button(page)).click()
        await page.locator('#go').click()
      }
      await page.clock.install()
      await page.goto(`${c.url}/#app/shop/inbox`)
      await signIn()
      await expect(page.getByText('seen by ana-example').first()).toBeVisible()
      // The sign-in ends without a Sign out: the page keeps its rows, and offers to sign in again.
      await context.clearCookies()
      await page.clock.runFor(61_000)
      await expect(page.locator('[data-sign-in-ended]').first()).toBeVisible()
      await expect(page.getByText('seen by ana-example').first()).toBeVisible()
      await mark(page)
      await signIn()
      await expect(page.locator('[data-account-trigger="side"]')).toContainText(next)
      expect(await marked(page)).toBe(false)
      if (then === 'signs out') {
        await page.locator('[data-account-trigger="side"]').click()
        await page.locator('[data-account-sign-out]').click()
        await expect(page.locator('[data-sign-in-button]').first()).toBeVisible()
      }
      // Back past GitHub's page (the callback leaves no entry of its own), to the page of before.
      await page.evaluate(() => { (globalThis as { mark?: boolean }).mark = undefined })
      await page.goBack({ waitUntil: 'commit' })
      expect(page.url()).toContain('https://github.com/')
      await page.goBack({ waitUntil: 'commit' })
      await expect(page.locator('html')).not.toHaveCSS('visibility', 'hidden')
      if (then === 'stays') await expect(page.locator('[data-account-trigger="side"]')).toContainText(next)
      else await expect(page.locator('[data-sign-in-button]').first()).toBeVisible()
      // The browser did restore the page: the same person gets it back as it was; for someone else it was loaded again.
      await expect.poll(() => marked(page)).toBe(next === 'ana-example')
      expect(restored).toEqual([true])
      if (next !== 'ana-example') {
        await expect(page.getByText('ana-example')).toHaveCount(0)
        // Not even while it was being checked.
        expect(shownFirst).toEqual([])
      }
    } finally { await c.close() }
  })
}

test('Back from GitHub without signing in: the page is as it was left', async ({ page, context }) => {
  const c = await start(['ana-example'], { web: true })
  try {
    await context.route('https://github.com/**', route => route.fulfill({ contentType: 'text/html', body: 'Authorize?' }))
    await page.goto(`${c.url}/#app/shop/inbox`)
    await expect(page.locator('[data-sign-in-button]').first()).toBeVisible()
    await mark(page)
    await (await button(page)).click()
    await page.waitForURL('https://github.com/**')
    await page.goBack({ waitUntil: 'commit' })
    await expect(await button(page)).toBeEnabled()
    expect(await marked(page)).toBe(true)
  } finally { await c.close() }
})
