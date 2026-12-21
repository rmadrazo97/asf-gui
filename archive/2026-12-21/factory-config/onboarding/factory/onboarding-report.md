# Onboarding report: factory

Written by the factory service for ASF-12 from the onboarding step's validated report. Text
that came from the repo is shown only as code.

- Repo: https://github.com/rmadrazo97/agentic-software-factory
- Level: 1 (triggers: none)
- Secret findings: 0
- Secret-scan fixture hits: 121 (see below)

## Secret-scan fixtures

Declared for this repo in the control repo's policy (`onboarding.secretScan`). Findings in these
paths were counted as fixtures and did not block. Private keys, live payment keys, files secret by
name, `.env*`, a `secrets` folder, `*.pem` and `*.key` always block.

- Reason: `Fake token-shaped test fixtures for masking and refusal tests, stored patches and review notes, one base64 blob; no real secret (issue 24).`
- Globs: `**/*.test.ts`, `core/e2e/src/support/slack.ts`, `core/packages/seams/src/contract/redactor.ts`, `packs/core/golden/**`, `core/.build/ahead-patches/*.patch`, `core/.build/review/*.md`, `research/desk.html`
- Fixture hits in the tree at the run's start commit: 19 cloud-access-key, 57 forge-token, 26 chat-token, 18 model-api-key, 1 cloud-api-key
- By path:
  - cloud-access-key `core/.build/ahead-patches/v0.8-merge-prep.patch` 3
  - forge-token `core/.build/ahead-patches/v0.8-merge-prep.patch` 1
  - cloud-access-key `core/.build/ahead-patches/v08-wave-a.patch` 3
  - forge-token `core/.build/ahead-patches/v08-wave-a.patch` 1
  - cloud-access-key `core/.build/ahead-patches/v1x-merge-prep.patch` 3
  - forge-token `core/.build/ahead-patches/v1x-merge-prep.patch` 6
  - chat-token `core/.build/ahead-patches/v1x-merge-prep.patch` 1
  - model-api-key `core/.build/ahead-patches/v1x-merge-prep.patch` 1
  - forge-token `core/.build/ahead-patches/v1x-wave1.patch` 5
  - chat-token `core/.build/ahead-patches/v1x-wave1.patch` 1
  - model-api-key `core/.build/ahead-patches/v1x-wave1.patch` 1
  - forge-token `core/.build/ahead-patches/v1x-wave23.patch` 8
  - chat-token `core/.build/ahead-patches/v1x-wave23.patch` 1
  - model-api-key `core/.build/ahead-patches/v1x-wave23.patch` 1
  - cloud-access-key `core/.build/ahead-patches/worktree-agent-a0f71fd696ed26aa5.patch` 3
  - forge-token `core/.build/ahead-patches/worktree-agent-a26d2258138afe962.patch` 1
  - model-api-key `core/.build/ahead-patches/worktree-agent-a26d2258138afe962.patch` 1
  - forge-token `core/.build/ahead-patches/worktree-agent-a447aeb2c2893761a.patch` 3
  - model-api-key `core/.build/ahead-patches/worktree-agent-a447aeb2c2893761a.patch` 1
  - forge-token `core/.build/ahead-patches/worktree-agent-a8e0aa8bb12c144cf.patch` 2
  - chat-token `core/.build/ahead-patches/worktree-agent-a8e0aa8bb12c144cf.patch` 1
  - forge-token `core/.build/ahead-patches/worktree-agent-a8fbbb9c3b8893d40.patch` 1
  - cloud-access-key `core/.build/review/v0.3-security.md` 1
  - model-api-key `core/e2e/src/an-ar-as-export.test.ts` 1
  - chat-token `core/e2e/src/cy-team-chat.test.ts` 1
  - model-api-key `core/e2e/src/f-clear-list.test.ts` 1
  - forge-token `core/e2e/src/i-j-fix-steps.test.ts` 1
  - forge-token `core/e2e/src/o-r-slack.test.ts` 1
  - chat-token `core/e2e/src/o-r-slack.test.ts` 1
  - model-api-key `core/e2e/src/o-r-slack.test.ts` 1
  - chat-token `core/e2e/src/support/slack.ts` 2
  - forge-token `core/e2e/src/z-ab-spec-route.test.ts` 1
  - forge-token `core/packages/api/src/mask.test.ts` 2
  - chat-token `core/packages/api/src/mask.test.ts` 3
  - model-api-key `core/packages/api/src/mask.test.ts` 1
  - chat-token `core/packages/chat-team/src/config.test.ts` 1
  - forge-token `core/packages/chat-team/src/door.test.ts` 2
  - forge-token `core/packages/heartbeat/src/render.test.ts` 1
  - model-api-key `core/packages/launcher/src/start.test.ts` 1
  - forge-token `core/packages/mcp/src/oauth.test.ts` 2
  - forge-token `core/packages/mcp/src/raise.test.ts` 1
  - cloud-access-key `core/packages/operator-access/src/credentials.test.ts` 3
  - forge-token `core/packages/redactor-presidio/src/presidio.test.ts` 2
  - forge-token `core/packages/seams/src/contract/redactor.ts` 1
  - model-api-key `core/packages/seams/src/contract/redactor.ts` 1
  - forge-token `core/packages/service/src/http.test.ts` 2
  - chat-token `core/packages/service/src/http.test.ts` 1
  - model-api-key `core/packages/service/src/intake/full-line.test.ts` 1
  - model-api-key `core/packages/service/src/intake/intake.test.ts` 1
  - model-api-key `core/packages/service/src/intake/parked.test.ts` 1
  - and 22 more (the pull request body lists more)

## Baseline

- Build as found: passed
- Tests failing in all three runs: 0
- Flaky tests: 0

## Commands

None found.

## Gaps

Checked by the factory service:

- The code-health job is missing: copy the core pack's templates/ci/code-health/ under .github/ and commit it.
- code-health is not a required status check on the default branch, or the forge does not say: check the branch rules by hand.
- The diff-coverage job is missing: copy the core pack's templates/ci/diff-coverage/ under .github/; until it reports, no change would auto-merge.

Reported by the onboarding step:

- `No test command was found.`
- `Detect found no install, build or test commands at the repo root. The pnpm workspace is core/package.json, which CI runs from core/. So the baseline ran nothing, and its build=true and 0 failing/0 flaky reflect an empty run, not a verified build.`
- `The CI commands from core/ (pnpm install --frozen-lockfile, pnpm run build, pnpm run lint, pnpm test) are listed in AGENTS.md from reading the files. They were not run by onboarding.`
- `Tests need Postgres (DATABASE_URL), and some suites need root, sshd, Envoy or nftables. CI runs on the self-hosted runner label asf-ci.`
- `The default onboarding state folder in /tmp was owned by another user and not writable. The scripts were run with ASF_ONBOARD_STATE set to a different folder outside the checkout.`
- `The level script also listed 9 AGENTS.md files under core/packages/curator/fixtures. These are test fixtures, not written by onboarding, and are left out of agentsMd.`

## AGENTS.md files

- `AGENTS.md`

The level is the onboarding step's report of the fixed scripts' output: check it before merging.
