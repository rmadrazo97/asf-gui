// A stub factory API for the Playwright tests: node:http on loopback, answering the reads the console server forwards
// with the fixtures in fixtures.ts. It checks the bearer key the console adds, so a test that passes proves the real
// proxy sent the read key. Anything that would change state, and any route it does not know, gets 404.
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { contextFileFor, contextFilesFor } from '../src/fixtures/v1-context.ts'
import { agentsFor } from '../src/fixtures/v1-agents.ts'
import { pipelineFor } from '../src/fixtures/v1-pipeline.ts'
import { skillsFor } from '../src/fixtures/v1-skills.ts'
import { MACHINES, SLOTS_TWO, TOOLCHAINS } from '../src/fixtures/v1-machines.ts'
import { OPERATIONS_BUSY } from '../src/fixtures/v1-operations.ts'
import { CHECKS_OFF, DECISIONS_OFF, PEOPLE_OFF } from '../src/fixtures/v1-access.ts'
import { CONFIG, HISTORY, itemStatus, NEEDS, reviewCardFor, STATUS } from './fixtures.ts'

const readBody = async (req: IncomingMessage): Promise<Record<string, unknown>> => {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  const text = Buffer.concat(chunks).toString('utf8')
  if (!text) return {}
  try {
    const v: unknown = JSON.parse(text)
    return v && typeof v === 'object' ? v as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

/** The answer to one POST /v1 read, or null for a route the stub does not serve. */
export function answer(path: string, body: Record<string, unknown>): unknown {
  switch (path) {
    case '/v1/status': {
      if (typeof body.key !== 'string') return STATUS
      const one = itemStatus(body.key)
      if (!one) return null
      const since = typeof body.sinceLogId === 'number' ? body.sinceLogId : null
      return since === null ? one : { ...one, events: (one.events ?? []).filter(e => (e.id ?? 0) > since) }
    }
    case '/v1/needs-you': return NEEDS
    case '/v1/config': return CONFIG
    case '/v1/history': return HISTORY
    case '/v1/slots': return SLOTS_TWO
    case '/v1/vm/toolchains': return TOOLCHAINS
    case '/v1/machines': return MACHINES
    case '/v1/context/files': return body.app === 'shop' ? contextFilesFor(typeof body.q === 'string' ? body.q : undefined) : null
    case '/v1/context/file': return body.app === 'shop' ? contextFileFor(body) : null
    case '/v1/pipeline': return pipelineFor(body.app)
    case '/v1/skills': return skillsFor(body.app)
    case '/v1/agents': return agentsFor(body.app)
    case '/v1/operations': return OPERATIONS_BUSY
    // A run pull request's review card, as the read key gets it: no person, so neither act is offered.
    case '/v1/review/card': return typeof body.key === 'string' ? reviewCardFor(body.key) : null
    // Security & access with the switch off (the stub's config has no `access`): the owner only, the sign-in checks,
    // the owner's decisions. The switch-on states are page.route answers in e2e/security.e2e.ts.
    case '/v1/access/people': return PEOPLE_OFF
    case '/v1/access/checks': return CHECKS_OFF
    case '/v1/access/decisions': return DECISIONS_OFF
    // The console server asks who its read key is before any read: the console door's key names nobody.
    case '/v1/whoami': return { login: null, level: null, owner: false, canDecide: false, canAct: false, decisionDoors: [] }
    default: return null
  }
}

export function createStubFactory(readKey: string): Server {
  return createServer(async (req, res) => {
    const send = (status: number, value: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(value))
    }
    if (req.headers.authorization !== `Bearer ${readKey}`) return send(401, { error: 'unauthorized' })
    const path = new URL(req.url ?? '/', 'http://stub').pathname
    if (req.method !== 'POST') return send(404, { error: 'not-found' })
    const value = answer(path, await readBody(req))
    // The factory's own not-found for a context file or an app (not the "no such action" of a route it lacks).
    if (value === null && (path.startsWith('/v1/context/') || path === '/v1/pipeline' || path === '/v1/skills' || path === '/v1/agents')) return send(404, { error: { code: 'not-found', message: 'no such file' } })
    return value === null ? send(404, { error: 'not-found' }) : send(200, value)
  })
}
