// Reviews from the console (spec SA/RV §5.4, the approved rv mock) through the real console server and the stub factory,
// at 1280 and 390 px: the Inbox's run pull request card with Approve and Request changes in the mock's ten states
// (ready, signin, approve, approved, recorded, note, changes, moved, nowrite, self). The served console has no console
// key and no review secret, so the signed-in answers are stood in for with page.route: /_console/session and whoami,
// the factory's /v1/review/card (from src/fixtures/v1-review.ts), /_console/review/start and /submit, and GitHub's
// authorize page, which sends the browser straight back as GitHub does after the first consent. The stub's own card
// (no person: neither act offered) is the signed-out case. No console error, no horizontal overflow.
// RV_SHOTS=<folder> saves rv-built-<state>-<width>.png for each.
import { join } from 'node:path'
import { expect, test, type Page, type Route } from '@playwright/test'
import { NEEDS, STATUS } from './fixtures.ts'
import { overflowing } from './overflowing.ts'
import { THEME_KEY } from '../src/theme.ts'
import {
  APPROVED, APPROVED_BY_WRITER, CARD_CODE_OWNER, CARD_CODE_OWNER_MINE, CARD_MOVED, CARD_NO_WRITE, CARD_READY, CARD_SELF, CHANGES_REQUESTED,
  REVIEW_HEAD,
} from '../src/fixtures/v1-review.ts'

const NOW = new Date('2026-12-20T12:00:00.000Z')
const KEY = 'SHOP-63'
const TITLE = 'Show the basket total on every page'
const PR = { number: 63, url: 'https://github.com/example/shop/pull/63' }
const NOTE = 'The empty basket still shows the old icon. Use the basket icon from the header, and keep the line to one row at 390 px.'
const OWNER = { login: 'example-owner', level: 'ship', owner: true, canDecide: true, canAct: true, decisionDoors: ['cli', 'console'] }
const WRITER = { login: 'example-writer', level: 'build', owner: false, canDecide: true, canAct: true, decisionDoors: ['cli', 'console'] }
const AUTHORIZE = 'https://github.com/login/oauth/authorize?client_id=Iv1.reviewexample&state=e2e'

/** A fixture card for this item: the key, app and pull request of the stub's SHOP-63. */
const cardOf = (c: Record<string, unknown>) => ({ ...c, key: KEY, app: 'shop', pr: PR })

async function shot(page: Page, name: string, width: number) {
  const dir = process.env.RV_SHOTS
  if (!dir) return
  // The cards at the top of the pane, as the mock shows the decision first; the pointer off any button.
  await page.mouse.move(0, 0)
  await page.locator('aside.inbox-panel [data-cards]').evaluate(e => {
    e.scrollIntoView({ block: 'start' })
    // Clear of the pane's sticky header: its scrolling box (or the page, at 390 px) goes back a little.
    let p = e.parentElement
    while (p && p.scrollHeight <= p.clientHeight) p = p.parentElement
    if (p) p.scrollTop = Math.max(0, p.scrollTop - 110)
    else window.scrollBy(0, -110)
  })
  await page.screenshot({ path: join(dir, `rv-built-${name}-${width}.png`) })
}

function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('response', r => {
    const path = new URL(r.url()).pathname
    if (r.status() === 404 && (path === '/v1/learn/suggestions' || /^\/v1\/items\/[A-Z0-9-]+\/explain\.json$/.test(path))) return
    if (r.status() === 503 && /^\/v1\/items\/[A-Z0-9-]+\/visuals$/.test(path)) return
    // The moved case: the factory's refusal is what the test stands in for.
    if (r.status() === 409 && path === '/_console/review/submit') return
    if (r.status() >= 400) errors.push(`${r.status()} ${path}`)
  })
  page.on('console', m => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) errors.push(m.text()) })
  page.on('pageerror', e => errors.push(String(e)))
  return errors
}

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

interface Factory {
  card: Record<string, unknown>
  /** After the review: SHOP-63 leaves the review card for a working run with this sentence. */
  then: string | null
  submit: { status: number; body: unknown }
  sent: unknown[]
}

/**
 * Signs the page in as `who` and stands in for the factory's review card, the review routes and GitHub. The item gets a
 * title; after a review that starts a fix round or a merge, it leaves the Inbox's review rows and runs.
 */
