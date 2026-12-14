# Factory /v1 shapes (the source of truth)

`v1-schemas.json` holds JSON Schemas in two parts. `actions`: the input and output of every **read-only** factory action, plus `explain.json`. `decisions`: the owner's four decisions on the console door (`accept`, `adjust`, `answer`, `cancel`), with the proof the console's server has to send: `nonce`, `userToken` and `signedInAt`. The schemas list `nonce` and `signedInAt` as optional, but on the console door the factory refuses a decision without them. Only the console server sends them (`server/decide.ts`), for a local signed-in request; the browser never calls them directly. It is generated from `@asf/api` in the factory repo (`core/packages/api/src/actions.ts`, `explain.ts`), at the commit named in its `$comment`.

**Never guess a field.** Before reading a field of a `/v1` answer, find it here. If it is not here, the factory does not send it: show "unavailable", or ask for the factory to serve it.

Notes the schemas don't make obvious:
- `status` with `{}` answers `kind: "factory"`. With `{"key": "GH-1"}` it answers `kind: "item"`, and its `events[]` keep `kind`, `wallMs` and `state` under `data`.
- `brief.questions` are plain strings, with the suggested answer in a trailing `[…]`.
- `brief.assumptions` (plain strings) is absent when there are none, never an empty list. A `needsYou` brief row's `assumptionCount` is absent then too, never 0.
- A run's `questions` are `{n, text, recommended}`, and the owner answers all of them in one command: `factory answer KEY 1 --recommended 2 --recommended`.
- `digest` takes `{week: "YYYY-Www"}` only. Its `heartbeat` rows are `{n, label, value, count, note?}`, and `window.weeks: 4` means the numbers cover four weeks.
- `health.export` is `{on, backlog, oldestAgeSeconds}`.

## Regenerate

From a factory checkout with a built `core/packages/api`:

```sh
cp docs/api/gen-schemas.mjs <factory>/core/packages/api/.gen.tmp.mjs
(cd <factory>/core/packages/api && node .gen.tmp.mjs "$PWD" "$(git rev-parse --short=8 HEAD)" > /tmp/v1.json) &&
  cp /tmp/v1.json docs/api/v1-schemas.json
rm <factory>/core/packages/api/.gen.tmp.mjs
```
