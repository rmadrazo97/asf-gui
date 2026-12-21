// The Inbox pane's mock frame (UI-D1) and the app card's "Set up deploy" dialog (UI-C), through the real console
// server, at 1280 and 390 px in light and dark. e2e/serve.ts runs with no console key, so the server's visuals route
// answers 503; the mock tests answer the list and the raw mock in the browser (page.route) with the exact headers
// server/visuals.ts sends, and one test keeps the real 503. MOCKS_SHOTS=<folder> saves a screenshot of each.
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { VISUAL_RAW_HEADERS } from '../server/visuals.ts'
import { THEME_KEY } from '../src/theme.ts'
import { overflowing } from './overflowing.ts'

const NOW = new Date('2026-12-20T12:00:00.000Z')
const KEY = 'SHOP-60'
/** A made-up proposal. Its script must not run (sandbox="" and the CSP), so the paragraph keeps its text. */
const MOCK_HTML = `<!doctype html><html lang="en"><head><title>Mock</title><style>body{font:14px system-ui;margin:16px;background:#fff;color:#222}
.c{border:2px solid #333;border-radius:10px;padding:10px;margin:8px 0}</style></head><body><p>Mock: not the real product</p>
<div class="c">Order 1234 · Ada Example</div><p id="m">static</p><script>document.getElementById('m').textContent='ran'</script></body></html>`

async function shot(page: Page, name: string) {
  const dir = process.env.MOCKS_SHOTS
  if (dir) await page.screenshot({ path: join(dir, `${name}.png`), fullPage: false })
}

/** Console errors, less HTTP error lines and the browser's note that it blocked a sandboxed mock's script (expected). */
function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('console', m => {
    const t = m.text()
    if (m.type() === 'error' && !t.startsWith('Failed to load resource') && !/^Blocked script execution in '[^']*\/visuals\/mock' because the document's frame is sandboxed/.test(t)) errors.push(t)
  })
  page.on('pageerror', e => errors.push(String(e)))
  return errors
}

const serveMock = async (page: Page) => {
  await page.route(`**/v1/items/${KEY}/visuals`, r => r.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ key: KEY, visuals: [{ name: 'mock', kind: 'html', stepKind: 'triage', bytes: MOCK_HTML.length, createdAt: NOW.toISOString() }] }),
  }))
  await page.route(`**/v1/items/${KEY}/visuals/mock`, r => r.fulfill({ status: 200, headers: { ...VISUAL_RAW_HEADERS, 'content-type': 'text/html; charset=utf-8' }, body: MOCK_HTML }))
}

