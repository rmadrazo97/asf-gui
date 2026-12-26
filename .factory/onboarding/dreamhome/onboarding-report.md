# Onboarding report: dreamhome

Written by the factory service for ASF-1 from the onboarding step's validated report. Text
that came from the repo is shown only as code.

- Repo: https://github.com/rmadrazo97/dreamhome-app
- Level: 2 (triggers: request)
- Secret findings: 0

## Baseline

- Build as found: not run (no build command detected)
- Tests failing in all three runs: 1
- Flaky tests: 0

## Commands

- test: `pnpm run test`

## Gaps

Checked by the factory service:

- The code-health job is missing: copy the core pack's templates/ci/code-health/ under .github/ and commit it.
- code-health is not a required status check on the default branch, or the forge does not say: check the branch rules by hand.
- The diff-coverage job is missing: copy the core pack's templates/ci/diff-coverage/ under .github/; until it reports, no change would auto-merge.

Reported by the onboarding step:

- `1 test(s) failed in all three baseline runs; later runs must add no new failure.`
- The test command needs a database and a running site, which the baseline did not have.
- `No install, build, lint or format command was detected. The repo documents pnpm install --frozen-lockfile, pnpm typecheck, pnpm --filter web lint/build and pnpm --filter mobile lint; these are listed in AGENTS.md but were not run.`

## AGENTS.md files

- `AGENTS.md`
- `apps/mobile/AGENTS.md`
- `apps/web/AGENTS.md`

The level is the onboarding step's report of the fixed scripts' output: check it before merging.
