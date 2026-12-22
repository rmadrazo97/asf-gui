// Example answers of the factory's three access reads (/v1/access/people, /v1/access/checks, /v1/access/decisions)
// for Security & access, in the mock's four states: the switch off (today), on with three people, GitHub not
// answering, and a reader who is not the control repo's admin. Invented people, apps, repos and App IDs only: this repo
// is public. src/api.test.ts checks each against docs/api/v1-schemas.json.
import type { ConfigResponse } from '../api.ts'
import type { AccessChecks, AccessDecisions, AccessPeople, DecisionRow } from '../securityAccess.ts'

/** The time the e2e clock is fixed at; every row's time is before it. */
export const ACCESS_NOW = '2026-12-20T12:00:00.000Z'
const before = (min: number) => new Date(Date.parse(ACCESS_NOW) - min * 60_000).toISOString()

const OWNER = { login: 'example-owner', id: 1 }
const CONTROL = { owner: 'example', name: 'factory-control' }

/** /v1/config with the switch on and three apps besides the control repo. */
export const ACCESS_CONFIG_ON = {
  controlRepo: CONTROL,
  owner: OWNER,
  appliedCommit: 'b'.repeat(40), lastFailedCommit: null, problems: [],
  apps: [
    { name: 'shop', repo: { owner: 'example', name: 'shop' }, url: 'https://github.com/example/shop', triggers: ['request'] },
    { name: 'admin', repo: { owner: 'example', name: 'admin-panel' }, url: 'https://github.com/example/admin-panel', triggers: ['request'] },
    { name: 'docs', repo: { owner: 'example', name: 'docs-site' }, url: 'https://github.com/example/docs-site', triggers: ['request'] },
  ],
  runner: null, lanes: null, dailyRunCap: 100, paused: false,
  decisionDoors: { doors: ['cli', 'console'], origin: 'policy' },
  access: { fromGitHub: true },
  remoteMcp: { text: false, write: false },
  session: { kitText: 'An example kit text.', mcpUrl: 'http://127.0.0.1:7461/mcp' },
} satisfies ConfigResponse

/* ---------- people ---------- */

export const PEOPLE_OFF: AccessPeople = { fromGitHub: false, owner: OWNER, readAt: null, apps: [], people: [], hiddenApps: 0, more: false }

const APPS_ON: AccessPeople['apps'] = [
  { app: null, repo: CONTROL, control: true, state: 'ok', personal: true },
  { app: 'shop', repo: { owner: 'example', name: 'shop' }, control: false, state: 'ok', personal: true },
  { app: 'admin', repo: { owner: 'example', name: 'admin-panel' }, control: false, state: 'ok', personal: true },
  { app: 'docs', repo: { owner: 'example', name: 'docs-site' }, control: false, state: 'ok', personal: true },
]

const PEOPLE_ROWS: AccessPeople['people'] = [
  { login: 'ana-example', id: 101, name: 'Ana Example', roles: [{ app: null, role: 'write' }, { app: 'shop', role: 'write' }] },
  { login: 'example-owner', id: 1, name: 'Example Owner', roles: [null, 'shop', 'admin', 'docs'].map(app => ({ app, role: 'admin' as const })) },
  { login: 'lee-example', id: 102, name: 'Lee Example', roles: [{ app: 'docs', role: 'write' }] },
]

export const PEOPLE_ON: AccessPeople = { fromGitHub: true, owner: OWNER, readAt: before(1), apps: APPS_ON, people: PEOPLE_ROWS, hiddenApps: 0, more: false }

/** GitHub not answering: the last good lists, every repo unreadable. */
export const PEOPLE_DOWN: AccessPeople = {
  ...PEOPLE_ON, readAt: before(56), apps: APPS_ON.map(a => ({ ...a, state: 'unreadable' as const })),
  people: PEOPLE_ROWS.map(p => ({ ...p, roles: [] })),
}

/** What Ana sees: the control repo and shop, where she holds a role; two apps hidden. */
export const PEOPLE_VIEWER: AccessPeople = {
  ...PEOPLE_ON, apps: APPS_ON.filter(a => a.app === null || a.app === 'shop'),
  people: PEOPLE_ROWS.map(p => ({ ...p, roles: p.roles.filter(r => r.app === null || r.app === 'shop') })), hiddenApps: 2,
}

/**
 * An install whose control repo is also its one app's repo (example/studio): the factory lists the repo twice, as the
 * control repo (`app` null) and as the app. The screen shows it as one column.
 */
