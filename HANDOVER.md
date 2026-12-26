# Handover

Proposed by the factory when app `dreamhome` was onboarded (ASF-1). It is yours: edit it in ordinary pull requests.
Handover is not a phase. Your people lead changes from the first month; these four checks confirm it.

## Exit checks

| Check | Scope | State | Evidence |
|---|---|---|---|
| Client-led change | `dreamhome` | open | the item’s run links |
| Teach-back | `dreamhome` | open | "Done, date" and the gap links |
| Client primary | all apps | open | the window’s digests |
| Two owners | all apps | open | `CODEOWNERS` for `.factory/**` names two client people, each of whom led a client-led change |

Exit with open checks is allowed: they stay listed here, and the exit pull request empties `mergeTiers.autoMerge`.
Add the per-app rows for each app you onboard later.

## Owners

The people named for `.factory/**` in `CODEOWNERS`. With none active for 8 weeks, nothing auto-merges.

## Where things live

- Nightly dump: the storage named in the deploy config; the key is in your vault.
- Image: the pinned digest in your registry.

## Next intentions

- (yours to write)
