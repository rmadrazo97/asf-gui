# Console security

How the console server (`server/`) keeps a website in the owner's browser from acting through it,
which secrets it holds, and how decisions and run control are kept to this computer.

## GitHub sign-in and roles, in short

GitHub is the only list of who may do what. The console keeps no users, and it grants no right of its own: it
forwards the signed-in person's GitHub token, and the factory decides every action from that token.

- **The factory's switch.** `access.fromGitHub` is in the control repo's policy and is off by default.
  - **Off:** only the configured owner decides (accept, adjust, cancel, answer). Run control and requests follow
    the factory's level rules, and nothing reads a role from GitHub.
  - **On:** the person's GitHub role decides. App actions use the role on the app's repo, and factory-wide ones
    use the role on the control repo. Read, triage, write, maintain and admin roughly mean: see, ask for work,
    decide, pause or stop an app, and stop or undo anything. The factory's own runbook has the table.
- **Who signs in where.** On this computer, and, with a `decisions` block in `remote.yaml`, the factory's owner at
  the remote address (**Deciding from the remote address** below; without it a remote request never decides or acts). The one-click GitHub
  sign-in shows on `http://127.0.0.1:<port>` and there. A page opened at `localhost` keeps the device-code sign-in.
- **What the owner sets up once:**
  1. Run `factory setup signin`. It saves the sign-in App's client secret to `~/.config/asf/signin-client-secret`
     (0600).
  2. On the App's GitHub page, add the callback `http://127.0.0.1/_console/signin/callback`. Only `127.0.0.1` gets
     GitHub's any-port loopback rule, so the console may use any port.
  3. Make the App public. It holds no permission on any repo, and the console signs people in on this computer, and only the owner at the remote address.
  4. Restart the console, which reads the secret once at start.
  5. Last: merge `access.fromGitHub: true` in the control repo. That is not safe yet:
     - the factory must run a version whose `/v1/config` reports the switch (`access`). Until it does, the console takes the
       switch as off, whatever the policy says, and its reads go with no person;
     - the console refuses reads with no person, but the factory does not yet: another holder of a console-door key
       still gets the full view, and so does the console in the cases listed under **What this does not cover** below;
     - remote viewers see no factory data, as they cannot sign in;
     - the console passes on whoami's `roles` when the factory sends them, but its buttons do not read them yet;
     - `request`, `retry` and `close` still follow the control repo's level, for every app;
     - merge still needs the configured owner's approval;
     - the factory no longer checks how old a sign-in is.
- **Merge** is never the console's: people approve and request changes on GitHub.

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

## Deciding and acting on this computer

The console server serves these routes itself (`server/decide.ts`); none is forwarded as it is.
Every POST passes the guard above first. Answers are JSON with `cache-control: no-store`.

There are two gates:

- **sign-in gate**: a local request, the console key file present, and `consoleSignIn` set in `/v1/config`.
  Sign-in (`signin/start`), `whoami` and `act` need it.
- **decision gate**: the sign-in gate, and `console` in `/v1/config`'s `decisionDoors.doors` (absent counts as
  lacking). `decide` needs it. With the console door off, a person can still sign in, ask whoami and use run
  control; only the four decisions become commands to copy.

