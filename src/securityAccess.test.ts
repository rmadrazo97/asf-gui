import { describe, expect, it } from 'vitest'
import { DECISIONS_DOWN, DECISIONS_ON, PEOPLE_ON, PEOPLE_SHARED_CONTROL, PEOPLE_VIEWER } from './fixtures/v1-access.ts'
import {
  decisionWords, doorWords, initials, myRoles, peopleColumns, readAccess, readSecretStates, refusalWords, refusedNeed, ROLE_TABLE, rolesOf, securityPrompt, youCan,
  type DecisionRow,
} from './securityAccess.ts'

const answer = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const refused = (status: number, rule: string, code = 'refused') => answer(status, { error: { code, message: 'no', rule } })

describe('readAccess: each answer as a state the screen words', () => {
  it('an answer is ok; a non-object answer failed', async () => {
    expect(await readAccess('/v1/access/people', answer(200, PEOPLE_ON))).toEqual({ state: 'ok', data: PEOPLE_ON })
    expect(await readAccess('/v1/access/people', answer(200, [1]))).toEqual({ state: 'failed' })
  })
  it('the console\'s own 422 sign-in-again, a 401 and the remote refusal ask for a sign-in', async () => {
    expect(await readAccess('/v1/access/checks', refused(422, 'sign-in-again'))).toEqual({ state: 'sign-in' })
    expect(await readAccess('/v1/access/checks', answer(401, { error: { code: 'unauthorized' } }))).toEqual({ state: 'sign-in' })
    expect(await readAccess('/v1/access/checks', refused(403, 'remote'))).toEqual({ state: 'sign-in' })
  })
  it('GitHub not answering the role read is down; another role rule is refused with its rule', async () => {
    expect(await readAccess('/v1/access/people', refused(422, 'role-unreadable'))).toEqual({ state: 'down' })
    expect(await readAccess('/v1/access/people', refused(403, 'role-none', 'forbidden'))).toEqual({ state: 'refused', rule: 'role-none' })
  })
  it('GitHub not verifying the person\'s token (503 unavailable, no rule) is down too', async () => {
    const body = { error: { code: 'unavailable', message: 'the forge could not verify the user token; nothing was done' } }
    expect(await readAccess('/v1/access/people', answer(503, body))).toEqual({ state: 'down' })
  })
  it('an unbound route or a door that does not serve it is off; the switch unread, another 503 or a throw failed', async () => {
    expect(await readAccess('/v1/access/decisions', answer(404, { error: { code: 'not-found', message: 'no such action' } }))).toEqual({ state: 'off' })
    expect(await readAccess('/v1/access/decisions', refused(403, 'door', 'forbidden'))).toEqual({ state: 'off' })
    expect(await readAccess('/v1/access/decisions', refused(503, 'access-switch', 'unavailable'))).toEqual({ state: 'failed' })
    expect(await readAccess('/v1/access/decisions', refused(503, 'no-handler', 'unavailable'))).toEqual({ state: 'refused', rule: 'no-handler' })
    expect(await readAccess('/v1/access/decisions', answer(502, { error: 'factory unreachable' }))).toEqual({ state: 'failed' })
    expect(await readAccess('/v1/access/decisions', async () => { throw new Error('x') })).toEqual({ state: 'failed' })
  })
  it('it posts {} to the path it names', async () => {
    const sent: [string, RequestInit | undefined][] = []
    await readAccess('/v1/access/checks', async (i, init) => { sent.push([String(i), init]); return new Response('{}') })
    expect(sent[0][0]).toBe('/v1/access/checks')
    expect(sent[0][1]?.method).toBe('POST')
    expect(sent[0][1]?.body).toBe('{}')
  })
})

