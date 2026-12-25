# AGENTS.md

Instructions for coding agents working in this repository (the factory's runs and your own
`claude` sessions read this file). Keep it short and factual.

## What this app is

Factory Console: a web console for one owner's local agentic software factory (the service at
`http://127.0.0.1:7461`). It shows the factory's setup, state and work in progress: items, runs,
agents, pull requests, configuration and health. See `docs/pitch.md`.

It is read-only with three exceptions, all **on this computer** (the remote address: see below): a person signed in with GitHub (device
sign-in, 8 hours, in server memory) can make the owner's four decisions in the item panel (answer,
accept, adjust and cancel) while the factory's `decisionDoors` holds `console`, and can retry, close
or kill one item, pause or resume the factory, and file a request for an app (run control, at that
person's level, which the factory checks; never `onboard`); and the header's
Sync button asks the factory to read its control repo now (`/v1/config {"refresh": true}`). The
remote (Cloudflare) address is view only, except that with a `decisions` block in `remote.yaml` (off by
default) the factory's owner may sign in with GitHub there, then decide and act.

**It is not:** a way to change anything else (no merge, onboard, undo, replay, takeover, kill of an
app or of everything, or config edit: show the CLI command to copy instead);
hosted on the internet; multi-user; a console for cloud installs.

## Build and test

Node 24, pnpm (CI pins pnpm 11.1.3).

- Install: `pnpm install --frozen-lockfile`
- Lint: `pnpm lint` (oxlint)
- Type-check: `pnpm typecheck` (`tsc -b`: the root tsconfig lists no files, so a plain `tsc --noEmit` checks nothing)
- Build (type-check + bundle): `pnpm build`
- Tests: `pnpm test` (Vitest); keep `pnpm build` and `pnpm lint` green.
- Browser tests: `pnpm test:e2e` (Playwright, Chromium; once: `pnpm exec playwright install chromium`). It builds `dist/`,
  then `e2e/serve.ts` runs the real console server in front of a stub factory (`e2e/stub-factory.ts`, answers from
  `e2e/fixtures.ts`: example data, one row of each needs-you kind, titled and title-less) on 127.0.0.1:5299 (`E2E_PORT`),
  with a made-up read key and no console key. `e2e/overflow.e2e.ts` checks the Inbox, Runs, a run's page, Context,
  Pipeline and Agents at 390, 820, 1024 and 1280 px for horizontal overflow (the helper is `e2e/overflowing.ts`);
  `e2e/pipeline.e2e.ts` draws the core, a 60-stage and a malformed blueprint at 1440 and 390 px (`PIPELINE_SHOTS=<dir>`
  saves screenshots). `e2e/skills.e2e.ts` opens Skills & tools (tree, a skill, the list, the Tools tab, a 500-skill answer)
  at 1440 and 390 px with no console error or overflow. `e2e/agents.e2e.ts` checks the Agents list and three kinds of detail
  at 390 to 1440 px in light and dark, the keyboard path and the Read-only note (`AGENTS_SHOTS=<dir>`). `e2e/settings.e2e.ts` checks
  Factory settings and App settings at 1280 and 390 px in light and dark (served, not served and refused-config cases),
  the Read-only note by keyboard and tap, and the prompt copy (`SETTINGS_SHOTS=<dir>`). `e2e/mocks-deploy.e2e.ts` checks the Inbox pane's
  mock frame (`iframe[sandbox=""]` by URL, its script blocked, Full size and Escape) and the app card's "…" menu and
  Set up deploy dialog (GitHub links only, no secret field) at 1280 and 390 px in light and dark (`MOCKS_SHOTS=<dir>`). `e2e/request.e2e.ts` checks the
  New request box and Pause and Resume at 1440 and 390 px: copy only with acting off (the served default), and signed in
  with `page.route` standing in for `/_console/session`, `/_console/whoami` and `/_console/act` (`REQUEST_SHOTS=<dir>`).
  `e2e/ship.e2e.ts` checks the deploy line on a merged item in its six states, "Your design" in the pane, and attaching a
  design in the New request box (sandboxed preview, no outside load, a script refused, every rule a page breaks shown at once) at 1280 and 390 px in light and
  dark (`SHIP_SHOTS=<dir>`). `e2e/signin.e2e.ts` checks the GitHub sign-in UI at 1280 and 390 px in light and dark: "Sign in
  with GitHub" (the page goes to GitHub's authorize page, stood in for), the account menu with Your access and Sign out, the
  sign-in-ended banner (`SIGNIN_SHOTS=<dir>`). `e2e/review.e2e.ts` checks the Inbox review card at 1280 and 390 px in the
  rv mock's ten states (ready, signin, approve, approved, recorded, note, changes, moved, nowrite, self) and signed out:
  `page.route` stands in for the session, whoami, `/v1/review/card`, `/_console/review/start` and `/submit`, and GitHub's
  authorize page, which sends the browser straight back (`RV_SHOTS=<dir>` saves `rv-built-<state>-<width>.png`).
  `e2e/security.e2e.ts` checks Security & access (`#app/<name>/security`) in its
  four states (switch off through the stub; on, GitHub not answering and a reader who is not the control repo's admin with
  `page.route`) at 1280 and 390 px, and the signed-out and no-role answers (`SECURITY_SHOTS=<dir>`). Test files are
  `e2e/*.e2e.ts`, so Vitest never collects them; CI runs them
  in the `e2e` job.
- Run: `pnpm start` builds, then serves the app and the `/v1` proxy on the first free port from
  `127.0.0.1:5174` to `5199` and prints the URL it chose.
- Dev: `pnpm dev:proxy` (proxy on `127.0.0.1:5175`) and `pnpm dev` (Vite on `127.0.0.1:5174`,
  proxies `/v1` and `/_console.json` to 5175).

## One console per factory

Each console talks to one factory. Settings, flag over env var over default:

| Setting | Flag | Env var | Default |
| --- | --- | --- | --- |
| Factory API URL (loopback only) | `--api-url` | `ASF_API_URL` | `http://127.0.0.1:7461` |
| Console key file (decisions, run control, reads) | `--console-token-file` | `ASF_API_CONSOLE_TOKEN_FILE` | `~/.config/asf/api-token-console` |
| Read key file (another console-door key, rarely) | `--token-file` | `ASF_API_TOKEN_FILE` | the console key file |
| Sign-in App client secret file (GitHub web sign-in; 0600) | `--signin-secret-file` | `ASF_CONSOLE_SIGNIN_SECRET_FILE` | `~/.config/asf/signin-client-secret` |
| Review App client secret file (approve and request changes as GitHub reviews; 0600; its state is shown on Security & access) | `--review-secret-file` | `ASF_CONSOLE_REVIEW_SECRET_FILE` | `~/.config/asf/review-client-secret` |
| Console port | `--port` | | first free of 5174-5199 |

- No sign-in secret file: the device sign-in only, exactly as before. With one (0600, owned by you), the console at
  `http://127.0.0.1:<port>` also offers GitHub's web sign-in (`server/signin-web.ts`, docs/security.md). An unsafe
  file is ignored with one log line naming the path.
- An API URL that is not on loopback (127.0.0.0/8, `::1`, `localhost`) stops the console at start.
- No `--port`: tries 5174, then 5175, ... up to 5199. An explicit `--port` that is busy exits 1
  with a one-line message. `--port 0` takes any free port.
- Second factory: `ASF_API_URL=http://127.0.0.1:7471 ASF_API_CONSOLE_TOKEN_FILE=~/.config/asf-b/api-token-console pnpm serve`
  (or `node server/main.ts --api-url ... --console-token-file ...`).
- The console never holds the CLI's `api-token` (it acts as the owner). `server/read-key.ts` refuses it by file name at
  start (any letter case) and, before anything is sent with the read key or the console key, any key the factory's
  `/v1/whoami` says names a person (`gateKeys` wraps the server's fetch in `server/main.ts`).
- The header's health pill (`src/components/shell/HealthPill.tsx`) opens the factory's control repo (`controlRepo` from
  `/v1/config`), the console's own address and the API port, so two consoles can't be confused; the This factory panel
  shows the port too. The proxy serves the port at GET `/_console.json`.

## Factory API shapes: never guess

The factory's `/v1` answers are defined in `@asf/api`, which is in another repo. Their JSON Schemas are vendored in `docs/api/v1-schemas.json`, and `docs/api/README.md` lists the shapes that are easy to get wrong. Read a field only if it is there. Test fixtures must use these real shapes, never invented ones. A field the factory does not send shows as "unavailable"; it is never filled with sample data.

## Layout

- `src/App.tsx`: the shell (sidebar, header strip) and the views. `src/nav.ts`: hash routing in two scopes.
  All apps: `#apps` (Home, the All apps page), `#inbox` (Home view, the cross-app Requests page), `#dashboard` (the
  Dashboard, `src/components/dashboard/Dashboard.tsx`), `#runs`; Factory settings `#settings` lists `#agents`, `#machines`, `#context`,
  `#health`, `#config`. One app: `#app/<name>/<section>` (`inbox`, `runs`, `dashboard`, `context`, `skills`, `pipeline`, `machines`,
  `agents`, `settings`, `security`), with `/<KEY>` on Inbox and Runs. Old hashes are rewritten with `replaceState`
  (`canonicalHash`): `#home`, `#requests`, `#overview`, `#work`, `#needs` to `#inbox`, `#results` and `#metrics` to
  `#dashboard`, `#apps/<name>` to `#app/<name>/inbox`. No hash opens All apps; unknown hashes open the Inbox.
- The sidebar (`src/components/shell/`): `Sidebar.tsx` (dark in both themes, its own `--sb-*` tokens; collapsed to a
  72px icon rail with tooltips, kept in localStorage by `src/rail.ts`; a drawer below 1024 px), `ScopeSwitcher.tsx`
  (shadcn Popover, `src/components/ui/popover.tsx`, portalled over the page), `ThemeButton.tsx` (light or dark, through
  `src/theme.ts`) and `NewRequestDialog.tsx` (signed in here: Send request files `{app, text}` through
  `/_console/act`, shows the factory's key or its refusal as sent, and is refused while paused; everyone else, and
  "Or send it from your coding agent", gets the texts to copy from `src/apps/request.ts`; signed in, "Attach a design
  (HTML)" (`DesignPicker.tsx`, rules in `src/apps/design.ts`) previews one HTML file in a sandbox and sends it as
  `design`, then reads the new item's visuals to say whether the factory kept it). `src/apps/scope.ts` filters the reads to one app; `src/apps/useSync.ts` is the header's Sync and its toast.
- The header is one row: the screen and its scope, the health pill ("Healthy · N need you · F failed · M running", no failed part at 0; pressed, it shows
  the link and its age, read-only or signed in, local mode, owner, control repo, console address, API port and versions;
  texts in `src/shell.ts`), Sync, Pause (Resume while paused; `src/components/shell/PauseControl.tsx`, a confirm with the
  command, sending `{}` through `/_console/act`; the paused banner has the same Resume) and New request. On a narrow header the pill's text gives way before the app name,
  Sync, Pause and New request show only their icons, and at 760 px and below it takes two rows (the crumbs, then the rest). Local mode also shows in the This factory panel on every screen, with
  the slot count (`/v1/slots`, read every 60 s off the Machines screen) and, signed in here, the person from whoami.
- All apps (`src/components/AppsHome.tsx`): one card per app (`src/components/apps/AppCard.tsx`), as a grid or a graph of
  the context apps share (`AppsBoard.tsx`, FLIP with the Web Animations API, none with reduced motion), and the add-an-app
  dialog (`AddAppDialog.tsx`, at `#apps/add`). A card opens its app at `#app/<name>/inbox`. The pure model is
  `src/apps/model.ts` (`toApps` from status, needs-you and config; `display.color` and `related` of a config app are
  optional), its test data `src/apps/fixtures.ts`; Sync is `src/apps/sync.ts`, its button is in the header.
  `src/components/AsfLogo.tsx`: the A.S.F monogram.
- Requests (`src/components/Inbox.tsx`, rows in `RequestRow.tsx`) has three sections: Needs you (the needs-you rows, and
  requests whose `plain.who` is a person), Working and Live (`status.merged`). `toRequests` in `src/inbox.ts` puts every
  request in one of them; a request with two needs-you rows has a line for each. The sentence (`plain.text`, else the
  hand-over's reason) and the percentage are the factory's, shown as sent: never write one here. A merged request with `takenBackBy` says "Taken back", with no percentage and a link to the
  request that did it. Any row opens the shared
  `ItemDetailPanel` with its exact command to copy.
  `src/components/Home.fields.test.tsx` maps every field of the old Work and Needs you views to its place.
- `src/components/Machines.tsx` (parts in `src/components/machines/`): the Machines screen of the approved mock, the
  same factory-wide screen at `#machines` and `#app/<name>/machines`, one machine's detail at `…/machines/<id>`
  (`machineOfHash`/`machineHash` in `src/nav.ts`). View only: cards for Workspaces (the slots' VMs) and CI runners
  (ci-local's VMs), the apps' CI checks under them, and a detail with Overview, Toolchains, Connectivity and Security.
  It joins POST `/v1/machines` (limactl; types in `src/machinesApi.ts`, the fixtures checked against `docs/api/v1-schemas.json`
  in `src/api.test.ts`) to `/v1/slots`, `/v1/vm/toolchains`, status and config in `src/machinesModel.ts`; a 404 of
  machines (older factory) or slots (one slot) is `data: null` (`readOptional` in `src/live.ts`), and every fact stays
  visible without the machines read. `src/fixtures/v1-machines.ts`: example answers.
- `src/components/Context.tsx`: the Context screen; the shared read helpers and the toolchain comparison are in
  `src/machines.ts`. `src/components/Panel.tsx`: the shared `Card`, `Status`, `StatusRow` and `NotReported` parts.
  Context has two scopes. Factory settings `#context` (`Context`): the accept-rule suggestions and explain diagrams
  across apps, and a line pointing to an app. An app's `#app/<name>/context` (`AppContext`): the context files browser
  of the Context mock (`src/components/context/`: `ContextBrowser` (All/Short/Medium/Long tabs with counts on the bui
  `segmented-control`, search over names and text sent as `q` after 250 ms, Tree or List; tab, view and sort kept in
  localStorage, the open file not), `FileTree`, `FileList` (Name with the search's snippet, Where, Date modified or
  added), `FileView` (meta from served fields only, a GitHub link at the file's commit, a text-only Markdown reader),
  `useContextFiles.ts` (the list every 60 s and on each search; the open file) and `context.css`). Its pure rules are
  `src/contextFiles.ts` (tree, sorts, dates, meta, Markdown), its fixtures `src/fixtures/v1-context.ts`. Short memory is
  the run's build and fix reports, Medium `context/recent/`, Long `AGENTS.md` and `context/` with the control repo's
  files in a Shared folder last. The only mark is a red dot for a file past its review date (`overdue`). The footer
  opens the app's accept-rule suggestions in a dialog (hidden when they are off) and says who merges context changes
  when `/v1/config` carries `context.autoMerge`. A factory without the two actions shows "This factory doesn't serve
  context files yet." At 760 px and below the open file replaces the tree or list, with a Back button.
- `src/components/skills/`: an app's `#app/<name>/skills` (`AppSkills`, "Skills & tools", wrench icon, under Context), the
  approved Skills & tools mock, read-only: Skills or Tools and the read-only pill; Skills has tabs All / This factory / one
  per pack in the answer, a search over names and text (in the page, the whole catalogue is one read), Tree (This factory
  `.factory/skills`, then Packs → pack → Worker kits and skills, with the pin) or List (Name, Source, Used by), and the
  open skill (path, source, pin, size, Open in GitHub, the description, "Not loaded: no app lists it" / "Available, not
  attached" / the factory's problem, the used-by chips, the body through the Context screen's `Markdown`). Tools: In runs
  (the workers that get each) and For your agents (the MCP door), with Allowed / "Not allowed by ceilings.tools" only for
  a tool `ceilings.tools` gates (`allowed` null: no label). A size the factory does not know (`bytes` null) is left out,
  a pack with no pin says "not pinned", and a cut list (`skillsTruncated`) says "Only the first N skills are listed". Used-by, pins and links come only from the answer, never from names. It reuses `context.css` and the
  `cx-*` classes (one pane at 760 px and below, with "‹ Back"). Read: POST `/v1/skills` `{app}` (`readSkills` in
  `src/live.ts`, `useSkills`), types in `src/skillsApi.ts`, pure rules in `src/skills.ts` (`toCatalogue` reads the answer
  defensively), fixture `src/fixtures/v1-skills.ts` (invented example).
- `src/components/pipeline/`: an app's `#app/<name>/pipeline` (`AppPipeline`, lazy-loaded with its libraries), the
  approved Pipeline mock: the blueprint as a diagram (`@xyflow/react`, laid out by `elkjs`: layered, down, one flat
  graph, model order; group boxes drawn around their members after layout; edges from ELK's orthogonal routes with
  rounded corners), Diagram or Diagram + YAML, group toggles, the selected stage's panel (centred beside it, its
  outgoing edges labelled) and the YAML linked both ways. Read once and every 60 s from POST `/v1/pipeline {app}`
  (`readPipeline` in `src/live.ts`, `usePipeline.ts`). Its types are hand-written in `src/pipelineApi.ts` until
  `docs/api/v1-schemas.json` carries the action. It draws any OFS blueprint: `toPipeline` (`src/pipeline.ts`) reads
  the answer defensively, the three groups are only a presentation of the core pack's ids, every other stage is in
  "Other stages" (shown), and an edge to a stage that does not exist goes to an "unknown: <id>" marker. Stats come
  only from the read; a stage without them says "not counted separately", or "counted with <stage>" when another
  stage's `includes` names it (that stage's panel says what it includes), never a number. A wait (the read's `wait`,
  else inferred: no steps, no outcomes, no median, runs here) says "N waiting". `firstLine` numbers the YAML pane (the
  stage `lines` are file lines) and `stagesTruncated` adds a note. A 503 `unavailable` (no blueprint readable, or no
  step counts) and the not-found of an unknown app each have their own empty state. Stage ids may be any name
  (`constructor`, `__proto__`): id-keyed objects have no prototype and are read through `statsOf`/`Object.hasOwn`,
  edge ids are `JSON.stringify([from, to])`, and the screen sits in a `ScreenBoundary`. Stage nodes are buttons
  (Enter/Space opens the panel, its heading takes focus, Escape returns to the node). `src/pipelineLayout.ts` is the
  ELK layout, run in a web worker it makes itself (a worker error or timeout settles every pending layout in the page at once); a group box that would take in
  another shown group's stage is left out and its stages are tagged instead. `src/fixtures/v1-pipeline.ts` is a
  example blueprint in the core pipeline's shape, with illustrative wording and counts, and `src/fixtures/v1-pipeline-cases.ts` the
  blueprints of every shape the layout and e2e tests draw. At 900 px of screen and below the YAML is hidden and the
  panel is a sheet.
- `src/components/agents/`: an app's `#app/<name>/agents[/<id>]` (`AppAgents`, lazy-loaded, in a `ScreenBoundary`), the
  approved Agents mock: the factory's agents as workers, every fact from code, nothing editable. Read once, every 60 s
  and when the status poll's live step changes, from POST `/v1/agents {app}` (`readAgents` in `src/live.ts`,
  `useAgents.ts`); `src/agentsApi.ts` mirrors the factory's agents contract, vendored in `docs/api/v1-schemas.json`, and
  `src/api.test.ts` checks the fixture against it. `toAgents` (`src/agents.ts`) reads the answer defensively: a field
  it cannot read is "not reported", never a default; where the contract's null is a fact (no model step, publishes
  nothing, no sandbox configured) a missing field is `undefined`. It holds the pure rules (groups by kind, counts, the
  "What you never do" band found in the charter by the console, gate labels, handoffs, stats, turns, live line). The
  list groups With a charter (◆), Composed (◇), Kind not reported, and the No model rail (▫); each card is one link.
  The curator's fixed line is the console's own copy, keyed on its agentRef `core:context-review`. The detail
  (`AgentDetail.tsx`): hero, handoff flow (agent nodes are links), the Made of stack ending in the Runs as bar, the
  charter with Read | Source, and the side column. The detail id is `agentOfHash`/`agentHash` in `src/nav.ts`; on open
  its heading takes focus and Back returns focus to the card. Charter text renders through `MdBlocks`
  (`context/FileView.tsx`), text nodes only. `src/components/ReadOnlyNote.tsx` is the shared Read-only pill (copy as
  children). `src/fixtures/v1-agents.ts` holds invented agents (no pack text).
- `src/components/settings/`: Factory settings (`#settings`, `FactorySettings`) and App settings (`#app/<name>/settings`,
  `AppSettings`), the approved Settings mock, read-only, each in a `ScreenBoundary`. Every value links to its `.factory/`
  file at the applied commit (file level; `linksOf` in `src/settings.ts` builds a link only from a valid control repo and
  a full sha); one "Copy a prompt for your agent" button and the shared `ReadOnlyNote`. Facts come only from `/v1/config`,
  `/v1/status` (pause, `dailyRuns`) and POST `/v1/operations` (`readOperations` in `src/live.ts`, `useOperations`, every
  60 s while shown; types in `src/settingsApi.ts`): pause, the cap and whether code sets it, restart-needed and drift.
  A factory that does not serve operations (legacy tree: 404 "no such action") shows those rows as "Not reported".
  Pause says it is set with `factory pause` / `resume`, with no file link. "Set elsewhere" lists the `SETTINGS` screens
  (`src/nav.ts`); Apps links each app's settings. Pure rules: `src/settings.ts`; fixtures: `src/fixtures/v1-operations.ts`
  (invented, checked against the schema in `src/api.test.ts`). Security & access is `settings/SecurityAccess.tsx`.
- `src/components/`: the one component set. The Requests page and its parts (`RequestRow`, `ItemRow`, `StatusChip` (filter chip
  with a count), `ItemDetailPanel`, `StepTimeline`, `QuestionCard`, `DiagramView`, `CopyCommand`), each with its
  own test, plus `StatePill` (a state word as a pill) and `OriginTag` ("by you" or "by agent"). `src/components/ui/`
  holds the shadcn/ui pieces (Tailwind v4, `src/tailwind.css`, no preflight). Pure rules: `src/inbox.ts`;
  CLI commands shown to copy: `src/commands.ts`; the open item's reads: `src/useItemDetail.ts`.
- `src/AgentsRunsViews.tsx`: Agents and Runs screens; the detail is `ItemDetailPanel`. Agents rows are `ItemRow`;
  `src/runs.ts` maps /v1 status and config onto them. Runs is the table of the Runs mock
  (`src/components/runs/RunsTable.tsx`, `runs.css`): open runs from `status.items` with a run, finished requests from
  `history` (all five states, Load older), `status.merged` standing in while history is unread or missing;
  `src/runsTable.ts` builds the rows, filters and sort. History rows carry no run field, so a finished request that
  never ran still shows; one status lists with no run, or in an unknown state, is left out. A column the factory does
  not fill for a row shows "—" (history has no origin, spend or step). A Runs link to a key not in the list (known only
  once history has answered) leaves the URL and says so, never a silent drop. At 720 px and below each row stacks (the
  request, then the other columns under it), and the hidden header's sort and State, App and By filters move to a
  Sort select and filter chips above the rows.
- `src/fixtures/v1-live.ts`: live `/v1` captures (status, config, needs-you), typed with `satisfies`; tests
  build on them, never on invented shapes. `src/fixtures.ts`: item-status and explain fixtures for the Inbox.
  `src/fixtures/v1-digest.ts`: weekly digest answers (made-up values, the schema's shapes; `api.test.ts` checks them);
  `digestWeek` has none of the dashboard fields, `withFields`/`fieldsWeek` add them.
- `src/dashboard.ts`: the Dashboard's pure card models (`specs/dashboard/prd.md`): the weeks period (4, 12 or 26, newest
  first, read through `createDigestCache`), D and S cards, quiet-week points, the delta rule, null with a reason, the
  "all apps" flag, and the N cards from the digest's dashboard fields (`window.mergedInWeek`, `ended`, `takenBack`,
  `spend`, `steps`, `failedRuns`: the strict week, by app; all apps read the `app: null` steps rows). An N card whose
  field no answered week carries is a slot that says "not reported by this factory". An N sum hides its delta badge
  when its two halves reported different numbers of weeks; spend by app compares the apps, so it says "all apps".
- `src/components/dashboard/`: the Dashboard screen (`Dashboard.tsx`: pill tabs and the period on the Inbox's bui
  `segmented-control`, the app picker on the shared Popover, whose entries only change the hash; skeletons on
  `loading-state`; the Observability card at the bottom of Overview; the Planned strip), the hand-SVG charts, and
  `cards.ts`, which maps the card models onto the charts' props. App.tsx reads the period (`usePeriodDigests`) and
  holds the tab, so picking an app keeps it. The old Results page is gone; `src/metrics.ts` keeps the helpers it shared
  (ISO weeks, `rangeReadsOn`, `offlineRange`, `WeekResult`, `safeOrigin`, `exportSummary`, the Observability model).
- `src/data.ts`: view types and **sample data** (tests and the sample modes only; the console never shows it in place of live data).
- `src/api.ts`: `/v1` response types mirrored from `@asf/api`; `src/live.ts`: read status, needs-you and config every 15 s, each on its own,
  and map them onto the views. Only the Dashboard reads `/v1/digest`, one week at a time (`createDigestCache`), and it
  re-reads the current week every 60 s. A read with no answer in 12 s (needs-you and digest 32 s) fails. A failed read keeps the last real data,
  marked out of date with its age: a failed status, needs-you or config read marks the page (the digest does not), a failed
  Machines or Context read (`src/useScreenReads.ts`, 12 s too) marks its card; offline only after 3 failed status reads in a row or 60 s with no good read. Before any good read
  the page says the factory can't be reached.
- `server/`: the local proxy (node:http, no dependency). Forwards only POST `/v1/status`,
  `/v1/needs-you`, `/v1/history`, `/v1/config`, `/v1/digest`, `/v1/slots`, `/v1/vm/toolchains`, `/v1/learn/suggestions`,
  `/v1/context/files`, `/v1/context/file`, `/v1/pipeline`, `/v1/skills`, `/v1/machines`, `/v1/agents`, `/v1/operations`,
  `/v1/review/card` and GET `/v1/items/<KEY>/explain.json` to the factory API
  (default `127.0.0.1:7461`), adding the bearer token: the read key, except that a local request's needs-you,
  history and status go with the console key when there is one (the console door shows raised titles), and a local
  signed-in `/v1/review/card` goes with the console key and the person's token (`PERSON_READS`).
  `/v1/whoami`, run control and the review actions are never forwarded from the browser. `server/settings.ts`: flags, env vars, loopback check, port choice.
  `server/guard.ts`: checks on every POST (Host and Origin or Referer must be the console's own, else 403;
  only `application/json`, else 415; strict JSON, else 400) and the session cookie helper. See `docs/security.md`.
  `server/decide.ts`: the local-only `/_console/` routes (session, GitHub device sign-in, sign-out, whoami, act,
  decide, sync), the in-memory sessions, the two gates (sign-in; decisions = sign-in plus the console in
  `decisionDoors`), and the nonce, plan and questions checks before each decision. The `/v1/status` forward drops
  `decisionNonce`. Its tests: `decide.test.ts`, and `inbox.test.ts` for the Inbox routes.
  `server/visuals.ts`: an item's visuals (mocks), GET `/v1/items/<KEY>/visuals` (the list, bodies stripped) and
  `/v1/items/<KEY>/visuals/<name>` (the raw body), on this computer only, with the console key and the person's
  token (never the read key), the response headers set from a fixed list (the visual CSP plus `frame-ancestors 'self'`).
  Its tests: `visuals.test.ts`.
  `server/review-web.ts`: Approve and Request changes as GitHub reviews by the signed-in person, with a one-use token
  of the review App (`/_console/review/start`, `callback`, `finish`, `submit`), local only, on only with the review
  secret file; the token is revoked after every submit. Its tests: `review-web.test.ts`.
- `src/decide.ts`: the browser's calls to `/_console/` (`fetchSession`, whose `decisions` says whether the factory takes
  decisions from the console; `fetchWhoami`; `sendDecision`; `sendAct`), the answer builders, `questionsDigest` (the
  questions an answer was made on) and `DecideContext` (the session, read when `App` starts; without it the panel is
  read-only). `src/components/SignIn.tsx` ("Sign in to decide here"; "Sign in with GitHub" when the session says
  `signIn: "web"`: one click to GitHub's authorize page, checked to be GitHub's, and back) and
  `src/components/DecisionPanel.tsx` (answer, accept, adjust, cancel; cancel needs a reason; an answer carries the
  questions' digest; a 409, or questions changed by a re-read, shows "This changed while you looked") show inside `ItemDetailPanel` only when the
  session says `signed-out` or `signed-in`. On Runs and Agents the panel (no `inbox` prop) reads neither `decisions`
  nor whoami, so with the console door closed its decisions are refused with 403; the Inbox's cards say why first.
- GitHub sign-in UI (plan item 17, the v23 mock): `src/components/shell/AccountMenu.tsx` (the sidebar's account row and
  the header's avatar below 1024 px open Your access and Sign out; Your access lists each app's repo and role; `NoAccess`
  is the page an app shows a signed-in person with no role on its repo, once roles are known), the sign-in-ended banner (`DecideApi.ended`: a sign-in
  that ended without Sign out, also while no tab was open: `SIGNED_IN_KEY` in `src/decide.ts`), and `src/access.ts` (GitHub's five roles and what each console action needs: write to
  decide or run control, triage to request, maintain on the control repo to pause). **Roles are dark today**: the
  factory's whoami sends no roles, so `Viewer.access` is never set, Your access says "unavailable", and neither the
  no-access page nor "Needs <role> on <repo>" shows until the factory serves them. Every item gate checks the item's
  own app repo: `cardsRepo` (ActionCard.tsx) feeds both the cards' `ItemRepoContext` and the pane's `decidesHere`, and
  `bulkActions` checks each selected request's repo. A failed Sign out shows in the account menu and on the no-access page.
- Who can do what in the Inbox: `src/viewer.ts` (`toViewer` from the session, `/_console/whoami` and the remote flag;
  `why(action, viewer)` is the PRD §4.6 table, tested row by row) and `src/useWhoami.ts` (whoami on session change,
  after each action and every 60 s, never on the 15 s tick; 5 s after an answer that could not be read, three times at most;
  an answer of signed out while the session says signed in reads the session again, on every page). A disallowed action is the reason line plus the command
  to copy, never a disabled button with no word.
- The Inbox pane (`ItemDetailPanel` with its `inbox` prop): the action cards after the steps, then
  `src/components/inbox/EventTimeline.tsx` (`toEventRows` in `src/inbox.ts`). One card per needs-you row, by kind, in
  `src/components/inbox/ActionCard.tsx` (its pure rules in `cards.ts`), on the Beautiful UI items `approval-card`,
  `approval-expired`, `agent-ask`, `chat-composer` and `thinking-state` (`src/components/bui/`).
  A run pull request (no conflict) reads the factory's `reviewCard {key}` (`useReviewCard.ts`); with a review App named
  it is the review card (`ReviewCard.tsx`, the rv mock): the line under the verb, Approve and Request changes with
  "Open PR #n", why a button is held back (the factory's `can` rule, the remote line in front) or as whom it is sent, the
  `signin`, `confirm`, `note` (4000, never cut) and `moved` panels, and the history (each review's note as text, and what
  became of one sent from here). One trip to GitHub per review: the ask waits in `sessionStorage` (no token) and the page
  comes back with `?review=back`. Every sentence is mapped from the factory's codes in `src/review.ts` (types in
  `src/reviewApi.ts`, fixtures `src/fixtures/v1-review.ts`); no card, no review App or a conflict keeps the card as it
  was (link and merge command). A review sent from here stays above the item's cards once it leaves the review card.
  `src/components/inbox/RunControl.tsx`: retry, close (a reason picker) and kill ("Stop this run") behind a confirm,
  through `sendAct`; and `CancelControl`, Cancel on a failed run or triage (the same reason picker), sent as the
  brief's cancel decision (`sendDecision`, with the plan from the item's read), gated as that decision. A failed run
  whose pull request merged (`prMerged`) leads with Cancel, Retry as a link; other failed rows lead with Retry. After any action the row stays pending until status, needs-you (`startLive`'s `read`), history
  page 1, the item and whoami are read again. A refusal shows the factory's message unchanged; an unavailable answer
  (503, 502, no answer) shows it with the command. Commands to copy come only from `src/commands.ts`'s strict builders
  (`CMD_KEY`, `CMD_REF`, the reason enum, a GitHub pull request address; else `factory status <KEY>`).
- Inbox selection bar (`src/components/inbox/BulkBar.tsx`, on the Beautiful UI item `selection-actions`): a checkbox
  beside each live row's title (not for remote, signed-out or commands-only viewers), 20 at most. `bulkActions` in
  `src/inbox.ts` offers only Retry, Close (one reason for all) and Stop, only when every row takes it, gated by `why`;
  else one line says why. Each asks first, listing the keys, then sends one `/_console/act` at a time ("3 of 5 done")
  and ends "4 done, 1 refused"; refused rows stay selected with the factory's message. While it sends, the bar stays
  and Catch up waits.
- Catch up deck (`src/components/inbox/Deck.tsx`, a toggle on Needs you, not for remote viewers): snapshots
  `deckEntries` (Needs you without budget lines, and Failed; one entry per request) and shows the pane's action cards
  one at a time. Later (←, a left swipe, or opening a pull request) skips for this deck only, Undo takes back a Later;
  → and a right swipe only open the card's own step (`primaryAction`: the typed key, the answer boxes, the reason or
  the confirm), never send. Decision cards read `status {key}` for the current card and the next one only.
  Rows that leave the groups count as handled; the end card says "All caught up" with the counts.
- Inbox keys, with focus in the list and no modifier: j/k move between rows, Enter opens, x selects. Escape closes the
  confirm or key step (in the deck, an open confirm on the card wherever focus is; in the list, the bar's confirm),
  then the pane, then the deck. Closing the deck hands focus back to the list.
- `src/styles.css`: design tokens (light and dark, plus the sidebar's `--sb-*`, the same in both) and all styles. Reuse the tokens.
- `vite.config.ts`: dev server on `127.0.0.1:5174` only.

## Conventions

- Read-only, except:
  - the four decisions (`answer`, `accept`, `adjust`, `cancel`), which only the console server sends, only for a
    local signed-in request while the console door is open in `decisionDoors`, with the console key;
  - run control (`retry {key}`, `kill {key}`, `close {key, reason}`, `request {app, text}`, `pause {}`, `resume {}`
    or `resume {app}`, through `/_console/act`), which only the console server sends, only for a local signed-in
    request, with the console key and the person's GitHub token in the `x-asf-user-token` header; never
    `kill {app}`, `{all}` or `onboard`;
  - Sync (`/_console/sync`), which only the console server sends, only for a local request, with the console key.
  - approve and request changes (`/_console/review/submit`), which only the console server sends, only for a local
    signed-in request with a review App token made for that one review, with the console key; never from the browser.

  Never call any other `/v1` route that changes state, and never forward one from the browser (the `/v1/config`
  forward refuses `refresh`).
- **Secrets never reach the browser.** The factory API takes the console's bearer token from
  `~/.config/asf/api-token-console` (reads, decisions, run control, whoami); never the CLI's `api-token`; only a
  server-side process on the owner's machine may read them. The decision nonce stays on the server too.
  Never log, print, bundle or commit a token value.
- The console server calls the factory only with its own key files (read key, console key), never the CLI API
  token or the Slack tokens. Decisions and run control are local only: a request with a Cloudflare header or the
  remote Host never decides or acts, unless `awayOf` (`server/guard.ts`) lets it: the setting on, the exact hostname
  and Origin, an Access token verified on that request for the one `ownerEmail`, then a session made there whose
  person the factory names its owner just before each action. Never treat remote traffic as local. A GitHub token from a web sign-in never leaves the server (no HTML, JS,
  local storage, URL or log). Session cookies: HttpOnly, SameSite=Strict, Path=/, no Domain, Secure on
  the remote host. See `docs/security.md`.
- Loopback only: never bind `0.0.0.0` or another interface.
- Sample data stays labelled "Sample data" wherever it is shown.
- TypeScript strict as configured; no new runtime dependency without a reason in the PR.
- Plain, short UI text; name things the way the factory's CLI does (`factory status` lines,
  item states, wait kinds).

## Risks

- The `/v1` response shapes come from the factory's `@asf/api` package (`core/packages/api`
  in `rmadrazo97/agentic-software-factory`); mirror them, do not guess fields.
- Do not change `.github/`, `.factory/` or `CODEOWNERS` (a person commits those).
