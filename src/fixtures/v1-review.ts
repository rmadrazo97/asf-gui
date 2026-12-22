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
