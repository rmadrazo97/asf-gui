# Add a read-only Metrics dashboard tab with KPIs, charts and Langfuse card

## Goal

Part 3 of 4 of the dashboard work. Operators get one Metrics view (`#metrics`) that shows how the factory is doing: KPI tiles, weekly charts over 7, 30 or 90 days, and an Observability card for Langfuse export. The view reads only what the factory API already returns, through the console's existing read-only proxy. It never reads, shows or forwards Langfuse keys or OTLP header values.

## Today

- `src/App.tsx`: six views (`overview`, `work`, `runs`, `needs`, `config`, `health`) chosen by hash (`useHashView`), a rail (`VIEWS`, `ICONS`) and the pure `Console` component that tests render. `Spark` is a hand-rolled SVG sparkline drawn with `var(--accent)` and `var(--accent-soft)`.
- `src/live.ts`: `startLive` reads `status`, `needs-you` and `config` every 15 s and `digest` every 60 s, each with `POST /v1/<action>` and body `{}` (`call`). `toConsoleData` maps the answers onto `ConsoleData`. `fetchApiPort` reads `GET /_console.json`.
- `src/api.ts`: response types. `StatusResponse` has `health.export` (a `HealthCheck`: `status`, `detail`, `message`, `reason`), `dailyRuns {used, cap}`, `liveStep: unknown`, `paused` and `items[]` with `state`. `NeedsYouResponse` has `sessionLane: unknown` and `openSessionPrs`. `DigestResponse` has `window: unknown` and `heartbeat[]` (`metric`, `value`, `unit` of count/hours/percent/usd, `trend`), plus other fields typed only as `unknown`.
- `server/proxy.ts`: forwards only `POST` to `/v1/status`, `/v1/needs-you`, `/v1/config` and `/v1/digest`, and passes the request body through (64 KB maximum, `/v1/digest` timeout 30 s). It answers `GET /_console.json` and serves static files on GET or HEAD. Everything else gets 404.
- `src/styles.css`: light and dark theme tokens (`--fg`, `--muted`, `--line`, `--accent`, `--ok`, `--warn`, `--bad`, `--info` and their `-soft` versions), switched by `prefers-color-scheme` and `data-theme`.
- Nothing in the console shows an OTLP host or a trace link today. Health shows `export` only as a status word plus its detail.

## Change

### Tab and routing
- Add the view `metrics` (label "Metrics") to `View`, `VIEWS` and `ICONS` in `src/App.tsx`, with hash `#metrics`. Add a `Metrics` view component. Putting it in a new `src/Metrics.tsx` is fine.
- `Console` renders `Metrics` for `view === 'metrics'`. Like the other views, it gets `ConsoleData` from the existing live reading. It also gets the range digests described below.

### KPI tiles (pure mapping in `src/metrics.ts`, unit-tested)
Each tile has a label, a value and a short note. When its source is missing or failed, the value is `unavailable` and the note names the source, as other views do.

| Tile | Source | Rule |
| --- | --- | --- |
| Active agents | none in the API | Always `unavailable` (the factory API does not provide it). |
| Live steps · slot use | `status.liveStep` | null or missing: 0. Array: its length. Any other value: 1. Shown as `n/1` with the note "one live step at a time (local mode)". When `status.paused` is true, the note adds "paused" and the `pauseReason`. |
| Sessions | `needs-you.openSessionPrs`, `needs-you.sessionLane` | Value: `openSessionPrs`. Note: `sessionLane` only when it is a string or number. Unavailable while needs-you is loading or failed. |
| Open items by state | `status.items[].state` | Count items whose state is not `merged` or `cancelled`, grouped by state in the Overview pipeline order, then any other states A to Z. The value is the total; each state appears as a small `state n` line. |
| Runs today vs cap | `status.dailyRuns` | `used/cap`, with a bar for `used/cap`. It turns warn at 80 % and bad at 100 %. |
| Merged this week | current ISO week digest | The `merged` count of the current week (see "Digest series"). Unavailable if not reported. |
| Failure rate | current ISO week digest | `failed / runs` of the current week, as a whole percent. Shows `—` with the note "no runs" when runs is 0, and unavailable when either count is missing. |

