// The remote address with deciding there on (`remoteDecisions: "on"`), through the real console server and the stub
// factory, at 390 px and 1280 px: signed out, sign in then accept, not the owner, a sign-in that ends (typed text kept,
// nothing shown as done), refused as `not-owner`, too many reads (429), and what is never served there (review, Sync,
// mocks). And with today's answers, view only. The console server's own routes and GitHub are stood in for with
// page.route: no real sign-in, decision, email or hostname. Every page here is served with the Content-Security-Policy
// below. No console error, no sideways scroll, 44 px tap targets at 390 px. REMOTE_SHOTS=<folder> saves screenshots.
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { expect, test, type Page, type Route } from '@playwright/test'
import { itemStatus, NEEDS, STATUS } from './fixtures.ts'
import { overflowing } from './overflowing.ts'

const NOW = new Date('2026-12-20T12:00:00.000Z')
const EMAIL = 'owner@example.test'
const KEY = 'SHOP-60'
const PR_KEY = 'SHOP-63'
const OWNER = { login: 'example-owner', level: 'ship', owner: true, canDecide: true, canAct: true, decisionDoors: ['cli', 'console'] }
const AUTHORIZE = 'https://github.com/login/oauth/authorize?client_id=Iv1.example&state=e2e'
const NOTE = 'Round each line first, then the total.'

const OFF = { decide: 'off', code: 'remote', reason: 'decisions are only possible on this computer' }
const OUT = { decide: 'signed-out', decisions: 'on', signIn: 'web' }
const IN = { decide: 'signed-in', decisions: 'on', signIn: 'web', expiresAt: '2026-12-20T20:00:00.000Z' }
const NOT_OWNER = { ...OUT, code: 'not-owner' }
const REFUSED = { error: 'only the factory’s owner decides and acts from the remote address', code: 'not-owner' }

/** The brief SHOP-60 waits with: a draft that can be accepted. */
const BRIEF = { route: 'direct', title: 'Round the cart total half up', intent: 'The cart total rounds down; round half up instead.', acceptance: ['A total of 10.005 shows 10.01'], questions: [], version: 1, status: 'draft', sha256: 'a'.repeat(64), acceptable: true }
const waiting = (state = 'triaged') => {
  const s = itemStatus(KEY)!
  return { ...s, item: { ...s.item, state, runState: null, waitKind: null, prNumber: null, prUrl: null, title: BRIEF.title }, brief: { ...BRIEF, status: state === 'triaged' ? 'draft' : 'accepted' }, run: null, step: null, events: [] }
}

/** The console server's policy at this address (PR 126). The one inline script is index.html's theme script, by its hash. */
const policy = (html: string) => {
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`)
  expect(inline).toHaveLength(1)
  return `default-src 'none'; script-src 'self' ${inline[0]}; connect-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
}

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

interface World {
  session: Record<string, unknown>
  /** What /_console/decide answers next. */
  decide: { status: number; body: unknown }
  sent: unknown[]
  /** Item reads answer 429 while true. */
  busy: boolean
  accepted: boolean
  /** The factory cancelled the item: it is on no list. */
  gone: boolean
  /** Roles from GitHub are on: every read but config needs a sign-in. */
  roles: boolean
  /** Parts of the plan, in place of the fixture's. */
  brief: Record<string, unknown>
  /** The item's title in the plan, the list and its needs-you row, in place of the fixture's. */
  title: string | null
  /** Paths the page asked for. */
  asked: string[]
  /** Statuses a test stands in for on purpose. */
  allow: string[]
  errors: string[]
}

/** The item's own read: its plan with the parts a test sets. */
const plan = (w: World) => {
  const s = waiting(w.accepted ? 'queued' : 'triaged')
  return { ...s, item: { ...s.item, ...(w.title ? { title: w.title } : {}) }, brief: { ...s.brief as object, ...w.brief, ...(w.title ? { title: w.title } : {}) } }
}

