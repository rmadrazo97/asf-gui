// Fixed lists and small helpers of the sidebar's app pages: they do not depend on the app or on any read.

/** The stages every request goes through, in order (the blueprint's stages). */
export const PIPELINE: [string, string][] = [
  ['triage', 'Drafts a brief from the request: route, title, intent, acceptance criteria and questions.'],
  ['spec', 'Writes the spec for an accepted brief.'],
  ['build', 'Makes the change in a sandbox and opens a pull request.'],
  ['verify', 'Checks the change against its accepted brief.'],
  ['fix', 'Fixes what verify or CI found, in a few rounds at most.'],
  ['review', 'An independent review of the change.'],
  ['merge', 'You merge the pull request, or an accept rule does.'],
]

/** The core pack's workers (packs/core/skills), each with what it does. */
export const CORE_WORKERS: [string, string][] = [
  ['triage', 'Drafts a brief from one request.'],
  ['interview', 'Asks the requester at most five questions when a brief is not clear enough.'],
  ['spec', 'Writes the spec for an accepted brief.'],
  ['verify', 'Reviews a change against its accepted brief.'],
  ['review', 'Reviews a change as an independent reviewer.'],
  ['answer', 'Answers a question from the certified context, with quotes.'],
  ['context-review', 'Proposes one small change to one context file.'],
  ['raise', 'Reports one finding outside the brief.'],
  ['onboard', 'Onboards an app repository at levels 1 and 2.'],
  ['migrate', 'Sweeps an accepted cleanup campaign through an app in small pull requests.'],
  ['shadow', 'Drafts a production line from one person’s prepared take of a task.'],
]

/** Initials of a name or an address: up to two letters. */
export function initials(name: string): string {
  const words = name.split('@')[0].split(/[^A-Za-z0-9]+/).filter(Boolean)
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase()
}
