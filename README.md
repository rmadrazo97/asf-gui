# Factory Console

A read-only, local web console for an agentic software factory. See `docs/pitch.md` and
`AGENTS.md`.

## Run

```sh
pnpm install --frozen-lockfile
pnpm start            # builds, then serves on the first free port from 127.0.0.1:5174 to 5199
```

The console prints the URL it chose, for example `asf-gui: serving http://127.0.0.1:5174 (read-only)`.

## One console per factory

Run one console for each factory on this machine. Each one talks to one factory API and serves on
its own port. Flags win over environment variables, which win over the defaults:

| Setting | Flag | Env var | Default |
| --- | --- | --- | --- |
| Factory API URL | `--api-url` | `ASF_API_URL` | `http://127.0.0.1:7461` |
| API token file | `--token-file` | `ASF_API_TOKEN_FILE` | `~/.config/asf/api-token` |
| Console port | `--port` | | first free port from 5174 to 5199 |

```sh
# factory A, defaults: API on 7461, console on 5174
pnpm serve
# factory B, in another terminal: console takes the next free port (5175)
ASF_API_URL=http://127.0.0.1:7471 ASF_API_TOKEN_FILE=~/.config/asf-b/api-token pnpm serve
# the same with flags
node server/main.ts --api-url http://127.0.0.1:7471 --token-file ~/.config/asf-b/api-token --port 5180
```

- The API URL must be on loopback (`127.0.0.1`, `::1` or `localhost`); anything else stops the
  console before it serves.
- Ports: without `--port` the console tries 5174, 5175, ... up to 5199 and takes the first free one.
  An explicit `--port` that is busy makes it exit with a short message. `--port 0` takes any free port.
- The status strip shows which factory a console is connected to: the control repo
  (owner/name, from `/v1/config`) and the factory's API port.

## Remote access (Cloudflare Tunnel and Access)

The console still binds `127.0.0.1` only. A Cloudflare Tunnel forwards one public hostname to it,
and a Cloudflare Access app guards that hostname (allow list of emails, one-time PIN login).
The console reads `.factory/console/remote.yaml` (example: `docs/remote.example.yaml`):

```yaml
hostname: console.example.com
access:
  teamDomain: yourteam.cloudflareaccess.com
  aud: <Access application audience (aud) tag>
approvedEmails:
  - first.person@example.com
```

- A request for `hostname` is served only with a valid `Cf-Access-Jwt-Assertion` header: signed by
  one of the team's Access keys (read from `https://<teamDomain>/cdn-cgi/access/certs` and cached for
  an hour), with the configured `aud`, `iss` = `https://<teamDomain>`, not expired, and an `email`
  in `approvedEmails`. Anything else on that hostname gets 403.
- Loopback hosts (`127.0.0.1`, `localhost`, `[::1]`) work as before, with no token. Every other host
  gets 403.
- Without `remote.yaml`, or with an invalid one, remote access is off and the hostname gets 403.
- A remote visitor sees their verified email at the bottom of the rail.

**The approved email list lives in two places: the Cloudflare Access policy and
`approvedEmails` in `remote.yaml`. Change both together.** Someone listed only in the Access policy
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
