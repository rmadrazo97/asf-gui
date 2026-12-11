// The exact CLI commands the console shows instead of acting. The console never runs them:
// the owner copies them into their own terminal. Kept in one place so a format change is one edit.
// Question and answer text is masked model output: it never goes into a command.

export function acceptCommand(key: string): string {
  return `factory accept ${key}`
}

/** One question's part of `factory answer`, taking the step's recommended answer. */
export function recommendedPart(n: number): string {
  return `${n} --recommended`
}

/**
 * `factory answer KEY 1 --recommended 2 --recommended …`: the service takes every open
 * question in one command, so this answers all of them with their recommended answers.
 */
export function answerAllCommand(key: string, ns: readonly number[]): string {
  return [`factory answer ${key}`, ...ns.map(recommendedPart)].join(' ')
}

/** The pattern for a question's own answer, in place of its `N --recommended` part. */
export function customAnswerPattern(key: string, n: number): string {
  return `factory answer ${key} ${n} "<your answer>"`
}
