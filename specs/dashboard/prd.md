# PRD: Dashboard (console v3)

Status: draft v1 · Owner: the factory owner · Mock: Dashboard v15 (local mock, `#dashboard`)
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
- As a Build-level person, I see the same page (reads only, no actions).

## 3. Scope

In scope:
- A new Dashboard screen at `#dashboard` (all apps) and `#app/<id>/dashboard` (one app), replacing
  the Metrics/Results page. The three Results numbers move into Overview and Autonomy.
- Pill tabs, a 4-KPI strip per tab with a "vs previous 6 weeks" badge, one main chart per tab, bar
  lists, and a source chip on every card.
- Period picker: last 4, 12 or 26 weeks (whole ISO weeks; the digest is weekly). Default 12.
- App picker. Cards whose source has no per-app split show an "all apps" chip when an app is picked.
- A "Traces in Langfuse" link when the factory reports an export URL (no data is read from Langfuse).
- A "Planned" strip listing what is not drawn and why.
- Factory: four additive digest fields (section 8.1).

Non-goals (v1):
- Reading Langfuse. The factory only sends OTLP; nothing reads it back, and the digest never reads
  traces by design (decision 26). The same facts come from the factory's run log.
- Tokens and cache-read share: not recorded on the seat route, not even in Langfuse.
- Review wait (heartbeat 4) and review minutes (heartbeat 7): hidden for a single owner by inv-74.
  Changing that is an owner decision, not part of this work.
- Lane filter: no read takes or returns a lane.
- Merged-as-built, adoption, cost per person or door, DORA stage times, compute spend: I-040.
- Any write action, any setting change from this page (everything as code).

## 4. The page

### 4.1 Layout

Header: title, tabs on the right. Filter row: app picker, period picker, Langfuse link. Then the tab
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
| Overview | Bar list: how requests ended | N `ended` (see 8.1) | yes |
| Spend | KPI Model spend (period) | N `spend[]` sum | yes |
| Spend | KPI Cost per merged change | D n=6 | fw |
| Spend | KPI Spend this week | N `spend[]` | yes |
| Spend | KPI Runs today vs cap | S `dailyRuns` | fw |
| Spend | Stacked area: spend per week by model | N `spend[]` by model | yes |
| Spend | Bar list: spend by app, with $/merged change | N `spend[]` by app + `ended.merged` by app | n/a |
| Spend | Bar list: spend by step kind | N `spend[]` by stepKind | yes |
| Spend | Line: cost per merged change | D n=6 | fw |
| Speed | KPI Request to live | D `results.hoursToLive` | fw |
| Speed | KPI Merge rate | D n=5 | fw |
| Speed | KPI Build step median | N `steps[]` | yes |
| Speed | KPI Steps run | N `steps[]` count | yes |
| Speed | Line: request to live | D `results.hoursToLive` | fw |
| Speed | Table: median minutes per step kind + sparkline | N `steps[]` | yes |
| Autonomy | Line: times you were needed | D `results.timesNeeded` | fw |
| Autonomy | Line: waiting share | D `results.waitingShare` | fw |
| Quality | KPI Change fail rate | D n=3 | fw |
| Quality | KPI Taken back | N `ended.takenBack` | yes |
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
- Deltas: mean of the last half of the period vs the first half; hidden when either half has no number.
  Green when the change is good for that metric (down is good for cost, time, touches, fail rate).
- Rates in `heartbeat` are 0..1; rates in `heartbeats[]` are percent: never mix them.

### 4.4 States

Loading (skeleton cards), factory offline (last good answer with "out of date"), a week failing (that
point missing, caption says how many weeks failed), N fields absent (older factory: those cards show
"needs a newer factory" and the rest of the page works).

## 5. Data flow

The console server already proxies `POST /v1/digest` and `/v1/status`. The client reads one digest
per week of the period, 4 at a time, cached per week (the current week refreshed on Sync), only while
the Dashboard is shown and the link is live or stale (`rangeReadsOn`). Pure mappers in
`src/dashboard.ts` turn the weekly answers into card models; components only render card models.

## 6. Components (shadcn/ui + Beautiful UI, lucide icons)

- shadcn: Card, Tabs (pill style), Select (app, period), Tooltip, Badge, Skeleton, Table.
- Charts: shadcn `chart` (Recharts) if the licence gate and bundle budget accept it; otherwise small
  SVG components (BarWeeks, LineWeeks, StackWeeks, Spark, BarList) like the mock. Decided in review.
- Beautiful UI registry: reuse any stat/KPI card, segmented control and loading-state item already
  adapted under `src/components/bui/` by the Inbox work; each adapted file names its registry URL.
  No `sidebar-nav`, no central-icons.

## 7. Console data model

`src/api.ts`: extend `DigestResponse` with the N fields (8.1) and with `heartbeats` (per-app block:
`{app, rows: HeartbeatRow[]}` as served) and `HeartbeatRow.totals?`. Card model types live in
`src/dashboard.ts`. `docs/api/v1-schemas.json` is regenerated from the factory after 8.1 lands.

## 8. Factory change

