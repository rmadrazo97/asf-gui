// POST /v1/skills (`skills`): the Skills & tools screen's types. docs/api/v1-schemas.json now carries the action
// (regenerated from the factory's main); src/api.test.ts checks the input, the top-level fields and
// src/fixtures/v1-skills.ts against it. The screen reads the answer defensively (`toCatalogue` in src/skills.ts), so a
// missing or odd field never breaks it.

/** skills input: the app the screen is open on. The catalogue itself is factory-wide. */
export interface SkillsInput { app: string }

/** A loaded pack and the commit it is pinned at. */
export interface SkillsPin { pack: string; ref: string }

/** The control repo and the commit the factory applied. */
export interface SkillsControl { repo: string | null; ref: string }

/** Who uses a skill, as the factory resolves it (blueprint compose, worker kits, the effective app config). */
export interface SkillUsedBy { stages: string[]; workers: string[]; apps: string[] }

export interface SkillRow {
  /** The folder name, e.g. `conventions` or `kit-triage`. */
  id: string
  /** How config names it: `core:verify`, `visual:explain`, or the local name. */
  ref: string
  source: 'local' | 'pack'
  /** The pack alias for a pack skill; null for a local one. */
  pack: string | null
  /** `kit`: part of a worker's fixed kit (`workers/<w>/skills/`). */
  kind: 'skill' | 'kit'
  /** The file in its repo, e.g. `.factory/skills/conventions/SKILL.md`. */
  path: string
  /** `https://github.com/<repo>/blob/<ref>/<path>`; null when not known. */
  url: string | null
  /** The frontmatter description, masked. */
  description: string
  /** SKILL.md without its frontmatter, masked, at most 64 KiB. */
  body: string
  truncated: boolean
  /** The file's size in bytes, as stored; null when unknown (its pack could not be read). */
  bytes: number | null
  /** false: a local folder no app lists, or a pack skill nothing uses. */
  loaded: boolean
  usedBy: SkillUsedBy
  /** e.g. hidden text found, unreadable, over the size limit. */
  problem: string | null
}

export interface ToolRow {
  /** `get_step_input`, `raise`, `request`, `status`, ... */
  name: string
  /** run: agents in a run call it; mcp: the factory's MCP door, for the owner's own agents. */
  group: 'run' | 'mcp'
  description: string
  /** Run tools: the workers whose x-asf.tools lists it; `*` for every step. */
  workers: string[]
  /** Where it is declared (worker.md for run tools, the api's actions for mcp); null when not known. */
  path: string | null
  /**
   * A tool `ceilings.tools` gates (`raise`): true when the effective `ceilings.tools` and a listed holder's tools both
   * hold it. Null: not gated (`get_step_input`, the MCP door's tools). The screen shows no label for null.
   */
  allowed: boolean | null
}

export interface SkillsResponse {
  pin: SkillsPin[]
  control: SkillsControl
  skills: SkillRow[]
  /** true when the factory cut the skills list at its cap: only the first ones are listed. */
  skillsTruncated: boolean
  tools: ToolRow[]
  /** Which config mode the sources come from. */
  mode: 'legacy' | 'ofs'
}
