# Replace the console Overview with a read-only Inbox home and detail panel

The console home becomes an inbox: status chips, search, day groups and a split-view detail panel with diagram, timeline and questions, all read-only, built from reusable components on Tailwind and shadcn/ui.

## Goal

Owners open the console to find out what needs them. Today the home (Overview) shows heartbeat tiles, a pipeline count and a raw event feed, and the item drawer shows raw key=value facts. This change replaces the home with an inbox modelled on an agent-runs inbox: chips with counts (Waiting on you, Active, Blocked, Failed, Complete), a search box, items grouped by Today, This week and Older, and a detail panel on the right with a short description, expandable details, the item's design diagram, a step timeline and the open questions. Every action stays a CLI command to copy. This is part 1 of 4: parts 2 to 4 reuse the components it adds (ItemRow, StatusChip, ItemDetailPanel, StepTimeline, QuestionCard, DiagramView).

## Today

- `src/App.tsx`: one file holds the shell, six hash-routed views (`#overview` is the default) and the item `Drawer`. `Overview` shows heartbeat KPIs, a pipeline row by state, three "Needs you" rows and an event feed. The `Drawer` (opened from Work only) shows a `dl.kv` of raw facts and a `Cmd` with Copy.
- `src/live.ts`: reads POST `/v1/status`, `/v1/needs-you`, `/v1/config`, `/v1/digest` with body `{}` on timers and maps them (`toItem`, `ago`, `duration`, ...). Falls back to `SAMPLE` (labelled "Sample data") when status fails.
- `src/api.ts`: response types mirrored from `@asf/api`. `StatusItem` has `key, app, state, reason, title, runState, waitKind, tier, prNumber, prUrl, updatedAt, ...`. No per-item or explain types.
- `server/proxy.ts`: forwards only POST to `ALLOWED_ACTIONS` (the four paths above), always upstream as POST with the body as sent; every other `/v1` path or method gets 404. The browser never sees the token.
- `src/styles.css`: hand-written design tokens (light/dark) and all styles. No Tailwind, no component kit. Runtime dependencies are only react and react-dom.
- Tests (`src/*.test.ts`, `server/*.test.ts`) render with `renderToStaticMarkup`; there is no DOM test environment.

## Change

### Home view
- The `overview` view is replaced by `inbox`, labelled "Inbox" in the rail, and is the default. `#overview` still opens the inbox so old links work. The `Overview` component, its heartbeat, pipeline and event-feed panels are removed from the home. Other views (Work, Runs, Needs you, Configuration, Health) stay as they are.
- Layout: a header (title "Inbox", one-line lede), a row of `StatusChip`s, a search `Input`, then the list. With an item selected the page becomes a split view: list on the left, `ItemDetailPanel` on the right (stacked on narrow screens). Escape or a close button closes the panel.
- List data comes from the existing `/v1/status` items (`d.items`), so the inbox needs no new list route. In sample mode it shows sample items and the "Sample data" label as today.

### Status mapping (answer 4)
A pure function `inboxStatus(item)` in a new `src/inbox.ts` picks one chip, checked in this order:
1. Failed: item state `failed` (or run state `failed`).
2. Complete: item state `merged` or `cancelled`.
3. Waiting on you: wait kind `answer`, `accept` or `review`, or item state `in_review` with no other wait kind.
4. Blocked: wait kind `ci` or `level`, or the item's run state is `paused`.
5. Active: everything else (`created`, `triaged`, `queued`, `running`).

`stateSentence(item)` gives the row's one-line sentence:

| Case | Sentence |
| --- | --- |
| wait `answer` | A question needs your answer |
| wait `accept` | A brief is ready for you to accept |
| wait `review` / `in_review` | In review: PR #N (or "In review" without a PR) |
| wait `ci` | Waiting for CI checks (+ ": PR #N" when there is one) |
| wait `level` | Needs a higher level to continue |
| run paused | Paused |
| failed | Run failed and needs your attention |
| merged | Merged: PR #N (or "Merged") |
| cancelled | Cancelled |
| created / triaged / queued / running | Waiting for triage / Triaged, waiting to run / Queued to run / Running |

### Chips, search, groups
- Chips show the five statuses with counts, plus "All". Counts are computed over the items that pass the search, so each count equals the rows that chip would list. Selecting a chip filters to it; selecting it again (or All) clears the filter. Chips are toggle buttons with `aria-pressed`.
- Search is case-insensitive substring over key, title, app and state sentence.
- Groups by `updatedAt` in local time: Today (same calendar day), This week (earlier, within the last 7 days), Older (the rest, including a missing or bad time). Empty groups are hidden. Newest first within a group. An empty result shows "No items match".

### Row (`ItemRow`)
Short plain title (item title, else the key; one line, truncated with ellipsis), the state sentence, an app badge (`item.app`) and the relative time (existing `ago`). The whole row is a button; the selected row is marked with `aria-current`.

