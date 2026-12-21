# Factory Console

A local web console for an agentic software factory: read-only, except that on this computer the owner can sign in with GitHub and answer, accept, adjust or cancel plans. See `docs/pitch.md` and
`AGENTS.md`.
The project glossary, [`context/terms.md`](context/terms.md), lists the words and names the console uses.

## Run

```sh
pnpm install --frozen-lockfile
pnpm start            # builds, then serves on the first free port from 127.0.0.1:5174 to 5199
```

The console prints the URL it chose, for example `asf-gui: serving http://127.0.0.1:5174 (read-only)`, or `(decisions on this computer)` when the console key file is there.

## One console per factory

Run one console for each factory on this machine. Each one talks to one factory API and serves on
its own port. Flags win over environment variables, which win over the defaults:

| Setting | Flag | Env var | Default |
| --- | --- | --- | --- |
| Factory API URL | `--api-url` | `ASF_API_URL` | `http://127.0.0.1:7461` |
| Console key file (decisions, and reads) | `--console-token-file` | `ASF_API_CONSOLE_TOKEN_FILE` | `~/.config/asf/api-token-console` |
| Read key file, only to read with another console-door key | `--token-file` | `ASF_API_TOKEN_FILE` | the console key file |
| Console port | `--port` | | first free port from 5174 to 5199 |

```sh
# factory A, defaults: API on 7461, console on 5174
pnpm serve
# factory B, in another terminal: console takes the next free port (5175)
ASF_API_URL=http://127.0.0.1:7471 ASF_API_CONSOLE_TOKEN_FILE=~/.config/asf-b/api-token-console pnpm serve
# the same with flags
node server/main.ts --api-url http://127.0.0.1:7471 --console-token-file ~/.config/asf-b/api-token-console --port 5180
```

- The console holds only its own key, `api-token-console`, which factory setup writes. It never holds the CLI's
  `api-token` (that key acts as the owner): a key file named `api-token`, `api-token-slack` or
  `api-token-slack-team` (in any letter case) stops the console at start, and a read key or console key the factory
  says acts as the owner is never sent: every request with it is refused (403), with the fix in the log. Fix for
  both: start without `--token-file`, `--console-token-file` and their `ASF_API_*` variables.

- The API URL must be on loopback (`127.0.0.1`, `::1` or `localhost`); anything else stops the
  console before it serves.
- Ports: without `--port` the console tries 5174, 5175, ... up to 5199 and takes the first free one.
  An explicit `--port` that is busy makes it exit with a short message. `--port 0` takes any free port.
- The status strip shows which factory a console is connected to: the control repo
  (owner/name, from `/v1/config`) and the factory's API port.

## Remote access (Cloudflare Tunnel and Access)

The console still binds `127.0.0.1` only. A Cloudflare Tunnel forwards one public hostname to it,
and a Cloudflare Access app guards that hostname (allow list of emails, one-time PIN login).
The console reads `.factory/console/remote.yaml`. Copy the committed example,
`.factory/console/remote.example.yaml`, and fill in your values:

```yaml
hostname: console.example.com
access:
  teamDomain: yourteam.cloudflareaccess.com
  aud: <Access application audience (aud) tag>
approvedEmails:
  - first.person@example.com
```

- **The real `remote.yaml` stays on this machine and is never committed.** This repository is public
  and the file names real people's emails and your Access aud tag, so `.gitignore` excludes it. Only
  the example, with placeholder values, is committed.
- The console reads `remote.yaml` once, at startup. After a change, restart the console.
- `teamDomain` must be your Access team domain, ending in `.cloudflareaccess.com`.
- A request for `hostname` is served only with a valid `Cf-Access-Jwt-Assertion` header: signed by
  one of the team's Access keys (read from `https://<teamDomain>/cdn-cgi/access/certs` and cached for
  an hour, read again at once when a token names an unknown key, at most once a minute), with the
  configured `aud`, `iss` = `https://<teamDomain>`, not expired, and an `email` in `approvedEmails`.
  `exp` and `nbf` allow 60 seconds of clock skew. Anything else on that hostname gets 403.
- Loopback hosts (`127.0.0.1`, `localhost`, `[::1]`) work as before, with no token, unless the request
  carries a Cloudflare header (`Cf-Connecting-Ip`, `Cf-Ray` or `Cf-Access-Jwt-Assertion`): then it came
  through the tunnel and needs a valid token like the remote hostname, or gets 403 when remote access
  is off. Every other host gets 403.
- Without `remote.yaml`, or with an invalid one, remote access is off and the hostname gets 403. An
  invalid file is reported as a warning at startup.
- A remote visitor sees their verified email at the bottom of the rail.

**The approved email list lives in two places: the Cloudflare Access policy and
`approvedEmails` in `remote.yaml`. The two must match: change both together, then restart the
console.** Someone listed only in the Access policy
gets past Cloudflare but the console answers 403; someone listed only in `remote.yaml` never gets
past Cloudflare.

---

# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
