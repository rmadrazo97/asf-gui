// UI-D2, UI-A2 and UI-D3 through the real console server and the stub factory: the deploy line on a merged item in its
// six states, "Attach a design (HTML)" in the New request box, and the "Your design" frame in the item's pane, at 1280
// and 390 px in light and dark. The deploy state and the visuals are answered in the browser (page.route) with the
// factory's shapes (docs/api/v1-schemas.json; server/visuals.ts's raw headers); acting is signed in the same way as
// e2e/request.e2e.ts. No console error, no horizontal overflow. SHIP_SHOTS=<folder> saves a screenshot of each.
import { join } from 'node:path'
import { expect, test, type Page, type Route } from '@playwright/test'
import { VISUAL_RAW_HEADERS } from '../server/visuals.ts'
import { THEME_KEY } from '../src/theme.ts'
import { itemStatus } from './fixtures.ts'
import { overflowing } from './overflowing.ts'

const NOW = new Date('2026-12-20T12:00:00.000Z')
const MERGED = 'SHOP-12'
const SHA = '4f2a9c1'.padEnd(40, '7')
const OWNER = { login: 'example-owner', level: 'ship', owner: true, canDecide: true, canAct: true, decisionDoors: ['console'] }
/** A made-up design: a sketch of a page. The image handler must not run (sandbox="") and nothing outside may load. */
const DESIGN = `<body style="margin:0;font:14px system-ui;background:#fffef8;color:#222"><div style="padding:16px">
<div style="display:flex;border-bottom:2px dashed #bbb;padding-bottom:8px"><b style="font-size:20px">All apps</b></div>
<div class="card" style="border:2px solid #222;border-radius:12px;padding:10px;margin-top:12px">Shop · 2 for you</div>
<p id="m">static</p><img alt="" src="data:," onerror="document.getElementById('m').textContent='ran'">
<img alt="" src="https://example.invalid/pixel.png"><div style="background:url(https://example.invalid/bg.png)">bg</div></div></body>`
/**
 * A made-up design the console's own check passes (no src, href, handler or plain url()), with one outside load it
 * cannot see: a CSS escape in `url(`, which the factory decodes and refuses. The preview's policy must still block it.
 */
const PICKED = `<body style="margin:0;font:14px system-ui;background:#fffef8;color:#222"><div style="padding:16px">
<div style="display:flex;border-bottom:2px dashed #bbb;padding-bottom:8px"><b style="font-size:20px">All apps</b></div>
<div class="card" style="border:2px solid #222;border-radius:12px;padding:10px;margin-top:12px">Shop · 2 for you</div>
<div style="background:u\\72l(https://example.invalid/bg.png);height:20px">bg</div></div></body>`

async function shot(page: Page, name: string) {
  const dir = process.env.SHIP_SHOTS
  if (dir) await page.screenshot({ path: join(dir, `ship-${name}.png`) })
}

/** Console errors and failed loads, less the expected ones (no explain diagrams, the 503 visuals list with no key). */
function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('response', r => {
    const path = new URL(r.url()).pathname
    if (r.status() === 404 && (path === '/v1/learn/suggestions' || /^\/v1\/items\/[A-Z0-9-]+\/explain\.json$/.test(path))) return
    if (r.status() === 503 && /^\/v1\/items\/[A-Z0-9-]+\/visuals$/.test(path)) return
    if (r.status() >= 400) errors.push(`${r.status()} ${path}`)
  })
  page.on('console', m => {
    const t = m.text()
    // The browser's notes that it blocked the sandboxed design's handler and its outside loads: expected.
    if (m.type() === 'error' && !/^Failed to load resource/.test(t) && !/sandboxed|Content Security Policy/.test(t)) errors.push(t)
  })
  page.on('pageerror', e => errors.push(String(e)))
  return errors
}

/**
 * Every load of example.invalid that got past the frame's policy to the network: the context's route sees each one
 * (and answers it, so a load that is let through is seen, not lost to DNS). A load the CSP blocks never gets here.
 */
