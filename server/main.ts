// Entry point: `node server/main.ts [--port 5174] [--dist dist]`. Binds 127.0.0.1 only.
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { createProxyServer, HOST, readToken, tokenPath } from './proxy.ts'

const { values } = parseArgs({
  options: { port: { type: 'string', default: '5174' }, dist: { type: 'string' } },
})
const port = Number(values.port)
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error(`asf-gui: invalid --port ${values.port}`)
  process.exit(1)
}
const distDir = values.dist ?? fileURLToPath(new URL('../dist', import.meta.url))

const file = tokenPath()
const token = await readToken(file)
// Say where the token was looked for, never what it is.
if (!token) console.warn(`asf-gui: no API token found at ${file}; the console will show sample data`)

const server = createProxyServer({ distDir, token, log: line => console.log(`asf-gui: ${line}`) })
server.listen(port, HOST, () => {
  const addr = server.address()
  const bound = addr && typeof addr === 'object' ? addr.port : port
  console.log(`asf-gui: serving http://${HOST}:${bound} (read-only)`)
})
