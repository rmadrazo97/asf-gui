---
name: verify-dreamhome
description: How to check a change to app dreamhome. Proposed by onboarding from the fixed scripts' output; certified when a person merges it.
---
# Verify dreamhome

Run these, as the onboarding scripts found them, in this order. A change must add no new failure against the baseline.

- test: `pnpm run test`

## Baseline at onboarding

- Build: not run (no build command detected).
- Tests failing in all three runs: 1. Flaky (quarantined, never deleted): 0.
- Level proposed: 2.
