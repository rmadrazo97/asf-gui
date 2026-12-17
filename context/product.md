# Product: Factory Console (`asf-gui`)

What the repository shows today. Sources: `README.md`, `AGENTS.md`, `docs/pitch.md`,
`docs/security.md`, `docs/api/README.md`, `package.json`, `src/` and `server/`. Where the repository
does not settle a point, this note says **Unclear**.

## What it is

A local web console for one owner's agentic software factory (the factory API at
`http://127.0.0.1:7461` by default). It shows the factory's setup, state and work in progress in one
place: requests (items), runs, agents, pull requests, machines, context, configuration and health
(`AGENTS.md`, `docs/pitch.md`).

It is read-only with one exception: on this computer only, a person signed in with GitHub can make
the owner's four decisions on an item (answer, accept, adjust, cancel). Everything else that changes
state (merge, kill, request, pause, config edit) is shown as a CLI command to copy, not done by the
console.

It is not: hosted on the internet, multi-user, or a console for cloud installs of the factory
(`AGENTS.md`, `docs/pitch.md`).

## Who uses it

- `docs/pitch.md` names one user: the owner, running their own local factory.
- With remote access set up (Cloudflare Tunnel and Access), people whose emails are in
  `approvedEmails` can also view it, read-only (`README.md`).
- **Unclear:** whether anyone other than the owner is meant to use it day to day; the pitch says one
  user while the remote-access setup allows a list of approved emails. Also unclear: whether "the
  owner" and the person who signs in to decide must be the same GitHub account; the console relies on
  the factory to refuse a decision it does not accept.

## Main screens

Hash routing in `src/nav.ts`; unknown hashes open Home. The rail has three entries only:
**Requests** (`#home`), **Results** (`#dashboard`) and **Settings** (`#settings`). The other six
screens have no rail entry of their own; the Settings screen lists them, and the rail marks Settings
as current while one of them is shown.

Rail screens:

- **Requests** (`#home`; aliases `#requests`, and the old hashes `#inbox`, `#overview`, `#work`,
  `#needs`): requests in three sections, Needs you, Working and Live. Each row shows the factory's
  own sentence and percentage. Any row opens the item detail panel with the exact CLI command to copy.
- **Dashboard** (`#dashboard`, `#app/<id>/dashboard`; aliases `#results`, and the old hash `#metrics`):
  five tabs (Overview, Spend, Speed, Autonomy, Quality) of cards from `/v1/digest` over 4, 12 or 26
  weeks and `/v1/status`, and an Observability card for Langfuse export at the bottom of Overview
  (`src/dashboard.ts`, `src/components/dashboard/`).
- **Settings** (`#settings`): a list of the screens behind it, each with one line on what it shows
  (`SETTINGS` in `src/nav.ts`, `Settings` in `src/App.tsx`).

Screens behind Settings, in its order:

- **Agents** and **Runs** (`#agents`, `#runs`): agent cards and run rows, with filters and the shared
  detail panel (`src/AgentsRunsViews.tsx`, `src/runs.ts`).
- **Machines** (`#machines`): sandbox slots and VM toolchains (`src/components/Machines.tsx`).
- **Context** (`#context`): per-app skills, the pinned core pack, learn suggestions and explain
  diagrams (`src/components/Context.tsx`).
- **Health** (`#health`) and **Configuration** (`#config`).

The rail shows the names Requests and Results while their screens keep the `home` and `dashboard`
hashes, so links made before still work (comment on `ALIASES` in `src/nav.ts`). Requests, Agents and
Runs rows can be linked as `#<screen>/<KEY>`, for example `#runs/GH-12`, which opens that item's panel.

Shell: a collapsible rail with a version block (core pack, harness, factory), a status strip naming
the control repo, the console's address and the API port, and a light/dark/system theme menu.

## Main flows

- **Watching the factory.** The browser reads status, needs-you and config every 15 s and the digest
  every 60 s (`src/live.ts`). A failed read keeps the last real data, marked out of date with its
  age; after 3 failed status reads in a row or 60 s with no good read the console shows offline.
  Before any good read the page says the factory can't be reached. Missing fields show as
  "unavailable", never as sample data.
- **Deciding on this computer.** In the item panel, "Sign in to decide here" starts GitHub's device
  sign-in; the session lives 8 hours in server memory. The server then checks the factory's config
  (console door open, `consoleSignIn` set), fetches a fresh decision nonce and the live brief, refuses
  with 409 if the plan changed since the person saw it, and forwards the decision with the console
  key (`server/decide.ts`, `docs/security.md`). Remote requests never decide.
- **Copying a command.** For any other action the console shows the matching `factory ...` or
  `gh ...` command to copy (`src/commands.ts`, `src/components/CopyCommand.tsx`).

## How it is built

- Vite + React 19 + TypeScript (strict), Tailwind v4 with shadcn/ui pieces (`src/components/ui/`),
  design tokens in `src/styles.css`. Tests with Vitest and Testing Library (jsdom); lint with oxlint.
- `server/`: a Node `node:http` server with no runtime dependency. It serves the built app and a
  proxy that forwards only a fixed list of read routes to the factory API, adding the bearer token;
  it also serves the local-only `/_console/` routes for sign-in and decisions. Every POST passes
  `server/guard.ts` (Host, Origin/Referer, Content-Type, strict JSON). No CORS headers.
- `/v1` response shapes come from the factory's `@asf/api` package in another repo; their JSON
  Schemas are vendored in `docs/api/v1-schemas.json`. Fields are never guessed.
- Secrets (read key, console key, GitHub tokens, decision nonce) stay on the server; the browser
  never sees them. The server binds loopback only.

## How it is run

Node 24 and pnpm (CI pins pnpm 11.1.3).

- `pnpm install --frozen-lockfile`
- `pnpm start`: builds, then serves on the first free port from `127.0.0.1:5174` to `5199`.
- `pnpm serve`: serve without building. `pnpm dev:proxy` + `pnpm dev` for development.
- `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm build`.
- One console per factory; settings by flag, then env var, then default (`--api-url`/`ASF_API_URL`,
  `--token-file`/`ASF_API_TOKEN_FILE`, `--console-token-file`/`ASF_API_CONSOLE_TOKEN_FILE`, `--port`).
  A non-loopback API URL stops the console at start.
- Optional remote access via `.factory/console/remote.yaml` (not committed), read once at startup.

## Open points the repository does not settle

- **Unclear:** `HANDOVER.md` talks about app `getrusty` (ASF-3), not this app; whether it applies to
  `asf-gui` is not stated.
- **Unclear:** the pitch's appetite is "two weeks" while its stack line says "no fixed appetite is
  promised"; the current plan or timeline is not recorded.
- **Unclear:** the pitch lists accept and answer as out of scope, while the code now supports the
  four decisions locally. The repository does not record when or why the scope changed beyond the
  code and `AGENTS.md`.
