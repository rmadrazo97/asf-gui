// Approve and Request changes on a run's pull request, as GitHub reviews by the signed-in person (spec SA/RV §5.4, the
// approved rv mock). The pure rules behind the Inbox review card (the line under the verb, why a button is held back,
// what happens after each choice, the history's after-lines) and the browser's calls: the factory's `reviewCard` read,
// and the console server's /_console/review/start and /submit (server/review-web.ts). Every sentence is the console's,
// from the factory's codes; the factory serves no sentence. No token ever reaches the browser: the console server keeps
// the review token, and the browser only names the key, the act, the head and the note.
import type { CardReview, IfApprove, OnExhausted, ReviewCard, ReviewNext, ReviewRule, ReviewSent } from './reviewApi.ts'
import type { Fetch } from './useItemDetail.ts'
import { GITHUB_AUTHORIZE } from './decide.ts'

export type ReviewAct = 'approve' | 'requestChanges'

/** The longest note (request changes), after trim: the factory's limit. It is never cut. */
export const NOTE_MAX = 4000

const KEY = /^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,9}$/
const HEAD = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

/** A head as the card shows it: the first 7 characters. The full head is what is sent. */
export const shortSha = (sha: string): string => sha.slice(0, 7)

/* ---------- words ---------- */

/** Why the factory holds an act back, in words. `repo` is the item's app repo (owner/name), when known. */
export function ruleWords(rule: ReviewRule, repo: string | null): string {
  const WORDS: Record<ReviewRule, string> = {
    'door-off': 'Decisions are off on the console. Review on GitHub.',
    'sign-in-again': 'Sign in with GitHub to review',
    'role-unreadable': 'GitHub is not answering. Try again when it does.',
    'role-none': `Needs write on ${repo ?? 'this app’s repo'}`,
    'role-too-low': `Needs write on ${repo ?? 'this app’s repo'}`,
    'role-no-repo': 'The factory cannot tell which repo this app is on, so it takes no review here.',
    'role-owner-only': 'Only the factory’s owner reviews this item.',
    'not-owner': 'Only the factory’s owner reviews from the console while GitHub roles are off.',
    'self-review': 'You asked for this item, so someone else approves it.',
  }
  return WORDS[rule]
}

/** In place of the two buttons on the remote address, where the console takes no review. */
export const REMOTE_REVIEW = 'Reviews are not available on the remote address. Review on GitHub.'
/** The line in front of whatever the factory says, on a view-only remote page. */
export const REMOTE_WORDS = 'View only on the remote console'

/** How a run ends when changes are requested with no fix round left (the confirm's words). */
const ENDS: Record<OnExhausted, string> = {
  checks: 'the run fails checks', review: 'the run fails review', 'follow-up': 'it hands over to a follow-up item',
}

/** What an approval would do, said before it is sent (the confirm panel). */
export function afterApprove(ifApprove: IfApprove): string {
  const WORDS: Record<IfApprove, string> = {
    merges: 'GitHub counts your approval and the checks are green, so the factory merges it.',
    'merges-when-green': 'The factory merges it when GitHub counts your approval and the checks are green.',
    'needs-code-owner': 'GitHub’s rules on this repo also need a code owner’s approval, so it does not merge yet. Your review is on the pull request.',
    'needs-approvals': 'GitHub’s rules on this repo need more approvals, so it does not merge yet. Your review is on the pull request.',
    'held-by-change-request': 'A request for changes still stands, so it does not merge until its author approves. Your review is on the pull request.',
    'not-known': 'The factory reads GitHub’s rules again on its next check, then merges it if they count your approval.',
  }
  return WORDS[ifApprove]
}

/** True when a request for changes would start no fix round: it ends the run instead. */
export const noRoundLeft = (c: ReviewCard['ifChanges']): boolean => c.round > c.limit

/** What a request for changes would do, said before it is sent (the note panel). */
export function afterChanges(c: ReviewCard['ifChanges']): string {
  if (noRoundLeft(c)) {
    const used = Math.min(c.round - 1, c.limit)
    return `No fix rounds are left (${used} of ${c.limit}). Sending this ends the run${c.onExhausted ? `: ${ENDS[c.onExhausted]}` : ''}.`
  }
  return `Sends the run into a fix round with your note. This is fix round ${c.round} of ${c.limit}. The card comes back here when the new head is ready.${
    c.thenNeedsPerson ? ' After a fix round you started, a person approves the new head: it does not merge by itself.' : ''}`
}

