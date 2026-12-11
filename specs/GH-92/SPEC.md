# Replace the console Overview with a read-only Inbox home and detail panel

One line: the console's home becomes an inbox (status chips, search, day groups, rows) with a right-hand detail panel (description, details, diagram, step timeline, questions with copyable CLI commands), built from six reusable components on Tailwind and shadcn/ui. The proxy gains one read-only GET route for explain.json.

## Goal

The owner opens the console to see what needs them. Today the home ("Overview") shows a heartbeat strip, a pipeline count and an activity feed, which do not answer "what should I do next?". After this change the home is an inbox: every item appears once, grouped by day, with a plain sentence about its state, and five chips (Waiting on you, Active, Blocked, Failed, Complete) that count and filter them. Clicking an item opens a detail panel on the right with what the factory did and found, its design diagram and its open questions. The console stays read-only: every action is shown as an exact CLI command with a Copy button. This is part 1 of 4; parts 2 to 4 reuse the components introduced here.

## Today

- `src/App.tsx`: one file holds the shell, six views (`overview`, `work`, `runs`, `needs`, `config`, `health`) and the item `Drawer`. `Overview` (lines 103-131) renders the heartbeat KPIs, a pipeline count per state, three needs-you rows and an activity feed. Hash routing defaults to `overview` (`useHashView`). Small parts `Pill`, `Copy`, `Cmd`, `Card`, `Head` live in the same file. The `Drawer` (Work view only) shows a `dl.kv` list of fields and `item.facts`.
- `src/live.ts`: reads `/v1/status`, `/v1/needs-you`, `/v1/config` every 15 s and `/v1/digest` every 60 s, each with `POST` and body `{}` (`call`), and maps them into `ConsoleData` (`toConsoleData`, `toItem`). `toItem` keeps `updated` as a relative string only; it drops `updatedAt`, `app` and `status.paused`. Helpers `ago` and `duration` already format relative times and spans.
- `src/api.ts`: response types for the four actions. No type for the per-item (`kind: 'item'`) status answer or for explain.json.
- `src/data.ts`: view types and sample data, shown (labelled "Sample data") when status cannot be read.
- `server/proxy.ts`: forwards only `POST` to `ALLOWED_ACTIONS` (`/v1/status`, `/v1/needs-you`, `/v1/config`, `/v1/digest`), passing the browser's JSON body through, always calling upstream with `POST`. Every other `/v1` path or method answers 404. A body such as `{"key":"GH-92"}` on `POST /v1/status` already passes through unchanged.
- `src/styles.css`: hand-written design tokens (light and dark) and all styles. No Tailwind, no component kit. `package.json` has only `react` and `react-dom` as runtime dependencies.
- Tests (`vitest`, node environment) render with `renderToStaticMarkup` (`src/loading.test.ts`, `src/live.test.ts`) and drive the proxy with a stub fetch (`server/proxy.test.ts`).

## Change

### Navigation
- The first rail entry becomes **Inbox** (view id `inbox`, hash `#inbox`) and is the default view. `#overview` still opens the inbox, so old links work. The `Overview` component, its heartbeat KPIs, pipeline count and activity feed are removed from the home. The other five views are unchanged.

### Data the inbox needs (list)
- Extend `Item` (`src/data.ts`) with `app: string | null`, `updatedAt: string | null` (ISO), and extend `ConsoleData` with `paused: boolean`. `toItem` fills them from `StatusItem.app`, `StatusItem.updatedAt` and `toConsoleData` from `status.paused`.
- New pure module `src/inbox.ts`:
  - `chipOf(item, paused)` returns exactly one of `waiting | active | blocked | failed | complete`, checked in this order: item state `failed` gives Failed; `merged` or `cancelled` gives Complete; wait kind `answer`, `accept`, `review` or `level` gives Waiting on you; factory paused or wait kind `ci` gives Blocked; anything else gives Active.
  - `stateSentence(item, paused)` returns one plain line: answer: "A question needs your answer"; accept: "A brief is waiting for your accept"; review: "In review: PR #N" (or "Waiting for your review" without a PR); level: "Needs a higher level"; ci: "Waiting for CI on PR #N" (or "Waiting for CI"); failed: "Run failed and needs your attention"; merged: "Merged: PR #N" (or "Merged"); cancelled: "Cancelled"; paused and not terminal: "Factory paused"; in_review: "In review: PR #N"; running: "Running"; queued: "Queued"; triaged: "Triaged"; created: "Created"; any other state: the state word with `_` as a space.
  - `dayGroup(updatedAt, now)`: Today (same local calendar day as `now`), This week (earlier, within the last 7 days), Older (anything else, including a missing or unparsable time).
  - `matches(item, query)`: case-insensitive substring match of the trimmed query against key, title, app and state sentence; an empty query matches all.
  - `chipCounts(items, paused)`: counts per chip over the search-filtered list, so the five counts add up to that list and each count equals the rows shown when its chip is selected.
