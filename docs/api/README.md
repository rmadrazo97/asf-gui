# Factory /v1 shapes (the source of truth)

`v1-schemas.json` holds JSON Schemas in three parts. Its `$comment` names the factory commit; the digest's dashboard fields are spliced in from the commit it names for them (the Inbox factory commit and the dashboard commit were on separate branches when it was written: regenerate from one commit that has both once they merge). Every action is listed with the input the **console door** takes (its `consoleInput` where it differs from the other doors' `input`).
- `actions`: the input and output of every **read-only** factory action, plus `explain.json`. `whoami` takes `{signedInAt?}` on the console: the console server sends the time its GitHub sign-in finished.
- `decisions`: the owner's four decisions on the console door (`accept`, `adjust`, `answer`, `cancel`), with the proof the console's server has to send: `nonce`, `userToken` and `signedInAt`. The schemas list `nonce` and `signedInAt` as optional, but on the console door the factory refuses a decision without them.
- `runControl`: `retry`, `close` and `kill` on the console door. They change things too; the factory checks the signed-in person's level (the user token goes in the `x-asf-user-token` header, never in the body). `kill`'s input is `{key} | {app} | {all: true}`, and the console sends `{key}` only. `close` needs a `reason`.

Only the console server sends the `decisions` (`server/decide.ts`), for a local signed-in request; the browser never calls them directly. The `runControl` actions are vendored ahead of the console server's `/_console/act` (Inbox PR A2): nothing sends them yet, and when something does it will be that server, never the browser. The file is generated from `@asf/api` in the factory repo (`core/packages/api/src/actions.ts`, `explain.ts`), at the commit named in its `$comment`.

**Never guess a field.** Before reading a field of a `/v1` answer, find it here. If it is not here, the factory does not send it: show "unavailable", or ask for the factory to serve it.

Notes the schemas don't make obvious:
- `status` with `{}` answers `kind: "factory"`. With `{"key": "GH-1"}` it answers `kind: "item"`, and its `events[]` keep `kind`, `wallMs` and `state` under `data`.
- `brief.questions` are plain strings, with the suggested answer in a trailing `[…]`.
- `brief.assumptions` (plain strings) is absent when there are none, never an empty list. A `needsYou` brief row's `assumptionCount` is absent then too, never 0.
- A run's `questions` are `{n, text, recommended}`, and the owner answers all of them in one command: `factory answer KEY 1 --recommended 2 --recommended`.
- `digest` takes `{week: "YYYY-Www"}` only. Its `heartbeat` rows are `{n, label, value, count, note?}`, and `window.weeks: 4` means the numbers cover four weeks.
- `digest`'s dashboard fields (`window.mergedInWeek`, `ended`, `takenBack`, `spend`, `steps`, `failedRuns`) are optional and always the strict week, also on a `weeks: 4` answer and under `countsOnly`. `steps` has per-app rows plus one `app: null` row per kind (its median is computed from the raw values: never add or average the per-app rows). `spend[].model` is null for run-less steps. `takenBack` is as of now.
- `health.export` is `{on, backlog, oldestAgeSeconds}`.
- `needs-you` rows: `title` is optional on `question`, `raised`, `blocked` and `level-wait` (an agent item's title shows only on the CLI and the console door), and `failed-triage` and `session-branch` have none. `session-pr`'s `key` may be null; `session-review`'s may not.
- `needs-you` `failed-run` rows may carry `prMerged`: the run's pull request was merged on GitHub all the same. The factory sends only `true`; absent means not merged, not looked up yet, or an older factory. It was added to `v1-schemas.json` by hand, ahead of the factory repo's schema change for `prMerged` (`core/packages/api/src/actions.ts`): regenerating from a factory commit without that change drops it. Once that change is on the factory's main, regenerate from it and drop this note.
- `history` pages with `before`, the `next` of the page before; `next` is null on the last page. A row's `title` is null when the door may not show it.

## Regenerate

From a factory checkout with a built `core/packages/api`:

```sh
cp docs/api/gen-schemas.mjs <factory>/core/packages/api/.gen.tmp.mjs
(cd <factory>/core/packages/api && node .gen.tmp.mjs "$PWD" "$(git rev-parse --short=8 HEAD)" > /tmp/v1.json) &&
  cp /tmp/v1.json docs/api/v1-schemas.json
rm <factory>/core/packages/api/.gen.tmp.mjs
```