### Charts and range picker
- A range picker (a segmented control: 7 days, 30 days, 90 days; default 7) asks for the last 1, 5 or 13 ISO weeks, ending with the current ISO week.
- Each week is read with `POST /v1/digest` and body `{"week":"YYYY-Www"}`. Add a `callDigestWeek(f, week, signal)` next to `call` in `src/live.ts`. It uses the same POST, error handling and body shape, and only the `week` field. The reads run in parallel, at most 4 at a time.
- Cache in memory, keyed by ISO week, for the page's lifetime. Weeks that have ended are cached until the page reloads. The current week is read again at most every `DIGEST_REFRESH_MS` (60 s). Changing the range reads only the weeks not yet cached, so the charts "reload" for the new range without asking again for weeks they already have.
- The range reads run only while the Metrics view is shown, and are aborted when the view is left. The existing 60 s `digest` read for Overview stays unchanged.
- Each week becomes one point per series. Charts are hand-rolled SVG (no new dependency): one small line or bar chart per series, sharing an x axis of week labels.
- Series: runs, merges, failures, agent hours. A fifth chart, spend (USD), appears only when at least one week in range reports a spend value that is a number. Otherwise there is no spend chart and no empty spend placeholder.
- A series missing in a week is a gap, not 0. A series missing in every week shows "not reported by /v1/digest" in place of its chart.
- Under the charts, a caption gives the real window from the answers: the earliest start and latest end found in each answer's `window` when those are strings, otherwise the first and last ISO week asked for. A week whose read failed is listed as "W.. unavailable", and its points are gaps.

### Digest series (one mapping table)
`DigestResponse` types its counts as `unknown` today, so the field names are an assumption. Keep them in one exported table, `DIGEST_SERIES` in `src/metrics.ts`, so a reviewer can check them against `@asf/api` in one place:
- runs, merged, failed: numeric fields under the digest's `counts` object (`counts.runs`, `counts.merged`, `counts.failed`). Add `counts?: Record<string, number | null>` to `DigestResponse` in `src/api.ts`.
- agent hours: the heartbeat row with `unit: 'hours'` whose `metric` names agent hours, as listed in the table.
- spend: the heartbeat row with `unit: 'usd'` whose `value` is a number.
If `@asf/api` uses other names, change only this table.

### Observability card (Langfuse)
- Export status comes from `status.health.export`. The status word gets the existing `statusTone` pill, and the detail is `detail`, then `message`, then `reason`, as on the Health view.
- The OTLP host appears only when the factory API returns it as a field (`health.export.host`, added as optional `host?: string | null` to `HealthCheck`). It is shown as the URL origin only: scheme, host name and port. User info, path, query and fragment are dropped, and anything that does not parse as http(s) is dropped. Otherwise the card shows "OTLP host: not reported".
- Recent runs: status items ordered by `updatedAt`, newest first, at most 10. They get a trace link only when the API returns a trace URL for that item (optional `traceUrl?: string | null` on `StatusItem`, and on `FailedRunRow` when present) that parses as http(s). The link opens in a new tab with `rel="noreferrer"`. A run that has only a `traceId` and no URL shows the id as plain text with "no Langfuse link reported". A run with neither shows no link.
- The card never shows other fields of `health.export` or the items, and never renders fields generically. No config, header or env file is read anywhere: neither the browser nor `server/` reads anything new.

### Theme
- New CSS in `src/styles.css` uses only the existing tokens (`var(--...)`). SVG `fill` and `stroke` use `var(--...)`, as `Spark` does. There are no hex or rgb color literals outside the token blocks, so light, dark and the `data-theme` toggle all work.

### Sample mode
- When status has not answered or is offline, the view shows tiles from `SAMPLE` and a short fixed sample weekly series, labelled "Sample data" like every other view. The Observability card shows "export off · Langfuse not configured" with no host and no links.

### Server
- No change to `server/proxy.ts`. It already allows `POST /v1/digest` with a body.

## Decisions

- **Request methods (answer 1):** the view sends only the four read-only actions as POST, which the factory requires, plus GET for static files and `/_console.json`. The brief's "only GET" criterion is reworded to match.
- **Data sources (answer 2):** no new factory or proxy routes. Tiles use status (`liveStep`, `dailyRuns`, `paused`, `items`, `health.export`), needs-you (`sessionLane`, `openSessionPrs`) and digest (`heartbeat`, counts). Active agents has no source, so it shows `unavailable`.
- **Range (answer 3):** digest takes only `{week}`. 7, 30 and 90 days become 1, 5 and 13 ISO weeks, one POST per week, in parallel and cached, plotted weekly, with the real window labelled. Parallel reads are capped at 4 in flight so 13 slow digest reads do not swamp a busy factory (a choice made here).
- **Langfuse (answer 4):** export status comes from the export health check. The host and trace URL come only from API fields. Otherwise "not reported" and no link. No config or header file is ever read.
- **Assumption:** the names of the digest counts (`counts.runs`, `counts.merged`, `counts.failed`), the agent-hours heartbeat metric, `health.export.host` and the item `traceUrl`/`traceId` are not in `src/api.ts` today. They are added as optional fields and kept in one table, so a wrong name gives "not reported" instead of wrong data. A reviewer should check them against `@asf/api`.
- **Assumption:** a run with only a trace id and no URL is not linked, because the console has no Langfuse base URL and must not read config to get one.
- **Live step slot capacity** is shown as 1. Local mode runs one live step at a time (see the sample Health line), and the API does not report a capacity.
- **Merged this week and failure rate** use the current ISO week's digest, so the tiles and the charts agree.
- **No new dependency:** charts are hand-rolled SVG, like `Spark`.

