---
name: verify-jym-mudanzas
description: How to check a change to app jym-mudanzas. Proposed by onboarding from the fixed scripts' output; certified when a person merges it.
---
# Verify jym-mudanzas

Run these, as the onboarding scripts found them, in this order. A change must add no new failure against the baseline.

- test: `npm run test`

## Baseline at onboarding

- Build: passed.
- Tests failing in all three runs: 0. Flaky (quarantined, never deleted): 0.
- Level proposed: 2.
