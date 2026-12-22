import { afterEach, describe, expect, it } from 'vitest'
import {
  afterApprove, afterChanges, afterSent, ASK_KEY, failureOf, failureWords, historyRows, readReviewCard, resetBack, reviewLine, reviewReturn,
  consumeAsk, peekAsk, ruleWords, saveAsk, startReview, submitReview, toReviewCard,
} from './review.ts'
import type { IfApprove, ReviewCard, ReviewRule } from './reviewApi.ts'
import {
  APPROVED, CARD_CODE_OWNER_MINE, CARD_LAST_ROUND, CARD_READY, CARD_SELF, CHANGES_REQUESTED, CHANGES_REQUESTED_LAST, REVIEW_CARD, REVIEW_HEAD,
  REVIEW_KEY,
} from './fixtures/v1-review.ts'

const card = (x: unknown): ReviewCard => toReviewCard(x, REVIEW_KEY)!
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe('the words for each code (spec §5.2: the console maps every code; no sentence is served)', () => {
  it('every rule has words, and the role rules name the repo', () => {
    const rules: ReviewRule[] = ['door-off', 'sign-in-again', 'role-unreadable', 'role-none', 'role-too-low', 'role-no-repo', 'role-owner-only', 'not-owner', 'self-review']
    for (const r of rules) expect(ruleWords(r, 'example-org/example-app')).toMatch(/\S/)
    expect(ruleWords('role-too-low', 'example-org/example-app')).toBe('Needs write on example-org/example-app')
    expect(ruleWords('role-none', null)).toBe('Needs write on this app’s repo')
    expect(ruleWords('sign-in-again', null)).toBe('Sign in with GitHub to review')
    expect(ruleWords('self-review', null)).toBe('You asked for this item, so someone else approves it.')
    expect(ruleWords('role-unreadable', null)).toBe('GitHub is not answering. Try again when it does.')
  })

  it('says what an approval would do, from ifApprove only', () => {
    const all: IfApprove[] = ['merges', 'merges-when-green', 'needs-code-owner', 'needs-approvals', 'held-by-change-request', 'not-known']
    expect(new Set(all.map(afterApprove)).size).toBe(all.length)
    expect(afterApprove('merges')).toBe('GitHub counts your approval and the checks are green, so the factory merges it.')
    expect(afterApprove('needs-code-owner')).toMatch(/code owner’s approval, so it does not merge yet/)
  })

  it('says which fix round a request for changes starts, and how the run ends with none left', () => {
    expect(afterChanges(card(CARD_READY).ifChanges)).toBe('Sends the run into a fix round with your note. This is fix round 1 of 2. The card comes back here when the new head is ready.')
    expect(afterChanges({ round: 2, limit: 2, onExhausted: 'checks', thenNeedsPerson: true }))
      .toMatch(/fix round 2 of 2\. .* After a fix round you started, a person approves the new head: it does not merge by itself\.$/)
    expect(afterChanges(card(CARD_LAST_ROUND).ifChanges)).toBe('No fix rounds are left (2 of 2). Sending this ends the run: the run fails checks.')
    expect(afterChanges({ round: 1, limit: 0, onExhausted: 'follow-up', thenNeedsPerson: false })).toBe('No fix rounds are left (0 of 0). Sending this ends the run: it hands over to a follow-up item.')
    expect(afterChanges({ round: 1, limit: 0, onExhausted: null, thenNeedsPerson: false })).toBe('No fix rounds are left (0 of 0). Sending this ends the run.')
  })

  it('says what became of a review sent from here', () => {
    expect(afterSent({ ...APPROVED, next: 'merges' } as never, false)).toBe('The checks are green: the factory is merging it.')
    expect(afterSent({ next: 'needs-code-owner', adopted: false }, false)).toBe('GitHub’s rules also need a code owner’s approval. It stays in the Inbox until then.')
    expect(afterSent({ next: { round: 1, limit: 2 }, adopted: false }, true)).toBe('Fix round 1 of 2 is running with this note. The new head waits for a person’s approval.')
    expect(afterSent({ next: { ends: 'checks' }, adopted: false }, false)).toBe('No fix rounds were left, so the run failed checks.')
    expect(afterSent({ next: { ends: 'follow-up' }, adopted: false }, false)).toBe('No fix rounds were left, so it was handed over to a follow-up item.')
    expect(afterSent({ next: 'merges', adopted: true }, false)).toMatch(/^GitHub already had this review from you, so nothing new was sent\. /)
  })

  it('the line under the verb: ready, approvals so far, waiting for a reviewer, and an approval of yours on this head', () => {
    const ready = reviewLine(card(CARD_READY))
    expect(ready).toEqual({ tone: 'ok', tag: 'Review', lead: 'Pull request #12 is ready on head ', sha: REVIEW_HEAD.slice(0, 7), tail: '.' })
    const two = { ...CARD_READY, reviews: [1, 2].map(n => ({ reviewId: n, login: `p${n}`, state: 'approved', headSha: REVIEW_HEAD, onHead: true, at: '2026-12-20T09:00:00.000Z', url: 'https://github.com/x/y/pull/1' })) }
    expect(reviewLine(card(two)).tail).toBe('. Approved by 2 on GitHub so far.')
    expect(reviewLine(card(CARD_SELF))).toMatchObject({ tone: 'mute', tag: 'Waits for a reviewer', tail: '. You asked for it, so someone else approves it.' })
    expect(reviewLine(card(CARD_CODE_OWNER_MINE))).toMatchObject({ tone: 'warn', tag: 'Needs a code owner', lead: 'You approved head ' })
    expect(reviewLine(card({ ...CARD_CODE_OWNER_MINE, ifApprove: 'merges' }))).toMatchObject({ tone: 'ok', tag: 'Approved' })
  })
})

