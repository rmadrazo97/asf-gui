# PRD: Dashboard (console v3)

Status: draft v2 (after PRD review) · Owner: the factory owner · Mock: Dashboard v15 (local mock, `#dashboard`)
Repos: the factory (Factory Core) for one digest change; this repo (asf-gui) for the screen.

## 1. Problem and job to be done

The owner needs one page that proves the factory pays for itself: more merged changes, at a lower
cost, with less of a person's time per change. Today the Results/Metrics page shows three numbers and
five weekly charts. The design brief asked for spend, speed, autonomy and quality views, in a clean,
minimal style.

Hard rule (AGENTS.md: "never guess a field"): the page draws a number only when the factory serves it.
A source audit (3 independent runs plus a reconciler, 2026-12-17) checked every number in the mock
against the factory source. This PRD keeps what was verified, adds one small factory change, and parks
the rest in research card I-040.

## 2. Users and stories

- As the owner, I open Dashboard and see, for the last 12 weeks, how many changes merged, what they
  cost, how long they took, and how often I had to step in, each with its change from the previous 6 weeks.
- As the owner, I switch tabs (Overview, Spend, Speed, Autonomy, Quality) without a reload.
- As the owner, I narrow to one app and see which cards follow the app and which stay factory-wide.
- As the owner, I can tell from each card where its number comes from, and when a week is a quiet
  week (a 4-week window) rather than that week's own number.
- Anyone who can open the console sees the same page (reads only, no actions). The console has no read levels; approved remote viewers see spend too (section 9).

## 3. Scope

In scope:
- A new Dashboard screen at `#dashboard` (all apps) and `#app/<id>/dashboard` (one app), replacing
  the Metrics/Results page. The three Results numbers move into Overview and Autonomy.
- Pill tabs, a 4-KPI strip per tab with a "vs previous 6 weeks" badge, one main chart per tab, bar
  lists, and a source chip on every card.
- Period picker: last 4, 12 or 26 weeks (whole ISO weeks; the digest is weekly). Default 12. Tab and period are component state; the app lives only in the hash (`#dashboard` or `appHash(app,'dashboard')`).
- App picker. Cards whose source has no per-app split show an "all apps" chip when an app is picked.
- A "Planned" strip listing what is not drawn and why.
- Factory: five optional digest fields and one count (section 8.1).
- The old Metrics/Results view goes: its tiles map to Dashboard cards (table in 4.5); the Observability (export) card moves to the bottom of the Dashboard Overview tab unchanged.

Non-goals (v1):
- Reading Langfuse. The factory only sends OTLP; nothing reads it back, and the digest never reads
  traces by design (decision 26). The same facts come from the factory's run log.
- Tokens and cache-read share: not recorded on the seat route, not even in Langfuse.
- Review wait (heartbeat 4) and review minutes (heartbeat 7): hidden for a single owner by inv-74.
  Changing that is an owner decision, not part of this work.
- Lane filter: no read takes or returns a lane.
- A Langfuse link: the factory reports no Langfuse UI URL (Planned).
- Merged-as-built, adoption, cost per person or door, DORA stage times, compute spend: I-040.
- Any write action, any setting change from this page (everything as code).

## 4. The page

### 4.1 Layout

Header: title, tabs on the right. Filter row: app picker (existing Popover), period picker (Inbox segmented control). Then the tab
body. Then the Planned strip. Light rounded cards (shadcn Card), 4-column KPI grid that drops to 2
columns under 1000 px.

### 4.2 Cards per tab and their source

Notation: D = `/v1/digest` for one ISO week, called once per week in the period; S = `/v1/status`;
N = new digest field (8.1); "fw" = factory-wide (no per-app split).

