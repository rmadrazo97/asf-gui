// Security & access (#app/shop/security) through the real console server and the stub factory, in the SA mock's four
// states at 1280 and 390 px: the switch off (the stub's own answers, the real server's /_console.json), on with three
// people, GitHub not answering, and a reader who is not the control repo's admin. The switch-on states stand in for the
// factory and the console server's own routes with page.route (the e2e server has no console key, so with the switch on
// the real proxy refuses the access reads with no person: that path has its own test). No console error, no horizontal
// overflow, no button that changes anything. SECURITY_SHOTS=<folder> saves sa-built-<state>-<width>.png.
import { join } from 'node:path'
import { expect, test, type Page, type Route } from '@playwright/test'
import {
  ACCESS_CONFIG_ON, ACCESS_NOW, CHECKS_DOWN, CHECKS_OFF, CHECKS_ON, DECISIONS_DOWN, DECISIONS_OFF, DECISIONS_ON, DECISIONS_VIEWER,
  PEOPLE_DOWN, PEOPLE_OFF, PEOPLE_ON, PEOPLE_VIEWER,
} from '../src/fixtures/v1-access.ts'
import { THEME_KEY } from '../src/theme.ts'
import { overflowing } from './overflowing.ts'

const NOW = new Date(ACCESS_NOW)
// Times on the page ("since 12:01") are local: the same on every machine.
test.use({ timezoneId: 'UTC' })
const AREAS = ['main.page', '.st', '.st-card', '.sa-lr']
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

type State = 'off' | 'on' | 'down' | 'viewer'
const WHO = {
  owner: { login: 'example-owner', level: 'ship', owner: true, canDecide: true, canAct: true, decisionDoors: ['console'] },
  ana: {
    login: 'ana-example', level: 'build', owner: false, canDecide: true, canAct: true, decisionDoors: ['console'],
    roles: { factory: 'write', apps: [{ app: 'shop', role: 'write' }] },
  },
}
const READS: Record<Exclude<State, 'off'>, [unknown, unknown, unknown]> = {
  on: [PEOPLE_ON, CHECKS_ON, DECISIONS_ON],
  // What the screen last read before GitHub stopped answering (the decisions already hold the two refusals).
  down: [PEOPLE_ON, CHECKS_ON, DECISIONS_DOWN],
  viewer: [PEOPLE_VIEWER, CHECKS_ON, DECISIONS_VIEWER],
}
/** The factory's answer to every access read while GitHub does not answer the role read. */
const UNREADABLE = { error: { code: 'refused', message: 'GitHub roles could not be read; nothing was done', rule: 'role-unreadable' } }
/** The factory's answer while GitHub does not verify the person's token (GET /user): 503, no rule. */
const UNVERIFIED = { error: { code: 'unavailable', message: 'the forge could not verify the user token; nothing was done' } }

function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('console', m => { if (m.type() === 'error' && !/status of (404|422|503)/.test(m.text())) errors.push(m.text()) })
  page.on('pageerror', e => errors.push(String(e)))
  return errors
}

/** The console's secret states as the mock draws them: web sign-in on, no review App secret. */
const secretsOn = (page: Page) => page.route('**/_console.json', r => json(r, { apiPort: 7461, signIn: { web: 'on' }, review: { secret: 'missing' } }))

async function open(page: Page, state: State) {
  await secretsOn(page)
  if (state === 'off') {
    // A legacy tree (no operations read), as the mock's install: the switch card says it needs the OFS tree first.
    await page.route('**/v1/operations', r => json(r, { error: { code: 'not-found', message: 'no such action' } }, 404))
  } else {
    const [people, checks, decisions] = READS[state]
    // Down: the first reads answer, the next ones (60 s later) are refused role-unreadable, as the factory does.
    let down = false
    const answer = (body: unknown) => (r: Route) => down ? json(r, UNREADABLE, 422) : json(r, body)
    await page.route('**/v1/config', r => json(r, ACCESS_CONFIG_ON))
    await page.route('**/v1/access/people', answer(people))
    await page.route('**/v1/access/checks', answer(checks))
    await page.route('**/v1/access/decisions', answer(decisions))
    await page.route('**/_console/session', r => json(r, { decide: 'signed-in', decisions: 'on', expiresAt: '2026-12-20T20:00:00.000Z' }))
    await page.route('**/_console/whoami', r => json(r, { viewer: 'signed-in', whoami: state === 'viewer' ? WHO.ana : WHO.owner }))
    if (state === 'down') {
      await page.goto('/#app/shop/security')
      await expect(page.locator('[data-sa-state]')).toHaveAttribute('data-sa-state', 'on')
      await expect(page.getByText('@example-owner · you').filter({ visible: true }).first()).toBeVisible()
      // From now on GitHub does not answer: the next read (at once if who is signed in changes, else 60 s on) is refused.
      down = true
      await page.clock.runFor(61_000)
    }
  }
  if (state !== 'down') await page.goto('/#app/shop/security')
  await expect(page.locator('.st h1')).toHaveText('Security & access')
  await expect(page.locator('[data-sa-state]')).toHaveAttribute('data-sa-state', state)
}

