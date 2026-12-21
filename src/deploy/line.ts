// The deploy line on a merged item (UI-D2, ship spec §3.3, MOCK-1 v22): what the factory read of the check named
// `deploy` on the merge commit (status {key}.deploy, factory F2), in six states, with links to GitHub. Display only:
// the console starts nothing, and "Run again" is GitHub's own "Run workflow" page. Feature-detected: a factory that does
// not send `deploy` (not merged, no merge SHA, or an older factory) shows no line, never a guess.
import type { DeployCheck, DeployState } from '../api.ts'
import { githubHref } from '../links.ts'
import { repoParts } from './link.ts'

export type DeployTone = 'ok' | 'bad' | 'pend' | 'mute' | 'unk'

export interface DeployLineView {
  state: DeployState
  tone: DeployTone
  label: string
  /** The commit, shortened to 7 for display; the full SHA is in the links. */
  short: string
  /** The merge commit's checks on GitHub; null when no repo link can be built. */
  checks: string | null
  /** The deploy workflow's page, where GitHub's "Run workflow" is: on passed and failed only. */
  runAgain: string | null
  /** `none`: the way to the Set up deploy dialog (needs the app's repo). */
  setUp: boolean
}

const LABELS: Record<DeployState, [DeployTone, string]> = {
  passed: ['ok', 'Deploy passed'],
  failed: ['bad', 'Deploy failed or cancelled'],
  pending: ['pend', 'Deploying'],
  skipped: ['mute', 'Deploy skipped'],
  none: ['mute', 'No deploy set up'],
  unknown: ['unk', 'Deploy state unknown'],
}

/** The factory's ShaSchema: a full 40 or 64 hex commit. */
const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

/** `status {key}.deploy` read field by field; null when absent or not one (an unknown state is never guessed at). */
export function readDeploy(x: unknown): DeployCheck | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null
  const { state, sha } = x as { state?: unknown; sha?: unknown }
  if (typeof state !== 'string' || !Object.hasOwn(LABELS, state) || typeof sha !== 'string' || !SHA.test(sha)) return null
  return { state: state as DeployState, sha }
}

/** The line for one merged item; null when the factory sent no (valid) deploy state. `repo` is "owner/name" or null. */
export function deployLine(deploy: unknown, repo: string | null): DeployLineView | null {
  const d = readDeploy(deploy)
  if (!d) return null
  const [tone, label] = LABELS[d.state]
  const r = repoParts(repo)
  const base = r ? `https://github.com/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}` : null
  return {
    state: d.state, tone, label, short: d.sha.slice(0, 7),
    checks: base && d.state !== 'none' ? githubHref(`${base}/commit/${d.sha}/checks`) : null,
    runAgain: base && (d.state === 'passed' || d.state === 'failed') ? githubHref(`${base}/actions/workflows/deploy.yml`) : null,
    setUp: d.state === 'none' && !!r,
  }
}

/** The sentence under the label, as the mock says it; `sha` is shown in code type by the component. */
export const DEPLOY_SUB: Record<DeployState, (sha: string) => (string | { code: string })[]> = {
  passed: sha => ['The ', { code: 'deploy' }, ' check passed on merge commit ', { code: sha }, '. The factory reports the check; it does not test the live site.'],
  failed: sha => ['The ', { code: 'deploy' }, ' check failed or was cancelled on ', { code: sha }, '. The merge stands; open the run to see why.'],
  pending: sha => ['The ', { code: 'deploy' }, ' check is running on ', { code: sha }, '.'],
  skipped: sha => ['GitHub reports the ', { code: 'deploy' }, ' check on ', { code: sha }, ' as skipped. Nothing was deployed.'],
  none: () => ['This repo has no check named ', { code: 'deploy' }, ', so nothing deploys on merge.'],
  unknown: () => ['GitHub did not answer, so the console cannot tell. It is never shown as passed.'],
}
