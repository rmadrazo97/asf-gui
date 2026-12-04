# AGENTS.md

Instructions for coding agents working in this repository (the factory's runs and your own
`claude` sessions read this file). Keep it short and factual.

## What this app is

Factory Console: a **read-only** web console for one owner's local agentic software factory
(the service at `http://127.0.0.1:7461`). It shows the factory's setup, state and work in
progress: items, runs, agents, pull requests, configuration and health. See `docs/pitch.md`.

**It is not:** a way to change anything (no accept, answer, merge, kill, request, pause or
config edit: show the CLI command to copy instead); hosted on the internet; multi-user; a
console for cloud installs.

## Build and test

Node 24, pnpm (CI pins pnpm 11.1.3).

- Install: `pnpm install --frozen-lockfile`
- Lint: `pnpm lint` (oxlint)
- Build (type-check + bundle): `pnpm build`
- Tests: `pnpm test` (Vitest); keep `pnpm build` and `pnpm lint` green.
- Run: `pnpm start` builds, then serves the app and the `/v1` proxy on `http://127.0.0.1:5174`.
- Dev: `pnpm dev:proxy` (proxy on `127.0.0.1:5175`) and `pnpm dev` (Vite on `127.0.0.1:5174`,
  proxies `/v1` to 5175). Token file: `~/.config/asf/api-token`, or the path in `ASF_API_TOKEN_FILE`.

## Layout

- `src/App.tsx`: shell (rail, status strip), the six views, the item drawer; hash routing
  (`#overview`, `#work`, `#runs`, `#needs`, `#config`, `#health`).
- `src/data.ts`: view types and **sample data**, shown whenever the factory can't be reached.
- `src/api.ts`: `/v1` response types mirrored from `@asf/api`; `src/live.ts`: read status, needs-you and config every 15 s and digest every 60 s, each on its own
  and map them onto the views.
- `server/`: the local proxy (node:http, no dependency). Forwards only POST `/v1/status`,
  `/v1/needs-you`, `/v1/config`, `/v1/digest` to `127.0.0.1:7461`, adding the bearer token.
- `src/styles.css`: design tokens (light and dark) and all styles. Reuse the tokens.
- `vite.config.ts`: serves on `127.0.0.1:5174` only.

## Conventions

- Read-only, always. Never call a `/v1` route that changes state.
- **Secrets never reach the browser.** The factory API takes a bearer token from
  `~/.config/asf/api-token`; only a server-side process on the owner's machine may read it.
  Never log, print, bundle or commit a token value.
- Loopback only: never bind `0.0.0.0` or another interface.
- Sample data stays labelled "Sample data" wherever it is shown.
- TypeScript strict as configured; no new runtime dependency without a reason in the PR.
- Plain, short UI text; name things the way the factory's CLI does (`factory status` lines,
  item states, wait kinds).

## Risks

- The `/v1` response shapes come from the factory's `@asf/api` package (`core/packages/api`
  in `rmadrazo97/agentic-software-factory`); mirror them, do not guess fields.
- Do not change `.github/`, `.factory/` or `CODEOWNERS` (a person commits those).