- Sample data: each sample item gets an `app` and an `updatedAt` computed relative to the time the module loads, so the offline inbox shows all three day groups. The "Sample data" label stays.

### Data the detail panel needs (one item)
- New `fetchItem(key)` in `src/live.ts`: `POST /v1/status` with body `{"key":"<KEY>"}`; expects `kind: 'item'`. Called when a row is opened and every 15 s while the panel stays open; aborted on close or when another row opens. A key that does not match `^[A-Z][A-Z0-9]*-[0-9]+$` is never sent.
- New `fetchExplain(key)`: `GET /v1/items/<KEY>/explain.json`, once per open. 200 gives the explain view; 404 gives "none"; any other answer or a network failure gives "unavailable". Never throws into the UI.
- New types in `src/api.ts`, every nested field optional, mirroring what the factory serves (from answers 1 and 2):
  - `ItemStatusResponse`: `{ kind: 'item', item, brief, run, step, events }`; `run`: `{ state, waitKind, reason, prNumber, prUrl, elapsedMs, createdAt, questions?: { n, text, recommended }[] }`; `step`: `{ kind, seq, state, startedAt, endedAt }` (current step only); `brief`: `{ title?, intent?, acceptance?, questions? }`; `events`: the item's log events.
  - `ExplainView`: `{ key, stepKind, head, createdAt, doc: { version: 1, title, summary, root: Node }, code }` with `Node` = `{ id, label, kind, explain, detail?, refs?, children?, flow?: { from, to, label? }[] }`.
- New pure `toTimeline(events, step, run, now)` in `src/inbox.ts` builds four phases from the step events: **Triage** = `triage`, **Plan** = `spec`, **Build** = `build`, **Review** = `verify` and `review`. Per phase: duration = sum of `wallMs` of its `step.ended` events, plus the open span `now - step.startedAt` when the current step belongs to it and is running; mark = `done` (check mark) when it has ended steps and is not running, `running` when the current step is in it, `failed` when the run failed and its step was the last to run, `skipped` when a later phase ran and it never did (for example Plan on a direct route), `pending` otherwise. Durations use the existing `duration`-style format ("40 s", "11 min", "1.5 h"). Events with an unknown shape are ignored; no usable events and no current step give "timeline unavailable".
- Questions come from `run.questions` (present while the wait kind is `answer`); when absent, from `brief.questions` with their default as the recommended answer. No questions: the section says "No open questions".

### Components (new folder `src/components/`)
Each is its own file, takes plain props (no fetching inside), and has its own test file.
- `StatusChip`: label, count, selected flag, `onSelect`; a toggle button (`aria-pressed`). Selecting a selected chip clears the filter.
- `ItemRow`: title (falls back to the key), state sentence, app badge, relative time (`ago`), selected flag, `onOpen`; a button row, opens on click and Enter.
- `ItemDetailPanel`: the right panel. Header: short title and a two-line clamp of `brief.intent` (or "Description unavailable"). Expandable details (collapsed by default) with named, labelled fields: key, app, status, review tier, pull request link, reason, updated. Then `DiagramView`, `StepTimeline`, the list of `QuestionCard`s, and the accept action when the wait kind is `accept`. A close button and Escape close it.
- `StepTimeline`: the four phases in order, each with its mark (check, spinner dot, cross, dash) and duration; an "unavailable" line when no timeline.
- `QuestionCard`: the question number and text, its answers numbered 1, 2, ... with the recommended one marked "Recommended", and under each answer its exact CLI command with a Copy button. Takes an answers array, so a future multi-answer shape fits.
- `DiagramView`: draws `doc.root.children` as labelled boxes in child order (wrapping into rows) and `doc.root.flow` as arrows with optional labels, in plain inline SVG with all text as React text nodes (no HTML injection). Shows `doc.title` and `doc.summary` above. Clicking a box shows its `explain` text below the drawing. When the state is "none", an invalid document (missing `root` or `version` not 1) or "unavailable", it shows a quiet empty state ("No design diagram yet" / "Design diagram unavailable") and never throws.
- The existing `Copy` and `Cmd` move from `App.tsx` into `src/components/CopyCommand.tsx` and are reused by the old views and the new components.
- `src/components/Inbox.tsx`: the home view: chips row, search box, the three day groups (empty groups hidden; "No items match" when nothing does), and the split view with `ItemDetailPanel` on the right of the list when a row is open. Below 900 px wide the panel stacks under the list.

