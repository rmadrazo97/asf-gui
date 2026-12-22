// Starts what the Playwright tests drive: the stub factory (stub-factory.ts) on a free loopback port, and the real
// console server (server/main.ts, serving dist/) in front of it, with a made-up read key in a temp folder and no
// console key, so it never reads ~/.config/asf or talks to a real factory. The server still reads
// .factory/console/remote.yaml if this checkout has one (loopback stays allowed then). Playwright's webServer runs
// this and waits for the console's port (E2E_PORT, default 5299). It stops both, and removes the temp folder, on
// SIGTERM (playwright.config.ts's gracefulShutdown) or SIGINT.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createStubFactory } from './stub-factory.ts'

const READ_KEY = 'e2e-stub-read-key'
const port = process.env.E2E_PORT ?? '5299'
const root = fileURLToPath(new URL('..', import.meta.url))

const dir = await mkdtemp(join(tmpdir(), 'asf-gui-e2e-'))
const tokenFile = join(dir, 'read-key')
await writeFile(tokenFile, READ_KEY, { mode: 0o600 })

const stub = createStubFactory(READ_KEY)
stub.listen(0, '127.0.0.1')
await once(stub, 'listening')
const address = stub.address()
const stubPort = address && typeof address === 'object' ? address.port : 0
console.log(`e2e: stub factory on http://127.0.0.1:${stubPort}`)

const consoleServer = spawn(process.execPath, [
  join(root, 'server', 'main.ts'), '--port', port, '--api-url', `http://127.0.0.1:${stubPort}`,
  '--token-file', tokenFile, '--console-token-file', join(dir, 'no-console-key'), '--dist', join(root, 'dist'),
  // Never the real App secrets under ~/.config/asf: both point into the temp dir, where there are none.
  '--signin-secret-file', join(dir, 'no-signin-secret'), '--review-secret-file', join(dir, 'no-review-secret'),
], { stdio: 'inherit' })

let stopping = false
const stop = async (code: number) => {
  if (stopping) return
  stopping = true
  consoleServer.kill('SIGTERM')
  stub.close()
  await rm(dir, { recursive: true, force: true })
  process.exit(code)
}
consoleServer.on('exit', code => void stop(code ?? 1))
process.on('SIGTERM', () => void stop(0))
process.on('SIGINT', () => void stop(0))