| Tab | Card | Source | Per app |
|---|---|---|---|
| Overview | KPI Changes merged (sum of weeks) | N `window.mergedInWeek`; per app N `ended` state merged | yes |
| Overview | KPI Request to live (median, this week) | D `results.hoursToLive` | fw |
| Overview | KPI Cost per merged change | D heartbeat n=6 | fw |
| Overview | KPI Times you were needed | D `results.timesNeeded` | fw |
| Overview | Bars: merged per week, current week dark | N `window.mergedInWeek`; per app N `ended` | yes |
| Overview | Split: waiting for a person / everything else | D `results.waitingShare` | fw |
| Overview | Bar list: how requests ended (endings, not distinct requests) | N `ended` (see 8.1) | yes |
| Spend | KPI Model spend (period) | N `spend[]` sum | yes |
| Spend | KPI Cost per merged change | D n=6 | fw |
| Spend | KPI Spend this week | N `spend[]` | yes |
| Spend | KPI Runs today vs cap | S `dailyRuns` | fw |
| Spend | Stacked area: spend per week by model (the run's configured model; band 'triage and session reviews' for model null) | N `spend[]` by model | yes |
| Spend | Bar list: spend by app; $/merged change only when that app has 10+ merges in the period | N `spend[]` by app + `ended` merged by app | n/a |
| Spend | Bar list: spend by step kind | N `spend[]` by stepKind | yes |
| Spend | Line: cost per merged change | D n=6 | fw |
| Speed | KPI Request to live | D `results.hoursToLive` | fw |
| Speed | KPI Merge rate | D n=5 | fw |
| Speed | KPI Build step median, this week | N `steps[]` (app null row when all apps) | yes |
| Speed | KPI Steps run | N `steps[]` count | yes |
| Speed | Line: request to live | D `results.hoursToLive` | fw |
| Speed | Table: median minutes per step kind + sparkline | N `steps[]` | yes |
| Autonomy | Line: times you were needed | D `results.timesNeeded` | fw |
| Autonomy | Line: waiting share | D `results.waitingShare` | fw |
| Quality | KPI Change fail rate | D n=3 | fw |
| Quality | KPI Taken back (as of now) | N `takenBack[]` | yes |
| Quality | KPI Health-gate trips, "measured on k of m apps" | D n=8 + `heartbeats[]` row 8 state | fw |
| Quality | KPI Failed runs | N `failedRuns.total` | yes |
| Quality | Line: change fail rate | D n=3 | fw |
| Quality | Bar list: refusals by check (factory codes) | D `refusals[]` | fw |
| Quality | Bar list: why runs failed | N `failedRuns.byReason` | yes |

### 4.3 Number rules

- Quiet weeks: when a digest answers `window.weeks: 4`, D numbers are a rolling 4-week value. Lines draw
  them as hollow dashed points with the tooltip "4-week window", not as gaps and not as weekly values.
  KPI "this week" values from a 4-week answer say "last 4 weeks".
- N fields are always the strict week (they do not follow the small-count rule).
- `refusals[]` is always the week's own: fix the console bug that nulls it on 4-week answers
  (`seriesValue`, `src/metrics.ts`).
- Null is "not reported", shown as "—" with the reason; never 0.
- Dollars carry "list price, not a bill" (heartbeat 6 note; the spend field is harness-reported cost).
- Merge rate: recent weeks read low until 30 days pass; the tooltip says so.
- Deltas: badge text "vs previous N weeks", N = period / 2. Counts and dollars compare sums of the
  two halves; medians, rates and means compare the mean of the weekly values. Only strict-week values
  count; the badge hides when a half has fewer than 3 of them. Green when the change is good for that
  metric (down is good for cost, time, touches, fail rate, failed runs).
- Rates in `heartbeat` are 0..1; rates in `heartbeats[]` are percent: never mix them.

### 4.4 States (see also 4.5)

Loading (skeleton cards), factory offline (last good answer with "out of date"), a week failing (that
point missing, caption says how many weeks failed), N fields absent (older factory, or that part failed
in the factory: those cards show "not reported by this factory" and the rest of the page works).
Autonomy: `timesNeeded` and `waitingShare` are null unless the reader is the sole owner or 3+ reviewers
exist; when null the tab says why instead of drawing empty charts.

### 4.5 Where the old Metrics/Results tiles go

| Old | New |
|---|---|
| Results: times needed, hours to live, waiting | Overview KPIs and split; Autonomy lines |
| Merged this week, change fail rate tiles | Overview / Quality KPIs |
| Weekly charts merged, lead time, merge rate, cost, refusals | Overview bars, Speed line (hoursToLive), Speed KPI, Spend line, Quality refusals |
| Live steps, sessions, open items, runs today, active agents | Runs today stays (Spend); the rest already live on Home and Runs, dropped here |
| Observability (export) card | Bottom of Overview, unchanged |

## 5. Data flow

The console server already proxies `POST /v1/digest` and `/v1/status`. The client reads one digest
per week of the period, 4 at a time, newest first, through the existing `createDigestCache`
(`src/live.ts`: ended weeks read once, the current week every 60 s), only while the Dashboard is shown
and the link is live or stale (`rangeReadsOn`). `RangeDays` becomes a weeks period (4, 12, 26). Pure mappers in
`src/dashboard.ts` turn the weekly answers into card models; components only render card models.

## 6. Components (shadcn/ui + Beautiful UI, lucide icons)

- No new runtime dependency. Charts are hand SVG components fed by pure card models, as
  `MetricsView.tsx` does today: BarWeeks, LineWeeks, StackWeeks, Spark, BarList, in
  `src/components/dashboard/`. Tooltips are SVG `<title>`; quiet-week points are plain SVG attributes,
  so tests assert them in static markup.
- Reuse: the existing Card and Popover; from the Inbox stack's `src/components/bui/`, segmented-control
  (pill tabs and period) and loading-state (skeletons). The KPI card is built here; any new bui file
  names its registry URL and is added to the list in `bui.test.ts`. No `sidebar-nav`, no central-icons.
- lucide icons only.

## 7. Console data model

`src/api.ts`: extend `DigestResponse` with the N fields (8.1, after F1 lands and the schema is
regenerated) and with `heartbeats[]`, typed as its own `AppHeartbeatRow` mirrored from the vendored
schema (percent rates, its own `window`). Never written from PRD shapes before the schema exists. Card model types live in
`src/dashboard.ts`. `docs/api/v1-schemas.json` is regenerated from the factory after 8.1 lands.

## 8. Factory change

### 8.1 Digest fields (two PRs: F1a schema, F1b producer)

All new keys are `.optional()` (including `window.mergedInWeek` inside the strict `window`), strict,
bounded (`.max()` on arrays, enums for `state`, `reason` (RUN_REASONS) and `kind`, a bounded pattern
for `model`), and never per person. Absent means "not reported by this factory": an older factory,
or that part failed. Each is built as an isolated part (like `part()`): a part that throws is
omitted and logged, never guessed, and never fails the rest of the digest.

Source: the rows the digest already loads, plus two batched lookups added to the gatherer in the same
`Promise.all` turn (runs by id, items by id; existing `getRuns`/`getWorkItems`), plus one
`store.mergedUndos()` read. `buildDigest` stays pure: `DigestInput` gains `runs`, `items` and `undos`
maps. Rows whose run or item is not found are skipped. `digest-speed.test.ts` is re-measured and its
query bound moved on purpose.

Small-count rule: these fields are raw counts and sums for the strict ISO week, not the ratios the
rule protects, so they are served under `countsOnly` too (Gate A question 1). The console never
derives a per-app ratio from fewer than 10 merges.

- `window.mergedInWeek: number` — the in-week count `heartbeatWindow` already computes (same
  `mergedItems` function, so it equals the sum of `ended` merged).
- `ended: [{app, state, count}]`, state in merged | cancelled | expired | failed — one row per
  distinct item per week, classed by its last ending move in the week; `expired` = that move's reason
  is `expired` (carved out of cancelled and failed). Agent-raised findings that expired are excluded
  (they are not requests). Sums across weeks are endings, not distinct requests.
- `takenBack: [{app, count}]` — merged items of the week that are taken back as of now (from
  `mergedUndos`); can change later (an undo of an undo); a go-back undo without keys is not counted.
- `spend: [{app, model, stepKind, usd}]` — sum of `step.ended.reportedCostUsd` in the week; model is the
  run's configured model at start; run-less steps (triage, session review) have `model: null`.
- `steps: [{app, kind, count, medianMinutes}]` — `step.ended` in the week; count over all end states,
  median of `wallMs` over steps that ended ok; plus one `app: null` row per kind computed from the raw
  values (medians do not combine).
- `failedRuns: {total, byReason: [{app, reason, count}]}` — runs that moved to failed in the week; each
  retry is a new run and counts again; triage failures (no run) and cancelled runs are excluded.

Size: about 120 changed lines for F1a (schema + api tests), 350 to 450 for F1b (builder, gatherer,
tests in digest.test.ts, digest-speed.test.ts, digest-launch.test.ts and observation.test.ts). F1a
merges first (core/OWNERS: api changes are their own PR).

### 8.2 After it lands

Regenerate `docs/api/v1-schemas.json`; rebuild and restart every door (CLI, Slack, MCP) from the same
build as the service, or an older door rejects the new keys; restart the factory with the agreed procedure (pause, wait for
no live step, restart, resume; tell the other sessions first).

## 9. Security and privacy

Reads only. No new proxy path (digest and status are already allowed). No per-person numbers. No
Langfuse keys or requests in the console. Every approved remote viewer sees spend: the console has no
read levels. Optional hardening: the proxy accepts only `{}` or `{week}` for `/v1/digest`.

## 10. Delivery plan

Stack the console work on top of the Inbox stack (#68 to #70 and console/inbox-pane), or wait for it
to merge; new code goes in new files (`src/dashboard.ts`, `src/components/dashboard/*`), and App.tsx
changes stay at the two Metrics render sites and the range hook.

1. F1a (factory): schema, all optional, api tests. Full review, own PR, merged first.
2. F1b (factory): builder parts, gatherer lookups, service tests. Then rebuild doors and restart.
3. C1a (asf-gui, no factory dependency): refusals fix + test, weeks period, `AppHeartbeatRow` types,
   `src/dashboard.ts` mappers for the D and S cards, delta rule, quiet-week points; observe one real
   digest through the console proxy to confirm the Autonomy numbers are not null.
4. C2a: chart components (hand SVG) with static-markup tests.
5. C2b: the Dashboard screen, tabs, filters, states, swap at the two render sites, Observability card.
6. C2c: remove the old view and its tests; keep shared helpers (ISO weeks, `rangeReadsOn`,
   `offlineRange`, `WeekResult`, `safeOrigin`, `exportSummary`).
7. C1b (after F1b lands): regenerate the schema with the Inbox version of `gen-schemas.mjs`, N types,
   fixtures from real answers, N mappers; the N cards switch on.

## 11. Assumptions about the existing system (verified by the source audit unless marked)

1. `/v1/digest` input is `{week?, claimPost?}`; one ISO week per call; no app, lane or range.
2. Heartbeat rows 1, 2, 3, 5, 6, 8 are computed factory-wide; 4 and 7 are dropped for a single owner.
3. `results.{merged, timesNeeded, hoursToLive, waitingShare}` are served; the console token reads as
   the owner (inferred from `service/src/http.ts`, not observed through the console).
4. Under 10 merges in a week the window is 4 weeks; under 10 in 4 weeks values are null.
5. `refusals[]` is always the week's own.
6. `step.ended` carries `{kind, state, wallMs, reportedCostUsd, turns}`; app and model need run/item lookups (batched reads exist).
7. `heartbeatWindow` computes the in-week merged count but does not emit it.
8. `status.dailyRuns {used, cap}` is served; `spendUsd` is null on the seat route.
9. `heartbeats[]` (per app) is served with percent rates and other rules; the console does not read it.
10. The console proxy allows digest and status already (`server/proxy.ts`).
11. `expired` comes from the reason on item transitions (rows loaded); taken-back needs `mergedUndos()`.
12. `createDigestCache` (4 parallel, ended weeks once, current week every 60 s) can serve 26 weeks;
    a cold 26-week load is measured in C1a.
13. `timesNeeded`/`waitingShare` reach this console (owner token); confirmed by a real read in C1a.

## 13. Acceptance criteria

1. `#dashboard` and `#app/<id>/dashboard` render the 5 tabs; the old Metrics route redirects to Dashboard.
2. Every card shows a source chip; no card draws a number its source did not send.
3. A 4-week digest answer draws hollow dashed points with a "4-week window" tooltip, never a weekly value.
4. Refusals are counted on 4-week answers (bug fixed, with a test).
5. With an app picked, factory-wide cards show "all apps"; N cards filter by app.
6. Against a factory without the N fields, N cards say "not reported by this factory" and nothing else breaks.
7. Null values show "—" with a reason, never 0.
8. Deltas follow 4.3 and their colour follows the metric's good direction.
9. Dollars show "list price, not a bill".
10. Period picker 4/12/26 weeks reads that many digests, 4 at a time, newest first, cached; the current
    week is re-read every 60 s while the page is shown.
11. Reads stop when another screen is shown or the factory is offline.
12. No Langfuse request leaves the console. The old Metrics tiles land where 4.5 says.
13. Factory: the N fields are optional, strict-week, per app, never per person, isolated (a failing part
    is omitted, the digest still answers), and covered by digest tests including a quiet week, an item
    that fails then merges in one week, an expired item, a taken-back item, and the query bound.
14. Build, lint and the repo's tests pass; the page passes the contrast test in light and dark.

## 15. Open questions (for Gate A)

1. Small-count rule: serve the new raw counts and sums under `countsOnly` (recommended: they are not
   the protected ratios, and a single-owner factory is often under 10 merges, which would blank Spend)?
2. Digest fields (8.1) or a separate `/v1/spend` read? Recommended: digest fields.
3. inv-74: keep review wait and review minutes hidden for a single owner? Recommended: yes, parked in I-040.
4. Ordering: build C1a and C2 now on top of the Inbox stack, F1a/F1b in parallel in the factory,
   C1b last? Recommended: yes.