### Detail panel (`ItemDetailPanel`)
On select, the console reads (answers 1 and 3):
- POST `/v1/status` with body `{"key":"<KEY>"}`: a `kind: "item"` answer with `item`, `brief`, `run`, `step`, `events`. Re-read every 15 s while the panel is open.
- GET `/v1/items/<KEY>/explain.json`, once per open. 404 means the item has none.

The panel shows, top to bottom:
1. Title and a two-line description: the brief's intent clamped to two lines, else the state sentence.
2. Expandable details (shadcn Collapsible, closed by default): human-labelled rows (State, Route, Review tier, Pull request link, Reason, App, Updated, Elapsed). Never raw field names or a key=value dump. Missing values show "unavailable".
3. `DiagramView` (answer 2): when explain.json parses as an ExplainView, shows `doc.title` and `doc.summary`, then `doc.root`'s children as boxes in plain SVG with `flow` edges as arrows (arrows back to earlier boxes drawn on the side). A box with children can be expanded in place to show its own children and flow. Selecting a box shows its `explain` and, when present, `detail`. With 404, a failed read or anything that does not parse, it shows a quiet empty state ("No design diagram for this item yet"), not an error.
4. `StepTimeline` (answer 3): one row per step the item actually ran, in order triage, spec, build, verify, review, labelled Triage, Plan, Build, Verify, Review. Duration comes from the `step.ended` event's `wallMs`; a step still running shows a running mark and its time so far from `step.startedAt`. Marks: check for ended ok, cross for failed, spinner for running. With no events: "Timeline unavailable".
5. `QuestionCard`s (answers 3 and 5): for a run waiting on an answer, one card per `run.questions[]` entry `{n, text, recommended}` with numbered answers: 1 is the recommended answer, marked "Recommended", with `factory answer KEY N --recommended`; 2 is "Other (write your own)" with `factory answer KEY N "your answer"`. Above the cards, one "Answer all with recommended" command: `factory answer KEY 1 --recommended 2 --recommended ...`. For a brief waiting on accept, `brief.questions` show with their default marked, plus `factory brief KEY --detail` and the accept command `factory accept KEY`. Each command shows next to a Copy button that writes it to the clipboard.

Panel read failures show "unavailable" per section, never sample data.

### Read-only
The console only ever sends: POST `/v1/status` (body `{}` or `{"key":...}`), POST `/v1/needs-you`, `/v1/config`, `/v1/digest` (body `{}`), and GET `/v1/items/<KEY>/explain.json`. No button calls the API; actions are copied commands.

### Proxy (`server/proxy.ts`)
- POST `/v1/status` stays as is; its body (including `{"key":...}`) is already forwarded unchanged.
- New: GET `/v1/items/<KEY>/explain.json`, only when KEY matches `^[A-Z][A-Z0-9]*-[0-9]+$`, is forwarded upstream as GET with no body, the same bearer token, the 10 s timeout, `redirect: 'error'`, token redaction and fixed headers. The upstream status (including 404) passes through.
- Everything else under `/v1` (other methods on that path, other item paths, bad or encoded keys, unknown routes) still gets 404 without contacting the factory. The header comment, `AGENTS.md`-style docs in the file and `README.md` mention the new route.

### Types and mapping
- `src/api.ts`: add `ItemStatusResponse` (`kind: 'item'`, `item`, `brief`, `run`, `step`, `events`) with the fields named in answer 3, all optional past `kind`, and `ExplainView` / `ExplainDoc` / `ExplainNode` / `ExplainFlow` / `ExplainRef` mirrored from answer 2.
- `src/inbox.ts` (pure, tested): `inboxStatus`, `stateSentence`, `dayGroup`, `filterItems`, `chipCounts`, `toTimeline(events, step, now)`, `toQuestions(run, brief)`, `answerCommand`, `answerAllCommand`, `acceptCommand`, `parseExplain(unknown): ExplainView | null`.
- `src/item-live.ts` (or in `live.ts`): `fetchItemStatus(key)` and `fetchExplain(key)` returning `{state: 'ok'|'missing'|'failed', data}`.
- The `Item` view type in `src/data.ts` gains `app` and `updatedAt` (ISO) so grouping and badges work; sample items get plausible values.

### Components and kit
- Tailwind CSS v4 through `@tailwindcss/vite`, importing only Tailwind's theme and utilities layers (no preflight) so existing views keep their look. shadcn/ui CSS variables are mapped onto the existing tokens in `src/styles.css`, so light and dark themes keep working.
- shadcn/ui source components copied into `src/components/ui/` (Button, Badge, Card, Input, Collapsible, Separator) with `components.json`, `src/lib/utils.ts` (`cn`) and the `@/` alias in `tsconfig.app.json` and `vite.config.ts`.
- Console components in `src/components/inbox/`: `ItemRow.tsx`, `StatusChip.tsx`, `ItemDetailPanel.tsx`, `StepTimeline.tsx`, `QuestionCard.tsx`, `DiagramView.tsx`, plus `CopyCommand.tsx` (command + Copy, moved out of `App.tsx` and reused there) and `Inbox.tsx` (the view). Each takes plain props, holds no fetch logic except `Inbox`/panel container, and is exported for parts 2 to 4.
- New runtime dependencies, each named with its reason in the PR: `tailwindcss` (build), `clsx`, `tailwind-merge`, `class-variance-authority`, `@radix-ui/react-slot`, `@radix-ui/react-collapsible`, `lucide-react` (icons). Dev: `@tailwindcss/vite`, `jsdom`, `@testing-library/react`.