async function watchOutside(page: Page): Promise<string[]> {
  const hits: string[] = []
  await page.context().route('https://example.invalid/**', r => { hits.push(r.request().url()); return r.fulfill({ status: 200, contentType: 'image/png', body: '' }) })
  return hits
}

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

/** status {key: SHOP-12} as a merged item with `deploy`. */
async function mergedWith(page: Page, deploy: unknown) {
  await page.route('**/v1/status', r => {
    const body = r.request().postDataJSON() as Record<string, unknown> | null
    if (body?.key !== MERGED) return r.fallback()
    const one = itemStatus('SHOP-40')!
    return json(r, { ...one, item: { ...one.item, key: MERGED, state: 'merged', title: 'Add a sitemap' }, run: null, step: null, deploy })
  })
}

const STATES = [
  ['passed', 'Deploy passed', 'The deploy check passed on merge commit 4f2a9c1.'],
  ['failed', 'Deploy failed or cancelled', 'The merge stands; open the run to see why.'],
  ['pending', 'Deploying', 'The deploy check is running on 4f2a9c1.'],
  ['skipped', 'Deploy skipped', 'Nothing was deployed.'],
  ['none', 'No deploy set up', 'This repo has no check named deploy, so nothing deploys on merge.'],
  ['unknown', 'Deploy state unknown', 'It is never shown as passed.'],
] as const