/** What became of a review just sent: the line under it in the history. */
export function afterSent(sent: Pick<ReviewSent, 'next' | 'adopted'>, thenNeedsPerson: boolean): string {
  const lead = sent.adopted ? 'GitHub already had this review from you, so nothing new was sent. ' : ''
  const n: ReviewNext = sent.next
  if (typeof n === 'string') {
    const WORDS: Record<IfApprove, string> = {
      merges: 'The checks are green: the factory is merging it.',
      'merges-when-green': 'It merges when the checks on this head are green.',
      'needs-code-owner': 'GitHub’s rules also need a code owner’s approval. It stays in the Inbox until then.',
      'needs-approvals': 'GitHub’s rules need more approvals. It stays in the Inbox until then.',
      'held-by-change-request': 'A request for changes still stands. It stays in the Inbox until its author approves.',
      'not-known': 'The factory reads GitHub’s rules again on its next check.',
    }
    return lead + WORDS[n]
  }
  if ('ends' in n) {
    return lead + (n.ends === 'follow-up' ? 'No fix rounds were left, so it was handed over to a follow-up item.' : `No fix rounds were left, so the run failed ${n.ends}.`)
  }
  return `${lead}Fix round ${n.round} of ${n.limit} is running with this note.${thenNeedsPerson ? ' The new head waits for a person’s approval.' : ''}`
}

/** The line under the verb: a tag and a sentence around the head (shown short, in mono). */
export interface ReviewLine { tone: 'ok' | 'warn' | 'mute'; tag: string; lead: string; sha: string; tail: string }

/** The card's line, by the factory's answer only (spec §5.5: no levels, nothing computed here). */
export function reviewLine(card: ReviewCard): ReviewLine {
  const sha = shortSha(card.headSha)
  if (card.mine === 'approved-on-head') {
    const lead = 'You approved head '
    const LINES: Record<IfApprove, Omit<ReviewLine, 'lead' | 'sha'>> = {
      merges: { tone: 'ok', tag: 'Approved', tail: ' on GitHub. The checks are green: the factory merges it.' },
      'merges-when-green': { tone: 'ok', tag: 'Approved', tail: ' on GitHub. It merges when the checks on this head are green.' },
      'needs-code-owner': { tone: 'warn', tag: 'Needs a code owner', tail: ' on GitHub. GitHub’s rules also need a code owner’s approval.' },
      'needs-approvals': { tone: 'warn', tag: 'Needs approvals', tail: ' on GitHub. GitHub’s rules need more approvals.' },
      'held-by-change-request': { tone: 'warn', tag: 'Changes requested', tail: ' on GitHub. A request for changes still stands until its author approves.' },
      'not-known': { tone: 'mute', tag: 'Approved', tail: ' on GitHub.' },
    }
    return { ...LINES[card.ifApprove], lead, sha }
  }
  const lead = `Pull request #${card.pr.number} is ready on head `
  if (card.can.approve === 'self-review') {
    return { tone: 'mute', tag: 'Waits for a reviewer', lead, sha, tail: '. You asked for it, so someone else approves it.' }
  }
  const n = card.reviews.filter(r => r.onHead && r.state === 'approved').length
  return { tone: 'ok', tag: 'Review', lead, sha, tail: `.${n ? ` Approved by ${n} on GitHub so far.` : ''}` }
}

/* ---------- the factory's read ---------- */

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const str = (x: unknown): x is string => typeof x === 'string'
const int = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0
const RULES: readonly ReviewRule[] = ['door-off', 'sign-in-again', 'role-unreadable', 'role-none', 'role-too-low', 'role-no-repo', 'role-owner-only', 'not-owner', 'self-review']
const IF_APPROVE: readonly IfApprove[] = ['merges', 'merges-when-green', 'needs-code-owner', 'needs-approvals', 'held-by-change-request', 'not-known']
const ON_EXHAUSTED: readonly OnExhausted[] = ['checks', 'review', 'follow-up']
const CHECKS: readonly ReviewCard['checks'][] = ['green', 'pending', 'red', 'none']
const ruleOf = (x: unknown): ReviewRule | null | undefined => x === null ? null : RULES.includes(x as ReviewRule) ? x as ReviewRule : undefined