### 8.1 Four additive digest fields (one PR, full review: `api/src/actions.ts` DigestViewSchema)

Computed in `service/src/observe/digest-build.ts` from the run-log rows the digest already loads,
always for the strict ISO week, never gated by the small-count rule, and never per person.

- `window.mergedInWeek: number` — the in-week count `heartbeatWindow` already computes.
- `spend: [{app, model, stepKind, usd}]` — sum of `step.ended.reportedCostUsd` in the week, keyed by
  the run's app and model and the step kind; run-less steps get `model: null` and the item's app.
- `steps: [{app, kind, count, medianMinutes}]` — `step.ended.wallMs` in the week.
- `failedRuns: {total, byReason: [{app, reason, count}]}` — `run.transition` to `failed` in the week
  (transitions, so a retried run still counts).
- `ended: [{app, state, count}]` with state in merged | cancelled | expired | failed | taken-back,
  from item transitions in the week (if `expired` or `taken-back` cannot be derived from rows the
  digest loads, drop that state and use `/v1/history` instead; see 15.3).

Not gated by inv-74 because none of these is a per-person number. Gated by `countsOnly` exactly like
the existing results (no dollars when `countsOnly`).

### 8.2 After it lands

Regenerate `docs/api/v1-schemas.json`; restart the factory with the agreed procedure (pause, wait for
no live step, restart, resume; tell the other sessions first).

## 9. Security and privacy

Reads only. No new proxy path (digest and status are already allowed). No per-person numbers. No
Langfuse keys in the console. The Langfuse link is the export URL the factory already reports, opened
in a new tab with `rel="noopener noreferrer"`, and only if it is `https:`.

## 10. Delivery plan

1. F1 (factory): the digest fields, tests, schema. Own PR, full review.
2. C1 (asf-gui): types, schema vendor, `src/dashboard.ts` mappers + tests, refusals fix. Works against
   an older factory (N cards show "needs a newer factory").
3. C2 (asf-gui): the Dashboard screen and chart components, routing, nav, removal of the old Metrics
   view, tests.
C1 can start from the field shapes in 8.1 before F1 merges. Each PR stays under 400 changed lines
where possible.

## 11. Assumptions about the existing system (verified by the source audit unless marked)

1. `/v1/digest` input is `{week?, claimPost?}`; one ISO week per call; no app, lane or range.
2. Heartbeat rows 1, 2, 3, 5, 6, 8 are computed factory-wide; 4 and 7 are dropped for a single owner.
3. `results.{merged, timesNeeded, hoursToLive, waitingShare}` are served; the console token reads as
   the owner (inferred from `service/src/http.ts`, not observed through the console).
4. Under 10 merges in a week the window is 4 weeks; under 10 in 4 weeks values are null.
5. `refusals[]` is always the week's own.
6. `step.ended` carries `{kind, wallMs, reportedCostUsd, turns}`; runs carry app, lane, agent, model.
7. `heartbeatWindow` computes the in-week merged count but does not emit it.
8. `status.dailyRuns {used, cap}` is served; `spendUsd` is null on the seat route.
9. `heartbeats[]` (per app) is served with percent rates and other rules; the console does not read it.
10. The console proxy allows digest and status already (`server/proxy.ts`).
11. (Unverified) The run log lets the digest derive `expired` and `taken-back` endings for a week.
12. (Unverified) Recharts passes the licence gate and fits the bundle.

## 13. Acceptance criteria

1. `#dashboard` and `#app/<id>/dashboard` render the 5 tabs; the old Metrics route redirects to Dashboard.
2. Every card shows a source chip; no card draws a number its source did not send.
3. A 4-week digest answer draws hollow dashed points with a "4-week window" tooltip, never a weekly value.
4. Refusals are counted on 4-week answers (bug fixed, with a test).
5. With an app picked, factory-wide cards show "all apps"; N cards filter by app.
6. Against a factory without the N fields, N cards say "needs a newer factory" and nothing else breaks.
7. Null values show "—" with a reason, never 0.
8. Deltas follow 4.3 and their colour follows the metric's good direction.
9. Dollars show "list price, not a bill".
10. Period picker 4/12/26 weeks reads that many digests, 4 at a time, cached; the current week refreshes on Sync.
11. Reads stop when the page is hidden or the factory is offline.
12. No Langfuse request leaves the console; the link appears only with an https export URL.
13. Factory: the N fields are strict-week, per app, never per person, absent under `countsOnly`
    for dollars, and covered by digest tests including a quiet week.
14. Build, lint and the repo's tests pass; the page passes the contrast test in light and dark.

## 15. Open questions (for Gate A)

1. Digest fields (8.1) or a separate `/v1/spend` read? Recommended: digest fields (one schema PR,
   rows already loaded, no new proxy path).
2. inv-74: show review wait and review minutes to a single owner (as `results` does)? Recommended: no
   change now; parked in I-040.
3. `ended`: from the digest (8.1) or by paging `/v1/history` (factory PR #228)? Recommended: digest,
   falling back to history only for a state the digest cannot derive.
4. Langfuse: link only (recommended) or a server-side Langfuse read later (I-040)?
