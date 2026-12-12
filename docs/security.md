# Console security

How the console server (`server/`) keeps a website in the owner's browser from acting through it,
and which secrets it holds.

## POST routes

Every POST, whatever its route, passes `server/guard.ts` before any handler runs:

- **Host**: must be `127.0.0.1:5174`, `localhost:5174` or the remote hostname from
  `.factory/console/remote.yaml` (no port or `:443`). Anything else gets 403. This is on top of the
  existing DNS-rebinding and Cloudflare Access checks, which apply to every request as before.
- **Origin**: must be `http://127.0.0.1:5174`, `http://localhost:5174` or `https://<remote hostname>`.
  Anything else, including `null`, gets 403. Without an Origin header, the Referer must be on one of
  those origins, or the request gets 403. A request with neither header (not a browser) goes on to the
  next checks.
- **Content-Type**: only `application/json` (optionally `; charset=utf-8`). Form-encoded, multipart,
  `text/plain` and every other type get 415, so a cross-site HTML form cannot reach a POST route.
- **Body**: parsed strictly as UTF-8 JSON; malformed JSON gets 400 and never reaches the handler.

A console started on a port other than 5174 (for example a second console) therefore cannot POST:
the allowed hosts and origins are fixed to 5174 and the remote hostname.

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