describe('the card read', () => {
  it('reads the fixture, keeps a readable review, drops one it cannot read', () => {
    const c = card(REVIEW_CARD)
    expect(c.reviews).toHaveLength(1)
    expect(c.reviews[0]!.note).toBe('Please add a test for the empty cart.')
    const bad = toReviewCard({ ...REVIEW_CARD, reviews: [...REVIEW_CARD.reviews, { reviewId: 'x' }] }, REVIEW_KEY)
    expect(bad?.reviews).toHaveLength(1)
  })

  it('refuses a card for another key, an unknown rule or a malformed head', () => {
    expect(toReviewCard(REVIEW_CARD, 'EX-8')).toBeNull()
    expect(toReviewCard({ ...REVIEW_CARD, can: { approve: 'merge-me', requestChanges: null } }, REVIEW_KEY)).toBeNull()
    expect(toReviewCard({ ...REVIEW_CARD, headSha: 'abc' }, REVIEW_KEY)).toBeNull()
    expect(toReviewCard({ ...REVIEW_CARD, ifApprove: 'maybe' }, REVIEW_KEY)).toBeNull()
  })

  it('an older factory, a refused read and a 4xx are no card; a 5xx or no answer is failed', async () => {
    const sent: unknown[] = []
    expect(await readReviewCard(async (u, i) => { sent.push([u, i?.body]); return json(REVIEW_CARD) }, REVIEW_KEY)).toEqual({ state: 'ok', card: card(REVIEW_CARD) })
    expect(sent).toEqual([['/v1/review/card', JSON.stringify({ key: REVIEW_KEY })]])
    expect(await readReviewCard(async () => json({ error: 'not-found' }, 404), REVIEW_KEY)).toEqual({ state: 'ok', card: null })
    expect(await readReviewCard(async () => json({ error: { code: 'refused', rule: 'sign-in-again' } }, 422), REVIEW_KEY)).toEqual({ state: 'ok', card: null })
    expect(await readReviewCard(async () => json({}, 503), REVIEW_KEY)).toEqual({ state: 'failed' })
    expect(await readReviewCard(async () => { throw new Error('down') }, REVIEW_KEY)).toEqual({ state: 'failed' })
  })
})