async function shot(page: Page, name: string) {
  const dir = process.env.SECURITY_SHOTS
  if (!dir) return
  // The whole page in one tall viewport, so the shell's sticky header and sidebar sit where they do on screen.
  const width = page.viewportSize()!.width
  const height = await page.evaluate(() => document.documentElement.scrollHeight)
  await page.setViewportSize({ width, height })
  await page.screenshot({ path: join(dir, `sa-built-${name}.png`) })
}

for (const width of [1280, 390] as const) {
  test.describe(`Security & access at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 }, reducedMotion: 'reduce' })
    test.beforeEach(async ({ page }) => { await page.clock.install({ time: NOW }) })

    test('switch off: the owner only, the table greyed, the door off, the owner\'s decisions', async ({ page }) => {
      const errors = watchErrors(page)
      await open(page, 'off')
      await expect(page.locator('[data-switch="off"]')).toContainText('Only the owner decides')
      await expect(page.locator('[data-switch="off"]')).toContainText('it needs the OFS tree first')
      await expect(page.locator('[data-owner="example-owner"]')).toBeVisible()
      await expect(page.locator('.sa-t.off [data-sa-row]')).toHaveCount(10)
      await expect(page.locator('[data-mcp="off"]')).toContainText('no public listener')
      await expect(page.locator('[data-decision]')).toHaveCount(3)
      await expect(page.locator('[data-sa-row="console"] .st-v')).toContainText('Web sign-in')
      await expect(page.locator('[data-sa-banner]')).toHaveCount(0)
      await expect(page.locator('[data-copy-prompt]')).toHaveAttribute('data-prompt', /^Turn on GitHub roles: set x-asf\.policy\.access\.fromGitHub: true in \.factory\/factory\.yaml of example\/factory-control/)
      expect(await overflowing(page, AREAS)).toEqual([])
      await shot(page, `off-${width}`)
      expect(errors).toEqual([])
    })

    test('switch on: three people per app, Manage on GitHub, the door on, decisions by person', async ({ page }) => {
      const errors = watchErrors(page)
      await open(page, 'on')
      await expect(page.locator('[data-switch="on"]')).toContainText('GitHub roles decide')
      await expect(page.locator('[data-switch="on"] [data-sa-row="doors"] .st-tag')).toHaveText(['CLI', 'console'])
      const people = width === 1280 ? page.locator('.sa-pt [data-person]') : page.locator('[data-person-stack]')
      await expect(people).toHaveCount(3)
      if (width === 1280) {
        await expect(page.locator('.sa-pt-h [data-sa-app]')).toHaveCount(4)
        await expect(page.locator('.sa-pt-h a.sa-mg')).toHaveCount(4)
        await expect(page.locator('.sa-pt-h [data-sa-app="shop"] a')).toHaveAttribute('href', 'https://github.com/example/shop/settings/access')
        await expect(page.locator('[data-person="example-owner"]')).toContainText('@example-owner · you')
        await expect(page.locator('[data-person="lee-example"] [data-app="shop"] [data-role="none"]')).toHaveText('no access')
      } else {
        await expect(page.locator('.sa-psm a')).toHaveCount(4)
      }
      await expect(page.locator('[data-sa-hidden="0"]')).toContainText('a collaborator is always write')
      await expect(page.locator('[data-sa-row="callbacks"] li')).toHaveCount(4)
      await expect(page.locator('[data-mcp="on"] [data-sa-row="tools"] .st-tag')).toHaveCount(3)
      await expect(page.locator('[data-rule="not-owner"]')).toHaveText('needs maintain on example/factory-control')
      await expect(page.locator('[data-merged]')).toHaveCount(1)
      await expect(page.locator('[data-who]')).toHaveCount(4)
      await page.locator('[data-who="lee-example"]').click()
      await expect(page.locator('[data-decision]')).toHaveCount(2)
      await expect(page.locator('[data-who="lee-example"]')).toHaveAttribute('aria-pressed', 'true')
      await page.locator('[data-who="all"]').click()
      await expect(page.locator('[data-decision]')).toHaveCount(6)
      // Nothing here changes anything: the only buttons are the prompt, the Read-only note and the person chips.
      await expect(page.locator('.st.sa button:not([data-copy-prompt]):not([data-settings-readonly]):not([data-who])')).toHaveCount(0)
      expect(await overflowing(page, AREAS)).toEqual([])
      await shot(page, `on-${width}`)
      expect(errors).toEqual([])
    })

    test('GitHub not answering: the banner, every role not known, the door refusing calls', async ({ page }) => {
      const errors = watchErrors(page)
      await open(page, 'down')
      await expect(page.locator('[data-sa-banner="down"]')).toContainText(/GitHub is not answering, since 12:0[01]\. Roles cannot be read/)
      await expect(page.locator('[data-sa-card="people"]')).toContainText('last read')
      if (width === 1280) await expect(page.locator('.sa-pt-h a.sa-mg')).toHaveCount(4)
      await expect(page.locator('[data-down]')).toBeVisible()
      const cells = width === 1280 ? page.locator('.sa-pt [data-role="unknown"]') : page.locator('.sa-pss [data-role="unknown"]')
      await expect(cells).toHaveCount(12)
      await expect(page.locator('[data-sa-row="cli"] [data-role="unknown"]')).toBeVisible()
      await expect(page.locator('[data-mcp="on"] [data-sa-row="door"]')).toContainText('On · refusing calls')
      await expect(page.locator('[data-rule="not-owner"]').first()).toHaveText('needs write on example/shop')
      expect(await overflowing(page, AREAS)).toEqual([])
      await shot(page, `down-${width}`)
      expect(errors).toEqual([])
    })

    test('a reader who is not the control repo\'s admin: the banner, only their apps, the You column', async ({ page }) => {
      const errors = watchErrors(page)
      await open(page, 'viewer')
      await expect(page.locator('[data-sa-banner="viewer"]')).toContainText('You are @ana-example, write on example/factory-control')
      if (width === 1280) {
        await expect(page.locator('.sa-pt-h [data-sa-app]')).toHaveCount(2)
        await expect(page.locator('.sa-pt-h a.sa-mg')).toHaveCount(0)
        await expect(page.locator('.sa-pt-h .sa-mg').first()).toHaveText('admin changes it')
      }
      await expect(page.locator('.sa-psm')).toHaveCount(0)
      await expect(page.locator('[data-sa-hidden="2"]')).toContainText('2 apps are hidden: you have no role on them.')
      await expect(page.locator('[data-sa-row="decide"] [data-you="yes"]')).toHaveText('On shop')
      await expect(page.locator('[data-sa-row="factory-run"] [data-you="no"]')).toHaveText('Not you')
      await expect(page.locator('[data-sa-row="stop"]')).toContainText('The owner revokes it on GitHub')
      await expect(page.locator('[data-sa-card="log"]')).toContainText('2 rows are hidden: on apps you have no role on.')
      expect(await overflowing(page, AREAS)).toEqual([])
      await shot(page, `viewer-${width}`)
      expect(errors).toEqual([])
    })
  })
}

test.describe('Security & access, more cases', () => {
  test.use({ viewport: { width: 1280, height: 900 } })
  test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(NOW) })

  test('through the real server: the stub\'s switch-off answers, and the device sign-in with no secret file', async ({ page }) => {
    const errors = watchErrors(page)
    await page.goto('/#app/shop/security')
    await expect(page.locator('[data-switch="off"]')).toBeVisible()
    await expect(page.locator('[data-switch="off"]')).not.toContainText('OFS tree')
    await expect(page.locator('[data-owner="example-owner"]')).toBeVisible()
    await expect(page.locator('[data-decision]')).toHaveCount(DECISIONS_OFF.rows.length)
    await expect(page.locator('[data-sa-row="signin-app"] a')).toHaveText(`${CHECKS_OFF.signIn!.slug} ↗`)
    await expect(page.locator('[data-sa-row="console"] .st-v')).toContainText('Device sign-in')
    await expect(page.locator('[data-sa-row="secret"] .st-v')).toContainText('None')
    expect(PEOPLE_OFF.people).toEqual([])
    expect(errors).toEqual([])
  })

  test('switch on, signed out: every block says to sign in; nothing is read without a person', async ({ page }) => {
    await secretsOn(page)
    await page.route('**/v1/config', r => json(r, ACCESS_CONFIG_ON))
    for (const p of ['people', 'checks', 'decisions']) {
      await page.route(`**/v1/access/${p}`, r => json(r, { error: { code: 'refused', message: 'sign in on this computer to see who has access', rule: 'sign-in-again' } }, 422))
    }
    await page.goto('/#app/shop/security')
    await expect(page.locator('[data-switch="on"]')).toBeVisible()
    await expect(page.locator('[data-read-why="sign-in"]')).toHaveCount(4)
    await expect(page.locator('[data-sa-card="people"]')).toContainText('Sign in with GitHub to see who has access')
  })

  test('no role on the control repo: the factory\'s refusal, in words', async ({ page }) => {
    await secretsOn(page)
    await page.route('**/v1/config', r => json(r, ACCESS_CONFIG_ON))
    for (const p of ['people', 'checks', 'decisions']) {
      await page.route(`**/v1/access/${p}`, r => json(r, { error: { code: 'refused', message: 'no role', rule: 'role-none' } }, 422))
    }
    await page.goto('/#app/shop/security')
    await expect(page.locator('[data-sa-card="people"]')).toContainText('You hold no role on example/factory-control')
  })

  test('GitHub not answering on the first read: the banner, and each block says nothing could be read', async ({ page }) => {
    await secretsOn(page)
    await page.route('**/v1/config', r => json(r, ACCESS_CONFIG_ON))
    for (const p of ['people', 'checks', 'decisions']) await page.route(`**/v1/access/${p}`, r => json(r, UNREADABLE, 422))
    await page.goto('/#app/shop/security')
    await expect(page.locator('[data-sa-banner="down"]')).toBeVisible()
    await expect(page.locator('[data-read-why="down"]')).toHaveCount(4)
  })

  test('a command-line style answer (200 with github not-answering, repos unreadable) shows the same state', async ({ page }) => {
    await secretsOn(page)
    await page.route('**/v1/config', r => json(r, ACCESS_CONFIG_ON))
    await page.route('**/v1/access/people', r => json(r, PEOPLE_DOWN))
    await page.route('**/v1/access/checks', r => json(r, CHECKS_DOWN))
    await page.route('**/v1/access/decisions', r => json(r, DECISIONS_DOWN))
    await page.goto('/#app/shop/security')
    await expect(page.locator('[data-sa-banner="down"]')).toContainText('GitHub is not answering, since')
    await expect(page.locator('.sa-pt [data-role="unknown"]')).toHaveCount(12)
  })

  test('the switch on in dark: nothing overflows', async ({ page }) => {
    const errors = watchErrors(page)
    await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [THEME_KEY, 'dark'])
    await open(page, 'on')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    // Every read in before the check: the decisions list is one of the areas it measures.
    await expect(page.locator('[data-decision]')).toHaveCount(DECISIONS_ON.rows.length)
    await expect(page.locator('[data-sa-row="tools"]')).toBeVisible()
    expect(await overflowing(page, AREAS)).toEqual([])
    await shot(page, 'on-1280-dark')
    expect(errors).toEqual([])
  })
})

test.describe('Security & access, GitHub fully down', () => {
  test.use({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' })
  test.beforeEach(async ({ page }) => { await page.clock.install({ time: NOW }) })

  test('the token check and whoami fail too: the banner, and the lists last read for that person stay', async ({ page }) => {
    const errors = watchErrors(page)
    await secretsOn(page)
    let down = false
    const answer = (body: unknown) => (r: Route) => down ? json(r, UNVERIFIED, 503) : json(r, body)
    await page.route('**/v1/config', r => json(r, ACCESS_CONFIG_ON))
    await page.route('**/v1/access/people', answer(PEOPLE_ON))
    await page.route('**/v1/access/checks', answer(CHECKS_ON))
    await page.route('**/v1/access/decisions', answer(DECISIONS_ON))
    await page.route('**/_console/session', r => json(r, { decide: 'signed-in', decisions: 'on', expiresAt: '2026-12-20T20:00:00.000Z' }))
    // In the same outage the console server cannot ask whoami either: it answers `unknown`.
    await page.route('**/_console/whoami', r => json(r, down ? { viewer: 'unknown' } : { viewer: 'signed-in', whoami: WHO.owner }))
    await page.goto('/#app/shop/security')
    await expect(page.locator('[data-sa-state]')).toHaveAttribute('data-sa-state', 'on')
    await expect(page.locator('[data-person="example-owner"]')).toContainText('@example-owner · you')
    down = true
    await page.clock.runFor(61_000)
    await expect(page.locator('[data-sa-banner="down"]')).toContainText('GitHub is not answering')
    await expect(page.locator('.sa-pt [data-person]')).toHaveCount(3)
    await expect(page.locator('.sa-pt [data-role="unknown"]')).toHaveCount(12)
    await expect(page.locator('[data-read-why]')).toHaveCount(0)
    await expect(page.locator('[data-mcp="on"] [data-sa-row="door"]')).toContainText('On · refusing calls')
    expect(errors).toEqual([])
  })
})
