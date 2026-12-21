# Terms

Words and names the console uses, as the repository uses them today. Many come from the factory
itself (its CLI and `/v1` API); the console mirrors them rather than defining them. Where the
repository does not explain a word fully, the entry says **Unclear**.

## The product and its parts

- **Factory**: the owner's local agentic software factory, reached through its API (default
  `http://127.0.0.1:7461`). The console only shows it and, locally, forwards four decisions. See
  `AGENTS.md`.
- **Factory Console / `asf-gui`**: this app, a local web console for one factory. `asf-gui` is the
  package and app name (`package.json`, `src/data.ts`).
- **Console server / proxy**: the Node server in `server/` that serves the app and forwards a fixed
  list of read routes to the factory API with the read key (`server/proxy.ts`, `server/main.ts`).
- **`/v1`**: the factory API's routes (`/v1/status`, `/v1/needs-you`, `/v1/config`, `/v1/digest`,
  ...). Shapes are in `docs/api/v1-schemas.json`, mirrored in `src/api.ts`.
- **`@asf/api`**: the factory's package, in another repo, that defines the `/v1` shapes
  (`docs/api/README.md`).
- **Control repo**: the factory's repository (owner/name), from `controlRepo` in `/v1/config`; shown
  in the status strip so two consoles are not confused (`AGENTS.md`).
- **Owner**: the one person who runs the factory and makes its decisions (`docs/pitch.md`).
- **Rail**: the collapsible left navigation with three screen links (Requests, Results, Settings)
  and the version block (`src/nav.ts`, `src/rail.ts`, `src/App.tsx`).
- **Status strip**: the bar naming the control repo, the console's address and the API port
  (`AGENTS.md`).

## Keys, sign-in and safety

- **Read key / token file**: the bearer token the console server uses for read routes. By default it is the console
  key (`--token-file`, `ASF_API_TOKEN_FILE` name another console-door key). Never the CLI's `api-token`, which acts
  as the owner: the server refuses it (`server/read-key.ts`).
- **Console key**: the factory's `console` door token, which the server uses for decisions and, by default, reads, from
  `~/.config/asf/api-token-console` by default (`--console-token-file`,
  `ASF_API_CONSOLE_TOKEN_FILE`). Without it the console stays read-only.
- **Decision**: one of the owner's four actions on an item: **answer** (reply to parked questions),
  **accept** (accept a brief or plan), **adjust** and **cancel**. Sent only by the console server for
  a local signed-in request (`server/decide.ts`, `src/components/DecisionPanel.tsx`).
  **Unclear:** the repository does not describe in plain words what "adjust" changes beyond its
  schema in `docs/api/v1-schemas.json`.
- **Console door / decision doors**: the factory's `decisionDoors.doors` setting in `/v1/config`;
  the console may decide only when it lists `console` (`docs/security.md`).
- **`consoleSignIn`**: the `/v1/config` field holding the GitHub client id for device sign-in; absent
  means no deciding (`docs/security.md`).
- **Device sign-in / session**: GitHub's device flow, started from "Sign in to decide here"; the
  session lasts up to 8 hours in server memory and is forgotten on restart (`docs/security.md`).
- **Decision nonce**: a one-time value the factory sends in `/v1/status` for deciding; it stays on
  the server and the `/v1/status` forward drops it (`AGENTS.md`).
- **Plan changed**: the 409 answer when the brief the person saw differs from the live brief, so
  nothing is forwarded (`docs/security.md`).
- **Guard**: the checks on every POST: Host, Origin or Referer, Content-Type and strict JSON
  (`server/guard.ts`, `docs/security.md`).
- **Loopback**: `127.0.0.0/8`, `::1` or `localhost`; the API URL must be on it and the server binds
  only to it (`server/settings.ts`).
- **Remote access / `remote.yaml`**: optional viewing through a Cloudflare Tunnel guarded by
  Cloudflare Access, configured in `.factory/console/remote.yaml`; always read-only (`README.md`,
  `server/remote.ts`).
- **Approved emails**: the `approvedEmails` list in `remote.yaml`; only these may view remotely
  (`README.md`).

## Work in the factory

- **Item / request**: one piece of work, with a key like `GH-14`. The console calls them requests on
  the Home page (`src/inbox.ts`) and items in the data types (`src/data.ts`).
- **Item state**: `created`, `triaged`, `queued`, `running`, `in_review`, `merged`, `failed`,
  `cancelled` (`ItemState` in `src/data.ts`).
- **Run**: one execution of an agent on a step of an item. **Run state**: `queued`, `running`,
  `waiting`, `done`, `failed`, `cancelled` (`RunState` in `src/data.ts`).
- **Step**: a stage of an item's work, shown in the step timeline (for example triage, spec, accept,
  build, verify, review brief) (`src/components/StepTimeline.tsx`, `src/data.ts`).
- **Wait kind**: why a run is waiting: `ci`, `review`, `answer`, `accept`, `level` (`WaitKind` in
  `src/data.ts`); "—" when not waiting. **Unclear:** the repository does not say what `level` means.
