// The fields of src/api.ts that the Requests and Results pages read, checked against the vendored schemas.
import { describe, expect, expectTypeOf, it } from 'vitest'
import schemas from '../docs/api/v1-schemas.json'
import type { DigestResponse, DigestResults, FailedRunRow, HandOver, Plain, Progress, RunPrRow, StatusItem, StatusResponse } from './api.ts'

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
