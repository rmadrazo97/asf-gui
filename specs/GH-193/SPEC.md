# Let the local console sign in with GitHub and decide on plans

The local console gets a GitHub device sign-in and four decision controls (answer, accept, adjust, cancel). The console server holds every secret. The remote address stays read-only.

## Goal

The owner wants to answer questions and accept, adjust or cancel plans in the console, without copying commands into a terminal. On this computer only, the owner signs in with GitHub the same way as the CLI's device sign-in, and then decides in the item panel. Each decision is bound to the exact plan version they saw. This replaces GH-120, whose plan did not include sign-in.

## Today

- `server/proxy.ts` is a read-only door. It forwards seven POST actions (`ALLOWED_ACTIONS`) and GET `explain.json` with one bearer token, read once at start (`readToken`, `settings.tokenFile`). Every other `/v1` path gets 404. `redact` takes the token out of upstream bodies. Log lines hold only the method, path and status.
- `hostOk` in `server/proxy.ts` sorts requests. A loopback Host with no Cloudflare header (`CLOUDFLARE_HEADERS`) gets `{ok, email: null}`. A remote request needs a verified Cloudflare Access email. `isRemoteRequest` in `server/guard.ts` checks the remote hostname.
- `server/guard.ts` checks every POST (Host, Origin or Referer, JSON only). It provides `sessionCookie`/`sessionCookieFor` (HttpOnly, SameSite=Strict, Path=/, no Domain, Secure on the remote host). Nothing sets a cookie yet.
- `server/settings.ts` has `--token-file` / `ASF_API_TOKEN_FILE` / `~/.config/asf/api-token`. There is no console key setting.
- `src/components/ItemDetailPanel.tsx` shows the questions (`QuestionCard`, `BriefQuestionCard` in `src/components/QuestionCard.tsx`), the assumptions, and copyable CLI commands (`src/commands.ts`). It ends with "The console is read-only". `src/useItemDetail.ts` reads item status every 15 s.
- `docs/api/v1-schemas.json`:
  - `decisions` defines `/v1/accept` `{key, confirmKey, version, sha256, userToken, nonce?, signedInAt?}`.
  - `/v1/answer` is `{key, answers[1..5] of {n,text}|{n,recommended:true}, nonce?, userToken?, signedInAt?}`.
  - `/v1/adjust` is either `mode:"accept"` `{key, confirmKey, version, sha256, answers[{n,text}], userToken, ...}` or `mode:"triage"` `{key, version, note(1..2000), ...}`.
  - `/v1/cancel` is `{key, reason?: wrong|not-worth-it|duplicate|later, ...}`.
  - All of these have `additionalProperties: false`.
  - `actions./v1/config` has `consoleSignIn {clientId, kind: github-app|oauth-app}` and `decisionDoors {doors[cli|console|mcp|chat], origin}`.
  - Item status (`/v1/status` with `{key}`) has `brief {version, sha256, status, acceptable, questions, assumptions?}` and `decisionNonce` (43 url-safe characters).
  - `docs/api/README.md`: the factory refuses a console-door decision without `nonce` and `signedInAt`.
- No `context/` folder exists in this checkout.

## Change

### Server settings and keys (`server/settings.ts`, `server/main.ts`)
- New setting for the console key file: flag `--console-token-file`, env `ASF_API_CONSOLE_TOKEN_FILE`, default `~/.config/asf/api-token-console`. Flag wins over env, and env wins over the default, as for the existing setting.
- `main.ts` reads both files once at start with `readToken`. When the console key is missing or empty, start-up prints a warning that names the path and never the value. The console then stays read-only, and the session endpoint reports why.
- The read key keeps serving every existing read. The console key is used only by the server's own decision calls and the nonce-carrying item status it makes for them.
- The start line no longer says "(read-only)" unconditionally. It says "(read-only)" or "(decisions on this computer)".

### Local-only rule (`server/proxy.ts` or a new `server/decide.ts`)
- A request is **local** only when `hostOk` gave `email: null`. That means a loopback Host, no Cloudflare header, and not the remote hostname (`isRemoteRequest` false). Everything else is remote.
- Every new route answers a remote request with 403 `{error: "decisions are only possible on this computer"}`. It never starts a sign-in or forwards a decision for a remote request, the owner's included.

### New console routes (served by the console server, never forwarded as-is)
All POSTs pass the existing guard first. Responses are JSON with `cache-control: no-store`.
- `GET /_console/session` returns `{decide: "off" | "signed-out" | "signed-in", reason?, expiresAt?}`.
  - `off` with a plain `reason` covers: a remote request; no console key file (the reason names the setting, never the value); no `consoleSignIn` in `/v1/config`; `decisionDoors.doors` without `console`.
  - `expiresAt` is ISO time.
  - The server reads config with the read key, and caches it for 15 s.