describe('readSecretStates: /_console.json\'s codes only', () => {
  it('reads the two codes, and nothing else', async () => {
    expect(await readSecretStates(answer(200, { apiPort: 7461, signIn: { web: 'on' }, review: { secret: 'problem' } }))).toEqual({ signInWeb: 'on', reviewSecret: 'problem' })
    expect(await readSecretStates(answer(200, { signIn: { web: 'maybe' } }))).toEqual({ signInWeb: null, reviewSecret: null })
    expect(await readSecretStates(answer(500, {}))).toEqual({ signInWeb: null, reviewSecret: null })
  })
})

describe('the decisions in words', () => {
  const row = (r: Partial<DecisionRow>): DecisionRow => ({ at: '2026-12-20T11:00:00.000Z', login: 'ana-example', verb: 'accepted', door: 'console', ...r })
  it('says what was done, and to the factory or an app when there is no item', () => {
    expect(decisionWords(row({ verb: 'asked', key: 'SHOP-1' }))).toBe('asked for')
    expect(decisionWords(row({ verb: 'paused' }))).toBe('paused the factory')
    expect(decisionWords(row({ verb: 'resumed', app: 'shop' }))).toBe('resumed the app')
    expect(decisionWords(row({ verb: 'stopped' }))).toBe('stopped everything')
    expect(decisionWords(row({ verb: 'changes-requested', key: 'SHOP-1' }))).toBe('requested changes on')
    expect(decisionWords(row({ verb: 'refused', refused: { action: 'pause', rule: 'not-owner' } }))).toBe('pause the factory')
    expect(decisionWords(row({ verb: 'refused', key: 'SHOP-1', refused: { action: 'kill', rule: 'not-owner' } }))).toBe('stop')
  })
  it('a row with no door of the factory\'s is GitHub\'s, and a review there is a GitHub review', () => {
    expect(doorWords(row({ door: 'github', verb: 'merged-on-approval' }))).toBe('GitHub review')
    expect(doorWords(row({ door: 'github', verb: 'closed' }))).toBe('GitHub')
    expect(doorWords(row({ door: 'cli' }))).toBe('CLI')
  })
  it('a role refusal names the role and the repo; with the switch off only the owner decides', () => {
    const repoOf = (a: string | null) => (a === null ? 'example/factory-control' : `example/${a}`)
    const pause = row({ verb: 'refused', refused: { action: 'pause', rule: 'not-owner' } })
    expect(refusalWords(pause, true, repoOf)).toBe('needs maintain on example/factory-control')
    expect(refusalWords(pause, false, repoOf)).toBe('only the owner decides')
    expect(refusalWords(row({ verb: 'refused', key: 'SHOP-1', app: 'shop', refused: { action: 'accept', rule: 'level-too-low' } }), true, repoOf)).toBe('needs write on example/shop')
    expect(refusalWords(row({ verb: 'refused', key: 'SHOP-1', app: 'shop', refused: { action: 'accept', rule: 'level-unreadable' } }), true, repoOf)).toBe('GitHub did not answer')
    // A role read GitHub did not answer is stored as `not-owner` too: the row names the role the action needs.
    expect(refusalWords(DECISIONS_DOWN.rows[0], true, repoOf)).toBe('needs write on example/shop')
    expect(refusalWords(row({ verb: 'refused', refused: { action: 'accept', rule: 'some-new-rule' } }), true, repoOf)).toBe('some new rule')
  })
  it('one app\'s resume and stop need the app\'s maintain; stopping everything needs the control repo\'s admin', () => {
    expect(refusedNeed('resume', 'shop', false)).toEqual({ role: 'maintain', on: 'app' })
    expect(refusedNeed('resume', undefined, false)).toEqual({ role: 'maintain', on: 'factory' })
    expect(refusedNeed('kill', 'shop', false)).toEqual({ role: 'maintain', on: 'app' })
    expect(refusedNeed('kill', undefined, false)).toEqual({ role: 'admin', on: 'factory' })
    expect(refusedNeed('kill', 'shop', true)).toEqual({ role: 'write', on: 'app' })
    expect(refusedNeed('onboard', undefined, false)).toBeNull()
  })
  it('the fixtures\' rows all have words', () => {
    for (const r of DECISIONS_ON.rows) expect(decisionWords(r)).not.toBe('')
  })
})

