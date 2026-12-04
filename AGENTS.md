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
- Run locally: `pnpm dev` → `http://127.0.0.1:5174` (loopback only, `strictPort`)
- Tests: none yet. Add Vitest for logic you write; keep `pnpm build` and `pnpm lint` green.

## Layout

- `src/App.tsx`: shell (rail, status strip), the six views, the item drawer; hash routing
  (`#overview`, `#work`, `#runs`, `#needs`, `#config`, `#health`).
- `src/data.ts`: types and **sample data** shaped like the factory's `/v1` API.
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
