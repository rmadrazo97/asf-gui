# Add a read-only Metrics dashboard tab with KPIs, charts and Langfuse card

## Goal

Part 3 of 4 of the dashboard work. Operators get one Metrics view (`#metrics`) that shows how the factory is doing: KPI tiles, weekly charts over 7, 30 or 90 days, and an Observability card for Langfuse export. The view reads only what the factory API already returns, through the console's existing read-only proxy. It never reads, shows or forwards Langfuse keys or OTLP header values.

## Today

- `src/App.tsx`: six views (`overview`, `work`, `runs`, `needs`, `config`, `health`) chosen by hash (`useHashView`), a rail (`VIEWS`, `ICONS`) and the pure `Console` component that tests render. `Spark` is a hand-rolled SVG sparkline drawn with `var(--accent)` and `var(--accent-soft)`.
- `src/live.ts`: `startLive` reads `status`, `needs-you` and `config` every 15 s and `digest` every 60 s, each with `POST /v1/<action>` and body `{}` (`call`). `toConsoleData` maps the answers onto `ConsoleData`. `fetchApiPort` reads `GET /_console.json`.
- `src/api.ts`: response types. `StatusResponse` has `health.export`, `dailyRuns {used, cap}`, `liveStep: unknown`, `paused` and `items[]` with `state`. `NeedsYouResponse` has `sessionLane: unknown` and `openSessionPrs`. `DigestResponse` has `window: unknown` and `heartbeat[]`, plus other fields typed only as `unknown`. The live factory (`@asf/api`, checked against a running factory) serves:
  - `health.export`: `{on: boolean, backlog: number, oldestAgeSeconds: number | null}`. There is no status word, detail or host.
  - `items[]`: no `traceUrl` or `traceId`.
  - digest `window`: `{week, start, end, weeks: 1 | 4, countsOnly, early}`.
  - digest `heartbeat[]`: rows `{n: 1..8, label, value: number | null, count, note?}` with no unit. The meaning of `n` is fixed: 1 changes released (merged changes; note "merged, not released" in local mode), 2 lead time median (hours), 3 change fail rate (ratio 0..1), 4 review wait median (hours), 5 merge rate (ratio), 6 model cost per accepted change (USD), 7 review minutes per accepted change, 8 health-gate trips. Rows may be missing.
  - digest `refusals[]`: `{check, count}`, the gate refusals of the week.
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
| Merged this week | current ISO week digest | Heartbeat row `n: 1` of the current week (see "Digest series"). Unavailable if the row is missing. |
| Change fail rate | current ISO week digest | Heartbeat row `n: 3` of the current week, as a whole percent, with the row's `note` when it has one. A row whose value is null shows `—` with its note (or "not measured this week"). Unavailable when the row is missing. |

### Charts and range picker
- A range picker (a segmented control: 7 days, 30 days, 90 days; default 7) asks for the last 1, 5 or 13 ISO weeks, ending with the current ISO week.
- Each week is read with `POST /v1/digest` and body `{"week":"YYYY-Www"}`. Add a `callDigestWeek(f, week, signal)` next to `call` in `src/live.ts`. It uses the same POST, error handling and body shape, and only the `week` field. The reads run in parallel, at most 4 at a time.
- Cache in memory, keyed by ISO week, for the page's lifetime. Weeks that have ended are cached until the page reloads. The current week is read again at most every `DIGEST_REFRESH_MS` (60 s). Changing the range reads only the weeks not yet cached, so the charts "reload" for the new range without asking again for weeks they already have.
- A read is stamped with the time it was asked for, so the 60 s tick always finds the current week due.
- A week answered with `window.early: true`, or read while it was the current week, is read once more after the week has ended, then kept.
- The range reads run only while the Metrics view is shown and the factory is live, and are aborted when either stops. Offline and sample mode send no digest reads. The existing 60 s `digest` read for Overview stays unchanged.
- Each week becomes one point per series. Charts are hand-rolled SVG (no new dependency): one small line or bar chart per series, sharing an x axis of week labels.
- Series: merged changes, lead time (median), merge rate and gate refusals. A fifth chart, cost per accepted change (USD), appears only when at least one week in range reports a number for it. Otherwise there is no cost chart and no empty placeholder.
- Each chart's header shows the latest reported value. When that value is not from the last week of the range, the header names its week (for example `12 · W48`).
- The x axis shows every week's label up to 7 weeks. Past that it shows every other label, and always the first and the last week, so 13 weeks fit.
- A series missing in a week is a gap, not 0. A series missing in every week shows "not reported by /v1/digest" in place of its chart.
- Under the charts, a caption gives the real window from the answers as dates (YYYY-MM-DD): the earliest `window.start` and the day before the latest `window.end` (the end is exclusive), otherwise the first and last ISO week asked for. A week whose read failed is listed as "W.. unavailable", and its points are gaps.

