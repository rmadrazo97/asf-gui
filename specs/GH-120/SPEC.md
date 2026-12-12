# Let the owner answer questions and decide on items from the console panel

One line: when the factory advertises its owner-decision action, the item panel gets an answer form and Accept, Adjust and Cancel buttons. These go through new console server write routes that take requests from loopback only. Everywhere else, the copy-the-command cards stay as they are.

## Goal

Today the owner copies `factory answer` and `factory accept` commands from the item panel into a terminal. After this change, an owner sitting at the factory machine can do the same from the panel: answer a brief's questions in place, and accept, adjust (change answers and accept, or send back with a note) or cancel an item. Every call goes through the console's own server, which adds the token. Every field comes from `docs/api/v1-schemas.json`. Remote viewers keep a read-only panel.

## Precondition for the build (blocking)

This spec is built only once `docs/api/v1-schemas.json` on the branch holds the owner-decision action from GH-115 (input and output schemas for accept, adjust, send-back and cancel), and the field in the `/v1/status` or `/v1/config` output that advertises it. Both come from the regenerated schema (answers 1 and 2). If either is missing when the build starts, the build stops and reports that. It must not guess a path, field, enum value or response shape. Below, these names stand in for the real ones: **the decision action** (its `/v1/...` path from the schema), **the decision input** (its input schema, one variant per decision) and **the availability field**.

The build also starts from current asf-gui main, which per answer 3 already includes GH-109 (`server/remote.ts`, which verifies Access JWTs). This checkout's snapshot does not have that file yet.

## Today

- `server/proxy.ts`: node:http door bound to `127.0.0.1`. `hostOk` rejects non-loopback `Host` headers (DNS-rebinding guard). Only `ALLOWED_ACTIONS` (seven read-only POST actions) and `EXPLAIN_PATH` (GET) are forwarded, with the bearer token added server-side. `forward` passes no browser headers upstream and redacts the token from responses. `GET /_console.json` returns `{apiPort}`.
- `server/main.ts`: prints "(read-only)" at startup.
- `src/components/ItemDetailPanel.tsx`: on wait `answer` it shows the one `factory answer KEY 1 --recommended ...` command and a `QuestionCard` per run question. On wait `accept` it shows a `BriefQuestionCard` per brief question and the `factory accept KEY` command. It ends with "The console is read-only" and has no write controls.
- `src/components/QuestionCard.tsx`: read-only cards with the recommended or suggested answer and command fragments. `src/commands.ts` builds the commands.
- `src/inbox.ts` (`briefQuestions`, `runQuestions`) parses questions. Brief questions are strings with the suggested answer in a trailing `[...]` (`docs/api/README.md`).
- `src/api.ts` and `src/live.ts`: typed `/v1` reads (status and config every 15 s).
- `AGENTS.md` and `docs/pitch.md` describe the console as read-only, with "never call a `/v1` route that changes state".

## Change

### Server (`server/proxy.ts`, maybe a new `server/writes.ts`, `server/main.ts`)
- Add a separate write allowlist that holds only the decision action, forwarded with POST through the same `forward` (token added server-side, no browser header passed on, response redacted, 64 KB body cap). The read allowlist does not change.
- Write gate (answer 3). A write route forwards only when **all** of these hold:
  - the socket's remote address is loopback (127.0.0.0/8 or ::1);
  - `hostOk` passes;
  - the request carries none of `cf-connecting-ip`, `cf-ray` or `cf-access-jwt-assertion`.
  Otherwise the route answers 403 `{"error":"writes are only allowed from this machine"}` and nothing reaches the factory. A verified Access session, including the owner's, does not open writes in this change.
- Check the body before forwarding: it must be a JSON object and must validate against the decision input schema. Validation is hand-written against the vendored schema's required fields and enums, with no new dependency. A body that fails gets 400 and nothing is forwarded.
- A CSRF guard for writes: require `content-type: application/json`, and reject a present `Origin` that is not the console's own loopback origin.
- `GET /_console.json` adds `writes: boolean`, worked out per request with the same gate. The browser uses it only to decide whether to show write controls. The server enforces the gate on its own.
- The startup line no longer says "(read-only)". It says that writes are allowed from this machine only.

### Client
- `src/api.ts`: types for the decision input and output and the availability field, copied from the schema.
- `src/live.ts`: read the availability field from status or config. If it is absent or has an unknown value, the action is not available.
- New `src/decisions.ts`: pure builders from form state to each decision input variant, plus a `postDecision` call to the console route that returns `{ok, data} | {ok:false, error}`.
- `ItemDetailPanel.tsx`: write controls render only when the action is available **and** `_console.json` says `writes: true`. Otherwise the panel renders exactly as today.
  - **Answer form** (Part 1): each question card gets a labelled text field (`<label>` tied to the field) prefilled with the recommended or suggested answer. One Submit sends every answer in one request. While sending, the button is disabled and shows "Sending..." with `aria-busy`. On failure, an inline error (`role="alert"`) appears next to the form, the typed answers stay, and Submit works again. On success, a success message appears and the panel's item detail reloads. This covers whichever question kinds (run questions on wait `answer`, brief questions on wait `accept`) the decision input supports. Any kind it does not support keeps its copy cards.
  - **Accept**: opens a dialog that shows the whole brief (title, intent, acceptance list, questions with the answers that will be used). Its Confirm stays disabled until the typed text equals the item key exactly (case-sensitive, no trimming). Confirm sends the accept decision.
  - **Adjust**: opens a dialog with editable answers to the brief's questions and two paths. "Accept with these answers" sends the accept-with-answers (adjust) decision. "Send back" needs a non-empty note and sends the send-back decision.
  - **Cancel**: opens a confirm dialog styled as destructive (red, `variant="destructive"`) whose text names the item key and title. Confirm sends the cancel decision. Closing it (Escape, Close, clicking outside) sends nothing.
  - Every dialog shows the same progress, inline error with retry and success states as the answer form.
