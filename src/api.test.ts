// The fields of src/api.ts that the Requests, Results and Inbox pages read, checked against the vendored schemas.
import { describe, expect, expectTypeOf, it } from 'vitest'
import schemas from '../docs/api/v1-schemas.json'
import { NEED_KINDS } from './inbox.ts'
import { ACT_NEEDS, GITHUB_ROLES } from './access.ts'
import type { ConfigResponse, ContextFileResponse, ContextFileRow, ContextFilesResponse, ContextLeftOut } from './api.ts'
import { CONTEXT_BODIES, CONTEXT_FILES, contextFileFor, contextFilesFor, CONTEXT_ROWS } from './fixtures/v1-context.ts'
import { PIPELINE } from './fixtures/v1-pipeline.ts'
import { SKILLS_ANSWER } from './fixtures/v1-skills.ts'
import { MACHINES, MACHINES_64, MACHINES_NULLS, machinesWith } from './fixtures/v1-machines.ts'
import { AGENTS_RESPONSE } from './fixtures/v1-agents.ts'
import {
  APPROVE_INPUT, APPROVED, APPROVED_BY_WRITER, CARD_CODE_OWNER, CARD_CODE_OWNER_MINE, CARD_DOOR_OFF, CARD_LAST_ROUND, CARD_MOVED, CARD_NO_APP,
  CARD_NO_WRITE, CARD_READY, CARD_SELF, CARD_SIGNED_OUT, CHANGES_REQUESTED, CHANGES_REQUESTED_LAST, REQUEST_CHANGES_INPUT, REVIEW_CARD,
} from './fixtures/v1-review.ts'
import type { AgentsResponse } from './agentsApi.ts'
import { OPERATIONS_BUSY, OPERATIONS_CALM, SETTINGS_CONFIG } from './fixtures/v1-operations.ts'
import * as ACCESS from './fixtures/v1-access.ts'
import { DECISION_DOORS, DECISION_VERBS, REFUSED_ACTIONS, ROLE_TABLE } from './securityAccess.ts'
import type { ConfigBudget, OperationsResponse } from './settingsApi.ts'
import type {
  AppHeartbeat, AppHeartbeatRow, BlockedRow, BriefRow, CloseReason, DigestResponse, DigestResults, DigestWindow, EndedRow, FailedRunRow, FailedRuns, HandOver, HistoryInput, HistoryState, KillInput, Level, LevelWaitRow, NoChange, NeedsYouResponse, Plain, Progress,
  QuestionRow, RaisedRow, RunEndReason, RunPrRow, SessionPrRow, SpendRow, StepKind, StepsRow, TakenBackRow, WhoamiView, StatusItem, StatusResponse,
  DeployCheck, DeployState, PauseInput, RequestInput, RequestOutput, ResumeInput,
} from './api.ts'
import {
  BARE_ROWS, BLOCKED, CLOSE_IN, CLOSE_OUT, CONTEXT_PR, CONTEXT_PR_LOST, FAILED_RUN_NO_CHANGE, FAILED_RUN_PR_MERGED, FAILED_TRIAGE, FULL_ROWS, HISTORY_PAGE, HISTORY_ROWS, KILL_IN, KILL_OUT, LEVEL_WAIT,
  RETRY_IN, RETRY_OUT, RETRY_TRIAGE_OUT, RUN_PR_CONFLICT, SESSION_BRANCH, WHOAMI_OWNER, WHOAMI_SIGNED_OUT,
} from './fixtures/v1-inbox.ts'
import {
  countsOnlyWeek, digestWeek, digestWindow, ENDED_WEEK, FAILED_RUNS_WEEK, fieldsWeek, olderFactoryWeek, peopleHiddenWeek, quietWeek, SPEND_WEEK, STEPS_WEEK,
  TAKEN_BACK_WEEK, withFields,
} from './fixtures/v1-digest.ts'

/** The parts of a JSON Schema these tests read. */
interface Schema { properties: Record<string, Schema>; items: Schema; oneOf: Schema[]; required: string[]; enum?: string[]; const?: string; maxItems?: number }
const actions = schemas.actions as unknown as Record<string, { output: Schema }>
const [factory, item] = actions['/v1/status'].output.oneOf
const rows = actions['/v1/needs-you'].output.properties.rows.items.oneOf
const needsRow = (kind: string) => rows.find(r => r.properties.kind.const === kind)!.properties

// One value of each type with every field; `satisfies` makes the type-check fail when api.ts names other fields.
const plain = { text: 'Being built now.', who: 'factory' } satisfies Required<Plain>
const progress = { percent: 33, step: 'build', back: 'A test failed.' } satisfies Required<Progress>
const handOver = { state: 'decision', reason: 'A test failed.' } satisfies Required<HandOver>
const results = { merged: 4, timesNeeded: 1.5, hoursToLive: 3, waitingShare: null } satisfies Required<DigestResults>
const fields = (s: Schema) => Object.keys(s.properties)

describe('the fields for Requests and Results are what the factory serves', () => {
  it.each([
    ['an open request', factory.properties.items.items],
    ['a merged request', factory.properties.merged.items],
    ['one request', item.properties.item],
  ])('%s has the sentence, who acts next and the progress, all optional', (_, row) => {
    expect(fields(row.properties.plain)).toEqual(Object.keys(plain))
    expect(row.properties.plain.properties.who.enum).toEqual(['factory', 'requester', 'owner', 'nobody'])
    expect(fields(row.properties.progress)).toEqual(Object.keys(progress))
    expect(row.properties.progress.properties.step.enum).toEqual(['understand', 'plan', 'build', 'check', 'ready', 'live'])
    expect(row.properties.progress.required).not.toContain('back')
    for (const f of ['plain', 'progress']) expect(row.required).not.toContain(f)
  })

  it('a row names the request that took it back, by its key; optional', () => {
    for (const row of [factory.properties.items.items, factory.properties.merged.items, item.properties.item]) {
      expect(row.properties.takenBackBy).toEqual({ type: 'string', pattern: expect.any(String) })
      expect(row.required).not.toContain('takenBackBy')
    }
    expectTypeOf<StatusItem['takenBackBy']>().toEqualTypeOf<string | undefined>()
  })

  it('status lists at most 20 merged requests beside the open ones, and an older factory lists none', () => {
    expect(factory.properties.merged.maxItems).toBe(20)
    expect(factory.required).not.toContain('merged')
  })

  it('a change and a failed run carry the hand-over; a failed run is never ready', () => {
    for (const kind of ['run-pr', 'failed-run']) expect(fields(needsRow(kind).handOver)).toEqual(Object.keys(handOver))
    expect(needsRow('run-pr').handOver.properties.state.enum).toEqual(['ready', 'decision'])
    expect(needsRow('failed-run').handOver.properties.state.const).toBe('decision')
  })

  it('the digest has the four Results fields, and an older factory has none', () => {
    const digest = actions['/v1/digest'].output
    expect(fields(digest.properties.results)).toEqual(Object.keys(results))
    expect(digest.required).not.toContain('results')
  })

  it('src/api.ts has them under the same names, all optional (the type-check fails when not)', () => {
    expectTypeOf<StatusItem['plain']>().toEqualTypeOf<Plain | undefined>()
    expectTypeOf<StatusItem['progress']>().toEqualTypeOf<Progress | undefined>()
    expectTypeOf<StatusResponse['merged']>().toEqualTypeOf<StatusItem[] | undefined>()
    expectTypeOf<RunPrRow['handOver']>().toEqualTypeOf<HandOver | undefined>()
    expectTypeOf<FailedRunRow['handOver']>().toEqualTypeOf<HandOver | undefined>()
    expectTypeOf<DigestResponse['results']>().toEqualTypeOf<DigestResults | undefined>()
  })
})

