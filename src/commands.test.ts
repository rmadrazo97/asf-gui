import { describe, expect, it } from 'vitest'
import { acceptCommand, answerAllCommand, customAnswerPattern, recommendedPart } from './commands.ts'

describe('CLI commands', () => {
  it('builds the accept command', () => {
    expect(acceptCommand('GH-92')).toBe('factory accept GH-92')
  })

  it('answers every open question in one command, never quoting question text', () => {
    expect(answerAllCommand('GH-92', [1, 2, 3])).toBe('factory answer GH-92 1 --recommended 2 --recommended 3 --recommended')
    expect(recommendedPart(2)).toBe('2 --recommended')
    expect(customAnswerPattern('GH-92', 2)).toBe('factory answer GH-92 2 "<your answer>"')
  })
})
