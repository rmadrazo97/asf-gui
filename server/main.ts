// Entry point: `node server/main.ts [--port N] [--api-url URL] [--console-token-file PATH] [--token-file PATH] [--dist dist]`.
// Binds 127.0.0.1 only. Without --port it takes the first free port from 5174 to 5199.
// ASF_API_URL, ASF_API_CONSOLE_TOKEN_FILE and ASF_API_TOKEN_FILE set the factory API, the console key file and the
// read key file; the flags win over them. The read key is the console key unless --token-file names another
// console-door key: the CLI's api-token is refused at start, and a key the factory reads as the owner before any read.
import { fileURLToPath } from 'node:url'
import { createProxyServer, HOST, readToken } from './proxy.ts'
import { createReadKeyCheck } from './read-key.ts'
import { loadRemoteAccess } from './remote.ts'
import { listenOnFreePort, resolveSettings, SettingsError, type Settings } from './settings.ts'

const fail = (e: unknown): never => {
  if (e instanceof SettingsError) {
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

// Remote access through Cloudflare Access is on only when .factory/console/remote.yaml exists and is valid.
const remoteFile = fileURLToPath(new URL('../.factory/console/remote.yaml', import.meta.url))
const remote = await loadRemoteAccess(remoteFile, line => console.warn(line))

// Before any read goes with the read key, the factory is asked whether that key names a person; a key that acts as
// the owner is refused, with the fix in the log line. Asked once now, so a refusal shows at start.
const readKeyCheck = createReadKeyCheck({ token, upstream: settings.apiUrl, fetch, log: line => console.error(line) })
void readKeyCheck()

const server = createProxyServer({
  distDir, token, readKeyCheck, consoleToken, consoleTokenFile: settings.consoleTokenFile, upstream: settings.apiUrl, apiPort: settings.apiPort, remote,
  log: line => console.log(`asf-gui: ${line}`),
})
try {
  const bound = await listenOnFreePort(server, HOST, settings.port)
  console.log(`asf-gui: factory API ${settings.apiUrl}`)
  console.log(`asf-gui: serving http://${HOST}:${bound} ${consoleToken ? '(decisions on this computer)' : token ? '(read-only)' : '(no factory key: no data)'}`)
  if (remote) console.log(`asf-gui: remote access on for ${remote.config.hostname} (Cloudflare Access)`)
} catch (e) {
  fail(e)
}