/* ---------- the Inbox's shapes (src/fixtures/v1-inbox.ts) ---------- */

/** The JSON Schema words the vendored file uses, checked the way the factory's zod schemas check them (no `format`). */
interface Json { type?: string | string[]; const?: unknown; enum?: unknown[]; pattern?: string; minLength?: number; maxLength?: number; minimum?: number; maximum?: number;
  exclusiveMinimum?: number; minItems?: number; maxItems?: number; properties?: Record<string, Json>; required?: string[]; additionalProperties?: boolean;
  items?: Json; anyOf?: Json[]; oneOf?: Json[] }
/** Every place `value` breaks `s`, as paths; empty when it fits. */
function misfits(s: Json, value: unknown, at = '$'): string[] {
  if ((s as unknown) === true) return []
  if ((s as unknown) === false) return [`${at}: not allowed`]
  if (s.anyOf || s.oneOf) {
    const fits = (s.anyOf ?? s.oneOf)!.filter(x => misfits(x, value, at).length === 0).length
    return (s.oneOf ? fits === 1 : fits > 0) ? [] : [`${at}: fits ${fits} of the alternatives`]
  }
  const bad = (why: string) => [`${at}: ${why}`]
  // `type: ['number', 'null']`: fits when one of the types does.
  if (Array.isArray(s.type)) return s.type.some(t => misfits({ ...s, type: t }, value, at).length === 0) ? [] : bad(`not ${s.type.join(' or ')}`)
  if ('const' in s && value !== s.const) return bad(`not ${JSON.stringify(s.const)}`)
  if (s.enum && !s.enum.includes(value)) return bad(`${JSON.stringify(value)} not in the enum`)
  switch (s.type) {
    case 'null': return value === null ? [] : bad('not null')
    case 'boolean': return typeof value === 'boolean' ? [] : bad('not a boolean')
    case 'integer': case 'number': {
      if (typeof value !== 'number' || (s.type === 'integer' && !Number.isInteger(value))) return bad(`not an ${s.type}`)
      if ((s.minimum !== undefined && value < s.minimum) || (s.maximum !== undefined && value > s.maximum)
        || (s.exclusiveMinimum !== undefined && value <= s.exclusiveMinimum)) return bad('out of range')
      return []
    }
    case 'string': {
      if (typeof value !== 'string') return bad('not a string')
      if ((s.minLength !== undefined && value.length < s.minLength) || (s.maxLength !== undefined && value.length > s.maxLength)) return bad('length')
      return s.pattern && !new RegExp(s.pattern, 'u').test(value) ? bad(`does not match ${s.pattern}`) : []
    }
    case 'array': {
      if (!Array.isArray(value)) return bad('not an array')
      if ((s.minItems !== undefined && value.length < s.minItems) || (s.maxItems !== undefined && value.length > s.maxItems)) return bad('item count')
      const pre = (s as { prefixItems?: Json[] }).prefixItems
      if (pre) return value.flatMap((v, i) => misfits(i < pre.length ? pre[i] : (s.items ?? (true as unknown as Json)), v, `${at}[${i}]`))
      return value.flatMap((v, i) => misfits(s.items!, v, `${at}[${i}]`))
    }
    case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return bad('not an object')
      const o = value as Record<string, unknown>, props = s.properties ?? {}
      return [
        ...(s.required ?? []).filter(k => !(k in o)).map(k => `${at}.${k}: missing`),
        ...Object.keys(o).flatMap(k => (k in props ? misfits(props[k], o[k], `${at}.${k}`) : s.additionalProperties === false ? [`${at}.${k}: not in the schema`] : s.additionalProperties && typeof s.additionalProperties === 'object' ? misfits(s.additionalProperties as Json, o[k], `${at}.${k}`) : [])),
      ]
    }
  }
  return []
}

const part = (name: 'actions' | 'runControl' | 'reviews', path: string) => (schemas as unknown as Record<string, Record<string, { input: Json; output: Json }>>)[name][path]
const rowSchema = (kind: string) => (part('actions', '/v1/needs-you').output.properties!.rows.items!.oneOf!).find(r => r.properties!.kind.const === kind)!
const sorted = (xs: Iterable<string>) => [...xs].sort()
const enumOf = (s: Json) => (s as { enum?: string[]; items?: { enum?: string[] }; anyOf?: { enum?: string[] }[] })
const values = (s: Json): string[] => { const e = enumOf(s); return e.enum ?? e.items?.enum ?? e.anyOf?.find(x => x.enum)?.enum ?? [] }

// Each union of src/api.ts as a record: the type-check fails when a value is missing or extra, the test when the schema differs.
const REASONS = {
  limit: 1, preflight: 1, checks: 1, harness: 1, 'forbidden-path': 1, 'hidden-text': 1, interrupted: 1, 'ci-check': 1, sandbox: 1, expired: 1, killed: 1,
  closed: 1, 'isolation-unavailable': 1, 'proxy-lost': 1, budget: 1, 'route-changed': 1, review: 1, 'no-change': 1, 'blocked-prerequisite': 1,
} satisfies Record<RunEndReason, 1>
const HISTORY_STATES = { merged: 1, 'taken-back': 1, cancelled: 1, expired: 1, failed: 1 } satisfies Record<HistoryState, 1>
const CLOSE_REASONS = { wrong: 1, 'not-worth-it': 1, duplicate: 1, later: 1 } satisfies Record<CloseReason, 1>
const LEVELS = { ship: 1, build: 1, propose: 1 } satisfies Record<Level, 1>
const BLOCKER_KINDS = { 'rule-conflict': 1, 'missing-access': 1, other: 1 } satisfies Record<BlockedRow['blocker']['kind'], 1>
const NO_CHANGE_NEXT = { 'retry-later': 1, answer: 1, close: 1 } satisfies Record<NoChange['next'], 1>
const ROUTES = { direct: 1, brief: 1, spec: 1, program: 1, onboard: 1 } satisfies Record<BriefRow['route'], 1>
const SESSION_STATES = {
  draft: 1, in_review: 1, changes_requested: 1, checks_red: 1, base_conflict: 1, approved: 1, waiting_slot: 1,
} satisfies Record<SessionPrRow['states'][number], 1>
const DOORS = { cli: 1, console: 1, mcp: 1, chat: 1 } satisfies Record<WhoamiView['decisionDoors'][number], 1>
const DEPLOY_STATES = { passed: 1, failed: 1, pending: 1, skipped: 1, none: 1, unknown: 1 } satisfies Record<DeployState, 1>

