import { describe, expect, it } from 'vitest'
import { acceptCommand, adjustAnswerCommand, adjustNoteCommand, answerAllCommand, customAnswerPattern, recommendedPart } from './commands.ts'

describe('CLI commands', () => {
  it('builds the accept command', () => {
    expect(acceptCommand('GH-92')).toBe('factory accept GH-92')
  })

  it('answers every question of a draft brief in one command, with nothing filled in', () => {
    expect(adjustAnswerCommand('GH-8', 1)).toBe('factory adjust GH-8 --answer 1=""')
    expect(adjustAnswerCommand('GH-8', 3)).toBe('factory adjust GH-8 --answer 1="" 2="" 3=""')
  })

  it('sends a draft brief back with a note, with nothing filled in', () => {
    expect(adjustNoteCommand('GH-8')).toBe('factory adjust GH-8 --note ""')
  })

  it('answers every open question in one command, never quoting question text', () => {
    expect(answerAllCommand('GH-92', [1, 2, 3])).toBe('factory answer GH-92 1 --recommended 2 --recommended 3 --recommended')
    expect(recommendedPart(2)).toBe('2 --recommended')
    expect(customAnswerPattern('GH-92', 2)).toBe('factory answer GH-92 2 "<your answer>"')
  })
})
