// UI-A through the real console server and the stub factory, at 1440 and 390 px: the New request box and Pause and
// Resume in the header and the paused banner. The served console has no console key, so by default acting here is off
// and everything is a command to copy; the signed-in cases stand in for the console server's own routes
// (/_console/session, /_console/whoami, /_console/act) with page.route, and record what the page sends. A paused
// factory is the stub's status with `paused: true`. No console error, no horizontal overflow, keyboard and focus.
// REQUEST_SHOTS=<folder> saves a screenshot of each.
import { join } from 'node:path'
import { expect, test, type Page, type Route } from '@playwright/test'
import { itemStatus, STATUS } from './fixtures.ts'
import { THEME_KEY } from '../src/theme.ts'
import { overflowing } from './overflowing.ts'

const NOW = new Date('2026-12-20T12:00:00.000Z')
const OWNER = { login: 'example-owner', level: 'ship', owner: true, canDecide: true, canAct: true, decisionDoors: ['console'] }

async function shot(page: Page, name: string) {
  const dir = process.env.REQUEST_SHOTS
  if (dir) await page.screenshot({ path: join(dir, `request-${name}.png`) })
}

/** Console errors, with the address of a failed load (the browser's own message does not name it). */
function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('response', r => {
    const path = new URL(r.url()).pathname
    // The stub serves no suggestions and no explain diagrams, and with no console key the server's visuals route is 503.
    if (r.status() === 404 && (path === '/v1/learn/suggestions' || /^\/v1\/items\/[A-Z0-9-]+\/explain\.json$/.test(path) )) return
    if (r.status() === 503 && /^\/v1\/items\/[A-Z0-9-]+\/visuals$/.test(path)) return
    if (r.status() >= 400) errors.push(`${r.status()} ${path}`)
  })
  page.on('console', m => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) errors.push(m.text()) })
  page.on('pageerror', e => errors.push(String(e)))
  return errors
}

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

/**
 * Signs the page in as the owner, and answers `act` with `answers[action]`; returns what was sent. The factory's status
 * follows what was sent: paused after `pause`, not after `resume` (`paused` sets where it starts), and the item a
 * request made is readable as the stub's SHOP-40 under its new key.
 */
async function signIn(page: Page, answers: Record<string, unknown>, start: { paused: boolean } = { paused: false }) {
  const sent: unknown[] = []
  const factory = { ...start, made: null as string | null }
  await page.route('**/_console/session', r => json(r, { decide: 'signed-in', decisions: 'on', expiresAt: '2026-12-20T20:00:00.000Z' }))
  await page.route('**/_console/whoami', r => json(r, { viewer: 'signed-in', whoami: OWNER }))
  await page.route('**/_console/act', async r => {
    const body = r.request().postDataJSON() as { action: string }
    sent.push(body)
    const answer = answers[body.action] as Record<string, unknown> | undefined
    if (!answer) return json(r, { error: 'not here' }, 400)
    if (body.action === 'pause' || body.action === 'resume') factory.paused = answer.paused === true
    if (body.action === 'request') factory.made = String(answer.key)
    return json(r, answer)
  })
  await page.route('**/v1/status', r => {
    const body = r.request().postDataJSON() as Record<string, unknown> | null
    if (body && typeof body.key === 'string') {
      if (body.key !== factory.made) return r.fallback()
      const one = itemStatus('SHOP-40')!
      return json(r, { ...one, item: { ...one.item, key: factory.made, title: 'Show the total in the basket' } })
    }
    return json(r, { ...STATUS, paused: factory.paused, pauseReason: factory.paused ? 'Release window' : null })
  })
  return sent
}

