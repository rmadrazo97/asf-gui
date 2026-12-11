---
name: verify-factory
description: How to check a change to app factory (the factory's own repo). Written by hand from the repo's CI (.github/workflows/core.yml), because onboarding's detect looks only at the repo root and the pnpm workspace is core/ (issue 91).
---
# Verify factory

Run these from `core/`, in this order. A change must add no new failure against main.

1. `pnpm install --frozen-lockfile`
2. `pnpm run build` (tsc for every package)
3. `pnpm run lint` (Biome and shellcheck)
4. `pnpm run depcruise`
5. Tests: run only the test files you added or changed, and those next to the code you changed, by path, from their package folder: `npx vitest run src/<path>.test.ts`.

## Never

- Never run the whole vitest workspace or a package's whole suite, and never `packages/service/src/setup-script.test.ts`: on the owner's Mac they open browser tabs. The full suite runs in CI (`core.yml` on the `asf-ci` runner, with Postgres).
- Never read secrets: `github-app.pem`, `api-token*`, `otlp-headers`, VM keys, `~/.config/asf/setup/*`.
- Tests that need Postgres (`DATABASE_URL`), root, sshd, Envoy or nftables are skipped or fail without them; leave them to CI and say so in the pull request.

## Baseline

- Main is green in CI on every merge (four jobs in `core.yml`).