export const PEOPLE_SHARED_CONTROL: AccessPeople = {
  fromGitHub: true, owner: OWNER, readAt: before(1), hiddenApps: 0, more: false,
  apps: [
    { app: null, repo: { owner: 'example', name: 'studio' }, control: true, state: 'ok', personal: true },
    { app: 'studio', repo: { owner: 'example', name: 'studio' }, control: false, state: 'ok', personal: true },
  ],
  people: [
    { login: 'example-owner', id: 1, name: 'Example Owner', roles: [{ app: null, role: 'admin' }, { app: 'studio', role: 'admin' }] },
    { login: 'ana-example', id: 101, name: 'Ana Example', roles: [{ app: null, role: 'write' }, { app: 'studio', role: 'write' }] },
  ],
}

/* ---------- checks ---------- */

const SIGN_IN: NonNullable<AccessChecks['signIn']> = {
  clientId: 'Iv1.example0000000001', kind: 'github-app', slug: 'example-factory-signin', deviceFlow: 'on', checkedAt: before(5),
  callbacks: [
    { url: 'http://127.0.0.1/_console/signin/callback', use: 'console-local' },
    { url: 'http://127.0.0.1/callback', use: 'mcp-local' },
    { url: 'http://localhost/callback', use: 'mcp-local' },
  ],
}

export const CHECKS_OFF: AccessChecks = { signIn: SIGN_IN, reviewApp: null, mcp: { public: null }, github: 'ok' }

export const CHECKS_ON: AccessChecks = {
  signIn: { ...SIGN_IN, callbacks: [...SIGN_IN.callbacks, { url: 'https://factory.example.test/_console/signin/callback', use: 'console-served' }] },
  reviewApp: null,
  mcp: { public: { url: 'https://factory.example.test/mcp', clientId: 'Iv1.example0000000002', tools: ['whoami', 'needs_you', 'status'], who: 'owner', text: false, write: false } },
  github: 'ok',
}

export const CHECKS_DOWN: AccessChecks = { ...CHECKS_ON, signIn: { ...CHECKS_ON.signIn!, deviceFlow: 'not-known' }, github: 'not-answering', since: before(55) }

/** A review App set up but with device flow on: shown as a problem. */
export const CHECKS_REVIEW_APP: AccessChecks = { ...CHECKS_ON, reviewApp: { clientId: 'Iv1.example0000000003', slug: 'example-factory-reviews', deviceFlow: 'on' } }

/* ---------- decisions ---------- */

const ROWS_ON: DecisionRow[] = [
  { at: before(12), login: 'ana-example', verb: 'accepted', key: 'SHOP-29', app: 'shop', role: 'write', door: 'console' },
  { at: before(40), login: 'example-owner', verb: 'merged-on-approval', key: 'SHOP-23', app: 'shop', role: 'admin', door: 'github' },
  { at: before(65), login: 'lee-example', verb: 'asked', key: 'DOCS-6', app: 'docs', role: 'write', door: 'cli' },
  { at: before(125), login: 'ana-example', verb: 'refused', role: 'write', door: 'console', refused: { action: 'pause', rule: 'not-owner' } },
  { at: before(185), login: 'lee-example', verb: 'changes-requested', key: 'DOCS-4', app: 'docs', role: 'write', door: 'github' },
  { at: before(60 * 26), login: 'example-owner', verb: 'paused', role: 'admin', door: 'cli' },
]

export const DECISIONS_ON: AccessDecisions = { rows: ROWS_ON, hidden: 0, unnamedRefusals: 0 }

export const DECISIONS_OFF: AccessDecisions = {
  rows: [
    { at: before(40), login: 'example-owner', verb: 'merged-on-approval', key: 'SHOP-23', app: 'shop', role: 'owner', door: 'github' },
    { at: before(180), login: 'example-owner', verb: 'accepted', key: 'SHOP-27', app: 'shop', role: 'owner', door: 'console' },
    { at: before(60 * 26), login: 'example-owner', verb: 'paused', role: 'owner', door: 'cli' },
  ],
  hidden: 0, unnamedRefusals: 0,
}

/**
 * While GitHub does not answer: the two refusals the role reads caused. The factory stores a role refusal, unreadable
 * included, as check `not-owner` (intake/decision-role.ts), so they read as the role the action needs.
 */
export const DECISIONS_DOWN: AccessDecisions = {
  rows: [
    { at: before(3), login: 'ana-example', verb: 'refused', key: 'SHOP-29', app: 'shop', door: 'console', refused: { action: 'accept', rule: 'not-owner' } },
    { at: before(6), login: 'example-owner', verb: 'refused', key: 'ADMIN-31', app: 'admin', door: 'cli', refused: { action: 'retry', rule: 'not-owner' } },
    ...ROWS_ON.slice(0, 3).map(r => r.key === 'SHOP-29' ? { ...r, at: before(22) } : r),
  ],
  hidden: 0, unnamedRefusals: 0,
}

export const DECISIONS_VIEWER: AccessDecisions = {
  rows: ROWS_ON.filter(r => !r.app || r.app === 'shop'), hidden: ROWS_ON.filter(r => r.app && r.app !== 'shop').length, unnamedRefusals: 0,
}