### Digest series (one mapping table)
The mapping lives in one exported table, `DIGEST_SERIES` in `src/metrics.ts`, so a reviewer can check it against `@asf/api` in one place. Heartbeat rows are picked by `n`, and only when their `value` is a number:

| Series | Source | Unit |
| --- | --- | --- |
| Merged changes | heartbeat `n: 1` | count |
| Lead time (median) | heartbeat `n: 2` | hours |
| Merge rate | heartbeat `n: 5` | ratio, shown as a whole percent |
| Cost per accepted change | heartbeat `n: 6`, shown only when some week reports it | USD |
| Gate refusals | sum of `refusals[].count`; an empty array is 0, a missing field is a gap | count |

`HeartbeatRow` in `src/api.ts` has `n`, `label`, `value`, `count` and `note`; `DigestResponse` has `refusals?: {check, count}[]`.

### Observability card (Langfuse)
- Export comes from `status.health.export` (`{on, backlog, oldestAgeSeconds}`): a pill `on` (ok tone) or `off` (muted tone), then `backlog N` and `oldest Ns/m/h`. The oldest age gets a warn tone when it is over 600 s. The Health view's `export` line uses the same mapping: value on/off, detail `backlog N · oldest …`, warn tone when the oldest age is over 600 s.
- The OTLP host appears only if the factory API ever returns it as a field (`health.export.host`, optional on `ExportHealth`; not served today). It is shown as the URL origin only: scheme, host name and port. User info, path, query and fragment are dropped, and anything that does not parse as http(s) is dropped. Otherwise the card shows "OTLP host: not reported".
- Recent runs: status items ordered by `updatedAt`, newest first, at most 10. Today the factory serves no trace fields, so no run is linked. A run gets a trace link only if the API ever returns a trace URL for that item (optional `traceUrl?: string | null` on `StatusItem`, and on `FailedRunRow` when present) that parses as http(s). The link opens in a new tab with `rel="noreferrer"`. A run that has only a `traceId` and no URL shows the id as plain text with "no Langfuse link reported". A run with neither shows no link.
- The card never shows other fields of `health.export` or the items, and never renders fields generically. No config, header or env file is read anywhere: neither the browser nor `server/` reads anything new.

### Theme
- New CSS in `src/styles.css` uses only the existing tokens (`var(--...)`). SVG `fill` and `stroke` use `var(--...)`, as `Spark` does. There are no hex or rgb color literals outside the token blocks, so light, dark and the `data-theme` toggle all work.

### Sample mode
- When status has not answered or is offline, the view shows tiles from `SAMPLE` (Active agents `unavailable` there too) and a short fixed sample weekly series in the real digest shape, labelled "Sample data" like every other view. The Observability card shows "export off · Langfuse not configured" with no host and no links.

### Server
- No change to `server/proxy.ts`. It already allows `POST /v1/digest` with a body.

## Decisions

- **Request methods (answer 1):** the view sends only the four read-only actions as POST, which the factory requires, plus GET for static files and `/_console.json`. The brief's "only GET" criterion is reworded to match.
- **Data sources (answer 2):** no new factory or proxy routes. Tiles use status (`liveStep`, `dailyRuns`, `paused`, `items`, `health.export`), needs-you (`sessionLane`, `openSessionPrs`) and digest (`heartbeat` by `n`, `refusals`). Active agents has no source, so it shows `unavailable`.
- **Range (answer 3):** digest takes only `{week}`. 7, 30 and 90 days become 1, 5 and 13 ISO weeks, one POST per week, in parallel and cached, plotted weekly, with the real window labelled. Parallel reads are capped at 4 in flight so 13 slow digest reads do not swamp a busy factory (a choice made here).
- **Langfuse (answer 4):** export status comes from the export health check. The host and trace URL come only from API fields. Otherwise "not reported" and no link. No config or header file is ever read.
- **Real shapes:** the digest series and the export check follow the shapes `@asf/api` serves (see "Today"). `health.export.host` and the item `traceUrl`/`traceId` are not served; they stay optional and are used only if they ever appear.
- **Assumption:** a run with only a trace id and no URL is not linked, because the console has no Langfuse base URL and must not read config to get one.
- **Live step slot capacity** is shown as 1. Local mode runs one live step at a time (see the sample Health line), and the API does not report a capacity.
- **Merged this week and change fail rate** use the current ISO week's digest (heartbeat `n: 1` and `n: 3`), so the tiles and the charts agree.
- **No new dependency:** charts are hand-rolled SVG, like `Spark`.

## Out of scope