describe('the Inbox types are the schema, field for field', () => {
  it('the generator wrote the run control as its own part, with the console door\'s inputs', () => {
    expect(Object.keys(schemas)).toEqual(['$comment', 'actions', 'decisions', 'runControl', 'reviews', 'roles'])
    expect(Object.keys(schemas.runControl).sort()).toEqual(['/v1/close', '/v1/kill', '/v1/pause', '/v1/request', '/v1/resume', '/v1/retry'])
    for (const path of ['/v1/whoami', '/v1/history']) expect(Object.keys(schemas.actions)).toContain(path)
    expect(Object.keys(part('actions', '/v1/whoami').input.properties!)).toEqual(['signedInAt'])
  })

  it.each(FULL_ROWS.map(r => [r.kind, r] as const))('a %s row: the fixture fits, every field the schema lists is typed, and nothing else', (kind, row) => {
    expect(misfits(rowSchema(kind), row)).toEqual([])
    expect(sorted(Object.keys(row))).toEqual(sorted(Object.keys(rowSchema(kind).properties!)))
  })

  it.each(BARE_ROWS.map(r => [r.kind, r] as const))('a %s row: the fixture with only the fields the schema requires fits it and type-checks', (kind, row) => {
    expect(misfits(rowSchema(kind), row)).toEqual([])
    expect(sorted(Object.keys(row))).toEqual(sorted(rowSchema(kind).required!))
  })

  it('title is optional on question, raised, blocked and level-wait, required on brief and the sessions, absent on failed-triage', () => {
    for (const kind of ['question', 'raised', 'blocked', 'level-wait']) expect(rowSchema(kind).required).not.toContain('title')
    for (const kind of ['brief', 'run-pr', 'failed-run', 'session-pr', 'session-review']) expect(rowSchema(kind).required).toContain('title')
    for (const kind of ['failed-triage', 'session-branch']) expect(rowSchema(kind).properties).not.toHaveProperty('title')
    expectTypeOf<QuestionRow['title']>().toEqualTypeOf<string | undefined>()
    expectTypeOf<BlockedRow['title']>().toEqualTypeOf<string | undefined>()
    expectTypeOf<LevelWaitRow['title']>().toEqualTypeOf<string | undefined>()
    expectTypeOf<RaisedRow['expiresAt']>().toEqualTypeOf<string | undefined>()
    expectTypeOf<BriefRow['title']>().toEqualTypeOf<string>()
  })

  it('a conflicting run pull request, a failed run with no change and a session branch fit their rows', () => {
    expect(misfits(rowSchema('run-pr'), RUN_PR_CONFLICT)).toEqual([])
    expect(misfits(rowSchema('session-branch'), SESSION_BRANCH)).toEqual([])
    expect(sorted(Object.keys(SESSION_BRANCH))).toEqual(sorted(Object.keys(rowSchema('session-branch').properties!)))
    expect(misfits(rowSchema('failed-run'), FAILED_RUN_NO_CHANGE)).toEqual([])
    expect(misfits(rowSchema('failed-run'), FAILED_RUN_PR_MERGED)).toEqual([])
    expect(rowSchema('failed-run').required).not.toContain('prMerged')
    expectTypeOf<FailedRunRow['prMerged']>().toEqualTypeOf<boolean | undefined>()
    expect(rowSchema('run-pr').required).not.toContain('expiresAt')
    expectTypeOf<RunPrRow['expiresAt']>().toEqualTypeOf<string | undefined>()
  })

  it('every enum the Inbox types name is the schema\'s, value for value', () => {
    const history = part('actions', '/v1/history')
    const pairs: [Json, Record<string, 1>][] = [
      [rowSchema('failed-run').properties!.reason, REASONS], [rowSchema('failed-triage').properties!.reason, REASONS],
      [history.output.properties!.items.items!.properties!.reason, REASONS],
      [history.output.properties!.items.items!.properties!.state, HISTORY_STATES], [history.input.properties!.states, HISTORY_STATES],
      [part('runControl', '/v1/close').input.properties!.reason, CLOSE_REASONS],
      [rowSchema('level-wait').properties!.levelNeeded, LEVELS], [part('actions', '/v1/whoami').output.properties!.level, LEVELS],
      [rowSchema('blocked').properties!.blocker.properties!.kind, BLOCKER_KINDS],
      [rowSchema('failed-run').properties!.noChange.properties!.next, NO_CHANGE_NEXT],
      [rowSchema('brief').properties!.route, ROUTES],
      [rowSchema('session-pr').properties!.states, SESSION_STATES],
      [part('actions', '/v1/whoami').output.properties!.decisionDoors, DOORS],
    ]
    for (const [schema, union] of pairs) expect(values(schema)).toEqual(Object.keys(union))
  })

  it('the Requests page names every needs-you kind the schema lists, and budget lines last', () => {
    const kinds = part('actions', '/v1/needs-you').output.properties!.rows.items!.oneOf!.map(r => r.properties!.kind.const as string)
    expect(sorted(NEED_KINDS.map(([k]) => k).filter(k => k !== 'budget'))).toEqual(sorted(kinds))
    expect(NEED_KINDS.at(-1)?.[0]).toBe('budget')
  })

  it('a context pull request row: the full fixture has every field, the lost one only the required ones', () => {
    expect(misfits(rowSchema('context-pr'), CONTEXT_PR)).toEqual([])
    expect(misfits(rowSchema('context-pr'), CONTEXT_PR_LOST)).toEqual([])
    expect(sorted(Object.keys(CONTEXT_PR))).toEqual(sorted(Object.keys(rowSchema('context-pr').properties!)))
    expect(sorted(Object.keys(CONTEXT_PR_LOST))).toEqual(sorted(rowSchema('context-pr').required!))
    expect(values(rowSchema('context-pr').properties!.state)).toEqual(['open', 'lost'])
  })

  it('needs-you always says whether GitHub could be read', () => {
    expect(part('actions', '/v1/needs-you').output.required).toContain('forgeUnavailable')
    expectTypeOf<NeedsYouResponse['forgeUnavailable']>().toEqualTypeOf<boolean>()
  })

  it('whoami: the owner\'s answer fits with every field, the signed-out one with the required ones', () => {
    const out = part('actions', '/v1/whoami').output
    expect(misfits(out, WHOAMI_OWNER)).toEqual([])
    expect(misfits(out, WHOAMI_SIGNED_OUT)).toEqual([])
    expect(sorted(Object.keys(WHOAMI_OWNER))).toEqual(sorted(Object.keys(out.properties!)))
    expect(sorted(Object.keys(WHOAMI_SIGNED_OUT))).toEqual(sorted(out.required!))
  })

  it('history: a page fits, a taken-back row has every field and a merged one the required ones', () => {
    const { input, output } = part('actions', '/v1/history')
    expect(misfits(output, HISTORY_PAGE)).toEqual([])
    const row = output.properties!.items.items!
    expect(sorted(Object.keys(HISTORY_ROWS.takenBack))).toEqual(sorted(Object.keys(row.properties!)))
    expect(sorted(Object.keys(HISTORY_ROWS.merged))).toEqual(sorted(row.required!))
    const asked = { app: 'shop', states: ['merged', 'taken-back', 'cancelled', 'expired', 'failed'], before: HISTORY_PAGE.next, limit: 50 } satisfies Required<HistoryInput>
    expect(misfits(input, asked)).toEqual([])
    expect(sorted(Object.keys(asked))).toEqual(sorted(Object.keys(input.properties!)))
  })

  it('retry, close and kill: the inputs the console sends and their answers fit', () => {
    expect(misfits(part('runControl', '/v1/retry').input, RETRY_IN)).toEqual([])
    for (const out of [RETRY_OUT, RETRY_TRIAGE_OUT]) expect(misfits(part('runControl', '/v1/retry').output, out)).toEqual([])
    expect(misfits(part('runControl', '/v1/close').input, CLOSE_IN)).toEqual([])
    expect(misfits(part('runControl', '/v1/close').output, CLOSE_OUT)).toEqual([])
    expect(part('runControl', '/v1/close').input.required).toEqual(['key', 'reason'])
    expect(misfits(part('runControl', '/v1/kill').input, KILL_IN)).toEqual([])
    expect(misfits(part('runControl', '/v1/kill').output, KILL_OUT)).toEqual([])
    // The schema also takes {app} and {all: true}; the console's type has the key only.
    expect(misfits(part('runControl', '/v1/kill').input, { all: true })).toEqual([])
    expectTypeOf<keyof KillInput>().toEqualTypeOf<'key'>()
  })

  it('request, pause and resume: the inputs the console sends and their answers fit, a design included', () => {
    const request = part('runControl', '/v1/request')
    const plain = { app: 'shop', text: 'Add a footer with the year' } satisfies RequestInput
    const withDesign = { ...plain, design: { kind: 'html', body: '<p>Footer</p>' } } satisfies Required<RequestInput>
    expect(misfits(request.input, plain)).toEqual([])
    expect(misfits(request.input, withDesign)).toEqual([])
    expect(sorted(Object.keys(withDesign))).toEqual(sorted(Object.keys(request.input.properties!)))
    expect(sorted(Object.keys(withDesign.design))).toEqual(sorted(Object.keys(request.input.properties!.design.properties!)))
    expect(request.input.properties!.design.properties!.body.maxLength).toBe(32 * 1024)
    expect(misfits(request.input, { ...plain, design: { kind: 'png', body: 'x' } })).not.toEqual([])
    expect(misfits(request.output, { key: 'SHOP-9', state: 'created' } satisfies RequestOutput)).toEqual([])
    expect(misfits(part('runControl', '/v1/pause').input, {} satisfies PauseInput)).toEqual([])
    expect(misfits(part('runControl', '/v1/resume').input, {} satisfies ResumeInput)).toEqual([])
  })

  it('status {key}: the deploy line\'s field is the schema\'s, state for state', () => {
    const out = part('actions', '/v1/status').output
    const item = (out.oneOf ?? out.anyOf)!.find(v => v.properties!.kind.const === 'item')!
    const deploy = item.properties!.deploy
    expect(sorted(values(deploy.properties!.state))).toEqual(sorted(Object.keys(DEPLOY_STATES)))
    expect(sorted(deploy.required!)).toEqual(['sha', 'state'])
    expect(item.required).not.toContain('deploy')
    const check = { state: 'passed', sha: 'a91c3e0'.padEnd(40, '0') } satisfies DeployCheck
    expect(misfits(deploy, check)).toEqual([])
    expect(misfits(deploy, { ...check, sha: 'a91c3e0' })).not.toEqual([])
  })

  it('the checker itself refuses a wrong shape', () => {
    expect(misfits(rowSchema('blocked'), { ...BLOCKED, blocker: { kind: 'stuck' } })).not.toEqual([])
    expect(misfits(rowSchema('level-wait'), { ...LEVEL_WAIT, extra: 1 })).not.toEqual([])
    expect(misfits(rowSchema('failed-triage'), { ...FAILED_TRIAGE, title: 'x' })).not.toEqual([])
    expect(misfits(part('actions', '/v1/history').output, { ...HISTORY_PAGE, next: 'page-2' })).not.toEqual([])
  })
})

