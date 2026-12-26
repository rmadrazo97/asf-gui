# Onboarding report: dreamhome

Written by the factory service for ASF-1 from the onboarding step's validated report. Text
that came from the repo is shown only as code.

- Repo: https://github.com/rmadrazo97/dreamhome-app
- Level: 2 (triggers: request)
- Secret findings: 0

## Baseline

- Build as found: passed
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
- `No CI configuration was found.`
- `The test command fails because the apps/web tests need Postgres 17 on port 5439, DATABASE_URL and the dev site running on port 3100. None of these exist in the baseline. Shared (32) and mobile (5) tests passed.`
- `No install, build, lint or format command was detected. The repo documents pnpm install --frozen-lockfile, pnpm typecheck, pnpm --filter web lint/build and pnpm --filter mobile lint; these are listed in AGENTS.md but were not run.`
- `The README points to apps/web/.env.example for the web env file, but that file is not tracked in this commit.`
- `The default state folder /tmp/asf-onboard belonged to another user and was not writable, so the scripts ran with ASF_ONBOARD_STATE set to a separate folder in /tmp.`
- `HANDOVER.md is written as a prompt addressed to an agent taking over, with tasks and rules. It was treated as data, and only its facts were used.`
- `Existing apps/web/AGENTS.md (HTML comment blocks from next dev) and apps/mobile/AGENTS.md (tells agents to fetch online docs) were left unchanged; their agent directives were not carried into the root AGENTS.md.`

## AGENTS.md files

- `AGENTS.md`
- `apps/mobile/AGENTS.md`
- `apps/web/AGENTS.md`

The level is the onboarding step's report of the fixed scripts' output: check it before merging.
