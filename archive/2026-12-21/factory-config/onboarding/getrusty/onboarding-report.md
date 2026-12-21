# Onboarding report: getrusty

Written by the factory service for ASF-3 from the onboarding step's validated report. Text
that came from the repo is shown only as code.

- Repo: https://github.com/rmadrazo97/getrusty
- Level: 2 (triggers: request)
- Secret findings: 0

## Baseline

- Build as found: passed
- Tests failing in all three runs: 0
- Flaky tests: 0

## Commands

- test: `npm run test`

## Gaps

Checked by the factory service:

- The code-health job is missing: copy the core pack's templates/ci/code-health/ under .github/ and commit it.
- code-health is not a required status check on the default branch, or the forge does not say: check the branch rules by hand.
- The diff-coverage job is missing: copy the core pack's templates/ci/diff-coverage/ under .github/; until it reports, no change would auto-merge.

Reported by the onboarding step:

- `No install, build, lint or format command was detected. The site has no build step, and npm ci installs no dependencies.`
- `Tests cover only scripts/guardrails.mjs and scripts/intake/bridge.mjs. Nothing tests public/js/ or firestore.rules automatically. The local Firebase emulator run needs Java and was not run.`
- `The history is short (3 commits, 2 contributors), so the hotspots and coupling data are weak signals.`

## AGENTS.md files

- `AGENTS.md`

The level is the onboarding step's report of the fixed scripts' output: check it before merging.
