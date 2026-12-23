// GitHub roles on (access.fromGitHub), through a console server of its own (server/proxy.ts with a console key, in this
// process) whose factory and GitHub are stand-ins: nothing leaves this machine. A signed-out page names nobody, so the
// console refuses its reads; the page still shows a way to sign in and asks no more often than it polls. One tab, two
// people: a sign-out and a device sign-in load the page again, so nothing of the first person stays.
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { createProxyServer } from '../server/proxy.ts'
import { CONFIG, NEEDS, STATUS } from './fixtures.ts'
import { answer } from './stub-factory.ts'

const KEY = 'e2e-stub-console-key'
const OPEN = ['/v1/config', '/v1/whoami']
interface Sent { path: string; user: string | null }

/** A console with the switch on. `people`: who signs in, in turn; each sees their own login in every item's title. */
async function start(people: string[]) {
  const sent: Sent[] = []
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const stub: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    if (url.pathname === '/login/device/code') {
      return json({ device_code: 'e2e-device', user_code: 'ABCD-EFGH', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 1 })
    }
    if (url.pathname === '/login/oauth/access_token') return json({ access_token: `e2e-token-${people.shift()}`, token_type: 'bearer' })
    if (url.hostname !== '127.0.0.1') throw new Error('not stood in for')
    const user = new Headers(init?.headers).get('x-asf-user-token')?.replace('e2e-token-', '') ?? null
    sent.push({ path: url.pathname, user })
    const titled = <T extends object>(rows: readonly T[]) => rows.map(r => ('title' in r ? { ...r, title: `seen by ${user}` } : r))
    if (url.pathname === '/v1/config') {
      return json({ ...CONFIG, access: { fromGitHub: true }, consoleSignIn: { clientId: 'Iv1.example', kind: 'github-app' }, decisionDoors: { doors: ['cli', 'console'], origin: 'policy' } })
    }
    if (url.pathname === '/v1/whoami') return json({ login: user, level: null, owner: false, canDecide: false, canAct: false, decisionDoors: ['console'], roles: { factory: user && 'read', apps: [] } })
    if (url.pathname === '/v1/status' && String(init?.body) === '{}') return json({ ...STATUS, items: titled(STATUS.items) })
    if (url.pathname === '/v1/needs-you') return json({ ...NEEDS, rows: titled(NEEDS.rows) })
    const value = answer(url.pathname, JSON.parse(String(init?.body || '{}')) as Record<string, unknown>)
    return value === null ? json({ error: 'not-found' }, 404) : json(value)
  }
  const server = createProxyServer({ distDir: fileURLToPath(new URL('../dist', import.meta.url)), token: KEY, consoleToken: KEY, fetch: stub })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const close = () => new Promise<void>(ok => { server.close(() => ok()); server.closeAllConnections() })
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, sent, close }
}

/** A sign-in button a person can use now. On a phone it may be in the closed sidebar (inert): then it is opened first. */
async function button(page: Page) {
  const usable = page.locator('[data-sign-in-button]:visible:not([inert] *)').first()
  const menu = page.getByRole('button', { name: 'Open navigation' })
  await expect(page.locator('[data-sign-in-button]').first()).toBeAttached()
  if (!await usable.isVisible() && await menu.isVisible()) await menu.click()
  return usable
}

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
      const mark = () => page.evaluate(() => { (globalThis as { mark?: boolean }).mark = true })
      const marked = () => page.evaluate(() => (globalThis as { mark?: boolean }).mark === true)
      const signIn = async (login: string) => {
        await mark()
        await (await button(page)).click()
        await expect(page.getByText(`seen by ${login}`).first()).toBeVisible()
        expect(await marked()).toBe(false)
      }
      try {
        await page.goto(`${c.url}/#app/shop/inbox`)
        await signIn('ana-example')
        await mark()
        await page.locator(width < 1024 ? '[data-account-trigger="top"]' : '[data-account-trigger="side"]').click()
        await page.locator('[data-account-sign-out]').click()
        await expect(page.locator('[data-sign-in-button]').first()).toBeAttached()
        await expect(page.getByText('seen by ana-example')).toHaveCount(0)
        expect(await marked()).toBe(false)
        // The person signed out themselves: the page does not say that the sign-in ended.
        await expect(page.locator('[data-sign-in-ended]')).toHaveCount(0)
        await signIn('lee-example')
        await expect(page.getByText('seen by ana-example')).toHaveCount(0)
        expect(c.sent.filter(s => !OPEN.includes(s.path) && s.user === null)).toEqual([])
      } finally { await c.close() }
    })
  })
}
