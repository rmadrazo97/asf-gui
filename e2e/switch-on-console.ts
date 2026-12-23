// A console server of its own for the browser tests of access.fromGitHub and of a change of person: server/proxy.ts with a
// console key, in this process, whose factory and GitHub are stand-ins. Nothing leaves this machine.
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { expect, type Page } from '@playwright/test'
import { createProxyServer } from '../server/proxy.ts'
import { CONFIG, itemStatus, NEEDS, STATUS } from './fixtures.ts'
import { answer } from './stub-factory.ts'

const KEY = 'e2e-stub-console-key'
export const OPEN = ['/v1/config', '/v1/whoami']
interface Sent { path: string; user: string | null }

/**
 * A console with the switch on (off with `on: false`). `people`: who signs in, in turn; each sees their own login in every
 * item's title, and may decide. `web`: the one-click sign-in is offered.
 */
export async function start(people: string[], { on = true, web = false } = {}) {
  const sent: Sent[] = []
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const stub: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    if (url.pathname === '/login/device/code') {
      return json({ device_code: 'e2e-device', user_code: 'ABCD-EFGH', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 1 })
    }
    if (url.pathname === '/login/oauth/access_token') return json({ access_token: `e2e-token-${people.shift()}`, token_type: 'bearer' })
    // A token the console revokes.
    if (url.hostname === 'api.github.com') return new Response(null, { status: 204 })
    if (url.hostname !== '127.0.0.1') throw new Error('not stood in for')
    const user = new Headers(init?.headers).get('x-asf-user-token')?.replace('e2e-token-', '') ?? null
    sent.push({ path: url.pathname, user })
    const titled = <T extends object>(rows: readonly T[]) => rows.map(r => ('title' in r ? { ...r, title: `seen by ${user}` } : r))
    if (url.pathname === '/v1/config') {
      return json({ ...CONFIG, ...(on ? { access: { fromGitHub: true } } : {}), consoleSignIn: { clientId: 'Iv1.example', kind: 'github-app' }, decisionDoors: { doors: ['cli', 'console'], origin: 'policy' } })
    }
    if (url.pathname === '/v1/whoami') {
      return json({
        login: user, level: user && 'ship', owner: !!user, canDecide: !!user, canAct: !!user, decisionDoors: ['console'],
        ...(on ? { roles: { factory: user && 'admin', apps: user ? [{ app: 'shop', role: 'admin' }] : [] } } : {}),
      })
    }
    if (url.pathname === '/v1/status' && String(init?.body) === '{}') return json({ ...STATUS, items: titled(STATUS.items) })
    if (url.pathname === '/v1/needs-you') return json({ ...NEEDS, rows: titled(NEEDS.rows) })
    const asked = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>
    // SHOP-60 waits for its plan to be accepted or sent back, so its pane has a note to type.
    if (url.pathname === '/v1/status' && asked.key === 'SHOP-60') {
      const one = itemStatus('SHOP-60')
      return json({
        ...one, item: { ...one?.item, state: 'triaged', runState: null }, run: null,
        brief: { version: 1, sha256: 'a'.repeat(64), status: 'draft', title: `seen by ${user}`, intent: 'Move the prices.', acceptance: ['The totals stay the same'], questions: [], assumptions: [] },
      })
    }
    const value = answer(url.pathname, asked)
    return value === null ? json({ error: 'not-found' }, 404) : json(value)
  }
  const server = createProxyServer({ distDir: fileURLToPath(new URL('../dist', import.meta.url)), token: KEY, consoleToken: KEY, fetch: stub, ...(web ? { signInSecret: 'e2e-signin-secret' } : {}) })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const close = () => new Promise<void>(ok => { server.close(() => ok()); server.closeAllConnections() })
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, sent, close }
}

/** A sign-in button a person can use now. On a phone it may be in the closed sidebar (inert): then it is opened first. */
export async function button(page: Page) {
  const usable = page.locator('[data-sign-in-button]:visible:not([inert] *)').first()
  const menu = page.getByRole('button', { name: 'Open navigation' })
  await expect(page.locator('[data-sign-in-button]').first()).toBeAttached()
  if (!await usable.isVisible() && await menu.isVisible()) await menu.click()
  return usable
}

/** Marks the page as it is; a page that was loaded again has no mark. */
export const mark = (page: Page) => page.evaluate(() => { (globalThis as { mark?: boolean }).mark = true })
export const marked = (page: Page) => page.evaluate(() => (globalThis as { mark?: boolean }).mark === true)