async function open(page: Page, hash: string, over: Partial<World> = {}, remoteDecisions: 'on' | null = 'on'): Promise<World> {
  const w: World = { session: OUT, decide: { status: 200, body: { key: KEY, state: 'queued' } }, sent: [], busy: false, accepted: false, gone: false, roles: false, brief: {}, title: null, asked: [], allow: [], errors: [], ...over }
  await page.clock.install({ time: NOW })
  page.on('request', r => w.asked.push(new URL(r.url()).pathname))
  page.on('response', r => {
    const path = new URL(r.url()).pathname
    if (r.status() === 404 && (path === '/v1/learn/suggestions' || /^\/v1\/items\/[A-Z0-9-]+\/explain\.json$/.test(path))) return
    // The stub serves no digest; and a page opened on an item reads its visuals until it knows it is remote.
    if (r.status() === 404 && path === '/v1/digest') return
    if (r.status() === 503 && /^\/v1\/items\/[A-Z0-9-]+\/visuals$/.test(path)) return
    if (r.status() >= 400 && !w.allow.includes(`${r.status()} ${path}`)) w.errors.push(`${r.status()} ${path}`)
  })
  // A refused load under the policy is a console error too, so every test here also tests the policy.
  page.on('console', m => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) w.errors.push(m.text()) })
  page.on('pageerror', e => w.errors.push(String(e)))
  await page.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }))
  await page.route(u => u.pathname === '/' && u.hostname === '127.0.0.1', async r => {
    const answer = await r.fetch()
    const html = await answer.text()
    await r.fulfill({ response: answer, body: html, headers: { ...answer.headers(), 'content-security-policy': policy(html) } })
  })
  await page.route('**/_console.json', async r => {
    const answer = await r.fetch()
    await json(r, { ...await answer.json(), email: EMAIL, ...(remoteDecisions ? { remoteDecisions } : {}) })
  })
  await page.route('**/_console/session', r => json(r, w.session))
  await page.route('**/_console/whoami', r => json(r, w.session.decide === 'signed-in' ? { viewer: 'signed-in', whoami: OWNER } : { viewer: 'remote' }))
  await page.route('**/_console/decide', r => {
    w.sent.push(r.request().postDataJSON())
    if (w.decide.status === 200) w.accepted = true
    return json(r, w.decide.body, w.decide.status)
  })
  // Accepted: the row leaves needs-you and the item is queued, as the factory does.
  const nobody = () => w.roles && w.session.decide !== 'signed-in'
  const signInFirst = (r: Route) => json(r, { error: { code: 'refused', message: 'sign in with GitHub to see this', rule: 'sign-in-again' } }, 422)
  await page.route('**/v1/needs-you', r => nobody() ? signInFirst(r) : (w.accepted || w.gone ? json(r, { ...NEEDS, rows: NEEDS.rows.filter(n => !('key' in n) || n.key !== KEY) }) : r.fallback()))
  await page.route('**/v1/status', r => {
    if (nobody()) return signInFirst(r)
    const body = r.request().postDataJSON() as { key?: string } | null
    if (!body?.key && w.gone) return json(r, { ...STATUS, items: STATUS.items.filter(i => i.key !== KEY) })
    if (!body?.key && w.accepted) return json(r, { ...STATUS, items: [...STATUS.items.filter(i => i.key !== KEY), waiting('queued').item] })
    if (body?.key !== KEY) return r.fallback()
    return w.busy ? json(r, { error: 'too many item reads; try again in a minute' }, 429) : json(r, plan(w))
  })
  const { title } = w
  if (title) {
    const named = <T extends object>(x: T) => ('key' in x && x.key === KEY ? { ...x, title } : x)
    await page.route('**/v1/needs-you', r => json(r, { ...NEEDS, rows: NEEDS.rows.map(named) }))
    await page.route('**/v1/status', r => ((r.request().postDataJSON() as { key?: string } | null)?.key ? r.fallback() : json(r, { ...STATUS, items: STATUS.items.map(named) })))
  }
  await page.goto(`/${hash}`)
  return w
}

/** GitHub's page and the callback, stood in for: GitHub sends the browser straight back, and the sign-in then ends as `after`. */
async function github(page: Page, w: World, after: Record<string, unknown>, returnTo: string) {
  await page.route('**/_console/signin/web', r => json(r, { authorizeUrl: AUTHORIZE }))
  await page.route('https://github.com/**', r => {
    w.session = after
    return r.fulfill({ contentType: 'text/html', body: `<!doctype html><title>GitHub</title><script>location.replace(${JSON.stringify(new URL(returnTo, page.url()).href)})</script>` })
  })
}

async function shot(page: Page, name: string, at?: string) {
  const dir = process.env.REMOTE_SHOTS
  if (!dir) return
  if (at) await page.locator(at).first().evaluate(e => e.scrollIntoView({ block: 'center' }))
  await page.screenshot({ path: join(dir, `remote-${name}-${page.viewportSize()!.width}.png`) })
}

/** The contrast of an element's text on its own fill, from the computed colours once no transition runs. */
const contrast = (page: Page, sel: string) => page.locator(sel).first().evaluate(async el => {
  await Promise.all(el.getAnimations().map(a => a.finished))
  const px = (c: string) => {
    const g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')!
    g.fillStyle = c
    g.fillRect(0, 0, 1, 1)
    return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  }
  const lum = ([r, g, b]: number[]) => 0.2126 * r + 0.7152 * g + 0.0722 * b
  const css = getComputedStyle(el)
  const [a, b] = [lum(px(css.color)), lum(px(css.backgroundColor))].sort((x, y) => y - x)
  return (a + 0.05) / (b + 0.05)
})

/** The visible controls smaller than 44 px (or, for fields, with text under 16 px, which iOS zooms into). */
const small = (page: Page, scope: string) => page.evaluate(sel => {
  const out: string[] = []
  for (const root of document.querySelectorAll(sel)) {
    for (const el of root.querySelectorAll<HTMLElement>('button, input:not([type="checkbox"], [type="file"]), select, textarea')) {
      const b = el.getBoundingClientRect()
      if (!b.width || !b.height || el.closest('[inert]')) continue
      const field = el.tagName !== 'BUTTON'
      if (b.height < 43.5 || (field && parseFloat(getComputedStyle(el).fontSize) < 16)) out.push(`${el.tagName} "${(el.textContent || el.getAttribute('aria-label') || '').slice(0, 30)}" ${Math.round(b.width)}x${Math.round(b.height)}`)
    }
  }
  return out
}, scope)