function reviewOf(x: unknown): CardReview | null {
  if (!isObj(x) || !int(x.reviewId) || !str(x.login) || (x.state !== 'approved' && x.state !== 'changes_requested')
    || !str(x.headSha) || !HEAD.test(x.headSha) || typeof x.onHead !== 'boolean' || !str(x.at) || !str(x.url)) return null
  return {
    reviewId: x.reviewId, login: x.login, state: x.state, headSha: x.headSha, onHead: x.onHead, at: x.at, url: x.url,
    ...(str(x.note) && x.note ? { note: x.note } : {}),
  }
}

/**
 * The factory's card for `key`, read defensively: anything it cannot read is null (the card then keeps its pull request
 * link, as before). A review it cannot read is left out of the history.
 */
export function toReviewCard(x: unknown, key: string): ReviewCard | null {
  if (!isObj(x) || x.key !== key || !str(x.app) || !isObj(x.pr) || !int(x.pr.number) || !str(x.pr.url)) return null
  if (!str(x.headSha) || !HEAD.test(x.headSha) || !CHECKS.includes(x.checks as ReviewCard['checks'])) return null
  const reviewApp = isObj(x.reviewApp) && str(x.reviewApp.clientId) ? { clientId: x.reviewApp.clientId } : null
  if (!isObj(x.can)) return null
  const approve = ruleOf(x.can.approve), requestChanges = ruleOf(x.can.requestChanges)
  if (approve === undefined || requestChanges === undefined) return null
  if (!IF_APPROVE.includes(x.ifApprove as IfApprove)) return null
  const c = x.ifChanges
  if (!isObj(c) || !int(c.round) || !int(c.limit) || typeof c.thenNeedsPerson !== 'boolean') return null
  const onExhausted = c.onExhausted === null ? null : ON_EXHAUSTED.includes(c.onExhausted as OnExhausted) ? c.onExhausted as OnExhausted : undefined
  if (onExhausted === undefined) return null
  const reviews = Array.isArray(x.reviews) ? x.reviews.map(reviewOf).filter((r): r is CardReview => !!r) : []
  return {
    key, app: x.app, pr: { number: x.pr.number, url: x.pr.url }, headSha: x.headSha, checks: x.checks as ReviewCard['checks'],
    reviewApp, can: { approve, requestChanges }, ifApprove: x.ifApprove as IfApprove,
    ifChanges: { round: c.round, limit: c.limit, onExhausted, thenNeedsPerson: c.thenNeedsPerson },
    reviews, mine: x.mine === 'approved-on-head' ? 'approved-on-head' : null,
  }
}

/**
 * The read's outcome: `card` (null when this factory has no review card, the console refuses the read with no person, or
 * the answer cannot be read: the card keeps its pull request link), or `failed` (nothing answered; the last card stays).
 */
export type CardRead = { state: 'ok'; card: ReviewCard | null } | { state: 'failed' }

/** POST /v1/review/card {key}, through the console's proxy. Never throws. */
export async function readReviewCard(f: Fetch, key: string, signal?: AbortSignal): Promise<CardRead> {
  try {
    const res = await f('/v1/review/card', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key }), signal })
    const json: unknown = await res.json().catch(() => null)
    if (res.ok) return { state: 'ok', card: toReviewCard(json, key) }
    // An older factory (no such action), a door refusal, a read the console refuses with no person (422), a key the
    // factory does not know: no review card, the link stays. A 5xx: nothing answered.
    return res.status >= 500 ? { state: 'failed' } : { state: 'ok', card: null }
  } catch {
    return { state: 'failed' }
  }
}

/* ---------- the console server's review routes ---------- */

/** A refusal: the HTTP status, the code or rule it names, the words to show, and a newer head when it sent one. */
export interface ReviewFailure { ok: false; status: number; code: string | null; message: string; headSha?: string }

