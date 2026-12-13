// The exact CLI commands the console shows instead of acting. The console never runs them:
// the owner copies them into their own terminal. Kept in one place so a format change is one edit.
// Question and answer text is masked model output: it never goes into a command.

export function acceptCommand(key: string): string {
  return `factory accept ${key}`
}

/**
 * `factory adjust KEY --answer 1="" 2=""`: accepts a draft brief with your own answers. The service takes
 * every question of the brief in one command; the CLI refuses an answer left empty.
 */
export function adjustAnswerCommand(key: string, questions: number): string {
  return [`factory adjust ${key} --answer`, ...Array.from({ length: questions }, (_, i) => `${i + 1}=""`)].join(' ')
}

/** `factory adjust KEY --note ""`: sends a draft brief back with a note, to be drafted again. The CLI refuses an empty note. */
export function adjustNoteCommand(key: string): string {
  return `factory adjust ${key} --note ""`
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

/**
 * The next command for one item row: accept a waiting brief, answer parked questions,
 * else read where it stands. The same commands the old Work drawer offered.
 */
export function itemCommand(key: string, wait: string | null | undefined): string {
  if (wait === 'accept') return acceptCommand(key)
  if (wait === 'answer') return `factory answer ${key}`
  return `factory status ${key}`
}
