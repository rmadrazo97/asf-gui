// The fields of src/api.ts that the Requests, Results and Inbox pages read, checked against the vendored schemas.
import { describe, expect, expectTypeOf, it } from 'vitest'
import schemas from '../docs/api/v1-schemas.json'
import type {
  BlockedRow, BriefRow, DigestResponse, DigestResults, FailedRunRow, HandOver, HistoryInput, KillInput, LevelWaitRow, NeedsYouResponse, Plain, Progress,
  QuestionRow, RaisedRow, RunPrRow, StatusItem, StatusResponse,
} from './api.ts'
import {
  BARE_ROWS, BLOCKED, CLOSE_IN, CLOSE_OUT, FAILED_RUN_NO_CHANGE, FAILED_TRIAGE, FULL_ROWS, HISTORY_PAGE, HISTORY_ROWS, KILL_IN, KILL_OUT, LEVEL_WAIT,
  RETRY_IN, RETRY_OUT, RETRY_TRIAGE_OUT, RUN_PR_CONFLICT, SESSION_BRANCH, WHOAMI_OWNER, WHOAMI_SIGNED_OUT,
} from './fixtures/v1-inbox.ts'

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
interface Json { type?: string; const?: unknown; enum?: unknown[]; pattern?: string; minLength?: number; maxLength?: number; minimum?: number; maximum?: number;
  exclusiveMinimum?: number; minItems?: number; maxItems?: number; properties?: Record<string, Json>; required?: string[]; additionalProperties?: boolean;
  items?: Json; anyOf?: Json[]; oneOf?: Json[] }
/** Every place `value` breaks `s`, as paths; empty when it fits. */
function misfits(s: Json, value: unknown, at = '$'): string[] {
  if (s.anyOf || s.oneOf) {
    const fits = (s.anyOf ?? s.oneOf)!.filter(x => misfits(x, value, at).length === 0).length
    return (s.oneOf ? fits === 1 : fits > 0) ? [] : [`${at}: fits ${fits} of the alternatives`]
  }
  const bad = (why: string) => [`${at}: ${why}`]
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
      return value.flatMap((v, i) => misfits(s.items!, v, `${at}[${i}]`))
    }
    case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return bad('not an object')
      const o = value as Record<string, unknown>, props = s.properties ?? {}
      return [
        ...(s.required ?? []).filter(k => !(k in o)).map(k => `${at}.${k}: missing`),
        ...Object.keys(o).flatMap(k => (k in props ? misfits(props[k], o[k], `${at}.${k}`) : s.additionalProperties === false ? [`${at}.${k}: not in the schema`] : [])),
      ]
    }
  }
  return []
}

const part = (name: 'actions' | 'runControl', path: string) => (schemas as unknown as Record<string, Record<string, { input: Json; output: Json }>>)[name][path]
const rowSchema = (kind: string) => (part('actions', '/v1/needs-you').output.properties!.rows.items!.oneOf!).find(r => r.properties!.kind.const === kind)!
const sorted = (xs: Iterable<string>) => [...xs].sort()

describe('the Inbox types are the schema, field for field', () => {
  it('the generator wrote the run control as its own part, with the console door\'s inputs', () => {
    expect(Object.keys(schemas)).toEqual(['$comment', 'actions', 'decisions', 'runControl'])
    expect(Object.keys(schemas.runControl).sort()).toEqual(['/v1/close', '/v1/kill', '/v1/retry'])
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
    expect(rowSchema('run-pr').required).not.toContain('expiresAt')
    expectTypeOf<RunPrRow['expiresAt']>().toEqualTypeOf<string | undefined>()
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
    const asked = { app: 'shop', states: ['merged', 'taken-back', 'cancelled', 'expired'], before: HISTORY_PAGE.next, limit: 50 } satisfies Required<HistoryInput>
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

  it('the checker itself refuses a wrong shape', () => {
    expect(misfits(rowSchema('blocked'), { ...BLOCKED, blocker: { kind: 'stuck' } })).not.toEqual([])
    expect(misfits(rowSchema('level-wait'), { ...LEVEL_WAIT, extra: 1 })).not.toEqual([])
    expect(misfits(rowSchema('failed-triage'), { ...FAILED_TRIAGE, title: 'x' })).not.toEqual([])
    expect(misfits(part('actions', '/v1/history').output, { ...HISTORY_PAGE, next: 'page-2' })).not.toEqual([])
  })
})