## Out of scope

- New factory API routes, new proxy routes, or any change to `server/`.
- Reading Langfuse, OTLP or factory config files, env vars or headers. Calling Langfuse directly.
- Per-day points (the digest is weekly). Ranges other than 7, 30 and 90 days. Saving the chosen range across reloads.
- Changes to the Overview heartbeat, the Health view or the 15 s and 60 s live timers.
- Parts 1, 2 and 4 of the dashboard work.

## Acceptance criteria

- The Metrics tab shows tiles for active agents, live steps with slot use, sessions, open items by state, runs today vs daily cap, merged this week and failure rate.
- Switching the range between 7, 30 and 90 days reloads the charts from /v1/digest for that range.
- The charts show runs, merges, failures and agent hours. A spend chart appears only when the digest reports spend.
- The Observability card shows the OTLP host and the export status. Recent runs with a trace id link to their Langfuse trace, and runs without one show no link.
- No response the view uses and no rendered page contains the Langfuse keys or the OTLP header values. A test checks this.
- The view sends only the four read-only actions (as POST, which the factory requires) and GETs for static files and console info. A test checks that no other route or method is called.
- Charts and tiles render correctly in both light and dark themes using the shared theme tokens.

## Tests

All run with `pnpm test` (Vitest). `pnpm build` and `pnpm lint` stay green.
- Tiles: unit tests in `src/metrics.test.ts` for each tile mapping, using fixtures for liveStep null, object and array, paused, dailyRuns at 0 %, 80 % and 100 %, items in mixed states, a missing needs-you, runs 0, and missing counts. A render test (`renderToStaticMarkup` of `Console` with `view: 'metrics'`) finds all seven tile labels, with Active agents showing `unavailable`.
- Range: with a stub fetch, selecting 7, 30 and 90 days posts to `/v1/digest` with bodies `{"week":...}` for exactly 1, 5 and 13 consecutive ISO weeks ending at the current week. Going from 30 to 90 days reads only the 8 weeks not yet cached. The ISO week helper is tested across a year boundary (for example 2026-W53 and 2027-W01, where they apply).
- Charts: the render has runs, merges, failures and agent-hours charts. There is no spend chart when no week has a numeric usd value, and one appears when a week does. A failed week shows as unavailable in the caption.
- Observability: with `health.export.host` set to a URL that carries user info and a path, only the origin is rendered. Without it, "not reported" is shown. An item with `traceUrl` renders an anchor to it, an item with only `traceId` renders no anchor, and an item with neither renders no anchor. A `javascript:` URL renders no anchor.
- Secrets: fixtures for status and digest carry canary values in fields such as `health.export.headers`, `publicKey`, `secretKey`, `otlpHeaders` and `authorization`, and in the query or user info of the host and trace URLs. The rendered Metrics markup (live and sample) contains none of the canaries. A static check also asserts that no file under `src/` refers to the Langfuse key or OTLP header env var names, or reads files.
- Requests: a recording stub fetch drives `startLive`, `fetchApiPort` and the Metrics range loader through every range. Every recorded call is either POST to one of the four allowed `/v1` actions or GET `/_console.json`, and the existing proxy tests still show that other methods and paths get 404.
- Theme: a test reads `src/styles.css` and asserts the new Metrics rules use no color literal outside the `:root` token blocks. The render test asserts that every `fill` and `stroke` in the Metrics SVG is a `var(--...)` or `none`. A manual check toggles Theme in light and dark.

## Risks

- **Field names:** the digest counts, agent-hours metric, export host and trace fields are assumed (see Decisions). Review `DIGEST_SERIES` and the new optional fields in `src/api.ts` against `@asf/api`. A wrong name shows "not reported", not wrong numbers.
- **Load:** a 90-day range sends 13 digest reads, each of which can take up to 30 s on a busy factory. The cap of 4 in flight, the cache and reading only while the view is open limit this.
- **Leaks:** any generic rendering of response fields would undo the secret guarantee. Review the Observability card for whitelisted fields only, and the URL sanitising (origin only for the host, http(s) only for links).
- **ISO weeks:** week numbering at year ends is easy to get wrong. Check the helper and its tests.