- `POST /_console/signin/start` begins the GitHub device flow with `consoleSignIn.clientId`. It requests no scope.
  - It POSTs to `https://github.com/login/device/code` with Accept `application/json`.
  - It keeps `device_code` and `interval` in memory under a random pending-flow id, set as a session cookie through `sessionCookieFor`.
  - It returns `{userCode, verificationUri, expiresAt, interval}`.
- `POST /_console/signin/poll` asks `https://github.com/login/oauth/access_token` once, with grant type `urn:ietf:params:oauth:grant-type:device_code`. It honours `interval` and `slow_down`.
  - It returns `{state: "pending" | "signed-in" | "expired" | "denied"}`.
  - On success it stores `{githubToken, signedInAt, expiresAt = signedInAt + 8 h}` in an in-memory map, keyed by a new random 32-byte session id. The cookie value changes, with `Max-Age` up to the expiry. A GitHub `expires_in` shorter than 8 h shortens `expiresAt`.
- `POST /_console/signout` deletes the session from memory at once and clears the cookie.
- `POST /_console/decide` takes the body `{action: "answer" | "accept" | "adjust" | "cancel", input, seen: {version, sha256} | null}`.
  - `input` is the decision's own schema fields without `userToken`, `nonce` and `signedInAt`.
  - The server does the following, in order:
    1. It requires a local request and a live session. Otherwise it answers 401 `{error: "sign in again"}`.
    2. It calls `/v1/status {key}` with the **console key** and reads `decisionNonce` and `brief`. With no nonce, it answers 403 with the reason the console cannot decide this item.
    3. When `brief` is present and `seen` differs from `brief.version`/`brief.sha256`, it answers 409 `{error: "plan changed", brief}`. The brief has the nonce removed. Nothing is forwarded.
    4. It builds the factory body from `input`, with only the fields the schema lists for that action and mode, plus `userToken` (the GitHub token), `nonce` and `signedInAt`. Accept and adjust-accept already carry `version`/`sha256` in `input`, and triage carries `version`.
    5. It POSTs to `/v1/<action>` with the console key and returns the factory's status and body. Every secret held is redacted from the body.
  - Unknown actions and malformed inputs get 400 before any factory call.
- The existing `/v1/status` forward removes any `decisionNonce` field from the JSON it returns to the browser.

### Secrets
- `redact` takes a list: the read key, the console key, every live GitHub token, and the pending device codes. It applies to every proxied or decision response body.
- Log lines stay `METHOD path status` and never include a body, a cookie or a header value.
- No token, key, device code or nonce goes in a cookie, a URL or a response. The cookie holds only the random id.

### Browser (`src/`)
- A new `src/decide.ts` holds the fetch helpers for the routes above. It builds the `answers` arrays:
  - an unchanged prefilled text becomes `{n, recommended: true}` for `/v1/answer`;
  - anything else becomes `{n, text}`;
  - adjust always uses `{n, text}`.
- A new `src/components/SignIn.tsx` is the "Sign in to decide here" button. It shows the code and the GitHub link (opened in a new tab), polls, then shows "Signed in until HH:MM" and a Sign out button. The button is shown only when the session says `signed-out`.
- A new `src/components/DecisionPanel.tsx` (or sections inside `ItemDetailPanel.tsx`) is used only when the session is `signed-in`:
  - **Questions** (run waiting on answer): one text box per question, prefilled with `recommended`, and one "Send answers" button that calls `answer`. Empty boxes and boxes over 1000 characters show an error next to the box and send nothing.
  - **Accept** (waiting on accept): shows the full plan with title, intent, acceptance, questions and assumptions. A text field asks for the item key, and "Accept" is disabled until the typed text equals the key exactly. It sends `{key, confirmKey, version, sha256}`. When `brief.acceptable` is false, the button stays disabled and the panel says the factory cannot accept it yet.
  - **Adjust**: the brief questions as text boxes prefilled with the suggested answer, plus the same key check, sent as `adjust` `mode:"accept"`. "Send back with a note" (note 1..2000 characters, `mode:"triage"`) appears only when the plan has not started: `state === "triaged"` and `brief.status === "draft"`, the rule the panel already uses (`adjustShown`).
  - **Cancel**: "Cancel KEY…" opens an inline confirmation that names the key and title, with an optional reason (the four schema values) and "Yes, cancel KEY".