describe('the console server\'s answers', () => {
  it('reads a refusal from the console server or from the factory, the rule before the code', () => {
    expect(failureOf(409, JSON.stringify({ error: 'the pull request moved', code: 'head-moved', headSha: 'b'.repeat(40) })))
      .toEqual({ ok: false, status: 409, code: 'head-moved', message: 'the pull request moved', headSha: 'b'.repeat(40) })
    expect(failureOf(403, JSON.stringify({ error: 'no', code: 'not-allowed', rule: 'self-review' })).code).toBe('self-review')
    expect(failureOf(422, JSON.stringify({ error: { code: 'refused', message: 'the note holds a secret', rule: 'note-secret' } })))
      .toMatchObject({ code: 'note-secret', message: 'the note holds a secret' })
    expect(failureOf(500, 'boom')).toMatchObject({ code: null, message: 'The console could not read the answer (HTTP 500). Try again.' })
  })

  it('words for the codes it knows, a plain sentence for any other code, the message as sent only without a code', () => {
    expect(failureWords({ ok: false, status: 422, code: 'note-secret', message: 'x' }, null)).toMatch(/^The note looks like it holds a secret/)
    expect(failureWords({ ok: false, status: 403, code: 'role-too-low', message: 'x' }, 'o/r')).toBe('Needs write on o/r')
    expect(failureWords({ ok: false, status: 409, code: 'review-app-not-installed', message: 'x' }, null)).toMatch(/not installed on this repo/)
    expect(failureWords({ ok: false, status: 400, code: 'something-new', message: 'what the factory said' }, null)).toBe('The review was refused. Try again, or review on GitHub.')
    expect(failureWords({ ok: false, status: 403, code: 'no-console-key', message: 'no console API key at /some/path' }, null)).not.toContain('/some/path')
    expect(failureWords({ ok: false, status: 0, code: null, message: 'GitHub sent an unexpected address.' }, null)).toBe('GitHub sent an unexpected address.')
  })

  it('start goes only to GitHub\'s authorize page', async () => {
    const ask = { key: REVIEW_KEY, act: 'approve' as const, headSha: REVIEW_HEAD, returnTo: '/?review=back#inbox' }
    const ok = await startReview(async () => json({ authorizeUrl: 'https://github.com/login/oauth/authorize?client_id=x' }), ask)
    expect(ok).toEqual({ ok: true, url: 'https://github.com/login/oauth/authorize?client_id=x' })
    const evil = await startReview(async () => json({ authorizeUrl: 'https://example.com/login/oauth/authorize?' }), ask)
    expect(evil).toMatchObject({ ok: false, message: 'GitHub sent an unexpected address.' })
  })

  it('submit sends the key, the act, the head and the note only, and reads the answer', async () => {
    const sent: unknown[] = []
    const f = async (u: string, i?: RequestInit) => { sent.push([u, JSON.parse(String(i?.body))]); return json(CHANGES_REQUESTED) }
    const r = await submitReview(f, { key: REVIEW_KEY, act: 'requestChanges', headSha: REVIEW_HEAD, note: 'Rename it.' })
    expect(r).toEqual({ ok: true, sent: CHANGES_REQUESTED })
    expect(sent).toEqual([['/_console/review/submit', { key: REVIEW_KEY, act: 'requestChanges', headSha: REVIEW_HEAD, note: 'Rename it.' }]])
    expect(await submitReview(async () => json(CHANGES_REQUESTED_LAST), { key: REVIEW_KEY, act: 'requestChanges', headSha: REVIEW_HEAD, note: 'x' }))
      .toMatchObject({ ok: true, sent: { next: { ends: 'checks' } } })
    expect(await submitReview(async () => json({ reviewId: 1 }), { key: REVIEW_KEY, act: 'approve', headSha: REVIEW_HEAD })).toMatchObject({ ok: false })
  })
})

