# Console security

How the console server (`server/`) keeps a website in the owner's browser from acting through it,
and which secrets it holds.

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

## Session cookies

The server sets no cookie today. Any session cookie it sets must come from `sessionCookie` or
`sessionCookieFor` in `server/guard.ts`: `HttpOnly`, `SameSite=Strict`, `Path=/`, never a `Domain`,
and `Secure` when served on the remote hostname (https). Local origins are plain http, where
browsers drop `Secure` cookies, so local cookies do not get `Secure`.

## Tokens

- **Factory API**: the console server calls the factory only with its own console API token file
  (`--token-file` or `ASF_API_TOKEN_FILE`, read once at start). It never reads or uses the CLI API
  token or the Slack tokens. The console's own token wiring lands with GH-115.
- **GitHub sign-in**: a GitHub token from a future web sign-in stays on the server. It never appears
  in HTML, JS, local storage, a URL or a log line; the browser holds only an opaque session cookie as
  above.
- No token value is ever sent to the browser, put in a response, logged, bundled or committed.
