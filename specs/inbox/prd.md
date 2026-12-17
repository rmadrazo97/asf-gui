# PRD: the Inbox screen

Status: v2, hardened by review (5 agents, Phase 2–3). Branch line: `console/inbox`, stacked on `console/shell` (#67).
Factory contract: factory PR #228 (`feat/inbox-api`, pinned at `61a28735`), not merged yet.

## 1. Problem and job to be done

The console should run the factory without the CLI or MCP. Today the Requests page (`src/components/Inbox.tsx`) shows
three sections, and anything other than the four decisions means copying a CLI command. When a person opens the
console, they want to see what waits for them, across every app or in one app, act on each item where they stand, and
know why a button is missing when they can't use it.

## 2. Users

- **Owner** (`whoami.canDecide`): accept, adjust, cancel, answer, plus everything a Build person can do.
- **Build-level person** (`whoami.canAct`): retry, close an agent's raise, kill. Decisions show as "Only the owner decides this".
- **Propose-level person, non-member, or signed out**: reads only, and is told what would let them act.
- **Remote viewer** (Cloudflare address): read-only for everyone, every action shown as a command to copy.

## 3. Design reference (normative)

Inbox mock v12, approved: `/private/tmp/claude-501/s/277496461711/scratchpad/mock/index.html`, served with
`python3 -m http.server 5180 --bind 127.0.0.1` from the `mock/` folder, at `#inbox` and `#app/<id>`. The v12 logic is
in `/private/tmp/claude-501/s/277496461711/scratchpad/inbox4.js` and `inbox4.css`. That logic is layered on
`inbox3.*` (dividers, deck) and `inbox2.*` (Warp layout). Screenshots:
`/private/tmp/claude-501/s/277496461711/scratchpad/shots/`.
Where this PRD and the mock disagree, this PRD wins. The mock's sample data is never shipped; every word shown comes from
a factory field (AGENTS.md "never guess a field"). Deliberate changes from the mock:
- Resume is a command to copy, not a button.
- Swiping never writes by itself (4.4).
- Kill asks for a confirm.

## 4. Scope

### 4.1 One screen, two scopes, deep links
- `#inbox` lists every app. `#app/<name>/inbox` is the same component, with an `app` prop that hides the app filter and
  is sent as `history {app}`. `App.tsx` renders it also when not loaded (`loaded={false}` → skeleton rows), replacing
  the `notLoaded` placeholder for this screen.
- Opening an item: `#inbox/<KEY>` / `#app/<name>/inbox/<KEY>` (existing `itemHash` / `appHash`).
- A key opens if it appears in any of these: status items, `status.merged`, any needs-you row, or a loaded history row.
  A key found nowhere is tried once with `status {key}` before the link is dropped, so old Done links work.
- Rows with no key (session-branch, session-pr with `key: null`, budget) open the pane without changing the hash.
- A key with several needs-you rows shows one action card per row in the pane, ordered by `orderNeeds`, keyed by
  `needIdentity`.

### 4.2 List view (Warp style)
- **Filter bar.**
  - A segmented control: **All · Needs you · Failed · Blocked · Working · Done**.
  - The four live groups show exact counts. Done shows "N+" while `next` is set.
  - Search covers loaded rows only, and says so when Done has more pages.
  - The app filter shows on the all-apps scope only.
- **All**: every group, divided by horizontal dividers that show the group name and count. The order is
  Needs you → Failed → Blocked → Working → Done.
  - **Needs you**: the kinds brief, question, raised, run-pr, session-pr, session-review and session-branch, plus
    requests whose `plain.who` is a person.
  - **Failed**: the kinds failed-run and failed-triage.
  - **Blocked**: the kinds blocked and level-wait.
  - **Working**: status items in flight.
  - **Done**: from `history` (below).
  - The sidebar Inbox count stays `d.needs`-based. It counts the Needs you, Failed and Blocked groups; budget lines are
    not counted.
- **Budget lines** (`toBudgetNeeds`) are info rows at the top of Needs you. They have no key, cannot be selected and are
  not in the deck.
- **Unknown kind**: a generic row showing its text and `factory status <KEY>` to copy, as today.
- **Suggestions** sit under Needs you when there are any. They come from `learn/suggestions`, read by the Inbox itself
  (widen `useScreenReads` or a small `useSuggestions`).
  - Rows are read-only: app, route, the accepted count and window, and the snippet to copy. Only fields from the vendored
    schema are used.
  - They cannot be selected, are not in the deck and are not counted.
  - A failed or not-found read hides the section.
- **Row** (`<li>`):
  - The title is the one button that opens the row. The checkbox is a sibling.
  - The row shows:
    - the app colour dot and name;
    - the key and title;
    - the kind label and one state sentence (the factory's `plain.text` or the need text, as sent);
    - the age;
    - an expiry tag from `expiresAt`: "expires in 3 h", in red under 24 h, and absent when there is no `expiresAt`.
  - There is no primary button on the row.
- **Done** reads `history` with `states: [merged, taken-back, cancelled, expired]`. Failed items stay in the Failed
  group, so no key shows twice.
  - "Load older" shows whenever `next !== null`, even after a short or empty page.
  - Page 1 is re-read on the 15 s tick and after every successful action, keeping older pages.
  - A `not-found` for the app scope shows the factory message.
  - A cancelled row shows its `reason`. An expired row says "expired". A taken-back row links to `takenBackBy`.
- **Selection bar** (bulk), run control only:
  - It offers Retry (failed-run, failed-triage), Close (raised, one reason for all) and Kill (rows with an active run,
    behind a confirm that lists the keys). It never offers accept, adjust, cancel or answer.
  - Only actions valid for every selected row are offered. Otherwise it gives a one-line reason.
  - The selection is capped at 20.
  - Calls go one at a time and show "3 of 5 done". The bar ends with "4 done, 1 refused", and each refused row stays
    selected with the factory's message.
  - Remote and signed-out viewers get no checkboxes.
- **Keyboard**, scoped to focus inside the list, and ignored with modifiers or inside inputs and dialogs:
  - `j`/`k` move, Enter opens, `x` toggles select.
  - Esc closes in this order: the confirm or key step, then the pane, then the deck.

### 4.3 Split pane (item open)
- Left: compact list. Under 1024 px the pane replaces the list and has a Back button.
- Right, top to bottom:
  1. A header with the key, title, app, state and a "Run details" link to `#runs/<KEY>`.
  2. `StepTimeline`, kept as the phase strip.
  3. The action card(s) (4.5).
  4. The new **`EventTimeline`**.
- **`EventTimeline`** is built by the pure `toEventRows(events)` → `{at, label, actor}` from `status {key}` events.
  - Actor: `service` → "factory"; `owner:<id>@<door>` → "owner · <door>"; `person:<id>@<door>` → "a person · <door>";
    else no actor.
  - Unknown events show their `event` name as sent. There are no narration lines.
- The diagram view and the expand control of `ItemDetailPanel` stay in the pane.
- **Questions block**: `DecisionPanel` already implements the typed answers, take-recommended and changed-plan notice.
  Reuse it inside the card. `QuestionCard` stays copy-only.
  - Every question must be answered (`answers-incomplete`).
- **Changed while you looked**:
  - A changed brief is caught by the server's existing seen check (409 `plan changed`).
  - A changed question set is caught by extending `seen` for `answer` with
    `{runId, questionsSha256}` (sha256 of the ordered question texts the person read). `/_console/decide` compares it
    with the questions in the `status {key}` it already reads, and answers 409 `questions changed` with the live set.
  - Either way the UI shows "This changed while you looked" with Reload, keeps the typed answers whose question text is
    unchanged, and never sends.

### 4.4 Catch up deck
- A toggle on the Needs you group, hidden for remote viewers.
- Taking the deck snapshots the keys of the waiting rows: Needs you (no budget or suggestions) plus Failed. Items that
  leave those groups drop out.
- Card = the same action card as the pane.
  - A decision card (brief, question, raised) mounts `useItemDetail(key)` for the current card only, and prefetches at
    most the next one.
  - Until the read answers, the primary button is a skeleton. If the read fails, the card shows the copy command.
- **Buttons:**
  - The primary action.
  - **Later**: skips for this deck session only, and can be undone.
  - **Open**: opens the pane.
  - Open PR counts as Later.
- **→ / right swipe never sends a write.** It opens the card's confirm step:
  - the typed key step for Accept;
  - the reason picker for Close and Cancel;
  - a "Retry <KEY>?" or "Stop <KEY>?" confirm for Retry and Kill;
  - the answer form for Answer.
  ← / left swipe = Later. Dragging is extra; the buttons do everything. With reduced motion there is no swipe
  animation.
- "Up next" shows the next 3 plus a count; clicking one jumps to it. Undo reverts only Later.
- End card: "All caught up", with the handled and later counts.

### 4.5 Action card per `kind`
"Decide" = `canDecide` and fresh sign-in; "Act" = `canAct`.

| `kind` | Primary | Others | Gate |
| --- | --- | --- | --- |
| `brief` | Accept (typed-key step) | Adjust (own answers), Send back (note ≤ 2000), Cancel (reason) | Decide |
| `brief` with `acceptable: false` | — (shows why, as sent) | Adjust, Cancel | Decide |
| `question` | Answer (all questions) | — | Decide (owner only on console) |
| `raised` | Accept if `status {key}` has a draft brief, else "Triage has not drafted a plan yet" | Close (reason) | Accept: Decide; Close: Act |
| `run-pr` | Open PR | tier and tier reasons, hand-over reason, conflict state; merge command to copy | (GitHub) |
| `session-pr` / `session-review` | Open PR | command to copy | — |
| `session-branch` | command to copy | — | — |
| `failed-run` | Retry | Open PR/branch when not null; `noChange.reason`/`next` when present; command | Act |
| `failed-triage` | Retry (re-runs triage) | command | Act |
| `blocked` | Stop (kill, confirm) | `blocker.kind` + masked reason; "ends by expiry" note | Act |
| `level-wait` | — (needs `levelNeeded`) | Stop (kill, confirm) | Act |
| working item | — (progress, 6 steps + %) | Stop (confirm) | Act |
| history row | Open PR / taken-back link | — | — |
| unknown kind | — | `factory status <KEY>` | — |

- Inputs (exact): `retry {key}`; `kill {key}` (never `{app}` or `{all}`);
  `close {key, reason ∈ wrong|not-worth-it|duplicate|later}`, with the reason required. Decisions go through
  `/_console/decide` as today.
- Accept always goes through the typed-key step: type the item key to enable it.
- Cancel and Close open a reason picker. A refused cancel shows the factory's message unchanged.
- **After sending:**
  - The button is disabled and shows a spinner. The row stays pending until an immediate re-read of status, needs-you
    and history page 1 lands.
  - A refusal shows `error.message` unchanged.
  - An `unavailable` answer (for example GitHub down, when the factory cannot verify the user token) shows the message
    plus the CLI command.
- Kill is labelled "Stop this run"; its command shows `factory kill <KEY>`. Stop always keeps its copy command visible.
- Undo, replay and takeover stay CLI-only, as commands to copy.

### 4.6 Who can do what
`Viewer` (`src/viewer.ts`) is built from three things:
- the `/_console/session` answer: an off code, signed-in or not, and `expiresAt`;
- the `/_console/whoami` answer;
- the remote flag.

Precedence, top to bottom:
1. remote → read-only;
2. session off → the reason from the OffCode;
3. signed-out → "Sign in to act" (whoami's level is ignored);
4. signed-in → the whoami flags.

whoami is read on session change, after each action, and every 60 s, never on the 15 s tick.

`why(action, viewer)` gates on `login`, `canDecide`, `canAct`, the session and remote only. `level` is used only for
wording ("Needs Build level"), never for gating.

| Viewer | accept / adjust / cancel / answer | retry / close / kill |
| --- | --- | --- |
| owner, decisions door on | buttons | buttons |
| owner, console door off in `decisionDoors` | reason "Decisions are off on the console" + command | buttons |
| Build person | "Only the owner decides this" + command | buttons |
| Propose person | "Only the owner decides this" + command | "Needs Build level" + command |
| signed in, not on the people list (whoami `refused`) | factory message + command | factory message + command |
| signed out | "Sign in to act" + Sign in button | same |
| remote | "View only on the remote address" + command | same |
| whoami failed or unavailable | "Could not check your access" + command | same |
| older factory (whoami 404 / `door` refused) | buttons as today (factory decides) | commands only |

A disallowed action is never a disabled mystery button. It is always the reason line plus the CLI command to copy.

### 4.7 Banners and states
- Order: remote "View only" → signed out ("Sign in to decide and act here" + Sign in, in the list and the deck) → paused
  → decisions off → GitHub partial.
  - Paused: from `status.paused` / `pauseReason`, with the Resume command to copy.
  - GitHub partial: from needs-you `forgeUnavailable`, "GitHub could not be read: some rows may be missing", reusing
    the `needsPartial` line.
- **Missing title.** These rows are named by a field the factory does send, never a guess: a session row's branch,
  else the request's key (then the key chip is left out); "Untitled" only when they have neither:
  - needs-you rows where `title` is absent (optional on question, raised, blocked and level-wait; there is no title on
    failed-triage or session-branch);
  - history rows with `title: null`.
- **Loading**: skeleton rows. **Stale data**: the existing link and age markers. **Empty group**: one muted line.
- All agent text (titles, questions, reasons, blocker reasons) renders as React text, never as HTML.

## 5. Non-goals
- No app config editing (config is code only, through CLI or MCP; the UI shows the command and Sync).
- No undo, replay, takeover, pause or resume in the UI.
- No new request sending: the New request dialog stays copy-only.
- No redesign of Runs, Dashboard or Settings.
- No writes from the remote address.
- No change to the factory repo: the contract is #228.

## 6. Components (Beautiful UI registry adapted to this repo, plus shadcn/ui; lucide icons)
The registry items do not fit `components.json` as they are: they use `@/` imports, foundation.css and iconoir. So for
each item:
- fetch `https://www.beautifului.dev/r/<name>.json`;
- put the source in `src/components/bui/<name>.tsx`;
- rewrite the imports to relative ones;
- swap the icons to lucide;
- map its tokens onto `src/tailwind.css` / `src/styles.css`, without importing foundation.css or any preflight;
- start the file with a header comment naming the registry URL and the licence (MIT).

Never use `sidebar-nav` and never add `@central-icons-react/*`. Every new runtime dependency is listed with its licence
in the PR. Items:
- `segmented-control`: the filter bar.
- `task-rows`: the list rows.
- `entity-chip`: the app and actor chips.
- `approval-card`: the brief and raised cards.
- `approval-expired`: decided or expired states, if it exists in `/r/registry.json`; else build it from `approval-card`.
- `agent-ask`: the questions block shell, around DecisionPanel's inputs.
- `chat-composer`: adjust answers and the Send back note.
- `selection-actions`: the bulk bar.
- `thinking-state`: a working item.
- `loading-state` / `shimmer`: skeletons.

Existing parts reused: `Dialog`, `Badge`, `Button`, `Tabs`, `CopyCommand`, `StepTimeline`, `DecisionPanel`, `SignIn`,
`StatePill`, `OriginTag`.

## 7. Data model (browser)
- **Extend `Need`** (`src/data.ts`) with typed optional fields: `id`, `title`, `expiresAt`, `runId`, `acceptable`,
  `blocker`, `levelNeeded`, `prUrl`, `branchUrl`, `tier`, `conflict`, `noChange`.
  - `toNeed` (`src/live.ts`) fills them and gains cases for `blocked`, `level-wait`, `session-pr`, `session-review` and
    `failed-triage`.
  - The sidebar count, AppCard and Runs keep using this one mapping.
- **Grouping**: `src/inbox.ts` (one module, no new folder) gains:
  - `toInboxGroups(d, history, now)` → `{needs, failed, blocked, working, done}`;
  - `primaryAction(row)`;
  - `expiryTag(expiresAt, now)`;
  - `bulkActions(rows, viewer)`;
  - `toEventRows(events)`;
  - `questionsDigest(questions)`.
- `src/viewer.ts`: `Viewer` and `why()` (4.6).
- `src/useHistory.ts`: paged `history` (app, states, `before`, limit 50), re-read rules as in 4.2.
- `src/useWhoami.ts`: `/_console/whoami`, at the cadence in 4.6.
- No sample data in live mode.

## 8. API / integration surface
### 8.1 Contract (vendored)
- Change `docs/api/gen-schemas.mjs` to:
  - emit a third part `runControl` (retry, close, kill: input and output);
  - use `consoleInput ?? input` for every action that has one, so whoami gets `signedInAt`.
- Update the parts list in `docs/api/README.md`.
- Build the factory contract without switching the factory checkout:
  `git -C <factory> worktree add <scratch> 61a28735`, then `pnpm install && pnpm --filter @asf/api build` there, then run
  the generator. Re-vendor if #228 changes before it merges.
- Add the types to `src/api.ts`: `WhoamiView`, `HistoryView`, `HistoryRow`; the `blocked`, `level-wait`, `session-pr`,
  `session-review` and `failed-triage` rows; optional `title` / `expiresAt` per kind exactly as in the schema;
  `forgeUnavailable`.

### 8.2 Console server (`server/`)
- **Two gates** in `server/decide.ts`:
  - **sign-in gate** = local + console key present + `consoleSignIn` set;
  - **decision gate** = sign-in gate + `decisionDoors` includes `console`.
  - `signin/start`, `/_console/whoami` and `/_console/act` need the sign-in gate. `/_console/decide` keeps the decision
    gate.
  - `/_console/session` gains `decisions: 'on' | 'off'`, so the browser can tell "signed in, decisions off".
- **Reads with the console key**: for local requests, `/v1/needs-you`, `/v1/history` and `/v1/status` are forwarded with
  the console key when one is configured (the console door shows raised titles), and with the read key otherwise.
  Remote requests always use the read key.
- `ALLOWED_ACTIONS` += `/v1/history`. `/v1/whoami` is never in it.
- **`POST /_console/whoami`** with body `{}`:
  - It passes the guard. It sends `/v1/whoami` with the console key, the session's token in `x-asf-user-token` (only
    when signed in) and `{signedInAt}`.
  - The answer is cached per session for 15 s and dropped on sign-in, sign-out and after any act or decide.
  - Remote → a fixed `{viewer: 'remote'}` without calling the factory.
  - Factory 401 `user-token` → drop the session, clear the cookie, answer signed-out.
  - `refused` → `{viewer: 'no-access', message}`.
  - unavailable, 502 or timeout → `{viewer: 'unknown'}`.
  - 404 or `door` refused → `{viewer: 'old-factory'}`.
  - The body carries only WhoamiView fields, redacted with `secrets()`.
- **`POST /_console/act` `{action, input}`**:
  - Check order: remote 403 → live session 401 (expired sessions pruned first) → `actInput` 400 → console key 403 →
    fresh sign-in gate 403 → forward.
  - `actInput(action, input)` sits beside `decisionInput`. It allows exactly `retry {key}`, `kill {key}` and
    `close {key, reason}`. The key must match the KEY regex. Any other action or field, including `kill {app}` and
    `{all}`, is 400 and never forwarded.
  - Forward: `/v1/<action>` with the console key, the user token in the `x-asf-user-token` header only, a 10 s timeout,
    `redirect: 'error'`, the answer redacted. The log line stays `METHOD path status`.
- **Decide**: `seen` for `answer` adds `{runId, questionsSha256}` (4.3).
- Update `AGENTS.md` (the "It is not…" list, Conventions and Layout) and `docs/security.md` for the widened write set,
  the gate split and the console-key reads.

## 9. Security
- Tokens stay on the server. The user token is sent only in the server's call header. No CORS is added. Every new
  route is a POST behind the guard.
- Writes are local only; the remote address is read-only for everyone. The factory enforces levels; the UI hides
  buttons only for clarity.
- Retry, Close and Kill have no proof-age check on the factory side. The 8-hour in-memory session is their only
  freshness bound, so act refuses an expired session before forwarding.
- Remote viewers get read-key answers, so private agent titles appear as the CLI door shows them, as today. Raised
  titles come only from local console-key reads.
- **Links**: every external href goes through one helper that accepts only `https://github.com/...` (parsed with
  `URL`), else renders text, with `rel="noopener noreferrer"`.
- **Copy commands**: built only from values that match strict patterns: key regex, app pattern, enum reasons, and a
  ref pattern `^[A-Za-z0-9._/-]+$` with no leading `-`. Anything else falls back to `factory status <KEY>`.

## 10. Rollout and PR plan
Order: #67 merged → factory #228 merged and the factory restarted → A1 → A2 → B1 → B2 → B3. All of them stack on
`console/shell` and are rebased after each #67 fix.
- **A1 contract**: generator, vendored schemas, `src/api.ts` types, `Need` and `toNeed` extension.
- **A2 server**: gate split, whoami, act, console-key reads, the history forward, the `seen` questions digest,
  AGENTS.md and security.md. Server tests go in new files, not `guard.test.ts` (#65 is open).
- **B1 list**: Beautiful UI installs, grouping, filters, rows, Done with history, suggestions, banners, skeletons. It is
  read-only parity plus the new groups.
- **B2 pane and cards**: EventTimeline, action cards per kind, viewer and `why`, act and decide wiring, confirm and key
  steps.
- **B3 deck, bulk and keyboard.**

**Older factory**, detected only by whoami or history answering 404 or `forbidden` rule `door`:
- Done shows `status.merged`, as Live does now, with a note that older history needs a newer factory.
- Decisions work as today for any signed-in local session (the factory refuses a non-owner with `not-owner`).
- Retry, close and kill are copy commands.

## 11–12. AI safety
Agent output is shown as text, never as HTML (4.7). Links and commands are guarded as in §9.

## 13. Acceptance criteria
1. With the filter on All, `#inbox` shows Needs you → Failed → Blocked → Working → Done, with labelled dividers and
   counts. Each filter shows only its group.
2. `#app/<name>/inbox` shows only that app's rows, with the same component; history is called with `{app}`.
3. Every `kind` in 4.5 renders its card, including blocked, level-wait, session-pr, session-review and failed-triage,
   with the expiry tag where `expiresAt` is set. An unknown kind gets the generic row.
4. Accept needs the typed key. Cancel and Close need a reason. Stop and Retry need a confirm. Sending shows pending and
   re-reads at once. A refusal shows the factory message unchanged. Unavailable shows the message plus the command.
5. A changed brief gives 409 `plan changed`, and a changed question set gives 409 `questions changed`. Either way the
   UI shows "This changed while you looked" and nothing is sent.
6. The viewer × action table in 4.6 is unit-tested row by row.
7. Deck: it steps through the snapshot; Later and Undo work; → on blocked, failed or brief sends nothing until
   confirmed (a blocked row is in the deck only beside a brief or failed row of the same request: 4.4 keeps Blocked out); Esc follows the order in 4.2; it ends with "All caught up" and the counts.
8. Done pages `history` with Load older while `next` is set; failed items are not repeated; missing titles show
   the branch or key (else "Untitled").
9. The selection bar offers only run control valid for every row, and is capped at 20. A mixed selection and a
   partial failure are tested.
10. Keyboard: j/k/Enter/x/Esc are scoped as in 4.2. Rows are list items with one button. The deck and pane have
    accessible names. Reduced motion means no swipe animation.
11. Server tests cover:
    - the `/v1/history` forward;
    - needs-you, history and status forwarded with the console key locally and the read key remotely;
    - whoami: a POST only (GET is 404, a foreign Origin is 403), each failure mapping, the cache;
    - act: the check order; `kill {all}` and `{app}` are 400 and not forwarded; the token only in the header; a redacted
      body;
    - the gate split: sign-in and retry work with the door off, and decide is refused.
12. `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` are green. Fixtures use the vendored schema shapes.
13. Every `src/components/bui/*` file names its registry URL in a header comment. No `@central-icons-react/*` and no
    `sidebar-nav`. No foundation.css is imported. The contrast test passes in both themes for the new screen.
14. Each banner appears for its state (a unit test per state). HTML in a question or reason renders as text. Links
    accept only `https://github.com/`.
15. Against an older factory (whoami and history 404), the screen behaves as in §10.

## 14. Assumptions (verified in Phase 3)
1. ✅ `#inbox` and `#app/<name>/inbox` render `Home` (App.tsx:416, :430).
2. ✅ (corrected) There are 11 needs-you kinds: brief, run-pr, failed-run, question, failed-triage, session-pr,
   session-review, session-branch, raised, blocked and level-wait. `title` is optional on question, raised, blocked
   and level-wait; required on brief, run-pr, failed-run, session-pr and session-review; absent on failed-triage and
   session-branch.
3. ✅ The console door takes retry, close and kill with `x-asf-user-token` and the console key, at the named person's
   level (`sign-in-again` without the token).
4. ✅ whoami on the console takes `{signedInAt?}` and reads the person from the header.
5. ✅ Sessions in `server/decide.ts` hold the GitHub token and `signedInAt`.
6. ✅ history: the input is `{app?, states?, before?, limit?}`; the output is `{items, next}`.
7. ✅ (corrected) retry `{key}`; kill is a union `{key}|{app}|{all}`, of which the console sends `{key}` only; close
   `{key, reason}`, with the reason required.
8. ⚠️ The learn suggestions read exists but runs only on Context (`useScreenReads.ts:26`). The Inbox reads it itself.
9. ✅ (corrected) Paused comes from `status.paused` / `pauseReason`. There is no GitHub health check; use needs-you
   `forgeUnavailable`.
10. ⚠️ The registry items need adapting (§6).
11. ✅ (corrected) DecisionPanel holds the questions and changed-plan UI. StepTimeline is phases only; EventTimeline is
    new.
12. ✅ `status {key}` events carry an actor string (`service` / `owner:…` / `person:…`).

## 15. Open questions (Gate A)
1. **Widen console writes to retry, close and kill** (local, signed in, Build level, the factory enforces it). Today
   AGENTS.md says read-only except the four decisions. Proposed: yes.
2. **Gate split.** With decisions off on the console door, sign-in and run control still work; only the four decisions
   become commands. Proposed: yes (it matches the factory's `canAct`).
3. **Local reads with the console key**, so that raised titles show. Proposed: yes, local only.
4. **Merge order and PR stack** as in §10 (5 PRs). B1 can start once A1 lands.