async function setUp(page: Page, who: typeof OWNER, f: Omit<Factory, 'sent'>): Promise<Factory> {
  const factory: Factory = { ...f, sent: [] }
  await page.route('**/_console/session', r => json(r, { decide: 'signed-in', decisions: 'on', expiresAt: '2026-12-20T20:00:00.000Z' }))
  await page.route('**/_console/whoami', r => json(r, { viewer: 'signed-in', whoami: who }))
  await page.route('**/v1/review/card', r => json(r, factory.card))
  await page.route('**/v1/needs-you', r => json(r, {
    ...NEEDS,
    rows: NEEDS.rows.flatMap(x => x.key !== KEY ? [x] : factory.then && factory.sent.length ? [] : [{ ...x, title: TITLE }]),
  }))
  await page.route('**/v1/status', r => {
    const body = r.request().postDataJSON() as Record<string, unknown> | null
    if (body && typeof body.key === 'string') return r.fallback()
    const moved = !!factory.then && factory.sent.length > 0
    return json(r, {
      ...STATUS,
      items: STATUS.items.map(i => i.key !== KEY ? i : {
        ...i, title: TITLE,
        ...(moved ? { state: 'running', runState: 'running', waitKind: null, plain: { text: factory.then, who: 'factory' }, progress: { percent: 95, step: 'ready' } } : {}),
      }),
    })
  })
  await page.route('**/_console/review/start', r => json(r, { authorizeUrl: AUTHORIZE }))
  await page.route('**/_console/review/submit', r => {
    factory.sent.push(r.request().postDataJSON())
    return json(r, factory.submit.body, factory.submit.status)
  })
  // GitHub, after the first consent, sends the browser straight back to the address start named.
  await page.route('https://github.com/login/oauth/authorize**', r => r.fulfill({
    status: 200, contentType: 'text/html',
    body: `<!doctype html><title>GitHub</title><script>location.replace(${JSON.stringify(`${new URL(page.url()).origin}/?review=back#app/shop/inbox/${KEY}`)})</script>`,
  }))
  return factory
}

const card = (page: Page) => page.locator(`[data-review-card="${KEY}"]`)

async function open(page: Page) {
  await page.goto(`/#app/shop/inbox/${KEY}`)
  await expect(card(page)).toBeVisible()
}

