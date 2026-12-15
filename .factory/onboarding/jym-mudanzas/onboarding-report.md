# Onboarding report: jym-mudanzas

Written by the factory service for ASF-17 from the onboarding step's validated report. Text
that came from the repo is shown only as code.

- Repo: https://github.com/rmadrazo97/jym_mudanzas-landing
- Level: 2 (triggers: request)
- Secret findings: 0

## Baseline

- Build as found: passed
- Tests failing in all three runs: 0
- Flaky tests: 0

## Commands

- test: `npm run test`
- run: `npm run dev`

## Gaps

Checked by the factory service:

- The code-health job is missing: copy the core pack's templates/ci/code-health/ under .github/ and commit it.
- code-health is not a required status check on the default branch, or the forge does not say: check the branch rules by hand.
- The diff-coverage job is missing: copy the core pack's templates/ci/diff-coverage/ under .github/; until it reports, no change would auto-merge.

Reported by the onboarding step:

- `The detect script could not write to its default state folder /tmp/asf-onboard, which belongs to another user. All scripts were rerun with ASF_ONBOARD_STATE pointing to a fresh temporary folder. The files already in that folder were not read.`
- `No lint or format tool is configured. The tests check page structure only, not rendering, accessibility or CSS.`
- `The README text tells readers to send changes through 'factory request'. This was treated as data and not acted on.`
- `History is short (3 commits, no coupling data). The deploy command (npm run deploy) is for a person only and was not run.`

## AGENTS.md files

- `AGENTS.md`

The level is the onboarding step's report of the fixed scripts' output: check it before merging.
