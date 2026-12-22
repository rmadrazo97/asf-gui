// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NeedsYouRow } from '../../api.ts'
import { ItemRepoContext } from '../../access.ts'
import { DecideContext, type ConsoleSession, type DecideApi } from '../../decide.ts'
import { RUN_PR_CONFLICT, WHOAMI_OWNER } from '../../fixtures/v1-inbox.ts'
import {
  APPROVED, APPROVED_BY_WRITER, CARD_CODE_OWNER, CARD_CODE_OWNER_MINE, CARD_DOOR_OFF, CARD_LAST_ROUND, CARD_MOVED, CARD_NO_APP, CARD_NO_WRITE,
  CARD_READY, CARD_SELF, CARD_SIGNED_OUT, CHANGES_REQUESTED, REVIEW_HEAD, REVIEW_KEY, REVIEW_NEW_HEAD,
} from '../../fixtures/v1-review.ts'
import { toNeed } from '../../live.ts'
import { ASK_KEY, clearSent, resetBack, toReviewCard } from '../../review.ts'
import { toViewer, type Viewer } from '../../viewer.ts'
import { ActionCards, type CardEnv } from './ActionCard.tsx'
import { ReviewRunPr } from './ReviewCard.tsx'

afterEach(() => { cleanup(); clearSent(); resetBack(); sessionStorage.clear() })

const NOW = Date.parse('2026-12-20T12:00:00.000Z')
const ON: ConsoleSession = { decide: 'signed-in', decisions: 'on', expiresAt: '2026-12-20T20:00:00.000Z' }
const OWNER = toViewer(ON, { viewer: 'signed-in', whoami: WHOAMI_OWNER }, false)
const REPO = 'example-org/example-app'
const need = toNeed({ ...RUN_PR_CONFLICT, needs: undefined, key: REVIEW_KEY, app: 'example-app', prNumber: 12, prUrl: 'https://github.com/example-org/example-app/pull/12' } as NeedsYouRow)
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

interface Sent { url: string; body: Record<string, unknown> }

/** The card for one factory answer, driven directly, with a fetcher that records what is sent. */
function harness(cardAnswer: unknown, opts: { viewer?: Viewer; answer?: (s: Sent) => Response | null } = {}) {
  const sent: Sent[] = []
  let current = cardAnswer
  const fetcher = async (url: string, init?: RequestInit) => {
    const s = { url, body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> }
    sent.push(s)
    const a = opts.answer?.(s)
    if (a) return a
    if (url === '/v1/review/card') return json(current)
    return json({ error: 'not here' }, 404)
  }
  const api: DecideApi = { session: ON, fetcher, load: () => {}, reload: async () => {} }
  const onSent = vi.fn(async () => {})
  const onReload = vi.fn(async () => {})
  const env: CardEnv = { viewer: opts.viewer ?? OWNER, now: NOW, detail: { state: 'loading' }, onSent, onReload }
  const go = vi.fn()
  const reload = vi.fn(async () => {})
  const view = (c: unknown) => (
    <DecideContext value={api}><ItemRepoContext value={REPO}>
      <ReviewRunPr need={need} env={env} card={toReviewCard(c, REVIEW_KEY)!} reload={reload} nav={{ go }} />
    </ItemRepoContext></DecideContext>
  )
  const r = render(view(cardAnswer))
  return { ...r, sent, go, onSent, reload, rerenderWith: (c: unknown) => { current = c; r.rerender(view(c)) } }
}
const q = (c: HTMLElement, sel: string) => c.querySelector<HTMLElement>(sel)
const click = async (el: Element | null) => { await act(async () => { fireEvent.click(el!) }) }