/* ---------- the Dashboard's digest shapes (src/fixtures/v1-digest.ts) ---------- */

const APP_ROW = {
  n: 8, label: 'health-gate trips', state: 'not-measured', unit: 'trips', value: null, count: 0, totals: { numerator: 0, denominator: 1 },
  window: '4 weeks', before: null, notes: ['early weeks'],
} satisfies Required<AppHeartbeatRow>
const APP_HEARTBEAT = { app: 'shop', week: '2026-W49', rows: [APP_ROW], miss: [{ n: 3, lever: 'maxOpenPRs' }] } satisfies Required<AppHeartbeat>
const ROW_STATES = { value: 1, 'counts-only': 1, 'no-release-data': 1, 'not-measured': 1, 'no-data': 1 } satisfies Record<AppHeartbeatRow['state'], 1>
const ROW_UNITS = { changes: 1, hours: 1, percent: 1, usd: 1, minutes: 1, trips: 1 } satisfies Record<AppHeartbeatRow['unit'], 1>
const ROW_WINDOWS = { week: 1, '4 weeks': 1 } satisfies Record<AppHeartbeatRow['window'], 1>
const ROW_NOTES = {
  'early weeks': 1, 'reverts and hotfixes, plus reopened items': 1, 'harness-reported': 1, 'at list price, not a bill': 1,
  'forge-visible minutes, a floor': 1, 'still inside 30 days': 1,
} satisfies Record<AppHeartbeatRow['notes'][number], 1>
const LEVERS = { maxOpenPRs: 1, 'mergeTiers.autoMerge': 1 } satisfies Record<AppHeartbeat['miss'][number]['lever'], 1>