### CLI commands (read-only)
- One helper module, `src/commands.ts`: `acceptCommand(key)` = `factory accept <KEY>`; `answerCommand(key, n, text)` = `factory answer <KEY> <n> '<text>'`, with the text single-quoted for a POSIX shell (each `'` written as `'\''`). The console never calls a route that changes state; the only requests it makes are the four existing `POST` reads, `POST /v1/status` with a key, and `GET` explain.json.

### Proxy (`server/proxy.ts`)
- Keep `ALLOWED_ACTIONS` as is (it already forwards `POST /v1/status` with a `{key}` body).
- Add exactly one route: `GET /v1/items/<KEY>/explain.json`, with the path matching `^/v1/items/[A-Z][A-Z0-9]*-[0-9]+/explain\.json$`. It is forwarded upstream with `GET`, no body, the bearer token, `accept: application/json`, `redirect: 'error'` and the default 10 s timeout; the upstream status (including 404) and redacted body come back with the fixed JSON content type. Any other method on that path, and any other `/v1` path, still answers 404 without contacting the factory. Update the header comment that says "exactly four".
- `vite.config.ts` needs no change (it already proxies `/v1`).

### Base kit
- Tailwind CSS v4 through `@tailwindcss/vite` (dev dependencies `tailwindcss`, `@tailwindcss/vite`), imported from a new `src/tailwind.css`. Its `@theme` maps Tailwind colours to the existing tokens in `src/styles.css` so light and dark themes keep working.
- shadcn/ui components copied into `src/components/ui/` (only what is used: `button`, `badge`, `input`, `collapsible`, `separator`), with `components.json`, a `cn` helper in `src/lib/utils.ts`, and their runtime dependencies (`class-variance-authority`, `clsx`, `tailwind-merge`, `@radix-ui/react-slot`, `@radix-ui/react-collapsible`, `lucide-react`). The PR body states the reason for each new dependency, as `AGENTS.md` requires.
- Tests that click get `jsdom` and `@testing-library/react` as dev dependencies, enabled per file with the Vitest `jsdom` environment comment.

### Error cases
- Status (list) unreadable: the inbox shows sample items labelled "Sample data", as the old home did.
- Per-item status unreadable: the panel keeps the row's own data and shows "unavailable" in the description, timeline and questions sections; never sample data.
- explain.json 404: empty state, no error. Other failures: "Design diagram unavailable".

## Decisions

- Routes and shapes are those given in answers 1 and 2; no new factory route. The proxy only adds the explain.json `GET`.
- Chip mapping is the one accepted in answer 3, with the precedence above so each item lands in exactly one chip.
- Heartbeat, pipeline count and activity feed leave the home (answer 4); the Metrics tab (GH-94) carries them later.
- Timeline phases: the brief names four phases, the factory runs five step kinds (answer 2); verify and review both count as Review, spec as Plan. Reason: keeps the brief's four labels while using real step data.
- Chip counts are taken over the search-filtered list. Reason: then the counts always "match the listed items".
- Day groups use the item's `updatedAt` in the browser's local time zone. Reason: the brief says "according to their time", and `updatedAt` is the only time the list has.
- The view id becomes `inbox`; `#overview` still resolves to it. Reason: keep old bookmarks working.
- Existing hand-written CSS stays unlayered, so it keeps priority over Tailwind's layered base styles and the other five views look as before.
- The Work view's `Drawer` stays as it is in this part. Reason: parts 2 to 4 rework the other views with these components; the brief's criterion is about the home.
- **Assumption:** the answer command format `factory answer <KEY> <n> '<text>'` is not visible in this checkout (only `factory answer <KEY>` and `factory accept <KEY>` appear). It lives in one helper so a reviewer can correct it in one place.
- **Assumption:** each question carries one recommended answer (answer 2), so a question shows one numbered answer, marked Recommended. `QuestionCard` accepts a list so more answers need no component change.
- **Assumption:** the exact field names of a log event (event name and timestamp) are not given beyond "step.started / step.ended rows with kind and wallMs". The parser reads those named fields and ignores anything it does not recognise; a reviewer should check it against the factory's event rows.

## Out of scope

- Any action that changes state (accept, answer, merge, kill, request, pause): commands are shown, never run.
- Reworking the Work, Runs, Needs you, Configuration and Health views or the Work drawer (parts 2 to 4).
- The Metrics tab, heartbeat and stats (GH-94).
- New factory API routes or fields; diagram code refs and `code[]` display; nested diagram levels beyond `root.children`.
- Remembering the open item in the URL.