describe('what the reader may do', () => {
  it('lists the apps an app row reaches, and says yes or no for a control-repo row', () => {
    const mine = rolesOf(PEOPLE_VIEWER, 'Ana-Example')!
    const by = (id: string) => ROLE_TABLE.find(r => r.id === id)!
    // The control repo is not an app here: an app's action reaches shop only.
    expect(youCan(by('decide'), mine, PEOPLE_VIEWER.apps)).toEqual({ ok: true, apps: ['shop'] })
    expect(youCan(by('app-run'), mine, PEOPLE_VIEWER.apps)).toEqual({ ok: false, apps: [] })
    expect(youCan(by('propose'), mine, PEOPLE_VIEWER.apps).ok).toBe(true)
    expect(youCan(by('factory-run'), mine, PEOPLE_VIEWER.apps).ok).toBe(false)
  })
  it('whoami\'s roles come first: the control repo\'s for control rows, each app\'s for its app; the list is the fallback', () => {
    const mine = myRoles({ factory: 'maintain', apps: [{ app: 'docs', role: 'admin' }] }, PEOPLE_VIEWER, 'ana-example')!
    expect(mine.get(null)).toBe('maintain')
    expect(mine.get('docs')).toBe('admin')
    expect(mine.get('shop')).toBeUndefined()
    const by = (id: string) => ROLE_TABLE.find(r => r.id === id)!
    expect(youCan(by('factory-run'), mine, PEOPLE_VIEWER.apps).ok).toBe(true)
    expect(youCan(by('all'), mine, PEOPLE_VIEWER.apps).ok).toBe(false)
    expect(myRoles(undefined, PEOPLE_VIEWER, 'ana-example')!.get('shop')).toBe('write')
    expect(myRoles(undefined, PEOPLE_VIEWER, null)).toBeNull()
  })
  it('a login the list does not name holds nothing', () => {
    expect([...rolesOf(PEOPLE_ON, 'nobody')!]).toEqual([])
    expect(rolesOf(PEOPLE_ON, null)).toBeNull()
  })
})

describe('small words', () => {
  it('initials come from the name, else the login', () => {
    expect(initials('Ana Example', 'ana-example')).toBe('AE')
    expect(initials(undefined, 'lee-example')).toBe('LE')
    expect(initials(null, null)).toBe('?')
  })
  it('the prompt turns the switch on, or changes the files, by pull request', () => {
    expect(securityPrompt(false, 'example/factory-control')).toBe("Turn on GitHub roles: set x-asf.policy.access.fromGitHub: true in .factory/factory.yaml of example/factory-control and open a PR. Don't merge it.")
    expect(securityPrompt(true, null)).toContain("in .factory/ of the factory's control repo")
  })
})

describe('peopleColumns: one column per repo', () => {
  it('a control repo that is also an app\'s repo is that app\'s column, tagged as the control repo', () => {
    const cols = peopleColumns(PEOPLE_SHARED_CONTROL.apps)
    expect(cols.map(a => [a.app, a.control])).toEqual([['studio', true]])
  })
  it('the repo matches whatever its case; an unreadable control repo makes the column unreadable', () => {
    const apps = [{ ...PEOPLE_SHARED_CONTROL.apps[0], repo: { owner: 'Example', name: 'Studio' }, state: 'unreadable' as const }, PEOPLE_SHARED_CONTROL.apps[1]]
    expect(peopleColumns(apps)).toEqual([{ ...PEOPLE_SHARED_CONTROL.apps[1], control: true, state: 'unreadable' }])
  })
  it('a separate control repo keeps its own column', () => {
    expect(peopleColumns(PEOPLE_ON.apps)).toEqual(PEOPLE_ON.apps)
  })
})