for (const theme of ['light', 'dark'] as const) {
  for (const width of [1280, 390] as const) {
    test.describe(`Ship at ${width} px, ${theme}`, () => {
      test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' })
      test.beforeEach(async ({ page }) => {
        await page.clock.setFixedTime(NOW)
        // Only the console's own page: a sandboxed frame has no storage, and neither has about:blank.
        await page.addInitScript(([k, v]) => { if (window.top === window && location.protocol === 'http:') localStorage.setItem(k, v) }, [THEME_KEY, theme])
      })

      test('the deploy line shows each of its six states on a merged item, with GitHub links only', async ({ page }) => {
        const errors = watchErrors(page)
        let state: string = STATES[0][0]
        await page.route('**/v1/status', r => {
          const body = r.request().postDataJSON() as Record<string, unknown> | null
          if (body?.key !== MERGED) return r.fallback()
          const one = itemStatus('SHOP-40')!
          return json(r, { ...one, item: { ...one.item, key: MERGED, state: 'merged', title: 'Add a sitemap' }, run: null, step: null, deploy: { state, sha: SHA } })
        })
        for (const [s, label, sub] of STATES) {
          state = s
          await page.goto('about:blank')
          await page.goto(`/#app/shop/inbox/${MERGED}`)
          const line = page.locator(`aside.inbox-panel[data-panel="${MERGED}"] [data-deploy="${s}"]`)
          await expect(line).toBeVisible()
          await expect(line).toContainText(label)
          await expect(line).toContainText(sub)
          for (const a of await line.locator('a').all()) {
            expect(new URL((await a.getAttribute('href'))!).origin).toBe('https://github.com')
            await expect(a).toHaveAttribute('target', '_blank')
          }
          await expect(line.locator('[data-deploy-run-again]')).toHaveCount(s === 'passed' || s === 'failed' ? 1 : 0)
          if (s !== 'none') await expect(line.locator('[data-deploy-checks]')).toHaveAttribute('href', `https://github.com/example/shop/commit/${SHA}/checks`)
          expect(await overflowing(page, ['[data-deploy]'])).toEqual([])
          if (width === 1280 || s === 'passed' || s === 'none') await shot(page, `deploy-${s}-${width}-${theme}`)
        }
        // On `none`, Set up deploy opens the app card's dialog, by keyboard, and gives focus back.
        state = 'none'
        await page.goto('about:blank')
        await page.goto(`/#app/shop/inbox/${MERGED}`)
        const setUp = page.locator('[data-deploy-set-up]')
        await setUp.focus()
        await page.keyboard.press('Enter')
        const dialog = page.getByRole('dialog')
        await expect(dialog).toContainText('example/shop')
        await expect(dialog.locator('input, textarea')).toHaveCount(0)
        await page.keyboard.press('Escape')
        await expect(setUp).toBeFocused()
        expect(errors).toEqual([])
      })

      test('a merged item the factory sends no deploy for shows no line', async ({ page }) => {
        const errors = watchErrors(page)
        await mergedWith(page, undefined)
        await page.goto(`/#app/shop/inbox/${MERGED}`)
        await expect(page.locator(`aside.inbox-panel[data-panel="${MERGED}"]`)).toBeVisible()
        await expect(page.locator('[data-deploy]')).toHaveCount(0)
        expect(errors).toEqual([])
      })

      test('the pane shows the person\'s design first, sandboxed, apart from the agent\'s proposal', async ({ page }) => {
        const errors = watchErrors(page)
        const KEY = 'SHOP-60'
        const outside = await watchOutside(page)
        await page.route(`**/v1/items/${KEY}/visuals`, r => json(r, {
          key: KEY, visuals: [
            { name: 'mock', kind: 'html', stepKind: 'triage', bytes: 300, createdAt: NOW.toISOString() },
            { name: 'design', kind: 'html', stepKind: 'triage', bytes: DESIGN.length, createdAt: NOW.toISOString() },
          ],
        }))
        await page.route(`**/v1/items/${KEY}/visuals/*`, r => r.fulfill({
          status: 200, headers: { ...VISUAL_RAW_HEADERS, 'content-type': 'text/html; charset=utf-8' },
          body: r.request().url().endsWith('/design') ? DESIGN : '<p>Proposal</p>',
        }))
        await page.goto(`/#inbox/${KEY}`)
        const pane = page.locator(`aside.inbox-panel[data-panel="${KEY}"]`)
        const yours = pane.getByRole('region', { name: 'Your design' })
        await expect(yours).toBeVisible()
        await expect(yours.locator('figcaption')).toContainText('Your design, as sent with the request')
        const frame = yours.locator('iframe')
        await expect(frame).toHaveAttribute('sandbox', '')
        await expect(frame).toHaveAttribute('src', `/v1/items/${KEY}/visuals/design`)
        const inner = page.frameLocator(`iframe[title="Your design for ${KEY}"]`)
        await expect(inner.locator('.card')).toHaveText('Shop · 2 for you')
        await expect(inner.locator('#m')).toHaveText('static')
        // Your design comes before the agent's proposal.
        const order = await pane.locator('[data-your-design], [data-mocks]').evaluateAll(els => els.map(e => e.hasAttribute('data-your-design') ? 'design' : 'mock'))
        expect(order).toEqual(['design', 'mock'])
        await yours.scrollIntoViewIfNeeded()
        expect(await overflowing(page, ['[data-your-design]', '[data-your-design] figure'])).toEqual([])
        await shot(page, `your-design-${width}-${theme}`)
        expect(outside).toEqual([])
        expect(errors).toEqual([])
      })

      test('signed in: attach a design, preview it in a sandbox that loads nothing, and send it with the request', async ({ page }) => {
        const errors = watchErrors(page)
        const outside = await watchOutside(page)
        const sent: unknown[] = []
        await page.route('**/_console/session', r => json(r, { decide: 'signed-in', decisions: 'on', expiresAt: '2026-12-20T20:00:00.000Z' }))
        await page.route('**/_console/whoami', r => json(r, { viewer: 'signed-in', whoami: OWNER }))
        await page.route('**/_console/act', r => { sent.push(r.request().postDataJSON()); return json(r, { key: 'SHOP-41', state: 'created' }) })
        await page.route('**/v1/items/SHOP-41/visuals', r => json(r, {
          key: 'SHOP-41', visuals: [{ name: 'design', kind: 'html', stepKind: 'triage', bytes: DESIGN.length, createdAt: NOW.toISOString() }],
        }))
        await page.goto('/#app/shop/inbox')
        await page.locator('header [data-new-request]').click()
        const box = page.locator('[data-request-dialog]')
        await box.locator('textarea').fill('Make the apps page show the failed app first')
        await expect(box.locator('[data-design-pick]')).toContainText('Attach a design (HTML)')
        await box.locator('[data-design-input]').setInputFiles({ name: 'apps-sketch.html', mimeType: 'text/html', buffer: Buffer.from(PICKED) })
        await expect(box.locator('[data-design-attached="apps-sketch.html"]')).toBeVisible()
        const preview = box.locator('[data-design-preview]')
        await expect(preview).toHaveAttribute('sandbox', '')
        await expect(preview).toHaveCSS('pointer-events', 'none')
        const inner = page.frameLocator('[data-design-preview]')
        await expect(inner.locator('.card')).toHaveText('Shop · 2 for you')
        expect(await overflowing(page, ['[data-request-dialog]'])).toEqual([])
        await shot(page, `request-design-${width}-${theme}`)
        await box.locator('[data-request-send]').click()
        await expect(box.locator('[data-request-sent="SHOP-41"]')).toContainText('Sent as SHOP-41 with your design.')
        expect(sent).toEqual([{ action: 'request', input: { app: 'shop', text: 'Make the apps page show the failed app first', design: { kind: 'html', body: PICKED } } }])
        expect(outside).toEqual([])
        // The control: the same design in a sandboxed frame without the preview's policy does load from outside, so
        // the empty list above means the policy blocked it, not that the watch saw nothing.
        await page.evaluate(body => {
          const f = document.createElement('iframe')
          f.setAttribute('sandbox', '')
          f.srcdoc = body
          document.body.append(f)
        }, PICKED)
        await expect.poll(() => outside.length).toBeGreaterThan(0)
        expect(errors).toEqual([])
      })

      test('signed in: a design with a script is refused before sending; removing it sends the text alone', async ({ page }) => {
        await page.route('**/_console/session', r => json(r, { decide: 'signed-in', decisions: 'on', expiresAt: '2026-12-20T20:00:00.000Z' }))
        await page.route('**/_console/whoami', r => json(r, { viewer: 'signed-in', whoami: OWNER }))
        await page.goto('/#app/shop/inbox')
        await page.locator('header [data-new-request]').click()
        const box = page.locator('[data-request-dialog]')
        await box.locator('textarea').fill('A footer')
        await box.locator('[data-design-input]').setInputFiles({ name: 'with-script.html', mimeType: 'text/html', buffer: Buffer.from('<p>x</p><script>alert(1)</script>') })
        await expect(box.locator('[data-design-problem="design-html-script"]')).toContainText('It has a script.')
        await expect(box.locator('iframe')).toHaveCount(0)
        await expect(box.locator('[data-request-send]')).toBeDisabled()
        expect(await overflowing(page, ['[data-request-dialog]'])).toEqual([])
        await shot(page, `request-refused-${width}-${theme}`)
        await box.locator('[data-design-remove]').click()
        // A page that breaks several rules shows them all at once, before Send.
        await box.locator('[data-design-input]').setInputFiles({ name: 'apps-sketch.html', mimeType: 'text/html', buffer: Buffer.from(DESIGN) })
        await expect(box.locator('[data-design-problem="design-html-handler"]')).toBeVisible()
        await expect(box.locator('[data-design-also]')).toContainText('design-html-external-url')
        await expect(box.locator('[data-design-also]')).toContainText('design-html-css-url')
        await expect(box.locator('iframe')).toHaveCount(0)
        expect(await overflowing(page, ['[data-request-dialog]'])).toEqual([])
        await box.locator('[data-design-remove]').click()
        await expect(box.locator('[data-design-pick]')).toBeVisible()
        await expect(box.locator('[data-request-send]')).toBeEnabled()
      })
    })
  }
}