/** Approve, then Continue on GitHub, then back on the confirm panel. */
async function toConfirm(page: Page) {
  await card(page).locator('[data-review-open="approve"]').click()
  await expect(card(page).locator('[data-review-panel="signin"]')).toBeVisible()
  await Promise.all([page.waitForURL(/\?review=back|#app\/shop\/inbox\/SHOP-63$/), card(page).locator('[data-review-continue]').click()])
  await expect(card(page).locator('[data-review-panel="confirm"]')).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/#app/shop/inbox/${KEY}$`))
}

for (const width of [1280, 390] as const) {
  test.describe(`Reviews from the console at ${width} px`, () => {
    test.use({ viewport: { width, height: 1000 }, reducedMotion: 'reduce' })
    test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(NOW) })

    const settle = async (page: Page, name: string, errors: string[]) => {
      // The cards only: the pane header overflows at 390 px until C7 (e2e/overflow.e2e.ts says so).
      expect(await overflowing(page, ['aside.inbox-panel [data-cards]'])).toEqual([])
      await shot(page, name, width)
      expect(errors).toEqual([])
    }

    test('acting off here (no console key): the stub\'s card offers neither act and says why', async ({ page }) => {
      const errors = watchErrors(page)
      await page.route('**/v1/needs-you', r => json(r, { ...NEEDS, rows: NEEDS.rows.map(x => x.key === KEY ? { ...x, title: TITLE } : x) }))
      await open(page)
      await expect(card(page).locator('[data-review-open="approve"]')).toBeDisabled()
      await expect(card(page).locator('[data-review-why]')).toHaveText('Acting here is off: the console has no console key')
      await settle(page, 'off', errors)
    })

    test('no review App: the card as before, with the link and the merge command, and no history', async ({ page }) => {
      const errors = watchErrors(page)
      await setUp(page, OWNER, { card: cardOf({ ...CARD_CODE_OWNER_MINE, reviewApp: null }), then: null, submit: { status: 200, body: {} } })
      // The factory's card is read (with no review App) before the card is checked.
      await Promise.all([page.waitForResponse(r => new URL(r.url()).pathname === '/v1/review/card'), page.goto(`/#app/shop/inbox/${KEY}`)])
      const runPr = page.locator('aside.inbox-panel [data-card="run-pr"]')
      await expect(runPr.locator('[data-merge-command]')).toBeVisible()
      await expect(runPr.locator('[data-open-pr]')).toBeVisible()
      await expect(page.locator('[data-review-card], [data-review-open], [data-review-history]')).toHaveCount(0)
      expect(await overflowing(page, ['aside.inbox-panel [data-cards]'])).toEqual([])
      expect(errors).toEqual([])
    })

    test('ready, signin, approve, approved: the owner approves, once, and the history says it merges', async ({ page }) => {
      const errors = watchErrors(page)
      const f = await setUp(page, OWNER, { card: cardOf(CARD_READY), then: 'Approved · merging', submit: { status: 200, body: APPROVED } })
      await open(page)
      await expect(card(page).locator('[data-review-line]')).toHaveText(`ReviewPull request #63 is ready on head ${REVIEW_HEAD.slice(0, 7)}.`)
      await expect(card(page).locator('[data-review-as]')).toHaveText('Sent to GitHub as a review by @example-owner.')
      await expect(card(page).locator('[data-open-pr]')).toHaveText('Open PR #63')
      await settle(page, 'ready', errors)

      await card(page).locator('[data-review-open="approve"]').click()
      await expect(card(page).locator('[data-review-panel="signin"]')).toContainText('Allow reviews from the console, once')
      await settle(page, 'signin', errors)
      await card(page).locator('[data-review-cancel]').click()
      await expect(card(page).locator('[data-review-panel]')).toHaveCount(0)

      await toConfirm(page)
      await expect(card(page).locator('[data-review-panel="confirm"]')).toContainText('GitHub counts your approval and the checks are green, so the factory merges it.')
      await settle(page, 'approve', errors)

      await card(page).locator('[data-review-send="approve"]').click()
      await expect(page.locator('[data-card="review-history"] [data-review-after]')).toHaveText('The checks are green: the factory is merging it.')
      await expect(page.locator('[data-card="working"]')).toContainText('Approved · merging')
      expect(f.sent).toEqual([{ key: KEY, act: 'approve', headSha: REVIEW_HEAD }])
      await settle(page, 'approved', errors)
    })

    test('recorded: a writer\'s approval where a code owner must also approve stays in the Inbox', async ({ page }) => {
      const errors = watchErrors(page)
      const f = await setUp(page, WRITER, { card: cardOf(CARD_CODE_OWNER), then: null, submit: { status: 200, body: APPROVED_BY_WRITER } })
      await open(page)
      await toConfirm(page)
      await expect(card(page).locator('[data-review-panel="confirm"]')).toContainText('also need a code owner’s approval, so it does not merge yet')
      f.card = cardOf(CARD_CODE_OWNER_MINE)
      await card(page).locator('[data-review-send="approve"]').click()
      await expect(card(page).locator('[data-review-tag]')).toHaveText('Needs a code owner')
      await expect(card(page).locator('[data-review-open]')).toHaveCount(0)
      await expect(card(page).locator('[data-review-after]')).toHaveText('GitHub’s rules also need a code owner’s approval. It stays in the Inbox until then.')
      await settle(page, 'recorded', errors)
    })

    test('note, changes: the note is typed, allowed on GitHub, sent once, and the fix round runs with it', async ({ page }) => {
      const errors = watchErrors(page)
      const f = await setUp(page, OWNER, { card: cardOf(CARD_READY), then: 'Fix round 1 of 2 · from @example-owner’s review', submit: { status: 200, body: CHANGES_REQUESTED } })
      await open(page)
      await card(page).locator('[data-review-open="requestChanges"]').click()
      const box = card(page).locator('[data-review-note-input]')
      await expect(box).toBeVisible()
      await box.fill(NOTE)
      await expect(card(page).locator('[data-review-count]')).toHaveText(`${NOTE.length} / 4000`)
      await settle(page, 'note', errors)

      await card(page).locator('[data-review-send="requestChanges"]').click()
      await expect(card(page).locator('[data-review-panel="signin"]')).toBeVisible()
      await Promise.all([page.waitForURL(/#app\/shop\/inbox\/SHOP-63$/), card(page).locator('[data-review-continue]').click()])
      const history = page.locator('[data-card="review-history"]')
      await expect(history.locator('[data-review-note]')).toHaveText(NOTE)
      await expect(history.locator('[data-review-after]')).toHaveText('Fix round 1 of 2 is running with this note.')
      expect(f.sent).toEqual([{ key: KEY, act: 'requestChanges', headSha: REVIEW_HEAD, note: NOTE }])
      // The note was kept in this tab only for the trip, and is gone.
      expect(await page.evaluate(() => sessionStorage.getItem('asf-console.review-ask'))).toBeNull()
      await settle(page, 'changes', errors)
    })

    test('moved: the head moved before the send, nothing was sent, the new head is named', async ({ page }) => {
      const errors = watchErrors(page)
      const f = await setUp(page, OWNER, {
        card: cardOf(CARD_READY), then: null,
        // The factory's refusal as it sends it (review/submit.ts): the rule names it, the new head is in the words only.
        submit: { status: 409, body: { error: { code: 'conflict', message: 'the pull request moved; show the item again', rule: 'head-moved' } } },
      })
      await open(page)
      await toConfirm(page)
      f.card = cardOf(CARD_MOVED)
      await card(page).locator('[data-review-send="approve"]').click()
      const moved = card(page).locator('[data-review-panel="moved"]')
      await expect(moved).toContainText('Not sent: the pull request moved')
      await expect(card(page).locator('[data-review-line]')).toContainText('f0f0f0f')
      await expect(moved).toContainText('GitHub has a newer head, f0f0f0f, than the one you looked at.')
      // What was sent named the head the confirm showed, never the new one.
      expect(f.sent).toEqual([{ key: KEY, act: 'approve', headSha: REVIEW_HEAD }])
      await settle(page, 'moved', errors)
      await moved.locator('[data-review-new-head]').click()
      await expect(card(page).locator('[data-review-panel]')).toHaveCount(0)
    })

    test('dark: the tags, the history and the panels keep their ink', async ({ page }) => {
      const errors = watchErrors(page)
      await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [THEME_KEY, 'dark'])
      const f = await setUp(page, WRITER, { card: cardOf(CARD_CODE_OWNER_MINE), then: null, submit: { status: 500, body: {} } })
      await open(page)
      await expect(card(page).locator('[data-review-tag]')).toHaveText('Needs a code owner')
      await settle(page, 'recorded-dark', errors)
      f.card = cardOf(CARD_READY)
      await page.reload()
      await card(page).locator('[data-review-open="requestChanges"]').click()
      await card(page).locator('[data-review-note-input]').fill(NOTE)
      await settle(page, 'note-dark', errors)
    })

    test('nowrite and self: the factory\'s rule holds the buttons back, with the reason under them', async ({ page }) => {
      const errors = watchErrors(page)
      const f = await setUp(page, WRITER, { card: cardOf(CARD_NO_WRITE), then: null, submit: { status: 500, body: {} } })
      await open(page)
      await expect(card(page).locator('[data-review-open="approve"]')).toBeDisabled()
      await expect(card(page).locator('[data-review-open="requestChanges"]')).toBeDisabled()
      await expect(card(page).locator('[data-review-why]')).toHaveText('Needs write on example/shop')
      await settle(page, 'nowrite', errors)

      f.card = cardOf(CARD_SELF)
      await page.reload()
      await expect(card(page).locator('[data-review-tag]')).toHaveText('Waits for a reviewer')
      await expect(card(page).locator('[data-review-open="approve"]')).toBeDisabled()
      await expect(card(page).locator('[data-review-open="requestChanges"]')).toBeEnabled()
      await expect(card(page).locator('[data-review-why]')).toHaveText('You asked for this item, so someone else approves it.')
      await settle(page, 'self', errors)
      expect(f.sent).toEqual([])
    })
  })
}
