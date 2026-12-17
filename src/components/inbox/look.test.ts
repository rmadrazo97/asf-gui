import { describe, expect, it } from 'vitest'
import type { HistoryRow } from '../../api.ts'
import type { Item, Need } from '../../data.ts'
import { deckAsk, greeting, markOf } from './look.ts'

const need = (kind: string) => ({ kind, key: 'GH-1', text: '', cmd: '', sev: 'warn' }) as Need

describe('markOf', () => {
  it('tints each row as the mock does: questions blue, briefs and raised violet, reviews grey, failed red, blocked amber, done green', () => {
    const tone = (kind: string, group: Parameters<typeof markOf>[1] = 'needs') => markOf({ need: need(kind), item: null, history: null }, group).tone
    expect(['question', 'brief', 'raised', 'run-pr', 'session-branch', 'failed-triage', 'blocked', 'level-wait'].map(k => tone(k)))
      .toEqual(['q', 'a', 'a', 'r', 'r', 'f', 'b', 'b'])
    expect(tone('something-new', 'failed')).toBe('f')
    expect(markOf({ need: null, item: null, history: { state: 'merged' } as HistoryRow }, 'done').tone).toBe('d')
    expect(markOf({ need: null, item: null, history: { state: 'cancelled' } as HistoryRow }, 'done').tone).toBe('r')
    // Work in progress spins only while its run runs.
    expect(markOf({ need: null, item: { run: 'running' } as Item, history: null }, 'working').spin).toBe(true)
    expect(markOf({ need: null, item: { run: 'queued' } as Item, history: null }, 'working').spin).toBe(false)
  })
})

describe('deckAsk and greeting', () => {
  it('ask by kind, and fall back by state', () => {
    expect(deckAsk({ need: need('brief') }, false)).toBe('The brief is ready. Accept it?')
    expect(deckAsk({ need: null }, true)).toBe('It failed. Retry it?')
    expect(deckAsk({ need: null }, false)).toBe('It waits for you')
  })
  it('greet by the time of day only with a login', () => {
    const at = (h: number) => new Date(2026, 11, 17, h).getTime()
    expect([greeting(at(9), 'ana'), greeting(at(15), 'ana'), greeting(at(20), 'ana')]).toEqual(['Good morning, ana', 'Good afternoon, ana', 'Good evening, ana'])
    expect(greeting(at(9), null)).toBeNull()
  })
})
