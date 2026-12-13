# Answer questions and decide on items from the console panel

## Goal

The owner can answer a run's questions and make owner decisions (Accept, Adjust, Cancel) from the item detail panel, on the local machine, instead of copying a command into a terminal. The console server sends each decision to the factory's console decision door (GH-115) with its own console API token and the owner's proof of sign-in. Remote viewers, the owner included, keep today's read-only panel. When the factory does not advertise the console door, or the server holds no fresh owner sign-in, the panel stays exactly as it is today.

## Today

- `src/components/ItemDetailPanel.tsx` shows the item, its steps and diagram. When the run waits on `answer` it lists `QuestionCard`s and one copy-the-command line (`answerAllCommand` in `src/commands.ts`). When it waits on `accept` it lists `BriefQuestionCard`s (suggested answers parsed from `brief.questions` by `briefQuestions` in `src/inbox.ts`) and the accept command to copy. A note says the console is read-only.
- `src/components/QuestionCard.tsx` shows the question, the recommended answer and the command fragment. No input fields.
- `server/proxy.ts` forwards only read-only actions (`ALLOWED_ACTIONS`, plus GET explain.json) with the console API token. `hostOk` returns `{ ok: true, email: null }` only for a loopback Host with no Cloudflare header (`cf-connecting-ip`, `cf-ray`, `cf-access-jwt-assertion`); remote requests carry a verified email. Every POST passes `checkPostHeaders` and `jsonBodyOk` in `server/guard.ts`. `GET /_console.json` returns `{ apiPort }`, plus `email` for remote requests.
- `docs/api/v1-schemas.json` is generated at factory commit fad2d5be by `docs/api/gen-schemas.mjs`, which skips every mutating action. It has no input or output shape for the decision actions. Its `/v1/config` output already has `decisionDoors: { doors: ("cli"|"console"|"mcp"|"chat")[], origin }`; `src/api.ts` `ConfigResponse` does not mirror it yet.
- The console has no GitHub sign-in and sets no cookie (`docs/security.md`).
- `AGENTS.md` and `docs/security.md` describe the console as read-only.

## Change

### 1. Schemas first (blocking)
- Regenerate `docs/api/v1-schemas.json` from factory main at bbc349c8 or later (GH-115 parts 1 to 3). Change `gen-schemas.mjs` so it keeps the four console-door decision actions (answer, accept, adjust, cancel) with their `consoleInput` and output, alongside the read-only ones; update the `$comment` commit and `docs/api/README.md` (which decision actions are listed and why).
- Every request and response field below is taken from that file: the factory path of each action, its normal input (item key, answers, note, and so on), the added `nonce`, `userToken` and `signedInAt`, where the nonce sits in the item status output, and any status or config field that advertises the door. If the regenerated file lacks any of these, the build stops and reports it; it does not guess.
- Mirror the needed shapes in `src/api.ts` (decision inputs and outputs, `ConfigResponse.decisionDoors`, the item nonce field) and add fixtures from the real shapes.

### 2. Console server write routes (`server/decide.ts`, wired in `server/proxy.ts`)
- New POST routes outside `/v1`, one per action: `/_console/decide/answer`, `/_console/decide/accept`, `/_console/decide/adjust`, `/_console/decide/cancel`. The `/v1` allowlist stays read-only.
- Order of checks, each failing request answering a JSON `{ error }` and forwarding nothing to the factory:
  1. Loopback only: the request must have reached `run` with `access.email === null` (loopback Host, no Cloudflare header). Anything else gets 403 `writes are local only`. A request carrying `cf-connecting-ip`, `cf-ray` or `cf-access-jwt-assertion` is refused even with a loopback Host.
  2. The existing POST guard (Host, Origin or Referer, JSON content type, strict JSON, size limit).
  3. Body validation: `key` matches the tracker key pattern and the fields match the action's normal input in the schema; unknown fields are refused with 400.
  4. Owner proof: the server's owner session (below) must hold a user token signed in under 8 hours ago; else 401 `sign in required`.
  5. Factory token present, else 503 as today.