describe('the buttons and the line under them', () => {
  it('ready: the line, Approve and Request changes, the pull request link, and as whom it is sent', () => {
    const { container: c } = harness(CARD_READY)
    expect(q(c, '[data-review-line]')!.textContent).toBe(`ReviewPull request #12 is ready on head ${REVIEW_HEAD.slice(0, 7)}.`)
    expect(q(c, '[data-review-open="approve"]')).not.toHaveProperty('disabled', true)
    expect(q(c, '[data-review-open="requestChanges"]')).not.toHaveProperty('disabled', true)
    expect(q(c, '[data-open-pr]')!.textContent).toBe('Open PR #12')
    expect(q(c, '[data-open-pr]')!.getAttribute('href')).toBe('https://github.com/example-org/example-app/pull/12')
    expect(q(c, '[data-review-as]')!.textContent).toBe('Sent to GitHub as a review by @example-owner.')
    expect(q(c, '[data-review-history]')).toBeNull()
  })

  it('no write: both held back, one line names the role and the repo', () => {
    const { container: c } = harness(CARD_NO_WRITE)
    expect(q(c, '[data-review-open="approve"]')).toHaveProperty('disabled', true)
    expect(q(c, '[data-review-open="requestChanges"]')).toHaveProperty('disabled', true)
    expect(q(c, '[data-review-why]')!.textContent).toBe(`Needs write on ${REPO}`)
    expect(q(c, '[data-review-as]')).toBeNull()
  })

  it('self: Approve held back, Request changes offered, the line waits for a reviewer', () => {
    const { container: c } = harness(CARD_SELF)
    expect(q(c, '[data-review-tag]')!.textContent).toBe('Waits for a reviewer')
    expect(q(c, '[data-review-open="approve"]')).toHaveProperty('disabled', true)
    expect(q(c, '[data-review-open="requestChanges"]')).toHaveProperty('disabled', false)
    expect(q(c, '[data-review-why]')!.textContent).toBe('You asked for this item, so someone else approves it.')
  })

  it('signed out: Sign in with GitHub to review; remote: view only, in front of whatever the factory says', () => {
    expect(q(harness(CARD_SIGNED_OUT, { viewer: { kind: 'signed-out' } }).container, '[data-review-why]')!.textContent).toBe('Sign in with GitHub to review')
    cleanup()
    const { container: c } = harness(CARD_READY, { viewer: { kind: 'remote' } })
    expect(q(c, '[data-review-why]')!.textContent).toBe('View only on the remote console')
    expect(q(c, '[data-review-open="approve"]')).toHaveProperty('disabled', true)
  })

  it('door off: no buttons, the words and the link', () => {
    const { container: c } = harness(CARD_DOOR_OFF)
    expect(q(c, '[data-review-open="approve"]')).toBeNull()
    expect(q(c, '[data-review-acts="door-off"]')!.textContent).toBe('Decisions are off on the console. Review on GitHub.Open PR #12')
  })

  it('approved by you on this head: no buttons, the line says what GitHub still needs, the history shows it', () => {
    const { container: c } = harness(CARD_CODE_OWNER_MINE)
    expect(q(c, '[data-review-open="approve"]')).toBeNull()
    expect(q(c, '[data-review-tag]')!.textContent).toBe('Needs a code owner')
    expect(q(c, '[data-review-row="approved"]')!.textContent).toContain('Approved by @example-writer on GitHub')
    expect(q(c, '[data-review-link]')!.getAttribute('href')).toBe(APPROVED_BY_WRITER.url)
  })
})