- **Route**: how an item is worked: `direct`, `brief`, `spec` or `program` (`Route` in
  `src/data.ts`). Sample data suggests triage picks it; the repository does not define each route.
- **Brief**: the factory's short plan for an item, which the owner accepts; it can carry
  `questions` and `assumptions` (`docs/api/README.md`).
- **Spec / `SPEC.md`**: a longer written plan for an item on the spec route; this repo keeps some
  under `specs/<KEY>/`.
- **Questions (parked)**: questions a run waits on; answered with `factory answer KEY ...`
  (`docs/api/README.md`).
- **Assumptions**: plain statements a brief rests on; absent, never empty, when there are none
  (`docs/api/README.md`).
- **Tier**: how a finished change is reviewed: `approve-merge` or `full-review` (`Tier` in
  `src/data.ts`), with `tierReasons` when the factory gives them (`src/api.ts`).
- **Review brief**: the note the verify step writes for the reviewer (`src/data.ts` sample agents).
- **Needs you**: things waiting on the owner, from `/v1/needs-you`, and the first section of the Home
  page. Row kinds seen in the code include `brief`, `question`, `run-pr`, `failed-run`, `session-pr`,
  `raised` and `budget` (`src/data.ts`, `src/inbox.ts`).
- **Working / Live**: the other two Home sections: requests in progress, and merged requests
  (`status.merged`) (`AGENTS.md`).
- **Plain sentence (`plain`)**: the factory's one sentence about a request and who acts next
  (`who`: `factory`, `requester`, `owner`, `nobody`); shown as sent (`src/api.ts`).
- **Progress / percentage**: how far a request is, by step (`understand`, `plan`, `build`, `check`,
  `ready`, `live`) as a whole percentage; shown as sent (`src/api.ts`).
- **Hand-over (`handOver`)**: the factory's note that a request is `ready` or needs a `decision`,
  with a reason (`src/api.ts`).
- **Taken back (`takenBackBy`)**: a merged request undone by a later merged request; shown as "Taken
  back" with a link to that request (`AGENTS.md`, `src/api.ts`).
- **Origin**: who asked for an item: `person` (tag "by you") or `agent` (tag "by agent")
  (`src/components/OriginTag.tsx`).
- **Raised**: an item an agent opened itself, for the owner to decide on (`src/data.ts` sample).
- **Session pull request**: a pull request from a person's own session rather than a factory run
  (needs-you kind `session-pr`). **Unclear:** the repository shows it only in sample data and types.
- **Agent**: a named worker such as `core:triage`, `core:spec`, `core:build`, `core:verify`,
  `core:onboard` or `core:context-review` (sample data in `src/data.ts`; live list from `/v1`).

## Machines, context and health

- **Sandbox slot**: a place a run executes, shown on the Machines screen from `/v1/slots`
  (`src/machines.ts`).
- **Toolchain**: a tool version on the VM, checked as `match`, `mismatch` or `unreported`, from
  `/v1/vm/toolchains` (`src/machines.ts`).
- **Isolation / egress**: per-run fields for how the run was sandboxed and its network access
  (`src/data.ts`). **Unclear:** the full set of values is not documented here.
- **Local mode**: the factory's mode where some protections are off; read from health and shown on
  Machines (`localModeOf` in `src/machines.ts`).
- **Core pack**: the pinned pack of shared factory content (`pack` in `/v1/config`), shown on the
  Context screen and in the rail versions (`src/machines.ts`, `src/versions.ts`).
  **Unclear:** what the pack contains is not described in this repository.
- **Harness**: the agent runtime whose version is pinned and shown in the rail (`src/versions.ts`).
- **Skills**: per-app skills listed under `apps.<app>.skills` in `/v1/config`, shown on Context
  (`src/machines.ts`).
- **Learn suggestions**: suggestions from `/v1/learn/suggestions`, grouped by app on Context
  (`src/machines.ts`).
- **Explain / `explain.json`**: an item's explanation from `GET /v1/items/<KEY>/explain.json`, shown
  as a diagram (`src/components/DiagramView.tsx`).
- **Digest**: weekly numbers from `/v1/digest` (`{week: "YYYY-Www"}`), including `results` and
  `heartbeat` rows; feeds the Dashboard, `#dashboard` (`src/dashboard.ts`, `docs/api/README.md`).
- **Observability / Langfuse export**: the Dashboard card built from `health.export`
  (`{on, backlog, oldestAgeSeconds}`) (`src/components/dashboard/Observability.tsx`, `docs/api/README.md`).

## Display words

- **"unavailable"**: shown when the factory does not send a field; never replaced with sample data
  (`src/chips.ts`).
- **Sample data**: the labelled made-up data in `src/data.ts`, for tests and sample modes only
  (`AGENTS.md`).
- **Out of date**: the mark on data kept from the last good read after a read failed
  (`src/live.ts`).
- **Offline**: after 3 failed status reads in a row or 60 s with no good read (`AGENTS.md`).
