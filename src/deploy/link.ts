// The "Set up deploy" dialog's links (ship spec §3.3, UI-C). Every control is a link to GitHub, so the console never
// sees, asks for or stores the host's secret: the person saves it on GitHub, and GitHub's own editor commits the
// workflow on a branch with a pull request. The links carry fixed text only: the kit's template, and the app's owner
// and repo from the applied config, each checked and encoded. The host is always https://github.com.
import { githubHref } from '../links.ts'
import { FACTORY_REPO } from '../versions.ts'
import { CLOUDFLARE_WORKERS_YML, DEPLOY_HOOK_YML } from './templates.ts'

export type DeployHost = 'cloudflare-workers' | 'deploy-hook'

export interface DeployHostInfo {
  host: DeployHost
  label: string
  /** The secret's name in the environment `production`; never its value. */
  secret: string
  /** What the secret is, in one sentence. */
  secretIs: string
  /** The template's file in the factory kit (`packs/kit/ci/deploy/`). */
  file: string
  template: string
}

export const DEPLOY_HOSTS: readonly DeployHostInfo[] = [
  {
    host: 'cloudflare-workers', label: 'Cloudflare Workers', secret: 'CLOUDFLARE_API_TOKEN',
    secretIs: 'An API token with “Edit Cloudflare Workers” on that account only.', file: 'cloudflare-workers.yml', template: CLOUDFLARE_WORKERS_YML,
  },
  {
    host: 'deploy-hook', label: 'Deploy hook', secret: 'DEPLOY_HOOK_URL',
    secretIs: 'The deploy hook URL from your host’s settings (Render, Vercel or Netlify).', file: 'deploy-hook.yml', template: DEPLOY_HOOK_YML,
  },
]

/** Where the workflow goes in the app repo. */
export const WORKFLOW_PATH = '.github/workflows/deploy.yml'
/** The templates push on `main`; a repo whose default branch has another name edits that line. */
export const DEFAULT_BRANCH = 'main'
/** GitHub's editor link with the file in `value` stays under this length; longer, the link opens an empty file. */
export const MAX_LINK_LENGTH = 8000

const PART = /^[A-Za-z0-9._-]{1,100}$/

/** "owner/name" split and checked, or null. `.` and `..` are refused, so a link never leaves the repo. */
export function repoParts(repo: unknown): { owner: string; name: string } | null {
  if (typeof repo !== 'string') return null
  const parts = repo.split('/')
  if (parts.length !== 2) return null
  const [owner, name] = parts
  if (!PART.test(owner) || !PART.test(name) || owner === '.' || owner === '..' || name === '.' || name === '..') return null
  return { owner, name }
}

export interface DeployLinks {
  /** The repo's environments page, where `production` and its secret are made. */
  environments: string
  /** GitHub's new-file editor with the name and the template filled in; null when the link would be too long. */
  addWorkflow: string | null
  /** The same editor with the name only, for pasting the text by hand. */
  addWorkflowEmpty: string
  /** The deploy workflow's runs. */
  runs: string
}

/** The dialog's links for one app repo and host, or null when the repo is not one a link can be built from. */
export function deployLinks(repo: unknown, host: DeployHostInfo): DeployLinks | null {
  const r = repoParts(repo)
  if (!r) return null
  const base = `https://github.com/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`
  const editor = `${base}/new/${DEFAULT_BRANCH}?filename=${encodeURIComponent(WORKFLOW_PATH)}`
  const filled = `${editor}&value=${encodeURIComponent(host.template)}`
  const environments = githubHref(`${base}/settings/environments`)
  const addWorkflowEmpty = githubHref(editor)
  const runs = githubHref(`${base}/actions/workflows/deploy.yml`)
  if (!environments || !addWorkflowEmpty || !runs) return null
  return { environments, addWorkflow: filled.length <= MAX_LINK_LENGTH ? githubHref(filled) : null, addWorkflowEmpty, runs }
}

/** The factory's deploy guide and a template's file, on GitHub. */
export const DEPLOY_DOCS_HREF = `https://github.com/${FACTORY_REPO}/blob/main/docs/getting-started/09-deploy.md`
export const templateHref = (host: DeployHostInfo) => `https://github.com/${FACTORY_REPO}/blob/main/packs/kit/ci/deploy/${host.file}`
