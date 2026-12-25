// Entry point: `node server/main.ts [--port N] [--api-url URL] [--console-token-file PATH] [--token-file PATH] [--signin-secret-file PATH] [--review-secret-file PATH] [--dist dist]`.
// Binds 127.0.0.1 only. Without --port it takes the first free port from 5174 to 5199.
// ASF_API_URL, ASF_API_CONSOLE_TOKEN_FILE and ASF_API_TOKEN_FILE set the factory API, the console key file and the
// read key file; the flags win over them. The read key is the console key unless --token-file names another
// console-door key: the CLI's api-token is refused at start, and a key the factory reads as the owner (read key or
// console key, whatever its file is called) before anything is sent with it.
import { fileURLToPath } from 'node:url'
import { createProxyServer, HOST, readToken } from './proxy.ts'
import { CONSOLE_KEY_REFUSED, createReadKeyCheck, gateKeys } from './read-key.ts'
import { loadRemoteAccess, RemoteDecisionsError, type RemoteAccess } from './remote.ts'
import { listenOnFreePort, resolveSettings, SettingsError, type Settings } from './settings.ts'
import { readReviewSecret } from './review-web.ts'
import { readSignInSecret } from './signin-web.ts'

const fail = (e: unknown): never => {
  if (e instanceof SettingsError || e instanceof RemoteDecisionsError) {
    console.error(`asf-gui: ${e.message}`)
    process.exit(1)
  }
  throw e
}

let settings: Settings
try {
  settings = resolveSettings(process.argv.slice(2))
} catch (e) {
  settings = fail(e)
}
const distDir = settings.distDir ?? fileURLToPath(new URL('../dist', import.meta.url))

const token = await readToken(settings.tokenFile)
// Say where the key was looked for, never what it is.
if (!token) console.warn(`asf-gui: no console read key found at ${settings.tokenFile}; the console shows no factory data (factory setup writes ~/.config/asf/api-token-console; or pass --token-file)`)
const consoleToken = await readToken(settings.consoleTokenFile)
if (!consoleToken && token) console.warn(`asf-gui: no console API key found at ${settings.consoleTokenFile}; the console stays read-only (set --console-token-file or ASF_API_CONSOLE_TOKEN_FILE)`)

// GitHub's web sign-in is on only when the sign-in App's client secret file is there and safe (0600, this user's).
// Missing: the device sign-in, as before, and nothing is said. Unsafe: the device sign-in, and the log names the path.
const secretFile = await readSignInSecret(settings.signInSecretFile)
if (secretFile && 'problem' in secretFile) console.warn(`asf-gui: ${secretFile.problem}; web sign-in is off, device sign-in stays`)
const signInSecret = secretFile && 'secret' in secretFile ? secretFile.secret : null
const signInWeb = signInSecret ? 'on' : secretFile ? 'problem' : 'off'

// Approve and request changes as GitHub reviews are on only when the review App's client secret file is there and safe.
// Missing: no reviews from the console (the card keeps its pull request link), and nothing is said. Unsafe: the log names
// the path. Its state (ok, missing or problem) is also said in /_console.json for Security & access, never the secret.
const reviewFile = await readReviewSecret(settings.reviewSecretFile)
if (reviewFile && 'problem' in reviewFile) console.warn(`asf-gui: ${reviewFile.problem}; reviews from the console are off`)
const reviewApp = reviewFile && 'secret' in reviewFile ? reviewFile : null
const reviewSecret = reviewApp ? 'ok' : reviewFile ? 'problem' : 'missing'

// Remote access through Cloudflare Access is on only when .factory/console/remote.yaml exists and is valid.
const remoteFile = fileURLToPath(new URL('../.factory/console/remote.yaml', import.meta.url))
// Its `decisions` block lets the factory's owner, at its `ownerEmail`, sign in, decide and act there; a block it does not
// know stops the console here. It needs the web sign-in, so without the client secret the remote address stays view only.
let remote: RemoteAccess | null
try {
  remote = await loadRemoteAccess(remoteFile, line => console.warn(line))
} catch (e) {
  remote = fail(e)
}
const remoteDecides = !!remote?.config.decider
if (remoteDecides && !signInSecret) console.warn('asf-gui: decisions from the remote address need the web sign-in (factory setup signin); it stays view only')
if (remoteDecides && !consoleToken) console.warn('asf-gui: decisions from the remote address need the console API key; it stays view only')

// Before any read goes with the read key, the factory is asked whether that key names a person; a key that acts as
// the owner is refused, with the fix in the log line. Asked once now, so a refusal shows at start.
// When the read key is the console key (the default), the refusal names the console key's fix, as both are refused.
const readKeyCheck = createReadKeyCheck({
  token, upstream: settings.apiUrl, fetch, log: line => console.error(line),
  ...(token && token === consoleToken ? { ownerRefused: CONSOLE_KEY_REFUSED } : {}),
})
void readKeyCheck()
// The console key gets the same check (one check when it is the read key), and every request the server sends with
// either key waits for its check: reads, decisions, run control, sync and visuals alike. A key that acts as the
// owner is never sent, whatever its file is called.
const consoleKeyCheck = consoleToken && consoleToken !== token
  ? createReadKeyCheck({ token: consoleToken, upstream: settings.apiUrl, fetch, log: line => console.error(line), ownerRefused: CONSOLE_KEY_REFUSED })
  : readKeyCheck
if (consoleKeyCheck !== readKeyCheck) void consoleKeyCheck()
const gatedFetch = gateKeys(fetch, [{ token, check: readKeyCheck }, { token: consoleToken, check: consoleKeyCheck }])

const server = createProxyServer({
  distDir, token, readKeyCheck, consoleToken, consoleTokenFile: settings.consoleTokenFile, upstream: settings.apiUrl, apiPort: settings.apiPort, remote, fetch: gatedFetch, signInSecret,
  signInWeb, reviewSecret, reviewApp,
  log: line => console.log(`asf-gui: ${line}`),
})
try {
  const bound = await listenOnFreePort(server, HOST, settings.port)
  console.log(`asf-gui: factory API ${settings.apiUrl}`)
  console.log(`asf-gui: serving http://${HOST}:${bound} ${consoleToken ? '(decisions on this computer)' : token ? '(read-only)' : '(no factory key: no data)'}`)
  if (signInSecret) console.log('asf-gui: GitHub web sign-in on (sign-in App client secret found)')
  if (reviewApp) console.log('asf-gui: reviews from the console on (review App client secret found)')
  if (remote) console.log(`asf-gui: remote access on for ${remote.config.hostname} (Cloudflare Access)${remoteDecides && signInSecret && consoleToken ? ', the owner may decide there after GitHub sign-in' : ''}`)
} catch (e) {
  fail(e)
}