const CODE = /^[a-z][a-z0-9-]{0,63}$/

/**
 * Reads a refusal from either side: the console server's own (`{error: "...", code, rule?, headSha?}`) or the factory's,
 * passed back by submit (`{error: {code, message, rule}}`). The rule wins over the code (it is the finer one).
 */
export function failureOf(status: number, text: string): ReviewFailure {
  let b: unknown = null
  try { b = JSON.parse(text) } catch { b = null }
  const o = isObj(b) ? b : {}
  const e = isObj(o.error) ? o.error : null
  const pick = (...xs: unknown[]) => xs.find((x): x is string => str(x) && CODE.test(x)) ?? null
  const code = pick(o.rule, e?.rule, o.code, e?.code)
  const message = str(o.error) && o.error ? o.error : e && str(e.message) && e.message ? e.message : `The console could not read the answer (HTTP ${status}). Try again.`
  const headSha = str(o.headSha) && HEAD.test(o.headSha) ? o.headSha : e && str(e.headSha) && HEAD.test(e.headSha) ? e.headSha : undefined
  return { ok: false, status, code, message, ...(headSha ? { headSha } : {}) }
}

/**
 * A refusal's words: the console's for a code it knows, a plain sentence for one it does not; the message as sent only
 * without a code (the console's own sentences, or a refusal that names none).
 */
export function failureWords(f: ReviewFailure, repo: string | null): string {
  const c = f.code
  if (c && (RULES as readonly string[]).includes(c)) return ruleWords(c as ReviewRule, repo)
  const WORDS: Record<string, string> = {
    remote: REMOTE_WORDS,
    'review-off': 'Reviews from the console are not set up on this computer. Review on GitHub.',
    'review-app-off': 'The factory has no review App set up. Review on GitHub.',
    'secret-app': 'The review App on this computer is not the factory’s. Review on GitHub.',
    'review-sign-in': 'GitHub has not allowed this review yet. Continue on GitHub again.',
    'review-timeout': 'The factory did not answer in time. The review may have been sent: the card is read again.',
    'bad-nonce': 'This changed while you looked. Try again.',
    'no-nonce': 'The factory takes no review on this item from the console now.',
    'bad-token': 'Sign in with GitHub again to review.',
    'review-token': 'GitHub gave the review sign-in to another account. Nothing was sent.',
    'review-rejected': 'GitHub refused the review. Nothing was sent.',
    'review-app-not-installed': 'The review App is not installed on this repo. The owner installs it on GitHub.',
    'not-in-review': 'This pull request no longer waits for a review.',
    'note-secret': 'The note looks like it holds a secret, so it was not sent. Take it out, then send again.',
    door: 'Reviews are only taken from the console.',
    unavailable: 'The factory did not answer. Try again.',
    'no-console-key': 'The console has no factory API key on this computer. Review on GitHub.',
    address: 'Open the console on this computer, at its 127.0.0.1 address, to review from it.',
    'not-allowed': 'The factory does not take this review from you.',
  }
  if (!c) return f.message
  return Object.hasOwn(WORDS, c) ? WORDS[c] : 'The review was refused. Try again, or review on GitHub.'
}

/** True when the refusal says the pull request has a newer head than the one shown. */
export const headMoved = (f: ReviewFailure): boolean => f.code === 'head-moved'

const post = (f: Fetch, path: string, body: unknown) =>
  f(path, { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(body) })

async function call(f: Fetch, path: string, body: unknown): Promise<{ ok: true; body: unknown } | ReviewFailure> {
  let res: Response
  try {
    res = await post(f, path, body)
  } catch {
    return { ok: false, status: 0, code: 'unavailable', message: 'the console server did not answer' }
  }
  const text = await res.text().catch(() => '')
  if (!res.ok) return failureOf(res.status, text)
  try { return { ok: true, body: JSON.parse(text) as unknown } } catch { return { ok: true, body: null } }
}

/**
 * Asks the console server for GitHub's authorize address for one review (`/_console/review/start`); it is checked to
 * be GitHub's before the browser goes there.
 */