- On 409 plan changed, the panel shows the new plan from the response in place of the old one and says that the plan changed and needs reading again. Nothing is sent. The regular refresh bringing another version or sha256 does the same.
  - Every confirmation is asked again: the typed keys (accept, adjust) are cleared and an open cancel question closes.
  - The note is kept. A typed answer is kept only when the new plan asks a question with the same text; every other box gets the new suggestion.
  - An unchanged plan clears nothing. A failed read kept "out of date", or a read without a plan, is not a changed plan.
- On any other failure (except an ended sign-in, below), the message is shown next to the control that failed and every typed value is kept. The message is the factory's `message`, else its `error` string, else the raw body text, shown unchanged.
- The session is read when the console starts, so a reload while signed in says "signed in" at once. While the console server or the factory's config can't be read, it is read again every 15 s.
- When the session is `off` or `signed-out`, or the request is remote, `ItemDetailPanel` renders exactly as today, with no new controls except the sign-in button where sign-in is possible. The exception is a sign-in that ended with the item open (8 hours, a 401 or Sign out): the panel says the sign-in ended, offers to sign in again, and keeps the decision controls on screen, disabled, with the typed answers and note. The confirmations are cleared.
- Dialogs are inline sections built from the existing `Button`, `input` and `Collapsible` parts. No new package.

### Docs
Update `AGENTS.md` ("What this app is", Conventions, Layout, settings table), `docs/security.md` (Tokens, Session cookies, new routes) and `README.md` to describe local decisions, the console key and the local-only rule.

## Decisions

- **Who may decide** (answer 1): any GitHub account that completes sign-in may send decisions. The factory checks the owner (`not-owner`, `owner-mismatch`), and its refusal is shown unchanged.
- **Missing console key** (answer 2): the console stays read-only and shows the reason, a line under the panel naming the setting and path, never a value. No sign-in button is shown.
- **Local vs remote**: decided by `hostOk`'s result plus `isRemoteRequest`. Anything carrying a Cloudflare header or the remote host counts as remote, and anything uncertain counts as remote, as the brief asks.
- **"The factory says the console cannot decide"**: read as `decisionDoors.doors` lacking `console` in `/v1/config` (absent `decisionDoors` counts as cannot decide), or no `decisionNonce` in the item status read with the console key. This is an **assumption** for the reviewer to check.
- **Plan check for every decision**: the schema lets only accept and adjust-accept carry `version` and `sha256`, triage carries only `version`, and answer and cancel carry neither. So the browser always sends the `seen` version and sha256 to the console server, which compares them with the live brief before forwarding. It sends the factory only the schema's fields, because extra fields would be refused.
- **The nonce stays on the server**: it is fetched with the console key just before each decision and stripped from browser-bound status responses. A nonce is not a key, but keeping it server-side keeps the browser unable to replay one.
- **Session**: an in-memory map keyed by a random id in an HttpOnly cookie. A restart empties the map, so the person signs in again. It expires 8 h after sign-in, or earlier if GitHub's token expires earlier.
- **Sign-out**: kept from the brief's assumption. It clears the session at once.
- **Error message shape**: the decision schemas define only success outputs. Showing `message`, else `error`, else the raw text is an **assumption** that keeps the factory's words unchanged.
- **Unchanged recommended answers** are sent as `{n, recommended: true}` on `/v1/answer`. This matches the CLI's `--recommended`, and the factory records them as the recommendation.
- **No GitHub login lookup**: the console shows "Signed in" and the expiry, not the account name. That avoids a second GitHub call.
- **Criteria**: unchanged from the brief.

## Out of scope

- Deciding from the remote (Cloudflare) address, for anyone.
- Persisting sessions across restarts, or more than one session store.
- Merge, kill, pause, request or config edits. The CLI commands stay shown for everything else, including next to the new controls.
- Restricting decisions to a named GitHub login in the console.
- Any new npm package or lockfile change.

## Acceptance criteria

- On a local request with consoleSignIn present, starting sign-in shows a device code and a GitHub link. Once a stubbed GitHub reports success, the console shows the person as signed in, and the session expires after 8 hours.
- When /v1/config has no consoleSignIn, or the request comes through the remote address, the panel matches today's read-only panel. The sign-in button appears only where sign-in is possible.
- No server response, browser payload or log line contains the GitHub token or either factory key. A test checks this by searching for planted token and key values.
- After the console server restarts, the person is no longer signed in.
- Reads use the existing key. Decisions and the nonce-carrying item status use the console key, from ~/.config/asf/api-token-console by default or from a configured path.
- Questions show a text box prefilled with each suggested answer, and one action sends all answers in the shape set by docs/api/v1-schemas.json.
- Accept shows the full plan with its questions and assumptions, and stays disabled until the typed text equals the item's key. Cancel asks for confirmation and names the item.
- Adjust can resubmit changed answers with an accept. Send-back-with-note is offered only for plans that have not started.
- A decision carries the version and sha256 of the plan shown. If the factory reports that the plan changed, the console refuses the decision, shows the new plan and asks for every confirmation again.
- A refused or failed decision shows the factory's message unchanged next to the failed control, and keeps what was typed, except the confirmations when the plan changed or the sign-in ended. No new package is added to the manifests.

