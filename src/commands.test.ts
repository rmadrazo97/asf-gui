import { describe, expect, it } from 'vitest'
import { acceptCommand, answerCommand, shellQuote } from './commands.ts'

describe('CLI commands', () => {
  it('builds the accept command', () => {
    expect(acceptCommand('GH-92')).toBe('factory accept GH-92')
  })

  it('builds the answer command with the text single-quoted for a POSIX shell', () => {
    expect(answerCommand('GH-92', 1, 'Use port 7461')).toBe("factory answer GH-92 1 'Use port 7461'")
    expect(answerCommand('GH-92', 2, "don't break it")).toBe("factory answer GH-92 2 'don'\\''t break it'")
    expect(shellQuote('$HOME `x` "y"')).toBe("'$HOME `x` \"y\"'")
  })
})