## Decisions

- Routes (answer 1): no new factory routes. Per-item status is POST `/v1/status` with `{key}`; explain is GET `/v1/items/<KEY>/explain.json` with the key pattern given. The proxy gains a GET path only for explain; its upstream call uses GET, since the factory route is GET.
- explain.json shape (answer 2): mirrored as given; anything that fails `parseExplain` (wrong `version`, missing `doc.root`, a node without `id`/`label`, flow ends that are not sibling ids are dropped) shows the empty state.
- Timeline and questions source (answer 3): from the per-item status answer; steps shown are the ones the item ran. The brief's labels (Triage, Plan, Build, Review) are kept, with `spec` shown as Plan and `verify` as an extra Verify row between Build and Review when it ran, because the factory runs it as its own step.
- Assumption (reviewer check): the exact event record shape is not in this repo. The parser reads the event name from `type` (falling back to `event` or `name`) and the step `kind` and `wallMs` from the record or its `data`/`payload` object; unrecognised records are skipped. Fix against `@asf/api` if it differs.
- Chip mapping (answer 4) as given; order of checks Failed, Complete, Waiting on you, Blocked, Active so each item counts once. Assumption: "paused" means the item's run state is `paused`; the factory-wide pause flag does not move every item to Blocked.
- Commands (answer 5) as given; "Other" shows a placeholder text the person replaces.
- Chip counts follow the search, so counts always match the visible list for that chip.
- No preflight: Tailwind's reset would restyle the existing five views; skipping it keeps this change to the home.
- View id becomes `inbox`, with `#overview` kept as an alias.
- Assumption: "remove the raw key=value dumps" applies to the home and the new panel. The Work view's drawer keeps its fact list until a later part reworks Work with these components.
- DOM tests use Vitest's per-file `jsdom` environment with Testing Library, because clicking chips, rows and Copy cannot be checked with static markup alone.

## Out of scope

- Any action that changes state (answer, accept, merge, kill); new factory API routes.
- Reworking Work, Runs, Needs you, Configuration or Health (parts 2 to 4), including the Work drawer.
- Showing `refs` code from explain.json; editing or exporting diagrams.
- Live push updates; the panel polls like the rest of the console.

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

`pnpm test`, `pnpm build` and `pnpm lint` stay green.

1. Home: render `Console` with view `inbox` (and `overview`): the inbox heading, chips and rows appear; no `dl.kv`, `kpis` or `feed` element, and no `key=value`-style text, in the markup. Update `live.test.ts` / `loading.test.ts` that import `Overview`.
2. Chips: `src/inbox.test.ts` covers `inboxStatus` for every state and wait kind in the mapping table; a DOM test clicks a chip and checks the rows shown equal its count.
3. Search and groups: unit tests for `filterItems` and `dayGroup` with a fixed `now` (today, 3 days ago, 30 days ago, bad time); a DOM test types in the search box.
4. Row and panel: `ItemRow` test checks title, sentence, badge and time; a DOM test clicks a row and finds the panel beside the list.
5. Diagram: `DiagramView` renders boxes and arrows for a sample ExplainView and expands a nested box; `parseExplain` returns null for bad input; panel with a stubbed 404 shows the empty state and no error text.
6. Timeline and questions: `toTimeline` from sample `step.started`/`step.ended` events gives labels, durations and marks; `StepTimeline` and `QuestionCard` render them, with the recommended answer marked and numbered 1 and 2.
7. Commands and read-only: `answerCommand`, `answerAllCommand`, `acceptCommand` give the exact strings; a DOM test clicks Copy with a stubbed clipboard and checks the text; a test records every `fetch` while the inbox and panel load and asserts only the allowed reads (methods and paths above) are made.
8. Proxy: `server/proxy.test.ts` checks GET explain with a valid key is forwarded as GET with the bearer token and no body; 404 passes through; POST to explain, lowercase or encoded keys, extra path segments and unknown `/v1` routes get 404 and never call upstream; POST `/v1/status` with `{key}` forwards that body unchanged.
9. Components: one test file per component under `src/components/inbox/`.

## Risks

- Tailwind and shadcn styles could leak into the other views; check the existing views still look the same in light and dark themes (no preflight, tokens mapped).
- Event and per-item status field names are assumed from the answers, not from code in this repo; check `src/api.ts` and the event parser against `@asf/api`.
- Proxy: the new GET path is the only widening of the door. Review the key regex, that the path match is exact on the decoded-free pathname, and that the upstream call cannot be turned into another route.
- New dependencies grow the bundle; they need a reason each in the PR per the repo's conventions.
- The 15 s per-item poll adds one request per open panel; it stops when the panel closes.
