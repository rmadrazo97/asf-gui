# Console architecture

This page explains how the console is built: its server, what that server forwards, how people sign in, the screens
and how live data reaches them. The security rules behind each check are in [the console security rules](security.md);
this page names the checks and links there.

## Two parts

```mermaid
flowchart LR
  B["Browser: React app"]
  subgraph S["Console server, 127.0.0.1:5174-5199"]
    ST["Static files (dist/)"]
    PX["/v1 allowlist proxy"]
    CR["/_console routes: session, whoami, sign-in, decide, act, sync"]
  end
  F["Factory API, 127.0.0.1:7461"]
  G["GitHub sign-in"]
  K["Key files: console key, sign-in secret"]
  B -->|same origin| ST
  B -->|"/v1/... reads"| PX
  B -->|"/_console/..."| CR
  PX -->|"read key or console key"| F
  CR -->|"console key + person's GitHub token"| F
  CR --> G
  K -.->|read once at start| S
```

The console has two parts. A React single-page app runs in the browser. A small server, built on `node:http` with no
runtime dependencies, serves that app and is its only path to the factory API.

The server binds 127.0.0.1 only. It takes the first free port from 5174 to 5199, or the one `--port` names. It refuses
a factory API address that is not on loopback. One console talks to one factory; a second factory needs a second
console on another port.

## Request routing

```mermaid
flowchart TD
  R["Request"] --> H{"Host check"}
  H -->|"loopback Host, no cf-* header"| P{"POST?"}
  H -->|"remote hostname or any cf-* header"| J{"Access token valid?"}
  H -->|"any other Host"| E1["403"]
  J -->|no| E1
  J -->|"yes: remote"| P
  P -->|yes| GU{"POST guard"}
  GU -->|"Host or Origin not the console's"| E2["403"]
  GU -->|"not application/json"| E3["415"]
  GU -->|"body over 64 KiB"| E4["413"]
  GU -->|"body not JSON"| E5["400"]
  GU -->|pass| RT{"Path"}
  P -->|no| RT
  RT -->|"/v1/..."| V{"Which /v1 route?"}
  V -->|"config with refresh"| E6["403: Sync only"]
  V -->|"allowlisted read or explain.json"| KC{"Read key checked?"}
  V -->|"item visuals"| VI["Local only, else 403"]
  V -->|"anything else"| E7["404"]
  KC -->|"key acts as the owner"| E8["403"]
  KC -->|"factory unreachable or key not taken"| E9["502 or 503"]
  KC -->|ok| FW["Forward to the factory"]
  RT -->|"/_console/..."| D["Session, whoami, sign-in, decide, act, sync"]
  RT -->|"/_console.json"| I["API port, verified email, App secret states"]
  RT -->|"other GET"| SF["Static file or 404"]
```

| Route | Method | Key the server adds | Who may use it |
| --- | --- | --- | --- |
| `status`, `needs-you`, `history`, `config`, `digest`, `slots`, `vm/toolchains`, `learn/suggestions`, `context/files`, `context/file`, `pipeline`, `skills`, `machines`, `agents`, `operations` under `/v1/` | POST | read key; console key for local `status`, `needs-you` and `history`. `access.fromGitHub` on: console key and the person's GitHub token; with no person the console refuses all but `config` | off: local and remote; on: local, signed in (`config`: everyone) |
| `access/people`, `access/checks`, `access/decisions` under `/v1/` | POST | `access.fromGitHub` off: read key. On: console key and the person's GitHub token; with no person the console refuses | off: local and remote; on: local, signed in |
| `/v1/items/<KEY>/explain.json` | GET | read key. `access.fromGitHub` on: console key and the person's GitHub token; with no person the console refuses | off: local and remote; on: local, signed in |
| `/v1/items/<KEY>/visuals[/<name>]` | GET | console key and the person's GitHub token when signed in | local only; `access.fromGitHub` on: signed in |
| any other `/v1` path | any | none | nobody: 404 |

The server sends upstream only a content type and its own bearer key, never a browser header. It removes keys and the
decision nonce from every answer. The browser cannot reach `/v1/whoami`; only the server asks it. The browser reads who is
signed in and what they may do from `/_console/session` and `/_console/whoami`.

## Keys

| Secret | Where it lives | Who holds it |
| --- | --- | --- |
| Console key (`api-token-console`) | a file, read once at start | the server; sent only to the factory API |
| Read key | the console key, unless `--token-file` names another key the factory issued for the console | the server |
| The CLI's owner token (`api-token`) | refused | nobody |
| A person's GitHub token | server memory | the server; sent to the factory with each decision or action, and with reads while `access.fromGitHub` is on |
| Session cookie `asf_console` (remote: `__Host-asf_console_remote`) | the browser | a random id, HttpOnly |
| Sign-in client secret | an optional 0600 file | the server; sent only to GitHub |
| Review App client secret | an optional 0600 file | checked at start, only its state kept (`/_console.json`) |

The console never holds the owner's token. It stops at start when a key file carries that name. Before it sends any
key, it asks the factory's `/v1/whoami` who the key is, and refuses a key that names a person. At start the server
prints its mode: decisions on this computer, read-only when there is no console key, or no data when there is no key.

## Sign-in

| Flow | Status | Session length |
| --- | --- | --- |
| GitHub device flow | works today, once the factory has console sign-in set up | 8 hours, or less when GitHub's token ends sooner |
| GitHub web flow with PKCE | off by default: needs the 0600 client-secret file, and a page open at exactly `127.0.0.1:<port>` | as long as GitHub's refresh token; the server refreshes the access token 5 minutes before it ends and revokes it at sign-out |