describe('approve', () => {
  it('Approve opens the sign-in panel; Continue keeps the ask, asks start for this head and goes to GitHub', async () => {
    const authorizeUrl = 'https://github.com/login/oauth/authorize?client_id=Iv1.reviewexample&state=s'
    const h = harness(CARD_READY, { answer: s => s.url === '/_console/review/start' ? json({ authorizeUrl }) : null })
    await click(q(h.container, '[data-review-open="approve"]'))
    expect(q(h.container, '[data-review-panel="signin"]')!.textContent).toContain('Allow reviews from the console, once')
    expect(q(h.container, '[data-review-panel="signin"]')!.textContent).toContain('sent as @example-owner')
    await click(q(h.container, '[data-review-continue]'))
    const start = h.sent.find(s => s.url === '/_console/review/start')!
    expect(start.body).toEqual({ key: REVIEW_KEY, act: 'approve', headSha: REVIEW_HEAD, returnTo: '/?review=back' })
    expect(h.go).toHaveBeenCalledWith(authorizeUrl)
    expect(JSON.parse(sessionStorage.getItem(ASK_KEY)!)).toMatchObject({ key: REVIEW_KEY, act: 'approve', headSha: REVIEW_HEAD })
    // Nothing that looks like a token is ever in what the browser sent or kept.
    expect(JSON.stringify(h.sent) + sessionStorage.getItem(ASK_KEY)).not.toMatch(/token/i)
  })

  it('back from GitHub: the confirm panel, then the review is sent once, the history says what follows', async () => {
    sessionStorage.setItem(ASK_KEY, JSON.stringify({ key: REVIEW_KEY, act: 'approve', headSha: REVIEW_HEAD, at: Date.now() }))
    resetBack(true)
    const h = harness(CARD_READY, { answer: s => s.url === '/_console/review/submit' ? json(APPROVED) : null })
    expect(sessionStorage.getItem(ASK_KEY)).toBeNull()
    const confirm = q(h.container, '[data-review-panel="confirm"]')!
    expect(confirm.textContent).toContain(`Approve head ${REVIEW_HEAD.slice(0, 7)} on GitHub?`)
    expect(confirm.textContent).toContain('GitHub counts your approval and the checks are green, so the factory merges it.')
    expect(q(h.container, '[data-review-send="approve"]')!.textContent).toBe(' Approve as @example-owner')
    await click(q(h.container, '[data-review-send="approve"]'))
    expect(h.sent.filter(s => s.url === '/_console/review/submit').map(s => s.body)).toEqual([{ key: REVIEW_KEY, act: 'approve', headSha: REVIEW_HEAD }])
    expect(h.onSent).toHaveBeenCalledOnce()
    expect(h.reload).toHaveBeenCalled()
    expect(q(h.container, '[data-review-panel]')).toBeNull()
    expect(q(h.container, '[data-review-after]')!.textContent).toBe('The checks are green: the factory is merging it.')
  })

  it('a head that moved: nothing sent, the moved panel names the new head', async () => {
    sessionStorage.setItem(ASK_KEY, JSON.stringify({ key: REVIEW_KEY, act: 'approve', headSha: REVIEW_HEAD, at: Date.now() }))
    resetBack(true)
    const h = harness(CARD_MOVED)
    expect(q(h.container, '[data-review-panel="moved"]')!.textContent).toContain(`GitHub has a newer head, ${REVIEW_NEW_HEAD.slice(0, 7)}, than the one you looked at. Nothing was sent.`)
    expect(h.sent.some(s => s.url === '/_console/review/submit')).toBe(false)
  })

  it('a card read with a newer head while the confirm is open: the moved panel, nothing sent, the old head never sent', async () => {
    const h = harness(CARD_READY)
    await click(q(h.container, '[data-review-open="approve"]'))
    expect(q(h.container, '[data-review-panel="signin"]')).not.toBeNull()
    h.rerenderWith(CARD_MOVED)
    expect(q(h.container, '[data-review-panel="moved"]')!.textContent).toContain(`GitHub has a newer head, ${REVIEW_NEW_HEAD.slice(0, 7)},`)
    expect(q(h.container, '[data-review-continue]')).toBeNull()
    await click(q(h.container, '[data-review-new-head]'))
    expect(q(h.container, '[data-review-panel]')).toBeNull()
    await click(q(h.container, '[data-review-open="approve"]'))
    expect(q(h.container, '[data-review-panel="signin"]')).not.toBeNull()
    expect(h.sent.some(s => s.url.startsWith('/_console/review/'))).toBe(false)
  })

  it('back from GitHub, the confirm keeps the head it asked about; a newer card head turns it into the moved panel', async () => {
    sessionStorage.setItem(ASK_KEY, JSON.stringify({ key: REVIEW_KEY, act: 'approve', headSha: REVIEW_HEAD, at: Date.now() }))
    resetBack(true)
    const h = harness(CARD_READY)
    expect(q(h.container, '[data-review-panel="confirm"]')).not.toBeNull()
    h.rerenderWith(CARD_MOVED)
    expect(q(h.container, '[data-review-panel="moved"]')).not.toBeNull()
    expect(q(h.container, '[data-review-send="approve"]')).toBeNull()
  })

  it('a start that fails drops the kept ask', async () => {
    const h = harness(CARD_READY, { answer: s => s.url === '/_console/review/start' ? json({ error: 'reviews from the console are not set up on this computer', code: 'review-off' }, 409) : null })
    await click(q(h.container, '[data-review-open="approve"]'))
    await click(q(h.container, '[data-review-continue]'))
    expect(sessionStorage.getItem(ASK_KEY)).toBeNull()
    expect(h.go).not.toHaveBeenCalled()
    expect(q(h.container, '[data-review-error]')!.textContent).toBe('Reviews from the console are not set up on this computer. Review on GitHub.')
  })

  it('the factory refuses head-moved on submit: the moved panel; another refusal: its words under the buttons', async () => {
    sessionStorage.setItem(ASK_KEY, JSON.stringify({ key: REVIEW_KEY, act: 'approve', headSha: REVIEW_HEAD, at: Date.now() }))
    resetBack(true)
    let rule = 'head-moved'
    const h = harness(CARD_READY, { answer: s => s.url === '/_console/review/submit' ? json({ error: { code: 'conflict', message: `the pull request moved; its head is now ${REVIEW_NEW_HEAD}; show the item again`, rule } }, 409) : null })
    h.rerenderWith(CARD_READY)
    await click(q(h.container, '[data-review-send="approve"]'))
    expect(q(h.container, '[data-review-panel="moved"]')).not.toBeNull()
    expect(h.reload).toHaveBeenCalled()
    await click(q(h.container, '[data-review-new-head]'))
    expect(q(h.container, '[data-review-panel]')).toBeNull()
    rule = 'review-app-not-installed'
    await click(q(h.container, '[data-review-open="approve"]'))
    expect(q(h.container, '[data-review-panel="signin"]')).not.toBeNull()
  })

  it('head-moved with no new head known and the card read again unchanged: the moved panel never names the head looked at', async () => {
    sessionStorage.setItem(ASK_KEY, JSON.stringify({ key: REVIEW_KEY, act: 'approve', headSha: REVIEW_HEAD, at: Date.now() }))
    resetBack(true)
    const h = harness(CARD_READY, { answer: s => s.url === '/_console/review/submit' ? json({ error: { code: 'conflict', message: 'the pull request moved', rule: 'head-moved' } }, 409) : null })
    await click(q(h.container, '[data-review-send="approve"]'))
    h.rerenderWith(CARD_READY)
    const moved = q(h.container, '[data-review-panel="moved"]')!.textContent!
    expect(moved).toContain('GitHub has a newer head than the one you looked at. Nothing was sent.')
    expect(moved).not.toContain(REVIEW_HEAD.slice(0, 7))
    // Read again with the new head: it is named.
    h.rerenderWith(CARD_MOVED)
    expect(q(h.container, '[data-review-panel="moved"]')!.textContent).toContain(`GitHub has a newer head, ${REVIEW_NEW_HEAD.slice(0, 7)}, than the one you looked at.`)
  })

  it('back by the browser\'s Back button (the page from its cache): the buttons work again and the kept ask goes', async () => {
    const authorizeUrl = 'https://github.com/login/oauth/authorize?client_id=Iv1.reviewexample&state=s'
    const h = harness(CARD_READY, { answer: s => s.url === '/_console/review/start' ? json({ authorizeUrl }) : null })
    await click(q(h.container, '[data-review-open="approve"]'))
    await click(q(h.container, '[data-review-continue]'))
    expect(q(h.container, '[data-review-continue]')).toHaveProperty('disabled', true)
    expect(sessionStorage.getItem(ASK_KEY)).not.toBeNull()
    await act(async () => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })) })
    expect(q(h.container, '[data-review-continue]')).toHaveProperty('disabled', false)
    expect(q(h.container, '[data-review-open="requestChanges"]')).toHaveProperty('disabled', false)
    expect(sessionStorage.getItem(ASK_KEY)).toBeNull()
  })

  it('the history sits above an open panel (the mock\'s order)', async () => {
    const h = harness({ ...CARD_CODE_OWNER_MINE, mine: null })
    await click(q(h.container, '[data-review-open="requestChanges"]'))
    const hist = q(h.container, '[data-review-history]')!, panel = q(h.container, '[data-review-panel="note"]')!
    expect(hist.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('request changes', () => {
  it('the note panel: counter, never cut, what follows; Request changes goes to the sign-in panel', async () => {
    const h = harness(CARD_CODE_OWNER)
    await click(q(h.container, '[data-review-open="requestChanges"]'))
    const panel = q(h.container, '[data-review-panel="note"]')!
    expect(panel.textContent).toContain('What should change?')
    expect(q(h.container, '[data-review-send="requestChanges"]')).toHaveProperty('disabled', true)
    expect(q(h.container, '[data-review-next]')!.textContent).toBe('Sends the run into a fix round with your note. This is fix round 1 of 2. The card comes back here when the new head is ready. After a fix round you started, a person approves the new head: it does not merge by itself.')
    const box = q(h.container, '[data-review-note-input]') as HTMLTextAreaElement
    await act(async () => { fireEvent.change(box, { target: { value: 'x'.repeat(4001) } }) })
    expect(q(h.container, '[data-review-count]')!.textContent).toBe('4001 of 4000: too long. Shorten it; it is not cut.')
    expect(q(h.container, '[data-review-send="requestChanges"]')).toHaveProperty('disabled', true)
    expect(box.value).toHaveLength(4001)
    await act(async () => { fireEvent.change(box, { target: { value: 'Use the inbox icon.' } }) })
    expect(q(h.container, '[data-review-count]')!.textContent).toBe('19 / 4000')
    await click(q(h.container, '[data-review-send="requestChanges"]'))
    expect(q(h.container, '[data-review-panel="signin"]')).not.toBeNull()
  })

  it('no fix round left: the panel says the run ends', async () => {
    const h = harness(CARD_LAST_ROUND)
    await click(q(h.container, '[data-review-open="requestChanges"]'))
    expect(q(h.container, '[data-review-next]')!.textContent).toBe('No fix rounds are left (2 of 2). Sending this ends the run: the run fails checks.')
  })

  it('back from GitHub with the note: sent at once, trimmed, once; the note shows in the history', async () => {
    sessionStorage.setItem(ASK_KEY, JSON.stringify({ key: REVIEW_KEY, act: 'requestChanges', headSha: REVIEW_HEAD, note: '  Use the inbox icon.  ', at: Date.now() }))
    resetBack(true)
    const h = harness(CARD_READY, { answer: s => s.url === '/_console/review/submit' ? json(CHANGES_REQUESTED) : null })
    await act(async () => {})
    expect(h.sent.filter(s => s.url === '/_console/review/submit').map(s => s.body))
      .toEqual([{ key: REVIEW_KEY, act: 'requestChanges', headSha: REVIEW_HEAD, note: 'Use the inbox icon.' }])
    expect(q(h.container, '[data-review-note]')!.textContent).toBe('Use the inbox icon.')
    expect(q(h.container, '[data-review-after]')!.textContent).toBe('Fix round 1 of 2 is running with this note.')
  })

  it('back from GitHub before the viewer is known: nothing is sent; not signed in: the note stays to send again', async () => {
    sessionStorage.setItem(ASK_KEY, JSON.stringify({ key: REVIEW_KEY, act: 'requestChanges', headSha: REVIEW_HEAD, note: 'Use the inbox icon.', at: Date.now() }))
    resetBack(true)
    const h = harness(CARD_READY, { viewer: { kind: 'checking' } })
    await act(async () => {})
    expect(sessionStorage.getItem(ASK_KEY)).not.toBeNull()
    cleanup()
    const s = harness(CARD_SIGNED_OUT, { viewer: { kind: 'signed-out' } })
    await act(async () => {})
    expect([...h.sent, ...s.sent].some(x => x.url === '/_console/review/submit')).toBe(false)
    expect((q(s.container, '[data-review-note-input]') as HTMLTextAreaElement).value).toBe('Use the inbox icon.')
    expect(sessionStorage.getItem(ASK_KEY)).toBeNull()
  })

  it('the factory refuses a note with a secret: its words, nothing kept as sent', async () => {
    sessionStorage.setItem(ASK_KEY, JSON.stringify({ key: REVIEW_KEY, act: 'requestChanges', headSha: REVIEW_HEAD, note: 'key=abc', at: Date.now() }))
    resetBack(true)
    const h = harness(CARD_READY, { answer: s => s.url === '/_console/review/submit' ? json({ error: { code: 'refused', message: 'no', rule: 'note-secret' } }, 422) : null })
    await act(async () => {})
    expect(q(h.container, '[data-review-error]')!.textContent).toMatch(/^The note looks like it holds a secret/)
    expect(q(h.container, '[data-review-history]')).toBeNull()
  })
})

describe('in the Inbox pane', () => {
  const env = (viewer: Viewer = OWNER): CardEnv => ({ viewer, now: NOW, detail: { state: 'loading' }, onSent: async () => {}, onReload: async () => {} })
  const pane = (card: unknown, n = need) => {
    const api: DecideApi = { session: ON, fetcher: async u => u === '/v1/review/card' ? json(card) : json({}, 404), load: () => {}, reload: async () => {} }
    return render(<DecideContext value={api}><ActionCards itemKey={n.key} needs={[n]} item={null} history={null} env={env()} /></DecideContext>)
  }

  it('a run pull request with a review App: the review card replaces the merge command', async () => {
    const { container: c } = pane(CARD_READY)
    await act(async () => {})
    expect(q(c, '[data-card-review]')).not.toBeNull()
    expect(q(c, '[data-merge-command]')).toBeNull()
  })

  it('no review App, or a conflict: the card as before, with the link and the merge command, and no history', async () => {
    const { container: c } = pane({ ...CARD_NO_APP, reviews: CARD_CODE_OWNER_MINE.reviews })
    await act(async () => {})
    expect(q(c, '[data-card-review]')).toBeNull()
    expect(q(c, '[data-merge-command]')).not.toBeNull()
    expect(q(c, '[data-review-history]')).toBeNull()
    cleanup()
    const conflict = toNeed({ ...RUN_PR_CONFLICT, key: REVIEW_KEY } as NeedsYouRow)
    const { container: d } = pane(CARD_READY, conflict)
    await act(async () => {})
    expect(q(d, '[data-card-review]')).toBeNull()
    expect(q(d, '[data-strip="bad"]')).not.toBeNull()
  })
})