- `GET /_console/session`: `{decide: "off" | "signed-out" | "signed-in", decisions: "on" | "off", code?, reason?, expiresAt?}`.
  `off` when the sign-in gate is closed: the request is remote (and not `ownerEmail`'s with remote decisions on), the console key file is
  missing (the reason names the setting and path, never a value), or `/v1/config` has no `consoleSignIn`. `decisions` says whether the
  decision gate is open too (always `off` with `decide: "off"`). The config is read with the read key and reused for 15 s.
- `POST /_console/signin/start`: starts GitHub's device flow with `consoleSignIn.clientId` and no scope
  (`https://github.com/login/device/code`). Answers `{userCode, verificationUri, expiresAt, interval}`;
  the device code stays on the server under a random id set as the session cookie.
- `POST /_console/signin/poll`: asks `https://github.com/login/oauth/access_token` at most once per
  interval (honouring `slow_down`). Answers `{state: pending | signed-in | expired | denied}`. On
  success the GitHub token is kept in memory under a new random 32-byte session id, for 8 hours or
  until GitHub's token expires, whichever is first. A restart forgets every session.
- `POST /_console/signout`: forgets the session at once and clears the cookie. A web sign-in's access token is
  also revoked at GitHub (below); a device sign-in's is not (no secret is needed for it, and none is used).

### GitHub web sign-in (only with the client secret file)

On only when the sign-in App's client secret file is there: `--signin-secret-file`, else
`ASF_CONSOLE_SIGNIN_SECRET_FILE`, else `~/.config/asf/signin-client-secret` (`server/signin-web.ts`). The file must be
a regular file (not a link) owned by this user with no group or other bits (`chmod 600`), one line; one trailing
newline is dropped. It is opened once with `O_NOFOLLOW | O_NONBLOCK` (a link fails the open itself; a FIFO never
blocks the start), and the type, owner and mode checks and the read all use that one open file, so the path cannot be
swapped between the checks and the read. A missing file changes nothing: the routes below do not exist, `session` has no `signIn` field,
and the device sign-in above is all there is. An unsafe file is not read for use: the start log names the path and
the fix (never the value) and the device sign-in stays. The secret is read once at start, kept in memory, on the
redaction list, and sent only to GitHub (the code swap, the refresh and the revoke). `GET /_console.json` says only
its state, as `signIn: {web: "on" | "off" | "problem"}` (`problem`: the file is there but unsafe). The device sign-in keeps
working beside it. Who may decide or act is unchanged: the factory decides that from the token, whichever flow made it.

- `GET /_console/session` adds `signIn: "web"` when this request can use it: from `ownerEmail` at the remote address with remote decisions on, or local, opened at
  `127.0.0.1:<the console's port>` (only 127.0.0.1 gets GitHub's any-port loopback rule, and the cookie only comes
  back to the host that set it; `localhost` gets the device sign-in).
- `POST /_console/signin/web` (`{returnTo?}`, a same-origin path): behind the sign-in gate (403); 409 when this
  request cannot use the web sign-in. Makes a fresh 32-byte `state` and a PKCE pair (S256, 43-character verifier),
  keeps them under a new random id set as a 10-minute pending cookie, and answers `{authorizeUrl}` (GitHub's
  `login/oauth/authorize` with `client_id`, `redirect_uri = http://127.0.0.1:<port>/_console/signin/callback`,
  `state`, `code_challenge`; no scope). The redirect is built from the bound port, never from the Host header.
- `GET /_console/signin/callback`: local, or `ownerEmail`'s at the remote address with remote decisions on (else 403). A fixed page: nothing from the request is read or echoed,
  and the log line is the path only. Its one script takes `code` and `state` from the address, removes them from
  the address bar and history, and posts them same origin to `finish`, so the `SameSite=Strict` cookie (not sent on
  GitHub's cross-site redirect) rides along. Headers: a CSP allowing only that script and style by hash and
  `connect-src 'self'`, `referrer-policy: same-origin` (so the POST guard still sees an Origin), `no-store`,
  `x-frame-options: DENY`.
- `POST /_console/signin/finish` (`{code, state}`): the same requests as the callback. The pending cookie's flow is taken out before
  anything else, so a state is spent on its first answer, right or wrong (compared in constant time); an expired,
  unknown or replayed flow is 400, and leaves the cookie of a live session alone. With a fresh sign-in gate and the same client id, the code is swapped at
  `login/oauth/access_token` with the client secret, the exact verifier and the same `redirect_uri`. Signed in: a
  new session id, and the session lasts until the refresh token ends (about 6 months) or the console restarts.
  `signedInAt` is the sign-in time and is not moved by a refresh. The factory no longer checks its age, so a local web
  session can decide for as long as it lasts; only a session made at the remote address ends after 8 hours.
- **Refresh**: before a use, when the access token has under 5 minutes left, the server refreshes it with the
  secret (GitHub rotates both tokens). One refresh at a time per session. GitHub refusing the refresh token ends
  the session; GitHub unreachable keeps it to try again. Old tokens stay on the redaction list.
- **Sign-out** revokes the access token (`DELETE https://api.github.com/applications/{client_id}/token`, Basic
  auth with the secret), which also ends its refresh token; never the grant, which would end the person's other
  sessions. Best effort: the session is gone here whatever GitHub answers.
- **The browser side** (plan item 17): the page goes only to an `authorizeUrl` that starts with
  `https://github.com/login/oauth/authorize?`; anything else is refused with no navigation. `returnTo` is the page's own
  path and hash, at most 512 characters, no `//`, backslash or space (else `/`). A web session's end (about 6 months)
  shows as a date, never a time of day. GitHub roles shown in the console (`src/access.ts`) only choose what is offered;
  the factory checks every action, and today it sends no roles, so nothing is gated by them. Once it does, the Inbox's
  gates on an item (its cards, the pane's decision panel, the selection bar's bulk run control) check the role on that
  item's own app repo, pause and resume check maintain on the control repo, and a request with no known repo is
  refused (fails closed). The item page's own decision panel (outside the Inbox) is not role-gated yet; the factory
  still refuses there.
- **An ended sign-in**: the page keeps one localStorage key, `asf-console.signed-in` = `"1"`, while it last read the
  session as signed in (no token, no name, no time). A page that opens signed out with the key there, and no Sign out
  in between, shows "Your GitHub sign-in ended." once and drops the key. Sign out drops it too. A whoami that answers
  signed out (a revoked grant) reads the session again on every page, not only the Inbox.
- `POST /_console/whoami` (body `{}`, anything else is 400): who the person here is. A remote request with no
  session made there gets `{viewer: "remote"}` and the factory is not asked. Otherwise, behind the sign-in gate (403), the server posts
  `/v1/whoami` with the console key, and only for a live session the person's GitHub token in the
  `x-asf-user-token` header and `{signedInAt}` in the body. It answers `{viewer: "signed-in" | "signed-out", whoami}`
  with only the WhoamiView fields of the schema, copied one by one and redacted. A factory 401 with rule
  `user-token` ends the session (the cookie is cleared) and answers `{viewer: "signed-out"}`; `refused` gives
  `{viewer: "no-access", message}`; a 404 or a `door` refusal gives `{viewer: "old-factory"}`; anything else
  (unavailable, 502, a timeout, a malformed answer) gives `{viewer: "unknown"}`. A good answer is reused for 15 s
  for the same session only, and dropped on sign-in, sign-out and after every act or decide.
- `POST /_console/act` `{action, input}`: run control for one item, pause and resume, and a new request. The
  checks, in order: a remote request (but the owner's, with remote decisions on) is
  403 `run control is only possible on this computer`; no live session (expired sessions are dropped first) is
  401 `sign in again`; an input other than exactly `retry {key}`, `kill {key}`, `close {key, reason}` (reason
  one of `wrong`, `not-worth-it`, `duplicate`, `later`), `request {app, text, design?}` (text 1 to 8000 characters;
  `design` exactly `{kind: "html", body}` with the body 1 byte to 32 KiB of UTF-8, passed on as sent and never read),
  `pause {}`, `resume {}` or `resume {app}` is 400, as is any other action (`kill {app}`, `{all}` and `onboard`
  included); no console key
  is 403; a closed sign-in gate, from a fresh `/v1/config`, is 403. Only then does the server post `/v1/<action>`
  with the console key, the input's fields only in the body and the person's GitHub token in the
  `x-asf-user-token` header (never the body), with a 10 s timeout and no redirects. The factory checks the person's
  right to act; its status and redacted body come back (a refusal's `error.message` is shown unchanged). The factory
  checks no proof age for these actions. For a device sign-in the 8-hour session is the only freshness bound. A web
  session lasts until its refresh token ends, and GitHub's revoke ends it.
  The console grants no right of its own: all six are the factory's `CONSOLE_SIGNED_IN_ACTIONS`.
  - **With `access.fromGitHub` off** (the default), the factory's levels decide. With an applied config,
    `request` needs Propose level or above, and retry, kill, close, pause and resume need Build level or above.
    With no applied config only the configured owner may act.
  - **With it on**, `kill {key}` needs write on the item's app repo, `pause` and `resume {}` need maintain on the
    control repo, and `resume {app}` needs maintain on that app's repo (or on the control repo). `request`, `retry`
    and `close` keep the level rule above until the factory moves them to roles. That level is read on the control
    repo, so it covers every app, not only the apps whose repo the person can write to.
  - With it on, the owner's own `kill` and `pause` from the console need GitHub too: if GitHub cannot be read, the
    factory refuses them. The CLI's stop falls back to the door token (after at most 5 s), so keep `factory kill`
    as the break-glass.
  `resume {}` lifts the pause and every app kill, and `resume {app}` lifts that app's kill only, even a kill
  issued from another door, although the console cannot issue an app kill itself.
  So any member signed in on this computer with that level can file a request; the console adds no owner check
  of its own. Request text is the person's own words, untrusted, and is masked by the factory, not the console.
  The console never forwards `onboard`: adding a repo or a new product is config as code in the control repo.
- `POST /_console/decide` `{action, input, seen}`: needs a live session (else 401 `sign in again`).
  Before every decision it checks again, from a fresh `/v1/config` (no 15 s reuse), that the decision gate is
  open; otherwise 403 with the reason and nothing is read or forwarded.
  The server reads `/v1/status {key}` with the console key and the person's token in `x-asf-user-token` (whatever
  `access.fromGitHub` says: the factory binds the nonce to that person) for `decisionNonce` and the live `brief`;
  no nonce is 403; a `seen` version or sha256 that differs from the live brief is 409
  `{error: "plan changed", brief}` and nothing is forwarded. For `answer`, `seen` may also carry
  `{runId, questionsSha256}` (sha256 of the JSON array of the question texts the person read, in order); when the
  live run's id or questions differ, it is 409 `{error: "questions changed", runId, questions}` and nothing is
  forwarded. Otherwise it posts `/v1/<action>` with the
  console key, with only the schema's fields of `input` plus `userToken`, `nonce` and `signedInAt`, and
  returns the factory's status and body (a refusal is `{error: {code, message, rule}}`; the panel shows
  `error.message` unchanged). Unknown actions and malformed inputs get 400 first.

## Reviews from the console (only with the review App's secret file)

Approve and Request changes on a run's pull request are real GitHub reviews by the signed-in person, sent with a
one-use token of a third GitHub App, the **review App** (`pull_requests: write` and nothing else, device flow off,
expiring user tokens on). It is neither the sign-in App nor the factory App. `server/review-web.ts` runs GitHub's web
flow for it; the factory checks everything else (the person, the live role, the head, the nonce, self-review) and puts
the review on GitHub. The console merges nothing and starts no fix: merging and fix rounds stay the factory's poller's.

**The secret file.** On only when the review App's client secret file is there: `--review-secret-file`, else
`ASF_CONSOLE_REVIEW_SECRET_FILE`, else `~/.config/asf/review-client-secret` (written by `factory setup review`). It is
read with the sign-in secret's reader and checks (a regular file, not a link, owned by this user, no group or other
bits, one line, opened once with `O_NOFOLLOW | O_NONBLOCK`). `<file>.client-id` beside it names the App the secret
belongs to; when it is there, a review card naming another App is refused (`secret-app`). A missing file changes
nothing: `start` answers 409 `review-off`, the callback page, `finish` and `submit` do not exist (404), and the card
keeps its pull request link.
An unsafe file is not used and the start log names the path (never the value). The secret is kept in memory, on the
redaction list, and sent only to GitHub (the code swap and the revoke). It is never the sign-in App's secret.

**Local only.** All four routes refuse a remote request (the Cloudflare address, or any `cf-*` header) with 403
`reviews are only possible on this computer`, and start nothing. No served callback, tunnel or Access change is needed.

- `POST /_console/review/start` `{key, act, headSha, returnTo?}`, `act` being `approve` or `requestChanges`, `headSha`
  the head the card showed. Checks, in order: remote 403; no secret file 409 `review-off`; no live session 401
  `sign-in-again`; any other field or value 400 (a repo or a pull request number is never taken: the factory finds them
  from the item's own run); no console key 403; the decision gate (from a fresh `/v1/config`) 403 `door-off`; a page not
  opened at `127.0.0.1:<port>` 409 `address` (only 127.0.0.1 gets GitHub's any-port loopback rule). Then it reads
  `/v1/review/card {key}` with the console key and the person's GitHub token in `x-asf-user-token`: no review App named
  409 `review-app-off`; another head 409 `head-moved` (with the new head); `can[act]` not null 403 `not-allowed` (with
  the factory's rule); another App than the secret's 409 `secret-app`. Only then: a fresh 32-byte `state` and a PKCE
  pair (S256, 43-character verifier), kept with what was asked (key, act, head) under this session's id for 10
  minutes, one per session (a new start replaces the old one and revokes an unused token). Answers `{authorizeUrl}`:
  GitHub's `login/oauth/authorize` with the review App's client id, `redirect_uri =
  http://127.0.0.1:<port>/_console/review/callback` (built from the bound port, never the Host header), `state`,
  `code_challenge`, no scope. No new cookie: the session cookie is the binding.
- `GET /_console/review/callback`: a fixed page, as the sign-in callback (nothing read or echoed, the log line is the
  path only, a CSP allowing only its own script and style by hash and `connect-src 'self'`, `referrer-policy:
  same-origin`, `no-store`, `x-frame-options: DENY`). Its script takes `code` and `state` from the address, removes
  them from the address bar and history, and posts them same origin to `finish`, so the `SameSite=Strict` cookie rides
  along.
- `POST /_console/review/finish` `{code, state}`: no live session 401. This session's pending flow is taken out before
  anything else, so a state is spent on its first answer, right or wrong, and only the session that started it can
  finish it (another session, or none, has no pending flow: 400 `expired`). The state is compared in constant time
  (400 `state`). The code is swapped at `login/oauth/access_token` with the client secret, the exact verifier and the
  same `redirect_uri`. GitHub's answer must carry `expires_in`: a token without it is refused (502 `no-expiry`) and
  revoked at once. The refresh token is never kept (revoking the access token ends it too). The access token is kept
  in memory for this session for at most 10 minutes, and a minute short of GitHub's own expiry when that is sooner;
  then it is revoked. A token that ends within a minute is refused (502 `short-expiry`) and revoked at once. Answers `{state: "ready", key, act, headSha, expiresAt, returnTo}`. A sign-out or a new start
  while GitHub answered revokes the new token.
- `POST /_console/review/submit` `{key, act, headSha, note?}`: no live session 401; any other field 400; `note` is
  required for `requestChanges` (1 to 4000 characters after trim, sent trimmed, never cut) and refused on `approve`.
  The session's token is taken out (single use): none 409 `review-sign-in`. From here the token is **revoked at GitHub
  whatever the answer, before the answer goes back**: a token allowed for another key, act or head 409
  `review-sign-in`; no console key 403; the decision gate 403; then `/v1/status {key}` with the console key and the
  person's token in `x-asf-user-token` for a fresh decision nonce (none 403 `no-nonce`); then `/v1/review/approve` or
  `/v1/review/request-changes` with the console key and `{key, headSha, nonce, userToken, reviewToken, note?}` in the
  body, given 60 seconds (the factory makes several GitHub calls for it). The factory's status and redacted body come
  back. Past the 60 seconds the answer is 504 `review-timeout`: the review may have landed, so the UI reads the card
  again rather than saying it failed.

`/v1/review/approve` and `/v1/review/request-changes` are never in the proxy's allow-list: only `submit` sends them.
`/v1/review/card` is a forwarded read, and one of the person reads (below): on this computer, for a signed-in
session, it goes with the console key and the person's GitHub token in `x-asf-user-token`, so its `can` is that
person's. While `access.fromGitHub` is off, signed out or remote it goes with no person (the read key alone), and if the
factory refuses the console key the read falls back to the read key without the person. While it is on, a read with no
person is refused by the console itself and there is no fallback. In both states a sign-in that ends while the read is
being prepared is a 401 (**Reads and people** below).

**Its state.** `GET /_console.json` says `review: {secret: "ok" | "missing" | "problem"}` for Security & access
(`problem`: the file or its `.client-id` is unsafe or malformed). Never the secret itself.

**Revoked**: right after each submit (sent, refused or failed), at sign-out (whatever kind of sign-in), when a new
review starts in the same session, when a token answer has no `expires_in`, and when an unused token reaches its 10
minutes or its session ends. Revoking is `DELETE https://api.github.com/applications/{client_id}/token` with the review
App's Basic auth, never the grant. A revoke GitHub does not answer with 204 is tried once more; if that fails too
the log says `review revoke failed` (no token, no error text) and GitHub ends the token at its own expiry. A console
restart loses tokens unrevoked; GitHub ends them at their own expiry.

**The page (Inbox review card).** `src/components/inbox/ReviewCard.tsx` and `src/review.ts`. The browser only names
the key, the act, the head it showed and, for a request for changes, the note; it never sees a review token, a sign-in
token or the nonce. Before the trip to GitHub it keeps `{key, act, headSha, note?, at}` in `sessionStorage`
(`asf-console.review-ask`, this tab only, 10 minutes at most), so the card can go on when GitHub sends the browser back
to `returnTo` (this page with `?review=back`, a same-origin path). The entry holds no token. It is taken out when the card
goes on with it, or when the browser's Back button brings the page back from GitHub; the page's first read takes out
any entry when it was not opened by GitHub's redirect (a trip abandoned, refused or failed), and a broken or expired one
either way; and the query leaves the address bar on first read. Back from GitHub, an approval asks once more (confirm); a request
for changes was already confirmed with its note, so it is sent once the viewer is known to be signed in. Every sentence
the card shows for a refusal is the console's, mapped from the factory's codes (a plain one for a code it does not know,
the console server's own words for a refusal with no code, never a raw answer); review notes and logins from the factory are shown as
text only, and "View review" links go through `githubHref` (GitHub addresses only).

## Sync on this computer

- `POST /_console/sync` (body `{}`): the All apps page's Sync button. The console server posts
  `/v1/config {"refresh": true}` with the console key, and with the signed-in person's GitHub token in
  the `x-asf-user-token` header when there is a live session. None is needed while `access.fromGitHub` is off; on,
  Sync with nobody signed in is refused (422 `sign-in-again`), and a sign-in that ends meanwhile is a 401
  (**Reads and people** below). After a sync the console reads the switch again at once. It answers
  `{synced: true, appliedCommit, apps}` (the commit and the number of apps only, never the config), or
  `{synced: false, refused: true, status?}` when the console key is missing or the factory refuses (a
  factory whose console door does not hold `config` yet); the page then shows the command
  `factory config --refresh`. An unreachable factory is 502.
- The `/v1/config` read forward never asks for a refresh: a body with `refresh` set to anything but
  `false` gets 403 and nothing is forwarded, so a page, local or remote, can only refresh through
  `/_console/sync`.

**Local only.** A request is local only when `hostOk` let it in with no email (a loopback Host and no
Cloudflare header: any header whose name starts with `cf-`) and its Host is not the remote hostname. Every other request, the owner's on the
remote address included, unless **Deciding from the remote address** (next) lets it, gets 403 `decisions are only possible on this computer` from each of these
routes (`sync is only possible on this computer` from sync, `run control is only possible on this computer`
from act), `{viewer: "remote"}` from whoami, and `off` from the session route. Nothing is started or forwarded for it.

### Deciding from the remote address

This block in `.factory/console/remote.yaml` lets the factory's owner sign in, decide and act at the remote address:

```yaml
decisions:
  signIn: github
  ownerEmail: first.person@example.com
```

No block: view only for everyone, as above. With a `decisions` line in the file, any mistake in the file stops the console at start:
wrong indentation, a missing, unknown or misspelt key or value, an
`ownerEmail` that is not in `approvedEmails` and a `hostname` that is not a public DNS name. A misspelt `decisions` itself leaves
it off, with a warning at start that names the key.

**Every one of these must hold**, on the request itself (`awayOf` in `server/guard.ts`, then `server/decide.ts`); one missing
or unknown is a refusal, and nothing is forwarded:

1. The block is there, with the console key, the sign-in client secret and the factory's `consoleSignIn`.
2. `Host` is exactly the configured hostname, with no port. A loopback Host with a `cf-*` header is still remote and never this.
3. The Access token on this very request is valid and its email is `ownerEmail`. Everyone else in `approvedEmails` gets the
   view-only answers above.
4. A POST passed the POST guard, and its `Origin` is exactly `https://<hostname>`: not a local origin, not a `Referer`.
5. The session cookie names a session made by the web sign-in at this address, by the same Access email. A session or a
   pending sign-in made on this computer never works there, nor the reverse, and neither place can end the other's.
6. Just before each decision or act, the factory's `/v1/whoami` (asked now, never from the console's own cache; the factory may
   reuse its GitHub check of the token for up to 60 seconds, and checks the action itself live) names that person its
   owner. Anyone else is 403 `not-owner`, and their session is ended and its token revoked; no clear answer is 503.

**The sign-in** is the web sign-in above with `redirect_uri = https://<hostname>/_console/signin/callback`, from the config and never
from the Host header. The device sign-in stays on this computer. Do not give the callback an Access bypass: with no Access
token it is 403, as is every path. The session is made only after `/v1/whoami` named the owner; on any other answer the
new token is revoked at once and there is no session. When the answer is not a clear one, `finish` is 503 `could-not-check` and leaves
no cookie. When the factory says it is not the owner (`owner: false`, or its refusal `not-a-member`), `finish` answers `{state: "not-owner",
code: "not-owner", returnTo}`, and for 10 minutes `session` says `signed-out` with `code: "not-owner"` in that browser. Its cookie then
names a mark that holds no token and allows nothing, and a new sign-in works at once. A session lasts 8 hours at most, or until GitHub's
token ends; its refresh token is dropped at sign-in, so it is never extended, and the 8 hours are also counted on a clock that setting this
computer's time back does not move. At its end the token is revoked. A GitHub token with no `expires_in` (an OAuth App, or an App without expiring user
tokens) is revoked and `finish` is 502 `no-expiry`. There is no idle limit. Signing out there also ends a finish still running.
A finish that fails clears its cookie only when no newer sign-in got one meanwhile.

**Its cookie** has its own name, `__Host-asf_console_remote`, so browsers take it only `Secure`, for this host and with `Path=/`.

**Limits**, apart from this computer's: 10 sign-in starts and 10 finishes a minute (then 429), and 8 pending sign-ins, running
finishes, sessions and `not-owner` marks. A new one ends the oldest remote one, its token revoked.

**While the block is there**, the console also:

- refuses (403) any request with more than one `Host`, `Origin`, `Referer`, `Content-Type` or Access token line, before any other check;
- takes a POST only when its Origin belongs to its own Host: the remote origin with the remote Host, a local one with a local Host;
- takes no request with a `forwarded`, `via`, `x-real-ip` or `x-forwarded-*` header as local, so another tunnel to the port is not this computer;
- sends the page at the remote address with a CSP (its own scripts, the inline theme script by hash, requests to this
  server only, images of its own or `data:`, Google's two font hosts, and nothing else: no plugin, `<base>`, form target or framing), and `frame-ancestors 'none'` on every other answer there;
- reads the factory's config for the remote address apart from this computer's, so what is asked from there never makes a local request
  wait or fail; after a failed read it asks again after 3 seconds at the earliest;
- logs one line for each remote sign-in, decision and act (`remote accept <key> <status>`): never an email, a token or a code;
- answers 502 `outcome-unknown` when a decision or an act was sent and the factory's answer did not arrive whole: it may have been taken.
  Only a connection that was never made is `factory unreachable`.

**What it reads**: with `access.fromGitHub` off, the same as any remote viewer (the read key, no person). On, reads go as the
signed-in owner (needs-you with the titles of agent-raised rows too), and a request with no session is refused as before. `GET /_console.json` adds `remoteDecisions: "on"` for the owner's email.

**Still on this computer only**, the signed-in owner included: Sync, an item's visuals, and the review routes.

**What remains:**

- A stolen phone that is signed in, with a live Access session, can decide until the session ends: 8 hours at most, however long it lies
  unused. In this order: remove the `decisions` block, stop the console and start it again; take the email off the Access policy and
  end the phone's Access session at Cloudflare; end its GitHub web session, then revoke the sign-in App under GitHub's Authorized GitHub Apps;
  sign the phone out of the mail or login account Access uses. Not at the computer: start with the Access policy. Put things back only after
  all of this. A restart ends every session, but with the block still there it does not stop a new sign-in, nor does revoking the App alone.
- Cloudflare ends the TLS connection, so it sees the traffic, the session cookie and the sign-in code included, and could act with a live
  session. The GitHub token never passes there.
- Without such a phone, an attacker needs both `ownerEmail`'s Access login and the owner's GitHub account; another approved email is not
  enough. If one mailbox opens both, that is one lock, so keep two-factor sign-in on the GitHub account.
- Whoever passes Access as `ownerEmail` shares its limits and can keep the owner from signing in there. This computer is not affected.

## Mocks (an item's visuals)

The visual pack's mocks and flows are agent-written text. `server/visuals.ts` forwards them with GET,
apart from the JSON forward in `server/proxy.ts`, which drops upstream headers and could not set its own:

- **Routes**: `GET /v1/items/<KEY>/visuals` (the list) and `GET /v1/items/<KEY>/visuals/<name>` (one raw
  body). Any other method falls through to 404.
- **On this computer only.** A remote request (the Cloudflare address, or anything with a `cf-*` header) gets 403
  and nothing is forwarded.
- **Checked before forwarding**: the key against the factory's work item key pattern and the name against its
  visual name pattern (`explain` refused); anything else gets 400 and is not forwarded.
- **Keys**: the console key, and the signed-in person's GitHub token in `x-asf-user-token` when there is a session.
  Never the read key: without a console key the routes answer 503. With no session they go with no person while
  `access.fromGitHub` is off and are refused (422 `sign-in-again`) while it is on; a sign-in that ends meanwhile is a
  401 (**Reads and people** below).
- **Response headers**: set by the console from a fixed list, never copied from the factory: the factory's visual
  CSP plus `frame-ancestors 'self'`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`,
  `Referrer-Policy: no-referrer` and `Cross-Origin-Resource-Policy: same-origin`. The type is `text/html` for an
  HTML mock and `text/plain` for Mermaid, from the factory's type; any other type gets 502. The CSP's `sandbox`
  gives a raw mock opened on its own an opaque origin, so it cannot read the console's session. The console UI
  still shows a mock only in `<iframe sandbox="">`, and Mermaid as text.
- **In the item panel** (`src/components/inbox/ItemMocks.tsx`): each HTML mock is framed by its URL on this server
  (`<iframe sandbox="" src="/v1/items/<KEY>/visuals/<name>">`, never `srcdoc`, so the CSP above applies to it), labelled
  "Proposal (mock), not the real product", with a Full size dialog that is sandboxed the same way and opens with focus
  on Close (keys pressed inside a sandboxed frame never reach the page). An entry named `design` is labelled "Your
  design" only once the vendored schemas show the factory's `request` takes a design (`REQUEST_TAKES_DESIGN` in
  `src/visualsApi.ts`, checked by its test); until then the name is not reserved, an agent may use it, and it shows as
  a proposal. The vendored schemas carry it from factory d230686f (NP-D1), which reserves the name for agent visuals
  written from then on, so a `design` entry is shown as the person's own, first, in its own frame. Known gap: a visual
  named `design` that an agent stored before the install reached that commit still lists (the factory's list does not
  filter reserved names) and shows as "Your design" until it expires, at most 30 days. A design listed past its 30
  days that the factory no longer serves (404) says it expired, with no frame; any other failed read says it could not be read. Nothing is shown when the list is empty or not
  served (403, 404, 503).
- **The list** is rebuilt field by field (`name`, `kind`, `stepKind`, `bytes`, `createdAt`) without `body`, for
  the item asked about only; entries of another kind are left out, and a malformed list gets 502.
- **Bounds**: at most 64 KiB of a raw body, 1 MiB of a list and 16 KiB of an error is read from the factory;
  anything longer is cut off and gets 502. Each call times out after 10 s and stops when the browser goes away.
- **Errors**: the factory's status with its JSON error, redacted; a non-JSON error becomes `{"error": "factory error"}`.
- Every body is redacted of both keys, every live GitHub token and every device code and used nonce.
  `server/visuals.test.ts` checks all of this.

## A design attached to a request

"Attach a design (HTML)" in the New request box (`src/components/shell/DesignPicker.tsx`, `src/apps/design.ts`) reads
one file in the browser. The person's own file is still untrusted text:

- **Bounds**: the size is checked before the file is read (32 KiB), the bytes must be UTF-8, and the whole act call
  must fit the server's 64 KiB body cap once JSON-escaped (else Send stays off; the server answers 413 and forwards
  nothing). Line ends become LF. The factory's cheap rules (script, frame, object, embed, link, meta, base, form,
  handler, script URL, `@import`, a CSS `url()` that is not a `data:` image, any URL attribute, an HTML comment, a
  control or invisible character) are checked here on the raw body, never stricter than the factory, and all that hit
  are shown before Send. The factory still checks the decoded body, the tag and attribute allowlists and the rest, and
  refuses the whole request with a `design-*` rule code shown as sent, and creates nothing.
- **Preview**: only in `<iframe sandbox="" srcdoc>`, with no referrer and a Content-Security-Policy put first in the
  document (`PREVIEW_CSP`: inline styles and `data:` images only, nothing fetched, no base, no form), so nothing in it
  runs and it loads nothing from outside. The frame takes no clicks (`pointer-events: none`), so a link in it cannot
  move it; it cannot scroll either, so its box is 300 px tall (220 px on a narrow screen) and, with a mouse, can be dragged taller. `e2e/ship.e2e.ts` checks that an outside load the console's own check cannot see (a CSS escape in `url(`)
  never reaches the network, with a control frame without the policy that does load, so the check can fail; the
  "Your design" frame checks a handler does not run. The body goes nowhere else: not to the copy texts, storage or a log.
- **After sending**, the item's visuals list says whether the factory kept it (`design`); a factory before NP-D2 takes
  the field and keeps nothing, and the box says so.

## Set up deploy (links only)

The app card's "…" menu opens "Set up deploy" (`src/components/apps/DeploySetup.tsx`). It changes nothing and holds no
secret: it names the secret (`CLOUDFLARE_API_TOKEN` or `DEPLOY_HOOK_URL`) and has no field for its value. Its links go
to `https://github.com` only (`src/deploy/link.ts`): the repo's environments page, GitHub's new-file editor for
`.github/workflows/deploy.yml` and the deploy runs. They carry fixed text only: the app's owner and repo from the applied
config, each checked against GitHub's name pattern and encoded, and the kit's template, a verbatim copy of the factory's
`packs/kit/ci/deploy/*.yml` (`src/deploy/templates.ts`, no account, project or domain). The person saves the secret and
merges the workflow on GitHub; the remote address shows the same dialog.

A merged item's panel shows the factory's read of the check named `deploy` on its merge commit (`status {key}.deploy`,
`src/deploy/line.ts`, `src/components/inbox/DeployLine.tsx`): six states, display only. Its links (the commit's checks;
"Run again", GitHub's own workflow page) are built from the app's repo in the applied config and the full commit SHA,
each checked, and go to `https://github.com` only; on `none`, "Set up deploy" opens the dialog above. A state or SHA
the factory would not send shows no line, and nothing shows when the field is absent.

## Session cookies

The only cookie is `asf_console` (at the remote address, `__Host-asf_console_remote`), holding a random id (a pending sign-in or a session), never a token,
key, device code or nonce. Every session cookie must come from `sessionCookie` or
`sessionCookieFor` in `server/guard.ts`: `HttpOnly`, `SameSite=Strict`, `Path=/`, never a `Domain`,
and `Secure` when served on the remote hostname (https). Local origins are plain http, where
browsers drop `Secure` cookies, so local cookies do not get `Secure`.

## Tokens

- **Read key**: forwarded reads use the key from `--token-file` or `ASF_API_TOKEN_FILE`, read once at start. By
  default it is the console key (`~/.config/asf/api-token-console`): the console holds its own key only, never the
  CLI's `api-token`, which acts as the owner. Two checks fail closed (`server/read-key.ts`): a key file named
  `api-token`, `api-token-slack` or `api-token-slack-team` (or a link to one) stops the server at start; and before
  the first read goes with the key, the factory's `/v1/whoami` must say the key alone names nobody (`owner: false`,
  `login: null`). A key that names a person is refused for the life of the server (every read 403, the fix in the
  log); a factory that cannot be asked gets no read until it can, and one without `/v1/whoami` on the key's door
  (404 or 403) gets none until it is updated. The console key gets the same check (one check when it is the read
  key), and every request the server sends with either key, reads, decisions, run control, sync and visuals alike,
  waits for that key's check (`gateKeys` wraps the server's fetch in `server/main.ts`). So an owner key reaches the
  factory under no file name, as either key. Remote requests get the CLI door's needs-you shape:
  the server drops the brief title of agent-raised rows, which only the console door adds.
  With `access.fromGitHub` on, remote viewers get nothing but `/v1/config`: a remote read names no person and sign-in is
  local only (but for the owner, with remote decisions on), so the console refuses every other one (**Reads and people** below). The rest of this item is for the
  switch off.
  Every forwarded read goes to remote viewers too, the Context screen's `/v1/context/files` and
  `/v1/context/file` included: a person let in through Cloudflare Access reads the context files of
  every app and of the control repo, and the build and fix step reports (short memory), as the read key
  reads them. The Pipeline screen's `/v1/pipeline` goes too: the blueprint's YAML and each app's step counts.
  The Skills & tools screen's `/v1/skills` goes too: every skill's text (masked by the factory) and the tools.
  The Machines screen's `/v1/machines` goes too: the factory's VM names, sizes, use and isolation settings.
  The Inbox's `/v1/review/card` goes too: one item's pull request, head, checks, the review history (each
  reviewer's login and note) and who may approve; never a token.
  The Agents screen's `/v1/agents` goes too: each agent's charter and stage prompt text (untrusted data, shown
  as text only), its tools, lanes, runner and each app's step counts and live step.
  Factory settings' `/v1/operations` goes too: pause and its reason, the run cap, restart-needed keys, drift
  reasons and the emergency stop and resume pull requests.
  Security & access's three reads (`/v1/access/people`, `/v1/access/checks`, `/v1/access/decisions`) go remote too
  while `access.fromGitHub` is off, with the read key alone.
  This is on purpose until access follows GitHub repo permission; `server/inbox.test.ts` pins it.
- **Console key**: decisions, their nonce-carrying `/v1/status` read, whoami, run control, Sync and an item's visuals use only the key
  from `--console-token-file` or `ASF_API_CONSOLE_TOKEN_FILE` (default `~/.config/asf/api-token-console`),
  read once at start. A local request's `/v1/needs-you`, `/v1/history` and `/v1/status` reads go with it too when
  it is there (the console door shows raised titles); the status forward still drops `decisionNonce`. A 401 to the
  console key is asked once more with the read key when the two differ. By default they are the same key, so a
  missing console key means no factory data at all (the start log names the path and that factory setup writes it),
  and a console key the factory does not take means every read is refused (the whoami check answers 503, naming the
  fix). With a separate read key (`--token-file`) and no console key the console stays read-only and says so.
  Remote viewers' item reads (`/v1/status {key}`) now go with the console door's key, which issues a decision nonce
  on every item read; the server strips it (`stripNonce`), so nothing leaks, but the factory keeps 1024 live nonces
  and evicts the oldest, so a remote viewer repeating item reads could evict the owner's pending nonce and make one
  decision fail with `bad-nonce` until it is sent again. It can only block: a nonce is bound to its item, plan and person. While remote decisions are
  on, the console closes this: the item reads of all remote viewers together are held to 400 a minute, shared equally by the
  approved emails (429 past it, until the next minute; the signed-in owner's own are not counted), and a decision uses its
  nonce within 20 seconds. An open item is read 4 times a minute, so 2 approved emails have room for 50 open items each.
  While they are off it is accepted; the factory follow-up for a strictly read-only door token (no nonce) removes it. The
  server never reads or uses the CLI API token or the Slack tokens.
- **Reads and people** (`readerOf` in `server/decide.ts`). With `access.fromGitHub` on, the factory cuts a read to what
  the named person may see, and gives a read with no person the full view. So once the
  config the console last could read says on, **no read leaves the console with no person** (until then, see
  **What this does not cover** below):
  - **Named**: a request with a live session (local, or the owner's at the remote address) goes with the console key and the person's GitHub token in
    `x-asf-user-token` (refreshed first when a web sign-in is about to end). There is no fallback: a 401 or a refusal
    from the factory comes back as it is, and the read is not asked again with no person. A person GitHub no longer
    knows gets 401s until the next whoami (every 60 s) ends the sign-in.
  - **Refused**: with no person (nobody signed in, no console key, or remote with no session made there) the console answers 422
    `{error: {code: "refused", rule: "sign-in-again"}}` and sends nothing. This holds for every `/v1` read,
    `explain.json`, visuals and Sync (those two stay 403 when remote).
  - **Open**: only `/v1/config`, which says what sign-in needs, and the server's own `/v1/whoami`. Neither needs a
    person, so sign-in works before anyone is signed in, and the factory has to keep answering both to the key alone.
    A signed-in person is named on `/v1/config` too.
  - **Ended meanwhile**: a request that arrived with a session and lost it before its read was sent (a sign-out in
    another tab, GitHub refusing the refresh) gets 401 `sign-in-again`, whatever the switch says, `/v1/config` included.
    It never goes on with no person.

  **The switch** is read from `/v1/config` with the read key and no person, for signed-out and remote reads too, and
  cached 15 seconds. A newer answer is never replaced by an older one that arrives late. A read waits for it 2 seconds at
  most (`SWITCH_WAIT_MS`, counted from when the config read began). Past that, or while the config cannot be read: last
  known on, the read is named or refused as above; last known off or never known, it goes as with the switch off.
  The same holds when the factory answers but has no config applied (`runner: null`, after a restart until it has read its
  control repo): it leaves the switch out then, which is not taken as off when it was last known on.

  **Off, or not reported by the factory**: reads go with no person, as they always did, except visuals, Sync and the
  review card, which name the signed-in person when there is one. The review card (`PERSON_READS_OFF`) then falls back
  to the read key without the person when the factory answers 401.

  **Stricter for `PERSON_READS`** (`/v1/access/people`, `/v1/access/checks`, `/v1/access/decisions` and
  `/v1/review/card`), which answer for a person: while the switch is not known they are not sent at all (503
  `unavailable`), and they wait for the config read as long as it takes (10 seconds at most).

  **What this does not cover.** In these cases a read with no person still goes, and only the factory can refuse it:
  - for up to 15 seconds after the switch is turned on, until the cached config read is renewed (a Sync renews it at once);
  - the factory does not report the switch (a version before it was added);
  - the config has not been readable, or the factory has had none applied, since the console started (the last known state is
    not kept over a console restart);
  - the config said off when last read, and the switch was turned on while it could not be read, or while its answer took
    longer than 2 seconds;
  - a console key but no usable read key, when `--token-file` names another file: the switch can never be read. The local
    needs-you, history and status reads, visuals and Sync still go with the console key.

  The read key is a console-door key too, and by default the same file as the console key, so "the read key alone"
  means a read with no person, not a weaker key. The person's token is on the redaction list of the answer, as every
  key is.

  **In the page** (`useDecideApi` in `src/decide.ts`), with the switch on or off. The page remembers the login it was read
  for, from whoami, in memory only:
  - **Another person**: when whoami names a different login, in this tab or any other, the page is loaded again, so nothing
    read for the first person stays. So it is after a device sign-in on a page that knew no login, after a new sign-in that
    whoami answers with no login (`no-access`), and after every Sign out in the tab it was pressed in.
  - **The same person**: signing in again does not load the page again, so what they typed stays. The web sign-in leaves the
    page for GitHub, so there it does not.
  - **When it looks**: at every whoami (60 s), and at once after a device sign-in, when another tab signs in or out (the
    `asf-console.signed-in` mark in local storage changes; it holds no name), and when the browser's Back button brings the
    page back from its page cache. That page stays hidden until the console server has answered. If
    somebody signed in since it was left (`asf-console.last-sign-in` in local storage, a time and no name), it is shown
    only when whoami names the same person, else loaded again. If nobody did, it shows as it was left.
  - **Nothing is sent meanwhile**: from a possible new sign-in until whoami has named the same person, and from a change of
    person until the page is gone, decisions, run control, requests, reviews and Sync are held in the page with a message.

  What this leaves: with local storage off, another tab learns of a new person only at its next whoami, up to 60 seconds
  later, and until then shows their rows under the first name. After a sign-in that ended, or a Sign out in another tab, a
  page keeps what it last read until somebody signs in.
- **Review tokens**: a review App token, its verifier and the review App's client secret stay in server memory, one
  token per session at most, for at most 10 minutes. A review token leaves the server only to the factory, in the
  body of one `approve` or `requestChanges` (`reviewToken`), and to GitHub to be revoked.
- **GitHub sign-in**: the GitHub token (and a web sign-in's refresh token, the PKCE verifier and the client
  secret) stays in server memory. It never appears in HTML, JS, local
  storage, a URL, a response or a log line; the browser holds only the session cookie's random id. It leaves the
  server only to the factory: in the body of a decision (the schema's `userToken`), and in the `x-asf-user-token`
  header of whoami, run control, Sync, an item's visuals, a decision's and a review's `/v1/status` read, the review card,
  and every read while `access.fromGitHub` is on.
- **Decision nonce**: read with the console key and the person's GitHub token just before each decision and never sent to the
  browser; the `/v1/status` forward removes `decisionNonce` from what it returns.
- Every body sent to the browser is redacted of both keys, both client secrets, every live GitHub token and review
  token (and those dropped in the last hour), every device code, PKCE verifier and used nonce; and the value of any
  `userToken` or `reviewToken` field in a JSON body is replaced whatever it holds. Log lines are `METHOD path status` only: no body, cookie or header value.
- No token value is ever sent to the browser, put in a response, logged, bundled or committed.