for (const width of [390, 1280] as const) {
  test.describe(`the remote address at ${width} px`, () => {
    test.use({ viewport: { width, height: width === 390 ? 844 : 900 }, reducedMotion: 'reduce' })
    const phone = width === 390
    const fits = async (page: Page, ...selectors: string[]) => {
      expect(await overflowing(page, selectors)).toEqual([])
      if (phone) for (const s of selectors) expect(await small(page, s)).toEqual([])
    }

    test("today's answers: view only, no sign-in, nothing new", async ({ page }) => {
      const w = await open(page, '#inbox', { session: OFF }, null)
      await expect(page.locator('[data-banner="remote"]')).toHaveText('View only on the remote address. Actions are commands to copy.')
      await expect(page.locator('[data-sign-in], [data-sign-in-other], [data-remote-limits]')).toHaveCount(0)
      await expect(page.locator('[data-sync="page"]')).toBeVisible()
      await expect(page.locator('html')).not.toHaveAttribute('data-remote', /./)
      await shot(page, 'off')
      expect(w.errors).toEqual([])
    })

    test('signed out, sign in with GitHub, then accept', async ({ page }) => {
      const hash = `#inbox/${KEY}`
      const w = await open(page, hash)
      // On a phone the open item hides the list and its banner: its card has the button.
      const signIn = page.locator(phone ? '[data-sign-in-cta] [data-sign-in-button]' : '[data-banner="signed-out"] [data-sign-in-button]')
      await expect(signIn).toHaveText('Sign in with GitHub')
      await expect(page.locator('[data-send], [data-sync]')).toHaveCount(0)
      await expect(page.locator('[data-cards] .cmd').first()).toBeAttached()
      await fits(page, '[data-cards]', 'header.strip')
      await shot(page, 'signed-out-item')

      await github(page, w, IN, `/${hash}`)
      await signIn.click()
      const accept = page.locator('[data-decide="accept"]')
      await expect(accept).toBeVisible()
      await expect(page.locator('[data-banner="signed-out"], [data-banner="remote"]')).toHaveCount(0)
      await expect(page.locator(`[data-account-trigger="${phone ? 'top' : 'side'}"]`)).toBeVisible()
      await expect(accept.locator('[data-mocks-not-shown="accept"]')).toContainText('Mocks are not shown here. Check for them on the factory\'s computer before you accept.')
      await expect(page.locator('[data-mocks-not-shown="panel"]')).toHaveText("Mocks are not shown here. See them on the factory's computer.")
      await expect(accept.locator('[data-send="accept"]')).toBeDisabled()
      await accept.locator('[data-confirm="accept"]').fill(KEY)
      await fits(page, '[data-cards]', 'header.strip')
      await shot(page, 'owner-accept', '[data-send="accept"]')
      expect(await contrast(page, '[data-send="accept"]')).toBeGreaterThanOrEqual(4.5)
      await accept.locator('[data-send="accept"]').click()
      await expect.poll(() => w.sent).toEqual([{ action: 'accept', input: { key: KEY, confirmKey: KEY, version: 1, sha256: BRIEF.sha256 }, seen: { version: 1, sha256: BRIEF.sha256 } }])
      await expect(page.locator('[data-send="accept"]')).toHaveCount(0)
      await expect(page.locator('[data-said]')).toHaveText('Accepted. The factory takes it from here.')
      await expect(page.locator('[data-said]')).toBeInViewport()
      await expect(page.locator('[data-pane-kind]')).toHaveText('Queued')
      await shot(page, 'owner-accepted')
      expect(w.asked.filter(p => /_console\/(review|sync)/.test(p))).toEqual([])
      expect(w.errors).toEqual([])
    })

    for (const [name, session, banner] of [['signed-out', OUT, 'signed-out'], ['not-owner', NOT_OWNER, 'remote'], ['owner', IN, null]] as const) {
      test(`the Inbox, ${name}: its banner, and it fits`, async ({ page }) => {
        const w = await open(page, '#inbox', { session })
        await expect(page.locator('[data-row]').first()).toBeVisible()
        await expect(page.locator('[data-sync]')).toHaveCount(0)
        if (banner) await expect(page.locator(`[data-banner="${banner}"] button`)).toBeVisible()
        else await expect(page.locator('[data-banner="signed-out"], [data-banner="remote"]')).toHaveCount(0)
        await expect(page.locator('[data-need="question"] [data-sentence]').first()).toContainText(name === 'owner' ? 'answer here' : 'answer in your terminal')
        await fits(page, ...(banner ? [`[data-banner="${banner}"]`] : []), 'header.strip')
        await shot(page, name)
        expect(w.errors).toEqual([])
      })
    }

    test('ended, on the Inbox: Sign in again', async ({ page }) => {
      const w = await open(page, '#inbox', { session: IN })
      await expect(page.locator(`[data-account-trigger="${phone ? 'top' : 'side'}"]`)).toBeVisible()
      w.session = OUT
      await page.clock.runFor(61_000)
      const banner = page.locator('[data-banner="signed-out"][data-sign-in-ended]')
      await expect(banner.locator('[data-sign-in-button]')).toHaveText('Sign in again')
      await fits(page, '[data-banner="signed-out"]')
      await shot(page, 'ended')
      expect(w.errors).toEqual([])
    })

    test('not the owner: view only with one line why, a small way to use another account, no other prompt', async ({ page }) => {
      const hash = `#inbox/${KEY}`
      const w = await open(page, hash)
      await github(page, w, NOT_OWNER, `/${hash}`)
      await page.locator(phone ? '[data-sign-in-cta] [data-sign-in-button]' : '[data-banner="signed-out"] [data-sign-in-button]').click()
      const banner = page.locator(phone ? '[data-not-owner-card]' : '[data-banner="remote"]')
      await expect(banner).toContainText("Only the factory's owner can decide.")
      await expect(page.locator('[data-sign-in-other]:visible')).toHaveCount(1)
      await expect(banner.locator('[data-sign-in-other]')).toHaveText('Use another GitHub account')
      await expect(page.locator('[data-sign-in-button]:visible, [data-send], [data-factory-run], [data-person="signed-out"]')).toHaveCount(0)
      await expect(page.locator('[data-cards] .cmd').first()).toBeAttached()
      await fits(page, '[data-cards]')
      await shot(page, 'not-owner-item')
      w.session = OUT
      await github(page, w, IN, `/${hash}`)
      await banner.locator('[data-sign-in-other]').click()
      await expect(page.locator('[data-decide="accept"]')).toBeVisible()
      expect(w.errors).toEqual([])
    })

    test('a sign-in that ended when Accept was pressed: sign in again, the note kept, nothing shown as done', async ({ page }) => {
      const w = await open(page, `#inbox/${KEY}`, { session: IN, allow: ['401 /_console/decide'] })
      const note = page.locator('[data-send-back] textarea')
      await note.fill(NOTE)
      await page.locator('[data-confirm="accept"]').fill(KEY)
      w.session = OUT
      w.decide = { status: 401, body: { error: 'sign in again' } }
      await page.locator('[data-send="accept"]').click()
      await expect(page.locator('[data-banner="signed-out"][data-sign-in-ended] [data-sign-in-button]')).toHaveText('Sign in again')
      await expect(page.locator('[data-sign-in-cta] [data-sign-in-button]')).toHaveText('Sign in again')
      await expect(page.locator('[data-decision-panel]')).toHaveAttribute('data-locked', '')
      await expect(note).toHaveValue(NOTE)
      await expect(page.locator('[data-cards]')).not.toContainText('Sent.')
      await fits(page, '[data-cards]')
      await shot(page, 'ended-item', '[data-decide="accept"]')
      expect(w.errors).toEqual([])
    })

    for (const theme of ['light', 'dark'] as const) {
      test(`Accept and Cancel read on their fill, ${theme}`, async ({ page }) => {
        await page.addInitScript(t => localStorage.setItem('asf-console.theme', t), theme)
        const w = await open(page, `#inbox/${KEY}`, { session: IN })
        await page.locator('[data-confirm="accept"]').fill(KEY)
        await page.locator('[data-cancel-open]').click()
        await page.locator('[data-cancel-reason]').selectOption({ index: 1 })
        const got = { accept: await contrast(page, '[data-send="accept"]'), cancel: await contrast(page, '[data-send="cancel"]') }
        console.log(`contrast ${width} ${theme}: accept ${got.accept.toFixed(2)}, cancel ${got.cancel.toFixed(2)}`)
        expect(Math.min(got.accept, got.cancel)).toBeGreaterThanOrEqual(4.5)
        await shot(page, `owner-accept-${theme}`, '[data-send="accept"]')
        expect(w.errors).toEqual([])
      })
    }

    for (const lost of ['a dropped connection', 'a 502 with its own code'] as const) {
      test(`the answer to Accept is lost (${lost}): it may have been done, and Accept waits for a new read`, async ({ page }) => {
        const w = await open(page, `#inbox/${KEY}`, { session: IN, allow: ['502 /_console/decide', '429 /v1/status'], decide: { status: 502, body: { error: 'no answer came back', code: 'outcome-unknown' } } })
        if (lost === 'a dropped connection') await page.route('**/_console/decide', r => r.abort('connectionreset'))
        const key = page.locator('[data-confirm="accept"]')
        await key.fill(KEY)
        w.busy = true
        await page.locator('[data-send="accept"]').click()
        await expect(page.locator('[data-answer-lost="reading"]')).toContainText('The answer was lost, so this may have been done.')
        await expect(page.locator('[data-said]')).toHaveCount(0)
        await key.fill(KEY)
        await expect(page.locator('[data-send="accept"]')).toBeDisabled()
        await shot(page, 'lost', '[data-answer-lost]')
        w.busy = false
        await page.clock.runFor(16_000)
        await expect(page.locator('[data-answer-lost="read"]')).toContainText('check where it stands')
        await expect(page.locator('[data-send="accept"]')).toBeEnabled()
        // The factory had taken it: the next read shows it.
        w.accepted = true
        await page.clock.runFor(16_000)
        await expect(page.locator('[data-send="accept"]')).toHaveCount(0)
        await expect(page.locator('[data-pane-kind]')).toHaveText('Queued')
        expect(w.errors).toEqual([])
      })
    }

    test('a confirmation goes when the next action is refused', async ({ page }) => {
      const w = await open(page, `#inbox/${KEY}`, { session: IN, allow: ['422 /_console/decide'] })
      let n = 0
      await page.route('**/_console/decide', r => (n++ ? json(r, { error: { code: 'refused', message: 'made-up refusal' } }, 422) : json(r, { key: KEY, state: 'triaged' })))
      const note = page.locator('[data-send-back] textarea')
      await note.fill('Round each line first.')
      await page.locator('[data-send="note"]').click()
      await expect(page.locator('[data-said]')).toBeVisible()
      await page.locator('[data-confirm="accept"]').fill(KEY)
      await page.locator('[data-send="accept"]').click()
      await expect(page.locator('[data-decide="accept"] [role="alert"]')).toContainText('made-up refusal')
      await expect(page.locator('[data-said]')).toHaveCount(0)
      expect(w.errors).toEqual([])
    })

    test('cancelled: the pane goes with its row, and the list says so and takes focus', async ({ page }) => {
      const w = await open(page, '#inbox', { session: IN, decide: { status: 200, body: { key: KEY, state: 'cancelled' } } })
      await page.route('**/_console/decide', r => { w.gone = true; return json(r, w.decide.body) })
      await page.locator(`[data-need="brief"]`, { hasText: KEY }).locator('[data-title]').click()
      await page.locator('[data-cancel-open]').click()
      await page.locator('[data-cancel-reason]').selectOption('later')
      await page.locator('[data-send="cancel"]').click()
      await expect(page.locator('[data-panel]')).toHaveCount(0)
      await expect(page.locator('[data-said]')).toHaveText(`${KEY}: Cancelled.`)
      await expect(page.locator('[data-said]')).toBeInViewport()
      await expect(page.locator('[data-list]')).toBeFocused()
      await shot(page, 'cancelled')
      // Opening another item is the end of it.
      await page.locator('[data-need="question"] [data-title]').first().click()
      await expect(page.locator('[data-panel]')).toBeVisible()
      await expect(page.locator('[data-said]')).toHaveCount(0)
      expect(w.errors).toEqual([])
    })

    test('roles from GitHub are on and nobody is signed in: sign in, never "offline"', async ({ page }) => {
      const w = await open(page, '#inbox', { roles: true, allow: ['422 /v1/status', '422 /v1/needs-you'] })
      const banner = page.locator('[data-banner="signed-out"]')
      await expect(banner).toContainText('Sign in to see this factory.')
      await expect(banner.locator('[data-sign-in-button]')).toBeVisible()
      // Past the reads after which it would be offline.
      await page.clock.runFor(70_000)
      await expect(banner).toBeVisible()
      await expect(page.locator('[data-offline]')).toHaveCount(0)
      await expect(page.locator('body')).not.toContainText("can't be reached")
      await expect(page.locator('.hp-pill')).toHaveText('Signed out')
      await fits(page, '[data-banners]')
      await page.locator('.hp-pill').click()
      await expect(page.locator('[data-health-detail]')).not.toContainText('Offline')
      await page.keyboard.press('Escape')
      await shot(page, 'roles-signed-out')
      for (const hash of ['#runs', '#apps', '#dashboard', '#context', '#health']) {
        await page.evaluate(h => { location.hash = h }, hash)
        await expect(page.locator('[data-not-loaded="signed-out"]')).toBeVisible()
        await expect(banner.locator('[data-sign-in-button]')).toBeVisible()
      }
      await page.evaluate(() => { location.hash = '#inbox' })
      await github(page, w, IN, '/#inbox')
      await banner.locator('[data-sign-in-button]').click()
      await expect(page.locator('[data-need="brief"]').first()).toBeVisible()
      await expect(banner).toHaveCount(0)
      // The sign-in ends with the list on screen: it stays, and the page says what to do, not that the factory is gone.
      w.session = OUT
      await page.clock.runFor(100_000)
      await expect(banner).toBeVisible()
      await expect(page.locator('[data-need="brief"]').first()).toBeVisible()
      await expect(page.locator('[data-offline]')).toHaveCount(0)
      await expect(page.locator('.hp-pill')).toHaveText('Signed out')
      expect(w.errors).toEqual([])
    })

    test('a lost answer is still said after the item is closed and opened again', async ({ page }) => {
      const w = await open(page, '#inbox', { session: IN, allow: ['429 /v1/status'] })
      await page.route('**/_console/decide', r => { w.busy = true; return r.abort('connectionreset') })
      const row = page.locator('[data-need="brief"]', { hasText: KEY }).locator('[data-title]')
      await row.click()
      await page.locator('[data-confirm="accept"]').fill(KEY)
      await page.locator('[data-send="accept"]').click()
      await expect(page.locator('[data-answer-lost="reading"]')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.locator('[data-panel]')).toHaveCount(0)
      await row.click()
      await expect(page.locator('[data-panel]')).toBeVisible()
      await expect(page.locator('[data-answer-lost="reading"]')).toContainText('The answer was lost, so this may have been done.')
      await page.locator('[data-confirm="accept"]').fill(KEY)
      await expect(page.locator('[data-send="accept"]')).toBeDisabled()
      await shot(page, 'lost-reopened', '[data-answer-lost]')
      w.busy = false
      await page.clock.runFor(16_000)
      await page.locator('[data-confirm="accept"]').fill(KEY)
      await expect(page.locator('[data-send="accept"]')).toBeEnabled()
      expect(w.errors).toEqual([])
    })

    test("Cloudflare's sign-in ended: probably not sent, and the page says to reload and check", async ({ page }) => {
      const w = await open(page, `#inbox/${KEY}`, { session: IN, allow: ['302 /_console/decide'] })
      let login = 0
      await page.route('https://team.cloudflareaccess.com/**', r => { login++; return r.fulfill({ contentType: 'text/html', body: 'Log in' }) })
      await page.route('**/_console/decide', r => r.fulfill({ status: 302, headers: { location: 'https://team.cloudflareaccess.com/cdn-cgi/access/login' } }))
      await page.locator('[data-confirm="accept"]').fill(KEY)
      await page.locator('[data-send="accept"]').click()
      await expect(page.locator('[data-decide="accept"] [role="alert"]')).toContainText('This was probably not sent: your sign-in to this address ended. Reload the page to sign in again, then check before you send it again.')
      await expect(page.locator('[data-answer-lost], [data-said]')).toHaveCount(0)
      await shot(page, 'access-ended', '[data-decide="accept"] [role="alert"]')
      expect(login).toBe(0)
      expect(w.errors).toEqual([])
    })

    test('a bulk action whose answer is lost: done, unknown and not sent are counted apart', async ({ page }) => {
      const w = await open(page, '#inbox', { session: IN })
      let n = 0
      await page.route('**/_console/act', r => (n++ ? r.abort('connectionreset') : json(r, { runId: 'made-up', state: 'queued' })))
      const boxes = page.locator('[data-need="failed-run"] input[data-select], [data-need="failed-triage"] input[data-select]')
      await expect(boxes.first()).toBeVisible()
      const count = await boxes.count()
      expect(count).toBeGreaterThan(2)
      for (let i = 0; i < count; i++) await boxes.nth(i).check()
      await page.locator('[data-bulk-open="retry"]').click()
      await page.locator('[data-bulk-send="retry"]').click()
      await expect(page.locator('[data-bulk-note]')).toHaveText(`1 done, 1 unknown, ${count - 2} not sent`)
      await expect(page.locator('[data-row-refused]')).toHaveCount(1)
      await expect(page.locator('[data-row-refused]')).toContainText('The answer was lost')
      await shot(page, 'bulk-lost', '[data-row-refused]')
      expect(n).toBe(2)
      expect(w.errors).toEqual([])
    })

    test('an agent-raised plan the owner can read here is not said to be only in the terminal', async ({ page }) => {
      const w = await open(page, '#inbox', { session: IN })
      const raised = itemStatus('SHOP-62')!
      await page.route('**/v1/status', r => ((r.request().postDataJSON() as { key?: string } | null)?.key === 'SHOP-62'
        ? json(r, { ...raised, item: { ...raised.item, state: 'triaged', runState: null, waitKind: null }, brief: BRIEF, run: null, step: null, events: [] }) : r.fallback()))
      await page.locator('[data-need="raised"]', { hasText: 'SHOP-62' }).locator('[data-title]').click()
      await expect(page.locator('[data-plan-acceptance]')).toContainText('10.01')
      await expect(page.locator('[data-panel]')).not.toContainText('Read the brief in your terminal')
      expect(w.errors).toEqual([])
    })

    test('a new request on a dropped line: it cannot be sent twice before the factory answers again', async ({ page }) => {
      const w = await open(page, '#inbox', { session: IN })
      let posts = 0, down = false
      await page.route('**/_console/act', r => { posts++; down = true; return r.abort('connectionreset') })
      await page.route('**/v1/**', r => (down ? r.abort('internetdisconnected') : r.fallback()))
      await page.locator('[data-new-request]').click()
      await page.locator('[data-request-app="shop"]').click()
      await page.locator('[data-request-text]').fill('Fix the total')
      await page.locator('[data-request-send]').click()
      await expect(page.locator('[data-request-error]')).toContainText('so this request may have been created')
      await expect(page.locator('[data-request-note]')).toContainText('You can send again once the Inbox has been read again.')
      await expect(page.locator('[data-request-send]')).toBeDisabled()
      await page.clock.runFor(16_000)
      await expect(page.locator('[data-request-send]')).toBeDisabled()
      await shot(page, 'request-lost', '[data-request-send]')
      down = false
      await page.clock.runFor(16_000)
      await expect(page.locator('[data-request-send]')).toBeEnabled()
      await expect(page.locator('[data-request-text]')).toHaveValue('Fix the total')
      expect(posts).toBe(1)
      expect(w.errors).toEqual([])
    })

    test('the console restarted: whoami finds the sign-in gone, and the page asks to sign in again', async ({ page }) => {
      const w = await open(page, `#inbox/${KEY}`, { session: IN })
      await expect(page.locator('[data-decide="accept"]')).toBeVisible()
      w.session = OUT
      await page.clock.runFor(61_000)
      await expect(page.locator('[data-banner="signed-out"][data-sign-in-ended]')).toContainText('Your GitHub sign-in ended.')
      expect(w.errors).toEqual([])
    })

    test('refused as not the owner: nothing was done, and the page is view only', async ({ page }) => {
      const w = await open(page, `#inbox/${KEY}`, { session: IN, allow: ['403 /_console/decide'] })
      await page.locator('[data-confirm="accept"]').fill(KEY)
      w.session = NOT_OWNER
      w.decide = { status: 403, body: REFUSED }
      await page.locator('[data-send="accept"]').click()
      await expect(page.locator('[data-decide="accept"] [role="alert"]')).toContainText('Nothing was done')
      await expect(page.locator('[data-banner="remote"]')).toContainText("Only the factory's owner can decide.")
      await expect(page.locator('[data-cards]')).not.toContainText('Sent.')
      await expect(page.locator('[data-send="accept"]')).toBeDisabled()
      await shot(page, 'refused', '[data-decide="accept"] [role="alert"]')
      expect(w.errors).toEqual([])
    })

    test('too many item reads (429): the page keeps what it shows and what was typed, and recovers by itself', async ({ page }) => {
      const w = await open(page, `#inbox/${KEY}`, { session: IN, allow: ['429 /v1/status'] })
      await page.locator('[data-confirm="accept"]').fill('SHOP')
      const reads = () => w.asked.filter(p => p === '/v1/status').length
      w.busy = true
      const before = reads()
      await page.clock.runFor(31_000)
      expect(reads()).toBeGreaterThan(before)
      await expect(page.locator('[data-plan-title]')).toHaveText(BRIEF.title)
      await expect(page.locator('[data-confirm="accept"]')).toHaveValue('SHOP')
      w.busy = false
      await page.clock.runFor(16_000)
      await expect(page.locator('[data-confirm="accept"]')).toHaveValue('SHOP')
      await expect(page.locator('[data-cards] [data-stale], [data-panel] [data-stale]')).toHaveCount(0)
      expect(w.errors).toEqual([])
    })

    test('too many item reads on the first one: shown once the factory answers', async ({ page }) => {
      const w = await open(page, `#inbox/${KEY}`, { session: IN, busy: true, allow: ['429 /v1/status'] })
      await expect(page.locator('[data-panel]')).toBeVisible()
      await expect(page.locator('[data-send="accept"]')).toHaveCount(0)
      w.busy = false
      await page.clock.runFor(16_000)
      await expect(page.locator('[data-plan-title]')).toHaveText(BRIEF.title)
      expect(w.errors).toEqual([])
    })

    test('the factory config cannot be read just now: not view only, and read again', async ({ page }) => {
      const w = await open(page, '#inbox', { session: { decide: 'off', code: 'unavailable', reason: 'the factory config could not be read' } })
      await expect(page.locator('[data-row]').first()).toBeVisible()
      await expect(page.locator('[data-banner="remote"]')).toHaveCount(0)
      w.session = OUT
      await page.clock.runFor(16_000)
      await expect(page.locator('[data-banner="signed-out"]')).toBeVisible()
      expect(w.errors).toEqual([])
    })

    test('review and Sync are not there: a plain line and the pull request on GitHub, and the command', async ({ page }) => {
      const w = await open(page, `#inbox/${PR_KEY}`, { session: IN })
      const acts = page.locator('[data-review-acts="remote"]')
      await expect(acts).toContainText('Reviews are not available on the remote address. Review on GitHub.')
      await expect(acts.locator('a')).toHaveAttribute('href', 'https://github.com/example/shop/pull/63')
      await expect(page.locator('[data-review-open]')).toHaveCount(0)
      await fits(page, '[data-cards]')
      await shot(page, 'review', '[data-review-acts]')
      await page.locator('.hp-pill').click()
      await expect(page.locator('[data-remote-limits]')).toHaveText('Pull request review, Sync and mocks are not available on the remote address.')
      await shot(page, 'pill')
      await page.goto('/#apps')
      await page.locator('[data-add-app]').first().click()
      await expect(page.locator('[data-sync-remote]')).toContainText('Sync is not available on the remote address.')
      await expect(page.locator('[data-sync]')).toHaveCount(0)
      await fits(page, '[role="dialog"]')
      await shot(page, 'add-app', '[data-sync-remote]')
      expect(w.errors).toEqual([])
    })

    test('pause and new request open and fit', async ({ page }) => {
      const w = await open(page, '#inbox', { session: IN })
      await page.locator('header [data-factory-run]').click()
      await fits(page, '[data-factory-run-dialog]')
      await shot(page, 'pause')
      await page.keyboard.press('Escape')
      await page.locator('header.strip').getByRole('button', { name: 'New request' }).click()
      await expect(page.locator('[data-request-dialog]')).toBeVisible()
      await fits(page, '[data-request-dialog]')
      await shot(page, 'request')
      // The preview of an attached design is a frame with its own policy, inside this one; a data: picture the page's policy refused would be an error below.
      await page.locator('[data-request-dialog] input[type="file"]').setInputFiles({ name: 'mock.html', mimeType: 'text/html', buffer: Buffer.from('<style>h1{color:rgb(1,2,3);background:url(data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7)}</style><h1>Mock</h1>') })
      const frame = page.frameLocator('[data-request-dialog] iframe')
      await expect(frame.locator('h1')).toHaveCSS('color', 'rgb(1, 2, 3)')
      await expect(frame.locator('h1')).toHaveCSS('background-image', /^url\("data:image\/gif/)
      await shot(page, 'request-design', '[data-request-dialog] iframe')
      expect(w.errors).toEqual([])
    })

    test('every screen loads under the policy', async ({ page }) => {
      test.setTimeout(60_000)
      const w = await open(page, '#inbox', { session: IN })
      for (const h of ['#dashboard', '#apps', '#runs', '#agents', '#machines', '#pipeline', '#context', '#skills', '#settings', '#security', '#app/shop/pipeline', '#app/shop/settings', '#app/shop/security', '#app/shop/context', '#app/shop/runs', '#runs/SHOP-40']) {
        await page.goto(`/${h}`)
        await expect(page.locator('main, .page').first()).toBeVisible()
        await page.waitForTimeout(700)
        expect(await overflowing(page, []), h).toEqual([])
      }
      expect(w.errors).toEqual([])
    })

    test("the pipeline's layout runs in its worker under the policy, the worker's own answer included", async ({ page }) => {
      const w = await open(page, '#inbox', { session: IN })
      const html = await (await page.request.get('/')).text()
      await page.route('**/assets/*', async r => {
        const answer = await r.fetch()
        await r.fulfill({ response: answer, headers: { ...answer.headers(), 'content-security-policy': policy(html) } })
      })
      await page.goto('/#app/shop/pipeline')
      await expect(page.locator('.react-flow__node').first()).toBeVisible()
      expect(w.asked.some(p => /elk-worker/.test(p))).toBe(true)
      expect(w.asked.some(p => /elk\.bundled/.test(p))).toBe(false)
      expect(w.errors).toEqual([])
    })
  })
}

test.describe('long unbroken text at 360 px', () => {
  test.use({ viewport: { width: 360, height: 800 }, reducedMotion: 'reduce' })
  const LONG = '`core/packages/service/src/intake/decision-role-with-a-very-long-name.integration.test.ts`'
  const URL_ = `https://docs.example.com/${'a-very-long-path-segment/'.repeat(5)}end`
  const brief = { title: `Fix ${LONG}`, intent: `See ${URL_}`, acceptance: [`Edit ${LONG} so it passes`, URL_], questions: [`Keep ${LONG}? [${URL_}]`], assumptions: [`It reads ${URL_}`] }
  // A wide font on every machine, as a phone may have one: the test does not pass only because the font here is narrow.
  test.beforeEach(({ page }) => page.addInitScript(() => addEventListener('DOMContentLoaded', () => document.documentElement.style.setProperty('--font-ui', 'Verdana, "DejaVu Sans", sans-serif'))))
  /** What reaches past the right edge of the screen, inside `scope`. */
  const past = (page: Page, scope: string) => page.locator(scope).first().evaluate(root => [root, ...root.querySelectorAll<HTMLElement>('*')]
    .filter(e => e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().right > innerWidth + 0.5).map(e => `${e.tagName} ${(e.textContent ?? '').slice(0, 30)}`))

  const TITLES = { 'a path': `Fix ${LONG}`, 'a URL': `Read ${URL_}` }

  for (const [what, title] of Object.entries(TITLES)) {
    test(`the item pane, ${what} in the title: every criterion is whole beside Accept`, async ({ page }) => {
      const w = await open(page, `#inbox/${KEY}`, { session: IN, brief, title })
      await expect(page.locator('[data-plan-acceptance]')).toContainText(URL_)
      await expect(page.locator('[data-cards]')).toContainText(title)
      expect(await past(page, '[data-panel]')).toEqual([])
      expect(await overflowing(page, ['[data-panel]', '[data-cards]', '[data-decision-panel]'])).toEqual([])
      await shot(page, what === 'a path' ? 'long' : 'long-url', '[data-cards]')
      expect(w.errors).toEqual([])
    })

    test(`Catch up, ${what} in the title`, async ({ page }) => {
      const w = await open(page, '#inbox', { session: IN, brief, title })
      await page.locator('[data-deck-head]').click()
      const card = page.locator(`[data-deck-current][data-deck-slot="${KEY}"]`)
      // Later, on the one card before it.
      await page.keyboard.press('ArrowLeft')
      await expect(card.locator('[data-plan-acceptance]')).toContainText(URL_)
      expect(await past(page, '.ix')).toEqual([])
      expect(await overflowing(page, ['[data-deck]', '[data-decision-panel]'])).toEqual([])
      await page.evaluate(() => scrollTo(0, 0))
      await shot(page, what === 'a path' ? 'long-deck' : 'long-deck-url')
      expect(w.errors).toEqual([])
    })
  }

  test('the item pane, signed out', async ({ page }) => {
    const w = await open(page, `#inbox/${KEY}`, { brief })
    await expect(page.locator('[data-panel]')).toContainText(URL_)
    expect(await past(page, '[data-panel]')).toEqual([])
    expect(w.errors).toEqual([])
  })

  // Narrow and wider still than the font: a short badge could stay beside the title, a long one could push Close away.
  for (const spacing of ['-0.3px', '0px', '0.4px']) test(`the item header, letters ${spacing} apart: the title can be read and Close is at the edge, for every kind of row`, async ({ page }) => {
    const w = await open(page, '#inbox', { session: IN })
    await expect(page.locator('[data-need][data-row]').first()).toBeVisible()
    await page.evaluate(x => { document.body.style.letterSpacing = x }, spacing)
    const kinds = await page.locator('[data-need][data-row]').evaluateAll(rows => [...new Set(rows.map(r => r.getAttribute('data-need')!))])
    expect(kinds.length).toBeGreaterThan(5)
    let badges = 0
    for (const kind of kinds) {
      await page.locator(`[data-need="${kind}"] [data-title]`).first().click()
      const close = page.locator('[data-pane-head] [aria-label="Close"]')
      await expect(close).toBeVisible()
      expect(await past(page, '[data-pane-head]'), kind).toEqual([])
      const head = await page.locator('[data-pane-head]').evaluate(h => {
        const box = (sel: string) => h.querySelector(sel)?.getBoundingClientRect() ?? null
        const [title, badge, x] = [box('h2')!, box('[data-pane-kind]'), box('[aria-label="Close"]')!]
        return { title: title.width, under: badge && badge.top >= title.bottom, edge: innerWidth - x.right }
      })
      expect(head.title, `${kind}: title`).toBeGreaterThanOrEqual(110)
      // No badge once the item has moved on from what its row asked.
      if (head.under !== null) badges++
      expect(head.under, `${kind}: badge under the title`).not.toBe(false)
      expect(head.edge, `${kind}: Close`).toBeLessThanOrEqual(24)
      if (kind === 'run-pr' && spacing === '0px') await shot(page, 'pane-head', '[data-pane-head]')
      await close.click()
    }
    expect(badges).toBeGreaterThan(5)
    expect(w.errors).toEqual([])
  })
})
