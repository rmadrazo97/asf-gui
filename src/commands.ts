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

/* ---------- strict commands for the Inbox's action cards (PRD §9) ---------- */
// Every command below is built only from values that match a strict pattern: the item key (the factory's own KEY
// pattern), an app name, a reason from its enum, a GitHub pull request address, or a git ref. Anything else falls back
// to `factory status <KEY>`, or to `factory status` when even the key does not match.

/** The factory's item key (the schema's and the console server's KEY pattern). */
export const CMD_KEY = /^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,9}$/
/** A git ref the console will put in a command: no leading `-`, nothing a shell reads. */
export const CMD_REF = /^(?!-)[A-Za-z0-9._/-]+$/
/** A pull request on GitHub, as the factory links it. */
const PR_URL = /^https:\/\/github\.com\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\/pull\/[1-9][0-9]*$/
/** The reasons `factory close` and `factory cancel` take (PERSON_CLOSE_REASONS). */
export const CLOSE_REASONS = ['wrong', 'not-worth-it', 'duplicate', 'later'] as const
export type PersonReason = (typeof CLOSE_REASONS)[number]
const isReason = (r: unknown): r is PersonReason => (CLOSE_REASONS as readonly unknown[]).includes(r)

/** `factory status KEY`, or `factory status` for a key that does not match. */
export function statusCommand(key: string | null | undefined): string {
  return key && CMD_KEY.test(key) ? `factory status ${key}` : 'factory status'
}

const keyed = (verb: string, key: string, rest = '') => (CMD_KEY.test(key) ? `factory ${verb} ${key}${rest}` : statusCommand(key))

/** `factory retry KEY`: a new run, or triage again after a failed triage. */
export const retryCommand = (key: string): string => keyed('retry', key)
/** `factory kill KEY`: one item's run only, never `--app` or `--all`. */
export const killCommand = (key: string): string => keyed('kill', key)
/** `factory close KEY --reason R`: the reason is required, so a command is built only once one is picked. */
export const closeCommand = (key: string, reason: PersonReason): string => (isReason(reason) ? keyed('close', key, ` --reason ${reason}`) : statusCommand(key))
/** `factory cancel KEY [--reason R]`: with no reason the CLI takes `not-worth-it`. */
export const cancelCommand = (key: string, reason: PersonReason | null = null): string =>
  reason === null ? keyed('cancel', key) : isReason(reason) ? keyed('cancel', key, ` --reason ${reason}`) : statusCommand(key)
/** `factory resume`: the factory is paused. */
export const RESUME_COMMAND = 'factory resume'

/** The GitHub pull request address when it is exactly one, else null. */
export function prAddress(url: string | null | undefined): string | null {
  return typeof url === 'string' && PR_URL.test(url) ? url : null
}

/** `gh pr merge <url>`: merging is the person's, on GitHub. Null without a pull request address. */
export function mergeCommand(prUrl: string | null | undefined): string | null {
  const url = prAddress(prUrl)
  return url ? `gh pr merge ${url}` : null
}

/**
 * A needs-you row's own command, kept only when it has one of the shapes the console builds (`factory accept|answer|
 * status|kill KEY`, `gh pr view N|<pull request address>`, `git log --oneline <ref>`); anything else is `factory status <KEY>`.
 */
export function safeCommand(cmd: string | null | undefined, key: string | null | undefined): string {
  if (typeof cmd === 'string') {
    const f = /^factory (accept|answer|status|kill|retry) (\S+)$/.exec(cmd)
    if (f && CMD_KEY.test(f[2])) return cmd
    if (cmd === 'factory status') return statusCommand(key)
    if (/^gh pr view [1-9][0-9]{0,9}$/.test(cmd)) return cmd
    if (cmd.startsWith('gh pr view ') && PR_URL.test(cmd.slice('gh pr view '.length))) return cmd
    const g = /^git log --oneline (\S+)$/.exec(cmd)
    if (g && CMD_REF.test(g[1])) return cmd
  }
  return statusCommand(key)
}
