# Factory /v1 shapes (the source of truth)

`v1-schemas.json` holds JSON Schemas in three parts, and one table. Its `$comment` names the factory commit. Every action is listed with the input the **console door** takes (its `consoleInput` where it differs from the other doors' `input`).
- `actions`: the input and output of every **read-only** factory action, plus `explain.json`. `whoami` takes `{signedInAt?}` on the console: the console server sends the time its GitHub sign-in finished.
- `decisions`: the owner's four decisions on the console door (`accept`, `adjust`, `answer`, `cancel`), with the proof the console's server has to send: `nonce`, `userToken` and `signedInAt`. The schemas list `nonce` and `signedInAt` as optional, but on the console door the factory refuses a decision without them.
- `runControl`: what the console server's `/_console/act` forwards on the console door: `retry`, `close` and `kill`, and `request`, `pause` and `resume`. They change things too; the factory checks the signed-in person's level (the user token goes in the `x-asf-user-token` header, never in the body). `kill`'s input is `{key} | {app} | {all: true}`, and the console sends `{key}` only. `close` needs a `reason`. `request` takes `{app, text, design?}`, `design` being `{kind: "html", body}` with a body of at most 32 KiB (the factory checks the cap in UTF-8 bytes).
- `roles`: not a schema but the factory's table of what each action needs once `access.fromGitHub` is on (`ACTION_ROLES` in `core/packages/api/src/roles.ts`): `order` is GitHub's five roles weakest first, `scopes` the four scopes, and `actions` one row per action (`{scope, role?, orFactory?, rowsByApp?, andApp?, target?}`, or `{byInput: {...}}` for `kill` and `resume`). Security & access's "What each role may do" is built from it; `src/api.test.ts` checks `src/access.ts`'s `ACT_NEEDS` against it.

Only the console server sends the `decisions` and the `runControl` actions (`server/decide.ts`), for a local signed-in request; the browser never calls them directly. The file is generated from `@asf/api` in the factory repo (`core/packages/api/src/actions.ts`, `explain.ts`), at the commit named in its `$comment`.

**Never guess a field.** Before reading a field of a `/v1` answer, find it here. If it is not here, the factory does not send it: show "unavailable", or ask for the factory to serve it.

Notes the schemas don't make obvious:
- `status` with `{}` answers `kind: "factory"`. With `{"key": "GH-1"}` it answers `kind: "item"`, and its `events[]` keep `kind`, `wallMs` and `state` under `data`.
- `status {key}` may carry `deploy: {state, sha}` on a merged item: `state` is `passed`, `failed` (failed or cancelled), `pending`, `skipped`, `none` (no check named `deploy`) or `unknown` (the forge read failed; never a pass), and `sha` the full merge commit. Absent when not merged, with no merge SHA, or on an older factory. Display only.
- `brief.questions` are plain strings, with the suggested answer in a trailing `[…]`.
- `brief.assumptions` (plain strings) is absent when there are none, never an empty list. A `needsYou` brief row's `assumptionCount` is absent then too, never 0.
- A run's `questions` are `{n, text, recommended}`, and the owner answers all of them in one command: `factory answer KEY 1 --recommended 2 --recommended`.
- `digest` takes `{week: "YYYY-Www"}` only. Its `heartbeat` rows are `{n, label, value, count, note?}`, and `window.weeks: 4` means the numbers cover four weeks.
- `digest`'s dashboard fields (`window.mergedInWeek`, `ended`, `takenBack`, `spend`, `steps`, `failedRuns`) are optional and always the strict week, also on a `weeks: 4` answer and under `countsOnly`. `steps` has per-app rows plus one `app: null` row per kind (its median is computed from the raw values: never add or average the per-app rows). `spend[].model` is null for run-less steps. `takenBack` is as of now.
- `health.export` is `{on, backlog, oldestAgeSeconds}`.
- `needs-you` rows: `title` is optional on `question`, `raised`, `blocked` and `level-wait` (an agent item's title shows only on the CLI and the console door), and `failed-triage` and `session-branch` have none. `session-pr`'s `key` may be null; `session-review`'s may not.
- `needs-you` `failed-run` rows may carry `prMerged`: the run's pull request was merged on GitHub all the same. The factory sends only `true`; absent means not merged, not looked up yet, or an older factory.
- `context/files` (`contextFiles`) takes `{app, q?}`; `q` is 1 to 200 code points, so send no `q` for an empty search. A row's `path` is repo-relative and already holds the app's root (`apps/web/AGENTS.md`): send it back verbatim to `context/file`, and link it on GitHub as `<repo>/blob/<commit>/<path>`, never root + path. A short row's `path` is a display name (`<KEY>/<kind>-<seq>.md`, or `<KEY> (run <8 hex>)/…` when two runs of one key clash) and is opened by `{app, step}`. `step` is on short rows only, `staleAfter` and `overdue` on long rows only, `snippet` only with `match: "text"` (a name match has none). `commits.shared` is the app's commit when the app's repo is the control repo at its root; null only when that repo could not be read. A `leftOut` row does not open, except `no-room`, which the factory reads on its own when opened. A medium file past its 30 days is still listed and opens; `expiresAt` says until when agents were handed it.
- `context/file` (`contextFile`) takes `{app, scope, path}` or `{app, step}`, nothing else. A git file always has `commit`; a step report never does. An unknown app, a path that is not a listed readable row, another app's step and an expired report all answer 404 `not-found` with a message other than "no such action"; a factory without the action answers 404 "no such action".
- `config.context` is `{autoMerge}` (the policy's `spec.context.autoMerge`), absent on an older factory or with no applied config.
- `pipeline` (POST `/v1/pipeline`, `{app}`): its types are in `src/pipelineApi.ts`; `src/api.test.ts` checks `src/fixtures/v1-pipeline.ts` against the schema.
- `skills` (POST `/v1/skills`, `{app}`): its types are in `src/skillsApi.ts`; `src/api.test.ts` checks `src/fixtures/v1-skills.ts` against the schema. `skillsTruncated` is true when the factory cut the skills list at its cap; a skill's `bytes` may be null (size unknown: the screen leaves it out), and a tool's `allowed` is null when `ceilings.tools` does not gate it (no label).
- `machines` (POST `/v1/machines`, `{}`): limactl's VMs on the factory's machine. `reason` is `not-local`, `no-lima` or `failed` when the list is empty or partial; every size, usage and isolation field may be null. Types in `src/machinesApi.ts`; `src/api.test.ts` checks `src/fixtures/v1-machines.ts` against the schema.
- `operations` (POST `/v1/operations`, `{}`): served only while the applied tree is OFS; a legacy tree answers 404 "no such action" (shown as "Not reported"). `operations` is what is in force (the emergency flags OR the code), `code` the applied `x-asf.operations` as written (an absent key: the default applies), `drift.items` are `{check, level, app?, reason}`. Today's run count is `status.dailyRuns`, not here. Types in `src/settingsApi.ts`; `src/api.test.ts` checks `src/fixtures/v1-operations.ts` against the schema.
- `agents` (POST `/v1/agents`, `{app}`): the factory's agents as workers. Types in `src/agentsApi.ts`; `src/api.test.ts` checks `src/fixtures/v1-agents.ts` against the schema. `live` is a list (up to four steps), `writeScope` is `'repo'`, a list of globs or null (publishes nothing), `sandbox.delivered` is `{isolation, egress}` or null (no sandbox configured), and a `problem` on a charter or layer says why its text is withheld.
- `access/people`, `access/checks`, `access/decisions` (POST, Security & access): on the cli and console doors, not MCP. They follow `config.access.fromGitHub` (`{fromGitHub}`, absent on an older factory): off, `accessPeople` answers `fromGitHub: false` with the owner only and empty lists, and GitHub is not read; on, the factory refuses a console call that names no signed-in person (422 `refused`, rule `sign-in-again`). The console server sends them as `server/proxy.ts` `PERSON_READS` says. `accessPeople` and `accessDecisions` cut their rows to the apps the reader holds a role on and count the rest (`hiddenApps`, `hidden`), never naming them. `accessChecks` carries codes and public IDs only; the console's own App secret file states are in `/_console.json` (`signIn.web`, `review.secret`), not here.
- `whoami.roles` (`{factory, apps, unreadable?}`) is GitHub's role per app and on the control repo, for a signed-in person; absent otherwise.
- `needs-you` `context-pr` rows are the notes a run taught its app, in their own pull request beside the code's (`codePrNumber`); `state: "lost"` when that pull request or branch is gone.
- `review/card` (`reviewCard`, `{key}`) is listed for RV-C1 and not allowed through the console server yet.
- `history` pages with `before`, the `next` of the page before; `next` is null on the last page. A row's `title` is null when the door may not show it.

## Regenerate

The file is generated at factory commit 53a1508a, the factory's main once Security & access SA-1 (#313), SA-5 (#324) and SA-6 (#327) merged; they brought the three `access/*` reads, `config.access` and `whoami.roles`. From this commit the generator also writes the `roles` table (from `dist/roles.js`).

From a factory checkout with a built `core/packages/api`:

```sh
cp docs/api/gen-schemas.mjs <factory>/core/packages/api/.gen.tmp.mjs
(cd <factory>/core/packages/api && node .gen.tmp.mjs "$PWD" "$(git rev-parse --short=8 HEAD)" > /tmp/v1.json) &&
  cp /tmp/v1.json docs/api/v1-schemas.json
rm <factory>/core/packages/api/.gen.tmp.mjs
```