describe('the Dashboard\'s digest types are the schema, field for field', () => {
  const digest = () => part('actions', '/v1/digest').output
  const perApp = () => digest().properties!.heartbeats.items!
  const appRow = () => perApp().properties!.rows.items!

  it('heartbeats[] and its rows: every field the schema lists is typed, all required, and the fixture fits', () => {
    expect(sorted(Object.keys(APP_HEARTBEAT))).toEqual(sorted(Object.keys(perApp().properties!)))
    expect(sorted(Object.keys(APP_ROW))).toEqual(sorted(Object.keys(appRow().properties!)))
    expect(sorted(appRow().required!)).toEqual(sorted(Object.keys(APP_ROW)))
    expect(misfits(perApp(), APP_HEARTBEAT)).toEqual([])
    expect(digest().required).not.toContain('heartbeats')
    expectTypeOf<DigestResponse['heartbeats']>().toEqualTypeOf<AppHeartbeat[] | undefined>()
  })

  it('every enum of a per-app row is the schema\'s, value for value', () => {
    const pairs: [Json, Record<string, 1>][] = [
      [appRow().properties!.state, ROW_STATES], [appRow().properties!.unit, ROW_UNITS], [appRow().properties!.window, ROW_WINDOWS],
      [appRow().properties!.notes, ROW_NOTES], [perApp().properties!.miss.items!.properties!.lever, LEVERS],
    ]
    for (const [schema, union] of pairs) expect(values(schema)).toEqual(Object.keys(union))
    expect(appRow().properties!.n.enum).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it.each([
    ['a strict week', digestWeek('2026-W49')], ['a quiet week', quietWeek('2026-W49')], ['a counts-only week', countsOnlyWeek('2026-W49')],
    ['a week with the people numbers hidden', peopleHiddenWeek('2026-W49')], ['an older factory', olderFactoryWeek('2026-W49')],
  ])('%s: the fixture fits the digest schema', (_, answer) => {
    expect(misfits(digest(), answer)).toEqual([])
  })

  it('the checker refuses a percent rate typed as text and a row 8 state the schema lacks', () => {
    expect(misfits(appRow(), { ...APP_ROW, value: '60%' })).not.toEqual([])
    expect(misfits(appRow(), { ...APP_ROW, state: 'measured' })).not.toEqual([])
  })
})

/* ---------- the Dashboard's new digest fields (PRD 8.1) ---------- */

const WINDOW = { ...digestWindow('2026-W49'), mergedInWeek: 12 } satisfies Required<DigestWindow>
const ENDED = ENDED_WEEK[0] satisfies Required<EndedRow>
const TAKEN = TAKEN_BACK_WEEK[0] satisfies Required<TakenBackRow>
const SPEND = SPEND_WEEK[0] satisfies Required<SpendRow>
const STEP = STEPS_WEEK[0] satisfies Required<StepsRow>
const FAILED = FAILED_RUNS_WEEK satisfies Required<FailedRuns>
const ENDED_STATES = { merged: 1, cancelled: 1, expired: 1, failed: 1 } satisfies Record<EndedRow['state'], 1>
const STEP_KINDS = {
  triage: 1, build: 1, fix: 1, verify: 1, spec: 1, onboard: 1, ask: 1, scan: 1, 'context-review': 1, undo: 1,
} satisfies Record<StepKind, 1>

describe('the Dashboard\'s new digest fields are the schema, field for field, all optional', () => {
  const digest = () => part('actions', '/v1/digest').output
  const prop = (k: string) => digest().properties![k]
  const NEW = ['ended', 'takenBack', 'spend', 'steps', 'failedRuns'] as const

  it('the window names mergedInWeek, optional; the five lists are optional too', () => {
    const w = prop('window')
    expect(sorted(Object.keys(WINDOW))).toEqual(sorted(Object.keys(w.properties!)))
    expect(w.required).not.toContain('mergedInWeek')
    expect(w.properties!.mergedInWeek).toMatchObject({ type: 'integer', minimum: 0 })
    for (const k of NEW) expect(digest().required, k).not.toContain(k)
    expectTypeOf<DigestWindow['mergedInWeek']>().toEqualTypeOf<number | undefined>()
    expectTypeOf<DigestResponse['ended']>().toEqualTypeOf<EndedRow[] | undefined>()
    expectTypeOf<DigestResponse['takenBack']>().toEqualTypeOf<TakenBackRow[] | undefined>()
    expectTypeOf<DigestResponse['spend']>().toEqualTypeOf<SpendRow[] | undefined>()
    expectTypeOf<DigestResponse['steps']>().toEqualTypeOf<StepsRow[] | undefined>()
    expectTypeOf<DigestResponse['failedRuns']>().toEqualTypeOf<FailedRuns | undefined>()
  })

  it.each([
    ['ended', prop('ended')?.items, ENDED], ['takenBack', prop('takenBack')?.items, TAKEN], ['spend', prop('spend')?.items, SPEND],
    ['steps', prop('steps')?.items, STEP], ['failedRuns', prop('failedRuns'), FAILED], ['failedRuns.byReason', prop('failedRuns')?.properties!.byReason.items, FAILED.byReason[0]],
  ] as const)('%s: every field the schema lists is typed, all required, and the fixture fits', (_, schema, row) => {
    expect(sorted(Object.keys(row))).toEqual(sorted(Object.keys(schema!.properties!)))
    expect(sorted(schema!.required!)).toEqual(sorted(Object.keys(row)))
    expect(misfits(schema!, row)).toEqual([])
  })

  it('model and an app-wide steps row may be null, and so may a median; the lists are bounded', () => {
    expectTypeOf<SpendRow['model']>().toEqualTypeOf<string | null>()
    expectTypeOf<StepsRow['app']>().toEqualTypeOf<string | null>()
    expectTypeOf<StepsRow['medianMinutes']>().toEqualTypeOf<number | null>()
    for (const k of ['ended', 'takenBack', 'spend', 'steps'] as const) expect(prop(k).maxItems, k).toBeGreaterThan(0)
    expect(prop('failedRuns').properties!.byReason.maxItems).toBeGreaterThan(0)
  })

  it('every enum of the new fields is the schema\'s, value for value', () => {
    const pairs: [Json, Record<string, 1>][] = [
      [prop('ended').items!.properties!.state, ENDED_STATES], [prop('spend').items!.properties!.stepKind, STEP_KINDS],
      [prop('steps').items!.properties!.kind, STEP_KINDS], [prop('failedRuns').properties!.byReason.items!.properties!.reason, REASONS],
    ]
    for (const [schema, union] of pairs) expect(values(schema)).toEqual(Object.keys(union))
  })

  it.each([
    ['a strict week', fieldsWeek('2026-W49')], ['a quiet week', withFields(quietWeek('2026-W49'), { mergedInWeek: 3 })],
    ['a counts-only week', withFields(countsOnlyWeek('2026-W49'), { mergedInWeek: 1 })],
    ['a week where nothing ended', withFields(digestWeek('2026-W49'), { mergedInWeek: 0, ended: [], takenBack: [], spend: [], steps: [], failedRuns: { total: 0, byReason: [] } })],
  ])('%s with the new fields fits the digest schema', (_, answer) => {
    expect(misfits(digest(), answer)).toEqual([])
  })

  it('the checker refuses a state, a step kind and a reason the schema lacks, and a negative spend', () => {
    expect(misfits(prop('ended').items!, { ...ENDED, state: 'taken-back' })).not.toEqual([])
    expect(misfits(prop('spend').items!, { ...SPEND, stepKind: 'merge' })).not.toEqual([])
    expect(misfits(prop('spend').items!, { ...SPEND, usd: -1 })).not.toEqual([])
    expect(misfits(prop('failedRuns'), { total: 1, byReason: [{ app: 'shop', reason: 'cancelled', count: 1 }] })).not.toEqual([])
  })
})

describe('the Context screen\'s types are the schema, field for field', () => {
  const files = () => part('actions', '/v1/context/files')
  const file = () => part('actions', '/v1/context/file')
  const row = () => files().output.properties!.files.items!
  // One value with every field; `satisfies` fails the type-check when api.ts names other fields.
  const FULL_ROW = {
    kind: 'long', scope: 'app', path: 'AGENTS.md', step: '00000000-0000-4000-8000-000000000001', key: 'SHOP-1', modifiedAt: null, addedAt: '2026-12-01T00:00:00Z',
    bytes: 1, staleAfter: null, overdue: true, expiresAt: '2026-12-01T00:00:00Z', leftOut: 'no-room', match: 'text', snippet: 'x',
  } satisfies Required<ContextFileRow>
  const FULL_FILE = {
    kind: 'long', scope: 'app', path: 'AGENTS.md', commit: 'a'.repeat(40), body: '', behind: 0, staleAfter: null, overdue: false,
    expiresAt: '2026-12-01T00:00:00Z', modifiedAt: null,
  } satisfies Required<ContextFileResponse>
  const LEFT_OUT = {
    'hidden-text': 1, link: 1, 'too-large': 1, 'not-text': 1, 'no-room': 1, expired: 1, denied: 1, other: 1, 'unsafe-path': 1,
    'hidden-code-point': 1, 'not-context': 1, 'not-markdown': 1, forbidden: 1, 'folded-denied': 1,
  } satisfies Record<ContextLeftOut, 1>

  it('a row and a file: every field the schema lists is typed, the required ones required, and nothing else', () => {
    expect(sorted(Object.keys(FULL_ROW))).toEqual(sorted(Object.keys(row().properties!)))
    expect(sorted(row().required!)).toEqual(['bytes', 'kind', 'modifiedAt', 'path', 'scope'])
    expect(sorted(Object.keys(FULL_FILE))).toEqual(sorted(Object.keys(file().output.properties!)))
    expect(sorted(file().output.required!)).toEqual(['body', 'kind', 'modifiedAt', 'path', 'scope'])
    expect(sorted(files().output.required!)).toEqual(['app', 'commits', 'files', 'truncated'])
    expect(values(row().properties!.leftOut!)).toEqual(Object.keys(LEFT_OUT))
    expectTypeOf<ContextFilesResponse['files']>().toEqualTypeOf<ContextFileRow[]>()
  })

  it('the inputs are {app, q?} and {app, scope, path} | {app, step}, strict', () => {
    const fin = files().input
    expect(sorted(Object.keys(fin.properties!))).toEqual(['app', 'q'])
    expect(fin.required).toEqual(['app'])
    expect(fin.additionalProperties).toBe(false)
    expect(file().input.anyOf!.map(x => sorted(Object.keys(x.properties!)))).toEqual([['app', 'path', 'scope'], ['app', 'step']])
    expect(file().input.anyOf!.every(x => x.additionalProperties === false)).toBe(true)
  })

  it('every fixture answer fits the vendored schema', () => {
    expect(misfits(files().output, CONTEXT_FILES)).toEqual([])
    expect(misfits(files().output, contextFilesFor('tax'))).toEqual([])
    expect(contextFilesFor('tax').files.some(r => r.match === 'text' && r.snippet)).toBe(true)
    for (const r of CONTEXT_ROWS) {
      const one = contextFileFor('step' in r ? { app: 'shop', step: r.step } : { app: 'shop', scope: r.scope, path: r.path })
      if ('leftOut' in r) expect(one).toBeNull()
      else expect(misfits(file().output, one), r.path).toEqual([])
    }
    expect(Object.keys(CONTEXT_BODIES)).toHaveLength(CONTEXT_ROWS.length - 1)
  })

  it('config.context is {autoMerge}, optional', () => {
    const cfg = part('actions', '/v1/config').output
    expect(cfg.required).not.toContain('context')
    expect(cfg.properties!.context!.required).toEqual(['autoMerge'])
    expectTypeOf<ConfigResponse['context']>().toEqualTypeOf<{ autoMerge: boolean } | undefined>()
  })
})

describe('the Pipeline screen\'s answer fits the schema the factory serves', () => {
  const pipe = () => part('actions', '/v1/pipeline')

  it('the input is {app}, strict', () => {
    const i = pipe().input
    expect(Object.keys(i.properties!)).toEqual(['app'])
    expect(i.required).toEqual(['app'])
    expect(i.additionalProperties).toBe(false)
  })

  it('every top-level field the screen reads is in the schema', () => {
    const o = pipe().output
    for (const k of ['source', 'yaml', 'truncated', 'worker', 'start', 'stages', 'workers', 'stats', 'firstLine', 'stagesTruncated']) {
      expect(Object.keys(o.properties!)).toContain(k)
    }
  })

  it('the fixture answer fits the vendored schema', () => {
    expect(misfits(pipe().output, PIPELINE)).toEqual([])
  })
})

describe('the Skills & tools screen\'s answer fits the schema the factory serves', () => {
  const sk = () => part('actions', '/v1/skills')

  it('the input is {app}, strict', () => {
    const i = sk().input
    expect(Object.keys(i.properties!)).toEqual(['app'])
    expect(i.required).toEqual(['app'])
    expect(i.additionalProperties).toBe(false)
  })

  it('every top-level field the screen reads is in the schema', () => {
    const o = sk().output
    for (const k of ['mode', 'pin', 'control', 'skills', 'skillsTruncated', 'tools']) {
      expect(Object.keys(o.properties!)).toContain(k)
    }
  })

  it('the fixture answer fits the vendored schema', () => {
    expect(misfits(sk().output, SKILLS_ANSWER)).toEqual([])
  })
})

describe('the Machines screen\'s answer fits the schema the factory serves', () => {
  const m = () => part('actions', '/v1/machines')

  it('the input is {}, strict', () => {
    const i = m().input
    expect(Object.keys(i.properties ?? {})).toEqual([])
    expect(i.additionalProperties).toBe(false)
  })

  it('every top-level field the screen reads is in the schema', () => {
    const o = m().output
    for (const k of ['at', 'source', 'reason', 'machines']) expect(Object.keys(o.properties!)).toContain(k)
  })

  it('the fixture answers fit the vendored schema', () => {
    for (const a of [MACHINES, MACHINES_64, MACHINES_NULLS, machinesWith('not-local'), machinesWith('no-lima'), machinesWith('failed')]) {
      expect(misfits(m().output, a)).toEqual([])
    }
  })
})

describe('the Agents screen\'s answer fits the schema the factory serves', () => {
  const ag = () => part('actions', '/v1/agents')
  const row = () => ag().output.properties!.agents.items!

  it('the input is {app}, strict', () => {
    const i = ag().input
    expect(Object.keys(i.properties!)).toEqual(['app'])
    expect(i.required).toEqual(['app'])
    expect(i.additionalProperties).toBe(false)
  })

  it('the hand-written types name exactly the schema\'s fields', () => {
    const o = ag().output
    expect(sorted(Object.keys(o.properties!))).toEqual(sorted(['mode', 'packs', 'unpinnedPacks', 'runner', 'agentsTruncated', 'agents'] satisfies (keyof AgentsResponse)[]))
    expect(sorted(Object.keys(row().properties!))).toEqual(sorted(Object.keys(AGENTS_RESPONSE.agents[0]!)))
    const runner = o.properties!.runner.anyOf?.[0] ?? o.properties!.runner
    expect(sorted(Object.keys(runner.properties!))).toEqual(sorted(Object.keys(AGENTS_RESPONSE.runner)))
    const stage = row().properties!.stages.items!
    expect(sorted(Object.keys(stage.properties!))).toEqual(sorted(Object.keys(AGENTS_RESPONSE.agents[0]!.stages[0]!)))
    const layer = row().properties!.layers.items!
    expect(sorted(Object.keys(layer.properties!))).toEqual(sorted(Object.keys(AGENTS_RESPONSE.agents[0]!.layers[0]!)))
  })

  it('the fixture answer fits the vendored schema', () => {
    expect(misfits(ag().output, AGENTS_RESPONSE)).toEqual([])
  })

  it('an answer in the old draft\'s shape does not fit (live one object, writeScope a string, delivered a boolean)', () => {
    const old = structuredClone(AGENTS_RESPONSE) as unknown as { runner: { sandbox: { delivered: unknown } }; agents: { live: unknown; stages: { writeScope: unknown }[] }[] }
    old.runner.sandbox.delivered = true
    old.agents[0]!.live = { key: 'SHOP-8', stage: 'fix', startedAt: null }
    old.agents[0]!.stages[0]!.writeScope = 'the checkout'
    const bad = misfits(ag().output, old)
    expect(bad.some(x => x.startsWith('$.runner'))).toBe(true)
    expect(bad.some(x => x.startsWith('$.agents[0].live'))).toBe(true)
    expect(bad.some(x => x.startsWith('$.agents[0].stages[0].writeScope'))).toBe(true)
  })
})

describe('the Factory settings and App settings answers fit the schemas the factory serves', () => {
  const ops = () => part('actions', '/v1/operations')
  const config = () => part('actions', '/v1/config')

  it('operations: the input is {}, strict; the types name exactly the schema\'s fields', () => {
    const i = ops().input
    expect(Object.keys(i.properties ?? {})).toEqual([])
    expect(i.additionalProperties).toBe(false)
    const o = ops().output
    expect(sorted(Object.keys(o.properties!))).toEqual(sorted(['appliedCommit', 'operations', 'code', 'scopes', 'restartNeeded', 'drift'] satisfies (keyof OperationsResponse)[]))
    expect(sorted(Object.keys(o.properties!.operations.properties!))).toEqual(sorted(Object.keys(OPERATIONS_BUSY.operations)))
    expect(sorted(Object.keys(o.properties!.code.properties!))).toEqual(sorted(['paused', 'pauseReason', 'pausedApps', 'dailyRunCap', 'liveSteps', 'sessionPollSeconds'] satisfies (keyof OperationsResponse['code'])[]))
    expect(sorted(Object.keys(o.properties!.drift.properties!.items.items!.properties!))).toEqual(sorted(['check', 'level', 'app', 'reason']))
  })

  it('the operations fixtures fit the vendored schema', () => {
    for (const a of [OPERATIONS_CALM, OPERATIONS_BUSY]) expect(misfits(ops().output, a)).toEqual([])
  })

  it('the settings config fixture (every optional app field, budget, pack, a problem) fits /v1/config', () => {
    expect(misfits(config().output, SETTINGS_CONFIG)).toEqual([])
    const app = config().output.properties!.apps.items!
    for (const k of ['repo', 'url', 'triggers', 'path', 'display', 'related']) expect(Object.keys(app.properties!)).toContain(k)
    const budget = config().output.properties!.budget.anyOf![0]
    expect(sorted(Object.keys(budget.properties!))).toEqual(sorted(Object.keys({ ...SETTINGS_CONFIG.budget, route: 'seat' as const, meterMode: 'usage' as const, notices: [] } satisfies ConfigBudget)))
  })

  it('an operations answer in the mock\'s drift shape does not fit', () => {
    const bad = { ...OPERATIONS_CALM, drift: { checkedAt: null, items: [{ setting: 'liveSteps', code: 3, running: 2 }] } }
    expect(misfits(ops().output, bad).some(x => x.startsWith('$.drift.items[0]'))).toBe(true)
  })
})

/* ---------- Security & access (SA-C1): the three access reads and the roles table ---------- */

/** The roles part of the vendored file: GitHub's roles in order, and what each action needs (@asf/api ACTION_ROLES). */
type RoleRow = { scope: string; role?: string; orFactory?: string; rowsByApp?: string; andApp?: string; target?: string }
const roles = (schemas as unknown as { roles: { order: string[]; scopes: string[]; actions: Record<string, RoleRow | { byInput: Record<string, RoleRow> }> } }).roles
const roleRow = (action: string, input?: string): RoleRow => {
  const row = roles.actions[action]
  return 'byInput' in row ? row.byInput[input!] : row
}

describe('Security & access: the vendored schemas', () => {
  const access = (path: string) => part('actions', path)

  it('the three access reads are listed, read-only, under the paths the console server allows', () => {
    const names = { '/v1/access/people': 'accessPeople', '/v1/access/checks': 'accessChecks', '/v1/access/decisions': 'accessDecisions' }
    for (const [path, action] of Object.entries(names)) {
      expect((schemas.actions as Record<string, { action: string }>)[path].action).toBe(action)
    }
    for (const path of ['/v1/access/people', '/v1/access/checks']) {
      expect(Object.keys(access(path).input.properties ?? {})).toEqual([])
      expect(access(path).input.additionalProperties).toBe(false)
    }
    expect(sorted(Object.keys(access('/v1/access/decisions').input.properties!))).toEqual(['limit', 'person'])
    expect(access('/v1/access/decisions').input.required ?? []).toEqual([])
  })

  it('people, checks and decisions answer the fields the screen reads', () => {
    expect(access('/v1/access/people').output.required).toEqual(['fromGitHub', 'owner', 'readAt', 'apps', 'people', 'hiddenApps', 'more'])
    expect(sorted(Object.keys(access('/v1/access/checks').output.properties!))).toEqual(['github', 'mcp', 'reviewApp', 'signIn', 'since'])
    expect(access('/v1/access/decisions').output.required).toEqual(['rows', 'hidden', 'unnamedRefusals'])
  })

  it('/v1/config carries access.fromGitHub, which the console server reads to route the access reads', () => {
    const a = part('actions', '/v1/config').output.properties!.access
    expect(a.properties!.fromGitHub).toEqual({ type: 'boolean' })
    expect(a.required).toEqual(['fromGitHub'])
    expect(part('actions', '/v1/config').output.required ?? []).not.toContain('access')
  })

  it('GitHub\'s five roles are the factory\'s, in order, in the roles table and in whoami', () => {
    expect(roles.order).toEqual([...GITHUB_ROLES])
    const r = part('actions', '/v1/whoami').output.properties!.roles
    expect(values(r.properties!.factory)).toEqual([...GITHUB_ROLES])
    expect(values(r.properties!.apps.items!.properties!.role)).toEqual([...GITHUB_ROLES])
    expect(part('actions', '/v1/whoami').output.required).not.toContain('roles')
  })

  it('what each console action needs is the factory\'s ACTION_ROLES row', () => {
    // The action and the input whose row each entry is: `resume {}` is `all`, `resume {app}` is `app`.
    const asked: Record<string, [string, string?]> = { kill: ['kill', 'key'], resume: ['resume', 'all'], 'resume-app': ['resume', 'app'], 'kill-app': ['kill', 'app'] }
    for (const [act, need] of Object.entries(ACT_NEEDS)) {
      const [action, input] = asked[act] ?? [act]
      const row = roleRow(action, input)
      expect([act, row.role, row.scope === 'factory' ? 'factory' : 'app', row.orFactory]).toEqual([act, need.role, need.on, need.orFactory])
    }
  })

  it('the Security & access reads are the control repo\'s read, with people and decisions cut per app', () => {
    expect(roleRow('accessPeople')).toEqual({ scope: 'factory', role: 'read', rowsByApp: 'read' })
    expect(roleRow('accessChecks')).toEqual({ scope: 'factory', role: 'read' })
    expect(roleRow('accessDecisions')).toEqual({ scope: 'factory', role: 'read', rowsByApp: 'read' })
    for (const row of Object.values(roles.actions).flatMap(r => 'byInput' in r ? Object.values(r.byInput) : [r])) {
      expect(roles.scopes).toContain(row.scope)
      for (const k of ['role', 'orFactory', 'rowsByApp', 'andApp', 'target'] as const) if (row[k]) expect(roles.order).toContain(row[k])
    }
  })
})

describe('reviews from the console: the console server\'s values fit the contract the factory serves', () => {
  const cardOut = () => part('actions', '/v1/review/card').output

  it('the generator wrote approve and requestChanges as their own part, with the card read among the actions', () => {
    expect(Object.keys(schemas.reviews).sort()).toEqual(['/v1/review/approve', '/v1/review/request-changes'])
    expect(part('actions', '/v1/review/card').input.required).toEqual(['key'])
  })

  it('the card fixture fits, and so does one where neither button is offered', () => {
    expect(misfits(cardOut(), REVIEW_CARD)).toEqual([])
    const refused = { ...REVIEW_CARD, reviewApp: null, can: { approve: 'self-review', requestChanges: 'role-too-low' }, mine: 'approved-on-head' }
    expect(misfits(cardOut(), refused)).toEqual([])
    expect(misfits(cardOut(), { ...REVIEW_CARD, can: { approve: 'merge-me', requestChanges: null } })).not.toEqual([])
  })

  it('what submit sends fits each action\'s input, and an approval with a note does not', () => {
    expect(misfits(part('reviews', '/v1/review/approve').input, APPROVE_INPUT)).toEqual([])
    expect(misfits(part('reviews', '/v1/review/request-changes').input, REQUEST_CHANGES_INPUT)).toEqual([])
    expect(misfits(part('reviews', '/v1/review/approve').input, REQUEST_CHANGES_INPUT)).not.toEqual([])
    expect(misfits(part('reviews', '/v1/review/request-changes').input, APPROVE_INPUT)).not.toEqual([])
  })

  it('the answers fit: an approval says what happens next, a request for changes the round or how the run ends', () => {
    for (const path of ['/v1/review/approve', '/v1/review/request-changes']) {
      for (const a of [APPROVED, APPROVED_BY_WRITER, CHANGES_REQUESTED, CHANGES_REQUESTED_LAST]) expect(misfits(part('reviews', path).output, a)).toEqual([])
    }
  })

  it('every review card state the Inbox card and e2e/review.e2e.ts show fits the card read', () => {
    const states = { CARD_READY, CARD_SIGNED_OUT, CARD_NO_WRITE, CARD_SELF, CARD_DOOR_OFF, CARD_NO_APP, CARD_CODE_OWNER, CARD_CODE_OWNER_MINE, CARD_LAST_ROUND, CARD_MOVED }
    for (const [name, card] of Object.entries(states)) expect([name, misfits(cardOut(), card)]).toEqual([name, []])
  })
})

describe('Security & access (SA-C2): the screen\'s fixtures, codes and role table against the vendored schemas', () => {
  const out = (path: string) => part('actions', path).output

  it('every fixture fits its read\'s output schema, and the switch-on config fits /v1/config', () => {
    for (const p of [ACCESS.PEOPLE_OFF, ACCESS.PEOPLE_ON, ACCESS.PEOPLE_DOWN, ACCESS.PEOPLE_VIEWER, ACCESS.PEOPLE_SHARED_CONTROL]) expect(misfits(out('/v1/access/people'), p)).toEqual([])
    for (const c of [ACCESS.CHECKS_OFF, ACCESS.CHECKS_ON, ACCESS.CHECKS_DOWN, ACCESS.CHECKS_REVIEW_APP]) expect(misfits(out('/v1/access/checks'), c)).toEqual([])
    for (const d of [ACCESS.DECISIONS_OFF, ACCESS.DECISIONS_ON, ACCESS.DECISIONS_DOWN, ACCESS.DECISIONS_VIEWER]) expect(misfits(out('/v1/access/decisions'), d)).toEqual([])
    expect(misfits(out('/v1/config'), ACCESS.ACCESS_CONFIG_ON)).toEqual([])
  })

  it('the verbs, doors and refused actions the screen words are exactly the factory\'s', () => {
    const row = out('/v1/access/decisions').properties!.rows.items!.properties!
    expect([...DECISION_VERBS]).toEqual(values(row.verb))
    expect([...DECISION_DOORS]).toEqual(values(row.door))
    expect([...REFUSED_ACTIONS]).toEqual(values(row.refused.properties!.action))
  })

  it('each row of "What each role may do" states the need of every action it stands for', () => {
    for (const r of ROLE_TABLE) {
      for (const a of r.actions) {
        const row = roleRow(a.action, a.input)
        const need = a.via === 'orFactory' ? [row.orFactory, 'factory'] : [row.role, row.scope === 'factory' ? 'factory' : 'app']
        expect([r.id, a.action, ...need]).toEqual([r.id, a.action, r.need, r.on])
      }
    }
    // Every role-gated action the factory names for a person is in the table, or is a read the table does not list.
    const listed = new Set(ROLE_TABLE.flatMap(r => r.actions.map(a => a.action)))
    for (const action of ['request', 'accept', 'approve', 'requestChanges', 'kill', 'pause', 'resume', 'undo', 'takeover', 'settingsPropose']) expect(listed).toContain(action)
  })
})