export async function startReview(f: Fetch, ask: { key: string; act: ReviewAct; headSha: string; returnTo: string }): Promise<{ ok: true; url: string } | ReviewFailure> {
  const r = await call(f, '/_console/review/start', ask)
  if (!r.ok) return r
  const url = isObj(r.body) ? r.body.authorizeUrl : null
  if (!str(url) || !url.startsWith(GITHUB_AUTHORIZE)) return { ok: false, status: 0, code: null, message: 'GitHub sent an unexpected address.' }
  return { ok: true, url }
}

/** The factory's answer to a review, read defensively. */
function sentOf(x: unknown): ReviewSent | null {
  if (!isObj(x) || !int(x.reviewId) || (x.state !== 'approved' && x.state !== 'changes_requested') || !str(x.headSha) || !str(x.url)
    || typeof x.adopted !== 'boolean') return null
  const n = x.next
  const next: ReviewNext | null = IF_APPROVE.includes(n as IfApprove) ? n as IfApprove
    : isObj(n) && int(n.round) && int(n.limit) ? { round: n.round, limit: n.limit }
      : isObj(n) && ON_EXHAUSTED.includes(n.ends as OnExhausted) ? { ends: n.ends as OnExhausted } : null
  if (!next) return null
  return { reviewId: x.reviewId, state: x.state, headSha: x.headSha, url: x.url, adopted: x.adopted, next }
}

/** Sends the review (`/_console/review/submit`): the console server adds the nonce, the person's token and the review token. */
export async function submitReview(f: Fetch, input: { key: string; act: ReviewAct; headSha: string; note?: string }): Promise<{ ok: true; sent: ReviewSent } | ReviewFailure> {
  const r = await call(f, '/_console/review/submit', input)
  if (!r.ok) return r
  const sent = sentOf(r.body)
  return sent ? { ok: true, sent } : { ok: false, status: 0, code: null, message: 'The factory sent an answer the console cannot read. The card is read again.' }
}

/* ---------- across the trip to GitHub ---------- */

/**
 * What was asked before the browser went to GitHub: the key, the act, the head and, for a request for changes, the
 * note, so the card can go on when GitHub sends the browser back. sessionStorage, this tab only, 10 minutes at most;
 * taken out when the card goes on with it (or the page's first read finds it of no use). It holds no token: the review
 * token stays on the console server.
 */
export interface ReviewAsk { key: string; act: ReviewAct; headSha: string; note?: string; at: number }
export const ASK_KEY = 'asf-console.review-ask'
/** The query the console server sends the browser back with (returnTo), so the page knows GitHub answered. */
export const BACK_PARAM = 'review'
const ASK_MS = 10 * 60 * 1000

interface Loc { pathname: string; search: string; hash: string }
const loc = () => (globalThis as { location?: Loc }).location
const store = () => { try { return globalThis.sessionStorage ?? null } catch { return null } }

/** Where GitHub sends the browser back to: this page with `?review=back`, its hash kept (a same-origin path only). */
export function reviewReturn(l: Loc | undefined = loc()): string {
  if (!l) return `/?${BACK_PARAM}=back`
  const p = `${l.pathname}?${BACK_PARAM}=back${l.hash}`
  return p.startsWith('/') && !p.startsWith('//') && p.length <= 512 && !/[\\\s]/.test(p) ? p : `/?${BACK_PARAM}=back`
}

let back: boolean | null = null
/**
 * True once when this page was opened by GitHub's redirect back (`?review=back`); the query is taken out of the address
 * bar the first time it is read, so a reload does not count again. That first read also clears out a kept ask nothing
 * can go on with: any, when the page was not opened by GitHub (a trip abandoned, refused or failed), else a broken or
 * expired one. It comes before any ask this page keeps (a card reads it when shown, before its buttons work).
 */
export function backFromGitHub(now = Date.now()): boolean {
  if (back !== null) return back
  const l = loc()
  const q = new URLSearchParams(l?.search ?? '')
  back = q.get(BACK_PARAM) === 'back'
  if (!back || !keptAsk(now)) dropAsk()
  if (back && l) {
    q.delete(BACK_PARAM)
    const s = q.toString()
    try { (globalThis as { history?: History }).history?.replaceState(null, '', `${l.pathname}${s ? `?${s}` : ''}${l.hash}`) } catch { /* the query stays */ }
  }
  return back
}
/** For tests: forget what backFromGitHub read. */
export const resetBack = (v: boolean | null = null): void => { back = v }

