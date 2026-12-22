// The factory's review contract (@asf/api review-actions.ts, spec SA/RV §4.1), mirrored from docs/api/v1-schemas.json:
// `reviewCard {key}` (POST /v1/review/card, a read the proxy forwards) and the answer of `approve` and `requestChanges`,
// which only the console server's /_console/review/submit sends. src/api.test.ts checks src/fixtures/v1-review.ts
// against the schema; the unions below are the schema's enums, so a mapping keyed on them must name every value.

/** Why the factory does not offer a review act to this person now (`can.approve`, `can.requestChanges`). */
export type ReviewRule =
  | 'door-off' | 'sign-in-again' | 'role-unreadable' | 'role-none' | 'role-too-low' | 'role-no-repo' | 'role-owner-only'
  | 'not-owner' | 'self-review'

/** What the factory's merge rules would do if this person's approval of this head existed (spec §5.2). */
export type IfApprove = 'merges' | 'merges-when-green' | 'needs-code-owner' | 'needs-approvals' | 'held-by-change-request' | 'not-known'

/** How a run ends when changes are requested with no fix round left. */
export type OnExhausted = 'checks' | 'review' | 'follow-up'

/** One review on the pull request, newest last or first as the factory sends it (at most 20). */
export interface CardReview {
  reviewId: number
  login: string
  state: 'approved' | 'changes_requested'
  headSha: string
  /** True exactly when `headSha` is the card's head. */
  onHead: boolean
  at: string
  url: string
  /** The review's text, when it has one (a request for changes always does from the console). */
  note?: string
}

/** POST /v1/review/card {key}: what an Inbox review card shows, for the person who reads it. */
export interface ReviewCard {
  key: string
  app: string
  pr: { number: number; url: string }
  headSha: string
  checks: 'green' | 'pending' | 'red' | 'none'
  /** Null while no review App is set up: the card keeps the pull request link only. */
  reviewApp: { clientId: string } | null
  /** Null when the act is offered, else the first rule that fails. */
  can: { approve: ReviewRule | null; requestChanges: ReviewRule | null }
  ifApprove: IfApprove
  /** `round` is the fix round a request for changes would start; past `limit` the run ends as `onExhausted` says. */
  ifChanges: { round: number; limit: number; onExhausted: OnExhausted | null; thenNeedsPerson: boolean }
  reviews: CardReview[]
  /** This person already approved this head: both buttons are hidden. */
  mine: 'approved-on-head' | null
}

/** What comes after a review the factory sent: an approval's outcome, the fix round started, or how the run ends. */
export type ReviewNext = IfApprove | { round: number; limit: number } | { ends: OnExhausted }

/** The answer of `approve` and `requestChanges`, passed back by /_console/review/submit. */
export interface ReviewSent {
  reviewId: number
  state: 'approved' | 'changes_requested'
  headSha: string
  url: string
  /** GitHub already had this review from this person on this head: nothing new was sent. */
  adopted: boolean
  next: ReviewNext
}
