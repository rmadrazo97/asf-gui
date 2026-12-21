// Plan item 17 through the real console server and the stub factory, at 1280 and 390 px in light and dark: the
// "Sign in with GitHub" button (the page goes to GitHub's authorize page, stood in for here), the account menu with Your
// access and Sign out (and a Sign out that fails), and the sign-in-ended banner (also after the tab was closed). The console server's own routes
// (/_console/session, /_console/whoami, /_console/signin/web, /_console/signout) are stood in for with page.route.
// No console error, no horizontal overflow. SIGNIN_SHOTS=<folder> saves a screenshot of each.
import { join } from 'node:path'
import { expect, test, type Page, type Route } from '@playwright/test'
import { THEME_KEY } from '../src/theme.ts'
import { overflowing } from './overflowing.ts'

const NOW = new Date('2026-12-20T12:00:00.000Z')
const OWNER = { login: 'example-owner', level: 'ship', owner: true, canDecide: true, canAct: true, decisionDoors: ['console'] }
const AUTHORIZE = 'https://github.com/login/oauth/authorize?client_id=Iv1.example&state=e2e'

async function shot(page: Page, name: string) {
  const dir = process.env.SIGNIN_SHOTS
  if (dir) await page.screenshot({ path: join(dir, `signin-${name}.png`) })
}

function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('response', r => {
    const path = new URL(r.url()).pathname
    if (r.status() === 404 && (path === '/v1/learn/suggestions' || /^\/v1\/items\/[A-Z0-9-]+\/explain\.json$/.test(path))) return
    if (r.status() === 503 && /^\/v1\/items\/[A-Z0-9-]+\/visuals$/.test(path)) return
    if (r.status() >= 400) errors.push(`${r.status()} ${path}`)
  })
  page.on('console', m => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) errors.push(m.text()) })
  page.on('pageerror', e => errors.push(String(e)))
  return errors
}

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