- The server then reads the item's nonce by POSTing `/v1/status` with `{ key }` itself, builds the `consoleInput` (normal input + `nonce` + `userToken` + `signedInAt`) and POSTs it to the action's factory path with the console API token. The factory's status code and body come back, redacted of the console token and the user token. The browser never sends or receives the nonce, the user token or the console token.
- Owner session: a small server-side provider `ownerSession(): { userToken, signedInAt } | null` passed in `ProxyOptions` (tests stub it). This change does not add a GitHub sign-in flow; the default provider returns null, so the controls stay hidden until a sign-in feature fills it (see Risks).
- `GET /_console.json` adds `decide: true` only for a loopback request whose owner session is fresh; otherwise the field is absent. Remote responses never carry it.
- Log lines stay method, path, status only.

### 3. Panel controls (`src/components/`)
- Write mode is on only when both hold: the door is advertised (`/v1/config` `decisionDoors.doors` includes `console`, or the status field the regenerated schema defines for it) and `/_console.json` says `decide: true`. Otherwise the panel renders exactly today's cards and commands, and no input or decision button exists in the DOM.
- **Answer form** (run waits on `answer`): each `QuestionCard` gets a labelled textarea (label "Answer to Q<n>"), prefilled with the recommended answer. One Submit sends every answer in one request to `/_console/decide/answer`. While sending: Submit disabled with a busy label, fields read-only, `aria-busy`. On failure: an inline `role="alert"` error under the form (field-level when the response names a question), the typed answers kept, Submit enabled again to retry. On success: a success state replaces the form ("Answers sent"), and the item reloads. An empty answer is caught before sending with an error next to that field.
- **Accept** (run waits on `accept`): opens a dialog with the whole brief (title, intent, acceptance, questions with suggested answers, route) and a field "Type <KEY> to confirm". Confirm stays disabled until the text equals the key exactly (case-sensitive, no trimming beyond what the user typed). Confirm sends an accept decision.
- **Adjust**: opens a form with the brief's questions as editable fields, prefilled with the suggested answers, and two actions: "Accept with these answers" (sends the adjust decision with the answers, behind the same type-the-key confirm) and "Send back" (requires a non-empty note and sends the adjust decision with the note). Which adjust fields carry answers and note comes from the schema.
- **Cancel**: a destructive-styled button opening a confirm dialog titled with the item key and title ("Cancel GH-120?"), with a destructive Confirm and a default-focused Keep button. Escape, the Keep button or a click outside closes it and sends nothing. Confirm sends the cancel decision.
- Dialogs: focus is trapped and returned to the opening button; Escape inside a dialog or field does not close the panel (the panel's Escape handler already ignores inputs; extend it to ignore open dialogs). Every decision shows the same progress, inline error with retry, and success states as the answer form.
- A small client module (`src/decide.ts`) builds the request bodies and calls the routes; components stay presentational.
- The read-only note at the bottom changes to say that decisions here work only on this machine when write mode is on; otherwise it stays as today.

### 4. Docs
- `AGENTS.md`: the console stays read-only except the four owner decisions, local only, through `/_console/decide/*`. `docs/security.md`: the write routes, the loopback-only rule, the owner proof and which tokens stay on the server.

## Decisions

- **Local machine only** (answer 2): the write routes accept loopback requests only; a signed-in remote owner stays read-only. The brief's remote-owner idea is left for a later item with its own security review.
- **Schema source** (answer 1): regenerate from factory bbc349c8 or later and keep the decision actions; stop rather than guess any missing field.
- **Server sends, browser never holds secrets** (answer 1): the console server adds the nonce, the user token and `signedInAt`; it fetches the nonce itself right before each call, so it is fresh and never needs to travel through the browser.
- **Advertisement**: `/v1/config` already has `decisionDoors.doors`; `console` in it means the door is open. A status field is used too if the regenerated schema defines one. Reason: the brief names both, and the config field exists today.
- **Separate route prefix** `/_console/decide/*`: keeps the `/v1` allowlist and its tests read-only, and makes the write surface easy to audit.
- **Owner sign-in is a dependency, not built here** (assumption): the console has no GitHub sign-in today and the brief does not ask for one. Building OAuth needs choices the brief and answers do not settle (client id, callback, storage). The server takes the proof from an injected provider; with none, write mode is off and the panel is today's.
- **Criteria changes**: criterion 1 and criterion 6 also depend on a fresh owner sign-in, because the factory refuses a decision without the 8-hour proof (answer 1); without that condition the criteria could not pass.
- **Cancel wording**: the button says "Cancel item"; whether that kills the run or closes the item is the factory's choice per the cancel action's schema.

## Out of scope

- A GitHub sign-in flow on the console (needed before write mode can turn on in real use).
- Any write from a remote (Cloudflare Access) viewer, including the owner.
- Other writes: merge, pause, request, config edits.
- Changing `.factory/`, `.github/` or CODEOWNERS.

## Acceptance criteria

- With the decision endpoint advertised and a fresh owner sign-in held by the console server, each question card shows a labelled answer field prefilled with the suggested answer, and one Submit sends all answers in a single request whose shape matches docs/api/v1-schemas.json.
- While submitting, the form shows progress. On a failed request it shows an inline error, keeps the entered answers and allows retry. On success it shows a success state.
- Accept shows the full brief and stays disabled until the owner types the item's key exactly. Confirming sends an accept decision through the console server route.
- Adjust lets the owner edit the question answers and then accept, or send the brief back with a note. Each path sends the matching decision.
- Cancel opens a confirm dialog styled as destructive that names the item. Nothing is sent until it is confirmed, and dismissing the dialog sends nothing.
- When neither /v1/status nor /v1/config advertises the decision endpoint, or the console server holds no owner sign-in under 8 hours old, the panel shows today's copy-the-command cards and no write controls.
- Write routes accept requests only from loopback. Non-loopback requests and requests carrying cf-connecting-ip, cf-ray or cf-access-jwt-assertion are rejected with an error, forwarding nothing to the factory.
- Remote viewers, including a signed-in owner, see the panel read-only, with no working answer or decision controls.
- Automated tests cover the answer form, the confirm dialogs, the loopback-only write rule, and the fallback when the endpoint is absent.

## Tests

- Criterion 1: `src/components/QuestionCard.test.tsx` and `ItemDetailPanel.test.tsx` render with an advertised config fixture and `decide: true`; assert a labelled field per question with the recommended text; submit and assert exactly one fetch to `/_console/decide/answer` whose body validates against the regenerated input schema (test validates with the schema file, minus the server-added fields).
- Criterion 2: stub fetch to hang, fail (500 and network error) and succeed; assert busy state, `role="alert"` error with answers kept and Submit enabled, retry sending again, then the success state.
- Criterion 3: open Accept; assert brief title, intent, acceptance and questions shown; Confirm disabled for empty, lower-case and partial keys, enabled for the exact key; one request to `/_console/decide/accept`.
- Criterion 4: Adjust with edited answers sends the adjust body with answers; Send back with an empty note is blocked, with a note sends the adjust body with the note.
- Criterion 5: Cancel dialog has the destructive style and the item key; Escape, Keep and outside click send nothing (fetch not called); Confirm sends one cancel request.
- Criterion 6: config without `console` in `decisionDoors`, and `decide` absent, each render today's copy cards and no input, textarea or decision button.
- Criterion 7: new `server/decide.test.ts` on a Unix socket with a stub factory fetch: loopback request with fresh session forwards status-then-decision with the console token, nonce, userToken and signedInAt; non-loopback Host, each Cloudflare header on a loopback Host, a remote verified owner, a stale (8h+) or missing session, a bad Origin and a non-JSON body are each refused with an error and the stub records no decision call. Responses never contain either token.
- Criterion 8: `/_console.json` for a remote request has no `decide`; the panel rendered with a remote email shows no controls.
- Criterion 9: the above files run in `pnpm test`; `pnpm build`, `pnpm lint`, `pnpm typecheck` stay green.

## Risks

- **Write mode is dormant until a sign-in exists**: without an owner session provider the feature never turns on in real use. A follow-up item must add the GitHub sign-in that fills it. A reviewer should confirm this is acceptable for merge.
- **Schema drift**: the build depends on the regenerated schema; check the `$comment` commit and that the generator change keeps only the four console-door decision actions.
- **Security surface**: review `server/decide.ts` order of checks (loopback before anything else), that no Cloudflare-headed request passes, that tokens are redacted from responses and logs, and that no CORS header is added.
- **Panel Escape handling**: an open dialog must not close the panel, and the panel's Escape must not cancel a dialog mid-send.
- **Stale nonce or double submit**: the server fetches the nonce per call and the UI disables buttons while sending; a factory refusal for a used nonce shows as an inline error with retry.