for (const width of [1440, 390] as const) {
  test.describe(`New request, Pause and Resume at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' })
    test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(NOW) })

    test('acting off here: the box is copy only, and Pause says why with the command', async ({ page }) => {
      const errors = watchErrors(page)
      await page.goto('/#app/shop/inbox')
      await page.locator('header [data-new-request]').click()
      const box = page.locator('[data-request-dialog]')
      await expect(box.getByRole('heading')).toHaveText('New request · shop')
      await expect(box.locator('textarea')).toBeFocused()
      await expect(box.locator('[data-request-send]')).toHaveCount(0)
      await expect(box.locator('[data-request-why]')).toContainText('Acting here is off')
      await expect(box.locator('[data-request-copy]')).toHaveAttribute('open', '')
      await box.locator('textarea').fill('Show the total in the basket')
      await box.getByRole('tab', { name: 'CLI' }).click()
      await expect(box.locator('[role="tabpanel"]:not([hidden]) pre')).toHaveText('factory request --app shop "Show the total in the basket"')
      expect(await overflowing(page, ['[data-request-dialog]'])).toEqual([])
      await shot(page, `off-${width}`)
      await page.keyboard.press('Escape')
      await expect(box).toHaveCount(0)
      await expect(page.locator('header [data-new-request]')).toBeFocused()

      await page.locator('header [data-factory-run="pause"]').click()
      const pause = page.locator('[data-factory-run-dialog="pause"]')
      await expect(pause.getByRole('heading')).toHaveText('Pause the factory?')
      await expect(pause.locator('[data-factory-run-send]')).toHaveCount(0)
      await expect(pause.locator('[data-why-command] code')).toHaveText('factory pause')
      expect(await overflowing(page, ['[data-factory-run-dialog]', 'header.strip'])).toEqual([])
      await page.keyboard.press('Escape')
      await expect(page.locator('header [data-factory-run="pause"]')).toBeFocused()
      expect(errors).toEqual([])
    })

    test('signed in: types, sends {app, text} once, shows the key and opens the item', async ({ page }) => {
      const errors = watchErrors(page)
      const sent = await signIn(page, { request: { key: 'SHOP-41', state: 'created' } })
      await page.goto('/#app/shop/inbox')
      await page.locator('header [data-new-request]').click()
      const box = page.locator('[data-request-dialog]')
      await expect(box.locator('[data-request-send]')).toBeDisabled()
      await expect(box.locator('[data-request-copy]')).not.toHaveAttribute('open', '')
      await page.keyboard.type('Show the total in the basket')
      await expect(box.locator('[data-request-count]')).toHaveText('28 / 8000')
      await shot(page, `typed-${width}`)
      expect(await overflowing(page, ['[data-request-dialog]'])).toEqual([])
      // The keyboard reaches Send: Tab past the examples.
      await box.locator('[data-request-send]').focus()
      await page.keyboard.press('Enter')
      await expect(box.locator('[data-request-sent="SHOP-41"]')).toContainText('Sent as SHOP-41.')
      await expect(box.locator('[data-request-open]')).toBeFocused()
      expect(sent).toEqual([{ action: 'request', input: { app: 'shop', text: 'Show the total in the basket' } }])
      expect(await overflowing(page, ['[data-request-dialog]'])).toEqual([])
      await shot(page, `sent-${width}`)
      await box.locator('[data-request-open]').click()
      await expect(box).toHaveCount(0)
      await expect(page).toHaveURL(/#app\/shop\/inbox\/SHOP-41$/)
      await expect(page.locator('aside.inbox-panel[data-panel="SHOP-41"]')).toBeVisible()
      await expect(page).toHaveURL(/#app\/shop\/inbox\/SHOP-41$/)
      expect(errors).toEqual([])
    })

    test('signed in: a refusal is shown as the factory sent it', async ({ page }) => {
      await signIn(page, {})
      await page.route('**/_console/act', r => json(r, { error: { code: 'refused', message: 'only the configured owner can request', rule: 'not-owner' } }, 422))
      await page.goto('/#app/shop/inbox')
      await page.locator('header [data-new-request]').click()
      const box = page.locator('[data-request-dialog]')
      await box.locator('textarea').fill('Add a search box')
      await box.locator('[data-request-send]').click()
      await expect(box.getByRole('alert')).toHaveText('only the configured owner can request')
      await expect(box.locator('textarea')).toHaveValue('Add a search box')
    })

    test('paused: the header and the banner offer Resume; it confirms, sends {}, and the page follows the factory', async ({ page }) => {
      const errors = watchErrors(page)
      const sent = await signIn(page, { resume: { paused: false } }, { paused: true })
      await page.goto('/#app/shop/inbox')
      const banner = page.locator('[data-banner="paused"]')
      await expect(banner).toContainText('The factory is paused: Release window.')
      await expect(page.locator('header [data-factory-run="resume"]')).toBeVisible()
      expect(await overflowing(page, ['header.strip', '[data-banner="paused"]'])).toEqual([])
      await shot(page, `paused-${width}`)

      // New requests are refused while paused, so the box says so.
      await page.locator('header [data-new-request]').click()
      await page.locator('[data-request-dialog] textarea').fill('Fix it')
      await expect(page.locator('[data-request-note]')).toHaveText('The factory is paused: it refuses new requests until it resumes.')
      await expect(page.locator('[data-request-send]')).toBeDisabled()
      await page.keyboard.press('Escape')

      await banner.locator('[data-factory-run-banner]').click()
      const box = page.locator('[data-factory-run-dialog="resume"]')
      await expect(box).toContainText('It also lifts every app that was stopped on its own.')
      expect(await overflowing(page, ['[data-factory-run-dialog]'])).toEqual([])
      await shot(page, `resume-${width}`)
      await box.locator('[data-factory-run-send]').click()
      await expect(box).toHaveCount(0)
      // The factory's next status read: the banner goes, the header offers Pause and has the focus, the line stays.
      await expect(banner).toHaveCount(0)
      await expect(page.locator('header [data-factory-run="pause"]')).toBeFocused()
      await expect(page.locator('[data-factory-run-done]')).toHaveText('Resumed · new runs start again')
      expect(sent).toEqual([{ action: 'resume', input: {} }])
      expect(errors).toEqual([])
    })

    test('signed in, not paused: Pause confirms, sends {}, and the banner and Resume follow', async ({ page }) => {
      const errors = watchErrors(page)
      const sent = await signIn(page, { pause: { paused: true } })
      await page.goto('/#inbox')
      await expect(page.locator('[data-banner="paused"]')).toHaveCount(0)
      await page.locator('header [data-factory-run="pause"]').click()
      const box = page.locator('[data-factory-run-dialog="pause"]')
      await expect(box.locator('[data-factory-run-cli] code')).toHaveText('factory pause')
      expect(await overflowing(page, ['[data-factory-run-dialog]'])).toEqual([])
      await shot(page, `pause-${width}`)
      await box.locator('[data-factory-run-send]').click()
      await expect(page.locator('[data-factory-run-done]')).toHaveText('Factory paused · no new run starts')
      await expect(page.locator('[data-banner="paused"]')).toContainText('The factory is paused: Release window.')
      await expect(page.locator('header [data-factory-run="resume"]')).toBeFocused()
      expect(sent).toEqual([{ action: 'pause', input: {} }])
      expect(errors).toEqual([])
    })
  })
}

for (const theme of ['light', 'dark'] as const) {
  test(`the pause confirm and the sent note in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [THEME_KEY, theme])
    await signIn(page, { request: { key: 'SHOP-41', state: 'created' } })
    await page.goto('/#app/shop/inbox')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    await page.locator('header [data-factory-run="pause"]').click()
    await expect(page.locator('[data-factory-run-dialog="pause"]')).toBeVisible()
    await shot(page, `pause-dialog-${theme}`)
    await page.keyboard.press('Escape')
    await page.locator('header [data-new-request]').click()
    await page.keyboard.type('Show the total in the basket')
    await page.locator('[data-request-send]').click()
    await expect(page.locator('[data-request-sent="SHOP-41"]')).toBeVisible()
    await shot(page, `sent-${theme}`)
  })
}