for (const theme of ['light', 'dark'] as const) {
  for (const width of [1280, 390] as const) {
    test.describe(`GitHub sign-in at ${width} px, ${theme}`, () => {
      test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' })
      test.beforeEach(async ({ page }) => {
        await page.clock.setFixedTime(NOW)
        await page.addInitScript(([k, t]) => localStorage.setItem(k, t), [THEME_KEY, theme] as const)
      })

      test('signed out: one button, and it goes to GitHub with this page to come back to', async ({ page }) => {
        const errors = watchErrors(page)
        const sent: unknown[] = []
        await page.route('**/_console/session', r => json(r, { decide: 'signed-out', decisions: 'on', signIn: 'web' }))
        await page.route('**/_console/whoami', r => json(r, { viewer: 'signed-out' }))
        await page.route('**/_console/signin/web', r => { sent.push(r.request().postDataJSON()); return json(r, { authorizeUrl: AUTHORIZE }) })
        await page.route('https://github.com/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>GitHub</title>' }))
        await page.goto('/#app/shop/inbox')
        const banner = page.locator('[data-banner="signed-out"]')
        await expect(banner).toContainText('Sign in to decide and act here.')
        const button = banner.locator('[data-sign-in-button]')
        await expect(button).toHaveText('Sign in with GitHub')
        await shot(page, `out-${width}-${theme}`)
        expect(await overflowing(page, ['[data-banner="signed-out"]', 'header.strip'])).toEqual([])
        await Promise.all([page.waitForURL(/^https:\/\/github\.com\/login\/oauth\/authorize\?/), button.click()])
        expect(sent).toEqual([{ returnTo: '/#app/shop/inbox' }])
        expect(errors).toEqual([])
      })

      test('signed in: the account menu opens Your access and Sign out; signing out is not "ended"', async ({ page }) => {
        const errors = watchErrors(page)
        let signedIn = true
        await page.route('**/_console/session', r => json(r, signedIn
          ? { decide: 'signed-in', decisions: 'on', signIn: 'web', expiresAt: '2027-06-18T12:00:00.000Z' }
          : { decide: 'signed-out', decisions: 'on', signIn: 'web' }))
        await page.route('**/_console/whoami', r => json(r, signedIn ? { viewer: 'signed-in', whoami: OWNER } : { viewer: 'signed-out' }))
        await page.route('**/_console/signout', r => { signedIn = false; return json(r, { decide: 'signed-out' }) })
        await page.goto('/#app/shop/inbox')
        const trigger = page.locator(width < 1024 ? '[data-account-trigger="top"]' : '[data-account-trigger="side"]')
        await expect(trigger).toBeVisible()
        await trigger.click()
        const menu = page.locator('[data-account-menu]')
        await expect(menu.locator('.si-mh b')).toHaveText('@example-owner')
        await expect(menu.locator('[data-your-access] em')).toHaveText('Owner · Ship level')
        await shot(page, `menu-${width}-${theme}`)
        await menu.locator('[data-your-access]').click()
        const dialog = page.locator('[data-your-access-dialog]')
        await expect(dialog).toBeVisible()
        await expect(dialog.locator('[data-roles-unavailable]')).toBeVisible()
        await expect(dialog.locator('[data-access-row="shop"] .si-role')).toHaveText('unavailable')
        expect(await overflowing(page, ['[data-your-access-dialog]', '[data-access-rows]'])).toEqual([])
        await shot(page, `access-${width}-${theme}`)
        await page.keyboard.press('Escape')
        await expect(dialog).toBeHidden()
        await trigger.click()
        await page.locator('[data-account-sign-out]').click()
        const banner = page.locator('[data-banner="signed-out"]')
        await expect(banner).toContainText('Sign in to decide and act here.')
        await expect(banner).not.toHaveAttribute('data-sign-in-ended', '')
        expect(errors).toEqual([])
      })

      test('a sign-in that ends by itself shows the amber line with Sign in again', async ({ page }) => {
        const errors = watchErrors(page)
        let live = true
        // The session ends 2 s after the page's (fixed) now: the page reads it again a second after its end.
        const ends = new Date(NOW.getTime() + 2000).toISOString()
        await page.route('**/_console/session', r => json(r, live
          ? { decide: 'signed-in', decisions: 'on', signIn: 'web', expiresAt: ends }
          : { decide: 'signed-out', decisions: 'on', signIn: 'web' }))
        await page.route('**/_console/whoami', r => json(r, live ? { viewer: 'signed-in', whoami: OWNER } : { viewer: 'signed-out' }))
        await page.goto('/#app/shop/inbox')
        await expect(page.locator('[data-account-trigger]').first()).toBeAttached()
        live = false
        const banner = page.locator('[data-banner="signed-out"][data-sign-in-ended]')
        await expect(banner).toContainText('Your GitHub sign-in ended.', { timeout: 15_000 })
        await expect(banner.locator('[data-sign-in-button]')).toHaveText('Sign in again')
        expect(await overflowing(page, ['[data-banner="signed-out"]'])).toEqual([])
        await shot(page, `ended-${width}-${theme}`)
        expect(errors).toEqual([])
      })

      test('a sign-in that ends while no page is open: the next page shows the amber line, once', async ({ page }) => {
        const errors = watchErrors(page)
        let live = true
        await page.route('**/_console/session', r => json(r, live
          ? { decide: 'signed-in', decisions: 'on', signIn: 'web', expiresAt: '2026-12-20T20:00:00.000Z' }
          : { decide: 'signed-out', decisions: 'on', signIn: 'web' }))
        await page.route('**/_console/whoami', r => json(r, live ? { viewer: 'signed-in', whoami: OWNER } : { viewer: 'signed-out' }))
        await page.goto('/#app/shop/inbox')
        await expect(page.locator('[data-account-trigger]').first()).toBeAttached()
        // The sign-in ends while no page reads it; a new page (a fresh document, nothing kept but storage) opens.
        live = false
        await page.reload()
        const banner = page.locator('[data-banner="signed-out"][data-sign-in-ended]')
        await expect(banner).toContainText('Your GitHub sign-in ended.')
        await expect(banner.locator('[data-sign-in-button]')).toHaveText('Sign in again')
        await shot(page, `ended-closed-${width}-${theme}`)
        await page.reload()
        await expect(page.locator('[data-banner="signed-out"]')).toContainText('Sign in to decide and act here.')
        await expect(page.locator('[data-banner="signed-out"]')).not.toHaveAttribute('data-sign-in-ended', '')
        expect(errors).toEqual([])
      })

      test('a Sign out that fails: the menu stays open and says why', async ({ page }) => {
        const errors = watchErrors(page)
        await page.route('**/_console/session', r => json(r, { decide: 'signed-in', decisions: 'on', signIn: 'web', expiresAt: '2027-06-18T12:00:00.000Z' }))
        await page.route('**/_console/whoami', r => json(r, { viewer: 'signed-in', whoami: OWNER }))
        await page.route('**/_console/signout', r => json(r, { error: 'The console server could not sign you out.' }, 502))
        await page.goto('/#app/shop/inbox')
        const trigger = page.locator(width < 1024 ? '[data-account-trigger="top"]' : '[data-account-trigger="side"]')
        await trigger.click()
        await page.locator('[data-account-sign-out]').click()
        const alert = page.locator('[data-account-menu] [data-account-sign-out-error]')
        await expect(alert).toBeVisible()
        await expect(alert).toHaveAttribute('role', 'alert')
        await expect(alert).toContainText('Sign out did not go through')
        expect(await overflowing(page, ['[data-account-menu]'])).toEqual([])
        await shot(page, `signout-failed-${width}-${theme}`)
        expect(errors).toEqual(['502 /_console/signout'])
      })
    })
  }
}