## Acceptance criteria

- The console home shows the inbox in place of the old Overview, and no raw key=value dump appears anywhere on it.
- The status chips show Waiting on you, Active, Blocked, Failed and Complete with counts that match the listed items. Selecting a chip filters the list to that status.
- Typing in the search box narrows the list to matching items. Items appear under Today, This week or Older according to their time.
- Each row shows a title, a one-line state sentence, an app badge and a relative time. Clicking a row opens the right-side detail panel next to the list.
- When an item has explain.json, the detail panel renders its diagram. When it does not, the panel shows an empty state with no error.
- The detail panel shows a Triage, Plan, Build, Review timeline with durations and completion marks, and lists the open questions with numbered answers and the recommended one marked.
- Each answer and the accept action show the exact CLI command and a Copy button that copies it. The console sends no request that changes anything.
- The proxy allowlist gains only the read-only per-item status and explain.json routes. Other routes not on the allowlist are still rejected, and a test checks this.
- ItemRow, StatusChip, ItemDetailPanel, StepTimeline, QuestionCard and DiagramView exist as separate reusable components, each with at least one test.

## Tests

`pnpm test`, `pnpm lint` and `pnpm build` stay green.

1. Home: render `Console` with view `inbox` (and with `overview`) from live and from sample data; assert the chips, search box and day headings are present, and that the markup has no `dl.kv`, no heartbeat, pipeline or activity panel, and no `name=value` text.
2. Chips: unit tests of `chipOf` for every state and wait kind, paused and not, and that `chipCounts` sums to the list length; a jsdom test clicks a chip, checks only that chip's rows remain, clicks again and all return.
3. Search and groups: unit tests of `matches` and of `dayGroup` at the edges (start of today, 6 and 8 days ago, missing time); a jsdom test types in the search box and checks the remaining rows and their group headings.
4. Rows and panel: `ItemRow` test for title, sentence, app badge and relative time; `stateSentence` unit tests; an `Inbox` jsdom test clicks a row and finds the panel beside the list, and Escape closes it.
5. Diagram: `DiagramView` renders one box per `root.children` entry and one arrow per `flow` entry; with "none", an invalid doc and "unavailable" it renders the empty state without throwing. `fetchExplain` maps 200, 404 and 500 with a stub fetch.
6. Timeline and questions: `toTimeline` unit tests (direct route with Plan skipped, running Build with an open span, failed Review, no events = unavailable); `StepTimeline` renders the four labels, durations and marks; `QuestionCard` renders numbered answers with one marked Recommended.
7. Commands and no writes: `answerCommand` and `acceptCommand` unit tests, including a text with a single quote; a jsdom test clicks Copy with a stubbed `navigator.clipboard.writeText` and checks the exact command; a loading test records every request the inbox and an opened panel make and asserts they are only the four `POST` reads, `POST /v1/status` with a key, and `GET /v1/items/<KEY>/explain.json`.
8. Proxy: `server/proxy.test.ts` forwards `GET /v1/items/GH-92/explain.json` upstream with `GET` and the bearer token and returns its 404 as 404; `POST /v1/status` with `{"key":"GH-92"}` reaches upstream with that body; `POST` or `PUT` to the explain path, `GET /v1/status`, `/v1/items/gh-92/explain.json`, `/v1/items/GH-92/brief.json`, `/v1/items/GH-92/explain.json/x`, `/v1/items/GH-92%2F..%2Fx/explain.json` and `POST /v1/accept` all answer 404 and never call upstream; the token never appears in the explain response.
9. Components: one test file each for `ItemRow`, `StatusChip`, `ItemDetailPanel`, `StepTimeline`, `QuestionCard` and `DiagramView` in `src/components/`.

## Risks

- Proxy security (`server/proxy.ts`): the new route is the first `GET` forward and the first path with a parameter. Review the regex anchoring, that only `GET` forwards, and that upstream is called with `GET` and no browser headers.
- Guessed shapes: the event row fields and the answer command format are assumptions (see Decisions); a wrong guess shows "timeline unavailable" or a wrong command, not a crash. Check both against the factory.
- Tailwind's base styles could change the look of the five untouched views; check them in light and dark themes.
- New runtime dependencies (shadcn's Radix, cva, clsx, tailwind-merge, lucide) grow the bundle; keep only the pieces used.
- Polling the open item every 15 s adds one request per interval; it must stop when the panel closes (abort on unmount).
- The diagram renders text from explain.json, which agents write: it must stay text nodes in SVG, never raw HTML.