- New factory API routes, new proxy routes, or any change to `server/`.
- Reading Langfuse, OTLP or factory config files, env vars or headers. Calling Langfuse directly.
- Per-day points (the digest is weekly). Ranges other than 7, 30 and 90 days. Saving the chosen range across reloads.
- Changes to the Overview heartbeat or the 15 s and 60 s live timers. The Health view changes only its `export` line, to the real export shape.
- Parts 1, 2 and 4 of the dashboard work.

## Acceptance criteria

- The Metrics tab shows tiles for active agents, live steps with slot use, sessions, open items by state, runs today vs daily cap, merged this week and change fail rate.
- Switching the range between 7, 30 and 90 days reloads the charts from /v1/digest for that range.
- The charts show merged changes, lead time, merge rate and gate refusals. A cost chart appears only when the digest reports cost per accepted change.
- The Observability card shows export on/off, backlog and oldest age (warn over 10 minutes), and the OTLP host only if reported. Recent runs link to a Langfuse trace only if the API reports a trace URL.
- No response the view uses and no rendered page contains the Langfuse keys or the OTLP header values. A test checks this.
- The view sends only the four read-only actions (as POST, which the factory requires) and GETs for static files and console info. A test checks that no other route or method is called.
- Charts and tiles render correctly in both light and dark themes using the shared theme tokens.

## Tests

All run with `pnpm test` (Vitest). `pnpm build` and `pnpm lint` stay green.
- Tiles: unit tests in `src/metrics.test.ts` for each tile mapping, using fixtures for liveStep null, object and array, paused, dailyRuns at 0 %, 80 % and 100 %, items in mixed states, a missing needs-you, runs 0, and missing or null heartbeat rows. A render test (`renderToStaticMarkup` of `Console` with `view: 'metrics'`) finds all seven tile labels, with Active agents showing `unavailable`.
- Range: with a stub fetch, selecting 7, 30 and 90 days posts to `/v1/digest` with bodies `{"week":...}` for exactly 1, 5 and 13 consecutive ISO weeks ending at the current week. Going from 30 to 90 days reads only the 8 weeks not yet cached. The ISO week helper is tested across a year boundary (for example 2026-W53 and 2027-W01, where they apply).
- Charts: the render has merged, lead-time, merge-rate and gate-refusal charts. There is no cost chart when no week has a numeric `n: 6` value, and one appears when a week does. Missing rows are gaps; a missing `refusals` is a gap and an empty one is 0. A failed week shows as unavailable in the caption, which shows dates with an inclusive end. The header names its week when it is not the last one; 13 weeks show every other axis label with the first and last.
- Cache: with an advancing clock, a slow answer does not delay the next 60 s re-read; an early week and a week that was current when read are each re-read once after they end. Range reads run only on the Metrics view while live.
- Observability: the export fixture has the real shape (`on`, `backlog`, `oldestAgeSeconds`); the pill shows on/off and the oldest age warns over 600 s, on the card and the Health view. With `health.export.host` set to a URL that carries user info and a path, only the origin is rendered. Without it, "not reported" is shown. An item with `traceUrl` renders an anchor to it, an item with only `traceId` renders no anchor, and an item with neither renders no anchor. A `javascript:` URL renders no anchor.
- Secrets: fixtures for status and digest carry canary values in fields such as `health.export.headers`, `publicKey`, `secretKey`, `otlpHeaders` and `authorization`, and in the query or user info of the host and trace URLs. The rendered Metrics markup (live and sample) contains none of the canaries. A static check also asserts that no file under `src/` refers to the Langfuse key or OTLP header env var names, or reads files.
- Requests: a recording stub fetch drives `startLive`, `fetchApiPort` and the Metrics range loader through every range. Every recorded call is either POST to one of the four allowed `/v1` actions or GET `/_console.json`, and the existing proxy tests still show that other methods and paths get 404.
- Theme: a test reads `src/styles.css` and asserts the new Metrics rules use no color literal outside the `:root` token blocks. The render test asserts that every `fill` and `stroke` in the Metrics SVG is a `var(--...)` or `none`. A manual check toggles Theme in light and dark.

## Risks

- **Field names:** `DIGEST_SERIES` and the export mapping follow `@asf/api` today. If the factory renumbers heartbeat rows or reshapes `health.export`, the view shows "not reported" or "unknown", not wrong numbers. The export host and trace fields are not served and stay optional.
- **Load:** a 90-day range sends 13 digest reads, each of which can take up to 30 s on a busy factory. The cap of 4 in flight, the cache and reading only while the view is open limit this.
- **Leaks:** any generic rendering of response fields would undo the secret guarantee. Review the Observability card for whitelisted fields only, and the URL sanitising (origin only for the host, http(s) only for links).
- **ISO weeks:** week numbering at year ends is easy to get wrong. Check the helper and its tests.
