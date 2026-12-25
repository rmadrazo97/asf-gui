# Factory console

A local web console for one factory: its inbox, runs, pipeline, agents and machines. It is read-only,
except for decisions and run control made on this computer.

![The Inbox on example data: work that needs you, failed, blocked, working and done](docs/images/inbox.png)

The factory itself, a service that turns a plain request into a reviewed pull request, lives in
[agentic-software-factory](https://github.com/rmadrazo97/agentic-software-factory). Both repos are a
proof of concept, and neither has a licence yet. The factory repo is private for now, so links to it fail
without access; the fixtures mode below works for everyone.

## Two ways to run it

| Mode | Command | What you need | What works |
| --- | --- | --- | --- |
| Fixtures | `E2E_PORT=5299 node e2e/serve.ts` | Node 24, pnpm 11 or later, a build | Most screens, on example data, read-only |
| Your factory | `pnpm start` | A local factory and its console key file | Live data, plus decisions and run control after sign-in |

### Try it in two minutes, no factory needed

You need Node 24 and pnpm 11 or later (CI uses 11). From a clone of this repo:

```sh
pnpm install --frozen-lockfile
pnpm build
E2E_PORT=5299 node e2e/serve.ts
```

You should see `asf-gui: serving http://127.0.0.1:5299 (read-only)`. The line before it,
`no console API key found`, is expected here. Open <http://127.0.0.1:5299>. Stop it with Ctrl-C.

The harness runs the real console server in front of a stub factory that answers from example data
(one app, `shop`). The stub skips some routes: the Dashboard shows no figures, and context
suggestions, design diagrams, mocks and sign-in are off.

| Pipeline | Agents | Inbox at 390 px |
| --- | --- | --- |
| <img src="docs/images/pipeline.png" alt="The pipeline of app shop, drawn from its blueprint" width="320"> | <img src="docs/images/agents.png" alt="The agents of app shop, by kind" width="320"> | <img src="docs/images/inbox-mobile.png" alt="The Inbox on a phone-sized screen" width="150"> |

### Run it against your factory

You need a local factory, set up with the
[factory quickstart](https://github.com/rmadrazo97/agentic-software-factory/blob/main/docs/quickstart.md).
Its setup writes the console key file, `~/.config/asf/api-token-console`. From this repo:

```sh
pnpm install --frozen-lockfile
pnpm start
```

`pnpm start` builds, then serves on the first free port from 127.0.0.1:5174 to 5199. Its startup
line gives the URL and the mode:

| The line ends with | Meaning |
| --- | --- |
| `(decisions on this computer)` | The console key is there: sign in to decide |
| `(read-only)` | Only a read key is there |
| `(no factory key: no data)` | No key file: the screens stay empty |

The console talks only to a factory API on loopback. It never holds the CLI's owner token,
`api-token`: it stops at start on a file with that name, and refuses any key the factory says acts
as the owner.

| Setting | Flag | Env var | Default |
| --- | --- | --- | --- |
| Factory API URL (loopback only) | `--api-url` | `ASF_API_URL` | `http://127.0.0.1:7461` |
| Console key file | `--console-token-file` | `ASF_API_CONSOLE_TOKEN_FILE` | `~/.config/asf/api-token-console` |
| Read key file | `--token-file` | `ASF_API_TOKEN_FILE` | the console key file |
| Sign-in client secret file | `--signin-secret-file` | `ASF_CONSOLE_SIGNIN_SECRET_FILE` | `~/.config/asf/signin-client-secret` |
| Review App client secret file | `--review-secret-file` | `ASF_CONSOLE_REVIEW_SECRET_FILE` | `~/.config/asf/review-client-secret` |
| Port | `--port` | | first free from 5174 to 5199 |

Flags win over env vars. For a named factory instance, give its API URL (`factory instances` lists
its API port) and its console key file:

```sh
ASF_API_URL=http://127.0.0.1:<api port> \
ASF_API_CONSOLE_TOKEN_FILE=~/.config/asf/instances/<name>/api-token-console pnpm start
```

## Sign in to decide

To decide on a plan (accept, adjust or cancel; the console labels the plan a brief), answer questions,
or retry, close, kill, pause, resume or file a request, a person signs in with GitHub on this computer
(the owner can also do it [from the remote address](#deciding-from-the-remote-address), when that is switched on).
The factory, not the console, checks what that person may do.

- **Device sign-in works today.** "Sign in to decide here" shows a short code to enter at GitHub.
- **Web sign-in is off by default.** It needs the sign-in client secret file (mode 0600) that
  `factory setup signin` writes. With it, on a page opened at `http://127.0.0.1:<port>` (not
  `localhost`), a "Sign in with GitHub" button replaces the code.

Both need console sign-in set up in the factory. A device sign-in lasts 8 hours at most; a web one made on this
computer lasts until GitHub ends it (about 6 months). A console restart ends every sign-in.

## Remote access

```mermaid
flowchart LR
  B[Remote browser] --> A[Cloudflare Access<br/>email check] --> T[Cloudflare Tunnel] --> C[Console<br/>127.0.0.1]
  C -->|read key| F[Factory API<br/>127.0.0.1:7461]
```

Remote access is off by default, and view only unless you switch on `decisions` (below). To turn it on, set up a Cloudflare Tunnel to the console's port and an
Access app on its hostname. Then copy `docs/console/remote.example.yaml` to
`.factory/console/remote.yaml`, which git ignores:

```yaml
hostname: console.example.com
access:
  teamDomain: yourteam.cloudflareaccess.com
  aud: <the Access application's audience tag>
approvedEmails:
  - first.person@example.com
```

The console checks each remote request's Access token and email. Keep `approvedEmails` equal to
the Access policy, and restart after a change. Remote viewers get 403 on decisions,
run control, sync and sign-in. The factory API is never exposed.

### Deciding from the remote address

Off by default. Switched on, the factory's owner can sign in with GitHub at the remote address, then decide, answer,
retry, close, kill, pause, resume and file requests there. It takes two locks: Cloudflare Access as the owner's own
email, checked on every request, and the owner's GitHub sign-in made at that same address. Everyone else stays view only.

1. On the sign-in App's GitHub page, add the callback URL `https://<hostname>/_console/signin/callback`, with the
   `hostname` of `remote.yaml`. Keep the `http://127.0.0.1/_console/signin/callback` one. Keep expiring user tokens on for
   that App (GitHub's default): the console refuses a sign-in there that does not expire.
2. Run `factory setup signin` if you have not: it writes the sign-in client secret file. With `--url https://<hostname>` it
   also prints the callback of step 1.
3. Add this block to `.factory/console/remote.yaml`, with your own Access email, which must be in `approvedEmails` too:

   ```yaml
   decisions:
     signIn: github
     ownerEmail: first.person@example.com
   ```

4. Stop the console, then start it again. If the old one still runs, the new one takes the next free port, and the tunnel
   keeps reaching the old one. The start line says that the owner may decide there; with the block in the file, any
   mistake in the file stops the start.

This is the server's part. The page's part is [#129](https://github.com/rmadrazo97/asf-gui/pull/129).

Do not add an Access bypass for the callback, or for any other path: the console refuses a request with no Access token.
If GitHub sends you back to an Access login, the Access app's cookie is probably set to `SameSite=Strict`: set it to `Lax`.
An Access session that has ended looks the same: log in and sign in once more.
The tunnel must keep the hostname as the `Host` header. With the block there, the console also stops taking a request
that came through any other proxy or tunnel as one from this computer.

A remote sign-in lasts 8 hours at most, and works only at that address; one made on this computer works only here.
Sync, an item's mocks and pull request reviews (approve, request changes) stay on this computer.

**If you lose a phone that is signed in,** whoever holds it can decide until the sign-in ends. Do this, in this order:

1. Remove the `decisions` block from `remote.yaml`, stop the console and start it again. Nobody can decide from there any more.
2. Take your email off the Access policy, and end the phone's Access session at Cloudflare.
3. End its GitHub web session (GitHub, Settings, Sessions), then revoke the sign-in App there (Settings, Applications,
   Authorized GitHub Apps).
4. Sign the phone out of the mail or login account that Access uses.

Not at the computer? Start with step 2. Put things back only after all of this. Restarting the console with the block
still there, or revoking the App alone, is not enough: a phone still signed in to Access and GitHub can sign in again.

Cloudflare sees the traffic, the session cookie included. See
[docs/security.md](docs/security.md#deciding-from-the-remote-address).

## What it is not

- **Not hosted.** It binds 127.0.0.1 only.
- **Not multi-user.** It serves one owner's factory; sessions live in memory.
- **Not a config editor.** Settings screens link each value to its file in the factory's control
  repo; you change it there by pull request. Adding a repo stays on the factory CLI.

## Contributing

```sh
pnpm dev:proxy   # console server on 127.0.0.1:5175, talking to your factory
pnpm dev         # Vite on 127.0.0.1:5174, forwarding /v1 and /_console to 5175
pnpm lint        # oxlint
pnpm test        # Vitest
pnpm exec playwright install chromium   # once, before the first test:e2e
pnpm test:e2e    # build, then Playwright against the stub factory
```

`pnpm dev` needs port 5174 free. CI runs lint, build, test and test:e2e. To save screenshots from fixture data, set
one of `AGENTS_SHOTS`, `MACHINES_SHOTS`, `MOCKS_SHOTS`, `PIPELINE_SHOTS`, `REQUEST_SHOTS`, `SETTINGS_SHOTS`,
`SHIP_SHOTS` or `SIGNIN_SHOTS` to a folder before `pnpm test:e2e`.

- **API shapes come from the factory.** They are [vendored as JSON Schemas](docs/api/README.md).
  Never guess a field.
- **Never show sample data as live.** A field the factory does not send shows as unavailable.
- **Screenshots come from the fixture harness only.**

## Read next

- [Console architecture](docs/architecture.md): how the server and the app fit.
- [Console security](docs/security.md): what the console trusts and refuses.
- [The factory](https://github.com/rmadrazo97/agentic-software-factory): everything else.