- Dialog: add a shadcn/ui `dialog` piece under `src/components/ui/`. `@radix-ui/react-dialog`, or the radix package the repo already uses for collapsible, is allowed with a reason in the PR.
- Masked question and answer text is sent only as JSON field values. It never goes into a command string.

### Docs
- `AGENTS.md`, `README.md` and `docs/api/README.md`: replace the "read-only, always" rule with: read-only except the decision action, which is allowed from loopback only. The token rules stay.

## Decisions

- **The schema gates the build** (answer 1): no field is guessed. Until the regenerated schema is on the branch, there is nothing to build.
- **Availability signal** (answer 2): only the field the regenerated schema adds to status or config. If it is absent or unknown, the action is not available.
- **Writes are loopback-only for now** (answer 3): non-loopback requests and any request with Cloudflare headers are refused, even from the owner. The owner-email rule is a follow-up item.
- **Criteria changed** (from answer 3): the owner-email remote write rule (criteria 7, 8 and 9 of the brief) became loopback-only. Criterion 8 now applies to every remote viewer.
- `_console.json` tells the browser whether to show controls, so the UI matches the gate. The server is still the authority.
- A failed submit keeps the form state in React state, so nothing typed is lost.
- Assumption: if the decision input has no variant for one question kind, those questions keep today's copy cards.

## Out of scope

- Remote writes for the owner through Cloudflare Access (a follow-up on GH-109).
- Merge, pause, kill-switch or config edits.
- Changing the factory API or the schema generator.
- Removing the copy-the-command cards (they stay as the fallback).

## Acceptance criteria

- With the decision endpoint advertised, each question card shows a labelled answer field prefilled with the suggested answer, and one Submit sends all answers in a single request whose shape matches docs/api/v1-schemas.json.
- While submitting, the form shows progress. On a failed request it shows an inline error, keeps the entered answers and allows retry. On success it shows a success state.
- Accept shows the full brief and stays disabled until the owner types the item's key exactly. Confirming sends an accept decision through the console server route.
- Adjust lets the owner edit the question answers and then accept, or send the brief back with a note. Each path sends the matching decision.
- Cancel opens a confirm dialog styled as destructive that names the item. Nothing is sent until it is confirmed, and dismissing the dialog sends nothing.
- When neither /v1/status nor /v1/config advertises the decision endpoint, the panel shows today's copy-the-command cards and no write controls.
- Write routes accept requests only from loopback. Non-loopback requests and requests carrying cf-connecting-ip, cf-ray or cf-access-jwt-assertion are rejected with an error, forwarding nothing to the factory.
- Remote viewers, including a signed-in owner, see the panel read-only, with no working answer or decision controls.
- Automated tests cover the answer form, the confirm dialogs, the loopback-only write rule, and the fallback when the endpoint is absent.

## Tests

- `src/decisions.test.ts`: each builder's output validates against the decision input schema read from `docs/api/v1-schemas.json` (criteria 1, 3, 4).
- `src/components/ItemDetailPanel.test.tsx` (or a new `DecisionForms.test.tsx`), with fixtures built from the schema:
  - labelled prefilled fields and one fetch per Submit carrying every answer (1);
  - pending, rejected and resolved fetch stubs show progress, an inline error with the typed text kept and retry working, and success (2);
  - Accept's Confirm is disabled until the exact key is typed (a wrong case stays disabled), and confirming sends an accept (3);
  - both Adjust paths send their decision, and send-back needs a note (4);
  - the Cancel dialog names the item and has the destructive style, and dismissing it leads to zero fetch calls (5);
  - with no availability field, the output matches today's cards with no form controls (6);
  - with `writes: false`, there are no enabled controls (8).
- `server/proxy.test.ts`: a write from loopback is forwarded with the token. Non-loopback, each Cloudflare header, a bad Origin, a non-JSON body and a body that fails the schema each get 4xx with the upstream stub never called. Read routes are unchanged. `_console.json` `writes` follows the same gate (7, 8).
- `pnpm test`, `pnpm build` and `pnpm lint` pass (9).

## Risks

- **Security**: this is the console's first write path. Check the gate in `server/proxy.ts`: socket address versus headers, the Cloudflare headers, the Origin check, and that writes never share the read allowlist.
- If Cloudflare Tunnel (GH-109) connects from loopback, the socket address alone looks local. The header check is what refuses it, so test each header.
- Schema drift: if the factory changes the decision input, the vendored schema and the builders must move together.
- Docs and AGENTS.md now allow one write. Make sure the wording stays narrow.
