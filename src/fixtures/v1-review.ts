// The factory's review contract (@asf/api review-actions.ts, spec SA/RV §4.1): the `reviewCard` answer, the two
// review actions the console server's /_console/review/submit sends (`approve`, `requestChanges`) and their answers.
// For server/review-web.test.ts and src/api.test.ts, which checks every value here against docs/api/v1-schemas.json.
// Example values only: the app, the repository, the logins and the IDs are made up.

export const REVIEW_KEY = 'EX-7'
export const REVIEW_HEAD = 'a1'.repeat(20)
export const REVIEW_OLD_HEAD = 'c3'.repeat(20)
export const REVIEW_CLIENT_ID = 'Iv1.reviewexample'
/** A decision nonce in the factory's shape (43 base64url characters). */
export const REVIEW_NONCE = 'n'.repeat(20) + 'O'.repeat(23)
// Made-up tokens, joined at run time so no file holds a whole secret-looking value.
export const REVIEW_PERSON_TOKEN = ['person', 'token', 'made', 'up', '33cc'].join('-')
export const REVIEW_APP_TOKEN = ['review', 'token', 'made', 'up', '44dd'].join('-')

const PR_URL = 'https://github.com/example-org/example-app/pull/12'

/** A card with both buttons offered and one older review, on the head before. */
export const REVIEW_CARD = {
  key: REVIEW_KEY, app: 'example-app', pr: { number: 12, url: PR_URL }, headSha: REVIEW_HEAD, checks: 'green',
  reviewApp: { clientId: REVIEW_CLIENT_ID }, can: { approve: null, requestChanges: null }, ifApprove: 'merges',
  ifChanges: { round: 1, limit: 2, onExhausted: 'checks', thenNeedsPerson: false },
  reviews: [{
    reviewId: 880, login: 'example-reviewer', state: 'changes_requested', headSha: REVIEW_OLD_HEAD, onHead: false,
    at: '2026-12-20T09:00:00.000Z', url: `${PR_URL}#pullrequestreview-880`, note: 'Please add a test for the empty cart.',
  }],
  mine: null,
}

/** What submit sends for an approval: no note. */
export const APPROVE_INPUT = {
  key: REVIEW_KEY, headSha: REVIEW_HEAD, nonce: REVIEW_NONCE, userToken: REVIEW_PERSON_TOKEN, reviewToken: REVIEW_APP_TOKEN,
}
/** What submit sends for a request for changes: the note, trimmed. */
export const REQUEST_CHANGES_INPUT = { ...APPROVE_INPUT, note: 'Rename the field, please.' }

/** The factory's answers: an approval says what happens next, a request for changes which fix round it starts. */
export const APPROVED = {
  reviewId: 901, state: 'approved', headSha: REVIEW_HEAD, url: `${PR_URL}#pullrequestreview-901`, adopted: false, next: 'merges',
}
export const CHANGES_REQUESTED = {
  reviewId: 902, state: 'changes_requested', headSha: REVIEW_HEAD, url: `${PR_URL}#pullrequestreview-902`, adopted: false,
  next: { round: 1, limit: 2 },
}
export const CHANGES_REQUESTED_LAST = { ...CHANGES_REQUESTED, reviewId: 903, next: { ends: 'checks' } }

/* ---------- the Inbox review card's states (src/components/inbox/ReviewCard.tsx, e2e/review.e2e.ts) ---------- */

/** Ready: both buttons offered, no review yet, the checks green. */
export const CARD_READY = { ...REVIEW_CARD, reviews: [] }
/** Read with no person (signed out, or the read key alone): the factory offers neither act. */
export const CARD_SIGNED_OUT = { ...CARD_READY, can: { approve: 'sign-in-again', requestChanges: 'sign-in-again' } }
/** A person with read only on the app's repo. */
export const CARD_NO_WRITE = { ...CARD_READY, can: { approve: 'role-too-low', requestChanges: 'role-too-low' } }
/** The person asked for the item and is not admin: someone else approves it; they may still request changes. */
export const CARD_SELF = { ...CARD_READY, can: { approve: 'self-review', requestChanges: null } }
/** The console is not in decisionDoors. */
export const CARD_DOOR_OFF = { ...CARD_READY, can: { approve: 'door-off', requestChanges: 'door-off' } }
/** No review App set up: the card keeps its pull request link. */
export const CARD_NO_APP = { ...CARD_READY, reviewApp: null }
/** A writer's approval on a repo whose rules also need a code owner: what the card shows before and after. */
export const CARD_CODE_OWNER = { ...CARD_READY, ifApprove: 'needs-code-owner', ifChanges: { ...CARD_READY.ifChanges, thenNeedsPerson: true } }
export const APPROVED_BY_WRITER = {
  reviewId: 904, state: 'approved', headSha: REVIEW_HEAD, url: `${PR_URL}#pullrequestreview-904`, adopted: false, next: 'needs-code-owner',
}
export const CARD_CODE_OWNER_MINE = {
  ...CARD_CODE_OWNER, mine: 'approved-on-head',
  reviews: [{ reviewId: 904, login: 'example-writer', state: 'approved', headSha: REVIEW_HEAD, onHead: true, at: '2026-12-20T11:59:30.000Z', url: APPROVED_BY_WRITER.url }],
}
/** No fix round left: a request for changes ends the run as checks. */
export const CARD_LAST_ROUND = { ...CARD_READY, ifChanges: { round: 3, limit: 2, onExhausted: 'checks', thenNeedsPerson: false } }
/** The head after a push the card had not seen. */
export const REVIEW_NEW_HEAD = 'f0'.repeat(20)
export const CARD_MOVED = { ...CARD_READY, headSha: REVIEW_NEW_HEAD, checks: 'pending' }