## Tests

Vitest, with the stubbed `fetch` that `ProxyOptions.fetch` already takes for both the factory and GitHub, and `@testing-library/react` with jsdom for components.
1. `server/decide.test.ts`, sign-in:
   - The stub GitHub returns a device code, then `authorization_pending`, then a token. `/_console/signin/start` returns the user code and link, poll reaches `signed-in`, and `/_console/session` says `signed-in` with `expiresAt` 8 h on.
   - With fake timers at 8 h plus 1 s, the session says `signed-out` and a decision gets 401.
   - `SignIn.test.tsx` covers the code, the link and the signed-in text.
2. `server/decide.test.ts`, off states:
   - With config lacking `consoleSignIn`, or a Host on the remote name or carrying `cf-ray`, the session is `off` and signin and decide routes answer 403 to remote requests.
   - `ItemDetailPanel.test.tsx` shows that with the session `off` the rendered panel equals today's: the existing tests pass unchanged and no sign-in button appears. With `signed-out` the button appears.
3. Leak test: planted values for the read key, the console key, the GitHub token and the device code.
   - It drives sign-in, a successful decision, a refused decision whose factory body echoes every planted value, and a status read whose body carries `decisionNonce`.
   - It asserts that no response body, `Set-Cookie`, log line or browser-side request body (captured from the component's fetch stub) contains any planted value, and that the forwarded status body has no `decisionNonce`.
4. Restart: a second `createProxyServer` given the old cookie reports `signed-out`.
5. Keys:
   - The stub factory records the Authorization header per path. `/v1/needs-you` and the panel's `/v1/status` reads use the read key. The decision's `/v1/status` and `/v1/accept` use the console key.
   - `settings.test.ts` covers flag, env and default for the console key path.
   - A missing console key gives `off` with a reason that names the path.
6. Answers: `DecisionPanel.test.tsx` shows one prefilled box per question and one send button. The captured body is checked against `docs/api/v1-schemas.json`, `decisions./v1/answer.input`, with unchanged boxes sent as `recommended: true` and edited ones as `text`. Adjust-accept is checked against its `oneOf` branch.
7. Accept and cancel:
   - Accept is disabled for an empty, lower-case or partial key and enabled only for the exact key.
   - The accept view lists the intent, acceptance, questions and assumptions.
   - Cancel's confirmation names the key and title.
8. Adjust: changed answers produce an `adjust` `mode:"accept"` body. The note form is present for `triaged` + `draft` and absent otherwise.
9. Plan changed:
   - The server test, with the stub status returning a newer version or sha, gets 409 with the new brief and no call to `/v1/accept`.
   - The component tests show the new plan, by a 409 and by the refresh, with the typed keys cleared, the note kept and answers matched by question text. An unchanged or out-of-date read clears nothing.
   - A test also checks that `version` and `sha256` reach the factory body on accept.
10. Failures:
    - With the sign-in ended (8 hours, a 401, Sign out), the panel says so, offers sign-in and keeps the answers and note, not the keys.
    - A stub factory 403 with a refusal message gives that exact text next to the failed button, with typed values kept. A 502 gives the proxy's error text.
    - `git diff` on `package.json` and `pnpm-lock.yaml` shows no change. `pnpm test`, `pnpm build` and `pnpm lint` pass.

## Risks

- **Secrets**: review every new `send` and log call in `server/` for a path that can carry a token, device code or nonce, especially error branches and the GitHub responses.
- **Local detection**: a mistake in the local check would open decisions to the remote address. Read the check against `hostOk`/`CLOUDFLARE_HEADERS`, and the tests with `cf-*` headers on a loopback Host.
- **Schema drift**: the factory rejects extra fields (`additionalProperties: false`). Building bodies from an allowlist per action and mode is what keeps them valid.
- **Outbound calls**: the server now calls `github.com` (fixed URLs, no redirect following). Tests must never hit the network: everything goes through the injected `fetch`.
- **The read-only promise changes**: `AGENTS.md` and `docs/security.md` must be updated in the same change, or later runs will treat the decision code as a bug.
- **Cookie on port 5174**: dev mode (Vite on 5174, proxy on 5175) relies on the cookie being sent through Vite's proxy. Check `pnpm dev` by hand.