for (const theme of ['light', 'dark'] as const) {
  for (const width of [1280, 390] as const) {
    test.describe(`Mock frame and deploy setup at ${width} px, ${theme}`, () => {
      test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' })
      test.beforeEach(async ({ page }) => {
        await page.clock.setFixedTime(NOW)
        // The init script runs in every frame; a sandboxed mock has no storage, so only the console's page sets it.
        await page.addInitScript(([k, v]) => { if (window.top === window) localStorage.setItem(k, v) }, [THEME_KEY, theme])
      })

      test('the pane frames the proposal in a sandbox, labelled as a mock; Full size opens and Escape closes only it', async ({ page }) => {
        const errors = watchErrors(page)
        await serveMock(page)
        await page.goto(`/#inbox/${KEY}`)
        const pane = page.locator(`aside.inbox-panel[data-panel="${KEY}"]`)
        await expect(pane).toBeVisible()
        const section = pane.getByRole('region', { name: 'Mock' })
        await expect(section).toBeVisible()
        const frame = section.locator('iframe')
        await expect(frame).toHaveAttribute('sandbox', '')
        await expect(frame).toHaveAttribute('src', `/v1/items/${KEY}/visuals/mock`)
        await expect(section.locator('figcaption')).toContainText('Proposal (mock), not the real product')
        // The mock loads, and its script never ran.
        const inner = page.frameLocator(`aside.inbox-panel iframe[title="Proposal (mock) mock for ${KEY}"]`)
        await expect(inner.locator('.c')).toHaveText('Order 1234 · Ada Example')
        await expect(inner.locator('#m')).toHaveText('static')
        await expect(pane.locator('[data-your-design]')).toHaveCount(0)
        await section.scrollIntoViewIfNeeded()
        expect(await overflowing(page, ['[data-mocks]', '[data-mocks] figure'])).toEqual([])
        await shot(page, `mock-frame-${width}-${theme}`)

        // Full size, by keyboard.
        const full = section.getByRole('button', { name: 'Proposal mock: full size' })
        await full.focus()
        await page.keyboard.press('Enter')
        const dialog = page.getByRole('dialog', { name: 'Proposal (mock), not the real product' })
        await expect(dialog).toBeVisible()
        await expect(dialog.locator('iframe')).toHaveAttribute('sandbox', '')
        await expect(page.frameLocator('[data-visual-dialog] iframe').locator('#m')).toHaveText('static')
        const box = await dialog.boundingBox()
        expect(box && box.x >= 0 && box.x + box.width <= width).toBe(true)
        await shot(page, `mock-full-${width}-${theme}`)
        await page.keyboard.press('Escape')
        await expect(dialog).toHaveCount(0)
        await expect(pane).toBeVisible()
        await expect(full).toBeFocused()
        expect(errors).toEqual([])
      })

      test('without a console key (the server answers 503) the pane shows no mock section', async ({ page }) => {
        const errors = watchErrors(page)
        const list = page.waitForResponse(r => r.url().endsWith(`/v1/items/${KEY}/visuals`))
        await page.goto(`/#inbox/${KEY}`)
        expect((await list).status()).toBe(503)
        await expect(page.locator(`aside.inbox-panel[data-panel="${KEY}"]`)).toBeVisible()
        await expect(page.locator('[data-mocks], [data-your-design]')).toHaveCount(0)
        expect(errors).toEqual([])
      })

      test('the card menu opens Set up deploy: links to GitHub only, the secret named and never asked for', async ({ page }) => {
        const errors = watchErrors(page)
        await page.goto('/#apps')
        const more = page.getByRole('button', { name: 'More for shop' })
        await expect(more).toBeVisible()
        expect(await more.evaluate(el => el.closest('a'))).toBeNull()
        await more.focus()
        await page.keyboard.press('Enter')
        const menu = page.getByRole('menu', { name: 'shop menu' })
        await expect(menu.getByRole('menuitem')).toHaveText(['Set up deploy', 'App settings'])
        await expect(menu.getByRole('menuitem', { name: 'Set up deploy' })).toBeFocused()
        await shot(page, `card-menu-${width}-${theme}`)
        await page.keyboard.press('Enter')
        const dialog = page.getByRole('dialog', { name: 'Set up deploy · shop' })
        await expect(dialog).toBeVisible()
        await expect(dialog.locator('[data-deploy-secret]')).toContainText('CLOUDFLARE_API_TOKEN')
        await expect(dialog.locator('input, textarea')).toHaveCount(0)
        await expect(dialog.locator('[data-deploy-link="environments"]')).toHaveAttribute('href', 'https://github.com/example/shop/settings/environments')
        const editor = new URL((await dialog.locator('[data-deploy-link="workflow"]').getAttribute('href'))!)
        expect(editor.origin + editor.pathname).toBe('https://github.com/example/shop/new/main')
        expect(editor.searchParams.get('filename')).toBe('.github/workflows/deploy.yml')
        expect(editor.searchParams.get('value')).toMatch(/^# deploy: /)
        for (const href of await dialog.locator('a').evaluateAll(as => as.map(a => (a as HTMLAnchorElement).href))) {
          expect(new URL(href).origin).toBe('https://github.com')
        }
        await dialog.getByRole('button', { name: 'Deploy hook' }).click()
        await expect(dialog.locator('[data-deploy-secret]')).toContainText('DEPLOY_HOOK_URL')
        await dialog.getByRole('button', { name: 'Show the file' }).click()
        await expect(dialog.locator('[data-code="workflow file"] pre')).toContainText('name: deploy')
        expect(await overflowing(page, ['[data-deploy-setup]', '[data-deploy-setup] li'])).toEqual([])
        const box = await dialog.boundingBox()
        expect(box && box.x >= 0 && box.x + box.width <= width).toBe(true)
        await shot(page, `deploy-setup-${width}-${theme}`)
        await page.keyboard.press('Escape')
        await expect(dialog).toHaveCount(0)
        await expect(more).toBeFocused()
        expect(errors).toEqual([])
      })
    })
  }
}