Sessions live in server memory. A restart signs everyone out. The factory no longer checks how old a sign-in is.
Sign-in needs a console key, a factory config that names a sign-in client, and a local request, or the owner's at the
remote address when `remote.yaml` has a `decisions` block (8 hours at most; see `security.md`).

## Decisions and run control

| Route | Actions | Gate, read fresh each time | Proof sent to the factory |
| --- | --- | --- | --- |
| `/_console/decide` | accept, adjust, cancel, answer | local, signed in, sign-in set up, and the factory's config lets the console decide | decision nonce, GitHub token and sign-in time, in the body |
| `/_console/act` | retry, kill, close, request, pause, resume | local, signed in, sign-in set up | GitHub token in a header |
| `/_console/sync` | re-read the control repo now | local; signed in while `access.fromGitHub` is on | GitHub token when signed in |

```mermaid
sequenceDiagram
  participant P as Item panel
  participant C as Console server
  participant F as Factory API
  P->>C: POST /_console/decide with action, input and the plan seen
  C->>C: local, signed in, input valid
  C->>F: POST /v1/config, fresh
  F-->>C: sign-in client and decision doors
  C->>F: POST /v1/status for the item, with the console key
  F-->>C: decision nonce and the live plan
  alt plan or questions changed
    C-->>P: 409 with the live plan
  else same plan
    C->>F: POST /v1/accept, adjust, cancel or answer with nonce, token and sign-in time
    F-->>C: answer
    C-->>P: answer, keys and nonce removed
  end
```

The factory, not the console, checks what the person may do. The nonce never reaches the browser. A 409 means the
plan or its questions changed after the person read them, so the panel shows the new version. Adding an app is never a
console action: it stays a change in the control repo.

## Remote access

Remote access is off by default. A git-ignored `.factory/console/remote.yaml` turns it on: it names one hostname, the
Cloudflare Access team domain, the audience tag and the approved emails. A Cloudflare Tunnel forwards that hostname to
the loopback server. The console runs neither the tunnel nor the Access app.

Every remote request must carry an Access token signed with RS256 by the team's keys. Its audience and issuer must
match, it must be unexpired, and its email must be on the list. A request with any `cf-` header counts as remote,
whatever its Host says.

Remote viewers read the same allowlist with the read key while `access.fromGitHub` is off. On, they get only `config`, as
they cannot sign in (the owner can, below). Needs-you loses the titles of rows an agent raised, for
viewers: the owner signed in there while `access.fromGitHub` is on reads it as themselves, titles included. Sign-in,
decisions, run control, Sync and visuals answer 403. A `decisions` block in `remote.yaml`, off by default, lets one
Access email, the factory owner's, sign in with GitHub there, then decide and act (`security.md`, "Deciding from the
remote address"); Sync, visuals and reviews stay 403. The email list lives in two places,
the Access policy and `remote.yaml`, and a change needs a console restart.

## Screens

| Screen | Hash | Reads |
| --- | --- | --- |
| Home (all apps) | `#apps` | status, needs-you, config |
| Inbox | `#inbox`, `#app/<name>/inbox` | needs-you, status, history; an open item adds status for that key, explain.json and visuals |
| Dashboard | `#dashboard`, `#app/<name>/dashboard` | digest, one week per read |
| Runs | `#runs`, `#app/<name>/runs` | status, history |
| Agents | `#agents`; `#app/<name>/agents` | status and config; agents for the app |
| Machines | `#machines`, `#app/<name>/machines` | machines, slots, vm/toolchains, status, config |
| Context | `#context`; `#app/<name>/context` | learn/suggestions and explain.json; context/files and context/file |
| Skills & tools | `#app/<name>/skills` | skills |
| Pipeline | `#app/<name>/pipeline` | pipeline |
| Factory and app settings | `#settings`, `#app/<name>/settings` | config, status, operations |
| Health, Configuration | `#health`, `#config` | status; config |
| Security & access | `#app/<name>/security` | config |

The console has two scopes: all apps, and one app. Routing uses the URL hash, and the app rewrites old hashes to new
ones. Screens show configuration but never change it. Each settings value links to its file in the control repo.

## Live data

```mermaid
stateDiagram-v2
  [*] --> connecting
  connecting --> live: first good status read
  connecting --> offline: status read fails
  live --> stale: a status, needs-you or config read fails
  stale --> live: every failed read answers again
  stale --> offline: 3 failed status reads in a row, or 60 s with none
  offline --> live: status, needs-you and config all answer
  offline --> stale: status answers, another read still fails
```

The app reads status, needs-you and config every 15 seconds, each on its own timer. A failed read keeps the last real
data and shows its age. The console never shows sample data in place of live data. A field the factory does not send
shows as unavailable or not reported. Other screens poll their own reads only while shown; the sidebar reads the slot
count every minute.

## Testing

The end-to-end harness starts the real console server in front of a stub factory on a random loopback port. It writes
a made-up read key to a temporary folder and gives no console key, so the console runs read-only. It never uses your
factory's keys or talks to your factory. The stub answers reads from fixtures with one example app, `shop`. It does not serve digest,
suggestions, explain.json, visuals or any write, so those parts show as unavailable. The commands are in the
[README](../README.md#contributing).

## Known limits

- Remote viewers can only read. Remote decisions are planned.
- The web sign-in works only at `127.0.0.1:<port>`, not at `localhost` or the tunnel hostname.
- Role checks in the console are built, not proven: the factory's whoami sends no roles yet. The factory still checks
  every action.
- The Pipeline screen's types are written by hand. A test checks them against the vendored schemas.
- `pnpm dev` runs Vite on port 5174 and fails while another console holds that port.

## Read next

- [The console security rules](security.md)
- [The factory API shapes the console reads](api/README.md)
- [Run the console](../README.md)