describe('across the trip to GitHub', () => {
  const mem = new Map<string, string>()
  const g = globalThis as { sessionStorage?: unknown; location?: unknown; history?: unknown }
  const set = (search: string) => {
    const replaced: string[] = []
    g.location = { pathname: '/', search, hash: '#app/shop/inbox/EX-7' }
    g.history = { replaceState: (_s: unknown, _t: string, u: string) => { replaced.push(u) } }
    g.sessionStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v) }, removeItem: (k: string) => { mem.delete(k) } }
    resetBack()
    return replaced
  }
  afterEach(() => { mem.clear(); delete g.sessionStorage; delete g.location; delete g.history; resetBack() })

  it('comes back to this page with ?review=back, its hash kept', () => {
    expect(reviewReturn({ pathname: '/', search: '?x=1', hash: '#app/shop/inbox/EX-7' })).toBe('/?review=back#app/shop/inbox/EX-7')
    expect(reviewReturn({ pathname: '//evil', search: '', hash: '' })).toBe('/?review=back')
  })

  it('the ask is read once, only back from GitHub, for its own key, within 10 minutes, and the query leaves the address', () => {
    const replaced = set('?review=back')
    saveAsk({ key: REVIEW_KEY, act: 'requestChanges', headSha: REVIEW_HEAD, note: 'Rename it.' }, 1000)
    expect(peekAsk('EX-8', 2000)).toBeNull()
    expect(replaced).toEqual(['/#app/shop/inbox/EX-7'])
    // An ask for another key stays for that key's card.
    expect(mem.has(ASK_KEY)).toBe(true)
    expect(peekAsk(REVIEW_KEY, 2000)).toEqual({ key: REVIEW_KEY, act: 'requestChanges', headSha: REVIEW_HEAD, note: 'Rename it.', at: 1000 })
    consumeAsk()
    expect(mem.has(ASK_KEY)).toBe(false)
    saveAsk({ key: REVIEW_KEY, act: 'approve', headSha: REVIEW_HEAD }, 1000)
    expect(peekAsk(REVIEW_KEY, 2000)).toBeNull()
  })

  it('not back from GitHub: nothing goes on, and the kept ask is cleared out on the first read', () => {
    set('')
    saveAsk({ key: REVIEW_KEY, act: 'approve', headSha: REVIEW_HEAD, note: 'kept' }, 1000)
    expect(peekAsk(REVIEW_KEY, 2000)).toBeNull()
    expect(mem.has(ASK_KEY)).toBe(false)
    // One kept later on this page (the next trip) stays.
    saveAsk({ key: REVIEW_KEY, act: 'approve', headSha: REVIEW_HEAD }, 3000)
    expect(peekAsk(REVIEW_KEY, 4000)).toBeNull()
    expect(mem.has(ASK_KEY)).toBe(true)
  })

  it('back from GitHub with a broken or expired ask: nothing goes on, and it is cleared out', () => {
    set('?review=back')
    saveAsk({ key: REVIEW_KEY, act: 'approve', headSha: REVIEW_HEAD }, 1000)
    expect(peekAsk(REVIEW_KEY, 1000 + 11 * 60 * 1000)).toBeNull()
    expect(mem.has(ASK_KEY)).toBe(false)
    set('?review=back')
    mem.set(ASK_KEY, '{"key":"EX-7","act":"merge"')
    expect(peekAsk(REVIEW_KEY, 2000)).toBeNull()
    expect(mem.has(ASK_KEY)).toBe(false)
  })
})

describe('the history', () => {
  it('oldest first, with the after-line of a review sent from here, and one the card does not list yet added', () => {
    const c = card(REVIEW_CARD)
    const rows = historyRows(c, [
      { key: REVIEW_KEY, reviewId: 901, state: 'approved', login: 'example-owner', headSha: REVIEW_HEAD, url: APPROVED.url, at: '2026-12-21T09:00:00.000Z', after: 'merging' },
    ])
    expect(rows.map(r => [r.reviewId, r.onHead, r.after ?? null])).toEqual([[880, false, null], [901, true, 'merging']])
  })
})
