// Rail footer version block: core pack, harness and factory versions, each a short text with an
// optional link. Pure, so the links are unit-tested. Built only from what /v1/config and /v1/status
// already return; a missing value gives no item.

export interface VersionItem {
  /** What the version is of: "core pack", "harness", "factory". */
  label: string
  /** Short text shown in the rail: a tag, a 7-character sha or a version number. */
  text: string
  /** Full value, shown as the tooltip. */
  title: string
  /** Link opened in a new tab; absent when none can be built. */
  href?: string
}

export interface VersionInput {
  /** Pinned core pack ref (`pack.ref`): a tag or a commit sha. */
  packRef?: unknown
  /** Core pack git URL (`pack.git`). */
  packGit?: unknown
  /** Harness version (`runner.harnessVersion`). */
  harnessVersion?: unknown
  /** Harness type (`runner.type`), e.g. "claude-code". */
  harnessType?: unknown
  /** Factory version, only if /v1/status or /v1/config reports it. */
  factoryVersion?: unknown
}

/** The factory's own repo, where its releases are tagged v<version>. */
export const FACTORY_REPO = 'rmadrazo97/agentic-software-factory'
/** Where claude-code releases are tagged v<version>. */
export const CLAUDE_CODE_REPO = 'anthropics/claude-code'

const str = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x.trim() : null)

/** A commit sha (short or full, SHA-1 or SHA-256) rather than a tag. */
export const isSha = (ref: string): boolean => /^[0-9a-f]{7,64}$/i.test(ref)

/** "owner/name" of a GitHub git URL (https, ssh or scp form), or null when it is not GitHub. */
export function githubRepo(url: unknown): string | null {
  const u = str(url)
  if (!u) return null
  const m = /^(?:https?:\/\/(?:[^@/]+@)?github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(u)
  return m ? `${m[1]}/${m[2]}` : null
}

const tagPath = (tag: string) => tag.split('/').map(encodeURIComponent).join('/')
const vTag = (version: string) => (/^v\d/.test(version) ? version : `v${version}`)

/** Core pack: the tag, linked to its release page; or the 7-character sha, linked to the commit page. */
export function packItem(ref: unknown, git: unknown): VersionItem | null {
  const r = str(ref)
  if (!r) return null
  const repo = githubRepo(git)
  if (isSha(r)) {
    return { label: 'core pack', text: r.slice(0, 7), title: `core pack ${r}`, ...(repo ? { href: `https://github.com/${repo}/commit/${r}` } : {}) }
  }
  return { label: 'core pack', text: r, title: `core pack ${r}`, ...(repo ? { href: `https://github.com/${repo}/releases/tag/${tagPath(r)}` } : {}) }
}

/** Harness: the version, linked to its v<version> release page (claude-code, the only harness today). */
export function harnessItem(version: unknown, type: unknown): VersionItem | null {
  const v = str(version)
  if (!v) return null
  const t = str(type) ?? 'claude-code'
  const href = t === 'claude-code' ? `https://github.com/${CLAUDE_CODE_REPO}/releases/tag/${tagPath(vTag(v))}` : undefined
  return { label: 'harness', text: v, title: `harness ${t} ${v}`, ...(href ? { href } : {}) }
}

/** Factory: the version, linked to the factory's v<version> release page. */
export function factoryItem(version: unknown): VersionItem | null {
  const v = str(version)
  if (!v) return null
  return { label: 'factory', text: v, title: `factory ${v}`, href: `https://github.com/${FACTORY_REPO}/releases/tag/${tagPath(vTag(v))}` }
}

/** The footer's items, in order; missing values give no item. */
export function versionItems(i: VersionInput): VersionItem[] {
  return [packItem(i.packRef, i.packGit), harnessItem(i.harnessVersion, i.harnessType), factoryItem(i.factoryVersion)]
    .filter((x): x is VersionItem => x !== null)
}

/** The factory version from /v1/status or /v1/config, if either reports one. */
export function factoryVersionOf(status: unknown, config: unknown): string | null {
  for (const src of [status, config]) {
    if (!src || typeof src !== 'object') continue
    const o = src as Record<string, unknown>
    const v = str(o.factoryVersion) ?? str(o.version)
    if (v) return v
  }
  return null
}