export function saveAsk(ask: Omit<ReviewAsk, 'at'>, now = Date.now()): void {
  try { store()?.setItem(ASK_KEY, JSON.stringify({ ...ask, at: now })) } catch { /* storage off: the card asks again */ }
}

export function dropAsk(): void {
  try { store()?.removeItem(ASK_KEY) } catch { /* nothing kept */ }
}

/**
 * The ask kept for `key`, when GitHub sent the browser back to this page and it is under 10 minutes old; null otherwise.
 * It only reads: `consumeAsk` takes it out once the card goes on with it.
 */
export function peekAsk(key: string, now = Date.now()): ReviewAsk | null {
  if (!backFromGitHub(now)) return null
  const a = keptAsk(now)
  return a && a.key === key ? a : null
}

/** The kept ask when it is well formed and under 10 minutes old; null otherwise. */
function keptAsk(now: number): ReviewAsk | null {
  let a: unknown = null
  try { a = JSON.parse(store()?.getItem(ASK_KEY) ?? 'null') } catch { a = null }
  if (!isObj(a) || !str(a.key) || !KEY.test(a.key) || (a.act !== 'approve' && a.act !== 'requestChanges') || !str(a.headSha) || !HEAD.test(a.headSha)
    || typeof a.at !== 'number' || now - a.at > ASK_MS || now < a.at) return null
  return { key: a.key, act: a.act, headSha: a.headSha, at: a.at, ...(str(a.note) ? { note: a.note } : {}) }
}

/** Takes the kept ask out, and the trip back with it: single use, so a reload or another card never goes on again. */
export function consumeAsk(): void {
  dropAsk()
  back = false
}

/* ---------- reviews sent from this page ---------- */

/**
 * A review this page sent, with what became of it: kept in memory for the page's life, so the history still shows it
 * once the item leaves the review card (a fix round, a merge). Never stored.
 */
export interface SentReview { key: string; reviewId: number; state: CardReview['state']; login: string | null; headSha: string; url: string; at: string; note?: string; after: string }

const sent = new Map<string, SentReview[]>()
const listeners = new Set<() => void>()
const EMPTY: readonly SentReview[] = []

export function recordSent(r: SentReview): void {
  const list = (sent.get(r.key) ?? []).filter(x => x.reviewId !== r.reviewId)
  sent.set(r.key, [...list, r])
  for (const l of listeners) l()
}
export const sentFor = (key: string): readonly SentReview[] => sent.get(key) ?? EMPTY
export const subscribeSent = (l: () => void): (() => void) => { listeners.add(l); return () => { listeners.delete(l) } }
/** For tests. */
export const clearSent = (): void => { sent.clear(); for (const l of listeners) l() }

/** One history row: a review from the card, or one this page sent (with its after-line). */
export interface HistoryRow { reviewId: number; state: CardReview['state']; login: string | null; headSha: string; onHead: boolean; at: string; url: string; note?: string; after?: string }

/**
 * The history under the card: the card's reviews, oldest first, with the after-line of each one this page sent; a
 * review this page sent that the card does not list yet is added.
 */
export function historyRows(card: ReviewCard | null, mine: readonly SentReview[]): HistoryRow[] {
  const head = card?.headSha ?? null
  const rows: HistoryRow[] = (card?.reviews ?? []).map(r => {
    const s = mine.find(m => m.reviewId === r.reviewId)
    return { ...r, ...(s ? { after: s.after } : {}) }
  })
  for (const s of mine) {
    if (rows.some(r => r.reviewId === s.reviewId)) continue
    rows.push({ reviewId: s.reviewId, state: s.state, login: s.login, headSha: s.headSha, onHead: head === null || head === s.headSha, at: s.at, url: s.url, after: s.after, ...(s.note ? { note: s.note } : {}) })
  }
  return rows.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}
