# Console security

How the console server (`server/`) keeps a website in the owner's browser from acting through it,
which secrets it holds, and how decisions are kept to this computer.

## POST routes

Every POST, whatever its route, passes `server/guard.ts` before any handler runs:

- **Host**: must be `127.0.0.1:<port>` or `localhost:<port>`, where `<port>` is the port the console
  is bound to (the first free one from 5174 to 5199, or `--port`) or 5174, or the remote hostname
  from `.factory/console/remote.yaml` (no port or `:443`). Anything else gets 403. This is on top of
  the existing DNS-rebinding and Cloudflare Access checks, which apply to every request as before.
- **Origin**: must be `http://127.0.0.1:<port>` or `http://localhost:<port>` for the same ports, or
  `https://<remote hostname>`. Anything else, including `null`, gets 403. Without an Origin header,
  the Referer must be on one of those origins, or the request gets 403. A request with neither header
  gets 403: browsers send at least one on the console's own POSTs, and local scripts (curl and the
  like) call the factory API directly, not the console.
- **Content-Type**: only `application/json` (optionally `; charset=utf-8`). A missing Content-Type,
  form-encoded, multipart, `text/plain` and every other type get 415, so a cross-site HTML form cannot
  reach a POST route. The console's own fetches (`src/live.ts`) always send `application/json`.
- **Body**: parsed strictly as UTF-8 JSON; malformed JSON gets 400 and never reaches the handler.

Port 5174 stays allowed on every console because the Vite dev server and `vite preview` serve the
page there and send their POSTs through the proxy (`pnpm dev:proxy` on 5175). A console on 5175 or
above therefore accepts POSTs from its own page and from 5174, and from no other port.

## CORS

The console sends no CORS headers on any route: no `Access-Control-Allow-Origin` or any other
`Access-Control-*` header, on an `OPTIONS` preflight, a POST or a GET, and it never passes one on from
the factory API. Other sites' pages therefore cannot read its responses, which the factory's decision
nonce in the status response relies on. `server/guard.test.ts` checks this.

## Deciding on this computer

The console server serves these routes itself (`server/decide.ts`); none is forwarded as it is.
Every POST passes the guard above first. Answers are JSON with `cache-control: no-store`.

- `GET /_console/session`: `{decide: "off" | "signed-out" | "signed-in", code?, reason?, expiresAt?}`.
  `off` when the request is remote, the console key file is missing (the reason names the setting and
  path, never a value), `/v1/config` has no `consoleSignIn`, or its `decisionDoors.doors` lacks
  `console` (absent counts as lacking). The config is read with the read key and reused for 15 s.
- `POST /_console/signin/start`: starts GitHub's device flow with `consoleSignIn.clientId` and no scope
  (`https://github.com/login/device/code`). Answers `{userCode, verificationUri, expiresAt, interval}`;
  the device code stays on the server under a random id set as the session cookie.
- `POST /_console/signin/poll`: asks `https://github.com/login/oauth/access_token` at most once per
  interval (honouring `slow_down`). Answers `{state: pending | signed-in | expired | denied}`. On
  success the GitHub token is kept in memory under a new random 32-byte session id, for 8 hours or
  until GitHub's token expires, whichever is first. A restart forgets every session.
- `POST /_console/signout`: forgets the session at once and clears the cookie.
- `POST /_console/decide` `{action, input, seen}`: needs a live session (else 401 `sign in again`).
  Before every decision it checks again, from a fresh `/v1/config` (no 15 s reuse), that `consoleSignIn`
  is set and the console door is open; otherwise 403 with the reason and nothing is read or forwarded.
  The server reads `/v1/status {key}` with the console key for `decisionNonce` and the live `brief`;
  no nonce is 403; a `seen` version or sha256 that differs from the live brief is 409
  `{error: "plan changed", brief}` and nothing is forwarded. Otherwise it posts `/v1/<action>` with the
  console key, with only the schema's fields of `input` plus `userToken`, `nonce` and `signedInAt`, and
  returns the factory's status and body (a refusal is `{error: {code, message, rule}}`; the panel shows
  `error.message` unchanged). Unknown actions and malformed inputs get 400 first.

## Sync on this computer

- `POST /_console/sync` (body `{}`): the All apps page's Sync button. The console server posts
  `/v1/config {"refresh": true}` with the console key, and with the signed-in person's GitHub token in
  the `x-asf-user-token` header when there is a live session (none is needed). It answers
  `{synced: true, appliedCommit, apps}` (the commit and the number of apps only, never the config), or
  `{synced: false, refused: true, status?}` when the console key is missing or the factory refuses (a
  factory whose console door does not hold `config` yet); the page then shows the command
  `factory config --refresh`. An unreachable factory is 502.
- The `/v1/config` read forward never asks for a refresh: a body with `refresh` set to anything but
  `false` gets 403 and nothing is forwarded, so a page, local or remote, can only refresh through
  `/_console/sync`.

**Local only.** A request is local only when `hostOk` let it in with no email (a loopback Host and no
Cloudflare header: any header whose name starts with `cf-`) and its Host is not the remote hostname. Every other request, the owner's on the
remote address included, gets 403 `decisions are only possible on this computer` from each of these
routes (`sync is only possible on this computer` from sync), and `off` from the session route. Nothing is started or forwarded for it.

## Session cookies

The only cookie is `asf_console`, holding a random id (a pending sign-in or a session), never a token,
key, device code or nonce. Every session cookie must come from `sessionCookie` or
`sessionCookieFor` in `server/guard.ts`: `HttpOnly`, `SameSite=Strict`, `Path=/`, never a `Domain`,
and `Secure` when served on the remote hostname (https). Local origins are plain http, where
browsers drop `Secure` cookies, so local cookies do not get `Secure`.

## Tokens

- **Read key**: every forwarded read uses the key from `--token-file` or `ASF_API_TOKEN_FILE`
  (default `~/.config/asf/api-token`), read once at start.
- **Console key**: decisions, their nonce-carrying `/v1/status` read and Sync use only the key from
  `--console-token-file` or `ASF_API_CONSOLE_TOKEN_FILE` (default `~/.config/asf/api-token-console`),
  read once at start. Without it the console stays read-only and says so, naming the path. The server
  never reads or uses the CLI API token or the Slack tokens.
- **GitHub sign-in**: the GitHub token stays in server memory. It never appears in HTML, JS, local
  storage, a URL, a response or a log line; the browser holds only the session cookie's random id.
- **Decision nonce**: read with the console key just before each decision and never sent to the
  browser; the `/v1/status` forward removes `decisionNonce` from what it returns.
- Every body sent to the browser is redacted of both keys, every live GitHub token, every device code
  and every used nonce. Log lines are `METHOD path status` only: no body, cookie or header value.
- No token value is ever sent to the browser, put in a response, logged, bundled or committed.
